package kz.boviid.app.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kz.boviid.app.R

object BoviColors {
    val background = Color(0xFFF5F1E8)
    val surface = Color(0xFFFFFFFF)
    val sunken = Color(0xFFEFEADF)
    val border = Color(0xFFE3DCCD)
    val ink = Color(0xFF1C2420)
    val muted = Color(0xFF5B635D)
    val primary = Color(0xFF0B6E75)
    val primaryPressed = Color(0xFF095B61)
    val soft = Color(0xFFE0F0EF)
    val gold = Color(0xFFC9A227)
    val danger = Color(0xFFB3261E)
    val warning = Color(0xFF8F5B00)
    val ok = Color(0xFF2F6B3F)
    object Status { val danger = Color(0xFFB3261E); val warning = Color(0xFF8F5B00); val ok = Color(0xFF2F6B3F) }
}

private val Scheme = lightColorScheme(
    primary = BoviColors.primary,
    onPrimary = Color.White,
    secondary = BoviColors.gold,
    background = BoviColors.background,
    surface = BoviColors.surface,
    onBackground = BoviColors.ink,
    onSurface = BoviColors.ink,
    error = BoviColors.danger
)

private val Display = FontFamily(Font(R.font.rubik, FontWeight.Normal))
private val Sans = FontFamily(Font(R.font.golos_text, FontWeight.Normal))
object BoviFonts { val mono = FontFamily(Font(R.font.ibm_plex_mono, FontWeight.Normal)) }
private val BoviTypography = Typography(
    displayLarge = TextStyle(fontFamily = Display, fontSize = 57.sp, fontWeight = FontWeight.SemiBold),
    headlineLarge = TextStyle(fontFamily = Display, fontSize = 32.sp, fontWeight = FontWeight.SemiBold),
    headlineMedium = TextStyle(fontFamily = Display, fontSize = 28.sp, fontWeight = FontWeight.SemiBold),
    headlineSmall = TextStyle(fontFamily = Display, fontSize = 24.sp, fontWeight = FontWeight.SemiBold),
    titleLarge = TextStyle(fontFamily = Display, fontSize = 22.sp, fontWeight = FontWeight.Medium),
    titleMedium = TextStyle(fontFamily = Sans, fontSize = 16.sp, fontWeight = FontWeight.SemiBold),
    bodyLarge = TextStyle(fontFamily = Sans, fontSize = 16.sp, fontFeatureSettings = "tnum"),
    bodyMedium = TextStyle(fontFamily = Sans, fontSize = 14.sp, fontFeatureSettings = "tnum"),
    bodySmall = TextStyle(fontFamily = Sans, fontSize = 12.sp, fontFeatureSettings = "tnum"),
    labelLarge = TextStyle(fontFamily = Sans, fontSize = 14.sp, fontWeight = FontWeight.Medium)
)

@Composable fun BoviTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = Scheme, typography = BoviTypography, shapes = Shapes(
        small = RoundedCornerShape(12.dp), medium = RoundedCornerShape(16.dp), large = RoundedCornerShape(20.dp)
    ), content = content)
}
