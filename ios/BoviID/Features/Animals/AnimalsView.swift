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
        let present = Set(store.animals.filter { $0.status == "in_herd" }.compactMap(\.group))
        // the farm's own group order (calves → heifers → milking → dry), as in the dictionary
        let ordered = (store.dict?.groups ?? []).map(\.name).filter(present.contains)
        return ordered + present.subtracting(ordered).sorted()
    }

    var body: some View {
        let shown = items
        List {
            Section {
                VStack(alignment: .leading, spacing: 12) {
                    Picker("", selection: $archive.animation(Motion.spring)) {
                        Text(t("В стаде")).tag(false)
                        Text(t("Архив")).tag(true)
                    }
                    .pickerStyle(.segmented)
                    if !archive && !groups.isEmpty { groupChips }
                    HStack(spacing: 6) {
                        Text(archive
                             ? t("Выбывшие животные хранятся в архиве и не входят в статистику")
                             : Fmt.count(shown.count, "животное", "животных", "животных"))
                        if group != nil && !archive {
                            Button(t("Сбросить")) { withAnimation(Motion.spring) { group = nil } }
                                .font(.footnote.weight(.semibold))
                        }
                    }
                    .font(.footnote)
                    .foregroundStyle(Theme.muted)
                    .padding(.horizontal, 4)
                }
                .padding(.bottom, 6)
            }
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)
            .listRowInsets(EdgeInsets(top: 0, leading: 0, bottom: 0, trailing: 0))
            if store.animals.isEmpty {
                Section {
                    if store.syncing { ForEach(0..<6, id: \.self) { _ in SkeletonRow() } }
                    else {
                        EmptyCard(symbol: "list.number", title: "Реестра пока нет",
                                  text: "Он появится после первой синхронизации",
                                  action: "Синхронизировать") { Task { await store.sync() } }
                    }
                }
            } else if shown.isEmpty {
                Section {
                    EmptyCard(symbol: "magnifyingglass", title: query.isEmpty ? "В этой группе никого" : "Ничего не найдено",
                              text: query.isEmpty ? nil : "Проверьте номер или отсканируйте бирку",
                              action: query.isEmpty ? nil : "Сканировать бирку") { scanning = true }
                }
            } else {
                Section {
                    ForEach(Array(shown.prefix(400).enumerated()), id: \.element.id) { i, a in
                        NavigationLink(value: PassportRoute(id: a.id)) { AnimalRow(a: a) }
                            .enter(i)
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
                Button { scanning = true } label: { Image(systemName: "qrcode.viewfinder") }
                    .accessibilityLabel(t("Сканировать бирку"))
                if store.can("registry:write") {
                    Button { adding = true } label: { Image(systemName: "plus") }
                        .accessibilityLabel(t("Новое животное"))
                }
            }
        }
        .refreshable { await store.sync() }
        .sensoryFeedback(.selection, trigger: group)
        .sensoryFeedback(.selection, trigger: archive)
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

extension AnimalsView {
    /// Groups as a scrolling row of pills — one tap instead of a hidden menu.
    var groupChips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                Chip(title: t("Все группы"), on: group == nil) { withAnimation(Motion.spring) { group = nil } }
                ForEach(groups, id: \.self) { g in
                    Chip(title: g, on: group == g) { withAnimation(Motion.spring) { group = group == g ? nil : g } }
                }
            }
            .padding(.horizontal, 2)
            .padding(.vertical, 2)
        }
    }
}

/// Filter pill: filled turquoise when on.
struct Chip: View {
    var title: String
    var on: Bool
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.subheadline.weight(.medium))
                .lineLimit(1)
                .padding(.horizontal, 14)
                .frame(minHeight: 36)
                .foregroundStyle(on ? .white : Theme.ink)
                .background(on ? Theme.accent : Theme.surface, in: Capsule())
                .overlay(Capsule().strokeBorder(on ? .clear : Theme.border, lineWidth: 1))
        }
        .buttonStyle(.pressable)
        .accessibilityAddTraits(on ? .isSelected : [])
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
