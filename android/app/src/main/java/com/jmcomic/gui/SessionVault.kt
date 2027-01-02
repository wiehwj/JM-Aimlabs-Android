package com.jmcomic.gui

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import java.io.File
import java.io.FileOutputStream
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * 账号会话 / 本子之神 API Key 安全存储：密钥驻留 Android Keystore，
 * 磁盘只保存 AES-GCM 密文。
 *
 * Python 侧通过 Chaquopy 调用 save/load/clear，不把密码、Cookie 或 JWT
 * 写入普通配置文件。
 */
object SessionVault {
    private const val TAG = "SessionVault"
    private const val KEY_ALIAS = "jm_aimlabs_session_v1"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val IV_BYTES = 12
    private const val TAG_BITS = 128

    private fun createKey(bits: Int): SecretKey {
        val generator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore"
        )
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(bits)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = keyStore.getKey(KEY_ALIAS, null) as? SecretKey
        if (existing != null) {
            return existing
        }
        return try {
            createKey(256)
        } catch (t: Throwable) {
            createKey(128)
        }
    }

    @JvmStatic
    fun save(dirPath: String, name: String, value: String): Boolean {
        return try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
            val iv = cipher.iv
            val encrypted = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
            val payload = ByteArray(iv.size + encrypted.size)
            System.arraycopy(iv, 0, payload, 0, iv.size)
            System.arraycopy(encrypted, 0, payload, iv.size, encrypted.size)

            val dir = File(dirPath)
            if (!dir.exists() && !dir.mkdirs()) {
                return false
            }
            val target = File(dir, name)
            val tmp = File(dir, name + ".tmp")
            FileOutputStream(tmp).use { out ->
                out.write(
                    Base64.encodeToString(payload, Base64.NO_WRAP)
                        .toByteArray(Charsets.UTF_8)
                )
                out.flush()
                out.fd.sync()
            }
            if (!tmp.renameTo(target)) {
                // Linux/Android 同目录 rename 会原子替换旧目标；仅在文件系统
                // 不支持覆盖改名时回退为“旧文件 -> 备份 -> 新文件”，失败时
                // 恢复备份，绝不先删除唯一的旧密文。
                val backup = File(dir, name + ".bak")
                if (backup.exists()) backup.delete()
                val hadTarget = target.exists()
                if (hadTarget && !target.renameTo(backup)) {
                    tmp.delete()
                    return false
                }
                if (!tmp.renameTo(target)) {
                    if (hadTarget && !target.exists()) {
                        backup.renameTo(target)
                    }
                    tmp.delete()
                    return false
                }
                if (backup.exists()) backup.delete()
            }
            true
        } catch (t: Throwable) {
            Log.w(TAG, "session vault save failed", t)
            false
        }
    }

    @JvmStatic
    fun load(dirPath: String, name: String): String? {
        return try {
            var file = File(dirPath, name)
            val backup = File(dirPath, name + ".bak")
            if (!file.isFile && backup.isFile) {
                // 上次原子替换在极端文件系统上中断时自动恢复旧密文。
                if (backup.renameTo(file)) {
                    file = File(dirPath, name)
                }
            }
            if (!file.isFile) {
                return null
            }
            val payload = Base64.decode(file.readBytes(), Base64.NO_WRAP)
            if (payload.size <= IV_BYTES) {
                return null
            }
            val iv = payload.copyOfRange(0, IV_BYTES)
            val encrypted = payload.copyOfRange(IV_BYTES, payload.size)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(
                Cipher.DECRYPT_MODE,
                getOrCreateKey(),
                GCMParameterSpec(TAG_BITS, iv)
            )
            String(cipher.doFinal(encrypted), Charsets.UTF_8)
        } catch (t: Throwable) {
            Log.w(TAG, "session vault load failed", t)
            null
        }
    }

    @JvmStatic
    fun clear(dirPath: String, name: String) {
        try {
            val file = File(dirPath, name)
            if (file.exists()) {
                file.delete()
            }
            val tmp = File(dirPath, name + ".tmp")
            if (tmp.exists()) {
                tmp.delete()
            }
            val backup = File(dirPath, name + ".bak")
            if (backup.exists()) {
                backup.delete()
            }
        } catch (_: Throwable) {
            // 退出登录不能因清理失败阻断；内存态仍会立即清空。
        }
    }
}
