package com.irnix.rivalri

import android.app.Activity
import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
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
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.List
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.Psychology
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
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.irnix.rivalri.auth.FirebaseAuthClient
import com.irnix.rivalri.auth.FirebaseSession
import com.irnix.rivalri.network.ConnectorWebSocketClient
import com.irnix.rivalri.services.IrnixAccessibilityService
import com.irnix.rivalri.services.IrnixCallScreeningService
import com.irnix.rivalri.services.ScreenShareService
import com.irnix.rivalri.ui.components.NeuralCoreState
import com.irnix.rivalri.ui.components.NeuralCoreView
import com.irnix.rivalri.ui.theme.IrnixPalette
import com.irnix.rivalri.ui.theme.IrnixTheme
import kotlinx.coroutines.launch
import java.util.Locale

class MainActivity : ComponentActivity(), TextToSpeech.OnInitListener {

    private var tts: TextToSpeech? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        tts = TextToSpeech(this, this)
        val connectorClient = ConnectorWebSocketClient.get(this)
        val authClient = FirebaseAuthClient(this)
        connectorClient.setFirebaseTokenProvider { authClient.getIdToken(forceRefresh = true) }

        setContent {
            IrnixTheme {
                var session by remember { mutableStateOf<FirebaseSession?>(null) }
                var authReady by remember { mutableStateOf(false) }
                val uiScope = rememberCoroutineScope()

                LaunchedEffect(Unit) {
                    session = authClient.restoreSession()
                    session?.let { connectorClient.updateConnectionSettings(connectorClient.state.value.serverBaseUrl, it.idToken) }
                    authReady = true
                }

                when {
                    !authReady -> Column(
                        modifier = Modifier.fillMaxSize().background(IrnixPalette.Obsidian),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        CircularProgressIndicator(color = IrnixPalette.ElectricGreen)
                        Spacer(modifier = Modifier.height(12.dp))
                        Text("Restoring secure RIVALRI session...", color = IrnixPalette.MutedText)
                    }
                    session == null -> RivalriAuthGateScreen(authClient) { signedIn ->
                        session = signedIn
                        connectorClient.updateConnectionSettings(connectorClient.state.value.serverBaseUrl, signedIn.idToken)
                    }
                    else -> RivalriRootScreen(
                        connectorClient = connectorClient,
                        authEmail = session?.email.orEmpty(),
                        onSignOut = {
                            uiScope.launch {
                                authClient.signOut()
                                connectorClient.onSignedOut()
                                session = null
                            }
                        },
                        onSpeak = { line ->
                            tts?.speak(line, TextToSpeech.QUEUE_FLUSH, null, "irnix_tts")
                        },
                    )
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

@Composable
private fun RivalriAuthGateScreen(
    authClient: FirebaseAuthClient,
    onAuthenticated: (FirebaseSession) -> Unit,
) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var displayName by remember { mutableStateOf("") }
    var createAccount by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    Column(
        modifier = Modifier.fillMaxSize().background(IrnixPalette.Obsidian).padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        NeuralCoreView(state = NeuralCoreState.IDLE, modifier = Modifier.height(112.dp).fillMaxWidth())
        Text("IRNIX RIVALRI", color = IrnixPalette.ElectricGreen, fontSize = 22.sp, fontWeight = FontWeight.Bold)
        Text("Secure Firebase sign-in", color = IrnixPalette.MutedText, fontSize = 12.sp)
        Spacer(modifier = Modifier.height(22.dp))
        if (createAccount) {
            OutlinedTextField(value = displayName, onValueChange = { displayName = it }, label = { Text("Display name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            Spacer(modifier = Modifier.height(8.dp))
        }
        OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Email address") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        Spacer(modifier = Modifier.height(8.dp))
        OutlinedTextField(value = password, onValueChange = { password = it }, label = { Text("Password (6+ characters)") }, singleLine = true, visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
        if (error != null) {
            Spacer(modifier = Modifier.height(8.dp))
            Text(error.orEmpty(), color = IrnixPalette.RubyCrimson, fontSize = 12.sp)
        }
        Spacer(modifier = Modifier.height(14.dp))
        Button(
            enabled = !busy && email.isNotBlank() && password.length >= 6,
            onClick = {
                scope.launch {
                    busy = true
                    error = null
                    try {
                        val result = if (createAccount) authClient.signUp(email, password, displayName) else authClient.signIn(email, password)
                        onAuthenticated(result)
                    } catch (ex: Exception) {
                        error = ex.message ?: "Firebase sign-in failed."
                    } finally {
                        busy = false
                    }
                }
            },
            colors = ButtonDefaults.buttonColors(containerColor = IrnixPalette.ElectricGreen, contentColor = IrnixPalette.Obsidian),
            modifier = Modifier.fillMaxWidth(),
        ) {
            if (busy) CircularProgressIndicator(color = IrnixPalette.Obsidian, modifier = Modifier.height(18.dp))
            else Text(if (createAccount) "Create Account" else "Sign In", fontWeight = FontWeight.Bold)
        }
        OutlinedButton(onClick = { createAccount = !createAccount; error = null }, modifier = Modifier.fillMaxWidth()) {
            Text(if (createAccount) "Already registered? Sign In" else "New user? Create Account", color = IrnixPalette.ElectricGreen)
        }
    }
}

@Composable
private fun RivalriRootScreen(
    connectorClient: ConnectorWebSocketClient,
    authEmail: String,
    onSignOut: () -> Unit,
    onSpeak: (String) -> Unit,
) {
    val context = LocalContext.current
    val state by connectorClient.state.collectAsState()
    var selectedTab by remember { mutableIntStateOf(0) }
    var coreState by remember { mutableStateOf(NeuralCoreState.IDLE) }
    var voiceResult by remember { mutableStateOf("Tap Neural-Core or Speak to issue mobile directives.") }

    var serverUrlInput by remember(state.serverBaseUrl) { mutableStateOf(state.serverBaseUrl) }
    var pairingCodeInput by remember { mutableStateOf("") }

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
            voiceResult = "Heard: \"$spoken\""
            coreState = NeuralCoreState.SPEAKING
            onSpeak("Command received: $spoken")
            connectorClient.appendLog("Voice input: $spoken")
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
                    icon = { Icon(Icons.Filled.Link, contentDescription = "Connector") },
                    label = { Text("Connector", fontSize = 11.sp) },
                )
                NavigationBarItem(
                    selected = selectedTab == 2,
                    onClick = { selectedTab = 2 },
                    icon = { Icon(Icons.Filled.Call, contentDescription = "Permissions") },
                    label = { Text("Permissions", fontSize = 11.sp) },
                )
                NavigationBarItem(
                    selected = selectedTab == 3,
                    onClick = { selectedTab = 3 },
                    icon = { Icon(Icons.Filled.List, contentDescription = "Logs") },
                    label = { Text("Activity", fontSize = 11.sp) },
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
                Column {
                    Text(
                        text = "IRNIX RIVALRI",
                        color = Color.White,
                        fontSize = 19.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    Text(
                        text = if (state.wsConnected) "WS LINK ACTIVE · ${state.deviceId}" else "MOBILE COMPANION · ${state.deviceId}",
                        color = if (state.wsConnected) IrnixPalette.ElectricGreen else IrnixPalette.TextSecondary,
                        fontFamily = FontFamily.Monospace,
                        fontSize = 10.sp,
                    )
                }
            }

            Spacer(modifier = Modifier.height(14.dp))

            when (selectedTab) {
                0 -> {
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(containerColor = IrnixPalette.Graphite),
                        border = BorderStroke(1.dp, IrnixPalette.Hairline),
                        shape = RoundedCornerShape(14.dp),
                    ) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(20.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            NeuralCoreView(
                                state = coreState,
                                size = 210.dp,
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
                                            voiceResult = "Speech recognizer unavailable on this emulator/device."
                                            coreState = NeuralCoreState.ERROR
                                        }
                                },
                            )
                            Spacer(modifier = Modifier.height(14.dp))
                            Text(voiceResult, color = IrnixPalette.TextSecondary, fontSize = 12.sp)
                            Spacer(modifier = Modifier.height(14.dp))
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
                                },
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = IrnixPalette.ElectricGreen,
                                    contentColor = IrnixPalette.Obsidian,
                                ),
                            ) {
                                Icon(Icons.Filled.Mic, contentDescription = null)
                                Text(" Push to Talk", fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }

                1 -> {
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(containerColor = IrnixPalette.Graphite),
                        border = BorderStroke(1.dp, IrnixPalette.Hairline),
                    ) {
                        Column(modifier = Modifier.padding(16.dp)) {
                            Text("IRNIX DEVICE CONNECTOR", color = IrnixPalette.ElectricGreen, fontFamily = FontFamily.Monospace, fontSize = 11.sp)
                            Spacer(modifier = Modifier.height(8.dp))

                            if (state.pairingBanner.isNotBlank()) {
                                Text(
                                    text = state.pairingBanner,
                                    color = IrnixPalette.ElectricGreen,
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
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("SIGNED IN", color = IrnixPalette.ElectricGreen, fontSize = 10.sp, fontWeight = FontWeight.Bold)
                                    Text(authEmail, color = IrnixPalette.TextPrimary, fontSize = 12.sp)
                                }
                                OutlinedButton(onClick = onSignOut) {
                                    Text("Sign Out", color = IrnixPalette.RubyCrimson)
                                }
                            }
                            Spacer(modifier = Modifier.height(10.dp))
                            Button(
                                onClick = {
                                    connectorClient.updateConnectionSettings(serverUrlInput, "")
                                    connectorClient.registerAndConnect()
                                },
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = IrnixPalette.ElectricGreen,
                                    contentColor = IrnixPalette.Obsidian,
                                ),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text("Register Online & Open WebSocket", fontWeight = FontWeight.SemiBold)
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
                                Text("Verify & Connect Persistent Link", color = IrnixPalette.ElectricGreen)
                            }
                        }
                    }
                }

                2 -> {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(containerColor = IrnixPalette.Graphite),
                            border = BorderStroke(1.dp, IrnixPalette.Hairline),
                        ) {
                            Column(modifier = Modifier.padding(16.dp)) {
                                Text("LIVE MOBILE SCREEN SHARE (MediaProjection)", color = IrnixPalette.ElectricGreen, fontFamily = FontFamily.Monospace, fontSize = 11.sp)
                                Spacer(modifier = Modifier.height(6.dp))
                                Text("Requires explicit Android consent and runs with an always-visible Stop Sharing notification.", fontSize = 12.sp, color = IrnixPalette.TextSecondary)
                                Spacer(modifier = Modifier.height(10.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                    Button(
                                        onClick = {
                                            val mpm = context.getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                                            screenCaptureLauncher.launch(mpm.createScreenCaptureIntent())
                                        },
                                        colors = ButtonDefaults.buttonColors(containerColor = IrnixPalette.ElectricGreen, contentColor = IrnixPalette.Obsidian),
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
                                Text("REMOTE CONTROL & CALL SCREENING", color = Color.White, fontWeight = FontWeight.SemiBold)
                                Spacer(modifier = Modifier.height(6.dp))
                                Text("Accessibility Service: ${if (accActive) "GRANTED" else "NOT ENABLED"}", fontSize = 12.sp, color = if (accActive) IrnixPalette.ElectricGreen else IrnixPalette.RubyCrimson)
                                Text("Call Screening Role: ${if (roleHeld) "GRANTED" else "NOT GRANTED"} · Rules synced: ${state.rules.size}", fontSize = 12.sp, color = if (roleHeld) IrnixPalette.ElectricGreen else IrnixPalette.TextSecondary)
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

                3 -> {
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
