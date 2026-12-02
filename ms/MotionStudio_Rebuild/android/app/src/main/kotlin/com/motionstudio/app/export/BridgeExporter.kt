package com.motionstudio.app.export

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import com.motionstudio.app.native.NativeEngine
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Export path used by the WebView JavascriptInterface.
 *
 * Unlike [VideoExporter] this class talks only to [NativeEngine]. It does not
 * depend on the old Compose EditorEngine, so the pure WebView shell can still
 * deliver an MP4.
 *
 * Limitations (intentional for the first device-ready cut):
 * - Synchronous (caller should run off the main thread for long jobs).
 * - Max duration hard-capped so a runaway call cannot hang the process forever.
 * - H.264 preferred; falls back if HEVC is requested but unavailable.
 * - Audio is mixed from the engine PCM path when available.
 */
class BridgeExporter {

    data class Result(
        val file: File?,
        val frames: Int,
        val hasAudio: Boolean,
        val error: String?,
        val note: String? = null,
        val elapsedMs: Long = 0,
        val cancelled: Boolean = false,
    )

    private class Pending(val track: Int, val data: ByteArray, val ptsUs: Long, val flags: Int)

    fun export(
        outFile: File,
        settings: ExportSettings,
        timelineEnd: Double,
        onProgress: (Float) -> Unit = {},
        isCancelled: () -> Boolean = { false },
    ): Result {
        if (!NativeEngine.available) {
            return Result(null, 0, false, "native engine unavailable")
        }

        val width = settings.evenWidth
        val height = settings.evenHeight
        val fps = settings.saneFps
        val start = settings.startSec.coerceAtLeast(0.0)
        val end = settings.resolvedEnd(timelineEnd).coerceAtLeast(start + 1.0 / fps)
        val duration = (end - start).coerceAtMost(MAX_DURATION_SEC)
        val totalFrames = (duration * fps).toInt().coerceIn(1, MAX_FRAMES)
        val sampleRate = 48_000
        val channels = 2
        val videoBitrate = settings.bitrateKbps.coerceIn(500, 60_000) * 1000
        val audioBitrate = settings.audioBitrateKbps.coerceIn(64, 320) * 1000

        var codec = settings.codec
        var note: String? = null
        val firstEncoder = runCatching { MediaCodec.createEncoderByType(codec.mime) }.getOrElse {
            if (codec == ExportSettings.Codec.HEVC) {
                codec = ExportSettings.Codec.H264
                note = "Device has no HEVC encoder — used H.264."
                MediaCodec.createEncoderByType(codec.mime)
            } else {
                return Result(null, 0, false, "No encoder for ${codec.mime}: ${it.message}")
            }
        }

        val t0 = System.currentTimeMillis()
        val proxiesWereOn = NativeEngine.nativeProxySetEnabled(false)
        val previewScaleWas = NativeEngine.nativePreviewScale()
        if (previewScaleWas < 0.999f) NativeEngine.nativePreviewScaleSet(1f)

        // Project canvas size (what nativeCopyFrame produces before we scale).
        val sizeBuf = IntArray(2)
        val hasSize = NativeEngine.nativePreviewFrameSize(sizeBuf)
        val projectW = if (hasSize && sizeBuf[0] > 0) (sizeBuf[0] / 2 * 2).coerceAtLeast(2) else width
        val projectH = if (hasSize && sizeBuf[1] > 0) (sizeBuf[1] / 2 * 2).coerceAtLeast(2) else height

        var videoCodec: MediaCodec? = firstEncoder
        var audioCodec: MediaCodec? = null
        var muxer: MediaMuxer? = null
        var videoTrack = -1
        var audioTrack = -1
        var muxerStarted = false
        var framesWritten = 0
        var audioMuxed = false
        val pending = ArrayList<Pending>()
        val info = MediaCodec.BufferInfo()

        try {
            val videoFormat = MediaFormat.createVideoFormat(codec.mime, width, height).apply {
                setInteger(
                    MediaFormat.KEY_COLOR_FORMAT,
                    MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420SemiPlanar,
                )
                setInteger(MediaFormat.KEY_BIT_RATE, videoBitrate)
                setInteger(MediaFormat.KEY_FRAME_RATE, fps.toInt().coerceAtLeast(1))
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
            }
            firstEncoder.configure(videoFormat, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            firstEncoder.start()

            val audioFormat = MediaFormat.createAudioFormat(
                MediaFormat.MIMETYPE_AUDIO_AAC, sampleRate, channels,
            ).apply {
                setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
                setInteger(MediaFormat.KEY_BIT_RATE, audioBitrate)
                setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 32_768)
            }
            audioCodec = runCatching {
                MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC).also {
                    it.configure(audioFormat, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
                    it.start()
                }
            }.getOrNull()

            muxer = MediaMuxer(outFile.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)

            val sourceBitmap = Bitmap.createBitmap(projectW, projectH, Bitmap.Config.ARGB_8888)
            val outBitmap = if (projectW == width && projectH == height) sourceBitmap
            else Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            val outCanvas = if (outBitmap === sourceBitmap) null else Canvas(outBitmap)
            val scalePaint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
            val srcRect = Rect(0, 0, projectW, projectH)
            val dstRect = Rect(0, 0, width, height)
            val pixels = IntArray(width * height)
            val yuv = ByteArray(width * height * 3 / 2)
            val frameDurationUs = (1_000_000.0 / fps).toLong().coerceAtLeast(1L)
            val audioChunk = (sampleRate / fps).toInt().coerceAtLeast(256)

            fun renderFrame(t: Double): Boolean {
                NativeEngine.nativeSeek(t)
                if (!NativeEngine.nativeRenderFrame()) return false
                if (!NativeEngine.nativeCopyFrame(sourceBitmap)) return false
                if (outCanvas != null) {
                    outCanvas.drawColor(Color.BLACK)
                    outCanvas.drawBitmap(sourceBitmap, srcRect, dstRect, scalePaint)
                }
                outBitmap.getPixels(pixels, 0, width, 0, 0, width, height)
                return true
            }

            fun writeSample(track: Int, codec: MediaCodec, index: Int) {
                val buffer = codec.getOutputBuffer(index) ?: return
                if (info.size <= 0) return
                if ((info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) return
                buffer.position(info.offset)
                buffer.limit(info.offset + info.size)
                if (muxerStarted) {
                    muxer.writeSampleData(track, buffer, info)
                } else {
                    val bytes = ByteArray(info.size)
                    buffer.get(bytes)
                    pending.add(Pending(track, bytes, info.presentationTimeUs, info.flags))
                }
            }

            fun drain(codec: MediaCodec, isVideo: Boolean, track: () -> Int): Boolean {
                var eos = false
                while (true) {
                    val index = codec.dequeueOutputBuffer(info, 0L)
                    if (index == MediaCodec.INFO_TRY_AGAIN_LATER) break
                    if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        if (!muxerStarted) {
                            val added = muxer.addTrack(codec.outputFormat)
                            if (isVideo) videoTrack = added else audioTrack = added
                        }
                        continue
                    }
                    if (index < 0) continue
                    writeSample(track(), codec, index)
                    if (info.size > 0) {
                        if (isVideo) framesWritten++ else audioMuxed = true
                    }
                    eos = eos || (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0
                    codec.releaseOutputBuffer(index, false)
                }
                return eos
            }

            fun startMuxerIfReady() {
                if (muxerStarted || videoTrack < 0) return
                if (audioCodec != null && audioTrack < 0) return
                muxer.start()
                muxerStarted = true
                for (p in pending) {
                    val direct = ByteBuffer.allocateDirect(p.data.size)
                    direct.put(p.data).flip()
                    val bi = MediaCodec.BufferInfo()
                    bi.set(0, p.data.size, p.ptsUs, p.flags)
                    muxer.writeSampleData(p.track, direct, bi)
                }
                pending.clear()
            }

            var framesQueued = 0
            var audioFed = 0L
            var audioEos = audioCodec == null
            var videoEosQueued = false
            var videoDone = false
            val pcm = FloatArray(audioChunk * channels)
            val audioBytes = ByteArray(audioChunk * channels * 2)

            while (!videoDone) {
                if (isCancelled()) {
                    runCatching { outFile.delete() }
                    return Result(
                        null, framesWritten, audioMuxed, null, note,
                        System.currentTimeMillis() - t0, cancelled = true,
                    )
                }

                if (framesQueued < totalFrames) {
                    val inIndex = firstEncoder.dequeueInputBuffer(5_000L)
                    if (inIndex >= 0) {
                        val buffer = firstEncoder.getInputBuffer(inIndex)!!
                        val t = start + framesQueued.toDouble() / fps
                        if (!renderFrame(t)) {
                            return Result(
                                null, framesQueued, audioMuxed,
                                "Engine could not render frame $framesQueued", note,
                                System.currentTimeMillis() - t0,
                            )
                        }
                        rgbaToNv12(pixels, width, height, yuv)
                        buffer.clear()
                        buffer.put(yuv)
                        firstEncoder.queueInputBuffer(
                            inIndex, 0, yuv.size, framesQueued * frameDurationUs, 0,
                        )
                        framesQueued++
                        onProgress(0.85f * framesQueued / totalFrames)
                    }
                } else if (!videoEosQueued) {
                    val inIndex = firstEncoder.dequeueInputBuffer(5_000L)
                    if (inIndex >= 0) {
                        firstEncoder.queueInputBuffer(
                            inIndex, 0, 0, framesQueued * frameDurationUs,
                            MediaCodec.BUFFER_FLAG_END_OF_STREAM,
                        )
                        videoEosQueued = true
                    }
                }

                if (!audioEos && audioCodec != null) {
                    val audioTime = audioFed.toDouble() / sampleRate
                    if (start + audioTime >= end) {
                        val aIn = audioCodec.dequeueInputBuffer(5_000L)
                        if (aIn >= 0) {
                            audioCodec.queueInputBuffer(
                                aIn, 0, 0, framesQueued * frameDurationUs,
                                MediaCodec.BUFFER_FLAG_END_OF_STREAM,
                            )
                            audioEos = true
                        }
                    } else {
                        NativeEngine.nativeSeek(start + audioTime)
                        val read = if (NativeEngine.nativeReadAudioPcm(pcm, audioChunk, channels)) audioChunk else 0
                        val aIn = audioCodec.dequeueInputBuffer(5_000L)
                        if (aIn >= 0 && read > 0) {
                            val sb = ByteBuffer.wrap(audioBytes).order(ByteOrder.LITTLE_ENDIAN)
                            var s = 0
                            while (s < read * channels) {
                                sb.putShort(s, (pcm[s].coerceIn(-1f, 1f) * 32767f).toInt().toShort())
                                s++
                            }
                            val ab = audioCodec.getInputBuffer(aIn)!!
                            ab.clear()
                            ab.put(audioBytes, 0, read * channels * 2)
                            audioCodec.queueInputBuffer(
                                aIn, 0, read * channels * 2,
                                audioFed * 1_000_000L / sampleRate, 0,
                            )
                            audioFed += read
                        }
                    }
                }

                val vDone = drain(firstEncoder, true) { videoTrack }
                if (audioCodec != null) drain(audioCodec, false) { audioTrack }
                startMuxerIfReady()
                if (vDone && videoEosQueued) videoDone = true
            }

            if (audioCodec != null && !audioEos) {
                val aIn = audioCodec.dequeueInputBuffer(5_000L)
                if (aIn >= 0) {
                    audioCodec.queueInputBuffer(
                        aIn, 0, 0, framesQueued * frameDurationUs,
                        MediaCodec.BUFFER_FLAG_END_OF_STREAM,
                    )
                }
            }
            if (audioCodec != null && audioTrack >= 0) {
                var guard = 0
                while (guard++ < 500) {
                    val index = audioCodec.dequeueOutputBuffer(info, 5_000L)
                    if (index == MediaCodec.INFO_TRY_AGAIN_LATER) break
                    if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) continue
                    if (index < 0) continue
                    writeSample(audioTrack, audioCodec, index)
                    if (info.size > 0) audioMuxed = true
                    val eos = (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0
                    audioCodec.releaseOutputBuffer(index, false)
                    if (eos) break
                }
            }

            if (outBitmap !== sourceBitmap) outBitmap.recycle()
            sourceBitmap.recycle()
            onProgress(1f)
            return Result(
                outFile, framesWritten, audioMuxed, null, note,
                System.currentTimeMillis() - t0,
            )
        } catch (t: Throwable) {
            runCatching { outFile.delete() }
            return Result(
                null, framesWritten, audioMuxed,
                t.message ?: t.javaClass.simpleName, note,
                System.currentTimeMillis() - t0,
            )
        } finally {
            runCatching { videoCodec?.stop() }
            runCatching { videoCodec?.release() }
            runCatching { audioCodec?.stop() }
            runCatching { audioCodec?.release() }
            if (muxerStarted) runCatching { muxer?.stop() }
            runCatching { muxer?.release() }
            if (proxiesWereOn) NativeEngine.nativeProxySetEnabled(true)
            if (previewScaleWas < 0.999f) NativeEngine.nativePreviewScaleSet(previewScaleWas)
        }
    }

    /** ARGB ints → NV12 (BT.601, full range). */
    private fun rgbaToNv12(pixels: IntArray, width: Int, height: Int, out: ByteArray) {
        val frameSize = width * height
        var yIndex = 0
        var uvIndex = frameSize
        var i = 0
        while (i < pixels.size) {
            val p = pixels[i]
            val r = (p shr 16) and 0xFF
            val g = (p shr 8) and 0xFF
            val b = p and 0xFF
            val y = ((66 * r + 129 * g + 25 * b + 128) shr 8) + 16
            out[yIndex++] = y.coerceIn(16, 235).toByte()
            if ((i / width) % 2 == 0 && (i % width) % 2 == 0 && uvIndex + 1 < out.size) {
                val u = ((-38 * r - 74 * g + 112 * b + 128) shr 8) + 128
                val v = ((112 * r - 94 * g - 18 * b + 128) shr 8) + 128
                out[uvIndex++] = u.coerceIn(0, 255).toByte()
                out[uvIndex++] = v.coerceIn(0, 255).toByte()
            }
            i++
        }
    }

    companion object {
        /** Hard ceiling so a bad settings payload cannot run for hours. */
        const val MAX_DURATION_SEC = 120.0
        const val MAX_FRAMES = 3600 // 120s @ 30fps
    }
}
