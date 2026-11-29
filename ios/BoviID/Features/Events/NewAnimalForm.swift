import SwiftUI

/// A new animal (purchase, a calf not recorded at calving, a bull). Works offline: the animal
/// gets its id on the phone (sent as `client_id`), appears in the register at once and can get
/// events before it reaches the server; the queue sends it first.
struct NewAnimalForm: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let editing: OutboxItem?
    /// The farm's "today" from the server; dates after it are refused there.
    let asOf: Date

    @State private var sex: String
    @State private var inv: String
    @State private var inzh: String
    @State private var name: String
    @State private var group: String
    @State private var breed: String
    @State private var origin: String
    @State private var hasBirth: Bool
    @State private var birth: Date
    @State private var arrival: Date
    @State private var country: String
    @State private var damInv: String
    @State private var sireID: String
    @State private var errors: [String: String]

    init(asOf: String, editing: OutboxItem? = nil) {
        self.editing = editing
        let today = Fmt.parse(asOf) ?? Date()
        self.asOf = today
        let b = editing?.body ?? [:]
        func s(_ k: String, _ d: String = "") -> String { b[k]?.string ?? d }
        _sex = State(initialValue: s("sex", "female"))
        _inv = State(initialValue: s("inv"))
        _inzh = State(initialValue: s("inzh"))
        _name = State(initialValue: s("name"))
        _group = State(initialValue: s("group"))
        _breed = State(initialValue: s("breed"))
        _origin = State(initialValue: s("origin", "own"))
        _hasBirth = State(initialValue: editing == nil || b["birth_date"] != nil)
        _birth = State(initialValue: min(Fmt.parse(b["birth_date"]?.string) ?? today, today))
        _arrival = State(initialValue: min(Fmt.parse(b["arrival_date"]?.string) ?? today, today))
        _country = State(initialValue: s("origin_country"))
        _damInv = State(initialValue: s("dam_inv"))
        _sireID = State(initialValue: s("sire_bull_id"))
        _errors = State(initialValue: editing?.fieldErrors ?? [:])
    }

    private var dict: Dictionaries? { store.dict }

    var body: some View {
        Form {
            FormHeader(kind: .animal)
            Section {
                Picker(t("Пол"), selection: $sex) {
                    Text(t("Тёлка / корова")).tag("female")
                    Text(t("Бычок / бык")).tag("male")
                }
                .pickerStyle(.segmented)
                LabeledField(title: "Инв. №", text: $inv, error: errors["inv"], mono: true, keyboard: .numberPad)
                LabeledField(title: "ИНЖ", text: $inzh, error: errors["inzh"], mono: true, prompt: "KZT123456789")
                    .textInputAutocapitalization(.characters)
                LabeledField(title: "Кличка", text: $name, error: errors["name"])
            }
            Section {
                SearchPickerRow(title: "Группа", value: $group,
                                options: (dict?.groups ?? []).map { PickOption(value: $0.name, label: $0.name) },
                                error: errors["group"])
                SearchPickerRow(title: "Порода", value: $breed,
                                options: (dict?.breeds ?? []).map { PickOption(value: $0, label: $0) },
                                allowCustom: true)
            }
            Section {
                Picker(t("Происхождение"), selection: $origin) {
                    Text(t("Своё")).tag("own")
                    Text(t("Покупка")).tag("purchase")
                    Text(t("Импорт")).tag("import")
                }
                .pickerStyle(.segmented)
                Toggle(t("Дата рождения известна"), isOn: $hasBirth)
                if hasBirth {
                    DatePicker(t("Дата рождения"), selection: $birth, in: ...asOf, displayedComponents: .date)
                }
                if let e = errors["birth_date"] { ErrorText(e) }
                if origin != "own" {
                    DatePicker(t("Дата поступления"), selection: $arrival, in: ...asOf, displayedComponents: .date)
                    if let e = errors["arrival_date"] { ErrorText(e) }
                    LabeledField(title: "Страна", text: $country, error: nil)
                }
            }
            Section(t("Родители")) {
                LabeledField(title: "Инв. № матери", text: $damInv, error: errors["dam_inv"], mono: true, keyboard: .numberPad)
                SearchPickerRow(title: "Отец (бык)", value: $sireID,
                                options: (dict?.bulls ?? []).map { PickOption(value: $0.id, label: "\($0.name) · \($0.code)", hint: $0.breed) },
                                error: errors["sire_bull_id"])
            }
            if let e = errors["_form"] { Section { ErrorText(e) } }
        }
        .farmBackground()
        .navigationTitle(t("Новое животное"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button(t("Отмена")) { dismiss() } }
        }
        .safeAreaInset(edge: .bottom) {
            SaveBar(title: editing == nil ? t("Добавить в стадо") : t("Отправить снова"),
                    symbol: editing == nil ? "plus" : "arrow.up.circle") { save() }
        }
        .sensoryFeedback(.error, trigger: errors.count)
    }

    private var normalizedINZH: String {
        var v = inzh.uppercased().replacingOccurrences(of: " ", with: "").trimmingCharacters(in: .whitespaces)
        if v.hasPrefix("T") { v = "KZ" + v }
        return v
    }

    private func validate() -> [String: String] {
        var e: [String: String] = [:]
        let n = Int(inv.trimmingCharacters(in: .whitespaces))
        if n == nil || n! <= 0 || inv.count > 6 { e["inv"] = t("Инв. № — число до 6 цифр") }
        else if store.animals.contains(where: { $0.inv == n && $0.status == "in_herd" && $0.id != editing?.animalID }) {
            e["inv"] = "\(t("Инв. №")) \(n!) \(t("уже занят"))"
        }
        if !inzh.isEmpty {
            if normalizedINZH.range(of: #"^KZT\d{9}$"#, options: .regularExpression) == nil { e["inzh"] = t("ИНЖ — KZT и 9 цифр") }
            else if store.animals.contains(where: { $0.inzh == normalizedINZH && $0.id != editing?.animalID }) {
                e["inzh"] = "\(t("ИНЖ")) \(normalizedINZH) \(t("уже есть у другого животного"))"
            }
        }
        if group.isEmpty { e["group"] = t("Выберите группу") }
        if origin == "own" && !hasBirth { e["birth_date"] = t("Укажите дату рождения") }
        if !damInv.isEmpty {
            let d = Int(damInv)
            if !store.animals.contains(where: { $0.inv == d && $0.sex == "female" }) {
                e["dam_inv"] = "\(t("Корова с инв. №")) \(damInv) \(t("не найдена"))"
            }
        }
        return e
    }

    private var body_: JSONObject {
        var b: JSONObject = [
            "sex": .string(sex), "inv": .string(inv.trimmingCharacters(in: .whitespaces)),
            "group": .string(group), "origin": .string(origin),
        ]
        if !inzh.isEmpty { b["inzh"] = .string(normalizedINZH) }
        if !name.isEmpty { b["name"] = .string(name.trimmingCharacters(in: .whitespaces)) }
        if !breed.isEmpty { b["breed"] = .string(breed) }
        if hasBirth { b["birth_date"] = .string(Fmt.isoDate(birth)) }
        if origin != "own" {
            b["arrival_date"] = .string(Fmt.isoDate(arrival))
            if !country.isEmpty { b["origin_country"] = .string(country) }
        }
        if !damInv.isEmpty { b["dam_inv"] = .string(damInv) }
        if !sireID.isEmpty { b["sire_bull_id"] = .string(sireID) }
        return b
    }

    private func save() {
        let e = validate()
        errors = e
        guard e.isEmpty else { return }
        let kind = dict?.groups.first { $0.name == group }?.kind ?? ""
        let phys: String = {
            if kind == "calves" { return sex == "male" ? "bull_calf" : "calf" }
            if sex == "female" && ["lactating", "maternity", "hospital"].contains(kind) { return "open" }
            if sex == "female" && kind == "dry" { return "dry" }
            return "young"
        }()
        let summary = [group, Fmt.sex(sex, adult: false)].joined(separator: " · ")
        if let editing {
            store.resubmit(editing.id, body: body_, summary: summary)
        } else {
            store.enqueueAnimal(body: body_, preview: AnimalListItem(
                id: "", inv: Int(inv), inzh: inzh.isEmpty ? nil : normalizedINZH, name: name.isEmpty ? nil : name,
                sex: sex, birthDate: hasBirth ? Fmt.isoDate(birth) : nil, breed: breed.isEmpty ? nil : breed,
                group: group, status: "in_herd", phys: phys))
        }
        dismiss()
    }
}

struct LabeledField: View {
    var title: String
    @Binding var text: String
    var error: String?
    var mono = false
    var keyboard: UIKeyboardType = .default
    var prompt: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(t(title)).foregroundStyle(Theme.ink)
                Spacer(minLength: 16)
                TextField(t(title), text: $text, prompt: Text(prompt ?? ""))
                    .multilineTextAlignment(.trailing)
                    .font(mono ? Theme.mono(17) : .body)
                    .keyboardType(keyboard)
                    .autocorrectionDisabled()
            }
            if let error { ErrorText(error) }
        }
    }
}
