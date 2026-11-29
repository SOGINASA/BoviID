import SwiftUI

struct PickOption: Hashable, Identifiable {
    var value: String
    var label: String
    var hint: String?
    var id: String { value }
}

/// Form row that opens a searchable list (drug, diagnosis, bull, group). With `allowCustom`
/// a value missing from the dictionary can be added as typed («Добавить «…»»).
struct SearchPickerRow: View {
    var title: String
    @Binding var value: String
    var options: [PickOption]
    var allowCustom = false
    var error: String?
    var onPick: ((PickOption?) -> Void)?

    var body: some View {
        NavigationLink {
            SearchPickerList(title: title, value: $value, options: options, allowCustom: allowCustom, onPick: onPick)
        } label: {
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text(t(title)).foregroundStyle(Theme.ink)
                    Spacer()
                    Text(options.first { $0.value == value }?.label ?? (value.isEmpty ? t("Выберите") : value))
                        .foregroundStyle(value.isEmpty ? Theme.faint : Theme.muted)
                        .lineLimit(1)
                }
                if let error { Text(t(error)).font(.footnote).foregroundStyle(Theme.danger) }
            }
        }
    }
}

struct SearchPickerList: View {
    var title: String
    @Binding var value: String
    var options: [PickOption]
    var allowCustom: Bool
    var onPick: ((PickOption?) -> Void)?
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    var body: some View {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        let hits = q.isEmpty ? options : options.filter { "\($0.label) \($0.hint ?? "")".lowercased().contains(q) }
        let custom = allowCustom && !q.isEmpty && !options.contains { $0.label.lowercased() == q }
        List {
            if custom {
                Button {
                    value = query.trimmingCharacters(in: .whitespaces)
                    onPick?(nil)
                    dismiss()
                } label: {
                    Label("\(t("Добавить")) «\(query.trimmingCharacters(in: .whitespaces))»", systemImage: "plus")
                }
            }
            ForEach(hits) { o in
                Button {
                    value = o.value
                    onPick?(o)
                    dismiss()
                } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(o.label).foregroundStyle(Theme.ink)
                            if let h = o.hint { Text(h).font(.footnote).foregroundStyle(Theme.muted) }
                        }
                        Spacer()
                        if o.value == value { Image(systemName: "checkmark").foregroundStyle(Theme.accent) }
                    }
                }
            }
            if hits.isEmpty && !custom { EmptyLine(text: "Ничего не найдено") }
        }
        .listStyle(.insetGrouped)
        .farmBackground()
        .navigationTitle(t(title))
        .navigationBarTitleDisplayMode(.inline)
        .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: t("Поиск"))
    }
}

/// Animal choice from the phone's copy of the register; several at once when the record allows it.
struct AnimalPickerSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    var multi: Bool
    var femaleOnly = false
    @Binding var selected: [AnimalRef]
    @State private var query = ""
    @State private var scanning = false
    @State private var scanError: String?

    var body: some View {
        let ids = Set(selected.map(\.id))
        let hits = store.search(query, inHerdOnly: true)
            .filter { !femaleOnly || $0.sex == "female" }
        NavigationStack {
            List {
                if let scanError { Section { Text(scanError).foregroundStyle(Theme.danger) } }
                if hits.isEmpty { EmptyLine(text: store.animals.isEmpty ? "Реестр появится после первой синхронизации" : "Ничего не найдено") }
                ForEach(hits.prefix(300)) { a in
                    Button { toggle(a) } label: {
                        HStack(spacing: 12) {
                            Image(systemName: ids.contains(a.id) ? "checkmark.circle.fill" : "circle")
                                .font(.title3)
                                .foregroundStyle(ids.contains(a.id) ? Theme.accent : Theme.border)
                            AnimalRow(a: a)
                        }
                    }
                    .buttonStyle(.plain)
                }
            }
            .listStyle(.plain)
            .navigationTitle(t(multi ? "Животные" : "Животное"))
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: t("Инв. №, ИНЖ или кличка"))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button { scanning = true } label: { Image(systemName: "qrcode.viewfinder") }
                        .accessibilityLabel(t("Сканировать бирку"))
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(multi && !selected.isEmpty ? "\(t("Готово")) · \(selected.count)" : t("Готово")) { dismiss() }
                }
            }
            .sheet(isPresented: $scanning) {
                ScannerView { id in
                    scanning = false
                    if let a = store.animal(id), a.status == "in_herd" { toggle(a, add: true) }
                    else { scanError = t("Животное не в стаде") }
                }
            }
        }
    }

    private func toggle(_ a: AnimalListItem, add: Bool = false) {
        if let i = selected.firstIndex(where: { $0.id == a.id }) {
            if !add { selected.remove(at: i) }
        } else if multi {
            selected.append(AnimalRef(a))
        } else {
            selected = [AnimalRef(a)]
            dismiss()
        }
    }
}
