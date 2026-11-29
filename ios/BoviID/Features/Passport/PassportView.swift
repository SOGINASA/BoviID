import Charts
import SwiftUI

/// Animal passport. Shows the copy saved on the phone at once, then the server's answer.
struct PassportView: View {
    @Environment(AppStore.self) private var store
    var id: String

    @State private var detail: AnimalDetail?
    @State private var timeline: [TimelineEvent]?
    @State private var lactations: [Lactation]?
    @State private var error: APIError?
    @State private var loading = false
    @State private var savedAt: Date?
    @State private var recording: RecordKind?

    private var listItem: AnimalListItem? { store.animal(id) }

    var body: some View {
        List {
            if let d = detail {
                header(d)
                alarms(d)
                pending
                actions(d)
                facts(d)
                if let l = lactations?.max(by: { $0.number < $1.number }), l.tests.count > 1 {
                    Section("\(t("Лактация")) \(l.number) · \(t("контрольные дойки"))") { LactationChart(l: l) }
                }
                timelineSection
                if let gaps = d.gaps, !gaps.isEmpty {
                    Section(t("Пробелы в данных")) {
                        ForEach(gaps, id: \.code) { g in Flag(text: t(g.text), tone: .warning) }
                    }
                }
            } else if let a = listItem, a.pendingLocal == true {
                localHeader(a)
                pending
            } else if loading {
                Section {
                    VStack(alignment: .leading, spacing: 12) {
                        SkeletonBar(width: 120, height: 10)
                        SkeletonBar(width: 180, height: 34, radius: 10)
                        HStack { SkeletonBar(width: 70, height: 22, radius: 11); SkeletonBar(width: 90, height: 22, radius: 11) }
                    }
                    .padding(18).shimmer()
                }
                Section { ForEach(0..<5, id: \.self) { _ in SkeletonRow() } }
            } else if let error {
                Section {
                    EmptyCard(symbol: error.isNetwork ? "wifi.slash" : "exclamationmark.triangle",
                              title: error.isNetwork ? "Паспорт ещё не сохранён на телефоне" : error.message,
                              text: error.isNetwork ? "Подключитесь к сети, и он загрузится" : nil,
                              action: "Повторить") { Task { await load() } }
                }
            }
            if detail != nil, let savedAt, error != nil {
                Section { SavedAtLine(date: savedAt) }.listRowBackground(Color.clear)
            }
        }
        .listStyle(.insetGrouped)
        .farmBackground()
        .navigationTitle(detail.map { Fmt.inv($0.inv) } ?? listItem.map { Fmt.inv($0.inv) } ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .refreshable { await load() }
        .task { await load() }
        .sheet(item: $recording) { k in
            NavigationStack {
                EventForm(kind: k, asOf: store.asOf, preset: [detail.map(AnimalRef.init) ?? listItem.map(AnimalRef.init)].compactMap { $0 })
            }
        }
        .onChange(of: store.outbox) { _, _ in
            // a record for this animal reached the server: show the server's passport
            if let d = DiskCache.load(AnimalDetail.self, for: "animal-\(id)"), d != detail { detail = d }
            if let tl = DiskCache.load([TimelineEvent].self, for: "timeline-\(id)"), tl != timeline { timeline = tl }
        }
    }

    private func load() async {
        if detail == nil { detail = DiskCache.load(AnimalDetail.self, for: "animal-\(id)") }
        if timeline == nil { timeline = DiskCache.load([TimelineEvent].self, for: "timeline-\(id)") }
        if lactations == nil { lactations = DiskCache.load([Lactation].self, for: "lact-\(id)") }
        savedAt = DiskCache.savedAt("animal-\(id)")
        if listItem?.pendingLocal == true { return }
        loading = true
        defer { loading = false }
        do {
            detail = try await store.fetch("/animals/\(id)", key: "animal-\(id)")
            error = nil
            timeline = try? await store.fetch("/animals/\(id)/timeline", key: "timeline-\(id)")
            lactations = try? await store.fetch("/animals/\(id)/lactations", key: "lact-\(id)")
        } catch let e as APIError {
            error = e
        } catch {}
    }

    // MARK: sections

    @ViewBuilder private func header(_ d: AnimalDetail) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 12) {
                Eyebrow(text: d.inzh ?? t("нет ИНЖ"))
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(Fmt.inv(d.inv)).font(Theme.mono(40, .semibold)).foregroundStyle(Theme.ink)
                    if let n = d.name { Marked(text: n, tone: .mint, font: Theme.display(24, .semibold)) }
                }
                FlowTags {
                    Tag(t(Fmt.statusTitle[d.status] ?? d.status), d.status == "in_herd" ? .accent : .neutral)
                    if let g = d.state.group { Tag(g) }
                    if d.status == "in_herd" && d.state.phys != "young" {
                        PhysTag(phys: d.state.phys, days: d.state.repro?.state == "pregnant" ? d.state.repro?.days : nil)
                    }
                    if d.state.lactationNo > 0 {
                        Tag("\(t("Лактация")) \(d.state.lactationNo)"
                            + (d.state.dim != nil && d.state.phys != "dry" ? " · \(Fmt.num(d.state.dim)) \(t("дн."))" : ""))
                    }
                }
                OrnamentBand(color: Theme.gold.opacity(0.5), height: 10)
            }
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(alignment: .topTrailing) {
                Rosette(color: Theme.gold.opacity(0.18)).frame(width: 130).offset(x: 36, y: -36)
            }
            .card()
            .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
            .enter(0)
        }
        .listRowBackground(Color.clear)
        .listRowSeparator(.hidden)
        .listRowInsets(EdgeInsets())
    }

    @ViewBuilder private func localHeader(_ a: AnimalListItem) -> some View {
        Section {
            VStack(alignment: .leading, spacing: 8) {
                Text(Fmt.inv(a.inv)).font(Theme.mono(34, .semibold))
                HStack { Tag(t("ожидает отправки"), .info); if let g = a.group { Tag(g) } }
                Text(t("Животное добавлено на телефоне. Паспорт появится после отправки на сервер."))
                    .font(.footnote).foregroundStyle(Theme.muted)
            }
        }
        .listRowBackground(Color.clear)
        .listRowSeparator(.hidden)
    }

    @ViewBuilder private func alarms(_ d: AnimalDetail) -> some View {
        let list = d.alarms ?? []
        if !list.isEmpty || d.state.milkWithhold != nil {
            Section {
                if let m = d.state.milkWithhold {
                    AlarmRow(title: "\(t("Молоко не сдавать до")) \(Fmt.date(m.until))",
                             sub: [m.drug, m.diagnosis].compactMap { $0 }.joined(separator: " · "))
                }
                ForEach(list, id: \.code) { a in
                    if a.code != "milk_withhold" { AlarmRow(title: t(a.text), sub: Fmt.date(a.date)) }
                }
            }
            .listRowBackground(Theme.dangerSoft)
        }
    }

    @ViewBuilder private var pending: some View {
        let items = store.records(for: id)
        if !items.isEmpty {
            Section(t("Записи с телефона")) {
                ForEach(items) { OutboxRow(item: $0, showAnimal: false) }
            }
        }
    }

    @ViewBuilder private func actions(_ d: AnimalDetail) -> some View {
        let kinds = store.kinds.filter { $0 != .animal }
        if d.status == "in_herd" && !kinds.isEmpty {
            Section {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 10) {
                        ForEach(Array(kinds.enumerated()), id: \.element) { i, k in
                            Button { recording = k } label: {
                                VStack(spacing: 8) {
                                    EdIcon(symbol: k.symbol, tone: k.ed, size: 44)
                                    Text(t(k.short)).font(.caption.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1)
                                }
                                .frame(width: 84, height: 92)
                                .card(radius: 18)
                            }
                            .buttonStyle(.pressable)
                            .enter(i + 1)
                        }
                    }
                    .padding(.horizontal, 2)
                    .padding(.vertical, 4)
                }
                .scrollClipDisabled()
            } header: {
                Text(t("Внести")).textCase(nil)
            }
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)
            .listRowInsets(EdgeInsets())
        }
    }

    @ViewBuilder private func facts(_ d: AnimalDetail) -> some View {
        Section {
            Fact(k: "ИНЖ", v: d.inzh ?? t("нет ИНЖ"), mono: true, warn: d.inzh == nil)
            Fact(k: "Пол и порода", v: [Fmt.sex(d.sex, adult: d.state.lactationNo > 0), d.breed].compactMap { $0 }.joined(separator: " · "))
            Fact(k: "Возраст", v: Fmt.age(d.birthDate, at: d.disposal?.date ?? store.asOf)
                 + (d.birthDate != nil ? " · \(Fmt.date(d.birthDate))" : ""))
            Fact(k: "Происхождение", v: [t(Fmt.originTitle[d.origin] ?? d.origin), d.originCountry].compactMap { $0 }.joined(separator: ", "))
            if let r = d.state.repro {
                Fact(k: "Воспроизводство", v: reproText(r))
            }
            if let m = d.state.lastMilk {
                Fact(k: "Последний контроль", v: "\(Fmt.num(m.kg, digits: 1)) \(t("кг")) · \(Fmt.date(m.date))"
                     + (m.sccK != nil ? " · \(t("сом. клетки")) \(Fmt.num(m.sccK))" : ""))
            }
            if let dam = d.pedigree?.dam?.label { Fact(k: "Мать", v: dam) }
            if let sire = d.pedigree?.sire?.label { Fact(k: "Отец", v: sire) }
            if let o = d.offspringCount, o > 0 { Fact(k: "Потомство", v: Fmt.count(o, "голова", "головы", "голов")) }
            if let disp = d.disposal {
                Fact(k: "Выбытие", v: [Fmt.date(disp.date), t(Fmt.disposalTitle.first { $0.0 == disp.kind }?.1 ?? disp.kind), disp.reason]
                    .compactMap { $0 }.joined(separator: " · "))
            }
        }
    }

    private func reproText(_ r: ReproState) -> String {
        switch r.state {
        case "pregnant":
            return [t("стельная"), r.days.map { "\($0) \(t("дн."))" },
                    r.expectedCalving.map { "\(t("отёл")) \(Fmt.date($0))" }].compactMap { $0 }.joined(separator: " · ")
        case "inseminated":
            return [t("осеменена"), r.since.map { Fmt.date($0) }, r.attempts.map { "\(t("попытка")) \($0)" }]
                .compactMap { $0 }.joined(separator: " · ")
        default:
            return [t("яловая"), r.attempts.map { "\(t("попыток")) \($0)" }].compactMap { $0 }.joined(separator: " · ")
        }
    }

    @ViewBuilder private var timelineSection: some View {
        Section(t("История")) {
            if let tl = timeline {
                if tl.isEmpty { EmptyLine(text: "Событий пока нет") }
                let shown = Array(tl.prefix(60))
                ForEach(Array(shown.enumerated()), id: \.element.id) { i, e in
                    TimelineRow(e: e, first: i == 0, last: i == shown.count - 1)
                        .listRowSeparator(.hidden)
                        .listRowInsets(EdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16))
                }
            } else {
                EmptyLine(text: "История загрузится при подключении")
            }
        }
    }
}

struct Fact: View {
    var k: String
    var v: String
    var mono = false
    var warn = false

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 16) {
            Text(t(k)).foregroundStyle(Theme.muted)
            Spacer(minLength: 8)
            Text(v)
                .font(mono ? Theme.mono(16) : .body)
                .foregroundStyle(warn ? Theme.warning : Theme.ink)
                .multilineTextAlignment(.trailing)
        }
        .accessibilityElement(children: .combine)
    }
}

struct AlarmRow: View {
    var title: String
    var sub: String

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "exclamationmark.octagon.fill").foregroundStyle(Theme.danger)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.body.weight(.semibold)).foregroundStyle(Theme.danger)
                if !sub.isEmpty { Text(sub).font(.footnote).foregroundStyle(Theme.ink) }
            }
        }
    }
}

struct TimelineRow: View {
    var e: TimelineEvent
    var first = false
    var last = false

    private var tone: Tone {
        switch e.tone {
        case "danger": return .danger
        case "warning": return .warning
        case "ok": return .ok
        default: return .accent
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            // the rail: a line through every event, a dot on each
            ZStack(alignment: .top) {
                Rectangle()
                    .fill(Theme.border)
                    .frame(width: 2)
                    .padding(.top, first ? 16 : 0)
                    .frame(maxHeight: last ? 16 : .infinity, alignment: .top)
                Circle()
                    .fill(tone.fg)
                    .frame(width: 11, height: 11)
                    .overlay(Circle().stroke(Theme.surface, lineWidth: 2.5))
                    .padding(.top, 11)
            }
            .frame(width: 14)
            .frame(maxHeight: .infinity, alignment: .top)
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline) {
                    Text(t(e.title)).font(.body.weight(.semibold)).foregroundStyle(Theme.ink)
                    Spacer(minLength: 8)
                    Text(Fmt.date(e.date)).font(Theme.mono(13)).foregroundStyle(Theme.muted)
                }
                if !e.summary.isEmpty { Text(t(e.summary)).font(.footnote).foregroundStyle(Theme.muted) }
                if let a = e.actor { Text(a).font(.caption).foregroundStyle(Theme.faint) }
            }
            .padding(.vertical, 8)
        }
        .accessibilityElement(children: .combine)
    }
}

/// Tags that wrap onto the next line instead of scrolling sideways.
struct FlowTags: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, widest: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > 0 && x + s.width > width { y += row + spacing; x = 0; row = 0 }
            x += s.width + spacing
            row = max(row, s.height)
            widest = max(widest, x - spacing)
        }
        return CGSize(width: min(widest, width), height: y + row)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX, y = bounds.minY, row: CGFloat = 0
        for v in subviews {
            let s = v.sizeThatFits(.unspecified)
            if x > bounds.minX && x + s.width > bounds.maxX { y += row + spacing; x = bounds.minX; row = 0 }
            v.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(s))
            x += s.width + spacing
            row = max(row, s.height)
        }
    }
}

struct LactationChart: View {
    var l: Lactation
    @State private var shown = false

    var body: some View {
        let pts = l.tests.filter { $0.milkKg != nil }
        VStack(alignment: .leading, spacing: 6) {
            Text([l.yield305.map { "\(t("за 305 дней")) \(Fmt.num($0)) \(t("кг"))" },
                  l.peakKg.map { "\(t("пик")) \(Fmt.num($0, digits: 1)) \(t("кг"))" }]
                .compactMap { $0 }.joined(separator: " · "))
                .font(.footnote).foregroundStyle(Theme.muted)
            Chart(pts, id: \.date) { p in
                LineMark(x: .value(t("дни доения"), p.dim), y: .value(t("кг"), shown ? p.milkKg ?? 0 : 0))
                    .foregroundStyle(Theme.accent)
                    .lineStyle(StrokeStyle(lineWidth: 2))
                PointMark(x: .value(t("дни доения"), p.dim), y: .value(t("кг"), shown ? p.milkKg ?? 0 : 0))
                    .foregroundStyle(Theme.accent)
                    .symbolSize(20)
            }
            .chartXAxisLabel(t("дни доения"), alignment: .trailing)
            .chartYAxis {
                AxisMarks(position: .leading) { _ in
                    AxisGridLine().foregroundStyle(Theme.border.opacity(0.7))
                    AxisValueLabel().font(.caption2).foregroundStyle(Theme.faint)
                }
            }
            .chartYScale(domain: 0...((pts.compactMap(\.milkKg).max() ?? 1) * 1.1))
            .frame(height: 170)
            .onAppear { withAnimation(.spring(response: 0.8, dampingFraction: 0.85).delay(0.1)) { shown = true } }
        }
        .padding(.vertical, 6)
    }
}
