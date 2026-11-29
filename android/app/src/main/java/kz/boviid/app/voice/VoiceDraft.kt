package kz.boviid.app.voice

import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.ResolverStyle

/**
 * Local-only, explicit field extraction from a spoken or typed note. It never creates an event or prescribes a
 * treatment: the employee checks the values and transfers them into the regular form.
 * Port of web/src/features/voice/draft.ts; keep the two in sync.
 */
enum class DraftField(val label: String) {
    DATE("Дата"),
    DIAGNOSIS("Диагноз со слов сотрудника"),
    DRUG("Препарат"),
    DOSE("Доза со слов сотрудника"),
    COURSE_DAYS("Курс, дн."),
    MILK_WITHDRAWAL_DAYS("Ожидание по молоку, дн."),
    RESULT("Результат УЗИ"),
    TO_GROUP("Куда"),
    REASON("Основание"),
}

data class DraftIssue(val code: String, val message: String, val blocking: Boolean, val field: DraftField? = null)
data class DraftMatch(val field: DraftField, val value: Any, val quote: String)

data class VoiceDraft(
    val eventType: String,
    val transcript: String,
    val values: Map<DraftField, Any>,
    val matches: List<DraftMatch>,
    val issues: List<DraftIssue>,
    val canApply: Boolean,
) {
    fun string(field: DraftField): String? = values[field] as? String
    fun int(field: DraftField): Int? = values[field] as? Int
}

data class DraftContext(
    val eventType: String,
    val animalInv: Int?,
    val animalInzh: String?,
    /** Today in the farm's time zone; "сегодня/вчера" count from it. */
    val referenceDate: String,
    /** Latest allowed event date (the data cutoff). */
    val maxDate: String,
    val drugs: List<String> = emptyList(),
    val diagnoses: List<String> = emptyList(),
    val groups: List<String> = emptyList(),
)

object VoiceDraftParser {
    val SUPPORTED = setOf("treatment", "pregnancy-check", "movement")
    const val MAX_LENGTH = 4000

    private const val EDGE = "(?<![\\p{L}\\p{N}])"
    private const val END = "(?![\\p{L}\\p{N}])"
    private val NUMBER = SpokenNumbers.PATTERN
    private val MONTHS = linkedMapOf(
        "января" to 1, "февраля" to 2, "марта" to 3, "апреля" to 4, "мая" to 5, "июня" to 6, "июля" to 7,
        "августа" to 8, "сентября" to 9, "октября" to 10, "ноября" to 11, "декабря" to 12,
    )
    private val UNITS = mapOf(
        "миллилитр" to "мл", "миллилитра" to "мл", "миллилитров" to "мл", "мл" to "мл", "ml" to "мл",
        "миллиграмм" to "мг", "миллиграмма" to "мг", "миллиграммов" to "мг", "мг" to "мг", "mg" to "мг",
        "ед" to "ЕД", "единица" to "ЕД", "единицы" to "ЕД", "единиц" to "ЕД",
        "шприц" to "шприц", "шприца" to "шприц", "шприцев" to "шприц",
        "таблетка" to "табл.", "таблетки" to "табл.", "таблеток" to "табл.",
    )
    private val STRICT_DATE = DateTimeFormatter.ofPattern("uuuu-MM-dd").withResolverStyle(ResolverStyle.STRICT)

    private fun norm(text: String) = text.lowercase().replace('ё', 'е').replace(Regex("\\s+"), " ").trim()
    private fun re(pattern: String) = Regex(pattern)

    fun isCalendarDate(value: String): Boolean =
        Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(value) && runCatching { LocalDate.parse(value, STRICT_DATE) }.isSuccess

    private fun isoDay(year: Int, month: Int, day: Int) = String.format(java.util.Locale.ROOT, "%04d-%02d-%02d", year, month, day)
    private fun offsetDay(value: String, days: Long) = LocalDate.parse(value).plusDays(days).toString()

    fun parse(transcript: String, context: DraftContext): VoiceDraft {
        require(context.eventType in SUPPORTED) { "Голосовой черновик не поддерживает этот вид события" }
        require(isCalendarDate(context.referenceDate) && isCalendarDate(context.maxDate)) { "Для черновика нужны корректные даты контекста" }
        require(transcript.length <= MAX_LENGTH) { "Для одного черновика используйте не более $MAX_LENGTH символов" }
        val text = norm(transcript)
        val values = linkedMapOf<DraftField, Any>()
        val matches = mutableListOf<DraftMatch>()
        val issues = mutableListOf<DraftIssue>()
        val conflicts = mutableSetOf<DraftField>()
        fun issue(code: String, message: String, blocking: Boolean = false, field: DraftField? = null) {
            issues += DraftIssue(code, message, blocking, field)
        }
        fun put(field: DraftField, value: Any, quote: String) {
            if (field in conflicts) return
            val existing = values[field]
            if (existing != null && existing != value) {
                values.remove(field)
                conflicts += field
                issue("conflicting_values", "Для поля «${field.label}» названы разные значения. Уточните текст.", true, field)
                return
            }
            values[field] = value
            if (matches.none { it.field == field && it.value == value }) matches += DraftMatch(field, value, quote)
        }

        if (text.isEmpty()) issue("empty_transcript", "Продиктуйте или введите текст записи.")
        if ('?' in text) issue("question_not_statement", "В тексте есть вопрос. Для записи нужен проверенный результат или выполненное действие.", true)
        if (re("(?:не уверен|не уверена|возможно|кажется|наверное|мүмкін|білмеймін|точнее|поправка|исправление|нет,)").containsMatchIn(text)) {
            issue("uncertain_or_corrected", "В тексте есть сомнение или исправление. Уточните запись перед переносом.", true)
        }
        if (re("(?:всем коровам|всей группе|коровам|животным|сиырларға)").containsMatchIn(text)) {
            issue("multiple_animals", "Черновик предназначен для одного выбранного животного.", true)
        }
        val identifiers = re("(?:инвентарный номер|инв\\.?\\s*номер|номер|№|корова|животное|сиыр)\\s*[:№]?\\s*(\\d+(?:\\s+\\d{3})?)").findAll(text).toList()
        for (match in identifiers) {
            val spoken = match.groupValues[1].replace(Regex("\\s"), "")
            if (context.animalInv == null || spoken != context.animalInv.toString()) {
                issue("animal_mismatch", "Названный номер не совпадает с выбранным животным. Переключение голосом не выполняется.", true)
            }
        }
        if (re("(?:номер|№|корова|животное|сиыр)\\s+(?=\\p{L})$NUMBER$END").containsMatchIn(text)) {
            issue("spoken_identifier", "Номер животного словами требует ручной сверки с выбранным паспортом.", true)
        }
        for (match in Regex("kz\\s*t\\s*\\d(?:\\s?\\d)*", RegexOption.IGNORE_CASE).findAll(text)) {
            if (match.value.replace(Regex("\\s"), "").uppercase() != context.animalInzh?.replace(Regex("\\s"), "")?.uppercase()) {
                issue("animal_mismatch", "Названная бирка не совпадает с выбранным животным.", true)
            }
        }
        if (identifiers.isNotEmpty() && re("\\d+\\s*(?:и|және|,)\\s*\\d+").containsMatchIn(text)) {
            issue("multiple_identifiers", "В тексте несколько номеров. Оставьте запись об одном животном.", true)
        }
        val hasCheck = re("(?:узи|стельн|ялов|буаз)").containsMatchIn(text)
        val hasTreatment = re("(?:препарат|диагноз|доза|курс|лечение|емдеу|дәрі|күту)").containsMatchIn(text)
        val hasMovement = re("(?:переве|перевод|ауыстыр|топқа)").containsMatchIn(text)
        if ((context.eventType == "treatment" && re("(?:не вводить|не давать|не лечить|не назначать|не колоть|препарат отменен)").containsMatchIn(text)) ||
            (context.eventType == "movement" && re("(?:не переводить|не переводи|перевод отменен)").containsMatchIn(text))
        ) {
            issue("negated_action", "В тексте есть отмена или запрет действия. Такой текст требует ручной проверки.", true)
        }
        if ((context.eventType != "pregnancy-check" && hasCheck) || (context.eventType != "treatment" && hasTreatment) || (context.eventType != "movement" && hasMovement)) {
            issue("event_type_mismatch", "Текст содержит сведения другого вида события. Разделите записи.", true)
        }

        fun addDate(value: String, quote: String) {
            when {
                !isCalendarDate(value) -> issue("invalid_date", "Названа невозможная дата. Исправьте текст.", true, DraftField.DATE)
                value > context.maxDate -> issue("date_after_limit", "Названная дата позже доступной даты учёта. Укажите допустимую дату явно.", true, DraftField.DATE)
                else -> put(DraftField.DATE, value, quote)
            }
        }
        for (m in re("(?<!\\d)(\\d{4})-(\\d{2})-(\\d{2})(?!\\d)").findAll(text)) addDate(m.value, m.value)
        for (m in re("(?<!\\d)(\\d{1,2})[.](\\d{1,2})[.](\\d{4})(?!\\d)").findAll(text)) {
            addDate(isoDay(m.groupValues[3].toInt(), m.groupValues[2].toInt(), m.groupValues[1].toInt()), m.value)
        }
        for (m in re("$EDGE(\\d{1,2})\\s+(${MONTHS.keys.joinToString("|")})(?:\\s+(\\d{4}))?$END").findAll(text)) {
            if (m.groupValues[3].isEmpty()) issue("date_year_missing", "У даты не указан год. Допишите год, чтобы не угадывать его.", true, DraftField.DATE)
            else addDate(isoDay(m.groupValues[3].toInt(), MONTHS.getValue(m.groupValues[2]), m.groupValues[1].toInt()), m.value)
        }
        for (m in re("$EDGE(сегодня|вчера|позавчера|бүгін|кеше)$END").findAll(text)) {
            val word = m.groupValues[1]
            val delta = when (word) { "вчера", "кеше" -> -1L; "позавчера" -> -2L; else -> 0L }
            addDate(offsetDay(context.referenceDate, delta), m.value)
        }
        if (re("\\d{1,2}/\\d{1,2}/\\d{2,4}").containsMatchIn(text)) issue("ambiguous_date_format", "Дату со слешами запишите как ДД.ММ.ГГГГ.", true, DraftField.DATE)
        if (re("(?:дата|число)\\s*[:—-]?\\s*\\d{1,2}\\.\\d{1,2}(?:\\.\\d{2})?(?![\\d.])").containsMatchIn(text) &&
            !re("(?:дата|число)\\s*[:—-]?\\s*\\d{1,2}\\.\\d{1,2}\\.\\d{4}").containsMatchIn(text)
        ) {
            issue("date_year_missing", "Укажите дату с четырёхзначным годом.", true, DraftField.DATE)
        }

        fun dictionaryMatches(field: DraftField, dictionary: List<String>) {
            data class Hit(val value: String, val start: Int, val end: Int, val quote: String)
            val found = mutableListOf<Hit>()
            for (name in dictionary.toSet()) {
                if (name.isBlank()) continue
                val pattern = norm(name).split(' ').joinToString("\\s+") { Regex.escape(it) }
                for (m in re("$EDGE$pattern$END").findAll(text)) found += Hit(name, m.range.first, m.range.last + 1, m.value)
            }
            for (hit in found) {
                // Prefer the complete dictionary term over its contained shorter term.
                if (found.any { it.start <= hit.start && it.end >= hit.end && it.end - it.start > hit.end - hit.start }) continue
                val prefix = text.substring(maxOf(0, hit.start - 20), hit.start)
                val suffix = text.substring(hit.end, minOf(text.length, hit.end + 30))
                if (re("(?:не|без|емес)\\s*$").containsMatchIn(prefix) || (field == DraftField.DIAGNOSIS && re("^\\s+(?:не подтвержден|исключен|отрицается)").containsMatchIn(suffix))) {
                    issue("negated_term", "Упоминание «${hit.quote}» содержит отрицание. Проверьте поле вручную.", true, field)
                } else put(field, hit.value, hit.quote)
            }
        }

        when (context.eventType) {
            "treatment" -> {
                dictionaryMatches(DraftField.DRUG, context.drugs)
                dictionaryMatches(DraftField.DIAGNOSIS, context.diagnoses)
                re("(?:диагноз|диагнозы)\\s*[:—-]?\\s*([^.;!?]+?)(?=\\s+(?:препарат|доза|курс|ожидание|срок ожидания)|[.;!?]|$)").find(text)?.let { m ->
                    if (re("(?:^не\\s|без\\s|\\sемес)").containsMatchIn(m.groupValues[1])) issue("negated_diagnosis", "Отрицание диагноза требует ручной проверки.", true, DraftField.DIAGNOSIS)
                    else if (values[DraftField.DIAGNOSIS] == null) put(DraftField.DIAGNOSIS, m.groupValues[1].trim(), m.value)
                }
                val durations = listOf(
                    DraftField.COURSE_DAYS to re("(?:курс(?:ом)?|лечение|емдеу(?:\\s+курсы)?)\\s*[:—]?\\s*($NUMBER)\\s*(?:день|дня|дней|суток|күн)$END"),
                    DraftField.MILK_WITHDRAWAL_DAYS to re("(?:ожидание(?:\\s+по молоку)?|срок ожидания(?:\\s+по молоку)?|молоко не сдавать|күту(?:\\s+мерзімі)?)\\s*[:—]?\\s*($NUMBER)\\s*(?:день|дня|дней|суток|күн)$END"),
                )
                for ((field, pattern) in durations) {
                    for (m in pattern.findAll(text)) {
                        val value = SpokenNumbers.parse(m.groupValues[1])
                        val min = if (field == DraftField.COURSE_DAYS) 1.0 else 0.0
                        if (value == null || value % 1.0 != 0.0 || value < min || value > 60) {
                            issue("invalid_duration", "Проверьте поле «${field.label}»: требуется явно названное целое число в пределах формы.", true, field)
                        } else put(field, value.toInt(), m.value)
                    }
                }
                val unitGroup = UNITS.keys.sortedByDescending { it.length }.joinToString("|")
                for (m in re("$EDGE($NUMBER)\\s*($unitGroup)$END").findAll(text)) {
                    val value = SpokenNumbers.parse(m.groupValues[1])
                    if (value == null || value <= 0) issue("invalid_dose", "Не удалось однозначно разобрать положительную дозу с единицей измерения.", true, DraftField.DOSE)
                    else put(DraftField.DOSE, "${formatNumber(value)} ${UNITS.getValue(m.groupValues[2])}", m.value)
                }
                if (re("(?:доза|дозировка)\\s*[:—-]?\\s*\\d+(?:[.,]\\d+)?\\s*(?:[.;!?]|$)").containsMatchIn(text)) {
                    issue("dose_unit_missing", "У дозы не названа единица измерения. Единицу нужно указать явно.", true, DraftField.DOSE)
                }
                if (re("(?:в/м|внутримышечно|подкожно|внутривенно|интрацистернально)").containsMatchIn(text)) {
                    issue("route_not_in_form", "Способ введения пока не переносится этой формой. Сохраните его отдельно при проверке записи.")
                }
            }
            "pregnancy-check" -> {
                if (re("(?:не\\s+яловая|яловая\\s+емес|не\\s+не\\s+стельная|стельная\\s+ли|буаз\\s+ба)").containsMatchIn(text)) {
                    issue("ambiguous_result", "Результат УЗИ сформулирован неоднозначно. Укажите «стельная» или «не стельная».", true, DraftField.RESULT)
                }
                val negative = re("$EDGE(?:не\\s+стельная|не\\s+буаз|яловая|нестельная|буаз\\s+емес|стельности\\s+нет)$END")
                for (m in negative.findAll(text)) put(DraftField.RESULT, "open", m.value)
                val withoutNegative = text.replace(negative, " ")
                for (m in re("$EDGE(?:стельная|буаз)$END").findAll(withoutNegative)) put(DraftField.RESULT, "pregnant", m.value)
            }
            else -> {
                dictionaryMatches(DraftField.TO_GROUP, context.groups)
                re("(?:основание|причина|себебі)\\s*[:—-]?\\s*([^.;!?]+)").find(text)?.let { put(DraftField.REASON, it.groupValues[1].trim(), it.value) }
            }
        }

        val required = when (context.eventType) {
            "treatment" -> listOf(DraftField.DIAGNOSIS, DraftField.DRUG, DraftField.DOSE, DraftField.COURSE_DAYS, DraftField.MILK_WITHDRAWAL_DAYS)
            "pregnancy-check" -> listOf(DraftField.RESULT)
            else -> listOf(DraftField.TO_GROUP)
        }
        for (field in required) {
            if (values[field] == null && field !in conflicts) issue("field_not_recognized", "Не распознано: ${field.label.removeSuffix(".")}. Заполните или проверьте в форме.", false, field)
        }
        if (values[DraftField.DATE] == null && issues.none { it.field == DraftField.DATE && it.blocking }) {
            issue("date_not_spoken", "Дата не распознана. Проверьте дату в основной форме.", false, DraftField.DATE)
        }
        return VoiceDraft(
            eventType = context.eventType,
            transcript = transcript,
            values = values,
            matches = matches.filter { it.field !in conflicts },
            issues = issues,
            canApply = values.isNotEmpty() && issues.none { it.blocking },
        )
    }

    private fun formatNumber(value: Double): String =
        (if (value % 1.0 == 0.0) value.toLong().toString() else value.toString()).replace('.', ',')
}
