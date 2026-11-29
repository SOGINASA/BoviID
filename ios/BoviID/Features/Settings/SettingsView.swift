import SwiftUI

struct SettingsView: View {
    @Environment(AppStore.self) private var store
    @State private var confirmLogout = false
    @State private var server = UserDefaults.standard.string(forKey: APIClient.baseKey) ?? ""
    @State private var confirmServer = false

    private var serverChanged: Bool {
        let v = server.trimmingCharacters(in: .whitespaces)
        return (v.isEmpty ? APIClient.defaultBase : v).replacingOccurrences(of: "/+$", with: "", options: .regularExpression) != store.api.base
    }

    var body: some View {
        List {
            if let me = store.me {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(me.user.fullName).font(.headline)
                        Text(t(Fmt.roleTitle[me.user.role] ?? me.user.role)).foregroundStyle(Theme.muted)
                    }
                    Fact(k: "Логин", v: me.user.login, mono: true)
                    Fact(k: "Рабочая дата", v: Fmt.date(me.asOfDate))
                }
            }
            Section(t("Язык")) {
                LangPicker()
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            Section {
                HStack { SyncBadge(); Spacer() }
                Fact(k: "Последняя синхронизация", v: store.lastSync.map(Fmt.time) ?? "—")
                Fact(k: "Животных на телефоне", v: Fmt.num(store.animals.count))
                Fact(k: "Записей в очереди", v: Fmt.num(store.pendingCount))
                if let e = store.syncError { Text(t(e)).font(.footnote).foregroundStyle(Theme.danger) }
                Button(t("Синхронизировать сейчас")) { Task { await store.sync() } }
                    .disabled(store.syncing)
                if let p = store.prefetch {
                    VStack(alignment: .leading, spacing: 6) {
                        ProgressView(value: Double(p.done), total: Double(max(p.total, 1)))
                        Text("\(t("Сохранено паспортов")): \(p.done) / \(p.total)").font(.footnote).foregroundStyle(Theme.muted)
                    }
                } else {
                    Button(t("Сохранить все паспорта для работы без сети")) { Task { await store.prefetchPassports() } }
                        .disabled(!store.online || store.animals.isEmpty)
                }
            } header: {
                Text(t("Синхронизация"))
            } footer: {
                Text(t("Списки, реестр и справочники хранятся на телефоне. Записи без сети ждут в очереди и уходят на сервер сами, как только он доступен."))
            }
            Section {
                TextField(APIClient.defaultBase, text: $server)
                    .font(Theme.mono(14))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .submitLabel(.done)
                    .onSubmit { if serverChanged { confirmServer = true } }
                Fact(k: "Сейчас", v: store.api.base, mono: true)
                if serverChanged {
                    Button(t("Подключиться")) { confirmServer = true }
                }
            } header: {
                Text(t("Адрес сервера"))
            } footer: {
                Text(t("Пусто — рабочий сервер фермы. Смена адреса выходит из аккаунта и очищает данные на телефоне."))
            }
            Section {
                Button(t("Выйти"), role: .destructive) { confirmLogout = true }
            }
        }
        .listStyle(.insetGrouped)
        .farmBackground()
        .navigationTitle(t("Ещё"))
        .confirmationDialog(
            store.pendingCount > 0
                ? "\(t("Не отправлено записей")): \(store.pendingCount). \(t("Они не уйдут на другой сервер и будут удалены с телефона."))"
                : t("Подключиться к другому серверу? Нужно будет войти заново."),
            isPresented: $confirmServer, titleVisibility: .visible
        ) {
            Button(t("Подключиться"), role: .destructive) { store.switchServer(to: server) }
        }
        .confirmationDialog(
            store.pendingCount > 0
                ? "\(t("Не отправлено записей")): \(store.pendingCount). \(t("После выхода они будут удалены с телефона."))"
                : t("Выйти из BoviID на этом телефоне?"),
            isPresented: $confirmLogout, titleVisibility: .visible
        ) {
            Button(t("Выйти"), role: .destructive) { Task { await store.logout() } }
        }
    }
}
