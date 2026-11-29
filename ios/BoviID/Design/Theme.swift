import SwiftUI

/// Palette from web/src/styles/tokens.css. Көк (turquoise) — actions; алтын (gold) — ornament
/// and brand; status colours (pregnant, milk withhold, attention) never mix with the brand and
/// always come with a word.
enum Theme {
    static let bg = Color(hex: 0xF5F1E8)
    static let surface = Color.white
    static let sunken = Color(hex: 0xEFEADF)
    static let raised = Color(hex: 0xFFFDF8)
    static let border = Color(hex: 0xE3DCCD)
    static let ink = Color(hex: 0x1C2420)
    static let muted = Color(hex: 0x5B635D)
    static let faint = Color(hex: 0x6B706A)

    static let accent = Color(hex: 0x0B6E75)
    static let accentSoft = Color(hex: 0xE0F0EF)
    static let accentInk = Color(hex: 0x074A4F)
    static let gold = Color(hex: 0xC9A227)
    static let goldSoft = Color(hex: 0xFBF3DC)
    static let goldInk = Color(hex: 0x8A6A12)
    static let graphite = Color(hex: 0x333333)

    static let danger = Color(hex: 0xB3261E)
    static let dangerSoft = Color(hex: 0xFBE6E3)
    static let warning = Color(hex: 0x8F5B00)
    static let warningSoft = Color(hex: 0xF8ECD3)
    static let ok = Color(hex: 0x2F6B3F)
    static let okSoft = Color(hex: 0xE3F0E4)
    static let info = Color(hex: 0x355C9A)
    static let infoSoft = Color(hex: 0xE6EDF7)

    static let chart = [0x0B6E75, 0xC9A227, 0x355C9A, 0xA5523F, 0x6B6B2E, 0x5B4E7A].map { Color(hex: $0) }

    /// Inventory numbers, ИНЖ, codes and act numbers: monospaced, as IBM Plex Mono on the web.
    static func mono(_ size: CGFloat, _ weight: Font.Weight = .medium) -> Font {
        .system(size: size, weight: weight, design: .monospaced)
    }

    /// Headings: SF Pro Rounded stands in for Rubik on iOS.
    static func display(_ size: CGFloat, _ weight: Font.Weight = .semibold) -> Font {
        .system(size: size, weight: weight, design: .rounded)
    }
}

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB,
                  red: Double((hex >> 16) & 0xFF) / 255,
                  green: Double((hex >> 8) & 0xFF) / 255,
                  blue: Double(hex & 0xFF) / 255,
                  opacity: 1)
    }
}

enum Tone {
    case neutral, accent, ok, danger, warning, info, gold

    var fg: Color {
        switch self {
        case .neutral: return Theme.muted
        case .accent: return Theme.accentInk
        case .ok: return Theme.ok
        case .danger: return Theme.danger
        case .warning: return Theme.warning
        case .info: return Theme.info
        case .gold: return Theme.goldInk
        }
    }

    var bg: Color {
        switch self {
        case .neutral: return Theme.sunken
        case .accent: return Theme.accentSoft
        case .ok: return Theme.okSoft
        case .danger: return Theme.dangerSoft
        case .warning: return Theme.warningSoft
        case .info: return Theme.infoSoft
        case .gold: return Theme.goldSoft
        }
    }
}

/// Pill tag: colour and a word, never colour alone.
struct Tag: View {
    var text: String
    var tone: Tone = .neutral

    init(_ text: String, _ tone: Tone = .neutral) {
        self.text = text
        self.tone = tone
    }

    var body: some View {
        Text(text)
            .font(.footnote.weight(.medium))
            .lineLimit(1)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .foregroundStyle(tone.fg)
            .background(tone.bg, in: Capsule())
    }
}

/// Inline flag in a row: dot + word («молоко до 12.05», «лейкоз», «пробелы 2»).
struct Flag: View {
    var text: String
    var tone: Tone

    var body: some View {
        HStack(spacing: 5) {
            Circle().fill(tone.fg).frame(width: 6, height: 6)
            Text(text).font(.caption.weight(.medium)).foregroundStyle(tone.fg)
        }
    }
}

struct PhysTag: View {
    var phys: String
    var days: Int?

    var body: some View {
        let title = t(Fmt.physTitle[phys] ?? phys)
        Tag(phys == "pregnant" && days != nil ? "\(title), \(days!) \(t("дн."))" : title, phys == "pregnant" ? .ok : .neutral)
    }
}

/// Row flags of a list item: milk withhold (red), leukosis (red), gaps (ochre).
struct RowFlags: View {
    @Environment(AppStore.self) private var store
    var a: AnimalListItem

    var body: some View {
        HStack(spacing: 10) {
            // the server keeps the last withhold date; only one still running is a warning
            if let m = a.milkWithholdUntil, m >= store.asOf { Flag(text: "\(t("молоко до")) \(Fmt.date(m).prefix(5))", tone: .danger) }
            if a.hasAlarm == true { Flag(text: t("лейкоз"), tone: .danger) }
            if let g = a.gapsCount, g > 0 { Flag(text: "\(t("пробелы")) \(g)", tone: .warning) }
            if a.pendingLocal == true { Flag(text: t("ожидает отправки"), tone: .info) }
        }
    }
}

/// «қошқар мүйіз» — the ram's-horn band, the brand ornament (web/src/ui/brand.tsx).
struct OrnamentBand: View {
    var color: Color = Theme.gold
    var height: CGFloat = 10

    var body: some View {
        Canvas { ctx, size in
            let h = size.height
            let w = h * 2.4
            var x: CGFloat = 0
            while x < size.width {
                var p = Path()
                // two curls back to back, like a pair of horns
                p.move(to: CGPoint(x: x, y: h))
                p.addCurve(to: CGPoint(x: x + w * 0.5, y: h * 0.15),
                           control1: CGPoint(x: x + w * 0.05, y: h * 0.2),
                           control2: CGPoint(x: x + w * 0.3, y: 0))
                p.addCurve(to: CGPoint(x: x + w * 0.38, y: h * 0.62),
                           control1: CGPoint(x: x + w * 0.62, y: h * 0.25),
                           control2: CGPoint(x: x + w * 0.5, y: h * 0.7))
                p.move(to: CGPoint(x: x + w, y: h))
                p.addCurve(to: CGPoint(x: x + w * 0.5, y: h * 0.15),
                           control1: CGPoint(x: x + w * 0.95, y: h * 0.2),
                           control2: CGPoint(x: x + w * 0.7, y: 0))
                p.move(to: CGPoint(x: x + w * 0.5, y: h * 0.15))
                p.addCurve(to: CGPoint(x: x + w * 0.62, y: h * 0.62),
                           control1: CGPoint(x: x + w * 0.38, y: h * 0.25),
                           control2: CGPoint(x: x + w * 0.5, y: h * 0.7))
                ctx.stroke(p, with: .color(color), style: StrokeStyle(lineWidth: max(1, h / 7), lineCap: .round))
                x += w
            }
        }
        .frame(height: height)
        .accessibilityHidden(true)
    }
}

/// Sync state for the navigation bar: «Нет сети · 3 ждут», «Отправка…», «2 ошибки».
struct SyncBadge: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        let pending = store.pendingCount
        let (text, tone, symbol): (String, Tone, String) = {
            if store.syncing { return (t("Синхронизация…"), .accent, "arrow.triangle.2.circlepath") }
            if store.needsLogin { return (t("Войдите снова"), .warning, "person.crop.circle.badge.exclamationmark") }
            if store.failedCount > 0 { return ("\(t("Ошибки")): \(store.failedCount)", .danger, "exclamationmark.triangle") }
            if !store.online { return (pending > 0 ? "\(t("Нет сети")) · \(pending)" : t("Нет сети"), .warning, "wifi.slash") }
            if store.serverDown {
                return (pending > 0 ? "\(t("Сервер не отвечает")) · \(pending)" : t("Сервер не отвечает"), .warning, "icloud.slash")
            }
            if pending > 0 { return ("\(t("Ждут отправки")): \(pending)", .info, "tray.and.arrow.up") }
            return (t("Синхронизировано"), .ok, "checkmark.icloud")
        }()
        Label(text, systemImage: symbol)
            .font(.caption.weight(.semibold))
            .labelStyle(.titleAndIcon)
            .lineLimit(1)
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .foregroundStyle(tone.fg)
            .background(tone.bg, in: Capsule())
            .symbolEffect(.pulse, isActive: store.syncing)
            .accessibilityLabel(text)
    }
}

/// Empty state: one line and an optional action.
struct EmptyLine: View {
    var text: String
    var body: some View {
        Text(t(text)).font(.subheadline).foregroundStyle(Theme.muted).frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// «Сохранено 10:42» — how old the offline copy on screen is.
struct SavedAtLine: View {
    var date: Date?
    var body: some View {
        if let date {
            Text("\(t("Данные на телефоне от")) \(Fmt.time(date))")
                .font(.caption).foregroundStyle(Theme.faint)
        }
    }
}

extension View {
    /// Warm felt background behind grouped lists, as the web `--bg`.
    func farmBackground() -> some View {
        scrollContentBackground(.hidden).background(Theme.bg)
    }
}
