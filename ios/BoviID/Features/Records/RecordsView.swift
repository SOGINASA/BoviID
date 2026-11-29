import SwiftUI

/// New records and the outbox: what waits for the network, what the server rejected
/// (with its reason, to correct), and what went out today (cancellable for 15 minutes).
struct RecordsView: View {
    @Environment(AppStore.self) private var store
    @State private var recording: RecordKind?

    var body: some View {
        let kinds = store.kinds
        let waiting = store.outbox.filter { $0.state == .pending }
        let failed = store.outbox.filter { $0.state == .failed }
        let sent = store.outbox.filter { $0.state == .sent }.sorted { ($0.sentAt ?? .distantPast) > ($1.sentAt ?? .distantPast) }

        List {
            Section {
                HStack {
                    SyncBadge()
                    Spacer()
                    if !waiting.isEmpty && !store.syncing {
                        Button(t("Отправить сейчас")) { Task { await store.sync() } }
                            .font(.footnote.weight(.semibold))
                    }
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
            }
            if kinds.isEmpty {
                Section { EmptyLine(text: "Ваша роль только просматривает данные") }
            } else {
                Section {
                    LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                        ForEach(kinds) { k in
                            Button { recording = k } label: { KindTile(kind: k) }
                                .buttonStyle(.plain)
                        }
                    }
                } header: {
                    Text(t("Новая запись"))
                } footer: {
                    Text(t("Записи сохраняются на телефоне и отправляются, когда появляется сеть"))
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            }
            if !failed.isEmpty {
                Section {
                    ForEach(failed) { OutboxRow(item: $0) }
                } header: {
                    Text(t("Сервер не принял"))
                } footer: {
                    Text(t("Откройте запись, исправьте и отправьте снова"))
                }
            }
            if !waiting.isEmpty {
                Section(t("Ждут отправки")) { ForEach(waiting) { OutboxRow(item: $0) } }
            }
            if !sent.isEmpty {
                Section(t("Отправлено за сутки")) { ForEach(sent) { OutboxRow(item: $0) } }
            }
        }
        .listStyle(.insetGrouped)
        .farmBackground()
        .navigationTitle(t("Записи"))
        .refreshable { await store.sync() }
        .onAppear { if recording == nil, let f = DebugLaunch.form { recording = f } }
        .passportDestination()
        .navigationDestination(for: OutboxRoute.self) { OutboxDetail(id: $0.id) }
        .sheet(item: $recording) { k in
            NavigationStack {
                if k == .animal { NewAnimalForm(asOf: store.asOf) } else { EventForm(kind: k, asOf: store.asOf) }
            }
        }
    }
}

struct OutboxRoute: Hashable { var id: UUID }

struct KindTile: View {
    var kind: RecordKind

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Image(systemName: kind.symbol)
                .font(.system(size: 20, weight: .semibold))
                .foregroundStyle(kind == .disposal ? Theme.danger : Theme.accent)
                .frame(width: 40, height: 40)
                .background(kind == .disposal ? Theme.dangerSoft : Theme.accentSoft, in: RoundedRectangle(cornerRadius: 11))
            Text(t(kind.short)).font(.body.weight(.semibold)).foregroundStyle(Theme.ink)
        }
        .frame(maxWidth: .infinity, minHeight: 96, alignment: .leading)
        .padding(14)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 18))
        .contentShape(RoundedRectangle(cornerRadius: 18))
    }
}

struct OutboxRow: View {
    @Environment(AppStore.self) private var store
    var item: OutboxItem
    var showAnimal = true

    var body: some View {
        NavigationLink(value: OutboxRoute(id: item.id)) {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: item.kind.symbol)
                    .foregroundStyle(Theme.accent)
                    .frame(width: 24)
                VStack(alignment: .leading, spacing: 3) {
                    HStack(spacing: 6) {
                        Text(t(item.kind.title)).font(.body.weight(.medium))
                        if showAnimal { Text(item.animalLabel).font(Theme.mono(14)).foregroundStyle(Theme.muted).lineLimit(1) }
                    }
                    if !item.summary.isEmpty {
                        Text(item.summary).font(.footnote).foregroundStyle(Theme.muted).lineLimit(2)
                    }
                    status
                }
            }
            .padding(.vertical, 2)
        }
    }

    @ViewBuilder private var status: some View {
        switch item.state {
        case .failed:
            Flag(text: t(item.error ?? "Сервер не принял запись"), tone: .danger)
        case .pending:
            Flag(text: store.blocker(of: item) ?? "\(t("ждёт отправки")) · \(Fmt.time(item.createdAt))", tone: .info)
        case .sent:
            Flag(text: "\(t("отправлено")) · \(Fmt.time(item.sentAt ?? item.createdAt))", tone: .ok)
        }
    }
}

/// One outbox record: what was entered, the server's answer, and what can be done with it.
struct OutboxDetail: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    var id: UUID
    @State private var editing = false
    @State private var confirmDiscard = false
    @State private var error: String?
    @State private var busy = false

    var body: some View {
        if let item = store.outbox.first(where: { $0.id == id }) {
            List {
                Section {
                    Fact(k: "Животное", v: item.animalLabel, mono: true)
                    Fact(k: "Создано", v: Fmt.time(item.createdAt))
                    if let s = item.sentAt { Fact(k: "Отправлено", v: Fmt.time(s)) }
                    if let m = item.message { Text(t(m)).foregroundStyle(Theme.ok) }
                }
                if item.state == .failed {
                    Section(t("Ответ сервера")) {
                        Text(t(item.error ?? "")).foregroundStyle(Theme.danger)
                        ForEach(item.fieldErrors.sorted(by: { $0.key < $1.key }), id: \.key) { k, v in
                            Fact(k: FieldTitles.title(k), v: t(v), warn: true)
                        }
                    }
                }
                Section(t("Что записано")) {
                    ForEach(item.body.sorted(by: { $0.key < $1.key }), id: \.key) { k, v in
                        if v != .null, v.display != "—" { Fact(k: FieldTitles.title(k), v: FieldTitles.value(k, v, store.dict)) }
                    }
                }
                if let error { Section { Text(error).foregroundStyle(Theme.danger) } }
                Section {
                    if item.state != .sent {
                        Button(t("Изменить")) { editing = true }
                        Button(t("Удалить с телефона"), role: .destructive) { confirmDiscard = true }
                    }
                    if item.canUndo {
                        Button(t("Отменить запись на сервере"), role: .destructive) {
                            Task {
                                busy = true
                                defer { busy = false }
                                do { try await store.undo(id); dismiss() } catch { self.error = t(error.localizedDescription) }
                            }
                        }
                        .disabled(busy)
                    }
                    NavigationLink(t("Открыть паспорт"), value: PassportRoute(id: item.animalID))
                }
            }
            .listStyle(.insetGrouped)
            .farmBackground()
            .navigationTitle(t(item.kind.title))
            .navigationBarTitleDisplayMode(.inline)
            .sheet(isPresented: $editing) {
                NavigationStack {
                    if item.kind == .animal { NewAnimalForm(asOf: store.asOf, editing: item) } else { EventForm(kind: item.kind, asOf: store.asOf, editing: item) }
                }
            }
            .confirmationDialog(
                item.kind == .animal ? t("Удалить животное и все записи для него с телефона?") : t("Удалить запись с телефона?"),
                isPresented: $confirmDiscard, titleVisibility: .visible
            ) {
                Button(t("Удалить"), role: .destructive) {
                    store.discard(id)
                    dismiss()
                }
            }
        } else {
            ContentUnavailableView(t("Запись отменена"), systemImage: "tray")
        }
    }
}

/// Field names of request bodies in Russian, for the outbox details.
enum FieldTitles {
    static let map: [String: String] = [
        "date": "Дата", "diagnosis": "Диагноз", "drug": "Препарат", "dose": "Доза",
        "course_days": "Курс, дней", "milk_withdrawal_days": "Ожидание по молоку, дней",
        "bull_id": "Бык", "heat_detection": "Выявление охоты", "sexed": "Сексированное семя",
        "technician": "Техник", "result": "Результат", "ease": "Отёл", "calf_alive": "Телёнок живой",
        "calf_sex": "Пол телёнка", "calf_weight": "Вес телёнка, кг", "calf_inv": "Инв. № телёнка",
        "calf_name": "Кличка телёнка", "to_group": "В группу", "reason": "Причина", "kind": "Вид",
        "live_weight_kg": "Живой вес, кг", "act_no": "Номер акта", "sex": "Пол", "birth_date": "Дата рождения",
        "inv": "Инв. №", "inzh": "ИНЖ", "name": "Кличка", "breed": "Порода", "group": "Группа",
        "origin": "Происхождение", "origin_country": "Страна", "arrival_date": "Дата поступления",
        "dam_inv": "Инв. № матери", "sire_bull_id": "Отец (бык)",
    ]

    static func title(_ key: String) -> String { t(map[key] ?? key) }

    /// Stored value → words: «тёлка», «Наблюдение», the bull's name instead of its id.
    static func value(_ key: String, _ v: JSONValue, _ dict: Dictionaries?) -> String {
        let s = v.string ?? ""
        switch key {
        case "sex", "calf_sex": return s == "male" ? t("Бычок") : t("Тёлочка")
        case "heat_detection": return t(s == "synchronization" ? "Синхронизация" : "Наблюдение")
        case "result": return t(s == "pregnant" ? "стельная" : "яловая")
        case "ease": return t(Fmt.easeTitle.first { $0.0 == s }?.1 ?? s)
        case "kind": return t(Fmt.disposalTitle.first { $0.0 == s }?.1 ?? s)
        case "origin": return t(Fmt.originTitle[s] ?? s)
        case "bull_id", "sire_bull_id": return dict?.bulls.first { $0.id == s }.map { "\($0.name) · \($0.code)" } ?? s
        default:
            if case .bool(let b) = v { return t(b ? "да" : "нет") }
            return TodayRowView.cell(v)
        }
    }
}
