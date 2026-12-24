package com.jmcomic.gui

import android.content.Context
import android.os.Build
import android.util.Base64
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/**
 * 启动密码存储：PBKDF2-HMAC-SHA256 + 随机盐，SharedPreferences 只存哈希。
 *
 * 忘记密码只能靠设置时生成的一次性恢复密钥；两者都丢失时没有后门，
 * 只能清除应用数据/卸载重装。恢复密钥同样只存哈希。
 */
object AppLock {
    private const val PREFS = "jm_app_lock"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_SALT = "salt"
    private const val KEY_HASH = "hash"
    private const val KEY_REC_SALT = "rec_salt"
    private const val KEY_REC_HASH = "rec_hash"
    private const val ITERATIONS = 120000
    private const val KEY_BITS = 256

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun isEnabled(context: Context): Boolean {
        val p = prefs(context)
        return p.getBoolean(KEY_ENABLED, false) &&
            !p.getString(KEY_HASH, null).isNullOrEmpty()
    }

    /** 设置新密码，返回一次性恢复密钥（展示给用户保存）。 */
    fun setPassword(context: Context, password: String): String {
        val random = SecureRandom()
        val salt = ByteArray(16).also(random::nextBytes)
        val hash = derive(password, salt)
        val recovery = generateRecoveryKey(random)
        val recSalt = ByteArray(16).also(random::nextBytes)
        val recHash = derive(normalizeRecovery(recovery), recSalt)

        prefs(context).edit()
            .putBoolean(KEY_ENABLED, true)
            .putString(KEY_SALT, b64(salt))
            .putString(KEY_HASH, b64(hash))
            .putString(KEY_REC_SALT, b64(recSalt))
            .putString(KEY_REC_HASH, b64(recHash))
            .apply()
        return recovery
    }

    fun verifyPassword(context: Context, password: String): Boolean {
        val p = prefs(context)
        val salt = decode(p.getString(KEY_SALT, null)) ?: return false
        val expected = decode(p.getString(KEY_HASH, null)) ?: return false
        return MessageDigest.isEqual(expected, derive(password, salt))
    }

    fun verifyRecovery(context: Context, key: String): Boolean {
        val p = prefs(context)
        val salt = decode(p.getString(KEY_REC_SALT, null)) ?: return false
        val expected = decode(p.getString(KEY_REC_HASH, null)) ?: return false
        return MessageDigest.isEqual(expected, derive(normalizeRecovery(key), salt))
    }

    fun disable(context: Context) {
        prefs(context).edit().clear().apply()
    }

    private fun derive(text: String, salt: ByteArray): ByteArray {
        // PBKDF2WithHmacSHA256 从 API 26 起可用；minSdk 24 用 SHA1 兜底。
        val algo = if (Build.VERSION.SDK_INT >= 26)
            "PBKDF2WithHmacSHA256" else "PBKDF2WithHmacSHA1"
        val spec = PBEKeySpec(text.toCharArray(), salt, ITERATIONS, KEY_BITS)
        return SecretKeyFactory.getInstance(algo).generateSecret(spec).encoded
    }

    private fun generateRecoveryKey(random: SecureRandom): String {
        val alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        val chars = CharArray(12) { alphabet[random.nextInt(alphabet.length)] }
        return String(chars, 0, 4) + "-" +
            String(chars, 4, 4) + "-" +
            String(chars, 8, 4)
    }

    private fun normalizeRecovery(key: String): String =
        key.uppercase().replace(Regex("[^A-Z0-9]"), "")

    private fun b64(bytes: ByteArray): String =
        Base64.encodeToString(bytes, Base64.NO_WRAP)

    private fun decode(value: String?): ByteArray? {
        if (value.isNullOrEmpty()) return null
        return try {
            Base64.decode(value, Base64.NO_WRAP)
        } catch (t: Throwable) {
            null
        }
    }
}
