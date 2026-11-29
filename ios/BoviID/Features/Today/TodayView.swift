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

/// Work lists for today (GET /today): milk withhold, dry-off, pregnancy checks, calvings…
struct TodayView: View {
    @Environment(AppStore.self) private var store
    @State private var scanning = false
    @State private var scanned: PassportRoute?

    var body: some View {
        List {
            Section {
                HStack {
                    SyncBadge()
                    Spacer()
                    SavedAtLine(date: store.lastSync)
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
            }
            if let today = store.today {
                ForEach(today.lists.filter { !$0.rows.isEmpty || $0.total > 0 }) { list in
                    TodaySection(list: list)
                }
                let empty = today.lists.filter { $0.rows.isEmpty && $0.total == 0 }
                if !empty.isEmpty {
                    Section(t("Сегодня пусто")) {
                        ForEach(empty) { l in
                            Text(t(l.title)).foregroundStyle(Theme.muted)
                        }
                    }
                }
            } else if store.syncing {
                Section { ForEach(0..<4, id: \.self) { _ in SkeletonRow() } }
            } else {
                Section {
                    EmptyLine(text: "Списки появятся после первой синхронизации")
                    Button(t("Синхронизировать")) { Task { await store.sync() } }
                }
            }
        }
        .listStyle(.insetGrouped)
        .farmBackground()
        .navigationTitle(t("Сегодня"))
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { scanning = true } label: { Image(systemName: "qrcode.viewfinder") }
                    .accessibilityLabel(t("Сканировать бирку"))
            }
        }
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
    }
}

struct TodaySection: View {
    var list: TodayList
    @State private var expanded = false

    private var tone: Tone {
        switch list.key {
        case "milk_withhold": return .danger
        case "repeat_breeders", "high_scc", "overdue_tests", "data_review": return .warning
        case "calvings", "preg_check": return .ok
        default: return .accent
        }
    }

    var body: some View {
        let rows = expanded ? list.rows : Array(list.rows.prefix(6))
        Section {
            ForEach(rows, id: \.animalId) { r in
                NavigationLink(value: PassportRoute(id: r.animalId)) {
                    TodayRowView(row: r, columns: list.columns)
                }
            }
            if list.rows.count > 6 {
                Button(expanded ? t("Свернуть") : "\(t("Показать все")) · \(list.rows.count)") {
                    withAnimation(.snappy) { expanded.toggle() }
                }
            }
        } header: {
            HStack(spacing: 8) {
                Circle().fill(tone.fg).frame(width: 8, height: 8)
                Text(t(list.title))
                Spacer()
                Text(Fmt.num(list.total)).monospacedDigit()
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(Theme.ink)
            .textCase(nil)
        }
    }
}

struct TodayRowView: View {
    var row: TodayRow
    var columns: [TodayColumn]

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(Fmt.inv(row.inv)).font(Theme.mono(17, .semibold)).foregroundStyle(Theme.ink)
                if let n = row.name { Text(n).foregroundStyle(Theme.ink) }
                Spacer()
                if let g = row.group { Text(g).font(.footnote).foregroundStyle(Theme.muted).lineLimit(1) }
            }
            let cells = columns.filter { !["inv", "name", "group"].contains($0.key) }
                .compactMap { c -> String? in
                    guard let v = row.cells[c.key], v != .null else { return nil }
                    return "\(t(c.title)): \(Self.cell(v))"
                }
            if !cells.isEmpty {
                Text(cells.joined(separator: " · "))
                    .font(.footnote)
                    .foregroundStyle(Theme.muted)
                    .lineLimit(2)
            }
        }
        .padding(.vertical, 2)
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

struct SkeletonRow: View {
    @State private var on = false
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            RoundedRectangle(cornerRadius: 4).fill(Theme.sunken).frame(width: 140, height: 14)
            RoundedRectangle(cornerRadius: 4).fill(Theme.sunken).frame(width: 220, height: 10)
        }
        .opacity(on ? 0.5 : 1)
        .animation(.easeInOut(duration: 0.9).repeatForever(), value: on)
        .onAppear { on = true }
        .accessibilityHidden(true)
    }
}
