import Charts
import SwiftUI

/// Herd picture (GET /herd/summary): head count, milk by month, groups, disposal reasons.
/// Archived animals are not counted — the server counts in-herd animals only.
struct HerdView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 10) {
                    Eyebrow(text: "\(t("Картина стада")) · \(Fmt.date(store.asOf))")
                    if let h = store.herd {
                        HStack(alignment: .firstTextBaseline, spacing: 6) {
                            Marked(text: Fmt.count(h.totals.inHerd, "голова", "головы", "голов"), tone: .mint, font: Theme.display(22, .bold))
                            Text(t("в стаде")).font(Theme.display(22, .semibold)).foregroundStyle(Theme.ink)
                        }
                    }
                    HStack(spacing: 8) {
                        SyncBadge()
                        SavedAtLine(date: DiskCache.savedAt("herd"))
                    }
                }
            }
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)
            .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 4, trailing: 4))
            if let h = store.herd {
                Section { totals(h.totals) }
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                    .listRowInsets(EdgeInsets())
                if !h.monthlyMilk.isEmpty {
                    Section(t("Средний удой на корову, кг")) { MilkChart(points: h.monthlyMilk) }
                }
                Section {
                    let most = max(1, h.groups.map(\.total).max() ?? 1)
                    ForEach(Array(h.groups.enumerated()), id: \.element.name) { i, g in
                        NavigationLink(value: GroupRoute(name: g.name)) { GroupRow(g: g, share: Double(g.total) / Double(most)) }
                            .enter(i)
                    }
                } header: {
                    Text(t("Группы"))
                } footer: {
                    Text(t("Нажмите на группу, чтобы увидеть её животных"))
                }
                if !h.disposalReasons.isEmpty {
                    Section {
                        ReasonsChart(items: Array(h.disposalReasons.prefix(8)))
                    } header: {
                        Text(t("Причины выбытия"))
                    } footer: {
                        Text(t("Сколько голов выбыло по каждой причине за всю историю фермы"))
                    }
                }
            } else {
                if store.syncing {
                    Section { SkeletonTiles(count: 6) }.listRowBackground(Color.clear).listRowInsets(EdgeInsets())
                    Section { ForEach(0..<4, id: \.self) { _ in SkeletonRow() } }
                } else {
                    Section {
                        EmptyCard(symbol: "chart.bar.xaxis", title: "Картины стада пока нет",
                                  text: "Она появится после первой синхронизации", action: "Синхронизировать") {
                            Task { await store.sync() }
                        }
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .farmBackground()
        .navigationTitle(t("Стадо"))
        .refreshable { await store.sync() }
        .passportDestination()
        .navigationDestination(for: GroupRoute.self) { GroupAnimalsView(name: $0.name) }
    }

    private func totals(_ t0: HerdTotals) -> some View {
        var tiles: [StatTile] = [
            StatTile(title: "В стаде", value: Double(t0.inHerd), symbol: "square.grid.2x2", ed: .mint, tone: .neutral),
            StatTile(title: "Дойных", value: Double(t0.lactating), symbol: "drop", ed: .mint, tone: .neutral),
        ]
        if let avg = t0.avgMilkLastTest {
            tiles.append(StatTile(title: "Удой на корову, кг", value: avg, digits: 1, symbol: "chart.line.uptrend.xyaxis",
                                  sub: t0.lastTestMonth.map { "\(t("контроль")) \($0)" }, ed: .milk, tone: .neutral))
        }
        tiles += [
            StatTile(title: "Молоко не сдавать", value: Double(t0.milkWithhold), symbol: "drop.triangle", ed: .peach,
                     tone: t0.milkWithhold > 0 ? .danger : .neutral),
            StatTile(title: "Тревоги", value: Double(t0.alarms), symbol: "bell", ed: .peach, tone: t0.alarms > 0 ? .danger : .neutral),
            StatTile(title: "С пробелами в данных", value: Double(t0.withGaps), symbol: "questionmark.square.dashed", ed: .sage,
                     tone: t0.withGaps > 0 ? .warning : .neutral),
        ]
        let paired = tiles.count % 2 == 0 ? tiles : Array(tiles.dropLast())
        return VStack(spacing: 12) {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
                ForEach(Array(paired.enumerated()), id: \.offset) { i, tile in tile.enter(i) }
            }
            // an odd last tile takes the full width instead of leaving a hole
            if tiles.count % 2 == 1, let last = tiles.last { last.enter(paired.count) }
        }
    }
}

struct GroupRoute: Hashable { var name: String }

struct StatTile: View {
    var title: String
    var value: Double
    var digits = 0
    var symbol: String
    var sub: String?
    var ed: EdTone
    var tone: Tone

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top) {
                EdIcon(symbol: symbol, tone: ed, size: 34)
                Spacer()
                if tone != .neutral { Circle().fill(tone.fg).frame(width: 8, height: 8).padding(.top, 4) }
            }
            CountUp(value, digits: digits, font: Theme.display(28, .bold), color: tone == .neutral ? Theme.ink : tone.fg)
            VStack(alignment: .leading, spacing: 2) {
                Text(t(title)).font(.footnote.weight(.semibold)).foregroundStyle(Theme.graphite).lineLimit(2, reservesSpace: true)
                if let sub { Text(sub).font(.caption).foregroundStyle(Theme.faint) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .card(radius: 18)
        .accessibilityElement(children: .combine)
    }
}

struct GroupRow: View {
    var g: HerdGroupRow
    var share: Double
    @State private var shown = false

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            HStack {
                Text(g.name).font(.body.weight(.medium))
                Spacer()
                Text(Fmt.num(g.total)).font(.body.weight(.semibold)).monospacedDigit()
            }
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.sunken)
                    Capsule().fill(Theme.accent.opacity(0.75))
                        .frame(width: max(6, geo.size.width * (shown ? share : 0)))
                }
            }
            .frame(height: 6)
            .onAppear { withAnimation(.easeOut(duration: 0.8).delay(0.15)) { shown = true } }
            HStack(spacing: 12) {
                if g.pregnant > 0 { Flag(text: "\(t("стельных")) \(g.pregnant)", tone: .ok) }
                if g.onTreatment > 0 { Flag(text: "\(t("на лечении")) \(g.onTreatment)", tone: .danger) }
                if g.withGaps > 0 { Flag(text: "\(t("пробелы")) \(g.withGaps)", tone: .warning) }
            }
        }
        .padding(.vertical, 3)
        .accessibilityElement(children: .combine)
    }
}

struct MilkChart: View {
    var points: [MonthlyMilk]
    @State private var selected: String?

    var body: some View {
        let shown = Array(points.suffix(18))
        VStack(alignment: .leading, spacing: 8) {
            if let s = selected, let p = shown.first(where: { $0.month == s }) {
                Text("\(p.month): \(Fmt.num(p.avgKg, digits: 1)) \(t("кг")) · \(Fmt.count(p.n, "корова", "коровы", "коров"))")
                    .font(.footnote.weight(.medium)).foregroundStyle(Theme.ink)
            } else if let last = shown.last {
                Text("\(t("Последний контроль")) \(last.month): \(Fmt.num(last.avgKg, digits: 1)) \(t("кг"))")
                    .font(.footnote).foregroundStyle(Theme.muted)
            }
            Chart(shown, id: \.month) { p in
                LineMark(x: .value("month", p.month), y: .value("kg", p.avgKg))
                    .foregroundStyle(Theme.accent)
                    .lineStyle(StrokeStyle(lineWidth: 2))
                    .interpolationMethod(.monotone)
                PointMark(x: .value("month", p.month), y: .value("kg", p.avgKg))
                    .foregroundStyle(Theme.accent)
                    .symbolSize(selected == p.month ? 80 : 18)
                if selected == p.month {
                    RuleMark(x: .value("month", p.month)).foregroundStyle(Theme.border)
                }
            }
            .chartXSelection(value: $selected)
            .chartXAxis {
                AxisMarks(values: shown.enumerated().compactMap { $0.offset % 4 == 0 ? $0.element.month : nil }) { _ in
                    AxisValueLabel().font(.caption2).foregroundStyle(Theme.faint)
                }
            }
            .chartYAxis {
                AxisMarks(position: .leading) { _ in
                    AxisGridLine().foregroundStyle(Theme.border.opacity(0.7))
                    AxisValueLabel().font(.caption2).foregroundStyle(Theme.faint)
                }
            }
            .frame(height: 190)
            .accessibilityLabel(t("Средний удой на корову по месяцам"))
        }
        .padding(.vertical, 6)
    }
}

struct ReasonsChart: View {
    var items: [ReasonCount]
    @State private var shown = false

    var body: some View {
        Chart(items, id: \.reason) { r in
            BarMark(x: .value("count", shown ? r.count : 0), y: .value("reason", t(r.reason)))
                .foregroundStyle(Theme.accent)
                .clipShape(UnevenRoundedRectangle(bottomTrailingRadius: 4, topTrailingRadius: 4))
                .annotation(position: .trailing, alignment: .leading) {
                    Text(Fmt.num(r.count)).font(.caption2).monospacedDigit().foregroundStyle(Theme.muted)
                }
        }
        .chartXAxis(.hidden)
        .chartYAxis {
            AxisMarks { _ in AxisValueLabel().font(.caption).foregroundStyle(Theme.ink) }
        }
        .frame(height: CGFloat(items.count) * 34 + 10)
        .chartXScale(domain: 0...(Double(items.map(\.count).max() ?? 1) * 1.15))
        .padding(.vertical, 6)
        .onAppear { withAnimation(.easeOut(duration: 0.8).delay(0.1)) { shown = true } }
    }
}

/// Animals of one group, from the phone's copy of the register.
struct GroupAnimalsView: View {
    @Environment(AppStore.self) private var store
    var name: String

    var body: some View {
        let items = store.animals.filter { $0.group == name && $0.status == "in_herd" }.sorted { ($0.inv ?? 0) < ($1.inv ?? 0) }
        List {
            Section {
                ForEach(items) { a in NavigationLink(value: PassportRoute(id: a.id)) { AnimalRow(a: a) } }
            } footer: { Text(Fmt.count(items.count, "животное", "животных", "животных")) }
        }
        .listStyle(.insetGrouped)
        .farmBackground()
        .navigationTitle(name)
        .navigationBarTitleDisplayMode(.inline)
    }
}
