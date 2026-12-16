package com.irnix.rivalri.auth

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.irnix.rivalri.BuildConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.FormBody
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

data class FirebaseAuthState(
    val isInitialized: Boolean = false,
    val isAuthenticated: Boolean = false,
    val isLoading: Boolean = false,
    val uid: String = "",
    val email: String = "",
    val displayName: String = "",
    val emailVerified: Boolean = false,
    val idToken: String = "",
    val errorMessage: String = "",
    val infoMessage: String = "",
)

class FirebaseAuthClient private constructor(private val appContext: Context) {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val refreshMutex = Mutex()
    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .callTimeout(25, TimeUnit.SECONDS)
        .build()

    private val securePrefs: SharedPreferences = createSecurePrefs(appContext)
    private val _state = MutableStateFlow(FirebaseAuthState())
    val state: StateFlow<FirebaseAuthState> = _state

    init {
        restoreSession()
    }

    private fun createSecurePrefs(context: Context): SharedPreferences {
        return try {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
            )
        } catch (_: Exception) {
            runCatching { context.deleteSharedPreferences(PREFS_NAME) }
            context.getSharedPreferences("${PREFS_NAME}_fallback", Context.MODE_PRIVATE)
        }
    }

    private fun restoreSession() {
        val refreshToken = securePrefs.getString(KEY_REFRESH_TOKEN, "").orEmpty()
        val idToken = securePrefs.getString(KEY_ID_TOKEN, "").orEmpty()
        val expiresAtMs = securePrefs.getLong(KEY_EXPIRES_AT_MS, 0L)
        val uid = securePrefs.getString(KEY_UID, "").orEmpty()
        val email = securePrefs.getString(KEY_EMAIL, "").orEmpty()
        val displayName = securePrefs.getString(KEY_DISPLAY_NAME, "").orEmpty()
        val verified = securePrefs.getBoolean(KEY_EMAIL_VERIFIED, false)

        if (refreshToken.isBlank() || uid.isBlank()) {
            _state.value = FirebaseAuthState(isInitialized = true, isAuthenticated = false)
            return
        }

        val hasUsableToken = idToken.isNotBlank() && expiresAtMs > System.currentTimeMillis() + 60_000L
        if (hasUsableToken) {
            _state.value = FirebaseAuthState(
                isInitialized = true,
                isAuthenticated = true,
                uid = uid,
                email = email,
                displayName = displayName,
                emailVerified = verified,
                idToken = idToken,
            )
        }

        scope.launch {
            val refreshed = ensureFreshIdToken(forceRefresh = !hasUsableToken)
            if (refreshed == null && !hasUsableToken) {
                val stillHasRefresh = securePrefs.getString(KEY_REFRESH_TOKEN, "").orEmpty().isNotBlank()
                if (stillHasRefresh) {
                    // Offline transient error: preserve local identity until network restores, unless rejected permanently.
                    _state.value = FirebaseAuthState(
                        isInitialized = true,
                        isAuthenticated = idToken.isNotBlank(),
                        uid = uid,
                        email = email,
                        displayName = displayName,
                        emailVerified = verified,
                        idToken = idToken,
                        errorMessage = if (idToken.isBlank()) "Unable to verify session offline. Sign in when online." else "",
                    )
                }
            }
        }
    }

    fun clearMessages() {
        _state.value = _state.value.copy(errorMessage = "", infoMessage = "")
    }

    fun signUpWithEmail(emailRaw: String, password: String, displayNameRaw: String) {
        val email = emailRaw.trim()
        val displayName = displayNameRaw.trim()
        if (email.isBlank() || !email.contains("@")) {
            _state.value = _state.value.copy(errorMessage = "Enter a valid email address.", infoMessage = "")
            return
        }
        if (password.length < 6) {
            _state.value = _state.value.copy(errorMessage = "Password must be at least 6 characters.", infoMessage = "")
            return
        }

        scope.launch {
            _state.value = _state.value.copy(isLoading = true, errorMessage = "", infoMessage = "")
            try {
                val payload = JSONObject().apply {
                    put("email", email)
                    put("password", password)
                    put("returnSecureToken", true)
                }
                val json = postJson(
                    "https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${BuildConfig.FIREBASE_API_KEY}",
                    payload,
                )
                val idToken = json.optString("idToken")
                val refreshToken = json.optString("refreshToken")
                val uid = json.optString("localId")
                val expiresSec = json.optString("expiresIn", "3600").toLongOrNull() ?: 3600L

                if (idToken.isBlank() || uid.isBlank()) {
                    _state.value = _state.value.copy(
                        isLoading = false,
                        errorMessage = "Firebase did not return an authentication token.",
                    )
                    return@launch
                }

                if (displayName.isNotBlank()) {
                    runCatching {
                        val updateBody = JSONObject().apply {
                            put("idToken", idToken)
                            put("displayName", displayName)
                            put("returnSecureToken", false)
                        }
                        postJson(
                            "https://identitytoolkit.googleapis.com/v1/accounts:update?key=${BuildConfig.FIREBASE_API_KEY}",
                            updateBody,
                        )
                    }
                }

                persistAndPublishSession(
                    uid = uid,
                    email = json.optString("email", email),
                    displayName = displayName,
                    emailVerified = false,
                    idToken = idToken,
                    refreshToken = refreshToken,
                    expiresInSec = expiresSec,
                )
            } catch (ex: FirebaseAuthException) {
                _state.value = _state.value.copy(isLoading = false, errorMessage = mapFirebaseError(ex.code))
            } catch (ex: Exception) {
                _state.value = _state.value.copy(
                    isLoading = false,
                    errorMessage = ex.message ?: "Unable to create account right now.",
                )
            }
        }
    }

    fun signInWithEmail(emailRaw: String, password: String) {
        val email = emailRaw.trim()
        if (email.isBlank() || !email.contains("@")) {
            _state.value = _state.value.copy(errorMessage = "Enter a valid email address.", infoMessage = "")
            return
        }
        if (password.isBlank()) {
            _state.value = _state.value.copy(errorMessage = "Enter your password.", infoMessage = "")
            return
        }

        scope.launch {
            _state.value = _state.value.copy(isLoading = true, errorMessage = "", infoMessage = "")
            try {
                val payload = JSONObject().apply {
                    put("email", email)
                    put("password", password)
                    put("returnSecureToken", true)
                }
                val json = postJson(
                    "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${BuildConfig.FIREBASE_API_KEY}",
                    payload,
                )
                val idToken = json.optString("idToken")
                val refreshToken = json.optString("refreshToken")
                val uid = json.optString("localId")
                val expiresSec = json.optString("expiresIn", "3600").toLongOrNull() ?: 3600L
                val displayName = json.optString("displayName", "")
                var verified = false

                if (idToken.isNotBlank()) {
                    val accountInfo = runCatching {
                        fetchAccountLookup(idToken)
                    }.getOrNull()
                    if (accountInfo != null) {
                        verified = accountInfo.optBoolean("emailVerified", false)
                    }
                }

                persistAndPublishSession(
                    uid = uid,
                    email = json.optString("email", email),
                    displayName = displayName,
                    emailVerified = verified,
                    idToken = idToken,
                    refreshToken = refreshToken,
                    expiresInSec = expiresSec,
                )
            } catch (ex: FirebaseAuthException) {
                _state.value = _state.value.copy(isLoading = false, errorMessage = mapFirebaseError(ex.code))
            } catch (ex: Exception) {
                _state.value = _state.value.copy(
                    isLoading = false,
                    errorMessage = ex.message ?: "Unable to sign in right now.",
                )
            }
        }
    }

    fun sendPasswordReset(emailRaw: String) {
        val email = emailRaw.trim()
        if (email.isBlank() || !email.contains("@")) {
            _state.value = _state.value.copy(errorMessage = "Enter your account email to reset password.", infoMessage = "")
            return
        }

        scope.launch {
            _state.value = _state.value.copy(isLoading = true, errorMessage = "", infoMessage = "")
            try {
                val payload = JSONObject().apply {
                    put("requestType", "PASSWORD_RESET")
                    put("email", email)
                }
                postJson(
                    "https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${BuildConfig.FIREBASE_API_KEY}",
                    payload,
                )
                _state.value = _state.value.copy(
                    isLoading = false,
                    infoMessage = "Password reset link sent to $email.",
                )
            } catch (ex: FirebaseAuthException) {
                _state.value = _state.value.copy(isLoading = false, errorMessage = mapFirebaseError(ex.code))
            } catch (ex: Exception) {
                _state.value = _state.value.copy(
                    isLoading = false,
                    errorMessage = ex.message ?: "Failed to send password reset email.",
                )
            }
        }
    }

    fun resendVerificationEmail() {
        scope.launch {
            val token = ensureFreshIdToken(forceRefresh = false)
            if (token.isNullOrBlank()) {
                _state.value = _state.value.copy(errorMessage = "Sign in again before requesting verification.")
                return@launch
            }
            _state.value = _state.value.copy(isLoading = true, errorMessage = "", infoMessage = "")
            try {
                val payload = JSONObject().apply {
                    put("requestType", "VERIFY_EMAIL")
                    put("idToken", token)
                }
                postJson(
                    "https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${BuildConfig.FIREBASE_API_KEY}",
                    payload,
                )
                _state.value = _state.value.copy(
                    isLoading = false,
                    infoMessage = "Verification email sent to ${_state.value.email}.",
                )
            } catch (ex: FirebaseAuthException) {
                _state.value = _state.value.copy(isLoading = false, errorMessage = mapFirebaseError(ex.code))
            } catch (ex: Exception) {
                _state.value = _state.value.copy(
                    isLoading = false,
                    errorMessage = ex.message ?: "Failed to send verification email.",
                )
            }
        }
    }

    suspend fun ensureFreshIdToken(forceRefresh: Boolean = false): String? {
        return refreshMutex.withLock {
            val storedIdToken = securePrefs.getString(KEY_ID_TOKEN, "").orEmpty()
            val expiresAtMs = securePrefs.getLong(KEY_EXPIRES_AT_MS, 0L)
            val refreshToken = securePrefs.getString(KEY_REFRESH_TOKEN, "").orEmpty()

            if (!forceRefresh && storedIdToken.isNotBlank() && expiresAtMs > System.currentTimeMillis() + 60_000L) {
                return@withLock storedIdToken
            }
            if (refreshToken.isBlank()) {
                return@withLock null
            }

            try {
                val formBody = FormBody.Builder()
                    .add("grant_type", "refresh_token")
                    .add("refresh_token", refreshToken)
                    .build()
                val req = Request.Builder()
                    .url("https://securetoken.googleapis.com/v1/token?key=${BuildConfig.FIREBASE_API_KEY}")
                    .post(formBody)
                    .build()

                val resp = httpClient.newCall(req).execute()
                val raw = resp.body?.string().orEmpty()
                val json = runCatching { JSONObject(raw) }.getOrNull() ?: JSONObject()

                if (!resp.isSuccessful) {
                    val code = json.optJSONObject("error")?.optString("message").orEmpty()
                    if (isPermanentTokenRejection(code)) {
                        clearPersistedSession()
                        _state.value = FirebaseAuthState(
                            isInitialized = true,
                            isAuthenticated = false,
                            errorMessage = mapFirebaseError(code),
                        )
                    }
                    return@withLock null
                }

                val newIdToken = json.optString("id_token")
                val newRefreshToken = json.optString("refresh_token", refreshToken)
                val newUid = json.optString("user_id", securePrefs.getString(KEY_UID, "").orEmpty())
                val expiresSec = json.optString("expires_in", "3600").toLongOrNull() ?: 3600L

                if (newIdToken.isBlank()) {
                    return@withLock null
                }

                val accountInfo = runCatching { fetchAccountLookup(newIdToken) }.getOrNull()
                val email = accountInfo?.optString("email")
                    ?.takeIf { it.isNotBlank() }
                    ?: securePrefs.getString(KEY_EMAIL, "").orEmpty()
                val displayName = accountInfo?.optString("displayName")
                    ?.takeIf { it.isNotBlank() }
                    ?: securePrefs.getString(KEY_DISPLAY_NAME, "").orEmpty()
                val verified = accountInfo?.optBoolean("emailVerified")
                    ?: securePrefs.getBoolean(KEY_EMAIL_VERIFIED, false)

                persistAndPublishSession(
                    uid = newUid,
                    email = email,
                    displayName = displayName,
                    emailVerified = verified,
                    idToken = newIdToken,
                    refreshToken = newRefreshToken,
                    expiresInSec = expiresSec,
                )
                return@withLock newIdToken
            } catch (_: Exception) {
                return@withLock null
            }
        }
    }

    fun signOut() {
        clearPersistedSession()
        _state.value = FirebaseAuthState(
            isInitialized = true,
            isAuthenticated = false,
            infoMessage = "Signed out of IRNIX RIVALRI.",
        )
    }

    private fun persistAndPublishSession(
        uid: String,
        email: String,
        displayName: String,
        emailVerified: Boolean,
        idToken: String,
        refreshToken: String,
        expiresInSec: Long,
    ) {
        val expiresAtMs = System.currentTimeMillis() + (expiresInSec.coerceAtLeast(120L) * 1000L)
        securePrefs.edit()
            .putString(KEY_UID, uid)
            .putString(KEY_EMAIL, email)
            .putString(KEY_DISPLAY_NAME, displayName)
            .putBoolean(KEY_EMAIL_VERIFIED, emailVerified)
            .putString(KEY_ID_TOKEN, idToken)
            .putString(KEY_REFRESH_TOKEN, refreshToken)
            .putLong(KEY_EXPIRES_AT_MS, expiresAtMs)
            .apply()

        _state.value = FirebaseAuthState(
            isInitialized = true,
            isAuthenticated = true,
            isLoading = false,
            uid = uid,
            email = email,
            displayName = displayName,
            emailVerified = emailVerified,
            idToken = idToken,
            errorMessage = "",
        )
    }

    private fun clearPersistedSession() {
        securePrefs.edit().clear().apply()
    }

    private fun fetchAccountLookup(idToken: String): JSONObject? {
        val payload = JSONObject().apply { put("idToken", idToken) }
        val json = postJson(
            "https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${BuildConfig.FIREBASE_API_KEY}",
            payload,
        )
        return json.optJSONArray("users")?.optJSONObject(0)
    }

    private fun postJson(url: String, body: JSONObject): JSONObject {
        val req = Request.Builder()
            .url(url)
            .post(body.toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
            .build()
        val resp = httpClient.newCall(req).execute()
        val raw = resp.body?.string().orEmpty()
        val parsed = runCatching { JSONObject(raw) }.getOrNull()
        if (!resp.isSuccessful) {
            val code = parsed?.optJSONObject("error")?.optString("message")
                ?.substringBefore(" :")
                ?.trim()
                .orEmpty()
                .ifBlank { "HTTP_${resp.code}" }
            throw FirebaseAuthException(code)
        }
        return parsed ?: throw IOException("Empty response from Firebase Auth.")
    }

    private fun isPermanentTokenRejection(code: String): Boolean {
        val normalized = code.uppercase()
        return normalized.contains("TOKEN_EXPIRED") ||
            normalized.contains("USER_DISABLED") ||
            normalized.contains("USER_NOT_FOUND") ||
            normalized.contains("INVALID_REFRESH_TOKEN") ||
            normalized.contains("INVALID_GRANT")
    }

    private fun mapFirebaseError(codeRaw: String): String {
        val code = codeRaw.trim().uppercase()
        return when {
            code.contains("EMAIL_EXISTS") -> "An account with this email already exists. Try signing in."
            code.contains("INVALID_LOGIN_CREDENTIALS") ||
                code.contains("INVALID_PASSWORD") ||
                code.contains("EMAIL_NOT_FOUND") -> "Incorrect email or password."
            code.contains("USER_DISABLED") -> "This account has been disabled in Firebase Authentication."
            code.contains("TOO_MANY_ATTEMPTS") -> "Too many attempts. Wait a moment and try again."
            code.contains("OPERATION_NOT_ALLOWED") -> "Email/Password sign-in is disabled in Firebase Console. Enable it in Authentication -> Sign-in method."
            code.contains("WEAK_PASSWORD") -> "Password is too weak. Use at least 6 characters."
            code.contains("INVALID_EMAIL") -> "Invalid email address format."
            code.contains("API_KEY_INVALID") -> "Firebase Web API key is invalid for this project."
            code.contains("TOKEN_EXPIRED") || code.contains("INVALID_REFRESH_TOKEN") -> "Session expired. Please sign in again."
            else -> "Authentication error ($codeRaw)."
        }
    }

    private class FirebaseAuthException(val code: String) : Exception(code)

    companion object {
        private const val PREFS_NAME = "irnix_rivalri_firebase_auth"
        private const val KEY_UID = "uid"
        private const val KEY_EMAIL = "email"
        private const val KEY_DISPLAY_NAME = "display_name"
        private const val KEY_EMAIL_VERIFIED = "email_verified"
        private const val KEY_ID_TOKEN = "id_token"
        private const val KEY_REFRESH_TOKEN = "refresh_token"
        private const val KEY_EXPIRES_AT_MS = "expires_at_ms"

        @Volatile
        private var sharedInstance: FirebaseAuthClient? = null

        fun get(context: Context): FirebaseAuthClient {
            return sharedInstance ?: synchronized(this) {
                sharedInstance ?: FirebaseAuthClient(context.applicationContext).also {
                    sharedInstance = it
                }
            }
        }
    }
}
