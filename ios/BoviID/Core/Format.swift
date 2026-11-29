import Foundation

/// The one place where numbers, dates and farm terms are formatted (as web/src/lib/format.ts).
enum Fmt {
    static func inv(_ n: Int?) -> String { n.map(String.init) ?? t("без номера") }

    /// ISO 2026-05-12 → 12.05.2026
    static func date(_ iso: String?) -> String {
        guard let s = iso, s.count >= 10 else { return "—" }
        let c = Array(s)
        return "\(String(c[8...9])).\(String(c[5...6])).\(String(c[0...3]))"
    }

    static let iso: DateFormatter = {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = TimeZone(identifier: "Asia/Almaty")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()

    static func isoDate(_ d: Date) -> String { iso.string(from: d) }
    static func parse(_ s: String?) -> Date? { s.flatMap { iso.date(from: String($0.prefix(10))) } }

    static func addDays(_ isoDay: String, _ n: Int) -> String {
        guard let d = parse(isoDay), let r = Calendar(identifier: .gregorian).date(byAdding: .day, value: n, to: d)
        else { return isoDay }
        return isoDate(r)
    }

    static func time(_ d: Date) -> String {
        let f = DateFormatter()
        f.dateFormat = "dd.MM HH:mm"
        return f.string(from: d)
    }

    static func num(_ v: Double?, digits: Int = 0) -> String {
        guard let v else { return "—" }
        let f = NumberFormatter()
        f.numberStyle = .decimal
        f.locale = Locale(identifier: "ru_RU")
        f.minimumFractionDigits = digits
        f.maximumFractionDigits = digits
        return f.string(from: NSNumber(value: v)) ?? "—"
    }

    static func num(_ v: Int?) -> String { num(v.map(Double.init)) }

    /// Russian plural: 1 животное, 2 животных, 5 животных. In Kazakh nouns do not change after numbers.
    static func count(_ n: Int, _ one: String, _ few: String, _ many: String) -> String {
        if L10n.lang == .kk { return "\(num(n)) \(t(one))" }
        let m10 = n % 10, m100 = n % 100
        let w = m10 == 1 && m100 != 11 ? one : (2...4).contains(m10) && !(12...14).contains(m100) ? few : many
        return "\(num(n)) \(w)"
    }

    /// Age from birth to `at`: «3 г. 2 мес.», «5 мес.», «12 дн.»
    static func age(_ birth: String?, at: String) -> String {
        guard let b = parse(birth), let a = parse(at) else { return "—" }
        let c = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: b, to: a)
        let y = c.year ?? 0, m = c.month ?? 0
        if y > 0 { return m > 0 ? "\(y) \(t("г.")) \(m) \(t("мес."))" : "\(y) \(t("г."))" }
        if m > 0 { return "\(m) \(t("мес."))" }
        return "\(c.day ?? 0) \(t("дн."))"
    }

    static let statusTitle: [String: String] = [
        "in_herd": "В стаде", "sold": "Продано", "culled": "Выбраковано", "died": "Пало", "disposed": "Выбыло",
    ]

    static let physTitle: [String: String] = [
        "pregnant": "Стельная", "open": "Яловая", "inseminated": "Осеменена, без УЗИ", "dry": "Сухостой",
        "calf": "Телёнок", "young": "Молодняк", "bull_calf": "Бычок", "disposed": "Выбыло",
    ]

    static let disposalTitle: [(String, String)] = [
        ("sale", "Продажа"), ("breeding_sale", "Продажа на племя"), ("cull_sale", "Выбраковка (продажа)"),
        ("forced_cull", "Вынужденная выбраковка"), ("death", "Гибель"), ("other", "Другое"),
    ]

    static let easeTitle: [(String, String)] = [("easy", "лёгкий"), ("assisted", "с помощью"), ("difficult", "тяжёлый")]

    static let originTitle: [String: String] = ["own": "собственного воспроизводства", "import": "импорт", "purchase": "покупка"]

    static let roleTitle: [String: String] = [
        "zootech": "Зоотехник", "vet": "Ветврач", "operator": "Оператор", "manager": "Руководитель",
        "admin": "Администратор",
    ]

    static func sex(_ s: String, adult: Bool) -> String {
        s == "male" ? t(adult ? "бык" : "бычок") : t(adult ? "корова" : "тёлка")
    }
}
