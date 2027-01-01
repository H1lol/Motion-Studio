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
 * size) through [NativeUi.nativeExportFrame] and mixes the audio layers into
 * stereo 16-bit PCM pulled with [NativeUi.nativeExportAudio]. This object
 * converts each frame to NV12, encodes it with the device H.264 encoder,
 * encodes the audio with the device AAC encoder and muxes both tracks into an
 * MP4 with MediaMuxer. The file is saved in the app's Movies folder on the
 * phone (Android/data/<package>/files/Movies).
 *
 * The job runs on a worker thread. The UI thread reads [doneFrames] and the
 * finished result from its timer tick and passes them to the native shell
 * (nativeExportStatus) to draw the progress bar and the result.
 */
object NativeUiExporter {
    const val RESULT_OK = 0
    const val RESULT_FAILED = 1
    const val RESULT_CANCELLED = 2

    /** Audio chunk length in sample frames (per channel). */
    private const val AUDIO_CHUNK = 1024

    data class Result(val done: Int, val code: Int, val path: String, val message: String)

    private class PendingAudio(val data: ByteArray, val ptsUs: Long)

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

    fun start(
        context: Context,
        name: String,
        width: Int,
        height: Int,
        fps: Int,
        frames: Int,
        audioRate: Int = 0,
        audioChannels: Int = 0,
        audioFrames: Long = 0,
    ) {
        if (active) return
        active = true
        doneFrames = 0
        result = null
        cancelRequested = false
        val appCtx = context.applicationContext
        Thread({
            val r = run(
                appCtx, name, width, height, fps, frames,
                audioRate, audioChannels, audioFrames,
            )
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
        audioRate: Int,
        audioChannels: Int,
        audioFrames: Long,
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
            encode(outFile, w, h, rate, total, audioRate, audioChannels, audioFrames)
        } catch (t: Throwable) {
            Log.e("MotionStudio", "export failed", t)
            runCatching { outFile.delete() }
            Result(doneFrames, RESULT_FAILED, "", t.message ?: t.javaClass.simpleName)
        }
    }

    private fun encode(
        outFile: File,
        w: Int,
        h: Int,
        rate: Int,
        total: Int,
        audioRate: Int,
        audioChannels: Int,
        audioFrames: Long,
    ): Result {
        var videoCodec: MediaCodec? = null
        var audioCodec: MediaCodec? = null
        var muxer: MediaMuxer? = null
        var muxStarted = false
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
            videoCodec = enc
            enc.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            enc.start()
            val mux = MediaMuxer(outFile.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            muxer = mux

            val info = MediaCodec.BufferInfo()
            val audioInfo = MediaCodec.BufferInfo()
            var videoTrack = -1
            var audioTrack = -1
            var audioEnabled = audioFrames > 0 && audioRate > 0 && audioChannels == 2
            var aac: MediaCodec? = null
            var audioError = 0
            var audioFed = 0L
            var audioEosQueued = false
            val pendingAudio = ArrayDeque<PendingAudio>()
            val audioDirect = ByteBuffer.allocateDirect(AUDIO_CHUNK * 4)
            val audioPcm = ByteArray(AUDIO_CHUNK * 4)

            fun writeAudio(p: PendingAudio) {
                val bb = ByteBuffer.wrap(p.data)
                val bi = MediaCodec.BufferInfo()
                bi.set(0, p.data.size, p.ptsUs, 0)
                mux.writeSampleData(audioTrack, bb, bi)
            }

            /** Starts the muxer once every track the job needs is added. */
            fun maybeStartMux() {
                if (muxStarted) return
                if (videoTrack < 0) return
                if (audioEnabled && audioTrack < 0) return
                mux.start()
                muxStarted = true
                while (pendingAudio.isNotEmpty()) writeAudio(pendingAudio.removeFirst())
            }

            /** Drains encoded audio. Returns true when its end-of-stream was seen. */
            fun drainAudio(timeoutUs: Long): Boolean {
                val a = aac ?: return true
                while (true) {
                    val index = a.dequeueOutputBuffer(audioInfo, timeoutUs)
                    if (index == MediaCodec.INFO_TRY_AGAIN_LATER) return false
                    if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        if (audioTrack < 0) {
                            audioTrack = mux.addTrack(a.outputFormat)
                            maybeStartMux()
                        }
                        continue
                    }
                    if (index < 0) continue
                    val buf = a.getOutputBuffer(index)
                    if (buf != null && audioInfo.size > 0 &&
                        (audioInfo.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0
                    ) {
                        val data = ByteArray(audioInfo.size)
                        buf.position(audioInfo.offset)
                        buf.limit(audioInfo.offset + audioInfo.size)
                        buf.get(data)
                        val p = PendingAudio(data, audioInfo.presentationTimeUs)
                        if (muxStarted) writeAudio(p) else pendingAudio.add(p)
                    }
                    a.releaseOutputBuffer(index, false)
                    if ((audioInfo.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) return true
                }
            }

            /** Feeds at most `maxChunks` chunks of mixed PCM; queues EOS at the end. */
            fun feedAudio(maxChunks: Int) {
                val a = aac ?: return
                if (!audioEnabled || audioError != 0) return
                var chunks = 0
                while (audioFed < audioFrames && chunks < maxChunks) {
                    val inIndex = a.dequeueInputBuffer(10_000L)
                    if (inIndex < 0) break
                    val inBuf = a.getInputBuffer(inIndex) ?: break
                    // Never send more PCM than the encoder input buffer holds.
                    val remaining = minOf(
                        AUDIO_CHUNK.toLong(),
                        audioFrames - audioFed,
                        (inBuf.capacity() / 4).toLong(),
                    ).toInt()
                    if (remaining <= 0) break
                    audioDirect.clear()
                    val r = NativeUi.nativeExportAudio(audioFed, remaining, audioDirect)
                    if (r != 0) {
                        audioError = r
                        runCatching { a.queueInputBuffer(inIndex, 0, 0, 0, 0) }
                        return
                    }
                    audioDirect.position(0)
                    audioDirect.limit(remaining * 4)
                    audioDirect.get(audioPcm, 0, remaining * 4)
                    inBuf.clear()
                    inBuf.put(audioPcm, 0, remaining * 4)
                    a.queueInputBuffer(
                        inIndex, 0, remaining * 4, audioFed * 1_000_000L / audioRate, 0,
                    )
                    audioFed += remaining
                    chunks++
                }
                if (audioFed >= audioFrames && !audioEosQueued) {
                    val inIndex = a.dequeueInputBuffer(10_000L)
                    if (inIndex >= 0) {
                        a.queueInputBuffer(
                            inIndex, 0, 0, audioFed * 1_000_000L / audioRate,
                            MediaCodec.BUFFER_FLAG_END_OF_STREAM,
                        )
                        audioEosQueued = true
                    }
                }
            }

            /** Drains encoded video. Returns true when end-of-stream was seen. */
            fun drainVideo(timeoutUs: Long): Boolean {
                while (true) {
                    val index = enc.dequeueOutputBuffer(info, timeoutUs)
                    if (index == MediaCodec.INFO_TRY_AGAIN_LATER) return false
                    if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        if (videoTrack < 0) {
                            videoTrack = mux.addTrack(enc.outputFormat)
                            maybeStartMux()
                        }
                        continue
                    }
                    if (index < 0) continue
                    val buf = enc.getOutputBuffer(index)
                    if (buf != null && info.size > 0 &&
                        (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0
                    ) {
                        if (muxStarted) {
                            buf.position(info.offset)
                            buf.limit(info.offset + info.size)
                            mux.writeSampleData(videoTrack, buf, info)
                        }
                    }
                    enc.releaseOutputBuffer(index, false)
                    if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) return true
                }
            }

            // Prime the audio encoder first so its output format (and track) is
            // known before the muxer starts with the first video frame.
            if (audioEnabled) {
                try {
                    val aacFormat = MediaFormat.createAudioFormat(
                        MediaFormat.MIMETYPE_AUDIO_AAC, audioRate, 2,
                    ).apply {
                        setInteger(
                            MediaFormat.KEY_AAC_PROFILE,
                            MediaCodecInfo.CodecProfileLevel.AACObjectLC,
                        )
                        setInteger(MediaFormat.KEY_BIT_RATE, 128_000)
                        setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384 * 4)
                    }
                    val a = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
                    aac = a
                    audioCodec = a
                    a.configure(aacFormat, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
                    a.start()
                    var guard = 0
                    while (audioTrack < 0 && guard++ < 400 && audioError == 0) {
                        feedAudio(4)
                        drainAudio(10_000L)
                    }
                    if (audioTrack < 0) {
                        // The device has no usable AAC encoder: export video only.
                        audioEnabled = false
                        runCatching { a.stop() }
                        runCatching { a.release() }
                        aac = null
                        audioCodec = null
                    }
                } catch (t: Throwable) {
                    Log.w("MotionStudio", "audio encoder unavailable; video only", t)
                    audioEnabled = false
                    runCatching { aac?.stop() }
                    runCatching { aac?.release() }
                    aac = null
                    audioCodec = null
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
                if (audioEnabled && audioError == 0) {
                    feedAudio(8)
                    if (audioError != 0) {
                        return if (audioError == 2) {
                            Result(doneFrames, RESULT_CANCELLED, "", "Export cancelled.")
                        } else {
                            Result(doneFrames, RESULT_FAILED, "", "Could not render the audio mix.")
                        }
                    }
                    drainAudio(0L)
                }
                val inIndex = enc.dequeueInputBuffer(10_000L)
                if (inIndex < 0) {
                    drainVideo(0L)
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
                drainVideo(0L)
            }

            // Flush the rest of the audio mix, then its end-of-stream.
            if (audioEnabled && audioError == 0) {
                var audioEosSeen = false
                var guard = 0
                while ((!audioEosQueued || !audioEosSeen) && guard++ < 4000) {
                    if (!audioEosQueued) {
                        feedAudio(16)
                        if (audioError != 0) {
                            return if (audioError == 2) {
                                Result(doneFrames, RESULT_CANCELLED, "", "Export cancelled.")
                            } else {
                                Result(doneFrames, RESULT_FAILED, "", "Could not render the audio mix.")
                            }
                        }
                    }
                    if (drainAudio(if (audioEosQueued) 10_000L else 0L)) audioEosSeen = true
                }
            }

            // End of stream, then flush the video encoder tail.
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
                    drainVideo(0L)
                    if (++stalls > 400) break
                }
            }
            var eosSeen = false
            stalls = 0
            while (!eosSeen && stalls < 2000) {
                eosSeen = drainVideo(10_000L)
                stalls++
            }
            if (muxStarted) {
                mux.stop()
                muxStarted = false
            }
            val sizeMb = outFile.length() / (1024.0 * 1024.0)
            val msg = String.format(Locale.US, "Saved %s \u00B7 %.1f MB", outFile.name, sizeMb)
            ok = true
            return Result(doneFrames, RESULT_OK, outFile.absolutePath, msg)
        } catch (t: Throwable) {
            Log.e("MotionStudio", "export encode failed", t)
            return Result(doneFrames, RESULT_FAILED, "", t.message ?: t.javaClass.simpleName)
        } finally {
            runCatching { audioCodec?.stop() }
            runCatching { audioCodec?.release() }
            runCatching { videoCodec?.stop() }
            runCatching { videoCodec?.release() }
            if (muxStarted) runCatching { muxer?.stop() }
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
