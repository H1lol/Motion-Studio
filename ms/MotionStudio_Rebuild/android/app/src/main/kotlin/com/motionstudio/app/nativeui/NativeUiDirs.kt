package com.motionstudio.app.nativeui

import android.content.Context
import android.util.Log
import com.motionstudio.app.R
import java.io.File
import java.io.FileOutputStream

/**
 * Copies the UI fonts, engine text fonts and Look LUTs out of the APK into app
 * storage, because the C++ text renderer reads plain files, not assets or raw
 * resources. Each file is copied once and refreshed when its size differs.
 */
object NativeUiDirs {

    class Dirs(val uiFonts: String, val textFonts: String, val looks: String)

    fun ensure(context: Context): Dirs {
        val root = File(context.filesDir, "native_ui")
        val fonts = File(root, "fonts")
        val text = File(root, "text")
        val looks = File(root, "looks")
        fonts.mkdirs()
        text.mkdirs()
        looks.mkdirs()
        // The UI face files live in res/font, so they are read as raw resources.
        copyResource(context, R.font.inter_regular, File(fonts, "inter_regular.ttf"))
        copyResource(context, R.font.inter_medium, File(fonts, "inter_medium.ttf"))
        copyResource(context, R.font.inter_semibold, File(fonts, "inter_semibold.ttf"))
        copyResource(context, R.font.inter_bold, File(fonts, "inter_bold.ttf"))
        copyResource(context, R.font.jbmono_regular, File(fonts, "jbmono_regular.ttf"))
        copyAssetDir(context, "text", text)
        copyAssetDir(context, "looks", looks)
        return Dirs(fonts.absolutePath, text.absolutePath, looks.absolutePath)
    }

    private fun copyResource(context: Context, resId: Int, dst: File) {
        try {
            context.resources.openRawResource(resId).use { input ->
                writeIfChanged(input.readBytes(), dst)
            }
        } catch (t: Throwable) {
            Log.e("MotionStudio", "cannot unpack UI font ${dst.name}", t)
        }
    }

    private fun copyAssetDir(context: Context, assetDir: String, dstDir: File) {
        val names = try {
            context.assets.list(assetDir) ?: emptyArray()
        } catch (t: Throwable) {
            emptyArray()
        }
        for (name in names) {
            val dst = File(dstDir, name)
            try {
                context.assets.open("$assetDir/$name").use { input ->
                    writeIfChanged(input.readBytes(), dst)
                }
            } catch (t: Throwable) {
                Log.e("MotionStudio", "cannot unpack asset $assetDir/$name", t)
            }
        }
    }

    private fun writeIfChanged(bytes: ByteArray, dst: File) {
        if (dst.isFile && dst.length() == bytes.size.toLong()) return
        val tmp = File(dst.parentFile, dst.name + ".tmp")
        FileOutputStream(tmp).use { it.write(bytes) }
        if (!tmp.renameTo(dst)) {
            dst.delete()
            tmp.renameTo(dst)
        }
    }
}
