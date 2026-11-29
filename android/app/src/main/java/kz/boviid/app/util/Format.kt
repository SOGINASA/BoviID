package kz.boviid.app.util

import kz.boviid.app.R
import java.text.SimpleDateFormat
import java.util.Locale

fun farmDate(value: String?): String {
    if (value.isNullOrBlank()) return "—"
    val parsed = runCatching { SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).parse(value) }.getOrNull() ?: return value
    return SimpleDateFormat("d MMMM yyyy", Locale.getDefault()).format(parsed)
}

fun roleLabel(role: String): Int = when (role) {
    "zootech" -> R.string.role_zootech
    "vet" -> R.string.role_vet
    "operator" -> R.string.role_operator
    "manager" -> R.string.role_manager
    "admin" -> R.string.role_admin
    else -> R.string.role_operator
}

fun stateLabel(state: String): Int = when (state) {
    "pregnant" -> R.string.state_pregnant
    "open" -> R.string.state_open
    "inseminated" -> R.string.state_inseminated
    "dry" -> R.string.state_dry
    "calf" -> R.string.state_calf
    "young" -> R.string.state_young
    "bull_calf" -> R.string.state_bull_calf
    "disposed" -> R.string.state_disposed
    else -> R.string.state_other
}
