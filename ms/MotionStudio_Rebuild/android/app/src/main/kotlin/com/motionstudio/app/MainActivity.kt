package com.motionstudio.app

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Bundle
import android.view.KeyEvent
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import com.motionstudio.app.native.NativeEngine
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
            settings.allowContentAccess = false
            settings.mediaPlaybackRequiresUserGesture = false
            // Required for some Chromium builds to keep the interface after navigation.
            settings.domStorageEnabled = true
            addJavascriptInterface(EngineBridge(), "MotionStudioNative")
            webViewClient = AssetClient()
        }
        setContentView(webView)
        if (savedInstanceState == null) {
            webView.loadUrl("https://$HOST/$INDEX")
        } else {
            webView.restoreState(savedInstanceState)
        }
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
        try {
            if (NativeEngine.available) NativeEngine.nativeShutdown()
        } catch (_: Throwable) {
        }
        webView.destroy()
        super.onDestroy()
    }

    /**
     * Thin JSON-in/JSON-out surface for the web UI. Keep methods small and
     * exception-safe: a thrown error from JNI must not crash the WebView thread.
     */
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
    }

    private inner class AssetClient : WebViewClient() {
        override fun shouldInterceptRequest(
            view: WebView,
            request: WebResourceRequest,
        ): WebResourceResponse? {
            if (request.url.host != HOST) return null
            return openAsset(request.url.path.orEmpty())
        }
    }

    private fun openAsset(path: String): WebResourceResponse? {
        val name = path.removePrefix("/").ifEmpty { INDEX }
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
