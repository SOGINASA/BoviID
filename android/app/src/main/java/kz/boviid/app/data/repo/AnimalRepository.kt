package kz.boviid.app.data.repo

import kz.boviid.app.data.model.*
import kz.boviid.app.data.net.ApiClient
import kz.boviid.app.data.net.ApiResult
import kz.boviid.app.data.net.apiCall
import kotlinx.coroutines.sync.withLock

class AnimalRepository(private val api: ApiClient) {
    private val dictionariesCache = kotlinx.coroutines.sync.Mutex()
    private var cachedDictionaries: Dictionaries? = null
    suspend fun today() = apiCall(api.sessionExpiry) { api.service.today() }
    suspend fun animals(offset: Int = 0, milk: Boolean = false, alarm: Boolean = false, gaps: Boolean = false, sex: String? = null) = apiCall(api.sessionExpiry) { api.service.animals(offset = offset, milkWithhold = if (milk) 1 else null, alarm = if (alarm) 1 else null, gaps = if (gaps) 1 else null, sex = sex) }
    suspend fun search(query: String) = apiCall(api.sessionExpiry) { api.service.search(query) }
    suspend fun resolve(code: String) = apiCall(api.sessionExpiry) { api.service.resolve(code) }
    suspend fun animal(id: String) = apiCall(api.sessionExpiry) { api.service.animal(id) }
    suspend fun timeline(id: String) = apiCall(api.sessionExpiry) { api.service.timeline(id) }
    suspend fun lactations(id: String) = apiCall(api.sessionExpiry) { api.service.lactations(id) }
    suspend fun reproduction(id: String) = apiCall(api.sessionExpiry) { api.service.reproduction(id) }
    suspend fun health(id: String) = apiCall(api.sessionExpiry) { api.service.health(id) }
    suspend fun movements(id: String) = apiCall(api.sessionExpiry) { api.service.movements(id) }
    suspend fun offspring(id: String) = apiCall(api.sessionExpiry) { api.service.offspring(id) }
    suspend fun dictionaries(): ApiResult<Dictionaries> {
        cachedDictionaries?.let { return ApiResult.Ok(it) }
        return dictionariesCache.withLock {
            cachedDictionaries?.let { return@withLock ApiResult.Ok(it) }
            apiCall(api.sessionExpiry) { api.service.dictionaries() }.also { if (it is ApiResult.Ok) cachedDictionaries = it.value }
        }
    }
    suspend fun certificate(id: String) = apiCall(api.sessionExpiry) { api.service.certificate(id) }
    suspend fun createPublicLink(id: String) = apiCall(api.sessionExpiry) { api.service.createPublicLink(id) }
    suspend fun revokePublicLink(id: String) = apiCall(api.sessionExpiry) { api.service.revokePublicLink(id) }
    suspend fun submitEvent(id: String, type: String, body: EventPayload): ApiResult<EventCreated> = apiCall(api.sessionExpiry) {
        when (type) {
            "treatment" -> api.service.treatment(id, body)
            "insemination" -> api.service.insemination(id, body)
            "pregnancy-check" -> api.service.pregnancyCheck(id, body)
            "calving" -> api.service.calving(id, body)
            "disposal" -> api.service.disposal(id, body)
            else -> api.service.movement(id, body)
        }
    }
    suspend fun undoEvent(id: String) = apiCall(api.sessionExpiry) { api.service.undoEvent(id) }
}
