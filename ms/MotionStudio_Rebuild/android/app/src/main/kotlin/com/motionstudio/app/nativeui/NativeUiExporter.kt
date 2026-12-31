package com.motionstudio.app.nativeui

import android.content.Context
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import android.os.Environment
import android.util.Log
import java.io.File
import java.nio.ByteBuffer
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Video export for the native C++ phone UI.
 *
 * The C++ shell renders one composition frame at a time (RGBA8 at the export
 * size) through [NativeUi.nativeExportFrame]. This object converts each frame
 * to NV12, encodes it with the device H.264 encoder and muxes it into an MP4
 * with MediaMuxer. The file is saved in the app's Movies folder on the phone
 * (Android/data/<package>/files/Movies).
 *
 * The job runs on a worker thread. The UI thread reads [doneFrames] and the
 * finished result from its timer tick and passes them to the native shell
 * (nativeExportStatus) to draw the progress bar and the result.
 */
object NativeUiExporter {
    const val RESULT_OK = 0
    const val RESULT_FAILED = 1
    const val RESULT_CANCELLED = 2

    data class Result(val done: Int, val code: Int, val path: String, val message: String)

    @Volatile var active = false
        private set
    @Volatile var doneFrames = 0
        private set

    @Volatile private var result: Result? = null
    @Volatile private var cancelRequested = false

    /** True once a finished job result waits for the UI thread to take it. */
    fun hasResult(): Boolean = result != null

    fun takeResult(): Result? {
        val r = result
        result = null
        return r
    }

    /** Asks the running job to stop; the partial file is deleted. */
    fun cancel() {
        cancelRequested = true
    }

    fun start(context: Context, name: String, width: Int, height: Int, fps: Int, frames: Int) {
        if (active) return
        active = true
        doneFrames = 0
        result = null
        cancelRequested = false
        val appCtx = context.applicationContext
        Thread({
            val r = run(appCtx, name, width, height, fps, frames)
            result = r
            active = false
        }, "ms-export").start()
    }

    private fun run(
        context: Context,
        name: String,
        width: Int,
        height: Int,
        fps: Int,
        frames: Int,
    ): Result {
        val w = (width / 2 * 2).coerceIn(16, 3840)
        val h = (height / 2 * 2).coerceIn(16, 3840)
        val rate = fps.coerceIn(1, 120)
        val total = frames.coerceAtLeast(1)
        val dir = context.getExternalFilesDir(Environment.DIRECTORY_MOVIES)
            ?: File(context.filesDir, "exports")
        if (!dir.exists()) dir.mkdirs()
        val stamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
        val outFile = File(dir, "${safeName(name)}_$stamp.mp4")
        if (outFile.exists()) outFile.delete()
        return try {
            encode(outFile, w, h, rate, total)
        } catch (t: Throwable) {
            Log.e("MotionStudio", "export failed", t)
            runCatching { outFile.delete() }
            Result(doneFrames, RESULT_FAILED, "", t.message ?: t.javaClass.simpleName)
        }
    }

    private fun encode(outFile: File, w: Int, h: Int, rate: Int, total: Int): Result {
        var codec: MediaCodec? = null
        var muxer: MediaMuxer? = null
        var started = false
        var ok = false
        try {
            val bitrate = (w.toLong() * h.toLong() * rate * 0.12).toInt()
                .coerceIn(2_000_000, 24_000_000)
            val format = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, w, h).apply {
                setInteger(
                    MediaFormat.KEY_COLOR_FORMAT,
                    MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420SemiPlanar,
                )
                setInteger(MediaFormat.KEY_BIT_RATE, bitrate)
                setInteger(MediaFormat.KEY_FRAME_RATE, rate)
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
            }
            val enc = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
            codec = enc
            enc.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            enc.start()
            val mux = MediaMuxer(outFile.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            muxer = mux

            val info = MediaCodec.BufferInfo()
            var videoTrack = -1

            /** Drains encoded output. Returns true when end-of-stream was seen. */
            fun drain(timeoutUs: Long): Boolean {
                while (true) {
                    val index = enc.dequeueOutputBuffer(info, timeoutUs)
                    if (index == MediaCodec.INFO_TRY_AGAIN_LATER) return false
                    if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        if (!started) {
                            videoTrack = mux.addTrack(enc.outputFormat)
                            mux.start()
                            started = true
                        }
                        continue
                    }
                    if (index < 0) continue
                    val buf = enc.getOutputBuffer(index)
                    if (buf != null && info.size > 0 &&
                        (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0
                    ) {
                        buf.position(info.offset)
                        buf.limit(info.offset + info.size)
                        mux.writeSampleData(videoTrack, buf, info)
                    }
                    enc.releaseOutputBuffer(index, false)
                    if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) return true
                }
            }

            val rgba = ByteArray(w * h * 4)
            val direct = ByteBuffer.allocateDirect(rgba.size)
            val yuv = ByteArray(w * h * 3 / 2)
            val frameUs = (1_000_000.0 / rate).toLong().coerceAtLeast(1L)

            var frame = 0
            var stalls = 0
            while (frame < total) {
                if (cancelRequested) {
                    return Result(doneFrames, RESULT_CANCELLED, "", "Export cancelled.")
                }
                val inIndex = enc.dequeueInputBuffer(10_000L)
                if (inIndex < 0) {
                    drain(0L)
                    if (++stalls > 400) {
                        return Result(doneFrames, RESULT_FAILED, "", "The video encoder stalled.")
                    }
                    continue
                }
                stalls = 0
                direct.clear()
                val r = NativeUi.nativeExportFrame(frame, direct)
                if (r != 0) {
                    return if (r == 2) {
                        Result(doneFrames, RESULT_CANCELLED, "", "Export cancelled.")
                    } else {
                        Result(doneFrames, RESULT_FAILED, "", "Could not render frame ${frame + 1}.")
                    }
                }
                direct.position(0)
                direct.get(rgba)
                rgbaToNv12(rgba, w, h, yuv)
                val inBuf = enc.getInputBuffer(inIndex)!!
                inBuf.clear()
                inBuf.put(yuv)
                enc.queueInputBuffer(inIndex, 0, yuv.size, frame * frameUs, 0)
                frame++
                doneFrames = frame
                drain(0L)
            }

            // End of stream, then flush the encoder tail.
            var eosQueued = false
            stalls = 0
            while (!eosQueued) {
                val inIndex = enc.dequeueInputBuffer(10_000L)
                if (inIndex >= 0) {
                    enc.queueInputBuffer(
                        inIndex, 0, 0, total * frameUs, MediaCodec.BUFFER_FLAG_END_OF_STREAM,
                    )
                    eosQueued = true
                } else {
                    drain(0L)
                    if (++stalls > 400) break
                }
            }
            var eosSeen = false
            stalls = 0
            while (!eosSeen && stalls < 2000) {
                eosSeen = drain(10_000L)
                stalls++
            }
            if (started) {
                mux.stop()
                started = false
            }
            val sizeMb = outFile.length() / (1024.0 * 1024.0)
            val msg = String.format(Locale.US, "Saved %s \u00B7 %.1f MB", outFile.name, sizeMb)
            ok = true
            return Result(doneFrames, RESULT_OK, outFile.absolutePath, msg)
        } catch (t: Throwable) {
            Log.e("MotionStudio", "export encode failed", t)
            return Result(doneFrames, RESULT_FAILED, "", t.message ?: t.javaClass.simpleName)
        } finally {
            runCatching { codec?.stop() }
            runCatching { codec?.release() }
            if (started) runCatching { muxer?.stop() }
            runCatching { muxer?.release() }
            if (!ok) runCatching { outFile.delete() }
        }
    }

    /** RGBA8 bytes → NV12 (BT.601 limited range) for the encoder input. */
    private fun rgbaToNv12(rgba: ByteArray, w: Int, h: Int, out: ByteArray) {
        val frameSize = w * h
        var yIndex = 0
        var uvIndex = frameSize
        for (row in 0 until h) {
            val uvRow = (row and 1) == 0
            val rowBase = row * w
            for (x in 0 until w) {
                val i = (rowBase + x) * 4
                val r = rgba[i].toInt() and 0xFF
                val g = rgba[i + 1].toInt() and 0xFF
                val b = rgba[i + 2].toInt() and 0xFF
                val y = ((66 * r + 129 * g + 25 * b + 128) shr 8) + 16
                out[yIndex++] = y.coerceIn(16, 235).toByte()
                if (uvRow && (x and 1) == 0 && uvIndex + 1 < out.size) {
                    val u = ((-38 * r - 74 * g + 112 * b + 128) shr 8) + 128
                    val v = ((112 * r - 94 * g - 18 * b + 128) shr 8) + 128
                    out[uvIndex++] = u.coerceIn(0, 255).toByte()
                    out[uvIndex++] = v.coerceIn(0, 255).toByte()
                }
            }
        }
    }

    private fun safeName(raw: String): String {
        val kept = raw.map { ch ->
            if ((ch in 'a'..'z') || (ch in 'A'..'Z') || (ch in '0'..'9') || ch == '-' || ch == '_') {
                ch
            } else {
                '_'
            }
        }.joinToString("").trim('_').take(40)
        return kept.ifEmpty { "motion_export" }
    }
}
