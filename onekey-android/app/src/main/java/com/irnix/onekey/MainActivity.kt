package com.irnix.onekey

import android.app.Activity
import android.content.Intent
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * USB discovery only. VID/PID and descriptors are not cryptographic identity.
 * Device protocol and secure challenge-response must be provisioned after board inspection.
 */
class MainActivity : Activity() {
    private lateinit var usbManager: UsbManager
    private lateinit var status: TextView
    private lateinit var details: TextView
    private lateinit var openButton: Button

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        usbManager = getSystemService(USB_SERVICE) as UsbManager
        buildUi()
        refreshUsbState()
    }

    override fun onResume() {
        super.onResume()
        refreshUsbState()
    }

    private fun buildUi() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(28, 36, 28, 36)
            setBackgroundColor(0xFF050607.toInt())
        }
        val title = TextView(this).apply {
            text = "IRNIX ONEKEY"
            textSize = 28f
            setTextColor(0xFF22FF88.toInt())
            gravity = Gravity.CENTER
        }
        status = TextView(this).apply {
            text = "Looking for USB-C hardware…"
            textSize = 17f
            setTextColor(0xFFFFFFFF.toInt())
            gravity = Gravity.CENTER
            setPadding(0, 28, 0, 12)
        }
        details = TextView(this).apply {
            textSize = 13f
            setTextColor(0xFFB4BAC3.toInt())
            gravity = Gravity.CENTER
        }
        openButton = Button(this).apply {
            text = "Open IRNIX activation website"
            isEnabled = false
            setOnClickListener {
                if (refreshUsbState()) {
                    val url = "https://irnix-shut.onrender.com/?onekey=1"
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                }
            }
        }
        val note = TextView(this).apply {
            text = "Keep the USB device connected. Returning to this app checks whether a USB device is still present. This discovery build does not authenticate hardware or generate promo codes."
            textSize = 12f
            setTextColor(0xFF858C98.toInt())
            gravity = Gravity.CENTER
            setPadding(0, 24, 0, 0)
        }
        root.addView(title, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(status, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(details, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(openButton, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = 24 })
        root.addView(note, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        setContentView(root)
    }

    private fun refreshUsbState(): Boolean {
        val devices: List<UsbDevice> = usbManager.deviceList.values.toList()
        val device = devices.firstOrNull()
        if (device == null) {
            status.text = "NO USB DEVICE DETECTED"
            details.text = "Connect your IRNIX hardware using a supported USB-C OTG adapter or cable."
            openButton.isEnabled = false
            return false
        }
        val id = "%04X:%04X".format(device.vendorId, device.productId)
        val maker = device.manufacturerName ?: "Unknown manufacturer"
        val product = device.productName ?: "Unnamed USB device"
        status.text = "USB DEVICE DETECTED"
        details.text = "VID:PID " + id + "\n" + maker + " · " + product + "\n" + devices.size + " USB device(s) connected"
        openButton.isEnabled = true
        return true
    }
}
