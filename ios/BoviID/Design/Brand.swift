import SwiftUI

/// Brand graphics ported from web/src/ui/brand.tsx: the same SVG paths, so the phone, the web
/// and the printouts share one mark. Motif: «қошқар мүйіз» (ram's horn).
enum BrandPath {
    /// One ram's-horn unit: a stem that splits into two inward spirals. viewBox 64×32.
    static let horn = "M32 31V19C32 9 25 4 18 4C10 4 5 9 5 15C5 21 10 24 14 24C18 24 20 21 20 18C20 15 18 13 16 13 "
        + "M32 19C32 9 39 4 46 4C54 4 59 9 59 15C59 21 54 24 50 24C46 24 44 21 44 18C44 15 46 13 48 13"
    /// Logo mark parts, viewBox 40×40.
    static let logoHorn = "M20 15.5V12.6C20 9.8 17.9 8.2 15.6 8.2C13.2 8.2 11.6 9.9 11.6 11.8C11.6 13.6 13 14.6 14.3 14.6C15.6 14.6 16.3 13.7 16.3 12.8 "
        + "M20 12.6C20 9.8 22.1 8.2 24.4 8.2C26.8 8.2 28.4 9.9 28.4 11.8C28.4 13.6 27 14.6 25.7 14.6C24.4 14.6 23.7 13.7 23.7 12.8"
    static let logoTag = "M13 19.5C13 17.6 14.6 16 16.5 16H23.5C25.4 16 27 17.6 27 19.5V28.2C27 29.3 26.5 30.3 25.6 30.9L21.2 33.6"
        + "C20.5 34.1 19.5 34.1 18.8 33.6L14.4 30.9C13.5 30.3 13 29.3 13 28.2V19.5Z"
    static let logoLines = "M16.5 25.5H23.5M16.5 28.5H21.5"
}

/// Minimal SVG path reader (absolute M L H V C Z — all the brand paths use).
struct SVGPath: Shape {
    var d: String
    /// The SVG viewBox the path is drawn in; it is scaled to fit the frame keeping proportions.
    var viewBox: CGSize

    func path(in rect: CGRect) -> Path {
        let s = min(rect.width / viewBox.width, rect.height / viewBox.height)
        let dx = rect.minX + (rect.width - viewBox.width * s) / 2
        let dy = rect.minY + (rect.height - viewBox.height * s) / 2
        return Self.parse(d).applying(CGAffineTransform(a: s, b: 0, c: 0, d: s, tx: dx, ty: dy))
    }

    static func parse(_ d: String) -> Path {
        var p = Path()
        var tokens: [String] = []
        var cur = ""
        for ch in d {
            if ch.isLetter {
                if !cur.isEmpty { tokens.append(cur); cur = "" }
                tokens.append(String(ch))
            } else if ch == " " || ch == "," {
                if !cur.isEmpty { tokens.append(cur); cur = "" }
            } else if ch == "-" && !cur.isEmpty {
                tokens.append(cur); cur = "-"
            } else {
                cur.append(ch)
            }
        }
        if !cur.isEmpty { tokens.append(cur) }

        var i = 0
        var cmd = "M"
        var pt = CGPoint.zero
        func num() -> CGFloat { defer { i += 1 }; return CGFloat(Double(tokens[i]) ?? 0) }
        while i < tokens.count {
            if let c = tokens[i].first, c.isLetter { cmd = tokens[i]; i += 1; if cmd == "Z" { p.closeSubpath(); continue } }
            switch cmd {
            case "M": pt = CGPoint(x: num(), y: num()); p.move(to: pt); cmd = "L"
            case "L": pt = CGPoint(x: num(), y: num()); p.addLine(to: pt)
            case "H": pt.x = num(); p.addLine(to: pt)
            case "V": pt.y = num(); p.addLine(to: pt)
            case "C":
                let c1 = CGPoint(x: num(), y: num()), c2 = CGPoint(x: num(), y: num())
                pt = CGPoint(x: num(), y: num())
                p.addCurve(to: pt, control1: c1, control2: c2)
            default: i += 1
            }
        }
        return p
    }
}

/// The horn alone. `progress` draws the stroke (0…1) — used for the login and empty states.
struct Horn: View {
    var color: Color = Theme.gold
    var lineWidth: CGFloat = 3
    var progress: CGFloat = 1

    var body: some View {
        GeometryReader { g in
            let scale = min(g.size.width / 64, g.size.height / 32)
            SVGPath(d: BrandPath.horn, viewBox: CGSize(width: 64, height: 32))
                .trim(from: 0, to: progress)
                .stroke(color, style: StrokeStyle(lineWidth: lineWidth * scale, lineCap: .round, lineJoin: .round))
        }
        .aspectRatio(2, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

/// Logo mark: an ear tag (the animal's identity) crowned with ram's horns.
struct LogoMark: View {
    var size: CGFloat = 32
    /// 0…1: the horns draw themselves, then the tag drops in. 1 = static.
    var progress: CGFloat = 1

    var body: some View {
        let box = CGSize(width: 40, height: 40)
        ZStack {
            RoundedRectangle(cornerRadius: size * 11 / 40, style: .continuous).fill(Theme.accent)
            SVGPath(d: BrandPath.logoHorn, viewBox: box)
                .trim(from: 0, to: min(1, progress * 1.6))
                .stroke(Theme.gold, style: StrokeStyle(lineWidth: size * 2 / 40, lineCap: .round))
            Group {
                SVGPath(d: BrandPath.logoTag, viewBox: box).fill(Theme.gold)
                Circle().fill(Theme.accent).frame(width: size * 3.4 / 40).offset(y: size * 0.5 / 40)
                SVGPath(d: BrandPath.logoLines, viewBox: box)
                    .stroke(Theme.accent, style: StrokeStyle(lineWidth: size * 1.6 / 40, lineCap: .round))
            }
            .opacity(progress >= 0.55 ? 1 : 0)
            .scaleEffect(progress >= 0.55 ? 1 : 0.6, anchor: .top)
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// «BoviID» word mark next to the logo.
struct Logo: View {
    var size: CGFloat = 32
    var progress: CGFloat = 1

    var body: some View {
        HStack(spacing: size * 0.32) {
            LogoMark(size: size, progress: progress)
            (Text("Bovi").foregroundStyle(Theme.ink) + Text("ID").foregroundStyle(Theme.accent))
                .font(Theme.display(size * 0.82, .bold))
                .tracking(-0.5)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("BoviID")
    }
}

/// Repeating horn band — a quiet border for headers, cards and empty states.
struct OrnamentBand: View {
    var color: Color = Theme.gold
    var height: CGFloat = 12

    var body: some View {
        Canvas { ctx, size in
            let unit = SVGPath.parse(BrandPath.horn)
            let s = size.height / 32
            var x: CGFloat = 0
            while x < size.width {
                let p = unit.applying(CGAffineTransform(a: s, b: 0, c: 0, d: s, tx: x, ty: 0))
                ctx.stroke(p, with: .color(color), style: StrokeStyle(lineWidth: 3.2 * s, lineCap: .round, lineJoin: .round))
                x += size.height * 2
            }
        }
        .frame(height: height)
        .accessibilityHidden(true)
    }
}

/// Corner rosette — four horns around a centre (cards, the passport header, the login).
struct Rosette: View {
    var color: Color = Theme.gold
    var lineWidth: CGFloat = 2.4

    var body: some View {
        Canvas { ctx, size in
            let s = min(size.width, size.height) / 120
            let unit = SVGPath.parse(BrandPath.horn)
            let style = StrokeStyle(lineWidth: lineWidth * s, lineCap: .round, lineJoin: .round)
            for r in [0.0, 90, 180, 270] {
                let t = CGAffineTransform(translationX: 28, y: 4)
                    .concatenating(CGAffineTransform(translationX: -60, y: -60))
                    .concatenating(CGAffineTransform(rotationAngle: r * .pi / 180))
                    .concatenating(CGAffineTransform(translationX: 60, y: 60))
                    .concatenating(CGAffineTransform(scaleX: s, y: s))
                ctx.stroke(unit.applying(t), with: .color(color), style: style)
            }
            ctx.stroke(Path(ellipseIn: CGRect(x: 55 * s, y: 55 * s, width: 10 * s, height: 10 * s)), with: .color(color), style: style)
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }
}
