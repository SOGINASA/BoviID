package kz.boviid.app.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Mirrors web/src/features/voice/draft.test.ts so both clients read speech the same way. */
class VoiceDraftTest {
    private val context = DraftContext(
        eventType = "treatment",
        animalInv = 101,
        animalInzh = "KZT001",
        referenceDate = "2026-11-28",
        maxDate = "2026-11-28",
        drugs = listOf("Тестовый препарат", "Другой препарат"),
        diagnoses = listOf("Тестовый диагноз"),
        groups = listOf("Сухостой", "Дойное 2"),
    )

    private fun parse(text: String, type: String = "treatment", ctx: DraftContext = context) =
        VoiceDraftParser.parse(text, ctx.copy(eventType = type))

    @Test fun spokenNumbers() {
        val cases = mapOf(
            "сорок" to 40.0, "двадцать пять" to 25.0, "двести сорок" to 240.0, "ноль" to 0.0, "0,5" to 0.5,
            "минус три" to -3.0, "полтора" to 1.5, "два с половиной" to 2.5, "ноль целых пять десятых" to 0.5,
            "две тысячи сорок" to 2040.0, "бір" to 1.0, "екі" to 2.0, "жиырма бес" to 25.0, "үш жүз" to 300.0,
        )
        cases.forEach { (text, value) -> assertEquals(text, value, SpokenNumbers.parse(text)) }
        listOf("три пять", "двадцать десять", "около сорока", "несколько", "тридцать или сорок").forEach {
            assertNull(it, SpokenNumbers.parse(it))
        }
    }

    @Test fun extractsExplicitTreatmentFields() {
        val draft = parse("Дата 28.11.2026. Диагноз: тестовый диагноз. Препарат: тестовый препарат. Доза 5 мл. Курс 3 дня. Ожидание по молоку 5 дней.")
        assertEquals("2026-11-28", draft.string(DraftField.DATE))
        assertEquals("Тестовый диагноз", draft.string(DraftField.DIAGNOSIS))
        assertEquals("Тестовый препарат", draft.string(DraftField.DRUG))
        assertEquals("5 мл", draft.string(DraftField.DOSE))
        assertEquals(3, draft.int(DraftField.COURSE_DAYS))
        assertEquals(5, draft.int(DraftField.MILK_WITHDRAWAL_DAYS))
        assertTrue(draft.canApply)
        assertTrue(draft.matches.all { it.quote.isNotEmpty() })
    }

    @Test fun webReferenceCase() {
        val draft = parse("Вчера. Диагноз: тестовый диагноз. Тестовый препарат, сорок мл. Курс три дня. Ожидание по молоку ноль дней.")
        assertEquals(
            mapOf(
                DraftField.DATE to "2026-11-27", DraftField.DIAGNOSIS to "Тестовый диагноз", DraftField.DRUG to "Тестовый препарат",
                DraftField.DOSE to "40 мл", DraftField.COURSE_DAYS to 3, DraftField.MILK_WITHDRAWAL_DAYS to 0,
            ),
            draft.values,
        )
        assertTrue(draft.canApply)
    }

    @Test fun rejectsInvalidDurationsAndDoses() {
        listOf("Курс -3 дня", "Курс минус три дня", "Курс 1,5 дня", "Курс 70 дней", "Ожидание -1 день").forEach {
            assertTrue(it, parse(it).issues.any { issue -> issue.code == "invalid_duration" && issue.blocking })
        }
        listOf("Доза -40 мл", "Доза ноль мл", "Доза минус сорок мл", "Доза 40").forEach { assertFalse(it, parse(it).canApply) }
        listOf("Доза 10 мл, доза 20 мл", "Курс три дня, курс пять дней").forEach { assertFalse(it, parse(it).canApply) }
    }

    @Test fun doesNotBorrowDoseOrDurationsFromDrugName() {
        val draft = parse("Тестовый препарат")
        assertEquals(mapOf(DraftField.DRUG to "Тестовый препарат"), draft.values)
        val missing = draft.issues.filter { it.code == "field_not_recognized" }.mapNotNull { it.field }
        assertTrue(missing.containsAll(listOf(DraftField.DOSE, DraftField.COURSE_DAYS, DraftField.MILK_WITHDRAWAL_DAYS)))
    }

    @Test fun doesNotGuessMisspelledMedicine() = assertNull(parse("Тестовий препарат").string(DraftField.DRUG))

    @Test fun freeTextDiagnosis() = assertEquals("запись врача", parse("Диагноз: запись врача. Курс три дня.").string(DraftField.DIAGNOSIS))

    @Test fun rejectsConflicts() {
        listOf("Доза 5 мл, доза 10 мл", "Тестовый препарат и другой препарат", "Курс три дня. Курс пять дней.").forEach {
            val draft = parse(it)
            assertFalse(it, draft.canApply)
            assertTrue(it, draft.issues.any { issue -> issue.code == "conflicting_values" })
        }
    }

    @Test fun kazakhTemplate() {
        val draft = parse("Бүгін. Емдеу үш күн. Күту мерзімі бес күн. Доза қырық мл. Тестовый препарат.")
        assertEquals("2026-11-28", draft.string(DraftField.DATE))
        assertEquals(3, draft.int(DraftField.COURSE_DAYS))
        assertEquals(5, draft.int(DraftField.MILK_WITHDRAWAL_DAYS))
        assertEquals("40 мл", draft.string(DraftField.DOSE))
    }

    @Test fun blocksNegationUncertaintyAndCorrection() {
        listOf("Не вводить тестовый препарат", "Тестовый диагноз не подтвержден", "Возможно, тестовый препарат", "Курс три дня, точнее пять дней")
            .forEach { assertFalse(it, parse(it).canApply) }
    }

    @Test fun prefersFullDictionaryLabel() {
        val draft = parse("Тестовый диагноз полный", ctx = context.copy(diagnoses = listOf("Тестовый диагноз", "Тестовый диагноз полный")))
        assertEquals("Тестовый диагноз полный", draft.string(DraftField.DIAGNOSIS))
        assertTrue(draft.canApply)
    }

    @Test fun dates() {
        listOf("28.11.2026", "2026-11-28", "28 ноября 2026", "сегодня").forEach { assertEquals(it, "2026-11-28", parse(it).string(DraftField.DATE)) }
        listOf("31.02.2026", "29/10/2026", "28 ноября", "Дата 28.11.26").forEach { assertFalse(it, parse(it).canApply) }
        val future = parse("Сегодня тестовый препарат", ctx = context.copy(referenceDate = "2026-11-29"))
        assertNull(future.string(DraftField.DATE))
        assertTrue(future.issues.any { it.code == "date_after_limit" })
        assertFalse(parse("Сегодня, вчера").canApply)
    }

    @Test fun neverSwitchesAnimal() {
        assertFalse(parse("Корова 999. Тестовый препарат.").canApply)
        assertTrue(parse("Корова 101. Тестовый препарат.").canApply)
        assertFalse(parse("Бирка KZT999. Тестовый препарат.").canApply)
        assertFalse(parse("Номер сто один. Тестовый препарат.").canApply)
        assertFalse(parse("Всем коровам тестовый препарат.").canApply)
    }

    @Test fun boundedInput() {
        assertFalse(parse("").canApply)
        assertTrue(runCatching { parse("x".repeat(4001)) }.isFailure)
        assertTrue(runCatching { parse("Тест", ctx = context.copy(referenceDate = "2026-02-31")) }.isFailure)
    }

    @Test fun pregnancyCheck() {
        mapOf("стельная" to "pregnant", "не стельная" to "open", "нестельная" to "open", "яловая" to "open", "буаз" to "pregnant", "буаз емес" to "open", "не буаз" to "open")
            .forEach { (text, result) -> assertEquals(text, result, parse(text, "pregnancy-check").string(DraftField.RESULT)) }
        listOf("Стельная или не стельная", "Не яловая", "Стельная?", "Буаз ба").forEach { assertFalse(it, parse(it, "pregnancy-check").canApply) }
    }

    @Test fun movement() {
        val draft = parse("Вчера перевести в сухостой. Основание: запуск.", "movement")
        assertEquals(mapOf(DraftField.DATE to "2026-11-27", DraftField.TO_GROUP to "Сухостой", DraftField.REASON to "запуск"), draft.values)
        assertFalse(parse("Не переводить в сухостой", "movement").canApply)
        assertNull(parse("Перевести в неизвестную группу", "movement").string(DraftField.TO_GROUP))
    }

    @Test fun blocksMixedEventTypes() {
        assertFalse(parse("УЗИ стельная. Тестовый препарат.").canApply)
        assertFalse(parse("Курс три дня", "movement").canApply)
    }
}
