import Foundation

/// Russian is the source language; Kazakh comes from `kk.json`, exported from the web
/// dictionary `web/src/i18n/kk.ts` by `ios/scripts/export-l10n.mjs` — one dictionary for both.
/// Keys are the Russian phrases; a missing phrase stays Russian.
enum L10n {
    enum Lang: String, CaseIterable { case ru, kk }

    static let key = "boviid-lang"

    static var lang: Lang {
        get { Lang(rawValue: UserDefaults.standard.string(forKey: key) ?? "") ?? .ru }
        set { UserDefaults.standard.set(newValue.rawValue, forKey: key) }
    }

    private static let kk: [String: String] = {
        guard let url = Bundle.main.url(forResource: "kk", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let dict = try? JSONDecoder().decode([String: String].self, from: data)
        else { return [:] }
        return dict
    }()

    static func t(_ ru: String) -> String {
        guard lang == .kk else { return ru }
        let k = ru.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return kk[k] ?? kk[k.prefix(1).uppercased() + k.dropFirst()] ?? ru
    }
}

/// Interface text: `Text(t("Сегодня"))`.
func t(_ ru: String) -> String { L10n.t(ru) }
