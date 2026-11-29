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
                    let r = RoleInfo.of(me.user.role)
                    HStack(spacing: 14) {
                        Text(String(me.user.fullName.split(separator: " ").prefix(2).compactMap(\.first)))
                            .font(Theme.display(22, .bold))
                            .foregroundStyle(Theme.graphite)
                            .frame(width: 60, height: 60)
                            .background(r.tone.fill, in: Circle())
                            .overlay(Circle().strokeBorder(Theme.gold, lineWidth: 2))
                        VStack(alignment: .leading, spacing: 3) {
                            Text(me.user.fullName).font(Theme.display(19, .semibold)).foregroundStyle(Theme.ink)
                            Text(t(Fmt.roleTitle[me.user.role] ?? me.user.role)).font(.subheadline.weight(.medium)).foregroundStyle(Theme.accentInk)
                            if !r.what.isEmpty { Text(t(r.what)).font(.footnote).foregroundStyle(Theme.muted) }
                        }
                    }
                    .padding(.vertical, 6)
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
                Button { Task { await store.sync() } } label: {
                    Label(t("Синхронизировать сейчас"), systemImage: "arrow.triangle.2.circlepath")
                }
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
                Button(role: .destructive) { confirmLogout = true } label: {
                    Label(t("Выйти"), systemImage: "rectangle.portrait.and.arrow.right")
                }
            } footer: {
                VStack(spacing: 10) {
                    OrnamentBand(color: Theme.gold.opacity(0.4), height: 9).frame(width: 120)
                    Text("BoviID · \(t("Цифровой паспорт КРС"))").font(.caption)
                }
                .frame(maxWidth: .infinity)
                .padding(.top, 18)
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
