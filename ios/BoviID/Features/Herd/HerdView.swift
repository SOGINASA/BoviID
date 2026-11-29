import Charts
import SwiftUI

/// Herd picture (GET /herd/summary): head count, milk by month, groups, disposal reasons.
/// Archived animals are not counted — the server counts in-herd animals only.
struct HerdView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        List {
            Section {
                HStack {
                    SyncBadge()
                    Spacer()
                    SavedAtLine(date: DiskCache.savedAt("herd"))
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
            }
            if let h = store.herd {
                Section { totals(h.totals) }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets())
                if !h.monthlyMilk.isEmpty {
                    Section(t("Средний удой на корову, кг")) { MilkChart(points: h.monthlyMilk) }
                }
                Section(t("Группы")) {
                    ForEach(h.groups, id: \.name) { g in
                        NavigationLink(value: GroupRoute(name: g.name)) { GroupRow(g: g) }
                    }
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
                Section {
                    if store.syncing { ForEach(0..<4, id: \.self) { _ in SkeletonRow() } }
                    else { EmptyLine(text: "Картина стада появится после первой синхронизации") }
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
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
            StatTile(title: "В стаде", value: Fmt.num(t0.inHerd), tone: .accent)
            StatTile(title: "Дойных", value: Fmt.num(t0.lactating), tone: .accent)
            if let avg = t0.avgMilkLastTest {
                StatTile(title: "Удой на корову, кг", value: Fmt.num(avg, digits: 1),
                         sub: t0.lastTestMonth.map { "\(t("контроль")) \($0)" }, tone: .gold)
            }
            StatTile(title: "Молоко не сдавать", value: Fmt.num(t0.milkWithhold), tone: t0.milkWithhold > 0 ? .danger : .neutral)
            StatTile(title: "Тревоги", value: Fmt.num(t0.alarms), tone: t0.alarms > 0 ? .danger : .neutral)
            StatTile(title: "С пробелами в данных", value: Fmt.num(t0.withGaps), tone: t0.withGaps > 0 ? .warning : .neutral)
        }
    }
}

struct GroupRoute: Hashable { var name: String }

struct StatTile: View {
    var title: String
    var value: String
    var sub: String?
    var tone: Tone

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(t(title)).font(.footnote).foregroundStyle(Theme.muted).lineLimit(2, reservesSpace: true)
            Text(value)
                .font(Theme.display(28, .semibold))
                .monospacedDigit()
                .foregroundStyle(tone == .neutral || tone == .accent || tone == .gold ? Theme.ink : tone.fg)
            if let sub { Text(sub).font(.caption).foregroundStyle(Theme.faint) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 16))
        .overlay(alignment: .topTrailing) {
            Circle().fill(tone == .neutral ? Theme.border : tone.fg).frame(width: 7, height: 7).padding(12)
        }
        .accessibilityElement(children: .combine)
    }
}

struct GroupRow: View {
    var g: HerdGroupRow

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(g.name).font(.body.weight(.medium))
                Spacer()
                Text(Fmt.num(g.total)).font(.body.weight(.semibold)).monospacedDigit()
            }
            HStack(spacing: 12) {
                if g.pregnant > 0 { Flag(text: "\(t("стельных")) \(g.pregnant)", tone: .ok) }
                if g.onTreatment > 0 { Flag(text: "\(t("на лечении")) \(g.onTreatment)", tone: .danger) }
                if g.withGaps > 0 { Flag(text: "\(t("пробелы")) \(g.withGaps)", tone: .warning) }
            }
        }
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

    var body: some View {
        Chart(items, id: \.reason) { r in
            BarMark(x: .value("count", r.count), y: .value("reason", t(r.reason)))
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
        .padding(.vertical, 6)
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
