package kz.boviid.app.ui

import kz.boviid.app.voice.DraftField
import kz.boviid.app.voice.VoiceDraft
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kz.boviid.app.AppContainer
import kz.boviid.app.data.model.*
import kz.boviid.app.data.net.ApiResult
import kz.boviid.app.util.farmDate
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class PassportRow(val title: String, val summary: String, val source: SourceRef? = null)
data class EventDraft(val type: String = "treatment", val date: String = "", val diagnosis: String = "", val drug: String = "", val course: String = "0", val withdrawal: String = "0", val bullId: String = "", val technician: String = "", val heat: String = "", val result: String = "", val ease: String = "", val calfAlive: Boolean = true, val calfSex: String = "", val group: String = "", val dose: String = "", val reason: String = "", val kind: String = "", val weight: String = "", val actNo: String = "")
data class AppUiState(
    val starting: Boolean = true,
    val me: Me? = null,
    val login: String = "",
    val password: String = "",
    val loginError: String? = null,
    val demos: List<DemoAccount> = emptyList(),
    val today: Today? = null,
    val todayLoading: Boolean = false,
    val todayError: String? = null,
    val animals: List<AnimalListItem> = emptyList(),
    val animalTotal: Int = 0,
    val animalsLoading: Boolean = false,
    val animalsError: String? = null,
    val query: String = "",
    val hits: List<SearchHit>? = null,
    val milkOnly: Boolean = false,
    val alarmsOnly: Boolean = false,
    val gapsOnly: Boolean = false,
    val sexFilter: String? = null,
    val animal: AnimalDetail? = null,
    val passportLoading: Boolean = false,
    val passportError: String? = null,
    val navigationAnimalId: String? = null,
    val tab: String = "timeline",
    val tabRows: List<PassportRow> = emptyList(),
    val tabLoading: Boolean = false,
    val tabError: String? = null,
    val scanBusy: Boolean = false,
    val scanMessage: String? = null,
    val dictionaries: Dictionaries? = null,
    val draft: EventDraft = EventDraft(),
    val eventBusy: Boolean = false,
    val eventError: String? = null,
    val undoId: String? = null,
    val undoAnimalId: String? = null,
    val toast: String? = null,
    val certificate: Certificate? = null,
    val certificateLoading: Boolean = false,
    val apiAddress: String = ""
)

class AppViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow(AppUiState(apiAddress = container.api.baseUrl()))
    val state = _state.asStateFlow()
    private var searchJob: Job? = null
    private var loadedTabFor: String? = null

    fun initialize() = viewModelScope.launch {
        if (container.cookieJar.hasCookie()) {
            when (val result = container.authRepository.restore()) {
                is ApiResult.Ok -> { _state.update { it.copy(me = result.value, starting = false) }; loadToday() }
                is ApiResult.Err -> _state.update { it.copy(starting = false, loginError = result.message) }
                ApiResult.Network -> _state.update { it.copy(starting = false, loginError = "network") }
            }
        } else {
            _state.update { it.copy(starting = false) }
            loadDemos()
        }
    }

    fun onSessionExpired() { _state.update { it.copy(me = null, animal = null, loginError = null, toast = "session") }; loadDemos() }
    fun setLogin(value: String) { _state.update { it.copy(login = value, loginError = null) } }
    fun setPassword(value: String) { _state.update { it.copy(password = value, loginError = null) } }
    fun pickDemo(account: DemoAccount) { _state.update { it.copy(login = account.login, password = account.password) } }

    fun signIn() = viewModelScope.launch {
        val current = _state.value
        _state.update { it.copy(starting = true, loginError = null) }
        when (val result = container.authRepository.login(current.login.trim(), current.password)) {
            is ApiResult.Ok -> { _state.update { it.copy(me = result.value, starting = false, password = "") }; loadToday() }
            is ApiResult.Err -> _state.update { it.copy(starting = false, loginError = result.message) }
            ApiResult.Network -> _state.update { it.copy(starting = false, loginError = "network") }
        }
    }

    private fun loadDemos() = viewModelScope.launch {
        val result = container.authRepository.demos()
        if (result is ApiResult.Ok) _state.update { it.copy(demos = result.value) }
    }

    fun loadToday() = viewModelScope.launch {
        _state.update { it.copy(todayLoading = true, todayError = null) }
        when (val result = container.animalRepository.today()) {
            is ApiResult.Ok -> _state.update { it.copy(today = result.value, todayLoading = false) }
            is ApiResult.Err -> _state.update { it.copy(todayLoading = false, todayError = result.message) }
            ApiResult.Network -> _state.update { it.copy(todayLoading = false, todayError = "network") }
        }
    }

    fun loadAnimals(reset: Boolean = true) = viewModelScope.launch {
        val start = if (reset) 0 else _state.value.animals.size
        _state.update { it.copy(animalsLoading = true, animalsError = null, animals = if (reset) emptyList() else it.animals, hits = null) }
        when (val result = container.animalRepository.animals(start, _state.value.milkOnly, _state.value.alarmsOnly, _state.value.gapsOnly, _state.value.sexFilter)) {
            is ApiResult.Ok -> _state.update { it.copy(animals = it.animals + result.value.items, animalTotal = result.value.total, animalsLoading = false) }
            is ApiResult.Err -> _state.update { it.copy(animalsLoading = false, animalsError = result.message) }
            ApiResult.Network -> _state.update { it.copy(animalsLoading = false, animalsError = "network") }
        }
    }

    fun query(value: String) {
        _state.update { it.copy(query = value) }
        searchJob?.cancel()
        if (value.isBlank()) { _state.update { it.copy(hits = null) }; loadAnimals(); return }
        searchJob = viewModelScope.launch {
            delay(300)
            when (val result = container.animalRepository.search(value.trim())) {
                is ApiResult.Ok -> _state.update { it.copy(hits = result.value) }
                is ApiResult.Err -> _state.update { it.copy(animalsError = result.message) }
                ApiResult.Network -> _state.update { it.copy(animalsError = "network") }
            }
        }
    }

    fun filter(milk: Boolean = _state.value.milkOnly, alarm: Boolean = _state.value.alarmsOnly, gaps: Boolean = _state.value.gapsOnly, sex: String? = _state.value.sexFilter) {
        _state.update { it.copy(milkOnly = milk, alarmsOnly = alarm, gapsOnly = gaps, sexFilter = sex) }; loadAnimals()
    }

    fun openAnimal(id: String) = viewModelScope.launch {
        _state.update { it.copy(passportLoading = true, passportError = null, animal = null, tab = "timeline", tabRows = emptyList(), certificate = null) }
        when (val result = container.animalRepository.animal(id)) {
            is ApiResult.Ok -> { _state.update { it.copy(animal = result.value, passportLoading = false) }; openTab("timeline") }
            is ApiResult.Err -> _state.update { it.copy(passportLoading = false, passportError = result.message) }
            ApiResult.Network -> _state.update { it.copy(passportLoading = false, passportError = "network") }
        }
    }

    fun openTab(tab: String) = viewModelScope.launch {
        val animal = _state.value.animal ?: return@launch
        if ((tab == "reproduction" || tab == "health") && !hasPermission(_state.value.me, if (tab == "health") "vet:read" else "repro:read")) {
            _state.update { it.copy(tab = tab, tabRows = emptyList(), tabLoading = false, tabError = null) }
            return@launch
        }
        if (loadedTabFor == "${animal.id}:$tab") { _state.update { it.copy(tab = tab) }; return@launch }
        _state.update { it.copy(tab = tab, tabLoading = true, tabError = null, tabRows = emptyList()) }
        val rowsResult: ApiResult<List<PassportRow>> = when (tab) {
            "timeline" -> container.animalRepository.timeline(animal.id).mapRows { rows -> rows.map { PassportRow(it.title, "${it.date} · ${it.summary}", it.source) } }
            "reproduction" -> container.animalRepository.reproduction(animal.id).mapRows { it.inseminations.map { row -> PassportRow(row.date, listOfNotNull(row.bull, row.technician, row.check_result).joinToString(" · "), row.source) } + it.calvings.map { row -> PassportRow(row.date, row.ease.orEmpty(), row.source) } }
            "health" -> container.animalRepository.health(animal.id).mapRows { it.treatments.map { row -> PassportRow(row.date, "${row.diagnosis} · ${row.drug}", row.source) } + it.procedures.map { row -> PassportRow(row.date, row.procedure, row.source) } }
            "lactations" -> container.animalRepository.lactations(animal.id).mapRows { it.map { row -> PassportRow("${row.number}. ${row.start_date}", "${row.days} · ${row.average_test_kg ?: row.peak_kg ?: "—"}") } }
            "movements" -> container.animalRepository.movements(animal.id).mapRows { it.map { row -> PassportRow(row.date, "${row.from_group ?: "—"} → ${row.to_group ?: "—"} ${row.reason.orEmpty()}", row.source) } }
            else -> container.animalRepository.offspring(animal.id).mapRows { it.map { row -> PassportRow(row.name ?: "—", "${row.inv ?: "—"} · ${row.birth_date ?: "—"}") } }
        }
        loadedTabFor = "${animal.id}:$tab"
        when (rowsResult) {
            is ApiResult.Ok -> _state.update { it.copy(tabRows = rowsResult.value, tabLoading = false) }
            is ApiResult.Err -> _state.update { it.copy(tabError = rowsResult.message, tabLoading = false) }
            ApiResult.Network -> _state.update { it.copy(tabError = "network", tabLoading = false) }
        }
    }

    private fun <T> ApiResult<T>.mapRows(mapper: (T) -> List<PassportRow>): ApiResult<List<PassportRow>> = when (this) {
        is ApiResult.Ok -> ApiResult.Ok(mapper(value))
        is ApiResult.Err -> this
        ApiResult.Network -> ApiResult.Network
    }

    fun scan(code: String) = viewModelScope.launch {
        if (code.isBlank() || _state.value.scanBusy) return@launch
        _state.update { it.copy(scanBusy = true, scanMessage = null) }
        when (val result = container.animalRepository.resolve(code.trim())) {
            is ApiResult.Ok -> _state.update { it.copy(scanBusy = false, toast = "found", navigationAnimalId = result.value.animal_id) }
            is ApiResult.Err -> _state.update { it.copy(scanBusy = false, scanMessage = code.trim()) }
            ApiResult.Network -> _state.update { it.copy(scanBusy = false, scanMessage = "network") }
        }
    }
    fun resetScan() { _state.update { it.copy(scanMessage = null) } }

    fun beginEvent(type: String) = viewModelScope.launch {
        val date = _state.value.me?.as_of_date.orEmpty()
        _state.update { it.copy(draft = EventDraft(type = type, date = date), eventError = null) }
        val result = container.animalRepository.dictionaries()
        if (result is ApiResult.Ok) _state.update { it.copy(dictionaries = result.value) }
    }
    /** Transfers checked voice-draft values. A named drug clears unspoken dose/course/withdrawal so nothing is borrowed. */
    fun applyVoice(voice: VoiceDraft) = editDraft { d ->
        var next = d
        voice.string(DraftField.DATE)?.let { next = next.copy(date = it) }
        when (d.type) {
            "treatment" -> {
                voice.string(DraftField.DIAGNOSIS)?.let { next = next.copy(diagnosis = it) }
                val dose = voice.string(DraftField.DOSE)
                val course = voice.int(DraftField.COURSE_DAYS)?.toString()
                val withdrawal = voice.int(DraftField.MILK_WITHDRAWAL_DAYS)?.toString()
                next = voice.string(DraftField.DRUG)?.let { drug -> next.copy(drug = drug, dose = dose.orEmpty(), course = course.orEmpty(), withdrawal = withdrawal.orEmpty()) }
                    ?: next.copy(dose = dose ?: next.dose, course = course ?: next.course, withdrawal = withdrawal ?: next.withdrawal)
            }
            "pregnancy-check" -> voice.string(DraftField.RESULT)?.let { next = next.copy(result = it) }
            "movement" -> {
                voice.string(DraftField.TO_GROUP)?.let { next = next.copy(group = it) }
                voice.string(DraftField.REASON)?.let { next = next.copy(reason = it) }
            }
        }
        next
    }
    fun editDraft(transform: (EventDraft) -> EventDraft) { _state.update { it.copy(draft = transform(it.draft), eventError = null) } }
    fun saveEvent(animalId: String) = viewModelScope.launch {
        val draft = _state.value.draft
        val payload = EventPayload(date = draft.date, diagnosis = draft.diagnosis.takeIf { draft.type == "treatment" }, drug = draft.drug.takeIf { draft.type == "treatment" }, course_days = draft.course.toIntOrNull()?.takeIf { draft.type == "treatment" }, milk_withdrawal_days = draft.withdrawal.toIntOrNull()?.takeIf { draft.type == "treatment" }, bull_id = draft.bullId.takeIf { draft.type == "insemination" }, technician = draft.technician.takeIf { draft.type == "insemination" }, heat_detection = draft.heat.takeIf { draft.type == "insemination" }, result = draft.result.takeIf { draft.type == "pregnancy-check" }, ease = draft.ease.takeIf { draft.type == "calving" }, calf_alive = draft.calfAlive.takeIf { draft.type == "calving" }, calf_sex = draft.calfSex.takeIf { draft.type == "calving" && draft.calfAlive }, to_group = draft.group.takeIf { draft.type == "movement" }, dose = draft.dose.trim().takeIf { draft.type == "treatment" && it.isNotEmpty() }, reason = draft.reason.trim().takeIf { draft.type in setOf("movement", "disposal") && it.isNotEmpty() }, kind = draft.kind.takeIf { draft.type == "disposal" }, live_weight_kg = draft.weight.trim().takeIf { draft.type == "disposal" && it.isNotEmpty() }, act_no = draft.actNo.trim().takeIf { draft.type == "disposal" })
        _state.update { it.copy(eventBusy = true, eventError = null) }
        when (val result = container.animalRepository.submitEvent(animalId, draft.type, payload)) {
            is ApiResult.Ok -> { _state.update { it.copy(eventBusy = false, animal = null, passportLoading = true, undoId = result.value.id, undoAnimalId = animalId, toast = result.value.message + (result.value.milk_ok_from?.let { " · ${farmDate(it)}" } ?: ""), navigationAnimalId = animalId) }; loadedTabFor = null }
            is ApiResult.Err -> _state.update { it.copy(eventBusy = false, eventError = result.message) }
            ApiResult.Network -> _state.update { it.copy(eventBusy = false, eventError = "network") }
        }
    }
    fun undo() = viewModelScope.launch {
        val id = _state.value.undoId ?: return@launch
        val animalId = _state.value.undoAnimalId
        when (val result = container.animalRepository.undoEvent(id)) {
            is ApiResult.Ok -> { _state.update { it.copy(undoId = null, undoAnimalId = null, toast = "undone") }; animalId?.let { loadedTabFor = null; openAnimal(it) } }
            is ApiResult.Err -> _state.update { it.copy(undoId = null, undoAnimalId = null, toast = result.message) }
            ApiResult.Network -> _state.update { it.copy(undoId = null, undoAnimalId = null, toast = "network") }
        }
    }

    fun loadCertificate(animalId: String) = viewModelScope.launch {
        _state.update { it.copy(certificateLoading = true, certificate = null) }
        when (val result = container.animalRepository.certificate(animalId)) {
            is ApiResult.Ok -> _state.update { it.copy(certificate = result.value, certificateLoading = false) }
            is ApiResult.Err -> _state.update { it.copy(certificateLoading = false, toast = result.message) }
            ApiResult.Network -> _state.update { it.copy(certificateLoading = false, toast = "network") }
        }
    }
    fun issueCertificate(animalId: String) = viewModelScope.launch {
        _state.update { it.copy(certificateLoading = true) }
        when (val result = container.animalRepository.createPublicLink(animalId)) {
            is ApiResult.Ok -> _state.update { it.copy(certificate = it.certificate?.copy(public_token = result.value.token), certificateLoading = false) }
            is ApiResult.Err -> _state.update { it.copy(certificateLoading = false, toast = result.message) }
            ApiResult.Network -> _state.update { it.copy(certificateLoading = false, toast = "network") }
        }
    }
    fun revokeCertificate(animalId: String) = viewModelScope.launch {
        when (val result = container.animalRepository.revokePublicLink(animalId)) {
            is ApiResult.Ok -> _state.update { it.copy(certificate = _state.value.certificate?.copy(public_token = null)) }
            is ApiResult.Err -> _state.update { it.copy(toast = result.message) }
            ApiResult.Network -> _state.update { it.copy(toast = "network") }
        }
    }
    fun apiAddress(value: String) { _state.update { it.copy(apiAddress = value) } }
    fun saveApiAddress() { runCatching { container.api.setBaseUrl(_state.value.apiAddress) }.onSuccess { _state.update { it.copy(toast = "saved") } } }
    fun signOut() = viewModelScope.launch { container.authRepository.logout(); _state.update { AppUiState(starting = false, demos = it.demos, apiAddress = container.api.baseUrl()) }; if (_state.value.demos.isEmpty()) loadDemos() }
    fun clearToast() { _state.update { it.copy(toast = null) } }
    fun clearSnackbar() { _state.update { it.copy(toast = null, undoId = null, undoAnimalId = null) } }
    fun clearNavigationAnimal() { _state.update { it.copy(navigationAnimalId = null) } }
    private fun hasPermission(me: Me?, permission: String): Boolean = me?.permissions?.contains(permission) == true
}
