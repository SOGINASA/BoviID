package kz.boviid.app.data.net

import kz.boviid.app.data.model.ApiErrorBody
import kotlinx.serialization.decodeFromString

sealed interface ApiResult<out T> {
    data class Ok<T>(val value: T) : ApiResult<T>
    data class Err(val code: String, val message: String, val details: Map<String, String> = emptyMap(), val httpStatus: Int) : ApiResult<Nothing>
    data object Network : ApiResult<Nothing>
}

fun interface SessionExpiry { fun expired() }

suspend fun <T> apiCall(sessionExpiry: SessionExpiry, block: suspend () -> retrofit2.Response<T>): ApiResult<T> = try {
    val response = block()
    if (response.isSuccessful) {
        @Suppress("UNCHECKED_CAST")
        ApiResult.Ok(response.body() as T)
    } else {
        if (response.code() == 401) sessionExpiry.expired()
        val error = runCatching {
            kotlinx.serialization.json.Json { ignoreUnknownKeys = true }.decodeFromString<ApiErrorBody>(response.errorBody()?.string().orEmpty())
        }.getOrNull()
        ApiResult.Err(error?.code ?: "http_${response.code()}", error?.message ?: "Сервер не ответил. Повторите попытку.", error?.details.orEmpty(), response.code())
    }
} catch (error: java.io.IOException) {
    ApiResult.Network
}
