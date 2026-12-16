package com.irnix.rivalri

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.speech.RecognizerIntent
import android.speech.tts.TextToSpeech
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Extension
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.List
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Psychology
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.WbSunny
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.irnix.rivalri.auth.FirebaseAuthClient
import com.irnix.rivalri.auth.FirebaseAuthState
import com.irnix.rivalri.network.ConnectorWebSocketClient
import com.irnix.rivalri.services.IrnixAccessibilityService
import com.irnix.rivalri.services.IrnixCallScreeningService
import com.irnix.rivalri.services.ScreenShareService
import com.irnix.rivalri.ui.components.NeuralCoreState
import com.irnix.rivalri.ui.components.NeuralCoreView
import com.irnix.rivalri.ui.theme.IrnixPalette
import com.irnix.rivalri.ui.theme.IrnixTheme
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : ComponentActivity(), TextToSpeech.OnInitListener {

    private var tts: TextToSpeech? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        tts = TextToSpeech(this, this)
        val authClient = FirebaseAuthClient.get(this)
        val connectorClient = ConnectorWebSocketClient.get(this)

        setContent {
            IrnixTheme {
                val authState by authClient.state.collectAsState()

                LaunchedEffect(authState.isAuthenticated, authState.uid, authState.idToken) {
                    if (authState.isAuthenticated) {
                        connectorClient.syncAccountSession(
                            uid = authState.uid,
                            email = authState.email,
                            idToken = authState.idToken,
                        )
                    }
                }

                when {
                    !authState.isInitialized -> {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(IrnixPalette.Obsidian),
                            contentAlignment = Alignment.Center,
                        ) {
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(14.dp),
                            ) {
                                Text(
                                    text = "IRNIX RIVALRI",
                                    color = IrnixPalette.TextPrimary,
                                    fontSize = 20.sp,
                                    fontWeight = FontWeight.Bold,
                                )
                                CircularProgressIndicator(
                                    color = IrnixPalette.ChampagneGold,
                                    strokeWidth = 2.5.dp,
                                    modifier = Modifier.size(28.dp),
                                )
                                Text(
                                    text = "RESTORING ENCRYPTED SESSION...",
                                    color = IrnixPalette.TextSecondary,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 10.sp,
                                )
                            }
                        }
                    }

                    !authState.isAuthenticated -> {
                        RivalriAuthGateScreen(
                            authState = authState,
                            authClient = authClient,
                        )
                    }

                    else -> {
                        RivalriRootScreen(
                            authState = authState,
                            authClient = authClient,
                            connectorClient = connectorClient,
                            onSpeak = { line ->
                                tts?.speak(line, TextToSpeech.QUEUE_FLUSH, null, "irnix_tts")
                            },
                        )
                    }
                }
            }
        }
    }

    override fun onInit(status: Int) {
        if (status == TextToSpeech.SUCCESS) {
            tts?.language = Locale.US
        }
    }

    override fun onDestroy() {
        tts?.shutdown()
        super.onDestroy()
    }
}

private enum class AuthFormMode {
    LOGIN,
    SIGNUP,
    RESET,
}

@Composable
private fun RivalriAuthGateScreen(
    authState: FirebaseAuthState,
    authClient: FirebaseAuthClient,
) {
    var mode by remember { mutableStateOf(AuthFormMode.LOGIN) }
    var displayName by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var confirmPassword by remember { mutableStateOf("") }
    var showPassword by remember { mutableStateOf(false) }
    var localError by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(IrnixPalette.Obsidian)
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            text = "IRNIX SHUT · MOBILE EDITION",
            color = IrnixPalette.ChampagneGold,
            fontFamily = FontFamily.Monospace,
            fontSize = 10.sp,
            fontWeight = FontWeight.SemiBold,
        )
        Spacer(modifier = Modifier.height(4.dp))
        Text(
            text = "IRNIX RIVALRI",
            color = IrnixPalette.TextPrimary,
            fontSize = 24.sp,
            fontWeight = FontWeight.Bold,
        )
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = "Authenticate with your IRNIX Firebase account to unlock Neural-Core AI, Device Connector, and Live Weather.",
            color = IrnixPalette.TextSecondary,
            fontSize = 12.sp,
        )

        Spacer(modifier = Modifier.height(18.dp))

        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = IrnixPalette.Graphite),
            border = BorderStroke(1.dp, IrnixPalette.Hairline),
            shape = RoundedCornerShape(12.dp),
        ) {
            Column(modifier = Modifier.padding(18.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    if (mode == AuthFormMode.LOGIN) {
                        Button(
                            onClick = {
                                mode = AuthFormMode.LOGIN
                                localError = ""
                                authClient.clearMessages()
                            },
                            modifier = Modifier.weight(1f),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = IrnixPalette.ChampagneGold,
                                contentColor = IrnixPalette.Obsidian,
                            ),
                        ) { Text("Sign In", fontWeight = FontWeight.SemiBold, fontSize = 12.sp) }
                    } else {
                        OutlinedButton(
                            onClick = {
                                mode = AuthFormMode.LOGIN
                                localError = ""
                                authClient.clearMessages()
                            },
                            modifier = Modifier.weight(1f),
                        ) { Text("Sign In", fontSize = 12.sp) }
                    }

                    if (mode == AuthFormMode.SIGNUP) {
                        Button(
                            onClick = {
                                mode = AuthFormMode.SIGNUP
                                localError = ""
                                authClient.clearMessages()
                            },
                            modifier = Modifier.weight(1f),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = IrnixPalette.ChampagneGold,
                                contentColor = IrnixPalette.Obsidian,
                            ),
                        ) { Text("Create Account", fontWeight = FontWeight.SemiBold, fontSize = 12.sp) }
                    } else {
                        OutlinedButton(
                            onClick = {
                                mode = AuthFormMode.SIGNUP
                                localError = ""
                                authClient.clearMessages()
                            },
                            modifier = Modifier.weight(1f),
                        ) { Text("Create Account", fontSize = 12.sp) }
                    }
                }

                Spacer(modifier = Modifier.height(14.dp))

                if (mode == AuthFormMode.SIGNUP) {
                    OutlinedTextField(
                        value = displayName,
                        onValueChange = { displayName = it },
                        label = { Text("Full Name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(modifier = Modifier.height(10.dp))
                }

                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it },
                    label = { Text("Email Address") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )

                if (mode != AuthFormMode.RESET) {
                    Spacer(modifier = Modifier.height(10.dp))
                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it },
                        label = { Text("Password") },
                        singleLine = true,
                        visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                        trailingIcon = {
                            TextButton(onClick = { showPassword = !showPassword }) {
                                Text(
                                    text = if (showPassword) "Hide" else "Show",
                                    color = IrnixPalette.ChampagneGold,
                                    fontSize = 11.sp,
                                )
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }

                if (mode == AuthFormMode.SIGNUP) {
                    Spacer(modifier = Modifier.height(10.dp))
                    OutlinedTextField(
                        value = confirmPassword,
                        onValueChange = { confirmPassword = it },
                        label = { Text("Confirm Password") },
                        singleLine = true,
                        visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }

                val combinedError = localError.ifBlank { authState.errorMessage }
                if (combinedError.isNotBlank()) {
                    Spacer(modifier = Modifier.height(12.dp))
                    Text(
                        text = combinedError,
                        color = IrnixPalette.RubyCrimson,
                        fontSize = 12.sp,
                    )
                }

                if (authState.infoMessage.isNotBlank()) {
                    Spacer(modifier = Modifier.height(12.dp))
                    Text(
                        text = authState.infoMessage,
                        color = IrnixPalette.SemanticSuccess,
                        fontSize = 12.sp,
                    )
                }

                Spacer(modifier = Modifier.height(14.dp))

                Button(
                    enabled = !authState.isLoading,
                    onClick = {
                        localError = ""
                        when (mode) {
                            AuthFormMode.LOGIN -> authClient.signInWithEmail(email, password)
                            AuthFormMode.SIGNUP -> {
                                if (password != confirmPassword) {
                                    localError = "Passwords do not match."
                                } else {
                                    authClient.signUpWithEmail(email, password, displayName)
                                }
                            }
                            AuthFormMode.RESET -> authClient.sendPasswordReset(email)
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = IrnixPalette.ChampagneGold,
                        contentColor = IrnixPalette.Obsidian,
                    ),
                ) {
                    if (authState.isLoading) {
                        CircularProgressIndicator(
                            color = IrnixPalette.Obsidian,
                            strokeWidth = 2.dp,
                            modifier = Modifier.size(16.dp),
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                    }
                    Text(
                        text = when (mode) {
                            AuthFormMode.LOGIN -> if (authState.isLoading) "Signing In..." else "Sign In to IRNIX RIVALRI"
                            AuthFormMode.SIGNUP -> if (authState.isLoading) "Creating Account..." else "Create Account & Enter"
                            AuthFormMode.RESET -> if (authState.isLoading) "Sending Email..." else "Send Password Reset Link"
                        },
                        fontWeight = FontWeight.SemiBold,
                    )
                }

                Spacer(modifier = Modifier.height(8.dp))
                TextButton(
                    onClick = {
                        localError = ""
                        authClient.clearMessages()
                        mode = if (mode == AuthFormMode.RESET) AuthFormMode.LOGIN else AuthFormMode.RESET
                    },
                    modifier = Modifier.align(Alignment.End),
                ) {
                    Text(
                        text = if (mode == AuthFormMode.RESET) "Back to Sign In" else "Forgot Password?",
                        color = IrnixPalette.TextSecondary,
                        fontSize = 12.sp,
                    )
                }
            }
        }
    }
}

private fun hasLocationPermission(context: Context): Boolean {
    val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
    val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    return fine || coarse
}

@SuppressLint("MissingPermission")
private fun fetchDeviceGpsCoordinates(
    context: Context,
    onResult: (lat: Double?, lon: Double?, errorMessage: String?) -> Unit,
) {
    val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
    if (lm == null) {
        onResult(null, null, "Android Location service unavailable on this device.")
        return
    }

    val providers = listOf(
        LocationManager.FUSED_PROVIDER,
        LocationManager.GPS_PROVIDER,
        LocationManager.NETWORK_PROVIDER,
        LocationManager.PASSIVE_PROVIDER,
    ).filter { provider ->
        runCatching { lm.allProviders.contains(provider) && lm.isProviderEnabled(provider) }.getOrDefault(false)
    }

    val bestLastKnown = providers
        .mapNotNull { provider -> runCatching { lm.getLastKnownLocation(provider) }.getOrNull() }
        .maxByOrNull { it.time }

    val now = System.currentTimeMillis()
    if (bestLastKnown != null && now - bestLastKnown.time <= 10 * 60 * 1000L) {
        onResult(bestLastKnown.latitude, bestLastKnown.longitude, null)
        return
    }

    val activeProvider = providers.firstOrNull { it != LocationManager.PASSIVE_PROVIDER }
    if (activeProvider == null) {
        if (bestLastKnown != null) {
            onResult(bestLastKnown.latitude, bestLastKnown.longitude, null)
        } else {
            onResult(null, null, "Device Location (GPS) is turned off. Enable Location or search by city below.")
        }
        return
    }

    val delivered = AtomicBoolean(false)
    val mainHandler = Handler(Looper.getMainLooper())

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val signal = CancellationSignal()
        mainHandler.postDelayed({
            if (delivered.compareAndSet(false, true)) {
                signal.cancel()
                if (bestLastKnown != null) {
                    onResult(bestLastKnown.latitude, bestLastKnown.longitude, null)
                } else {
                    onResult(null, null, "GPS fix timed out. Enter a city manually below.")
                }
            }
        }, 8_000L)

        runCatching {
            lm.getCurrentLocation(activeProvider, signal, context.mainExecutor) { loc: Location? ->
                if (delivered.compareAndSet(false, true)) {
                    if (loc != null) {
                        onResult(loc.latitude, loc.longitude, null)
                    } else if (bestLastKnown != null) {
                        onResult(bestLastKnown.latitude, bestLastKnown.longitude, null)
                    } else {
                        onResult(null, null, "Unable to obtain GPS coordinates. Enter a city manually below.")
                    }
                }
            }
        }.onFailure {
            if (delivered.compareAndSet(false, true)) {
                onResult(null, null, "Unable to read GPS location. Enter a city manually below.")
            }
        }
    } else {
        @Suppress("DEPRECATION")
        val listener = object : LocationListener {
            override fun onLocationChanged(location: Location) {
                if (delivered.compareAndSet(false, true)) {
                    onResult(location.latitude, location.longitude, null)
                }
            }

            @Deprecated("Deprecated in Java")
            override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
            override fun onProviderEnabled(provider: String) {}
            override fun onProviderDisabled(provider: String) {}
        }

        mainHandler.postDelayed({
            if (delivered.compareAndSet(false, true)) {
                runCatching { lm.removeUpdates(listener) }
                if (bestLastKnown != null) {
                    onResult(bestLastKnown.latitude, bestLastKnown.longitude, null)
                } else {
                    onResult(null, null, "GPS fix timed out. Enter a city manually below.")
                }
            }
        }, 8_000L)

        runCatching {
            @Suppress("DEPRECATION")
            lm.requestSingleUpdate(activeProvider, listener, Looper.getMainLooper())
        }.onFailure {
            if (delivered.compareAndSet(false, true)) {
                onResult(null, null, "Unable to request GPS update. Enter a city manually below.")
            }
        }
    }
}

@Composable
private fun RivalriRootScreen(
    authState: FirebaseAuthState,
    authClient: FirebaseAuthClient,
    connectorClient: ConnectorWebSocketClient,
    onSpeak: (String) -> Unit,
) {
    val context = LocalContext.current
    val state by connectorClient.state.collectAsState()
    var selectedTab by remember { mutableIntStateOf(0) }
    var coreState by remember { mutableStateOf(NeuralCoreState.IDLE) }
    var promptInput by remember { mutableStateOf("") }
    var weatherCityInput by remember { mutableStateOf("") }
    var voiceStatus by remember { mutableStateOf("Tap Neural-Core, speak, or type a mobile command for IRNIX RIVALRI.") }

    var serverUrlInput by remember(state.serverBaseUrl) { mutableStateOf(state.serverBaseUrl) }
    var tokenInput by remember(state.accountToken) { mutableStateOf(state.accountToken) }
    var pairingCodeInput by remember { mutableStateOf("") }

    fun triggerGpsWeatherLookup() {
        fetchDeviceGpsCoordinates(context) { lat, lon, err ->
            if (lat != null && lon != null) {
                connectorClient.fetchWeather(lat = lat, lon = lon, city = null)
            } else {
                connectorClient.setWeatherError(err ?: "Location unavailable. Enter a city name.")
            }
        }
    }

    val locationPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestMultiplePermissions(),
    ) { grants ->
        val granted = grants[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            grants[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        if (granted) {
            triggerGpsWeatherLookup()
        } else {
            connectorClient.setWeatherError("Location permission denied. Enter a city manually or enable Location permission.")
        }
    }

    LaunchedEffect(authState.uid) {
        if (hasLocationPermission(context)) {
            triggerGpsWeatherLookup()
        } else {
            connectorClient.fetchWeather(city = weatherCityInput.ifBlank { "London" })
        }
    }

    LaunchedEffect(state.aiLoading, state.aiError) {
        coreState = when {
            state.aiLoading -> NeuralCoreState.EXECUTING
            state.aiError.isNotBlank() -> NeuralCoreState.ERROR
            else -> NeuralCoreState.IDLE
        }
    }

    LaunchedEffect(selectedTab) {
        if (selectedTab == 1 && state.plugins.isEmpty()) {
            connectorClient.fetchPlugins()
        }
    }

    val screenCaptureLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult(),
    ) { res ->
        if (res.resultCode == Activity.RESULT_OK && res.data != null) {
            val svcIntent = Intent(context, ScreenShareService::class.java).apply {
                action = ScreenShareService.ACTION_START
                putExtra(ScreenShareService.EXTRA_RESULT_CODE, res.resultCode)
                putExtra(ScreenShareService.EXTRA_RESULT_DATA, res.data)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(svcIntent)
            } else {
                context.startService(svcIntent)
            }
            connectorClient.appendLog("MediaProjection foreground stream started.")
            coreState = NeuralCoreState.EXECUTING
        } else {
            connectorClient.appendLog("User declined Android screen projection prompt.")
        }
    }

    val roleLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult(),
    ) {
        connectorClient.sendHeartbeat()
        connectorClient.appendLog("Call screening role status updated.")
    }

    val voiceLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.StartActivityForResult(),
    ) { res ->
        val matches = res.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
        val spoken = matches?.firstOrNull().orEmpty()
        if (spoken.isNotBlank()) {
            voiceStatus = "Heard: \"$spoken\""
            promptInput = spoken
            connectorClient.appendLog("Voice input: $spoken")
            connectorClient.askAssistant(spoken) { reply ->
                coreState = NeuralCoreState.SPEAKING
                onSpeak(reply.take(280))
            }
        } else {
            coreState = NeuralCoreState.IDLE
        }
    }

    Scaffold(
        containerColor = IrnixPalette.Obsidian,
        bottomBar = {
            NavigationBar(containerColor = IrnixPalette.Graphite) {
                NavigationBarItem(
                    selected = selectedTab == 0,
                    onClick = { selectedTab = 0 },
                    icon = { Icon(Icons.Filled.Psychology, contentDescription = "Core") },
                    label = { Text("Core", fontSize = 11.sp) },
                )
                NavigationBarItem(
                    selected = selectedTab == 1,
                    onClick = { selectedTab = 1 },
                    icon = { Icon(Icons.Filled.Extension, contentDescription = "Plugins") },
                    label = { Text("Plugins", fontSize = 11.sp) },
                )
                NavigationBarItem(
                    selected = selectedTab == 2,
                    onClick = { selectedTab = 2 },
                    icon = { Icon(Icons.Filled.Link, contentDescription = "Connector") },
                    label = { Text("Link", fontSize = 11.sp) },
                )
                NavigationBarItem(
                    selected = selectedTab == 3,
                    onClick = { selectedTab = 3 },
                    icon = { Icon(Icons.Filled.Call, contentDescription = "Access") },
                    label = { Text("Access", fontSize = 11.sp) },
                )
                NavigationBarItem(
                    selected = selectedTab == 4,
                    onClick = { selectedTab = 4 },
                    icon = { Icon(Icons.Filled.List, contentDescription = "Logs") },
                    label = { Text("Logs", fontSize = 11.sp) },
                )
            }
        },
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(IrnixPalette.Obsidian)
                .padding(innerPadding)
                .padding(16.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "IRNIX RIVALRI",
                        color = IrnixPalette.TextPrimary,
                        fontSize = 19.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    val linkStatus = when {
                        state.wsConnected -> "WS LINK ACTIVE · ${state.deviceId}"
                        state.reconnectAttempt > 0 -> "RECONNECTING (#${state.reconnectAttempt}) · ${state.deviceId}"
                        else -> "AI CORE DIRECT · ${state.deviceId}"
                    }
                    Text(
                        text = linkStatus,
                        color = if (state.wsConnected) IrnixPalette.SemanticSuccess else IrnixPalette.TextSecondary,
                        fontFamily = FontFamily.Monospace,
                        fontSize = 10.sp,
                    )
                    if (authState.email.isNotBlank()) {
                        Text(
                            text = authState.email,
                            color = IrnixPalette.TextSecondary,
                            fontSize = 10.sp,
                        )
                    }
                }
                OutlinedButton(
                    onClick = {
                        connectorClient.onSignedOut()
                        authClient.signOut()
                    },
                    border = BorderStroke(1.dp, IrnixPalette.RubyCrimson.copy(alpha = 0.5f)),
                ) {
                    Text("Sign Out", color = IrnixPalette.RubyCrimson, fontSize = 11.sp)
                }
            }

            Spacer(modifier = Modifier.height(14.dp))

            when (selectedTab) {
                0 -> {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(containerColor = IrnixPalette.Graphite),
                            border = BorderStroke(1.dp, IrnixPalette.Hairline),
                            shape = RoundedCornerShape(14.dp),
                        ) {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(18.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                            ) {
                                NeuralCoreView(
                                    state = coreState,
                                    size = 180.dp,
                                    onTap = {
                                        coreState = NeuralCoreState.LISTENING
                                        val recIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                                            putExtra(
                                                RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                                                RecognizerIntent.LANGUAGE_MODEL_FREE_FORM,
                                            )
                                            putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak to IRNIX RIVALRI")
                                        }
                                        runCatching { voiceLauncher.launch(recIntent) }
                                            .onFailure {
                                                voiceStatus = "Speech recognizer unavailable. Use text prompt below."
                                                coreState = NeuralCoreState.ERROR
                                            }
                                    },
                                )
                                Spacer(modifier = Modifier.height(10.dp))
                                Text(voiceStatus, color = IrnixPalette.TextSecondary, fontSize = 12.sp)
                                Spacer(modifier = Modifier.height(10.dp))

                                OutlinedTextField(
                                    value = promptInput,
                                    onValueChange = { promptInput = it },
                                    label = { Text("Ask IRNIX Core") },
                                    placeholder = { Text("Summarize updates, check weather, or trigger workflow...") },
                                    modifier = Modifier.fillMaxWidth(),
                                    maxLines = 3,
                                )
                                Spacer(modifier = Modifier.height(10.dp))

                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Button(
                                        onClick = {
                                            coreState = NeuralCoreState.LISTENING
                                            val recIntent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                                                putExtra(
                                                    RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                                                    RecognizerIntent.LANGUAGE_MODEL_FREE_FORM,
                                                )
                                            }
                                            runCatching { voiceLauncher.launch(recIntent) }
                                                .onFailure {
                                                    voiceStatus = "Speech input unavailable on this device."
                                                    coreState = NeuralCoreState.ERROR
                                                }
                                        },
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = IrnixPalette.Obsidian,
                                            contentColor = IrnixPalette.ChampagneGold,
                                        ),
                                        border = BorderStroke(1.dp, IrnixPalette.ChampagneGold.copy(alpha = 0.4f)),
                                    ) {
                                        Icon(Icons.Filled.Mic, contentDescription = "Voice")
                                        Text(" Voice")
                                    }

                                    if (state.aiLoading) {
                                        Button(
                                            onClick = { connectorClient.cancelActiveAiRequest() },
                                            modifier = Modifier.weight(1f),
                                            colors = ButtonDefaults.buttonColors(
                                                containerColor = IrnixPalette.RubyCrimson,
                                                contentColor = IrnixPalette.TextPrimary,
                                            ),
                                        ) {
                                            Icon(Icons.Filled.Close, contentDescription = "Cancel")
                                            Text(" Cancel")
                                        }
                                    } else {
                                        Button(
                                            onClick = {
                                                connectorClient.askAssistant(promptInput) { reply ->
                                                    onSpeak(reply.take(280))
                                                }
                                            },
                                            modifier = Modifier.weight(1f),
                                            colors = ButtonDefaults.buttonColors(
                                                containerColor = IrnixPalette.ChampagneGold,
                                                contentColor = IrnixPalette.Obsidian,
                                            ),
                                        ) {
                                            Icon(Icons.Filled.Send, contentDescription = "Send")
                                            Text(" Send", fontWeight = FontWeight.SemiBold)
                                        }
                                    }
                                }
                            }
                        }

                        if (state.aiError.isNotBlank()) {
                            Card(
                                modifier = Modifier.fillMaxWidth(),
                                colors = CardDefaults.cardColors(containerColor = IrnixPalette.Graphite),
                                border = BorderStroke(1.dp, IrnixPalette.RubyCrimson),
                            ) {
                                Text(
                                    text = state.aiError,
                                    color = IrnixPalette.RubyCrimson,
                                    fontSize = 12.sp,
                                    modifier = Modifier.padding(14.dp),
                                )
                            }
                        }

                        if (state.aiResponse.isNotBlank()) {
                            Card(
                                modifier = Modifier.fillMaxWidth(),
                                colors = CardDefaults.cardColors(containerColor = IrnixPalette.Graphite),
                                border = BorderStroke(1.dp, IrnixPalette.ChampagneGold.copy(alpha = 0.35f)),
                            ) {
                                Column(modifier = Modifier.padding(14.dp)) {
                                    Text(
                                        text = "IRNIX CORE RESPONSE",
                                        color = IrnixPalette.ChampagneGold,
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 10.sp,
                                    )
                                    Spacer(modifier = Modifier.height(6.dp))
                                    Text(
                                        text = state.aiResponse,
                                        color = IrnixPalette.TextPrimary,
                                        fontSize = 13.sp,
                                    )
                                }
                            }
                        }

                        // Live Weather & GPS Location Panel
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(containerColor = IrnixPalette.Graphite),
                            border = BorderStroke(1.dp, IrnixPalette.Hairline),
                            shape = RoundedCornerShape(12.dp),
                        ) {
                            Column(modifier = Modifier.padding(16.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Icon(
                                            Icons.Filled.WbSunny,
                                            contentDescription = "Weather",
                                            tint = IrnixPalette.ChampagneGold,
                                            modifier = Modifier.size(16.dp),
                                        )
                                        Spacer(modifier = Modifier.width(6.dp))
                                        Text(
                                            text = "LIVE WEATHER & LOCATION",
                                            color = IrnixPalette.ChampagneGold,
                                            fontFamily = FontFamily.Monospace,
                                            fontSize = 11.sp,
                                        )
                                    }

                                    OutlinedButton(
                                        onClick = {
                                            if (hasLocationPermission(context)) {
                                                triggerGpsWeatherLookup()
                                            } else {
                                                locationPermissionLauncher.launch(
                                                    arrayOf(
                                                        Manifest.permission.ACCESS_FINE_LOCATION,
                                                        Manifest.permission.ACCESS_COARSE_LOCATION,
                                                    ),
                                                )
                                            }
                                        },
                                    ) {
                                        Icon(
                                            Icons.Filled.LocationOn,
                                            contentDescription = "Use GPS",
                                            tint = IrnixPalette.ChampagneGold,
                                            modifier = Modifier.size(14.dp),
                                        )
                                        Spacer(modifier = Modifier.width(4.dp))
                                        Text("Use GPS", fontSize = 11.sp, color = IrnixPalette.ChampagneGold)
                                    }
                                }

                                Spacer(modifier = Modifier.height(10.dp))

                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    OutlinedTextField(
                                        value = weatherCityInput,
                                        onValueChange = { weatherCityInput = it },
                                        label = { Text("City fallback (e.g. Tokyo)") },
                                        singleLine = true,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Button(
                                        onClick = {
                                            val target = weatherCityInput.trim()
                                            if (target.isNotBlank()) {
                                                connectorClient.fetchWeather(city = target)
                                            } else if (hasLocationPermission(context)) {
                                                triggerGpsWeatherLookup()
                                            } else {
                                                connectorClient.fetchWeather(city = "London")
                                            }
                                        },
                                        colors = ButtonDefaults.buttonColors(
                                            containerColor = IrnixPalette.ChampagneGold,
                                            contentColor = IrnixPalette.Obsidian,
                                        ),
                                    ) {
                                        Icon(Icons.Filled.Refresh, contentDescription = "Fetch", modifier = Modifier.size(16.dp))
                                    }
                                }

                                val weather = state.weather
                                if (weather.loading) {
                                    Spacer(modifier = Modifier.height(10.dp))
                                    Text(
                                        text = "Syncing live weather telemetry...",
                                        color = IrnixPalette.TextSecondary,
                                        fontSize = 12.sp,
                                    )
                                }
                                if (weather.error.isNotBlank()) {
                                    Spacer(modifier = Modifier.height(10.dp))
                                    Text(
                                        text = weather.error,
                                        color = IrnixPalette.RubyCrimson,
                                        fontSize = 12.sp,
                                    )
                                }
                                if (weather.temperatureC != null) {
                                    Spacer(modifier = Modifier.height(12.dp))
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Column {
                                            Text(
                                                text = weather.location,
                                                color = IrnixPalette.TextPrimary,
                                                fontWeight = FontWeight.SemiBold,
                                                fontSize = 15.sp,
                                            )
                                            Text(
                                                text = buildString {
                                                    append(weather.condition)
                                                    if (weather.resolvedFrom.isNotBlank()) {
                                                        append(" · ${weather.resolvedFrom.uppercase()}")
                                                    }
                                                },
                                                color = IrnixPalette.TextSecondary,
                                                fontSize = 11.sp,
                                            )
                                            if (weather.coordinates.isNotBlank()) {
                                                Text(
                                                    text = "GPS: ${weather.coordinates}",
                                                    color = IrnixPalette.TextSecondary,
                                                    fontFamily = FontFamily.Monospace,
                                                    fontSize = 10.sp,
                                                )
                                            }
                                        }
                                        Text(
                                            text = "${weather.temperatureC}°C",
                                            color = IrnixPalette.ChampagneGold,
                                            fontSize = 28.sp,
                                            fontWeight = FontWeight.Bold,
                                            fontFamily = FontFamily.Monospace,
                                        )
                                    }
                                    Spacer(modifier = Modifier.height(8.dp))
                                    Text(
                                        text = "Feels like ${weather.feelsLikeC ?: weather.temperatureC}°C · Wind ${weather.windKph ?: 0} km/h · Humidity ${weather.humidity ?: 0}%",
                                        color = IrnixPalette.TextSecondary,
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 10.sp,
                                    )

                                    if (weather.forecast.isNotEmpty()) {
                                        Spacer(modifier = Modifier.height(10.dp))
                                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                            weather.forecast.take(4).forEach { day ->
                                                Row(
                                                    modifier = Modifier.fillMaxWidth(),
                                                    horizontalArrangement = Arrangement.SpaceBetween,
                                                ) {
                                                    Text(
                                                        text = day.date,
                                                        color = IrnixPalette.TextSecondary,
                                                        fontFamily = FontFamily.Monospace,
                                                        fontSize = 10.sp,
                                                    )
                                                    Text(
                                                        text = day.condition,
                                                        color = IrnixPalette.TextPrimary,
                                                        fontSize = 11.sp,
                                                    )
                                                    Text(
                                                        text = "${day.maxC}° / ${day.minC}°",
                                                        color = IrnixPalette.ChampagneGold,
                                                        fontFamily = FontFamily.Monospace,
                                                        fontSize = 10.sp,
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                1 -> {
                    Column(modifier = Modifier.fillMaxSize()) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "SHARED ECOSYSTEM PLUGINS",
                                color = IrnixPalette.ChampagneGold,
                                fontFamily = FontFamily.Monospace,
                                fontSize = 11.sp,
                            )
                            OutlinedButton(onClick = { connectorClient.fetchPlugins() }) {
                                Text(if (state.pluginsLoading) "Syncing..." else "Refresh", fontSize = 11.sp)
                            }
                        }
                        Spacer(modifier = Modifier.height(8.dp))
                        LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            items(state.plugins) { p ->
                                Card(
                                    modifier = Modifier.fillMaxWidth(),
                                    colors = CardDefaults.cardColors(containerColor = IrnixPalette.Graphite),
                                    border = BorderStroke(1.dp, IrnixPalette.Hairline),
                                ) {
                                    Column(modifier = Modifier.padding(14.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                        ) {
                                            Text(p.name, color = IrnixPalette.TextPrimary, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                                            Text(
                                                text = if (!p.installed) "CATALOG" else if (p.enabled) "ACTIVE" else "PAUSED",
                                                color = if (p.enabled) IrnixPalette.SemanticSuccess else IrnixPalette.TextSecondary,
                                                fontFamily = FontFamily.Monospace,
                                                fontSize = 10.sp,
                                            )
                                        }
                                        Spacer(modifier = Modifier.height(4.dp))
                                        Text(p.description, color = IrnixPalette.TextSecondary, fontSize = 12.sp)
                                        if (p.lastMessage.isNotBlank()) {
                                            Spacer(modifier = Modifier.height(6.dp))
                                            Text(
                                                text = p.lastMessage,
                                                color = if (p.lastStatus == "ok") IrnixPalette.SemanticSuccess else IrnixPalette.GoldHighlight,
                                                fontSize = 11.sp,
                                            )
                                        }
                                        Spacer(modifier = Modifier.height(10.dp))
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            OutlinedButton(onClick = { connectorClient.testPlugin(p.id) }) {
                                                Text("Test", fontSize = 11.sp)
                                            }
                                            Button(
                                                onClick = {
                                                    if (!p.installed) {
                                                        connectorClient.togglePlugin(p.id, true, true)
                                                    } else {
                                                        connectorClient.togglePlugin(p.id, true, !p.enabled)
                                                    }
                                                },
                                                colors = ButtonDefaults.buttonColors(
                                                    containerColor = IrnixPalette.ChampagneGold,
                                                    contentColor = IrnixPalette.Obsidian,
                                                ),
                                            ) {
                                                Text(
                                                    text = if (!p.installed) "Install" else if (p.enabled) "Disable" else "Enable",
                                                    fontSize = 11.sp,
                                                    fontWeight = FontWeight.SemiBold,
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                2 -> {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .verticalScroll(rememberScrollState()),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(containerColor = IrnixPalette.Graphite),
                            border = BorderStroke(1.dp, IrnixPalette.Hairline),
                        ) {
                            Column(modifier = Modifier.padding(16.dp)) {
                                Text("IRNIX DEVICE CONNECTOR", color = IrnixPalette.ChampagneGold, fontFamily = FontFamily.Monospace, fontSize = 11.sp)
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = "Account Session: ${authState.email.ifBlank { authState.uid }} (Auto-refreshed)",
                                    color = IrnixPalette.TextSecondary,
                                    fontSize = 11.sp,
                                )
                                Spacer(modifier = Modifier.height(8.dp))

                                if (state.pairingBanner.isNotBlank()) {
                                    Text(
                                        text = state.pairingBanner,
                                        color = IrnixPalette.SemanticSuccess,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 13.sp,
                                    )
                                    Spacer(modifier = Modifier.height(8.dp))
                                }
                                if (state.lastError.isNotBlank()) {
                                    Text(text = state.lastError, color = IrnixPalette.RubyCrimson, fontSize = 12.sp)
                                    Spacer(modifier = Modifier.height(8.dp))
                                }

                                OutlinedTextField(
                                    value = serverUrlInput,
                                    onValueChange = { serverUrlInput = it },
                                    label = { Text("IRNIX CAPITAL Relay HTTPS URL") },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth(),
                                )
                                Spacer(modifier = Modifier.height(8.dp))
                                OutlinedTextField(
                                    value = tokenInput,
                                    onValueChange = { tokenInput = it },
                                    label = { Text("Account Token (Auto-synced from Firebase)") },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth(),
                                )
                                Spacer(modifier = Modifier.height(10.dp))
                                Button(
                                    onClick = {
                                        if (connectorClient.updateConnectionSettings(serverUrlInput, tokenInput)) {
                                            connectorClient.registerAndConnect()
                                        }
                                    },
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = IrnixPalette.ChampagneGold,
                                        contentColor = IrnixPalette.Obsidian,
                                    ),
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Text("Register Online & Open WebSocket", fontWeight = FontWeight.SemiBold)
                                }

                                if (state.wsConnected || state.reconnectAttempt > 0) {
                                    Spacer(modifier = Modifier.height(6.dp))
                                    OutlinedButton(
                                        onClick = { connectorClient.disconnectWebSocket() },
                                        modifier = Modifier.fillMaxWidth(),
                                    ) {
                                        Text("Disconnect WebSocket", color = IrnixPalette.RubyCrimson)
                                    }
                                }

                                Spacer(modifier = Modifier.height(14.dp))
                                OutlinedTextField(
                                    value = pairingCodeInput,
                                    onValueChange = { pairingCodeInput = it.uppercase() },
                                    label = { Text("XXXX-XXXX Code from Windows PC") },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth(),
                                )
                                Spacer(modifier = Modifier.height(8.dp))
                                OutlinedButton(
                                    onClick = { connectorClient.verifyPairingCode(pairingCodeInput) },
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Text("Verify & Connect Persistent Link", color = IrnixPalette.ChampagneGold)
                                }
                            }
                        }

                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(containerColor = IrnixPalette.Graphite),
                            border = BorderStroke(1.dp, IrnixPalette.Hairline),
                        ) {
                            Column(modifier = Modifier.padding(16.dp)) {
                                Text(
                                    text = "ACCOUNT, VERSION & UPDATES",
                                    color = IrnixPalette.ChampagneGold,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 11.sp,
                                )
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = "Installed Build: v${BuildConfig.VERSION_NAME} (code ${BuildConfig.VERSION_CODE})",
                                    color = IrnixPalette.TextPrimary,
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                Text(
                                    text = "RIVALRI Entitlement: ${state.entitlementStatus.ifBlank { "syncing..." }.uppercase()}" +
                                        if (state.entitlementSource.isNotBlank()) " (${state.entitlementSource})" else "",
                                    color = if (state.entitlementStatus == "active") IrnixPalette.SemanticSuccess else IrnixPalette.TextSecondary,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 11.sp,
                                )
                                Spacer(modifier = Modifier.height(10.dp))

                                val rel = state.releaseUpdate
                                if (rel.error.isNotBlank()) {
                                    Text(text = rel.error, color = IrnixPalette.RubyCrimson, fontSize = 12.sp)
                                    Spacer(modifier = Modifier.height(8.dp))
                                } else if (rel.checked) {
                                    Text(
                                        text = if (rel.updateAvailable) {
                                            "Update Available: v${rel.latestVersion} (build ${rel.buildNumber})"
                                        } else {
                                            "Up to Date: v${rel.latestVersion.ifBlank { BuildConfig.VERSION_NAME }}"
                                        },
                                        color = if (rel.updateAvailable) IrnixPalette.ChampagneGold else IrnixPalette.TextPrimary,
                                        fontWeight = FontWeight.SemiBold,
                                        fontSize = 12.sp,
                                    )
                                    if (rel.changelog.isNotBlank()) {
                                        Spacer(modifier = Modifier.height(4.dp))
                                        Text(
                                            text = rel.changelog,
                                            color = IrnixPalette.TextSecondary,
                                            fontSize = 11.sp,
                                        )
                                    }
                                    if (rel.sha256.isNotBlank()) {
                                        Spacer(modifier = Modifier.height(4.dp))
                                        Text(
                                            text = "SHA-256: ${rel.sha256.take(20)}...",
                                            color = IrnixPalette.TextSecondary,
                                            fontFamily = FontFamily.Monospace,
                                            fontSize = 10.sp,
                                        )
                                    }
                                    Spacer(modifier = Modifier.height(8.dp))
                                }

                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    OutlinedButton(
                                        enabled = !rel.checking,
                                        onClick = {
                                            connectorClient.checkForAppUpdate()
                                            connectorClient.fetchAccountEntitlement()
                                        },
                                        modifier = Modifier.weight(1f),
                                    ) {
                                        Text(
                                            text = if (rel.checking) "Checking..." else "Check Updates",
                                            fontSize = 11.sp,
                                        )
                                    }
                                    if (rel.downloadUrl.isNotBlank()) {
                                        Button(
                                            onClick = {
                                                runCatching {
                                                    context.startActivity(
                                                        Intent(Intent.ACTION_VIEW, Uri.parse(rel.downloadUrl)),
                                                    )
                                                }
                                            },
                                            colors = ButtonDefaults.buttonColors(
                                                containerColor = IrnixPalette.ChampagneGold,
                                                contentColor = IrnixPalette.Obsidian,
                                            ),
                                            modifier = Modifier.weight(1f),
                                        ) {
                                            Text("Open Release", fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                3 -> {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(containerColor = IrnixPalette.Graphite),
                            border = BorderStroke(1.dp, IrnixPalette.Hairline),
                        ) {
                            Column(modifier = Modifier.padding(16.dp)) {
                                Text("LIVE MOBILE SCREEN SHARE (MediaProjection)", color = IrnixPalette.ChampagneGold, fontFamily = FontFamily.Monospace, fontSize = 11.sp)
                                Spacer(modifier = Modifier.height(6.dp))
                                Text("Requires explicit Android consent and runs with an always-visible Stop Sharing notification.", fontSize = 12.sp, color = IrnixPalette.TextSecondary)
                                Spacer(modifier = Modifier.height(10.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                    Button(
                                        onClick = {
                                            val mpm = context.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                                            screenCaptureLauncher.launch(mpm.createScreenCaptureIntent())
                                        },
                                        colors = ButtonDefaults.buttonColors(containerColor = IrnixPalette.ChampagneGold, contentColor = IrnixPalette.Obsidian),
                                    ) {
                                        Text("Approve & Start Stream", fontWeight = FontWeight.SemiBold)
                                    }
                                    OutlinedButton(
                                        onClick = {
                                            context.startService(
                                                Intent(context, ScreenShareService::class.java).apply {
                                                    action = ScreenShareService.ACTION_STOP
                                                },
                                            )
                                        },
                                    ) {
                                        Text("Stop", color = IrnixPalette.RubyCrimson)
                                    }
                                }
                            }
                        }

                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(containerColor = IrnixPalette.Graphite),
                            border = BorderStroke(1.dp, IrnixPalette.Hairline),
                        ) {
                            Column(modifier = Modifier.padding(16.dp)) {
                                val accActive = IrnixAccessibilityService.instance != null
                                val roleHeld = IrnixCallScreeningService.isCallScreeningHeld(context)
                                Text("REMOTE CONTROL & CALL SCREENING", color = IrnixPalette.TextPrimary, fontWeight = FontWeight.SemiBold)
                                Spacer(modifier = Modifier.height(6.dp))
                                Text("Accessibility Service: ${if (accActive) "GRANTED" else "NOT ENABLED"}", fontSize = 12.sp, color = if (accActive) IrnixPalette.SemanticSuccess else IrnixPalette.RubyCrimson)
                                Text("Call Screening Role: ${if (roleHeld) "GRANTED" else "NOT GRANTED"} · Rules synced: ${state.rules.size}", fontSize = 12.sp, color = if (roleHeld) IrnixPalette.SemanticSuccess else IrnixPalette.TextSecondary)
                                Spacer(modifier = Modifier.height(10.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(
                                        onClick = {
                                            context.startActivity(
                                                Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
                                                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                                            )
                                        },
                                    ) {
                                        Text("Accessibility Settings", fontSize = 11.sp)
                                    }
                                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                                        OutlinedButton(
                                            onClick = {
                                                val rm = context.getSystemService(Context.ROLE_SERVICE) as RoleManager
                                                roleLauncher.launch(rm.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING))
                                            },
                                        ) {
                                            Text("Request Call Role", fontSize = 11.sp)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                4 -> {
                    Card(
                        modifier = Modifier.fillMaxSize(),
                        colors = CardDefaults.cardColors(containerColor = IrnixPalette.Graphite),
                        border = BorderStroke(1.dp, IrnixPalette.Hairline),
                    ) {
                        LazyColumn(modifier = Modifier.padding(14.dp)) {
                            items(state.eventLogs) { line ->
                                Text(
                                    text = "• $line",
                                    color = IrnixPalette.TextSecondary,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 11.sp,
                                    modifier = Modifier.padding(vertical = 4.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
