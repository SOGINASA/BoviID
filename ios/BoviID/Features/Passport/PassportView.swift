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
    @State private var picking = false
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
                Section { ForEach(0..<5, id: \.self) { _ in SkeletonRow() } }
            } else if let error {
                Section {
                    Text(error.isNetwork ? t("Паспорт ещё не сохранён на телефоне, а сети нет.") : t(error.message))
                        .foregroundStyle(Theme.muted)
                    Button(t("Повторить")) { Task { await load() } }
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
        .confirmationDialog(t("Событие"), isPresented: $picking, titleVisibility: .visible) {
            ForEach(store.kinds.filter { $0 != .animal }) { k in
                Button(t(k.title), role: k == .disposal ? .destructive : nil) { recording = k }
            }
        }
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
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(Fmt.inv(d.inv)).font(Theme.mono(34, .semibold)).foregroundStyle(Theme.ink)
                    Text(d.name ?? "").font(Theme.display(22)).foregroundStyle(Theme.muted)
                }
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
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
                }
                OrnamentBand(color: Theme.gold.opacity(0.45), height: 9)
            }
            .padding(.vertical, 4)
        }
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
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
                Button { picking = true } label: {
                    Label(t("Событие"), systemImage: "plus")
                        .font(.headline)
                        .frame(maxWidth: .infinity, minHeight: 50)
                }
                .buttonStyle(.borderedProminent)
                .buttonBorderShape(.roundedRectangle(radius: 12))
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            }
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
                ForEach(tl.prefix(60)) { e in TimelineRow(e: e) }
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

    private var tone: Tone {
        switch e.tone {
        case "danger": return .danger
        case "warning": return .warning
        case "ok": return .ok
        default: return .neutral
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Text(Fmt.date(e.date))
                .font(Theme.mono(13))
                .foregroundStyle(Theme.muted)
                .frame(width: 92, alignment: .leading)
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    if tone != .neutral { Circle().fill(tone.fg).frame(width: 7, height: 7) }
                    Text(t(e.title)).font(.body.weight(.medium))
                }
                if !e.summary.isEmpty { Text(t(e.summary)).font(.footnote).foregroundStyle(Theme.muted) }
                if let a = e.actor { Text(a).font(.caption).foregroundStyle(Theme.faint) }
            }
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }
}

struct LactationChart: View {
    var l: Lactation

    var body: some View {
        let pts = l.tests.filter { $0.milkKg != nil }
        VStack(alignment: .leading, spacing: 6) {
            Text([l.yield305.map { "\(t("за 305 дней")) \(Fmt.num($0)) \(t("кг"))" },
                  l.peakKg.map { "\(t("пик")) \(Fmt.num($0, digits: 1)) \(t("кг"))" }]
                .compactMap { $0 }.joined(separator: " · "))
                .font(.footnote).foregroundStyle(Theme.muted)
            Chart(pts, id: \.date) { p in
                LineMark(x: .value(t("дни доения"), p.dim), y: .value(t("кг"), p.milkKg ?? 0))
                    .foregroundStyle(Theme.accent)
                    .lineStyle(StrokeStyle(lineWidth: 2))
                PointMark(x: .value(t("дни доения"), p.dim), y: .value(t("кг"), p.milkKg ?? 0))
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
            .frame(height: 170)
        }
        .padding(.vertical, 6)
    }
}
