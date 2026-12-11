package com.irnix.rivalri.services

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Context
import android.content.Intent
import android.graphics.Path
import android.os.Bundle
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONObject

class IrnixAccessibilityService : AccessibilityService() {

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Event stream observed strictly during explicit user-triggered commands
    }

    override fun onInterrupt() {
        // Service interrupted
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    fun executeAction(context: Context, actionType: String, params: JSONObject): Pair<Boolean, String> {
        return when (actionType) {
            "open_app" -> launchAppByName(
                context,
                params.optString("appTarget", params.optString("appName", "")),
            )
            "accessibility_gesture" -> when (params.optString("gesture", "")) {
                "back" -> {
                    val ok = performGlobalAction(GLOBAL_ACTION_BACK)
                    Pair(ok, if (ok) "Navigated Back." else "Failed to perform Back action.")
                }
                "home" -> {
                    val ok = performGlobalAction(GLOBAL_ACTION_HOME)
                    Pair(ok, if (ok) "Returned to Android Home screen." else "Failed to navigate Home.")
                }
                "recents" -> {
                    val ok = performGlobalAction(GLOBAL_ACTION_RECENTS)
                    Pair(ok, if (ok) "Opened Recent Apps switcher." else "Failed to open Recents.")
                }
                "scroll_down" -> dispatchVerticalSwipe(down = true)
                "scroll_up" -> dispatchVerticalSwipe(down = false)
                else -> Pair(false, "Unsupported accessibility gesture '${params.optString("gesture")}'.")
            }
            "back" -> {
                val ok = performGlobalAction(GLOBAL_ACTION_BACK)
                Pair(ok, if (ok) "Navigated Back." else "Failed to perform Back action.")
            }
            "home" -> {
                val ok = performGlobalAction(GLOBAL_ACTION_HOME)
                Pair(ok, if (ok) "Returned to Android Home screen." else "Failed to navigate Home.")
            }
            "recents" -> {
                val ok = performGlobalAction(GLOBAL_ACTION_RECENTS)
                Pair(ok, if (ok) "Opened Recent Apps switcher." else "Failed to open Recents.")
            }
            "scroll_down" -> dispatchVerticalSwipe(down = true)
            "scroll_up" -> dispatchVerticalSwipe(down = false)
            "input_text" -> setFocusedFieldText(params.optString("text", ""))
            else -> Pair(false, "Unsupported remote action '$actionType'.")
        }
    }

    private fun launchAppByName(context: Context, appNameRaw: String): Pair<Boolean, String> {
        val target = appNameRaw.trim().lowercase()
        if (target.isBlank()) return Pair(false, "No app name specified.")

        val pkgMap = mapOf(
            "youtube" to "com.google.android.youtube",
            "chrome" to "com.android.chrome",
            "whatsapp" to "com.whatsapp",
            "spotify" to "com.spotify.music",
            "settings" to "com.android.settings",
            "camera" to "com.android.camera2",
            "messages" to "com.google.android.apps.messaging",
            "gmail" to "com.google.android.gm",
            "maps" to "com.google.android.apps.maps",
        )

        val pkg = pkgMap.entries.firstOrNull { target.contains(it.key) }?.value
        if (pkg != null) {
            val launch = context.packageManager.getLaunchIntentForPackage(pkg)
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(launch)
                return Pair(true, "Opened $appNameRaw ($pkg).")
            }
        }

        // Dynamic fallback search over installed launchable apps
        val pm = context.packageManager
        val mainIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val apps = pm.queryIntentActivities(mainIntent, 0)
        val matched = apps.firstOrNull {
            it.loadLabel(pm).toString().lowercase().contains(target)
        }
        return if (matched != null) {
            val launch = pm.getLaunchIntentForPackage(matched.activityInfo.packageName)
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                context.startActivity(launch)
                Pair(true, "Opened ${matched.loadLabel(pm)}.")
            } else {
                Pair(false, "No launch intent for ${matched.activityInfo.packageName}.")
            }
        } else {
            Pair(false, "Application '$appNameRaw' not installed on this Android phone.")
        }
    }

    private fun dispatchVerticalSwipe(down: Boolean): Pair<Boolean, String> {
        val dm = resources.displayMetrics
        val x = dm.widthPixels * 0.5f
        val startY = if (down) dm.heightPixels * 0.72f else dm.heightPixels * 0.28f
        val endY = if (down) dm.heightPixels * 0.28f else dm.heightPixels * 0.72f

        val path = Path().apply {
            moveTo(x, startY)
            lineTo(x, endY)
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, 260))
            .build()
        val dispatched = dispatchGesture(gesture, null, null)
        return Pair(dispatched, if (dispatched) "Scrolled screen ${if (down) "down" else "up"}." else "Scroll gesture rejected.")
    }

    private fun setFocusedFieldText(text: String): Pair<Boolean, String> {
        val root = rootInActiveWindow ?: return Pair(false, "No active window root available.")
        val targetNode = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
            ?: findFirstEditableNode(root)
            ?: return Pair(false, "No editable input field focused on screen.")

        val args = Bundle().apply {
            putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text)
        }
        val ok = targetNode.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)
        return Pair(ok, if (ok) "Entered text into focused input." else "Focused view rejected text insertion.")
    }

    private fun findFirstEditableNode(node: AccessibilityNodeInfo): AccessibilityNodeInfo? {
        if (node.isEditable && node.isVisibleToUser) return node
        for (i in 0 until node.childCount) {
            val child = node.getChild(i) ?: continue
            val match = findFirstEditableNode(child)
            if (match != null) return match
        }
        return null
    }

    companion object {
        @Volatile
        var instance: IrnixAccessibilityService? = null
            private set
    }
}
