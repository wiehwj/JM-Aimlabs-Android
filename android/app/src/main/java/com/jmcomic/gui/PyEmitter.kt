package com.jmcomic.gui

/**
 * Python → Kotlin 的回调出口。
 *
 * Chaquopy 允许 Python 直接调用 Java 对象的公开方法，
 * 所以 Python 侧写 `_emitter.emit(json_string)` 即可把事件推回原生层。
 */
class PyEmitter(private val onEmit: (String) -> Unit) {
    @Suppress("unused") // 由 Python 调用
    fun emit(json: String) {
        try {
            onEmit(json)
        } catch (ignore: Throwable) {
        }
    }
}
