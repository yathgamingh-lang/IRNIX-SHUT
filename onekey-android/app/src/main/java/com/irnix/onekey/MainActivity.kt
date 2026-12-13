package com.irnix.onekey

import android.app.Activity
import android.content.Intent
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.net.Uri
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class MainActivity : Activity() {
    private val activationUrl = "https://irnix-shut.onrender.com/?onekey=1"
    private lateinit var deviceStatus: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val title = TextView(this).apply {
            text = "IRNIX SHUT ONEKEY"
            textSize = 22f
            setPadding(24, 28, 24, 12)
        }
        deviceStatus = TextView(this).apply {
            textSize = 15f
            setPadding(24, 12, 24, 24)
        }
        val refreshButton = Button(this).apply {
            text = "Refresh USB devices"
            setOnClickListener { refreshDeviceStatus() }
        }
        val continueButton = Button(this).apply {
            text = "Open IRNIX activation"
            setOnClickListener { openActivation() }
        }
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(12, 20, 12, 24)
            addView(title)
            addView(deviceStatus)
            addView(refreshButton)
            addView(continueButton)
        }
        setContentView(layout)
        refreshDeviceStatus()
        if (intent?.action == UsbManager.ACTION_USB_DEVICE_ATTACHED) {
            openActivation()
        }
    }

    override fun onResume() {
        super.onResume()
        if (::deviceStatus.isInitialized) refreshDeviceStatus()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        refreshDeviceStatus()
        if (intent.action == UsbManager.ACTION_USB_DEVICE_ATTACHED) {
            openActivation()
        }
    }

    private fun refreshDeviceStatus() {
        val usb = getSystemService(USB_SERVICE) as UsbManager
        val devices = usb.deviceList.values.toList()
        deviceStatus.text = if (devices.isEmpty()) {
            "No USB device detected. Connect your BeatO Curve using a compatible USB-C OTG adapter.\\n\\n" +
                "Android may ask you to choose IRNIX SHUT ONEKEY as the USB handler."
        } else {
            "USB device(s) detected: ${devices.size}\\n\\n" +
                devices.mapIndexed { index, device -> describeDevice(index + 1, device) }
                    .joinToString("\\n\\n") +
                "\\n\\nVID/PID are identification descriptors only. They do not prove device authenticity."
        }
    }

    private fun describeDevice(index: Int, device: UsbDevice): String {
        val vendor = "%04X".format(device.vendorId)
        val product = "%04X".format(device.productId)
        val manufacturer = device.manufacturerName?.takeIf { it.isNotBlank() }
        val productName = device.productName?.takeIf { it.isNotBlank() }
        return buildString {
            append("$index. USB device")
            append("\\nVID: $vendor  PID: $product")
            manufacturer?.let { append("\\nManufacturer: $it") }
            productName?.let { append("\\nProduct: $it") }
        }
    }

    private fun openActivation() {
        val browserIntent = Intent(Intent.ACTION_VIEW, Uri.parse(activationUrl))
        startActivity(browserIntent)
    }
}
