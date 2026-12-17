package com.motionstudio.app

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.util.Base64
import android.view.KeyEvent
import android.view.ViewGroup
import android.view.WindowInsets
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebResourceResponse
import android.webkit.WebChromeClient
import android.webkit.ValueCallback
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.content.FileProvider
import com.motionstudio.app.export.BridgeExporter
import com.motionstudio.app.export.ExportSettings
import com.motionstudio.app.native.NativeEngine
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import org.json.JSONObject

/**
 * The app's only screen: a WebView over the TypeScript/Tailwind UI, plus a
 * JavascriptInterface that forwards engine calls into NativeEngine (JNI).
 *
 * The UI is the Vite build in assets/web, served from an https origin so ES
 * modules work. On device, window.MotionStudioNative replaces the Node
 * /api/engine routes used in desktop development.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    // Android WebView does not open <input type="file"> without a WebChromeClient.
    // Keep the callback until the system document picker returns a URI selection.
    private var pendingFileChooser: ValueCallback<Array<Uri>>? = null
    private val fileChooserRequestCode = 0x4D53

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            )
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            // SAF-selected content:// URIs are needed by WebView's file input.
            // Local bundled assets remain origin-locked by AssetClient below.
            settings.allowContentAccess = true
            settings.allowFileAccessFromFileURLs = false
            settings.allowUniversalAccessFromFileURLs = false
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.setSupportMultipleWindows(false)
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            settings.mediaPlaybackRequiresUserGesture = false
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                settings.safeBrowsingEnabled = true
            }
            addJavascriptInterface(EngineBridge(), "MotionStudioNative")
            webViewClient = AssetClient()
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    view: WebView,
                    filePathCallback: ValueCallback<Array<Uri>>,
                    fileChooserParams: FileChooserParams,
                ): Boolean {
                    // A second picker request must not strand the previous callback.
                    pendingFileChooser?.onReceiveValue(null)
                    pendingFileChooser = filePathCallback
                    return try {
                        startActivityForResult(
                            fileChooserParams.createIntent(),
                            fileChooserRequestCode,
                        )
                        true
                    } catch (_: Exception) {
                        pendingFileChooser = null
                        filePathCallback.onReceiveValue(null)
                        false
                    }
                }
            }
        }
        setContentView(webView)
        // Android 15 (targetSdk 35) draws apps edge to edge, so without this the
        // top bar would sit under the clock and the bottom dock under the
        // gesture bar. Inset the WebView by the system bars and display cutout.
        // Android WebView reports env(safe-area-inset-*) as 0, so padding the
        // view itself is the reliable fix. Older Android versions already fit
        // the content inside the system bars and report zero insets here.
        webView.setOnApplyWindowInsetsListener { view, insets ->
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                val bars = insets.getInsets(
                    WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout(),
                )
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            } else {
                @Suppress("DEPRECATION")
                view.setPadding(
                    insets.systemWindowInsetLeft,
                    insets.systemWindowInsetTop,
                    insets.systemWindowInsetRight,
                    insets.systemWindowInsetBottom,
                )
            }
            insets
        }
        if (savedInstanceState == null) {
            webView.loadUrl("https://$HOST/$INDEX")
        } else {
            webView.restoreState(savedInstanceState)
        }
    }

    @Deprecated("Deprecated in Android API; retained for WebView file chooser compatibility")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != fileChooserRequestCode) return
        val callback = pendingFileChooser ?: return
        pendingFileChooser = null
        val results = if (resultCode == RESULT_OK) {
            WebChromeClient.FileChooserParams.parseResult(resultCode, data)
        } else {
            null
        }
        callback.onReceiveValue(results)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean {
        if (keyCode == KeyEvent.KEYCODE_BACK && webView.canGoBack()) {
            webView.goBack()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onDestroy() {
        pendingFileChooser?.onReceiveValue(null)
        pendingFileChooser = null
        try {
            if (NativeEngine.available) NativeEngine.nativeShutdown()
        } catch (_: Throwable) {
        }
        webView.destroy()
        super.onDestroy()
    }

    private inner class EngineBridge {
        @JavascriptInterface
        fun health(): String {
            return try {
                JSONObject()
                    .put("ok", NativeEngine.available)
                    .put("engine", if (NativeEngine.available) "native" else "unavailable")
                    .put("decoderBackend", if (NativeEngine.available) {
                        try { NativeEngine.nativeDecoderBackend() } catch (_: Throwable) { "unknown" }
                    } else "none")
                    .put("error", NativeEngine.loadError ?: JSONObject.NULL)
                    .toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message ?: "health failed").toString()
            }
        }

        @JavascriptInterface
        fun init(width: Int, height: Int): String {
            return try {
                if (!NativeEngine.available) {
                    return JSONObject().put("ok", false).put("error", NativeEngine.loadError ?: "native missing").toString()
                }
                val ok = NativeEngine.nativeInit(width, height)
                JSONObject().put("ok", ok).toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message ?: "init failed").toString()
            }
        }

        @JavascriptInterface
        fun newProject(name: String, width: Int, height: Int, fps: Double): String {
            return try {
                if (!NativeEngine.available) {
                    return JSONObject().put("ok", false).put("error", "native missing").toString()
                }
                val ok = NativeEngine.nativeNewProject(name, width, height, fps)
                JSONObject().put("ok", ok).toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message ?: "newProject failed").toString()
            }
        }

        @JavascriptInterface
        fun loadProject(json: String): String {
            return try {
                if (!NativeEngine.available) {
                    return JSONObject().put("ok", false).put("error", "native missing").toString()
                }
                val ok = NativeEngine.nativeProjectLoad(json)
                JSONObject().put("ok", ok).toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message ?: "load failed").toString()
            }
        }

        @JavascriptInterface
        fun projectJson(): String {
            return try {
                if (!NativeEngine.available) {
                    return JSONObject().put("ok", false).put("error", "native missing").toString()
                }
                JSONObject()
                    .put("ok", true)
                    .put("msprojJson", NativeEngine.nativeProjectToJson())
                    .toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message ?: "projectJson failed").toString()
            }
        }

        @JavascriptInterface
        fun executeCommand(command: String): String {
            return try {
                if (!NativeEngine.available) {
                    return JSONObject().put("ok", false).put("error", "native missing").toString()
                }
                if (command.length > 4096) {
                    return JSONObject().put("ok", false).put("error", "command is too long (maximum 4096 characters)").toString()
                }
                val output = NativeEngine.nativeTerminalExecute(command)
                JSONObject()
                    .put("ok", !output.startsWith("error:"))
                    .put("output", output)
                    .toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message ?: "command failed").toString()
            }
        }

        @JavascriptInterface
        fun seek(seconds: Double): String {
            return try {
                if (!NativeEngine.available) return JSONObject().put("ok", false).toString()
                NativeEngine.nativeSeek(seconds)
                JSONObject().put("ok", true).toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message).toString()
            }
        }

        @JavascriptInterface
        fun play(): String {
            return try {
                if (!NativeEngine.available) return JSONObject().put("ok", false).toString()
                NativeEngine.nativePlay()
                JSONObject().put("ok", true).toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message).toString()
            }
        }

        @JavascriptInterface
        fun pause(): String {
            return try {
                if (!NativeEngine.available) return JSONObject().put("ok", false).toString()
                NativeEngine.nativePause()
                JSONObject().put("ok", true).toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message).toString()
            }
        }

        @JavascriptInterface
        fun renderSignature(): String {
            return try {
                if (!NativeEngine.available) return JSONObject().put("ok", false).toString()
                JSONObject()
                    .put("ok", true)
                    .put("signature", NativeEngine.nativeRenderSignature())
                    .toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message).toString()
            }
        }

        @JavascriptInterface
        fun renderFrame(): String {
            return try {
                if (!NativeEngine.available) {
                    return JSONObject().put("ok", false).put("error", "native missing").toString()
                }
                val rendered = NativeEngine.nativeRenderFrame()
                val size = IntArray(2)
                val hasSize = NativeEngine.nativePreviewFrameSize(size)
                JSONObject()
                    .put("ok", rendered)
                    .put("width", if (hasSize) size[0] else 0)
                    .put("height", if (hasSize) size[1] else 0)
                    .put("decoderBackend", try { NativeEngine.nativeDecoderBackend() } catch (_: Throwable) { "unknown" })
                    .put("signature", NativeEngine.nativeRenderSignature())
                    .toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message ?: "render failed").toString()
            }
        }

        @JavascriptInterface
        fun renderFramePng(): String {
            return try {
                if (!NativeEngine.available) {
                    return JSONObject().put("ok", false).put("error", "native missing").toString()
                }
                val rendered = NativeEngine.nativeRenderFrame()
                if (!rendered) {
                    return JSONObject().put("ok", false).put("error", "renderFrame returned false").toString()
                }
                val size = IntArray(2)
                if (!NativeEngine.nativePreviewFrameSize(size) || size[0] <= 0 || size[1] <= 0) {
                    return JSONObject().put("ok", false).put("error", "no preview size").toString()
                }
                val w = size[0]
                val h = size[1]
                // PNG capture temporarily holds the native frame, Bitmap,
                // compressed bytes and base64 string. Bound allocation first.
                val frameBytes = w.toLong() * h.toLong() * 4L
                val maxFrameBytes = 48L * 1024L * 1024L
                if (w > 8192 || h > 8192 || frameBytes <= 0L || frameBytes > maxFrameBytes) {
                    return JSONObject()
                        .put("ok", false)
                        .put("error", "Preview frame is too large for safe PNG capture. Lower preview resolution and try again.")
                        .toString()
                }
                val bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
                try {
                    if (!NativeEngine.nativeCopyFrame(bitmap)) {
                        return JSONObject().put("ok", false).put("error", "copyFrame failed").toString()
                    }
                    val stream = ByteArrayOutputStream()
                    if (!bitmap.compress(Bitmap.CompressFormat.PNG, 90, stream)) {
                        return JSONObject().put("ok", false).put("error", "png compress failed").toString()
                    }
                    val b64 = Base64.encodeToString(stream.toByteArray(), Base64.NO_WRAP)
                    JSONObject()
                        .put("ok", true)
                        .put("width", w)
                        .put("height", h)
                        .put("framePngDataUrl", "data:image/png;base64,$b64")
                        .put("decoderBackend", try { NativeEngine.nativeDecoderBackend() } catch (_: Throwable) { "unknown" })
                        .put("signature", NativeEngine.nativeRenderSignature())
                        .toString()
                } finally {
                    bitmap.recycle()
                }
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message ?: "renderFramePng failed").toString()
            }
        }

        @JavascriptInterface
        fun previewState(): String {
            return try {
                if (!NativeEngine.available) return JSONObject().put("ok", false).toString()
                val state = NativeEngine.nativePreviewState()
                JSONObject()
                    .put("ok", true)
                    .put("time", if (state.size > 0) state[0] else 0.0)
                    .put("width", if (state.size > 1) state[1].toInt() else 0)
                    .put("height", if (state.size > 2) state[2].toInt() else 0)
                    .put("playing", if (state.size > 3) state[3] > 0.5 else false)
                    .toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message).toString()
            }
        }

        // ---- Editing primitives -----------------------------------------------

        @JavascriptInterface
        fun undo(): String {
            return try {
                if (!NativeEngine.available) return JSONObject().put("ok", false).toString()
                JSONObject().put("ok", NativeEngine.nativeUndo()).toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message).toString()
            }
        }

        @JavascriptInterface
        fun redo(): String {
            return try {
                if (!NativeEngine.available) return JSONObject().put("ok", false).toString()
                JSONObject().put("ok", NativeEngine.nativeRedo()).toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message).toString()
            }
        }

        @JavascriptInterface
        fun importMedia(path: String): String {
            return try {
                if (!NativeEngine.available) return JSONObject().put("ok", false).put("error", "native missing").toString()
                val id = NativeEngine.nativeImportMedia(path)
                JSONObject().put("ok", id > 0).put("mediaId", id).toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message).toString()
            }
        }

        @JavascriptInterface
        fun addClip(trackId: Int, mediaId: Int, start: Double, duration: Double): String {
            return try {
                if (!NativeEngine.available) return JSONObject().put("ok", false).toString()
                val id = NativeEngine.nativeAddClip(trackId, mediaId, start, duration)
                JSONObject().put("ok", id > 0).put("clipId", id).toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message).toString()
            }
        }

        @JavascriptInterface
        fun effectAdd(trackId: Int, clipId: Int, baseId: String): String {
            return try {
                if (!NativeEngine.available) return JSONObject().put("ok", false).toString()
                val index = NativeEngine.nativeEffectAdd(trackId, clipId, baseId)
                JSONObject().put("ok", index >= 0).put("index", index).toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message).toString()
            }
        }

        @JavascriptInterface
        fun effectSetParam(trackId: Int, clipId: Int, index: Int, name: String, value: Float): String {
            return try {
                if (!NativeEngine.available) return JSONObject().put("ok", false).toString()
                val ok = NativeEngine.nativeEffectSetParam(trackId, clipId, index, name, value)
                JSONObject().put("ok", ok).toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message).toString()
            }
        }

        @JavascriptInterface
        fun effectSetEnabled(trackId: Int, clipId: Int, index: Int, enabled: Boolean): String {
            return try {
                if (!NativeEngine.available) return JSONObject().put("ok", false).toString()
                val ok = NativeEngine.nativeEffectSetEnabled(trackId, clipId, index, enabled)
                JSONObject().put("ok", ok).toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message).toString()
            }
        }

        @JavascriptInterface
        fun effectRemove(trackId: Int, clipId: Int, index: Int): String {
            return try {
                if (!NativeEngine.available) return JSONObject().put("ok", false).toString()
                val ok = NativeEngine.nativeEffectRemove(trackId, clipId, index)
                JSONObject().put("ok", ok).toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message).toString()
            }
        }

        /**
         * Full device export driven only by NativeEngine + MediaCodec.
         *
         * Expected JSON (fields optional):
         * {
         *   "width": 1280, "height": 720, "fps": 30,
         *   "bitrateMbps": 8, "codec": "h264" | "hevc",
         *   "startSec": 0, "endSec": 0,
         *   "outputName": "export.mp4",
         *   "project": { ... },
         *   "timelineEnd": 12.5   // preferred; falls back to endSec or 10s
         * }
         */
        @JavascriptInterface
        fun export(json: String): String {
            return try {
                if (!NativeEngine.available) {
                    return JSONObject().put("ok", false).put("error", "native missing").toString()
                }
                val root = JSONObject(json)

                if (root.has("project")) {
                    val projectStr = root.getJSONObject("project").toString()
                    if (!NativeEngine.nativeProjectLoad(projectStr)) {
                        return JSONObject().put("ok", false).put("error", "project load failed before export").toString()
                    }
                }

                val width = root.optInt("width", 1280).coerceIn(16, 3840)
                val height = root.optInt("height", 720).coerceIn(16, 2160)
                val fps = root.optDouble("fps", 30.0).coerceIn(1.0, 60.0)
                val bitrateMbps = root.optDouble("bitrateMbps", 8.0).coerceIn(0.5, 60.0)
                val codecName = root.optString("codec", "h264").lowercase()
                val codec = if (codecName.contains("hevc") || codecName.contains("h265"))
                    ExportSettings.Codec.HEVC else ExportSettings.Codec.H264
                val startSec = root.optDouble("startSec", 0.0).coerceAtLeast(0.0)
                val endSec = root.optDouble("endSec", 0.0)
                val timelineEnd = root.optDouble("timelineEnd", 0.0)
                    .let { if (it > 0.1) it else endSec.coerceAtLeast(10.0) }
                    .coerceAtLeast(1.0)
                val outputName = root.optString("outputName", "motionstudio_export.mp4")
                    .replace(Regex("[^A-Za-z0-9._-]"), "_")
                    .ifBlank { "motionstudio_export.mp4" }

                val settings = ExportSettings(
                    width = width,
                    height = height,
                    fps = fps,
                    bitrateKbps = (bitrateMbps * 1000).toInt(),
                    codec = codec,
                    startSec = startSec,
                    endSec = endSec,
                )

                val dir = File(cacheDir, "exports").apply { mkdirs() }
                val outFile = File(dir, outputName)
                if (outFile.exists()) outFile.delete()

                val result = BridgeExporter().export(
                    outFile = outFile,
                    settings = settings,
                    timelineEnd = timelineEnd,
                )

                if (result.cancelled) {
                    return JSONObject().put("ok", false).put("error", "cancelled").put("cancelled", true).toString()
                }
                if (result.error != null || result.file == null || !result.file.exists()) {
                    return JSONObject()
                        .put("ok", false)
                        .put("error", result.error ?: "export produced no file")
                        .put("frames", result.frames)
                        .put("elapsedMs", result.elapsedMs)
                        .toString()
                }

                JSONObject()
                    .put("ok", true)
                    .put("fileName", result.file.name)
                    .put("path", result.file.absolutePath)
                    .put("frames", result.frames)
                    .put("hasAudio", result.hasAudio)
                    .put("sizeBytes", result.file.length())
                    .put("elapsedMs", result.elapsedMs)
                    .put("note", result.note ?: JSONObject.NULL)
                    .toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message ?: "export failed").toString()
            }
        }

        /**
         * Opens the system share sheet for a previously exported file (absolute path
         * returned by export()). Uses FileProvider so the receiving app can read it.
         */
        @JavascriptInterface
        fun shareExport(path: String): String {
            return try {
                val file = File(path)
                if (!file.exists() || !file.isFile) {
                    return JSONObject().put("ok", false).put("error", "file not found").toString()
                }
                val uri: Uri = FileProvider.getUriForFile(
                    this@MainActivity,
                    "${packageName}.fileprovider",
                    file,
                )
                val intent = Intent(Intent.ACTION_SEND).apply {
                    type = "video/mp4"
                    putExtra(Intent.EXTRA_STREAM, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                // JavascriptInterface runs on a binder thread; hop to main for the chooser.
                runOnUiThread {
                    startActivity(Intent.createChooser(intent, "Share export"))
                }
                JSONObject().put("ok", true).toString()
            } catch (t: Throwable) {
                JSONObject().put("ok", false).put("error", t.message ?: "share failed").toString()
            }
        }
    }

    private inner class AssetClient : WebViewClient() {
        private fun isAppOrigin(uri: Uri): Boolean =
            uri.scheme == "https" && uri.host == HOST && (uri.port == -1 || uri.port == 443)

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            // The JavaScript bridge is privileged. Never let a link or redirect
            // navigate this WebView onto a page outside the bundled app origin.
            return !isAppOrigin(request.url)
        }

        override fun shouldInterceptRequest(
            view: WebView,
            request: WebResourceRequest,
        ): WebResourceResponse? {
            if (!isAppOrigin(request.url)) {
                // JavaScript interfaces are visible to frames too; block remote
                // scripts, frames, fonts and other cross-origin subresources.
                return WebResourceResponse(
                    "text/plain",
                    "utf-8",
                    403,
                    "Blocked by Motion Studio",
                    emptyMap(),
                    ByteArrayInputStream(ByteArray(0)),
                )
            }
            return openAsset(request.url.path.orEmpty())
        }
    }

    private fun openAsset(path: String): WebResourceResponse? {
        val name = path.removePrefix("/").ifEmpty { INDEX }
        // Uri.path is already percent-decoded. Reject traversal segments before
        // joining a request path to the bundled asset directory.
        val segments = name.split('/')
        if (name.startsWith('/') || '\\' in name ||
            segments.any { it == "." || it == ".." || it.isEmpty() }) {
            return WebResourceResponse(
                "text/plain",
                "utf-8",
                400,
                "Invalid asset path",
                emptyMap(),
                ByteArrayInputStream(ByteArray(0)),
            )
        }
        return try {
            val mime = mimeOf(name)
            WebResourceResponse(mime, if (mime.startsWith("text/")) "utf-8" else null, assets.open("web/$name"))
        } catch (e: IOException) {
            if (name.substringAfterLast('/').contains('.')) null else openAsset(INDEX)
        }
    }

    private fun mimeOf(name: String): String = when (name.substringAfterLast('.', "").lowercase()) {
        "html" -> "text/html"
        "js", "mjs" -> "text/javascript"
        "css" -> "text/css"
        "json" -> "application/json"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "svg" -> "image/svg+xml"
        "webp" -> "image/webp"
        "ico" -> "image/x-icon"
        "ttf" -> "font/ttf"
        "otf" -> "font/otf"
        "woff" -> "font/woff"
        "woff2" -> "font/woff2"
        "wasm" -> "application/wasm"
        "txt" -> "text/plain"
        else -> "application/octet-stream"
    }

    private companion object {
        const val HOST = "appassets.androidplatform.net"
        const val INDEX = "index.html"
    }
}
