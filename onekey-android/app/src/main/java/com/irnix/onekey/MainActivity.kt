package com.irnix.onekey

import android.app.Activity
import android.hardware.usb.UsbManager
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class MainActivity : Activity() {
    private val activationUrl = "https://irnix-shut.onrender.com/?onekey=1"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val usb = getSystemService(USB_SERVICE) as UsbManager
        val attached = intent?.action == UsbManager.ACTION_USB_DEVICE_ATTACHED
        val devices = usb.deviceList.values
        val detectedDevice = devices.firstOrNull()
        val descriptorSummary = detectedDevice?.let {
            "\\nUSB descriptor: VID %04X / PID %04X\\n(Descriptor only — not hardware authentication.)"
                .format(it.vendorId, it.productId)
        } ?: ""
        val title = TextView(this).apply {
            text = "IRNIX SHUT ONEKEY\\n\\n" +
                (if (attached || detectedDevice != null) "USB device detected. Continue to secure activation in Chrome."
                else "Connect your BeatO Curve using a USB-C OTG adapter, then open activation.") +
                descriptorSummary
            textSize = 18f
            setPadding(24, 32, 24, 24)
        }
        val continueButton = Button(this).apply {
            text = "Open IRNIX activation"
            setOnClickListener { openActivation() }
        }
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(24, 32, 24, 24)
            addView(title)
            addView(continueButton)
        }
        setContentView(layout)
        if (attached) openActivation()
    }

    private fun openActivation() {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(activationUrl)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        startActivity(intent)
    }
}
