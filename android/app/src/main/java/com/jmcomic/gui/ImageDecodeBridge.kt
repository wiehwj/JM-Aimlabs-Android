package com.jmcomic.gui

import android.graphics.Bitmap
import android.graphics.BitmapFactory

/**
 * Android 平台图像解码桥（Python 侧通过 Chaquopy 调用）。
 *
 * ---------------- 为什么需要它 ----------------
 * 1. 禁漫的图片是 **WebP**（`RIFF....WEBP`）。
 * 2. Chaquopy 的 Pillow **没有编译 WebP 支持**：
 *    其原生模块只有 _imaging / _imagingft / _imagingmath / _imagingmorph /
 *    _imagingtk，依赖的原生库只有 libfreetype / libjpeg / libyaml，
 *    **缺少 PIL/_webp.so**。
 * 3. jmcomic 的解密算法（禁漫图片是按行分段打乱的）必须拿到真实像素才能还原：
 *        w, h = img_src.size
 *        img_decode = Image.new("RGB", (w, h))
 *        img_decode.paste(img_src.crop(...), ...)
 *    所以「跳过 PIL」是做不到的，只能给它一个能打开的图。
 *
 * Android 系统自带的 BitmapFactory 原生支持 WebP（有损 API 14+，无损/透明 API 18+），
 * 所以这里用平台解码器把图片转成裸 RGB，再交给 Python 组装成 PIL.Image，
 * jmcomic 后续的 crop/paste/save 就完全正常了。
 *
 * ---------------- 数据格式 ----------------
 * 返回 byte[]：
 *     [0..3]  宽 w，大端 uint32
 *     [4..7]  高 h，大端 uint32
 *     [8..]   RGB 原始像素，长度 = w * h * 3，按行优先
 * 解码失败返回 null（Python 侧会回退到原来的报错路径）。
 */
object ImageDecodeBridge {

    @JvmStatic
    fun decodeToRaw(bytes: ByteArray?): ByteArray? {
        if (bytes == null || bytes.isEmpty()) return null
        var bmp: Bitmap? = null
        return try {
            bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
            if (bmp == null) return null

            val w = bmp.width
            val h = bmp.height
            if (w <= 0 || h <= 0) return null

            val pixels = IntArray(w * h)
            bmp.getPixels(pixels, 0, w, 0, 0, w, h)

            val out = ByteArray(8 + w * h * 3)
            out[0] = (w ushr 24).toByte()
            out[1] = (w ushr 16).toByte()
            out[2] = (w ushr 8).toByte()
            out[3] = w.toByte()
            out[4] = (h ushr 24).toByte()
            out[5] = (h ushr 16).toByte()
            out[6] = (h ushr 8).toByte()
            out[7] = h.toByte()

            var p = 8
            for (px in pixels) {
                out[p++] = ((px shr 16) and 0xFF).toByte()   // R
                out[p++] = ((px shr 8) and 0xFF).toByte()    // G
                out[p++] = (px and 0xFF).toByte()            // B
            }
            out
        } catch (t: Throwable) {
            null
        } finally {
            try {
                bmp?.recycle()
            } catch (ignore: Throwable) {
            }
        }
    }

    /**
     * 简单探活：Python 侧用它判断「当前环境是否具备平台解码能力」，
     * 只有可用时才会去给 jmcomic 打补丁（桌面版因此完全不受影响）。
     */
    @JvmStatic
    fun isAvailable(): Boolean = true
}
