package com.irnix.rivalri.services

import android.app.role.RoleManager
import android.content.Context
import android.os.Build
import android.telecom.Call
import android.telecom.CallScreeningService
import com.irnix.rivalri.network.CallRuleRecord
import com.irnix.rivalri.network.ConnectorWebSocketClient
import org.json.JSONArray

class IrnixCallScreeningService : CallScreeningService() {

    override fun onScreenCall(callDetails: Call.Details) {
        val rawNumber = callDetails.handle?.schemeSpecificPart ?: "Unknown"
        val normalizedCaller = normalizeNumber(rawNumber)
        val rules = loadRulesFromPrefs(applicationContext)

        val matchedRule = rules.firstOrNull { rule ->
            rule.enabled && normalizeNumber(rule.phoneNumber) == normalizedCaller
        }

        if (matchedRule != null && (matchedRule.action == "reject" || matchedRule.action == "block")) {
            respondToCall(
                callDetails,
                CallResponse.Builder()
                    .setDisallowCall(true)
                    .setRejectCall(true)
                    .setSkipCallLog(false)
                    .setSkipNotification(true)
                    .build(),
            )
            ConnectorWebSocketClient.get(applicationContext).sendCallEvent(
                ruleId = matchedRule.id,
                callerNumber = rawNumber,
                outcome = "rejected",
                detail = "Automatically rejected by rule (${matchedRule.label.ifBlank { matchedRule.phoneNumber }}).",
            )
            return
        }

        respondToCall(
            callDetails,
            CallResponse.Builder()
                .setDisallowCall(false)
                .build(),
        )

        if (matchedRule != null) {
            ConnectorWebSocketClient.get(applicationContext).sendCallEvent(
                ruleId = matchedRule.id,
                callerNumber = rawNumber,
                outcome = "allowed",
                detail = "Permitted by trusted rule (${matchedRule.label.ifBlank { matchedRule.phoneNumber }}).",
            )
        }
    }

    companion object {
        private const val PREF_NAME = "irnix_call_rules"
        private const val KEY_RULES_JSON = "rules_json"

        fun normalizeNumber(num: String): String {
            return num.replace(Regex("[^0-9+]"), "")
        }

        fun saveRulesFromJson(context: Context, arr: JSONArray) {
            context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_RULES_JSON, arr.toString())
                .apply()
        }

        fun loadRulesFromPrefs(context: Context): List<CallRuleRecord> {
            val raw = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
                .getString(KEY_RULES_JSON, "[]") ?: "[]"
            val arr = runCatching { JSONArray(raw) }.getOrDefault(JSONArray())
            val out = mutableListOf<CallRuleRecord>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                out.add(
                    CallRuleRecord(
                        id = obj.optString("id"),
                        phoneNumber = obj.optString("phoneNumber"),
                        label = obj.optString("label", ""),
                        action = obj.optString("action", "reject"),
                        enabled = obj.optBoolean("enabled", true),
                    ),
                )
            }
            return out
        }

        fun isCallScreeningHeld(context: Context): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
            val rm = context.getSystemService(Context.ROLE_SERVICE) as? RoleManager ?: return false
            return rm.isRoleHeld(RoleManager.ROLE_CALL_SCREENING)
        }
    }
}
