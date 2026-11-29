import SwiftUI

/// Motion kit, as the web's `.enter`, `.reveal`, `useCountUp` and shimmer skeletons:
/// only opacity / offset / scale, and everything respects Reduce Motion.
enum Motion {
    static let spring = Animation.spring(response: 0.45, dampingFraction: 0.86)
    static let snappy = Animation.snappy(duration: 0.28)
}

/// Staggered appearance: fades and rises in; `index` sets the delay (only the first screenful).
struct Enter: ViewModifier {
    var index: Int
    @State private var shown = false
    @Environment(\.accessibilityReduceMotion) private var reduce

    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : 0)
            .offset(y: shown || reduce ? 0 : 14)
            .onAppear {
                guard !shown else { return }
                if reduce || index > 12 { shown = true; return }
                withAnimation(Motion.spring.delay(Double(index) * 0.045)) { shown = true }
            }
    }
}

extension View {
    func enter(_ index: Int = 0) -> some View { modifier(Enter(index: index)) }
}

/// Shimmer sweep over a placeholder.
struct Shimmer: ViewModifier {
    @State private var phase: CGFloat = -1
    @Environment(\.accessibilityReduceMotion) private var reduce

    func body(content: Content) -> some View {
        content
            .overlay {
                if !reduce {
                    GeometryReader { g in
                        LinearGradient(colors: [.clear, .white.opacity(0.65), .clear], startPoint: .leading, endPoint: .trailing)
                            .frame(width: g.size.width * 0.6)
                            .offset(x: phase * g.size.width * 1.6)
                    }
                    .mask(content)
                    .allowsHitTesting(false)
                }
            }
            .onAppear {
                withAnimation(.linear(duration: 1.25).repeatForever(autoreverses: false)) { phase = 1 }
            }
    }
}

extension View {
    func shimmer() -> some View { modifier(Shimmer()) }
}

/// Placeholder bar.
struct SkeletonBar: View {
    var width: CGFloat?
    var height: CGFloat = 12
    var radius: CGFloat = 6

    var body: some View {
        RoundedRectangle(cornerRadius: radius, style: .continuous)
            .fill(Theme.sunken)
            .frame(width: width, height: height)
            .frame(maxWidth: width == nil ? .infinity : nil, alignment: .leading)
    }
}

/// Placeholder list row: number, name, a line of details.
struct SkeletonRow: View {
    var body: some View {
        HStack(spacing: 12) {
            SkeletonBar(width: 44, height: 18)
            VStack(alignment: .leading, spacing: 7) {
                SkeletonBar(width: 150, height: 13)
                SkeletonBar(width: 210, height: 10)
            }
            Spacer()
        }
        .padding(.vertical, 6)
        .shimmer()
        .accessibilityHidden(true)
    }
}

/// Placeholder tile grid (stat tiles, today widgets).
struct SkeletonTiles: View {
    var count = 4
    var height: CGFloat = 96

    var body: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
            ForEach(0..<count, id: \.self) { _ in
                RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Theme.sunken).frame(height: height)
            }
        }
        .shimmer()
        .accessibilityHidden(true)
    }
}

/// A number that counts up from zero the first time it appears, then rolls on change.
struct CountUp: View {
    var value: Double
    var digits = 0
    var font: Font = Theme.display(28, .bold)
    var color: Color = Theme.ink
    @State private var shown: Double = 0
    @Environment(\.accessibilityReduceMotion) private var reduce

    init(_ value: Int, font: Font = Theme.display(28, .bold), color: Color = Theme.ink) {
        self.value = Double(value); self.font = font; self.color = color
    }

    init(_ value: Double, digits: Int, font: Font = Theme.display(28, .bold), color: Color = Theme.ink) {
        self.value = value; self.digits = digits; self.font = font; self.color = color
    }

    var body: some View {
        Text(Fmt.num(shown, digits: digits))
            .font(font)
            .monospacedDigit()
            .foregroundStyle(color)
            .contentTransition(.numericText(value: shown))
            .onAppear {
                if reduce { shown = value } else { withAnimation(.easeOut(duration: 0.7).delay(0.1)) { shown = value } }
            }
            .onChange(of: value) { _, v in withAnimation(Motion.snappy) { shown = v } }
            .accessibilityLabel(Fmt.num(value, digits: digits))
    }
}

/// Tiles and cards that press in like iOS widgets.
struct PressableStyle: ButtonStyle {
    var scale: CGFloat = 0.96

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? scale : 1)
            .opacity(configuration.isPressed ? 0.92 : 1)
            .animation(.spring(response: 0.25, dampingFraction: 0.7), value: configuration.isPressed)
    }
}

extension ButtonStyle where Self == PressableStyle {
    static var pressable: PressableStyle { PressableStyle() }
}

// MARK: - toast

/// A short confirmation at the top: «Сохранено на телефоне», «Отправлено на сервер: 3».
struct Toast: Equatable, Identifiable {
    var id = UUID()
    var text: String
    var symbol: String
    var tone: Tone
}

struct ToastView: View {
    var toast: Toast

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: toast.symbol)
                .font(.system(size: 15, weight: .bold))
                .foregroundStyle(.white)
                .frame(width: 28, height: 28)
                .background(toast.tone.fg, in: Circle())
            Text(toast.text)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(Theme.ink)
                .lineLimit(2)
        }
        .padding(.leading, 8)
        .padding(.trailing, 16)
        .padding(.vertical, 8)
        .background(Theme.surface, in: Capsule())
        .overlay(Capsule().strokeBorder(Theme.border.opacity(0.7), lineWidth: 0.5))
        .shadow(color: Theme.ink.opacity(0.14), radius: 18, y: 8)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isStaticText)
    }
}

/// Shows the store's toast over the app; it slides down from the top and leaves by itself.
struct ToastOverlay: ViewModifier {
    @Environment(AppStore.self) private var store

    func body(content: Content) -> some View {
        content.overlay(alignment: .top) {
            if let t = store.toast {
                ToastView(toast: t)
                    .padding(.horizontal, 16)
                    .padding(.top, 6)
                    .transition(.move(edge: .top).combined(with: .opacity).combined(with: .scale(scale: 0.9, anchor: .top)))
                    .id(t.id)
                    .onTapGesture { withAnimation(Motion.spring) { store.toast = nil } }
                    .zIndex(10)
            }
        }
        .animation(Motion.spring, value: store.toast)
        .sensoryFeedback(trigger: store.toast) { _, new in
            guard let new else { return nil }
            return new.tone == .danger ? .error : .success
        }
    }
}

extension View {
    func toasts() -> some View { modifier(ToastOverlay()) }
}
