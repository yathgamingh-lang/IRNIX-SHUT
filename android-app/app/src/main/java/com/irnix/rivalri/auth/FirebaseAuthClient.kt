package com.irnix.rivalri.auth

import android.content.Context
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.FormBody
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

data class FirebaseSession(
    val uid: String,
    val email: String,
    val displayName: String,
    val idToken: String,
    val refreshToken: String,
    val expiresAtMillis: Long,
)

class FirebaseAuthClient(context: Context) {
    private val apiKey = BuildConfig.FIREBASE_API_KEY
    private val http = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .callTimeout(40, TimeUnit.SECONDS)
        .build()
    private val prefs = EncryptedSharedPreferences.create(
        context,
        "irnix_rivalri_firebase_session",
        MasterKey.Builder(context).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
    )

    suspend fun signIn(email: String, password: String): FirebaseSession =
        authenticate("accounts:signInWithPassword", JSONObject().apply {
            put("email", email.trim())
            put("password", password)
            put("returnSecureToken", true)
        })

    suspend fun signUp(email: String, password: String, displayName: String): FirebaseSession {
        val session = authenticate("accounts:signUp", JSONObject().apply {
            put("email", email.trim())
            put("password", password)
            put("returnSecureToken", true)
        })
        val name = displayName.trim().take(100)
        if (name.isNotBlank()) {
            runCatching {
                postJson("https://identitytoolkit.googleapis.com/v1/accounts:update?key=$apiKey", JSONObject().apply {
                    put("idToken", session.idToken)
                    put("displayName", name)
                    put("returnSecureToken", true)
                })
            }
        }
        val updated = session.copy(displayName = name.ifBlank { session.displayName })
        save(updated)
        return updated
    }

    suspend fun restoreSession(): FirebaseSession? = withContext(Dispatchers.IO) {
        val idToken = prefs.getString("idToken", null) ?: return@withContext null
        val refreshToken = prefs.getString("refreshToken", null) ?: return@withContext null
        val current = FirebaseSession(
            uid = prefs.getString("uid", "").orEmpty(),
            email = prefs.getString("email", "").orEmpty(),
            displayName = prefs.getString("displayName", "RIVALRI User").orEmpty(),
            idToken = idToken,
            refreshToken = refreshToken,
            expiresAtMillis = prefs.getLong("expiresAtMillis", 0L),
        )
        if (current.uid.isBlank() || current.expiresAtMillis <= System.currentTimeMillis() + 120_000) {
            refresh(current.refreshToken)
        } else current
    }

    suspend fun getIdToken(forceRefresh: Boolean = false): String? {
        val current = restoreSession() ?: return null
        if (forceRefresh || current.expiresAtMillis <= System.currentTimeMillis() + 120_000) {
            return refresh(current.refreshToken)?.idToken
        }
        return current.idToken
    }

    suspend fun signOut() = withContext(Dispatchers.IO) {
        prefs.edit().clear().apply()
    }

    private suspend fun authenticate(endpoint: String, payload: JSONObject): FirebaseSession = withContext(Dispatchers.IO) {
        val json = postJson("https://identitytoolkit.googleapis.com/v1/$endpoint?key=$apiKey", payload)
        val session = FirebaseSession(
            uid = json.optString("localId"),
            email = json.optString("email"),
            displayName = json.optString("displayName", json.optString("email").substringBefore('@')),
            idToken = json.optString("idToken"),
            refreshToken = json.optString("refreshToken"),
            expiresAtMillis = System.currentTimeMillis() + json.optLong("expiresIn", 3600L) * 1000L,
        )
        if (session.uid.isBlank() || session.idToken.isBlank() || session.refreshToken.isBlank()) {
            throw IOException("Firebase did not return a complete session.")
        }
        save(session)
        session
    }

    private suspend fun refresh(refreshToken: String): FirebaseSession? = withContext(Dispatchers.IO) {
        try {
            val body = FormBody.Builder()
                .add("grant_type", "refresh_token")
                .add("refresh_token", refreshToken)
                .build()
            val req = Request.Builder()
                .url("https://securetoken.googleapis.com/v1/token?key=$apiKey")
                .post(body)
                .build()
            http.newCall(req).execute().use { response ->
                val raw = response.body?.string().orEmpty()
                if (!response.isSuccessful) throw IOException(firebaseError(raw))
                val json = JSONObject(raw)
                val updated = FirebaseSession(
                    uid = json.optString("user_id", prefs.getString("uid", "").orEmpty()),
                    email = prefs.getString("email", "").orEmpty(),
                    displayName = prefs.getString("displayName", "RIVALRI User").orEmpty(),
                    idToken = json.optString("id_token"),
                    refreshToken = json.optString("refresh_token", refreshToken),
                    expiresAtMillis = System.currentTimeMillis() + json.optLong("expires_in", 3600L) * 1000L,
                )
                if (updated.idToken.isBlank()) throw IOException("Firebase token refresh returned no ID token.")
                save(updated)
                updated
            }
        } catch (_: Exception) {
            signOut()
            null
        }
    }

    private fun save(session: FirebaseSession) {
        prefs.edit()
            .putString("uid", session.uid)
            .putString("email", session.email)
            .putString("displayName", session.displayName)
            .putString("idToken", session.idToken)
            .putString("refreshToken", session.refreshToken)
            .putLong("expiresAtMillis", session.expiresAtMillis)
            .apply()
    }

    private fun postJson(url: String, payload: JSONObject): JSONObject {
        val body = payload.toString().toRequestBody("application/json".toMediaType())
        val req = Request.Builder().url(url).post(body).build()
        http.newCall(req).execute().use { response ->
            val raw = response.body?.string().orEmpty()
            if (!response.isSuccessful) throw IOException(firebaseError(raw))
            return JSONObject(raw)
        }
    }

    private fun firebaseError(raw: String): String {
        val code = runCatching { JSONObject(raw).optJSONObject("error")?.optString("message") }.getOrNull().orEmpty()
        return when {
            code.contains("EMAIL_EXISTS") -> "An account with this email already exists."
            code.contains("INVALID_LOGIN_CREDENTIALS") || code.contains("INVALID_PASSWORD") || code.contains("EMAIL_NOT_FOUND") -> "Incorrect email or password."
            code.contains("WEAK_PASSWORD") -> "Password must be at least 6 characters."
            code.contains("TOO_MANY_ATTEMPTS") -> "Too many attempts. Try again later."
            code.contains("OPERATION_NOT_ALLOWED") -> "Enable Email/Password sign-in in Firebase Console."
            else -> code.ifBlank { "Firebase authentication failed." }
        }
    }
}
