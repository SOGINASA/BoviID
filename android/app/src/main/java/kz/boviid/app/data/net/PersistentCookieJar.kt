package kz.boviid.app.data.net

import android.content.SharedPreferences
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl

class PersistentCookieJar(private val preferences: SharedPreferences) : CookieJar {
    private var host: String = preferences.getString("cookie_host", "").orEmpty()
    private var value: String = preferences.getString("cookie_value", "").orEmpty()
    private var expiresAt: Long = preferences.getLong("cookie_expires", 0L)

    @Synchronized override fun loadForRequest(url: HttpUrl): List<Cookie> {
        if (value.isEmpty() || url.host != host || System.currentTimeMillis() >= expiresAt) {
            if (System.currentTimeMillis() >= expiresAt) clear()
            return emptyList()
        }
        val builder = Cookie.Builder().name("boviid_sid").value(value).hostOnlyDomain(host).path("/").httpOnly().expiresAt(expiresAt)
        if (url.isHttps) builder.secure()
        return listOf(builder.build())
    }

    @Synchronized override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        cookies.firstOrNull { it.name == "boviid_sid" }?.let { cookie ->
            host = url.host
            value = cookie.value
            expiresAt = cookie.expiresAt.takeIf { it > System.currentTimeMillis() && it < Long.MAX_VALUE / 2 } ?: (System.currentTimeMillis() + 12 * 60 * 60 * 1000L)
            preferences.edit().putString("cookie_host", host).putString("cookie_value", value).putLong("cookie_expires", expiresAt).apply()
        }
    }

    @Synchronized fun clear() {
        host = ""; value = ""; expiresAt = 0L
        preferences.edit().remove("cookie_host").remove("cookie_value").remove("cookie_expires").apply()
    }

    fun hasCookie(): Boolean = value.isNotEmpty() && System.currentTimeMillis() < expiresAt
}
