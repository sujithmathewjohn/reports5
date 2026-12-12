package org.picu.collector

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Saved logins, encrypted with a key that lives in the Android Keystore (it never leaves this phone). */
class Creds(ctx: Context) {
    private val prefs = ctx.getSharedPreferences("creds", Context.MODE_PRIVATE)
    private val alias = "picu_creds_key"

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(alias, null) as? SecretKey)?.let { return it }
        val kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        kg.init(
            KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build()
        )
        return kg.generateKey()
    }

    private fun enc(s: String): String {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, key())
        return Base64.encodeToString(c.iv + c.doFinal(s.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)
    }

    private fun dec(s: String): String {
        val b = Base64.decode(s, Base64.NO_WRAP)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, b.copyOfRange(0, 12)))
        return String(c.doFinal(b, 12, b.size - 12), Charsets.UTF_8)
    }

    /** JSON {"u":..,"p":..} or "" */
    fun get(site: String): String {
        val v = prefs.getString(site, null) ?: return ""
        return try { dec(v) } catch (_: Exception) { "" }
    }

    fun put(site: String, user: String, pass: String) {
        val o = JSONObject().put("u", user).put("p", pass)
        prefs.edit().putString(site, enc(o.toString())).apply()
    }

    fun forget(site: String) { prefs.edit().remove(site).apply() }

    fun sites(): List<Pair<String, String>> = prefs.all.keys.sorted().map { s ->
        val u = try { JSONObject(get(s)).optString("u") } catch (_: Exception) { "" }
        Pair(s, u)
    }
}
