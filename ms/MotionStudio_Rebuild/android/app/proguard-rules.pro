# JNI entry points are looked up by their mangled Java name
# (Java_com_motionstudio_app_native_NativeEngine_nativeFoo), so neither the class
# nor its native methods may be renamed, even though nothing in Kotlin calls them
# across a language boundary R8 can see.
-keep class com.motionstudio.app.native.NativeEngine { *; }
-keepclasseswithmembernames class * {
    native <methods>;
}

# Native C++ UI screen (libmotionstudio_ui.so): its JNI entry points and the
# @JvmStatic callbacks (onPickRequest / onKeyboard / onSaveDone) are looked up
# by name from C++, so neither class may be renamed or stripped.
-keep class com.motionstudio.app.nativeui.NativeUi { *; }
-keep class com.motionstudio.app.nativeui.NativeUiActivity { *; }

# JavascriptInterface methods are discovered by name from the WebView. If R8
# renames them the bridge silently breaks on release builds.
-keepclassmembers class com.motionstudio.app.MainActivity$EngineBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.motionstudio.app.MainActivity$EngineBridge { *; }

# FileProvider used to share exported MP4s.
-keep class androidx.core.content.FileProvider { *; }

# Keep the metadata Compose and Kotlin reflection read at runtime.
-keepattributes *Annotation*, Signature, InnerClasses, EnclosingMethod
