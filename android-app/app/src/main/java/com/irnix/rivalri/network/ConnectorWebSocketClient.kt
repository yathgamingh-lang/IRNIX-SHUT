package com.irnix.rivalri.network

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.provider.Settings
import com.irnix.rivalri.BuildConfig
import com.irnix.rivalri.auth.FirebaseAuthClient
import com.irnix.rivalri.services.IrnixAccessibilityService
import com.irnix.rivalri.services.IrnixCallScreeningService
import com.irnix.rivalri.services.ScreenShareService
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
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
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.math.min

data class CallRuleRecord(
    val id: String,
    val phoneNumber: String,
    val label: String,
    val action: String,
    val enabled: Boolean,
)

data class PluginRecord(
    val id: String,
    val name: String,
    val description: String,
    val version: String,
    val category: String,
    val installed: Boolean,
    val enabled: Boolean,
    val permissions: List<String>,
    val lastStatus: String,
    val lastMessage: String,
)

data class WeatherForecastDay(
    val date: String,
    val maxC: Int,
    val minC: Int,
    val condition: String,
)

data class WeatherReportState(
    val loading: Boolean = false,
    val error: String = "",
    val location: String = "",
    val temperatureC: Int? = null,
    val feelsLikeC: Int? = null,
    val windKph: Int? = null,
    val humidity: Int? = null,
    val condition: String = "",
    val source: String = "",
    val resolvedFrom: String = "",
    val coordinates: String = "",
    val updatedAt: String = "",
    val forecast: List<WeatherForecastDay> = emptyList(),
)

data class CatalogReleaseState(
    val checking: Boolean = false,
    val checked: Boolean = false,
    val error: String = "",
    val latestVersion: String = "",
    val buildNumber: String = "",
    val downloadStatus: String = "",
    val downloadUrl: String = "",
    val sha256: String = "",
    val changelog: String = "",
    val updateAvailable: Boolean = false,
)

data class ConnectorUiState(
    val serverBaseUrl: String = ConnectorWebSocketClient.DEFAULT_PRODUCTION_URL,
    val accountToken: String = "",
    val firebaseUid: String = "",
    val firebaseEmail: String = "",
    val entitlementStatus: String = "",
    val entitlementSource: String = "",
    val deviceId: String = "",
    val deviceToken: String = "",
    val paired: Boolean = false,
    val wsConnected: Boolean = false,
    val reconnectAttempt: Int = 0,
    val pairingBanner: String = "",
    val lastError: String = "",
    val aiLoading: Boolean = false,
    val aiResponse: String = "",
    val aiError: String = "",
    val pluginsLoading: Boolean = false,
    val plugins: List<PluginRecord> = emptyList(),
    val weather: WeatherReportState = WeatherReportState(),
    val releaseUpdate: CatalogReleaseState = CatalogReleaseState(),
    val rules: List<CallRuleRecord> = emptyList(),
    val eventLogs: List<String> = emptyList(),
)

class ConnectorWebSocketClient(private val appContext: Context) {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val authClient by lazy { FirebaseAuthClient.get(appContext) }

    private val httpClient = OkHttpClient.Builder()
        .pingInterval(20, TimeUnit.SECONDS)
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(35, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .callTimeout(40, TimeUnit.SECONDS)
        .build()

    private val prefs = appContext.getSharedPreferences("irnix_rivalri_connector", Context.MODE_PRIVATE)
    private val _state = MutableStateFlow(loadSavedState())
    val state: StateFlow<ConnectorUiState> = _state

    @Volatile
    private var activeWs: WebSocket? = null

    @Volatile
    private var shouldMaintainWs: Boolean = false

    @Volatile
    private var wsAuthRetryCount: Int = 0

    private var reconnectJob: Job? = null
    private var activeAiJob: Job? = null

    init {
        startHeartbeatLoop()
    }

    private fun loadSavedState(): ConnectorUiState {
        val deviceId = prefs.getString("device_id", null) ?: ("and_${UUID.randomUUID().toString().take(12)}")
        val rawUrl = prefs.getString("server_base_url", null)?.trim()?.trimEnd('/')
        val resolvedUrl = if (
            rawUrl.isNullOrBlank() ||
            rawUrl == "https://YOUR_IRNIX_HOST" ||
            rawUrl.startsWith("http://10.0.2.2:3000") ||
            rawUrl.startsWith("http://localhost:3000") ||
            rawUrl.startsWith("http://127.0.0.1:3000")
        ) {
            DEFAULT_PRODUCTION_URL
        } else {
            rawUrl
        }
        prefs.edit()
            .putString("device_id", deviceId)
            .putString("server_base_url", resolvedUrl)
            .apply()
        val token = prefs.getString("device_token", "") ?: ""
        return ConnectorUiState(
            serverBaseUrl = resolvedUrl,
            accountToken = prefs.getString("account_token", "") ?: "",
            deviceId = deviceId,
            deviceToken = token,
            paired = prefs.getBoolean("paired", false) && token.isNotBlank(),
            rules = IrnixCallScreeningService.loadRulesFromPrefs(appContext),
        )
    }

    fun syncAccountSession(uid: String, email: String, idToken: String) {
        val trimmedToken = idToken.trim()
        if (trimmedToken.isNotBlank()) {
            prefs.edit().putString("account_token", trimmedToken).apply()
        }
        _state.value = _state.value.copy(
            firebaseUid = uid,
            firebaseEmail = email,
            accountToken = if (trimmedToken.isNotBlank()) trimmedToken else _state.value.accountToken,
        )
        fetchAccountEntitlement()
        checkForAppUpdate()
    }

    fun onSignedOut() {
        shouldMaintainWs = false
        wsAuthRetryCount = 0
        reconnectJob?.cancel()
        activeAiJob?.cancel()
        activeWs?.close(1000, "Signed out")
        activeWs = null
        prefs.edit().remove("account_token").apply()
        _state.value = _state.value.copy(
            accountToken = "",
            firebaseUid = "",
            firebaseEmail = "",
            entitlementStatus = "",
            entitlementSource = "",
            wsConnected = false,
            reconnectAttempt = 0,
            lastError = "",
            aiLoading = false,
            aiResponse = "",
            aiError = "",
            plugins = emptyList(),
            weather = WeatherReportState(),
        )
    }

    fun fetchAccountEntitlement() {
        scope.launch {
            val s = _state.value
            try {
                val bearer = resolveBearerToken()
                if (bearer.isBlank()) return@launch
                val req = Request.Builder()
                    .url("${s.serverBaseUrl}/api/account/profile")
                    .get()
                    .header("Authorization", "Bearer $bearer")
                    .build()
                val resp = httpClient.newCall(req).execute()
                val raw = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) return@launch
                val json = JSONObject(raw)
                val entArr = json.optJSONArray("entitlements") ?: JSONArray()
                var status = "inactive"
                var source = ""
                for (i in 0 until entArr.length()) {
                    val item = entArr.optJSONObject(i) ?: continue
                    if (item.optString("productId") == "rivalri") {
                        status = item.optString("status", "inactive")
                        source = item.optString("source", "")
                        break
                    }
                }
                _state.value = _state.value.copy(
                    entitlementStatus = status,
                    entitlementSource = source,
                )
            } catch (_: Exception) {
                // Non-fatal offline profile skip
            }
        }
    }

    fun checkForAppUpdate() {
        scope.launch {
            _state.value = _state.value.copy(
                releaseUpdate = _state.value.releaseUpdate.copy(checking = true, error = ""),
            )
            val s = _state.value
            try {
                val req = Request.Builder()
                    .url("${s.serverBaseUrl}/api/releases/catalog")
                    .get()
                    .build()
                val resp = httpClient.newCall(req).execute()
                val raw = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    _state.value = _state.value.copy(
                        releaseUpdate = _state.value.releaseUpdate.copy(
                            checking = false,
                            checked = true,
                            error = "Catalog unavailable (${resp.code})",
                        ),
                    )
                    return@launch
                }
                val json = JSONObject(raw)
                val arr = json.optJSONArray("catalog") ?: json.optJSONArray("releases") ?: JSONArray()
                var match: JSONObject? = null
                for (i in 0 until arr.length()) {
                    val item = arr.optJSONObject(i) ?: continue
                    if (item.optString("productId") == "rivalri") {
                        match = item
                        break
                    }
                }
                if (match == null) {
                    _state.value = _state.value.copy(
                        releaseUpdate = CatalogReleaseState(
                            checking = false,
                            checked = true,
                            error = "RIVALRI entry not found in catalog.",
                        ),
                    )
                    return@launch
                }
                val remoteVer = match.optString("version", BuildConfig.VERSION_NAME)
                val updateAvail = compareSemver(remoteVer, BuildConfig.VERSION_NAME) > 0
                _state.value = _state.value.copy(
                    releaseUpdate = CatalogReleaseState(
                        checking = false,
                        checked = true,
                        error = "",
                        latestVersion = remoteVer,
                        buildNumber = match.optString("buildNumber", ""),
                        downloadStatus = match.optString("downloadStatus", "not_published"),
                        downloadUrl = match.optString("downloadUrl", ""),
                        sha256 = match.optString("sha256", ""),
                        changelog = match.optString("changelog", ""),
                        updateAvailable = updateAvail,
                    ),
                )
            } catch (ex: Exception) {
                _state.value = _state.value.copy(
                    releaseUpdate = _state.value.releaseUpdate.copy(
                        checking = false,
                        checked = true,
                        error = ex.message ?: "Unable to check updates",
                    ),
                )
            }
        }
    }

    private fun compareSemver(a: String, b: String): Int {
        val pa = a.removePrefix("v").removePrefix("V").split(".").map { it.toIntOrNull() ?: 0 }
        val pb = b.removePrefix("v").removePrefix("V").split(".").map { it.toIntOrNull() ?: 0 }
        val maxLen = maxOf(pa.size, pb.size)
        for (i in 0 until maxLen) {
            val da = pa.getOrElse(i) { 0 }
            val db = pb.getOrElse(i) { 0 }
            if (da > db) return 1
            if (da < db) return -1
        }
        return 0
    }

    private suspend fun resolveBearerToken(forceRefresh: Boolean = false): String {
        val fresh = authClient.ensureFreshIdToken(forceRefresh = forceRefresh).orEmpty().trim()
        if (fresh.isNotBlank()) {
            if (fresh != _state.value.accountToken) {
                prefs.edit().putString("account_token", fresh).apply()
                _state.value = _state.value.copy(accountToken = fresh)
            }
            return fresh
        }
        return _state.value.accountToken.trim()
    }

    fun updateConnectionSettings(baseUrl: String, accountToken: String): Boolean {
        val cleanedUrl = baseUrl.trim().trimEnd('/')
        val isHttps = cleanedUrl.startsWith("https://", ignoreCase = true)
        val isLocal = cleanedUrl.startsWith("http://localhost", ignoreCase = true) ||
            cleanedUrl.startsWith("http://127.0.0.1", ignoreCase = true) ||
            cleanedUrl.startsWith("http://10.0.2.2", ignoreCase = true)
        if (!isHttps && !isLocal) {
            _state.value = _state.value.copy(
                lastError = "Remote IRNIX server URL must use https://",
            )
            return false
        }
        val cleanToken = accountToken.trim().ifBlank { _state.value.accountToken }
        prefs.edit()
            .putString("server_base_url", cleanedUrl)
            .putString("account_token", cleanToken)
            .apply()
        _state.value = _state.value.copy(
            serverBaseUrl = cleanedUrl,
            accountToken = cleanToken,
            lastError = "",
        )
        return true
    }

    fun appendLog(entry: String) {
        val updated = (listOf(entry) + _state.value.eventLogs).take(80)
        _state.value = _state.value.copy(eventLogs = updated)
    }

    fun setWeatherError(message: String) {
        _state.value = _state.value.copy(
            weather = _state.value.weather.copy(loading = false, error = message),
        )
    }

    fun fetchWeather(lat: Double? = null, lon: Double? = null, city: String? = null) {
        scope.launch {
            _state.value = _state.value.copy(
                weather = _state.value.weather.copy(loading = true, error = ""),
            )
            val s = _state.value
            try {
                val query = when {
                    lat != null && lon != null && !lat.isNaN() && !lon.isNaN() ->
                        "lat=${String.format(java.util.Locale.US, "%.5f", lat)}&lon=${String.format(java.util.Locale.US, "%.5f", lon)}"
                    !city.isNullOrBlank() ->
                        "city=${URLEncoder.encode(city.trim(), StandardCharsets.UTF_8.name())}"
                    else -> {
                        _state.value = _state.value.copy(
                            weather = _state.value.weather.copy(
                                loading = false,
                                error = "Provide GPS permission or enter a city name.",
                            ),
                        )
                        return@launch
                    }
                }

                val bearer = resolveBearerToken()
                val reqBuilder = Request.Builder()
                    .url("${s.serverBaseUrl}/api/intel/weather?$query")
                    .get()
                if (bearer.isNotBlank()) {
                    reqBuilder.header("Authorization", "Bearer $bearer")
                }

                val resp = httpClient.newCall(reqBuilder.build()).execute()
                val raw = resp.body?.string().orEmpty()
                val json = runCatching { JSONObject(raw) }.getOrNull() ?: JSONObject()

                if (!resp.isSuccessful) {
                    val err = json.optString("error", "Weather lookup failed (${resp.code})")
                    _state.value = _state.value.copy(
                        weather = _state.value.weather.copy(loading = false, error = err),
                    )
                    appendLog("Weather lookup failed: $err")
                    return@launch
                }

                val reportJson = json.optJSONObject("report") ?: json
                val forecastArr = reportJson.optJSONArray("dailyForecast")
                    ?: reportJson.optJSONArray("forecast")
                    ?: JSONArray()
                val forecastList = buildList {
                    for (i in 0 until forecastArr.length()) {
                        val item = forecastArr.optJSONObject(i) ?: continue
                        add(
                            WeatherForecastDay(
                                date = item.optString("date"),
                                maxC = Math.round(item.optDouble("tempMaxC", item.optDouble("maxC", 0.0))).toInt(),
                                minC = Math.round(item.optDouble("tempMinC", item.optDouble("minC", 0.0))).toInt(),
                                condition = item.optString("condition", "Weather"),
                            ),
                        )
                    }
                }
                val latVal = reportJson.optDouble("latitude", Double.NaN)
                val lonVal = reportJson.optDouble("longitude", Double.NaN)
                val coordsLabel = if (!latVal.isNaN() && !lonVal.isNaN()) {
                    String.format(java.util.Locale.US, "%.3f, %.3f", latVal, lonVal)
                } else {
                    ""
                }
                val country = reportJson.optString("country", "")
                val cityName = reportJson.optString("location", city ?: "Current Location")
                val fullLocation = if (country.isNotBlank() && !cityName.contains(country)) "$cityName, $country" else cityName

                val report = WeatherReportState(
                    loading = false,
                    error = "",
                    location = fullLocation,
                    temperatureC = if (reportJson.has("temperatureC")) Math.round(reportJson.optDouble("temperatureC")).toInt() else null,
                    feelsLikeC = if (reportJson.has("feelsLikeC")) Math.round(reportJson.optDouble("feelsLikeC")).toInt() else null,
                    windKph = if (reportJson.has("windKmh")) Math.round(reportJson.optDouble("windKmh")).toInt() else null,
                    humidity = if (reportJson.has("humidity")) reportJson.optInt("humidity") else null,
                    condition = reportJson.optString("condition", ""),
                    source = reportJson.optString("source", "Open-Meteo Live Weather API"),
                    resolvedFrom = if (lat != null && lon != null) "GPS" else "City",
                    coordinates = coordsLabel,
                    updatedAt = reportJson.optString("lastUpdated", ""),
                    forecast = forecastList,
                )
                _state.value = _state.value.copy(weather = report)
                appendLog("Weather synced for ${report.location}: ${report.temperatureC}°C (${report.condition}).")
            } catch (ex: Exception) {
                val msg = ex.message ?: "Unable to fetch live weather."
                _state.value = _state.value.copy(
                    weather = _state.value.weather.copy(loading = false, error = msg),
                )
                appendLog("Weather error: $msg")
            }
        }
    }

    fun askAssistant(rawPrompt: String, onFinished: ((String) -> Unit)? = null) {
        val prompt = rawPrompt.trim()
        if (prompt.isBlank()) {
            _state.value = _state.value.copy(aiError = "Enter a prompt or speak a command first.")
            return
        }
        if (prompt.length > 8000) {
            _state.value = _state.value.copy(aiError = "Prompt exceeds 8,000 characters.")
            return
        }

        activeAiJob?.cancel()
        activeAiJob = scope.launch {
            _state.value = _state.value.copy(aiLoading = true, aiError = "")
            val s = _state.value
            try {
                val bearer = resolveBearerToken()
                val payload = JSONObject().apply {
                    put("prompt", prompt)
                    put("preferredAgent", "main")
                    put("model", "IRNIX CORE")
                }
                val reqBuilder = Request.Builder()
                    .url("${s.serverBaseUrl}/api/cli/chat")
                    .post(payload.toString().toRequestBody("application/json".toMediaType()))
                if (bearer.isNotBlank()) {
                    reqBuilder.header("Authorization", "Bearer $bearer")
                } else if (s.deviceToken.isNotBlank()) {
                    reqBuilder.header("Authorization", "Bearer ${s.deviceToken}")
                }

                val resp = httpClient.newCall(reqBuilder.build()).execute()
                val raw = resp.body?.string().orEmpty()
                val json = runCatching { JSONObject(raw) }.getOrNull() ?: JSONObject()

                if (!resp.isSuccessful) {
                    val err = json.optString("error", "IRNIX Core HTTP ${resp.code}")
                    _state.value = _state.value.copy(aiLoading = false, aiError = err)
                    appendLog("AI request failed: $err")
                    return@launch
                }

                val blocked = json.optString("blockedReason", "")
                val reply = if (blocked.isNotBlank()) {
                    "Blocked: $blocked"
                } else {
                    json.optString("reply", "Done.").ifBlank { "Done." }
                }
                _state.value = _state.value.copy(
                    aiLoading = false,
                    aiResponse = reply,
                    aiError = "",
                )
                appendLog("IRNIX Core replied (${reply.length} chars).")
                onFinished?.invoke(reply)
            } catch (ce: CancellationException) {
                _state.value = _state.value.copy(aiLoading = false, aiError = "Request cancelled by user.")
                throw ce
            } catch (ex: Exception) {
                val msg = ex.message ?: "Unable to reach IRNIX Core backend."
                _state.value = _state.value.copy(aiLoading = false, aiError = msg)
                appendLog("AI error: $msg")
            }
        }
    }

    fun cancelActiveAiRequest() {
        activeAiJob?.cancel()
        activeAiJob = null
        _state.value = _state.value.copy(aiLoading = false, aiError = "Cancelled active request.")
        appendLog("Cancelled active AI request.")
    }

    fun fetchPlugins() {
        scope.launch {
            _state.value = _state.value.copy(pluginsLoading = true)
            val s = _state.value
            try {
                val bearer = resolveBearerToken()
                val reqBuilder = Request.Builder()
                    .url("${s.serverBaseUrl}/api/plugins?platform=rivalri")
                    .get()
                if (bearer.isNotBlank()) {
                    reqBuilder.header("Authorization", "Bearer $bearer")
                }
                val resp = httpClient.newCall(reqBuilder.build()).execute()
                val raw = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    _state.value = _state.value.copy(
                        pluginsLoading = false,
                        lastError = "Failed to load plugins (${resp.code}): ${extractError(raw)}",
                    )
                    return@launch
                }
                val json = JSONObject(raw)
                val parsed = parsePluginsArray(json.optJSONArray("plugins"))
                _state.value = _state.value.copy(pluginsLoading = false, plugins = parsed, lastError = "")
                appendLog("Synced ${parsed.size} shared IRNIX plugin(s).")
            } catch (ex: Exception) {
                _state.value = _state.value.copy(
                    pluginsLoading = false,
                    lastError = ex.message ?: "Plugin sync failed",
                )
            }
        }
    }

    fun togglePlugin(pluginId: String, installed: Boolean, enabled: Boolean) {
        scope.launch {
            val s = _state.value
            try {
                val bearer = resolveBearerToken()
                val body = JSONObject().apply {
                    put("installed", installed)
                    put("enabled", enabled)
                    put("actor", "rivalri-android")
                }
                val reqBuilder = Request.Builder()
                    .url("${s.serverBaseUrl}/api/plugins/$pluginId")
                    .patch(body.toString().toRequestBody("application/json".toMediaType()))
                if (bearer.isNotBlank()) {
                    reqBuilder.header("Authorization", "Bearer $bearer")
                }
                val resp = httpClient.newCall(reqBuilder.build()).execute()
                val raw = resp.body?.string().orEmpty()
                if (resp.isSuccessful) {
                    val json = JSONObject(raw)
                    val parsed = parsePluginsArray(json.optJSONArray("plugins"))
                    _state.value = _state.value.copy(plugins = parsed, lastError = "")
                    appendLog("Updated plugin $pluginId (installed=$installed, enabled=$enabled).")
                } else {
                    _state.value = _state.value.copy(lastError = extractError(raw))
                }
            } catch (ex: Exception) {
                _state.value = _state.value.copy(lastError = ex.message ?: "Plugin update failed")
            }
        }
    }

    fun testPlugin(pluginId: String) {
        scope.launch {
            val s = _state.value
            try {
                val bearer = resolveBearerToken()
                val body = JSONObject().apply { put("actor", "rivalri-android") }
                val reqBuilder = Request.Builder()
                    .url("${s.serverBaseUrl}/api/plugins/$pluginId/test")
                    .post(body.toString().toRequestBody("application/json".toMediaType()))
                if (bearer.isNotBlank()) {
                    reqBuilder.header("Authorization", "Bearer $bearer")
                }
                val resp = httpClient.newCall(reqBuilder.build()).execute()
                val raw = resp.body?.string().orEmpty()
                if (resp.isSuccessful) {
                    val json = JSONObject(raw)
                    val parsed = parsePluginsArray(json.optJSONArray("plugins"))
                    val msg = json.optJSONObject("plugin")?.optString("lastMessage") ?: "Tested $pluginId"
                    _state.value = _state.value.copy(plugins = parsed, lastError = "")
                    appendLog("Plugin test ($pluginId): $msg")
                } else {
                    _state.value = _state.value.copy(lastError = extractError(raw))
                }
            } catch (ex: Exception) {
                _state.value = _state.value.copy(lastError = ex.message ?: "Plugin test failed")
            }
        }
    }

    private fun parsePluginsArray(arr: JSONArray?): List<PluginRecord> {
        if (arr == null) return emptyList()
        val list = mutableListOf<PluginRecord>()
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            val permsArr = obj.optJSONArray("permissions")
            val perms = mutableListOf<String>()
            if (permsArr != null) {
                for (j in 0 until permsArr.length()) perms.add(permsArr.optString(j))
            }
            list.add(
                PluginRecord(
                    id = obj.optString("id"),
                    name = obj.optString("name"),
                    description = obj.optString("description"),
                    version = obj.optString("version"),
                    category = obj.optString("category", "system"),
                    installed = obj.optBoolean("installed", false),
                    enabled = obj.optBoolean("enabled", false),
                    permissions = perms,
                    lastStatus = obj.optString("lastStatus", "untested"),
                    lastMessage = obj.optString("lastMessage", ""),
                )
            )
        }
        return list
    }

    fun registerAndConnect() {
        shouldMaintainWs = true
        wsAuthRetryCount = 0
        scope.launch {
            val s = _state.value
            if (s.serverBaseUrl.isBlank()) {
                _state.value = s.copy(lastError = "Enter your IRNIX server HTTPS URL first.")
                return@launch
            }
            try {
                val bearer = resolveBearerToken()
                if (s.deviceToken.isBlank() && bearer.isBlank()) {
                    shouldMaintainWs = false
                    _state.value = s.copy(lastError = "Sign in with your IRNIX Firebase account before registering this device.")
                    return@launch
                }

                val battery = readBatteryState()
                val bodyJson = JSONObject().apply {
                    put("deviceId", s.deviceId)
                    put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL}")
                    put("platform", "android")
                    put("modelName", Build.MODEL)
                    put("osVersion", "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
                    put("appVersion", BuildConfig.VERSION_NAME)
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
                } else if (bearer.isNotBlank()) {
                    reqBuilder.header("Authorization", "Bearer $bearer")
                }

                val resp = httpClient.newCall(reqBuilder.build()).execute()
                val raw = resp.body?.string().orEmpty()
                if (!resp.isSuccessful) {
                    val errText = extractError(raw)
                    _state.value = _state.value.copy(
                        lastError = "Register failed (${resp.code}): $errText",
                    )
                    if (resp.code == 401 || resp.code == 403) {
                        shouldMaintainWs = false
                    } else {
                        scheduleReconnect()
                    }
                    return@launch
                }

                appendLog("Registered ${s.deviceId} on IRNIX relay.")
                openWebSocket()
            } catch (ex: Exception) {
                _state.value = _state.value.copy(lastError = ex.message ?: "Connection failed")
                appendLog("Register error: ${ex.message}")
                scheduleReconnect()
            }
        }
    }

    fun verifyPairingCode(codeRaw: String) {
        shouldMaintainWs = true
        wsAuthRetryCount = 0
        scope.launch {
            val s = _state.value
            val normalizedCode = codeRaw.trim().uppercase()
            if (normalizedCode.length < 8) {
                _state.value = s.copy(lastError = "Enter the 8-character XXXX-XXXX pairing code from IRNIX CAPITAL.")
                return@launch
            }
            try {
                val bearer = resolveBearerToken()
                if (bearer.isBlank()) {
                    _state.value = s.copy(lastError = "Active Firebase account session required to verify pairing.")
                    return@launch
                }

                val payload = JSONObject().apply {
                    put("androidDeviceId", s.deviceId)
                    put("pairingCode", normalizedCode)
                }
                val reqBuilder = Request.Builder()
                    .url("${s.serverBaseUrl}/api/connector/pairing/verify")
                    .post(payload.toString().toRequestBody("application/json".toMediaType()))
                    .header("Authorization", "Bearer $bearer")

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

    fun openWebSocket(forceTokenRefresh: Boolean = false) {
        shouldMaintainWs = true
        reconnectJob?.cancel()
        scope.launch {
            val freshAccountToken = resolveBearerToken(forceRefresh = forceTokenRefresh)
            val s = _state.value
            val wsUrl = s.serverBaseUrl
                .replaceFirst("https://", "wss://")
                .replaceFirst("http://", "ws://") + "/ws/device-connector"

            activeWs?.close(1000, "Reconnect")
            val req = Request.Builder().url(wsUrl).build()
            activeWs = httpClient.newWebSocket(req, object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    val current = _state.value
                    val auth = JSONObject().apply {
                        put("type", "auth")
                        put("deviceId", current.deviceId)
                        if (current.deviceToken.isNotBlank()) put("deviceToken", current.deviceToken)
                        if (freshAccountToken.isNotBlank()) {
                            put("firebaseIdToken", freshAccountToken)
                        } else if (current.accountToken.isNotBlank()) {
                            put("firebaseIdToken", current.accountToken)
                        }
                    }
                    webSocket.send(auth.toString())
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    handleIncomingMessage(text)
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    _state.value = _state.value.copy(wsConnected = false)
                    appendLog("WebSocket closed ($code): $reason")
                    if (shouldMaintainWs && code != 1000 && code != 4001) {
                        scheduleReconnect()
                    }
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    _state.value = _state.value.copy(wsConnected = false, lastError = t.message ?: "WS error")
                    appendLog("WS failure: ${t.message}")
                    if (shouldMaintainWs) {
                        scheduleReconnect()
                    }
                }
            })
        }
    }

    private fun scheduleReconnect() {
        if (!shouldMaintainWs || reconnectJob?.isActive == true) return
        val attempt = _state.value.reconnectAttempt + 1
        _state.value = _state.value.copy(reconnectAttempt = attempt)
        val backoffMs = min(30_000L, 2_000L shl min(attempt - 1, 4))
        reconnectJob = scope.launch {
            appendLog("Reconnecting WebSocket in ${backoffMs / 1000}s (attempt #$attempt)...")
            delay(backoffMs)
            if (shouldMaintainWs && !_state.value.wsConnected) {
                openWebSocket()
            }
        }
    }

    fun disconnectWebSocket() {
        shouldMaintainWs = false
        wsAuthRetryCount = 0
        reconnectJob?.cancel()
        activeWs?.close(1000, "User disconnect")
        activeWs = null
        _state.value = _state.value.copy(wsConnected = false, reconnectAttempt = 0)
    }

    private fun handleIncomingMessage(raw: String) {
        val msg = runCatching { JSONObject(raw) }.getOrNull() ?: return
        when (msg.optString("type")) {
            "auth_ok" -> {
                wsAuthRetryCount = 0
                _state.value = _state.value.copy(wsConnected = true, reconnectAttempt = 0, lastError = "")
                appendLog("WebSocket authenticated to IRNIX relay.")
                sendHeartbeat()
            }
            "auth_error" -> {
                val errMsg = msg.optString("error", "WebSocket authentication rejected.")
                appendLog("WebSocket auth_error: $errMsg")
                if (wsAuthRetryCount == 0 && shouldMaintainWs) {
                    wsAuthRetryCount = 1
                    activeWs?.close(1000, "Refreshing token")
                    scope.launch {
                        val refreshed = resolveBearerToken(forceRefresh = true)
                        if (refreshed.isNotBlank() && shouldMaintainWs) {
                            appendLog("Refreshed Firebase ID token; retrying WebSocket auth...")
                            openWebSocket(forceTokenRefresh = false)
                        } else {
                            shouldMaintainWs = false
                            reconnectJob?.cancel()
                            _state.value = _state.value.copy(
                                wsConnected = false,
                                reconnectAttempt = 0,
                                lastError = errMsg,
                            )
                        }
                    }
                } else {
                    shouldMaintainWs = false
                    reconnectJob?.cancel()
                    activeWs?.close(1000, "Auth rejected")
                    _state.value = _state.value.copy(
                        wsConnected = false,
                        reconnectAttempt = 0,
                        lastError = errMsg,
                    )
                }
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
                shouldMaintainWs = false
                wsAuthRetryCount = 0
                reconnectJob?.cancel()
                prefs.edit().remove("device_token").putBoolean("paired", false).apply()
                _state.value = _state.value.copy(
                    paired = false,
                    deviceToken = "",
                    wsConnected = false,
                    reconnectAttempt = 0,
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
        const val DEFAULT_PRODUCTION_URL = "https://irnix-shut.onrender.com"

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
