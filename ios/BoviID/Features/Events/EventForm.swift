import SwiftUI

/// One form for every per-animal record. Saving puts the record into the outbox (one per
/// animal) — it never waits for the network; the queue sends it when the server is reachable.
/// Checks mirror the server's (api/internal/http/handler/events.go: validateEvent), so a record
/// made offline is very unlikely to be rejected later.
struct EventForm: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    let kind: RecordKind
    let editing: OutboxItem?

    @State private var animals: [AnimalRef]
    @State private var date: Date
    @State private var errors: [String: String]
    @State private var picking = false

    // treatment
    @State private var diagnosis: String
    @State private var drug: String
    @State private var dose: String
    @State private var course: Int
    @State private var withdrawal: Int
    // insemination
    @State private var bullID: String
    @State private var heat: String
    @State private var sexed: Bool
    @State private var technician: String
    // pregnancy check (one result, or one per animal when several are chosen)
    @State private var result: String
    @State private var results: [String: String]
    // calving
    @State private var ease: String
    @State private var calfAlive: Bool
    @State private var calf: CalfInput
    @State private var calves: [String: CalfInput]
    // movement
    @State private var toGroup: String
    @State private var reason: String
    // disposal
    @State private var disposalKind: String
    @State private var weight: String
    @State private var actNo: String

    struct CalfInput: Hashable {
        var sex = ""
        var inv = ""
        var name = ""
        var weight = ""
    }

    /// The farm's "today" from the server: later dates are refused there.
    private let maxDate: Date

    init(kind: RecordKind, asOf: String? = nil, preset: [AnimalRef] = [], editing: OutboxItem? = nil) {
        self.kind = kind
        self.editing = editing
        self.maxDate = Fmt.parse(asOf).map { min($0, Date()) } ?? Date()
        let b = editing?.body ?? [:]
        func s(_ k: String, _ d: String = "") -> String { b[k]?.string ?? d }
        var initial = preset
        if let e = editing {
            initial = [AnimalRef(id: e.animalID, label: e.animalLabel)]
        }
        _animals = State(initialValue: initial)
        // default: the farm's working date (AS_OF_DATE), as the web forms
        _date = State(initialValue: min(Fmt.parse(b["date"]?.string) ?? maxDate, maxDate))
        _errors = State(initialValue: editing?.fieldErrors ?? [:])
        _diagnosis = State(initialValue: s("diagnosis"))
        _drug = State(initialValue: s("drug"))
        _dose = State(initialValue: s("dose"))
        _course = State(initialValue: b["course_days"]?.int ?? 0)
        _withdrawal = State(initialValue: b["milk_withdrawal_days"]?.int ?? 0)
        _bullID = State(initialValue: s("bull_id"))
        _heat = State(initialValue: s("heat_detection", "observation"))
        _sexed = State(initialValue: b["sexed"]?.bool ?? false)
        _technician = State(initialValue: s("technician"))
        _result = State(initialValue: s("result"))
        _results = State(initialValue: [:])
        _ease = State(initialValue: s("ease", "easy"))
        _calfAlive = State(initialValue: b["calf_alive"]?.bool ?? true)
        _calf = State(initialValue: CalfInput(sex: s("calf_sex"), inv: s("calf_inv"), name: s("calf_name"), weight: s("calf_weight")))
        _calves = State(initialValue: [:])
        _toGroup = State(initialValue: s("to_group"))
        _reason = State(initialValue: s("reason"))
        _disposalKind = State(initialValue: s("kind", "cull_sale"))
        _weight = State(initialValue: s("live_weight_kg"))
        _actNo = State(initialValue: s("act_no"))
    }

    private var multi: Bool { animals.count > 1 }
    private var dict: Dictionaries? { store.dict }

    var body: some View {
        Form {
            animalsSection
            Section {
                DatePicker(t("Дата"), selection: $date, in: ...maxDate, displayedComponents: .date)
                    .environment(\.locale, Locale(identifier: L10n.lang == .kk ? "kk_KZ" : "ru_RU"))
                if let e = errors["date"] { ErrorText(e) }
            }
            switch kind {
            case .treatment: treatment
            case .insemination: insemination
            case .pregnancyCheck: pregnancy
            case .calving: calving
            case .movement: movement
            case .disposal: disposal
            case .animal: EmptyView()
            }
            if let e = errors["_form"] {
                Section { ErrorText(e) }
            }
            if !store.online {
                Section {
                    Label(t("Нет сети: запись сохранится на телефоне и отправится позже"), systemImage: "wifi.slash")
                        .font(.footnote).foregroundStyle(Theme.warning)
                }
            }
        }
        .farmBackground()
        .navigationTitle(t(kind.title))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button(t("Отмена")) { dismiss() } }
            ToolbarItem(placement: .confirmationAction) {
                Button(editing == nil ? t("Сохранить") : t("Отправить снова")) { save() }.bold()
            }
        }
        .sheet(isPresented: $picking) {
            AnimalPickerSheet(multi: kind.allowsMany, femaleOnly: [.insemination, .pregnancyCheck, .calving].contains(kind),
                              selected: $animals)
        }
        .onAppear {
            if technician.isEmpty { technician = store.me?.user.fullName ?? "" }
        }
        .sensoryFeedback(.error, trigger: errors.count)
    }

    // MARK: animals

    private var animalsSection: some View {
        Section {
            ForEach(animals) { a in
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text(Fmt.inv(a.inv)).font(Theme.mono(17, .semibold))
                        Text(a.name ?? t("без клички")).foregroundStyle(a.name == nil ? Theme.faint : Theme.ink)
                        Spacer()
                        if let g = a.group { Text(g).font(.footnote).foregroundStyle(Theme.muted) }
                    }
                    if multi { perAnimal(a) }
                }
            }
            .onDelete { idx in if editing == nil { animals.remove(atOffsets: idx) } }
            if editing == nil {
                Button {
                    picking = true
                } label: {
                    Label(animals.isEmpty ? t("Выбрать животное") : (kind.allowsMany ? t("Добавить ещё животное") : t("Выбрать другое")),
                          systemImage: animals.isEmpty ? "plus.circle.fill" : "plus")
                }
            }
            if let e = errors["animal"] { ErrorText(e) }
        } header: {
            Text(t(kind.allowsMany ? "Животные" : "Животное"))
        } footer: {
            if multi { Text(t("Запись сохранится для каждого животного отдельно")) }
            else if kind.allowsMany && editing == nil { Text(t("Можно выбрать несколько")) }
        }
    }

    @ViewBuilder private func perAnimal(_ a: AnimalRef) -> some View {
        switch kind {
        case .pregnancyCheck:
            Picker(t("Результат УЗИ"), selection: Binding(get: { results[a.id] ?? "" }, set: { results[a.id] = $0 })) {
                Text(t("Стельная")).tag("pregnant")
                Text(t("Яловая")).tag("open")
            }
            .pickerStyle(.segmented)
            if errors["row-\(a.id)"] != nil && results[a.id] == nil { ErrorText(t("Выберите результат УЗИ")) }
        case .calving where calfAlive:
            let b = Binding(get: { calves[a.id] ?? CalfInput() }, set: { calves[a.id] = $0 })
            Picker(t("Пол телёнка"), selection: b.sex) {
                Text(t("Тёлочка")).tag("female")
                Text(t("Бычок")).tag("male")
            }
            .pickerStyle(.segmented)
            HStack {
                TextField(t("Инв. № телёнка"), text: b.inv).keyboardType(.numberPad).font(Theme.mono(16))
                Divider()
                TextField(t("Кличка"), text: b.name)
            }
            if errors["row-\(a.id)"] != nil && (calves[a.id]?.sex ?? "").isEmpty { ErrorText(t("Укажите пол телёнка")) }
        default:
            EmptyView()
        }
    }

    // MARK: per kind

    @ViewBuilder private var treatment: some View {
        Section {
            SearchPickerRow(title: "Диагноз", value: $diagnosis,
                            options: (dict?.diagnoses ?? []).map { PickOption(value: $0.name, label: $0.name, hint: $0.category) },
                            allowCustom: true, error: errors["diagnosis"])
            SearchPickerRow(title: "Препарат", value: $drug,
                            options: (dict?.drugs ?? []).map {
                                PickOption(value: $0.name, label: $0.name,
                                           hint: "\(t("курс")) \($0.courseDays) \(t("дн.")) · \(t("молоко")) \($0.milkWithdrawalDays) \(t("дн."))")
                            },
                            allowCustom: true, error: errors["drug"]) { picked in
                if picked != nil, let d = dict?.drugs.first(where: { $0.name == drug }) {
                    course = d.courseDays
                    withdrawal = d.milkWithdrawalDays
                    if dose.isEmpty { dose = d.dose ?? "" }
                } else {
                    // a drug not in the dictionary: the terms are entered by hand
                    course = 0
                    withdrawal = 0
                }
            }
            TextField(t("Доза"), text: $dose)
        }
        Section {
            Stepper(value: $course, in: 0...60) {
                LabeledContent(t("Курс, дней"), value: "\(course)")
            }
            Stepper(value: $withdrawal, in: 0...60) {
                LabeledContent(t("Ожидание по молоку, дней"), value: "\(withdrawal)")
            }
            if let e = errors["course_days"] { ErrorText(e) }
        } footer: {
            if withdrawal > 0 {
                let until = Fmt.addDays(Fmt.isoDate(date), course + withdrawal)
                Text("\(t("Молоко не сдавать до")) \(Fmt.date(until))")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Theme.danger)
            }
        }
    }

    @ViewBuilder private var insemination: some View {
        Section {
            SearchPickerRow(title: "Бык", value: $bullID,
                            options: (dict?.bulls ?? []).map { PickOption(value: $0.id, label: "\($0.name) · \($0.code)", hint: $0.breed) },
                            error: errors["bull_id"])
            Picker(t("Выявление охоты"), selection: $heat) {
                Text(t("Наблюдение")).tag("observation")
                Text(t("Синхронизация")).tag("synchronization")
            }
            .pickerStyle(.segmented)
            Toggle(t("Семя с заданным полом"), isOn: $sexed)
            SearchPickerRow(title: "Техник", value: $technician,
                            options: ([store.me?.user.fullName ?? ""] + (dict?.technicians ?? []))
                                .filter { !$0.isEmpty }.reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }
                                .map { PickOption(value: $0, label: $0) },
                            allowCustom: true, error: errors["technician"])
        }
    }

    @ViewBuilder private var pregnancy: some View {
        if !multi {
            Section(t("Результат УЗИ")) {
                Picker(t("Результат УЗИ"), selection: $result) {
                    Text(t("Стельная")).tag("pregnant")
                    Text(t("Яловая")).tag("open")
                }
                .pickerStyle(.segmented)
                if let e = errors["result"] { ErrorText(e) }
            }
        }
    }

    @ViewBuilder private var calving: some View {
        Section {
            Picker(t("Ход отёла"), selection: $ease) {
                ForEach(Fmt.easeTitle, id: \.0) { Text(t($0.1)).tag($0.0) }
            }
            .pickerStyle(.segmented)
            Toggle(t("Телёнок живой"), isOn: $calfAlive)
        } header: {
            Text(t("Ход отёла"))
        }
        if calfAlive && !multi {
            Section(t("Телёнок")) {
                Picker(t("Пол телёнка"), selection: $calf.sex) {
                    Text(t("Тёлочка")).tag("female")
                    Text(t("Бычок")).tag("male")
                }
                .pickerStyle(.segmented)
                if let e = errors["calf_sex"] { ErrorText(e) }
                TextField(t("Инв. № телёнка"), text: $calf.inv).keyboardType(.numberPad).font(Theme.mono(17))
                TextField(t("Кличка телёнка"), text: $calf.name)
                TextField(t("Вес телёнка, кг"), text: $calf.weight).keyboardType(.decimalPad)
            }
        }
    }

    @ViewBuilder private var movement: some View {
        Section {
            SearchPickerRow(title: "В группу", value: $toGroup,
                            options: (dict?.groups ?? []).map { PickOption(value: $0.name, label: $0.name) },
                            error: errors["to_group"])
            TextField(t("Основание"), text: $reason, prompt: Text(t("по удою, запуск, лечение…")))
        } footer: {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack {
                    ForEach(["по удою", "перед отёлом", "отёл", "запуск", "стельность", "лечение", "после лечения", "после карантина"], id: \.self) { r in
                        Button(t(r)) { reason = t(r) }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                    }
                }
            }
        }
    }

    @ViewBuilder private var disposal: some View {
        Section {
            Picker(t("Вид выбытия"), selection: $disposalKind) {
                ForEach(Fmt.disposalTitle, id: \.0) { Text(t($0.1)).tag($0.0) }
            }
            SearchPickerRow(title: "Причина", value: $reason,
                            options: (dict?.disposalReasons ?? []).map { PickOption(value: $0, label: $0) },
                            allowCustom: true, error: errors["reason"])
            TextField(t("Живой вес, кг"), text: $weight).keyboardType(.decimalPad)
            TextField(t("Номер акта"), text: $actNo).font(Theme.mono(17))
            if let e = errors["act_no"] { ErrorText(e) }
        } footer: {
            Text(t("Животное перейдёт в архив и перестанет учитываться в статистике. Из базы оно не удаляется."))
        }
    }

    // MARK: save

    private func validate() -> [String: String] {
        var e: [String: String] = [:]
        if animals.isEmpty { e["animal"] = t("Выберите животное") }
        switch kind {
        case .treatment:
            if diagnosis.trimmingCharacters(in: .whitespaces).isEmpty { e["diagnosis"] = t("Укажите диагноз") }
            if drug.trimmingCharacters(in: .whitespaces).isEmpty { e["drug"] = t("Выберите препарат") }
        case .insemination:
            if bullID.isEmpty { e["bull_id"] = t("Выберите быка") }
            if technician.trimmingCharacters(in: .whitespaces).isEmpty { e["technician"] = t("Укажите техника") }
        case .pregnancyCheck:
            if multi {
                for a in animals where results[a.id] == nil { e["row-\(a.id)"] = "1" }
            } else if result.isEmpty { e["result"] = t("Выберите результат УЗИ") }
        case .calving:
            if calfAlive {
                if multi {
                    for a in animals where (calves[a.id]?.sex ?? "").isEmpty { e["row-\(a.id)"] = "1" }
                } else if calf.sex.isEmpty { e["calf_sex"] = t("Укажите пол телёнка") }
            }
        case .movement:
            if toGroup.isEmpty { e["to_group"] = t("Выберите группу назначения") }
            if let same = animals.first(where: { $0.group == toGroup }), !toGroup.isEmpty {
                e["to_group"] = "\(Fmt.inv(same.inv)) \(t("уже в этой группе"))"
            }
        case .disposal:
            if reason.trimmingCharacters(in: .whitespaces).isEmpty { e["reason"] = t("Укажите причину") }
            if actNo.trimmingCharacters(in: .whitespaces).isEmpty { e["act_no"] = t("Укажите номер акта") }
        case .animal:
            break
        }
        return e
    }

    private func body(for a: AnimalRef) -> JSONObject {
        var b: JSONObject = ["date": .string(Fmt.isoDate(date))]
        switch kind {
        case .treatment:
            b["diagnosis"] = .string(diagnosis.trimmingCharacters(in: .whitespaces))
            b["drug"] = .string(drug.trimmingCharacters(in: .whitespaces))
            b["dose"] = .string(dose)
            b["course_days"] = .number(Double(course))
            b["milk_withdrawal_days"] = .number(Double(withdrawal))
        case .insemination:
            b["bull_id"] = .string(bullID)
            b["heat_detection"] = .string(heat)
            b["sexed"] = .bool(sexed)
            b["technician"] = .string(technician)
        case .pregnancyCheck:
            b["result"] = .string(multi ? (results[a.id] ?? "") : result)
        case .calving:
            let c = multi ? (calves[a.id] ?? CalfInput()) : calf
            b["ease"] = .string(ease)
            b["calf_alive"] = .bool(calfAlive)
            if calfAlive { b["calf_sex"] = .string(c.sex) }
            b["calf_inv"] = .string(c.inv)
            b["calf_name"] = .string(c.name)
            b["calf_weight"] = .string(multi ? "" : c.weight)
        case .movement:
            b["to_group"] = .string(toGroup)
            b["reason"] = .string(reason)
        case .disposal:
            b["kind"] = .string(disposalKind)
            b["reason"] = .string(reason)
            b["live_weight_kg"] = .string(weight)
            b["act_no"] = .string(actNo)
        case .animal:
            break
        }
        return b
    }

    private var summary: String {
        switch kind {
        case .treatment:
            return [diagnosis, drug, withdrawal > 0 ? "\(t("молоко до")) \(Fmt.date(Fmt.addDays(Fmt.isoDate(date), course + withdrawal)))" : nil]
                .compactMap { $0 }.joined(separator: " · ")
        case .insemination:
            return [dict?.bulls.first { $0.id == bullID }.map { "\($0.name) · \($0.code)" }, sexed ? t("сексированное") : nil]
                .compactMap { $0 }.joined(separator: " · ")
        case .pregnancyCheck:
            return multi ? Fmt.count(animals.count, "животное", "животных", "животных") : t(result == "pregnant" ? "стельная" : "яловая")
        case .calving:
            return [t(Fmt.easeTitle.first { $0.0 == ease }?.1 ?? ""), calfAlive ? nil : t("телёнок мёртвый")].compactMap { $0 }.joined(separator: " · ")
        case .movement:
            return ["→ \(toGroup)", reason.isEmpty ? nil : reason].compactMap { $0 }.joined(separator: " · ")
        case .disposal:
            return [t(Fmt.disposalTitle.first { $0.0 == disposalKind }?.1 ?? ""), reason].joined(separator: " · ")
        case .animal:
            return ""
        }
    }

    private func save() {
        let e = validate()
        errors = e
        guard e.isEmpty else { return }
        if let editing {
            store.resubmit(editing.id, body: body(for: animals[0]), summary: summary)
        } else {
            store.enqueue(kind, animals: animals, summary: summary, body: body(for:))
        }
        dismiss()
    }
}

struct ErrorText: View {
    var text: String
    init(_ text: String) { self.text = text }
    var body: some View { Text(t(text)).font(.footnote).foregroundStyle(Theme.danger) }
}

extension AnimalRef {
    /// A record from the outbox knows only the label it was saved with.
    init(id: String, label: String) {
        self.id = id
        let parts = label.components(separatedBy: " · ")
        inv = Int(parts.first ?? "")
        name = parts.count > 1 ? parts[1] : nil
        group = nil
        sex = "female"
    }
}
