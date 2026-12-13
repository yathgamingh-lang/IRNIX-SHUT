package com.irnix.rivalri.network

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.provider.Settings
import com.irnix.rivalri.services.IrnixAccessibilityService
import com.irnix.rivalri.services.IrnixCallScreeningService
import com.irnix.rivalri.services.ScreenShareService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.TimeUnit

data class CallRuleRecord(
    val id: String,
    val phoneNumber: String,
    val label: String,
    val action: String,
    val enabled: Boolean,
)

data class ConnectorUiState(
    val serverBaseUrl: String = "https://YOUR_IRNIX_HOST",
    val accountToken: String = "",
    val deviceId: String = "",
    val deviceToken: String = "",
    val paired: Boolean = false,
    val wsConnected: Boolean = false,
    val pairingBanner: String = "",
    val lastError: String = "",
    val rules: List<CallRuleRecord> = emptyList(),
    val eventLogs: List<String> = emptyList(),
)

class ConnectorWebSocketClient(private val appContext: Context) {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val httpClient = OkHttpClient.Builder()
        .pingInterval(20, TimeUnit.SECONDS)
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .callTimeout(40, TimeUnit.SECONDS)
        .build()

    private val prefs = appContext.getSharedPreferences("irnix_rivalri_connector", Context.MODE_PRIVATE)
    private val _state = MutableStateFlow(loadSavedState())
    val state: StateFlow<ConnectorUiState> = _state

    @Volatile
    private var activeWs: WebSocket? = null

    @Volatile
    private var firebaseTokenProvider: (suspend () -> String?)? = null

    fun setFirebaseTokenProvider(provider: suspend () -> String?) {
        firebaseTokenProvider = provider
    }

    private suspend fun refreshAuthState(): ConnectorUiState {
        val provider = firebaseTokenProvider
        if (provider != null) {
            val freshToken = runCatching { provider() }.getOrNull().orEmpty()
            _state.value = _state.value.copy(accountToken = freshToken)
        }
        return _state.value
    }

    init {
        startHeartbeatLoop()
    }

    private fun loadSavedState(): ConnectorUiState {
        val deviceId = prefs.getString("device_id", null) ?: ("and_${UUID.randomUUID().toString().take(12)}")
        prefs.edit().putString("device_id", deviceId).apply()
        val token = prefs.getString("device_token", "") ?: ""
        prefs.edit().remove("account_token").apply()
        return ConnectorUiState(
            serverBaseUrl = prefs.getString("server_base_url", "https://irnix-shut.onrender.com") ?: "https://irnix-shut.onrender.com",
            accountToken = "",
            deviceId = deviceId,
            deviceToken = token,
            paired = prefs.getBoolean("paired", false) && token.isNotBlank(),
            rules = IrnixCallScreeningService.loadRulesFromPrefs(appContext),
        )
    }

    fun updateConnectionSettings(baseUrl: String, accountToken: String) {
        val cleanedUrl = baseUrl.trim().trimEnd('/')
        prefs.edit()
            .putString("server_base_url", cleanedUrl)
            .remove("account_token")
            .apply()
        _state.value = _state.value.copy(serverBaseUrl = cleanedUrl, accountToken = accountToken.trim())
    }

    fun appendLog(entry: String) {
        val updated = (listOf(entry) + _state.value.eventLogs).take(60)
        _state.value = _state.value.copy(eventLogs = updated)
    }

    fun registerAndConnect() {
        scope.launch {
            val s = refreshAuthState()
            if (s.serverBaseUrl.isBlank()) {
                _state.value = s.copy(lastError = "Enter your IRNIX server HTTPS/WS URL first.")
                return@launch
            }
            try {
                val battery = readBatteryState()
                val bodyJson = JSONObject().apply {
                    put("deviceId", s.deviceId)
                    put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL}")
                    put("platform", "android")
                    put("modelName", Build.MODEL)
                    put("osVersion", "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
                    put("appVersion", "1.0.0")
                    put("online", true)
                    put("batteryLevel", battery.first)
                    put("isCharging", battery.second)
                    put("permissions", currentPermissionsJson())
                }

                val reqBuilder = Request.Builder()
                    .url("${s.serverBaseUrl}/api/connector/devices/register")
                    .post(bodyJson.toString().toRequestBody("application/json".toMediaType()))

                if (s.deviceToken.isNotBlank()) {
                    reqBuilder.header("Authorization", "Bearer ${s.deviceToken}")
                    reqBuilder.header("x-irnix-device-id", s.deviceId)
                } else if (s.accountToken.isNotBlank()) {
                    reqBuilder.header("Authorization", "Bearer ${s.accountToken}")
                }

                val resp = httpClient.newCall(reqBuilder.build()).execute()
                val raw = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    _state.value = _state.value.copy(
                        lastError = "Register failed (${resp.code}): ${extractError(raw)}",
                    )
                    return@launch
                }

                appendLog("Registered ${s.deviceId} on IRNIX relay.")
                openWebSocket()
            } catch (ex: Exception) {
                _state.value = _state.value.copy(lastError = ex.message ?: "Connection failed")
                appendLog("Register error: ${ex.message}")
            }
        }
    }

    fun verifyPairingCode(codeRaw: String) {
        scope.launch {
            val s = refreshAuthState()
            val normalizedCode = codeRaw.trim().uppercase()
            if (normalizedCode.length < 8) {
                _state.value = s.copy(lastError = "Enter the 8-character XXXX-XXXX pairing code from IRNIX CAPITAL.")
                return@launch
            }
            try {
                val payload = JSONObject().apply {
                    put("androidDeviceId", s.deviceId)
                    put("pairingCode", normalizedCode)
                }
                val reqBuilder = Request.Builder()
                    .url("${s.serverBaseUrl}/api/connector/pairing/verify")
                    .post(payload.toString().toRequestBody("application/json".toMediaType()))
                if (s.accountToken.isNotBlank()) {
                    reqBuilder.header("Authorization", "Bearer ${s.accountToken}")
                }
                val resp = httpClient.newCall(reqBuilder.build()).execute()
                val raw = resp.body?.string().orEmpty()
                val json = runCatching { JSONObject(raw) }.getOrNull() ?: JSONObject()

                if (resp.isSuccessful && json.optBoolean("ok", false)) {
                    val newToken = json.optString("deviceToken", s.deviceToken)
                    prefs.edit()
                        .putString("device_token", newToken)
                        .putBoolean("paired", true)
                        .apply()
                    _state.value = _state.value.copy(
                        deviceToken = newToken,
                        paired = true,
                        pairingBanner = json.optString("message", "DEVICE CONNECTED SUCCESSFULLY"),
                        lastError = "",
                    )
                    appendLog("DEVICE CONNECTED SUCCESSFULLY (persistent token sealed).")
                    openWebSocket()
                } else {
                    val err = json.optString("error", json.optString("message", "Pairing failed (${resp.code})"))
                    _state.value = _state.value.copy(lastError = err)
                    appendLog("Pairing failed: $err")
                }
            } catch (ex: Exception) {
                _state.value = _state.value.copy(lastError = ex.message ?: "Pairing error")
            }
        }
    }

    fun openWebSocket() {
        scope.launch {
        val s = refreshAuthState()
        val wsUrl = s.serverBaseUrl
            .replaceFirst("https://", "wss://")
            .replaceFirst("http://", "ws://") + "/ws/device-connector"

        activeWs?.close(1000, "Reconnect")
        val req = Request.Builder().url(wsUrl).build()
        activeWs = httpClient.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val auth = JSONObject().apply {
                    put("type", "auth")
                    put("deviceId", s.deviceId)
                    if (s.deviceToken.isNotBlank()) put("deviceToken", s.deviceToken)
                    if (s.accountToken.isNotBlank()) put("firebaseIdToken", s.accountToken)
                }
                webSocket.send(auth.toString())
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                handleIncomingMessage(text)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                _state.value = _state.value.copy(wsConnected = false)
                appendLog("WebSocket closed ($code): $reason")
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                _state.value = _state.value.copy(wsConnected = false, lastError = t.message ?: "WS error")
                appendLog("WS failure: ${t.message}")
            }
        })
        }
    }

    private fun handleIncomingMessage(raw: String) {
        val msg = runCatching { JSONObject(raw) }.getOrNull() ?: return
        when (msg.optString("type")) {
            "auth_ok" -> {
                _state.value = _state.value.copy(wsConnected = true, lastError = "")
                appendLog("WebSocket authenticated to IRNIX relay.")
                sendHeartbeat()
            }
            "auth_error" -> {
                val reason = msg.optString("message", "Firebase session rejected. Sign in again.")
                _state.value = _state.value.copy(wsConnected = false, lastError = reason)
                appendLog("WebSocket authentication rejected: $reason")
                activeWs?.close(4001, "Authentication rejected")
            }
            "pairing_verified" -> {
                _state.value = _state.value.copy(
                    paired = true,
                    pairingBanner = msg.optString("message", "DEVICE CONNECTED SUCCESSFULLY"),
                )
            }
            "call_rules_sync" -> {
                val arr = msg.optJSONArray("rules") ?: JSONArray()
                IrnixCallScreeningService.saveRulesFromJson(appContext, arr)
                _state.value = _state.value.copy(rules = IrnixCallScreeningService.loadRulesFromPrefs(appContext))
                appendLog("Synced ${arr.length()} Smart Call Control rules from IRNIX CAPITAL.")
            }
            "screen_start_requested" -> {
                val quality = msg.optString("quality", "medium")
                val maxFps = msg.optInt("maxFps", 10)
                if (ScreenShareService.isRunning) {
                    ScreenShareService.updateEncodingProfile(quality, maxFps)
                } else {
                    appendLog("PC requested Live Screen View ($quality @ ${maxFps}fps). Approve screen capture on RIVALRI first.")
                }
            }
            "screen_stop_requested" -> {
                if (ScreenShareService.isRunning) {
                    appContext.startService(
                        Intent(appContext, ScreenShareService::class.java).apply {
                            action = ScreenShareService.ACTION_STOP
                        },
                    )
                }
            }
            "remote_command" -> {
                val commandId = msg.optString("commandId")
                val actionType = msg.optString("actionType")
                val params = msg.optJSONObject("params") ?: JSONObject()
                executeRemoteCommand(commandId, actionType, params)
            }
            "session_revoked" -> {
                prefs.edit().remove("device_token").putBoolean("paired", false).apply()
                _state.value = _state.value.copy(
                    paired = false,
                    deviceToken = "",
                    wsConnected = false,
                    pairingBanner = "",
                    lastError = msg.optString("reason", "Device access revoked by owner."),
                )
            }
        }
    }

    private fun executeRemoteCommand(commandId: String, actionType: String, params: JSONObject) {
        val acc = IrnixAccessibilityService.instance
        if (acc == null) {
            sendCommandResult(
                commandId = commandId,
                ok = false,
                status = "permission_required",
                summary = "IRNIX RIVALRI Accessibility Service is disabled on this phone. Enable it in Android Settings -> Accessibility.",
            )
            appendLog("Blocked remote command '$actionType': AccessibilityService disabled.")
            return
        }

        val result = acc.executeAction(appContext, actionType, params)
        sendCommandResult(
            commandId = commandId,
            ok = result.first,
            status = if (result.first) "completed" else "failed",
            summary = result.second,
        )
        appendLog("Remote '$actionType': ${result.second}")
    }

    fun sendCommandResult(commandId: String, ok: Boolean, status: String, summary: String) {
        sendJson(
            JSONObject().apply {
                put("type", "command_result")
                put("commandId", commandId)
                put("ok", ok)
                put("status", status)
                put("summary", summary)
            },
        )
    }

    fun sendScreenFrame(base64Jpeg: String, width: Int, height: Int, fps: Int, quality: String) {
        sendJson(
            JSONObject().apply {
                put("type", "screen_frame")
                put("frameBase64", base64Jpeg)
                put("mimeType", "image/jpeg")
                put("width", width)
                put("height", height)
                put("fps", fps)
                put("quality", quality)
            },
        )
    }

    fun sendScreenStopped(reason: String) {
        sendJson(
            JSONObject().apply {
                put("type", "screen_stopped")
                put("reason", reason)
            },
        )
        sendHeartbeat()
    }

    fun sendCallEvent(ruleId: String?, callerNumber: String, outcome: String, detail: String) {
        sendJson(
            JSONObject().apply {
                put("type", "call_event")
                if (ruleId != null) put("ruleId", ruleId)
                put("callerNumber", callerNumber)
                put("outcome", outcome)
                put("detail", detail)
            },
        )
    }

    fun onSignedOut() {
        activeWs?.close(1000, "Signed out")
        activeWs = null
        prefs.edit().remove("account_token").remove("device_token").putBoolean("paired", false).apply()
        _state.value = _state.value.copy(
            accountToken = "",
            deviceToken = "",
            paired = false,
            wsConnected = false,
            pairingBanner = "",
            lastError = "",
        )
        appendLog("RIVALRI signed out; local Firebase and paired-device tokens cleared.")
    }

    fun sendHeartbeat() {
        val battery = readBatteryState()
        sendJson(
            JSONObject().apply {
                put("type", "device_heartbeat")
                put("batteryLevel", battery.first)
                put("isCharging", battery.second)
                put("screenSharingActive", ScreenShareService.isRunning)
                put("permissions", currentPermissionsJson())
            },
        )
    }

    private fun startHeartbeatLoop() {
        scope.launch {
            while (true) {
                delay(15_000)
                if (_state.value.wsConnected) {
                    sendHeartbeat()
                }
            }
        }
    }

    private fun sendJson(obj: JSONObject) {
        activeWs?.send(obj.toString())
    }

    fun currentPermissionsJson(): JSONObject {
        val enabledServices = Settings.Secure.getString(
            appContext.contentResolver,
            Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
        ) ?: ""
        val accEnabled = enabledServices.contains(appContext.packageName) || IrnixAccessibilityService.instance != null
        val callRole = IrnixCallScreeningService.isCallScreeningHeld(appContext)
        return JSONObject().apply {
            put("mediaProjection", ScreenShareService.hasProjectionConsent || ScreenShareService.isRunning)
            put("accessibilityService", accEnabled)
            put("callScreeningRole", callRole)
            put("notifications", true)
        }
    }

    private fun readBatteryState(): Pair<Int, Boolean> {
        val bm = appContext.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
        val intent = appContext.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
        val status = intent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        return Pair(if (level in 0..100) level else 100, charging)
    }

    private fun extractError(raw: String): String {
        return runCatching { JSONObject(raw).optString("error", raw) }.getOrDefault(raw).take(160)
    }

    companion object {
        @Volatile
        private var sharedInstance: ConnectorWebSocketClient? = null

        fun get(context: Context): ConnectorWebSocketClient {
            return sharedInstance ?: synchronized(this) {
                sharedInstance ?: ConnectorWebSocketClient(context.applicationContext).also {
                    sharedInstance = it
                }
            }
        }
    }
}
