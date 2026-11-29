package kz.boviid.app.data.repo

import kz.boviid.app.data.model.DemoAccount
import kz.boviid.app.data.model.LoginBody
import kz.boviid.app.data.model.Me
import kz.boviid.app.data.net.ApiClient
import kz.boviid.app.data.net.ApiResult
import kz.boviid.app.data.net.apiCall
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow

class AuthRepository(private val api: ApiClient) {
    private val _me = MutableStateFlow<Me?>(null)
    val me = _me.asStateFlow()

    suspend fun login(login: String, password: String): ApiResult<Me> = apiCall(api.sessionExpiry) { api.service.login(LoginBody(login, password)) }.also { if (it is ApiResult.Ok) _me.value = it.value }
    suspend fun restore(): ApiResult<Me> = apiCall(api.sessionExpiry) { api.service.me() }.also { if (it is ApiResult.Ok) _me.value = it.value else if (it is ApiResult.Err && it.httpStatus == 401) { api.cookieJar.clear(); _me.value = null } }
    suspend fun demos(): ApiResult<List<DemoAccount>> = apiCall(api.sessionExpiry) { api.service.demoAccounts() }
    suspend fun logout() { runCatching { api.service.logout() }; api.cookieJar.clear(); _me.value = null }
}
