package com.jmcomic.gui

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.util.Log
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * 账号会话安全存储：密钥驻留 Android Keystore，磁盘只保存 AES-GCM 密文。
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
            tmp.writeBytes(
                Base64.encodeToString(payload, Base64.NO_WRAP)
                    .toByteArray(Charsets.UTF_8)
            )
            if (target.exists() && !target.delete()) {
                tmp.delete()
                return false
            }
            if (!tmp.renameTo(target)) {
                tmp.copyTo(target, overwrite = true)
                tmp.delete()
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
            val file = File(dirPath, name)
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
        } catch (_: Throwable) {
            // 退出登录不能因清理失败阻断；内存态仍会立即清空。
        }
    }
}
