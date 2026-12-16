package com.irnix.rivalri

import com.irnix.rivalri.network.ConnectorWebSocketClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class IrnixRivalriConfigTest {
    @Test
    fun applicationIdentityAndProductionUrlAreConfigured() {
        assertEquals("com.irnix.rivalri", BuildConfig.APPLICATION_ID)
        assertTrue(BuildConfig.FIREBASE_API_KEY.isNotBlank())
        assertTrue(BuildConfig.FIREBASE_PROJECT_ID.isNotBlank())
        assertTrue(ConnectorWebSocketClient.DEFAULT_PRODUCTION_URL.startsWith("https://"))
    }
}
