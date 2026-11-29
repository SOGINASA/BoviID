import SwiftUI

/// Editorial accents from the web (web/src/ui/editorial.tsx, styles/base.css: .ed-*):
/// soft milk / mint / peach / sage fills with graphite line icons, a marker «плашка» behind
/// a key word, small-caps eyebrows. Illustrative only — states keep their own colours.
enum EdTone {
    case mint, peach, milk, sage, white

    var fill: Color {
        switch self {
        case .mint: return Color(hex: 0xB9DDB6)
        case .peach: return Color(hex: 0xFFBDB0)
        case .milk: return Color(hex: 0xF5F1E8)
        case .sage: return Color(hex: 0x91A88D)
        case .white: return .white
        }
    }
}

/// Round icon with a graphite outline on a soft fill.
struct EdIcon: View {
    var symbol: String
    var tone: EdTone = .mint
    var size: CGFloat = 40

    var body: some View {
        Image(systemName: symbol)
            .font(.system(size: size * 0.42, weight: .semibold))
            .foregroundStyle(Theme.graphite)
            .frame(width: size, height: size)
            .background(tone.fill, in: Circle())
            .overlay(Circle().strokeBorder(Theme.graphite, lineWidth: 1.5))
            .accessibilityHidden(true)
    }
}

/// A word with the marker «плашка» behind it; the marker sweeps in once on appear.
struct Marked: View {
    var text: String
    var tone: EdTone = .mint
    var font: Font = Theme.display(28, .bold)
    @State private var shown = false
    @Environment(\.accessibilityReduceMotion) private var reduce

    var body: some View {
        Text(text)
            .font(font)
            .foregroundStyle(Theme.ink)
            .padding(.horizontal, 3)
            .background(alignment: .bottomLeading) {
                GeometryReader { g in
                    Rectangle()
                        .fill(tone.fill)
                        .frame(width: shown ? g.size.width : 0, height: g.size.height * 0.62)
                        .frame(maxHeight: .infinity, alignment: .bottom)
                        .padding(.bottom, g.size.height * 0.06)
                }
            }
            .onAppear {
                if reduce { shown = true } else {
                    withAnimation(.easeOut(duration: 0.8).delay(0.35)) { shown = true }
                }
            }
    }
}

/// Small caps label with a short rule: «— СЕГОДНЯ · 31.10.2026».
struct Eyebrow: View {
    var text: String

    var body: some View {
        HStack(spacing: 10) {
            Rectangle().fill(Theme.graphite).frame(width: 24, height: 1)
            Text(text.uppercased())
                .font(.caption.weight(.semibold))
                .tracking(1.4)
                .foregroundStyle(Theme.graphite)
                .lineLimit(1)
        }
        .accessibilityElement(children: .combine)
    }
}

/// White card with radius 20 and a thin shadow, as `.card` on the web.
struct CardBackground: ViewModifier {
    var radius: CGFloat = 20
    var fill: Color = Theme.surface

    func body(content: Content) -> some View {
        content
            .background(fill, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
            .shadow(color: Theme.ink.opacity(0.04), radius: 1, y: 1)
            .shadow(color: Theme.ink.opacity(0.05), radius: 8, y: 2)
    }
}

extension View {
    func card(radius: CGFloat = 20, fill: Color = Theme.surface) -> some View {
        modifier(CardBackground(radius: radius, fill: fill))
    }
}

/// One short line and an action, for empty and first-run states (web: EmptyState).
struct EmptyCard: View {
    var symbol: String
    var title: String
    var text: String?
    var action: String?
    var onAction: (() -> Void)?

    var body: some View {
        VStack(spacing: 12) {
            EdIcon(symbol: symbol, tone: .milk, size: 52)
            Text(t(title)).font(Theme.display(17, .semibold)).foregroundStyle(Theme.ink).multilineTextAlignment(.center)
            if let text { Text(t(text)).font(.subheadline).foregroundStyle(Theme.muted).multilineTextAlignment(.center) }
            if let action, let onAction {
                Button(t(action), action: onAction)
                    .buttonStyle(.borderedProminent)
                    .buttonBorderShape(.capsule)
                    .padding(.top, 2)
            }
            OrnamentBand(color: Theme.gold.opacity(0.35), height: 8).frame(width: 96).padding(.top, 4)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 28)
        .padding(.horizontal, 20)
    }
}
