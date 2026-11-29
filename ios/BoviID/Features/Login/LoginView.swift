import SwiftUI

struct LoginView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    var relogin = false

    @State private var login = ""
    @State private var password = ""
    @State private var busy = false
    @State private var error: String?
    @State private var demo: [DemoAccount] = []
    @FocusState private var focus: Field?

    enum Field { case login, password }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    header
                    if relogin {
                        Text(t("Сессия истекла. Записи с телефона ждут — войдите, и они отправятся."))
                            .font(.subheadline)
                            .foregroundStyle(Theme.warning)
                            .padding(14)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Theme.warningSoft, in: RoundedRectangle(cornerRadius: 14))
                    }
                    form
                    if !demo.isEmpty && !relogin { demoBlock }
                    LangPicker()
                }
                .padding(20)
            }
            .background(Theme.bg)
            .scrollDismissesKeyboard(.interactively)
            .toolbar {
                if relogin {
                    ToolbarItem(placement: .cancellationAction) { Button(t("Позже")) { dismiss() } }
                }
            }
        }
        .task {
            if let me = store.me { login = me.user.login }
            demo = await store.demoAccounts()
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                Image(systemName: "seal")
                    .font(.system(size: 30, weight: .semibold))
                    .foregroundStyle(Theme.gold)
                Text("BoviID").font(Theme.display(34, .bold)).foregroundStyle(Theme.ink)
            }
            Text(t("Цифровой паспорт КРС"))
                .font(.title3)
                .foregroundStyle(Theme.muted)
            OrnamentBand(color: Theme.gold.opacity(0.55), height: 12)
                .padding(.top, 6)
        }
        .padding(.top, 24)
    }

    private var form: some View {
        VStack(spacing: 12) {
            TextField(t("Логин"), text: $login)
                .textContentType(.username)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($focus, equals: .login)
                .submitLabel(.next)
                .onSubmit { focus = .password }
                .fieldStyle()
            SecureField(t("Пароль"), text: $password)
                .textContentType(.password)
                .focused($focus, equals: .password)
                .submitLabel(.go)
                .onSubmit { Task { await submit() } }
                .fieldStyle()
            if let error {
                Text(error).font(.footnote).foregroundStyle(Theme.danger)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            Button {
                Task { await submit() }
            } label: {
                HStack {
                    if busy { ProgressView().tint(.white) }
                    Text(t("Войти")).font(.headline)
                }
                .frame(maxWidth: .infinity, minHeight: 50)
            }
            .buttonStyle(.borderedProminent)
            .buttonBorderShape(.roundedRectangle(radius: 12))
            .disabled(busy || login.isEmpty || password.isEmpty)
        }
    }

    private var demoBlock: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(t("Демо-входы")).font(.footnote.weight(.semibold)).foregroundStyle(Theme.muted)
                .textCase(.uppercase)
            ForEach(demo) { d in
                Button {
                    login = d.login
                    password = d.password
                    Task { await submit() }
                } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(t(Fmt.roleTitle[d.role] ?? d.role)).font(.body.weight(.medium)).foregroundStyle(Theme.ink)
                            Text(d.fullName).font(.footnote).foregroundStyle(Theme.muted)
                        }
                        Spacer()
                        Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Theme.faint)
                    }
                    .padding(.horizontal, 16)
                    .frame(minHeight: 56)
                    .background(Theme.surface, in: RoundedRectangle(cornerRadius: 14))
                }
                .disabled(busy)
            }
        }
    }

    private func submit() async {
        guard !login.isEmpty, !password.isEmpty else { return }
        busy = true
        error = nil
        defer { busy = false }
        do {
            try await store.login(login.trimmingCharacters(in: .whitespaces), password)
            if relogin { dismiss() }
        } catch let e as APIError {
            error = t(e.message)
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct LangPicker: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        Picker(t("Язык"), selection: Binding(get: { store.lang }, set: { store.setLang($0) })) {
            Text("РУС").tag(L10n.Lang.ru)
            Text("ҚАЗ").tag(L10n.Lang.kk)
        }
        .pickerStyle(.segmented)
        .frame(maxWidth: 220)
    }
}

extension View {
    func fieldStyle() -> some View {
        font(.system(size: 17))
            .padding(.horizontal, 14)
            .frame(minHeight: 50)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.border))
    }
}
