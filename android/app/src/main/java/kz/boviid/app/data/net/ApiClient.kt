package kz.boviid.app.data.net

import android.content.Context
import android.util.Log
import kz.boviid.app.BuildConfig
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import okhttp3.MediaType.Companion.toMediaType
import java.util.concurrent.TimeUnit

class ApiClient(context: Context, private val cookieJar: PersistentCookieJar) {
    private val prefs = context.getSharedPreferences("settings", Context.MODE_PRIVATE)
    private val _sessionExpired = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    val sessionExpired = _sessionExpired.asSharedFlow()
    val sessionExpiry = SessionExpiry { cookieJar.clear(); _sessionExpired.tryEmit(Unit) }

    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false; coerceInputValues = true }
    private val client = OkHttpClient.Builder()
        .cookieJar(cookieJar)
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .apply { if (BuildConfig.DEBUG) addInterceptor(HttpLoggingInterceptor { Log.d("BoviID", it) }.setLevel(HttpLoggingInterceptor.Level.BASIC)) }
        .build()

    @Volatile var service: ApiService = create(prefs.getString("api_base_url", BuildConfig.API_BASE_URL) ?: BuildConfig.API_BASE_URL)
        private set

    fun setBaseUrl(value: String) {
        val normalized = value.trim().let { if (it.endsWith('/')) it else "$it/" }
        require(normalized.startsWith("https://") || normalized.startsWith("http://10.0.2.2") || normalized.startsWith("http://localhost"))
        prefs.edit().putString("api_base_url", normalized).apply()
        service = create(normalized)
    }

    fun baseUrl(): String = prefs.getString("api_base_url", BuildConfig.API_BASE_URL) ?: BuildConfig.API_BASE_URL

    private fun create(baseUrl: String): ApiService = Retrofit.Builder()
        .baseUrl(baseUrl)
        .client(client)
        .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
        .build()
        .create(ApiService::class.java)
}
