package kz.boviid.app.voice

/** Numbers explicitly present in a transcript. No dosage or duration defaults. Port of web/src/features/voice/numbers.ts. */
object SpokenNumbers {
    private val UNITS = linkedMapOf(
        "ноль" to 0, "нуль" to 0, "один" to 1, "одна" to 1, "одно" to 1, "одну" to 1, "два" to 2, "две" to 2,
        "три" to 3, "четыре" to 4, "пять" to 5, "шесть" to 6, "семь" to 7, "восемь" to 8, "девять" to 9,
        "десять" to 10, "одиннадцать" to 11, "двенадцать" to 12, "тринадцать" to 13, "четырнадцать" to 14,
        "пятнадцать" to 15, "шестнадцать" to 16, "семнадцать" to 17, "восемнадцать" to 18, "девятнадцать" to 19,
        "нөл" to 0, "бір" to 1, "екі" to 2, "үш" to 3, "төрт" to 4, "бес" to 5, "алты" to 6, "жеті" to 7,
        "сегіз" to 8, "тоғыз" to 9,
    )
    private val TENS = linkedMapOf(
        "двадцать" to 20, "тридцать" to 30, "сорок" to 40, "пятьдесят" to 50, "шестьдесят" to 60,
        "семьдесят" to 70, "восемьдесят" to 80, "девяносто" to 90, "он" to 10, "жиырма" to 20, "отыз" to 30,
        "қырық" to 40, "елу" to 50, "алпыс" to 60, "жетпіс" to 70, "сексен" to 80, "тоқсан" to 90,
    )
    private val HUNDREDS = linkedMapOf(
        "сто" to 100, "двести" to 200, "триста" to 300, "четыреста" to 400, "пятьсот" to 500,
        "шестьсот" to 600, "семьсот" to 700, "восемьсот" to 800, "девятьсот" to 900,
    )
    private val WORDS = UNITS.keys + TENS.keys + HUNDREDS.keys + listOf(
        "минус", "тысяча", "тысячи", "тысяч", "мың", "жүз", "полтора", "полторы", "с", "половиной", "запятая",
        "целая", "целых", "десятая", "десятых", "сотая", "сотых", "нүкте",
    )
    private val WORD_GROUP = WORDS.joinToString("|")
    val PATTERN = "(?:[-+]?\\d+(?:[.,]\\d+)?|(?:$WORD_GROUP)(?:\\s+(?:$WORD_GROUP)){0,7})"

    private val DIGITS = Regex("^[-+]?\\d+(?:[.,]\\d+)?$")
    private val DECIMAL = Regex("^(.+?)\\s+(?:запятая|нүкте)\\s+(.+)$")
    private val FRACTION = Regex("^(.+?)\\s+цел(?:ая|ых)\\s+(.+?)\\s+(десят(?:ая|ых)|сот(?:ая|ых))$")
    private val THOUSANDS = setOf("тысяча", "тысячи", "тысяч", "мың")

    private fun Double.isWhole() = this % 1.0 == 0.0

    private fun smallInteger(tokens: List<String>): Int? {
        if (tokens.isEmpty()) return null
        var total = 0
        var at = 0
        val first = tokens.getOrNull(at)
        if (HUNDREDS[first] != null) total += HUNDREDS.getValue(tokens[at++])
        else if (tokens.getOrNull(at + 1) == "жүз" && (UNITS[first] ?: 0) in 1..9) { total += UNITS.getValue(first!!) * 100; at += 2 }
        else if (first == "жүз") { total += 100; at++ }
        TENS[tokens.getOrNull(at)]?.let { total += it; at++ }
        UNITS[tokens.getOrNull(at)]?.let { value ->
            at++
            if (total % 100 != 0 && value >= 10) return null
            total += value
        }
        return if (at == tokens.size) total else null
    }

    fun parse(input: String): Double? {
        val raw = input.lowercase().replace('ё', 'е').trim().replace(Regex("\\s+"), " ")
        if (DIGITS.matches(raw)) return raw.replace(',', '.').toDoubleOrNull()
        if (raw == "полтора" || raw == "полторы") return 1.5
        if (raw.endsWith(" с половиной")) {
            val whole = parse(raw.removeSuffix(" с половиной"))
            return if (whole != null && whole.isWhole() && whole >= 0) whole + 0.5 else null
        }
        DECIMAL.find(raw)?.let { m ->
            val whole = parse(m.groupValues[1])
            val fraction = parse(m.groupValues[2])
            return if (whole != null && whole.isWhole() && whole >= 0 && fraction != null && fraction.isWhole() && fraction >= 0)
                "${whole.toLong()}.${fraction.toLong()}".toDouble() else null
        }
        FRACTION.find(raw)?.let { m ->
            val whole = parse(m.groupValues[1])
            val part = parse(m.groupValues[2])
            val denominator = if (m.groupValues[3].startsWith("десят")) 10 else 100
            return if (whole != null && whole.isWhole() && whole >= 0 && part != null && part.isWhole() && part >= 0 && part < denominator)
                whole + part / denominator else null
        }
        val negative = raw.startsWith("минус ")
        val tokens = (if (negative) raw.substring(6) else raw).split(" ")
        val thousand = tokens.indexOfFirst { it in THOUSANDS }
        val value: Int? = if (thousand >= 0) {
            val prefix = if (thousand == 0) 1 else smallInteger(tokens.subList(0, thousand))
            val suffix = if (thousand == tokens.size - 1) 0 else smallInteger(tokens.subList(thousand + 1, tokens.size))
            if (prefix != null && prefix > 0 && suffix != null) prefix * 1000 + suffix else null
        } else smallInteger(tokens)
        return value?.let { (if (negative) -it else it).toDouble() }
    }
}
