import SwiftUI

struct PassportRoute: Hashable, Identifiable {
    var id: String
}

extension View {
    /// Every tab opens passports the same way.
    func passportDestination() -> some View {
        navigationDestination(for: PassportRoute.self) { PassportView(id: $0.id) }
    }
}

/// How each work list looks on the phone: icon, tone and a short tile name (web: TodayMobile META).
struct TodayMeta {
    var symbol: String
    var ed: EdTone
    var tone: Tone
    var short: String

    static func of(_ key: String, _ title: String) -> TodayMeta {
        switch key {
        case "milk_withhold": return TodayMeta(symbol: "drop", ed: .peach, tone: .danger, short: "Молоко не сдавать")
        case "dry_off": return TodayMeta(symbol: "moon.stars", ed: .milk, tone: .gold, short: "Запуск")
        case "preg_check": return TodayMeta(symbol: "waveform.path.ecg", ed: .mint, tone: .accent, short: "УЗИ")
        case "calvings": return TodayMeta(symbol: "figure.and.child.holdinghands", ed: .mint, tone: .ok, short: "Отёлы")
        case "repeat_breeders": return TodayMeta(symbol: "arrow.counterclockwise", ed: .peach, tone: .warning, short: "Повторные осеменения")
        case "high_scc": return TodayMeta(symbol: "testtube.2", ed: .sage, tone: .info, short: "Сом. клетки")
        case "overdue_tests": return TodayMeta(symbol: "exclamationmark.triangle", ed: .peach, tone: .warning, short: "Исследования")
        case "data_review": return TodayMeta(symbol: "doc.text.magnifyingglass", ed: .sage, tone: .info, short: "Проверка данных")
        default: return TodayMeta(symbol: "list.bullet", ed: .mint, tone: .accent, short: title)
        }
    }
}

/// Work lists for today (GET /today): widget tiles on top (tap → jump to the list), quick
/// actions, then inset lists with one clear line per animal.
struct TodayView: View {
    @Environment(AppStore.self) private var store
    @State private var scanning = false
    @State private var scanned: PassportRoute?
    @State private var choosing = false
    @State private var recording: RecordKind?
    @AppStorage("boviid-tip-today") private var tipDone = false

    var body: some View {
        ScrollViewReader { proxy in
            List {
                Section { header }
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                    .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 4, trailing: 4))
                Section { quickActions }
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                    .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                if !tipDone { Section { tip }.listRowBackground(Color.clear).listRowInsets(EdgeInsets()) }

                if let today = store.today {
                    Section {
                        tiles(today) { key in
                            withAnimation(Motion.spring) { proxy.scrollTo(key, anchor: .top) }
                        }
                    }
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                    .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                    ForEach(today.lists.filter { $0.total > 0 }) { list in
                        TodaySection(list: list)
                    }
                    let empty = today.lists.filter { $0.total == 0 }
                    if !empty.isEmpty {
                        Section {
                            ForEach(empty) { l in
                                Label {
                                    Text(t(l.empty)).font(.subheadline).foregroundStyle(Theme.muted)
                                } icon: {
                                    Image(systemName: "checkmark.circle.fill").foregroundStyle(Theme.ok)
                                }
                                .id(l.key)
                            }
                        } header: {
                            Text(t("Без дел")).textCase(nil)
                        }
                    }
                } else if store.syncing {
                    Section { SkeletonTiles() }
                        .listRowBackground(Color.clear)
                        .listRowSeparator(.hidden)
                        .listRowInsets(EdgeInsets())
                    Section { ForEach(0..<4, id: \.self) { _ in SkeletonRow() } }
                } else {
                    Section {
                        EmptyCard(symbol: "checklist", title: "Списков пока нет",
                                  text: "Они появятся после первой синхронизации с сервером",
                                  action: "Синхронизировать") { Task { await store.sync() } }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .listSectionSpacing(14)
            .farmBackground()
            .task {
                // debug builds: BOVIID_SCROLL=<list key> opens the screen at that list (screenshots)
                if let key = DebugLaunch.env["BOVIID_SCROLL"] {
                    try? await Task.sleep(for: .seconds(1.5))
                    proxy.scrollTo(key, anchor: .top)
                }
            }
        }
        .navigationTitle(t("Сегодня"))
        .refreshable { await store.sync() }
        .onAppear { if scanned == nil, let id = DebugLaunch.passport { scanned = PassportRoute(id: id) } }
        .passportDestination()
        .navigationDestination(item: $scanned) { PassportView(id: $0.id) }
        .sheet(isPresented: $scanning) {
            ScannerView { id in
                scanning = false
                scanned = PassportRoute(id: id)
            }
        }
        .sheet(isPresented: $choosing) {
            KindChooser { k in
                choosing = false
                recording = k
            }
            .presentationDetents([.medium, .large])
            .presentationCornerRadius(28)
        }
        .sheet(item: $recording) { k in
            NavigationStack {
                if k == .animal { NewAnimalForm(asOf: store.asOf) } else { EventForm(kind: k, asOf: store.asOf) }
            }
        }
    }

    private var header: some View {
        let total = store.today?.lists.reduce(0) { $0 + $1.total } ?? 0
        return VStack(alignment: .leading, spacing: 10) {
            Eyebrow(text: "\(t("Дата данных")) · \(Fmt.date(store.today?.asOf ?? store.asOf))")
            if store.today != nil {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Marked(text: Fmt.count(total, "задача", "задачи", "задач"), tone: .mint, font: Theme.display(22, .bold))
                    Text(t("на сегодня")).font(Theme.display(22, .semibold)).foregroundStyle(Theme.ink)
                }
            }
            HStack(spacing: 8) {
                SyncBadge()
                SavedAtLine(date: store.lastSync)
            }
        }
        .padding(.bottom, 2)
    }

    private var quickActions: some View {
        HStack(spacing: 10) {
            QuickAction(symbol: "qrcode.viewfinder", title: "Сканировать бирку", primary: store.kinds.isEmpty) { scanning = true }
            if !store.kinds.isEmpty {
                QuickAction(symbol: "plus", title: "Внести запись", primary: true) { choosing = true }
            }
        }
    }

    private var tip: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text(t("Как пользоваться")).font(Theme.display(17, .semibold))
                Spacer()
                Button(t("Понятно")) { withAnimation(Motion.spring) { tipDone = true } }
                    .font(.subheadline.weight(.semibold))
            }
            TipLine(symbol: "hand.tap", tone: .mint, text: "Нажмите на корову в списке — откроется её паспорт")
            TipLine(symbol: "qrcode.viewfinder", tone: .milk, text: "Сканируйте бирку или QR выписки — найдём животное и без сети")
            TipLine(symbol: "icloud.and.arrow.up", tone: .sage, text: "Записи сохраняются на телефоне и сами уходят на сервер, когда есть связь")
        }
        .padding(16)
        .card()
        .overlay(alignment: .bottomTrailing) {
            Rosette(color: Theme.gold.opacity(0.16)).frame(width: 96).offset(x: 30, y: 30).allowsHitTesting(false)
        }
        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
        .transition(.opacity.combined(with: .scale(scale: 0.95)))
    }

    private func tiles(_ today: Today, jump: @escaping (String) -> Void) -> some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
            ForEach(Array(today.lists.enumerated()), id: \.element.key) { i, l in
                Button { jump(l.key) } label: { TodayTile(list: l) }
                    .buttonStyle(.pressable)
                    .enter(i)
            }
        }
    }
}

struct TipLine: View {
    var symbol: String
    var tone: EdTone
    var text: String

    var body: some View {
        HStack(spacing: 12) {
            EdIcon(symbol: symbol, tone: tone, size: 34)
            Text(t(text)).font(.subheadline).foregroundStyle(Theme.ink).fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// Big rounded action under the header: scan / new record.
struct QuickAction: View {
    var symbol: String
    var title: String
    var primary = false
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                Image(systemName: symbol).font(.system(size: 17, weight: .semibold))
                Text(t(title)).font(.subheadline.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity, minHeight: 50)
            .foregroundStyle(primary ? .white : Theme.accentInk)
            .background(primary ? Theme.accent : Theme.accentSoft, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .buttonStyle(.pressable)
    }
}

/// Widget tile: icon, count, short name. The urgent milk list is solid red, as on the web.
struct TodayTile: View {
    var list: TodayList

    var body: some View {
        let m = TodayMeta.of(list.key, list.title)
        let urgent = list.key == "milk_withhold" && list.total > 0
        let done = list.total == 0
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                if urgent {
                    Image(systemName: m.symbol)
                        .font(.system(size: 16, weight: .bold))
                        .foregroundStyle(.white)
                        .frame(width: 34, height: 34)
                        .background(.white.opacity(0.2), in: Circle())
                } else {
                    EdIcon(symbol: m.symbol, tone: done ? .white : m.ed, size: 34)
                }
                Spacer()
                CountUp(list.total, font: Theme.display(28, .bold),
                        color: urgent ? .white : (done ? Theme.faint : Theme.ink))
            }
            Text(t(m.short))
                .font(.footnote.weight(.semibold))
                .foregroundStyle(urgent ? .white : (done ? Theme.faint : Theme.graphite))
                .lineLimit(2, reservesSpace: true)
                .multilineTextAlignment(.leading)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .card(radius: 18, fill: urgent ? Theme.danger : Theme.surface)
        .contentShape(RoundedRectangle(cornerRadius: 18))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(t(m.short)): \(list.total)")
        .accessibilityAddTraits(.isButton)
    }
}

struct TodaySection: View {
    var list: TodayList
    @State private var expanded = false

    var body: some View {
        let m = TodayMeta.of(list.key, list.title)
        let rows = expanded ? list.rows : Array(list.rows.prefix(5))
        Section {
            ForEach(Array(rows.enumerated()), id: \.element.animalId) { i, r in
                NavigationLink(value: PassportRoute(id: r.animalId)) {
                    TodayRowView(row: r, list: list)
                }
                .id(i == 0 ? list.key : "\(list.key)-\(r.animalId)")
            }
            if list.rows.count > 5 {
                Button {
                    withAnimation(Motion.spring) { expanded.toggle() }
                } label: {
                    HStack {
                        Text(expanded ? t("Свернуть") : "\(t("Показать все")) · \(Fmt.num(list.rows.count))")
                        Image(systemName: "chevron.down").rotationEffect(.degrees(expanded ? 180 : 0))
                    }
                    .font(.subheadline.weight(.semibold))
                    .frame(maxWidth: .infinity)
                }
            }
        } header: {
            HStack(spacing: 8) {
                Image(systemName: m.symbol).font(.caption.weight(.bold)).foregroundStyle(m.tone.fg)
                Text(t(list.title)).lineLimit(2)
                Spacer()
                Text(Fmt.num(list.total))
                    .monospacedDigit()
                    .padding(.horizontal, 8).padding(.vertical, 2)
                    .foregroundStyle(m.tone.fg)
                    .background(m.tone.bg, in: Capsule())
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(list.key == "milk_withhold" ? Theme.danger : Theme.ink)
            .textCase(nil)
        } footer: {
            if list.key == "milk_withhold" {
                Text(t("Срок посчитан при сохранении лечения: дата + курс + ожидание по молоку."))
            }
        }
    }
}

/// One animal in a work list: number, name · group, one line of what matters, the key value.
struct TodayRowView: View {
    var row: TodayRow
    var list: TodayList

    var body: some View {
        let x = Self.describe(list, row)
        HStack(spacing: 12) {
            Text(Fmt.inv(row.inv))
                .font(Theme.mono(17, .semibold))
                .foregroundStyle(x.danger ? Theme.danger : Theme.accentInk)
                .frame(minWidth: 50, alignment: .leading)
            VStack(alignment: .leading, spacing: 3) {
                Text([row.name, row.group].compactMap { $0 }.joined(separator: " · ").ifEmpty(t("без клички")))
                    .font(.body.weight(.medium))
                    .foregroundStyle(Theme.ink)
                    .lineLimit(1)
                if !x.sub.isEmpty {
                    Text(x.sub).font(.footnote).foregroundStyle(Theme.muted).lineLimit(2)
                }
            }
            Spacer(minLength: 6)
            if let v = x.value {
                Text(v)
                    .font(.subheadline.weight(.semibold))
                    .monospacedDigit()
                    .foregroundStyle(x.valueTone.map(\.fg) ?? Theme.ink)
                    .multilineTextAlignment(.trailing)
            }
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }

    struct Line { var sub: String; var value: String?; var valueTone: Tone?; var danger = false }

    /// One clear line per list kind — what the person needs to act on (web: TodayMobile.describe).
    static func describe(_ list: TodayList, _ r: TodayRow) -> Line {
        let c = r.cells
        func s(_ k: String) -> String? {
            switch c[k] {
            case .string(let v)?: return v.isEmpty ? nil : v
            case .number(let v)?: return Fmt.num(v, digits: v == v.rounded() ? 0 : 1)
            default: return nil
            }
        }
        func n(_ k: String) -> Int? { c[k]?.int }
        func dm(_ k: String) -> String { s(k).map { String(Fmt.date($0).prefix(5)) } ?? "—" }
        func inDays(_ left: Int?) -> (String, Tone?) {
            guard let left else { return ("—", nil) }
            if left < 0 { return ("−\(-left) \(t("дн."))", .warning) }
            if left == 0 { return (t("сегодня"), .accent) }
            return ("\(t("через")) \(left) \(t("дн."))", nil)
        }
        switch list.key {
        case "milk_withhold":
            return Line(sub: [s("drug"), s("diagnosis")?.lowercased()].compactMap { $0 }.joined(separator: " · "),
                        value: "\(t("до")) \(dm("until"))", valueTone: .danger, danger: true)
        case "dry_off":
            let (v, tone) = inDays(n("left"))
            return Line(sub: "\(t("запуск")) \(dm("dry_on")) · \(t("отёл")) \(dm("calving"))", value: v, valueTone: tone)
        case "preg_check":
            return Line(sub: ["\(t("осеменение")) \(dm("inseminated"))", s("bull")].compactMap { $0 }.joined(separator: " · "),
                        value: n("days").map { "\($0) \(t("дн."))" }, valueTone: [nil, .null, .bool(false)].contains(c["overdue"]) ? nil : .warning)
        case "calvings":
            let left = n("left")
            let v: (String, Tone?) = (left ?? 0) < 0 ? (t("перехаживает"), .warning) : inDays(left)
            return Line(sub: "\(t("ожидается")) \(Fmt.date(s("expected")))", value: v.0, valueTone: v.1)
        case "repeat_breeders":
            let parts = [s("last").map { "\(t("последнее УЗИ")) \(String(Fmt.date($0).prefix(5)))" },
                         n("dim").map { "\(Fmt.num($0)) \(t("дн. доения"))" }].compactMap { $0 }
            return Line(sub: parts.isEmpty ? t("неудачные осеменения подряд") : parts.joined(separator: " · "),
                        value: n("attempts").map { "\($0) \(t("неудач"))" }, valueTone: .warning)
        case "high_scc":
            return Line(sub: "\(t("сом. клетки")) \(s("prev") ?? "—") → \(s("last") ?? "—") \(t("тыс./мл"))", value: dm("date"))
        case "overdue_tests", "data_review":
            return Line(sub: t(s("what") ?? ""), value: nil)
        default:
            let sub = list.columns.compactMap { col -> String? in
                guard let v = c[col.key], v != .null else { return nil }
                return "\(t(col.title).lowercased()): \(cell(v))"
            }.joined(separator: " · ")
            return Line(sub: sub, value: nil)
        }
    }

    /// Server cell → text: ISO dates as 12.05.2026, numbers with the Russian separator.
    static func cell(_ v: JSONValue) -> String {
        switch v {
        case .number(let n): return Fmt.num(n, digits: n == n.rounded() ? 0 : 1)
        case .string(let s) where s.range(of: #"^\d{4}-\d{2}-\d{2}"#, options: .regularExpression) != nil:
            return Fmt.date(s)
        default: return t(v.display)
        }
    }
}

extension String {
    func ifEmpty(_ other: String) -> String { isEmpty ? other : self }
}

/// What to record: a grid of record kinds the person's role allows.
struct KindChooser: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    var onPick: (RecordKind) -> Void

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text(t("Записи сохраняются на телефоне и отправляются, когда появляется сеть"))
                        .font(.footnote).foregroundStyle(Theme.muted)
                    KindGrid(kinds: store.kinds, onPick: onPick)
                }
                .padding(16)
            }
            .background(Theme.bg)
            .navigationTitle(t("Новая запись"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(t("Закрыть")) { dismiss() } } }
        }
    }
}
