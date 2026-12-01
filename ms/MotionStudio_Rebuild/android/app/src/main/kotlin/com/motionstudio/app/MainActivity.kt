package com.motionstudio.app

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Bundle
import android.view.KeyEvent
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.IOException

/**
 * The app's only screen: a WebView over the TypeScript/Tailwind UI.
 *
 * The UI is the Vite build copied into `assets/web` (index.html plus the hashed
 * bundles), served from an https origin instead of `file://` so ES modules and
 * relative fetches behave the way they do in a browser. Every request to that
 * origin is answered from the APK; nothing leaves the device. The engine bridge
 * (`native/NativeEngine.kt`) is untouched — this activity only renders the UI.
 *
 * `/api/...` calls made by the UI are for the Node dev server, which is not
 * bundled, so they fail here and the UI runs without them.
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
        webView.destroy()
        super.onDestroy()
    }

    /** Answers `https://WEB_HOST/...` out of `assets/web/...`. */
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
            // Client-side routes have no file of their own; the SPA entry handles them.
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
        // Any unresolvable https host works; requests are intercepted before DNS.
        const val HOST = "appassets.androidplatform.net"
        const val INDEX = "index.html"
    }
}
