import SwiftUI

/// The herd register from the phone's copy: search by number, ИНЖ or name works offline.
struct AnimalsView: View {
    @Environment(AppStore.self) private var store
    @State private var query = ""
    @State private var archive = false
    @State private var group: String?
    @State private var scanning = false
    @State private var scanned: PassportRoute?
    @State private var adding = false

    private var items: [AnimalListItem] {
        store.search(query)
            .filter { archive ? $0.status != "in_herd" : $0.status == "in_herd" }
            .filter { group == nil || $0.group == group }
    }

    private var groups: [String] {
        Array(Set(store.animals.filter { $0.status == "in_herd" }.compactMap(\.group))).sorted()
    }

    var body: some View {
        let shown = items
        List {
            Section {
                Picker("", selection: $archive) {
                    Text(t("В стаде")).tag(false)
                    Text(t("Архив")).tag(true)
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 0, leading: 0, bottom: 4, trailing: 0))
            } footer: {
                Text(archive
                     ? t("Выбывшие животные хранятся в архиве и не входят в статистику")
                     : Fmt.count(shown.count, "животное", "животных", "животных"))
            }
            if store.animals.isEmpty {
                Section {
                    if store.syncing { ForEach(0..<6, id: \.self) { _ in SkeletonRow() } }
                    else { EmptyLine(text: "Реестр появится после первой синхронизации") }
                }
            } else if shown.isEmpty {
                Section { EmptyLine(text: query.isEmpty ? "В этой группе никого" : "Ничего не найдено") }
            } else {
                Section {
                    ForEach(shown.prefix(400)) { a in
                        NavigationLink(value: PassportRoute(id: a.id)) { AnimalRow(a: a) }
                    }
                    if shown.count > 400 {
                        Text(t("Уточните поиск, чтобы увидеть остальных"))
                            .font(.footnote).foregroundStyle(Theme.muted)
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
        .farmBackground()
        .navigationTitle(t("Животные"))
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always),
                    prompt: t("Инв. №, ИНЖ или кличка"))
        .keyboardType(.default)
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Menu {
                    Picker(t("Группа"), selection: $group) {
                        Text(t("Все группы")).tag(String?.none)
                        ForEach(groups, id: \.self) { Text($0).tag(String?.some($0)) }
                    }
                } label: {
                    Image(systemName: group == nil ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill")
                }
                .accessibilityLabel(t("Группа"))
                Button { scanning = true } label: { Image(systemName: "qrcode.viewfinder") }
                    .accessibilityLabel(t("Сканировать бирку"))
                if store.can("registry:write") {
                    Button { adding = true } label: { Image(systemName: "plus") }
                        .accessibilityLabel(t("Новое животное"))
                }
            }
        }
        .refreshable { await store.sync() }
        .passportDestination()
        .navigationDestination(item: $scanned) { PassportView(id: $0.id) }
        .sheet(isPresented: $scanning) {
            ScannerView { id in
                scanning = false
                scanned = PassportRoute(id: id)
            }
        }
        .sheet(isPresented: $adding) { NavigationStack { NewAnimalForm(asOf: store.asOf) } }
    }
}

struct AnimalRow: View {
    var a: AnimalListItem

    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(Fmt.inv(a.inv)).font(Theme.mono(17, .semibold)).foregroundStyle(Theme.ink)
                Text(a.name ?? t("без клички"))
                    .foregroundStyle(a.name == nil ? Theme.faint : Theme.ink)
                    .lineLimit(1)
                Spacer(minLength: 4)
                if a.status == "in_herd" {
                    if a.phys != "young" { PhysTag(phys: a.phys, days: a.phys == "pregnant" ? a.reproDays : nil) }
                } else {
                    Tag(t(Fmt.statusTitle[a.status] ?? a.status))
                }
            }
            HStack(spacing: 8) {
                Text([a.group, a.lactationNo.flatMap { $0 > 0 ? "\(t("лакт.")) \($0)" : nil },
                      a.lastMilkKg.map { "\(Fmt.num($0, digits: 1)) \(t("кг"))" }]
                    .compactMap { $0 }.joined(separator: " · "))
                    .font(.footnote)
                    .foregroundStyle(Theme.muted)
                    .lineLimit(1)
                Spacer(minLength: 0)
            }
            RowFlags(a: a)
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }
}
