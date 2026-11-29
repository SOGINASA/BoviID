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
    @State private var logo: CGFloat = 0
    @State private var shake: CGFloat = 0
    @Environment(\.accessibilityReduceMotion) private var reduce

    enum Field { case login, password }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    header.enter(0)
                    if relogin {
                        Text(t("Сессия истекла. Записи с телефона ждут — войдите, и они отправятся."))
                            .font(.subheadline)
                            .foregroundStyle(Theme.warning)
                            .padding(14)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(Theme.warningSoft, in: RoundedRectangle(cornerRadius: 14))
                    }
                    form.enter(1)
                    if !demo.isEmpty && !relogin { demoBlock }
                    LangPicker().enter(6)
                }
                .padding(20)
            }
            .background(alignment: .topTrailing) {
                Rosette(color: Theme.gold.opacity(0.13), lineWidth: 2)
                    .frame(width: 260)
                    .offset(x: 90, y: -60)
                    .rotationEffect(.degrees(logo * 20))
                    .allowsHitTesting(false)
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
            if reduce { logo = 1 } else { withAnimation(.easeInOut(duration: 1.3)) { logo = 1 } }
            let list = await store.demoAccounts()
            withAnimation(Motion.spring) { demo = list }
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 12) {
            Logo(size: 44, progress: logo)
            Text(t("Цифровой паспорт КРС"))
                .font(Theme.display(26, .bold))
                .foregroundStyle(Theme.ink)
            Text(t("От журналов фермы — к паспорту каждой коровы"))
                .font(.body)
                .foregroundStyle(Theme.muted)
            OrnamentBand(color: Theme.gold.opacity(0.55), height: 12)
                .mask(alignment: .leading) {
                    GeometryReader { g in Rectangle().frame(width: g.size.width * logo) }
                }
                .padding(.top, 4)
        }
        .padding(.top, 28)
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
                Label(error, systemImage: "exclamationmark.circle.fill")
                    .font(.footnote.weight(.medium)).foregroundStyle(Theme.danger)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .transition(.opacity.combined(with: .move(edge: .top)))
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
        .padding(16)
        .card()
        .offset(x: shake)
        .animation(Motion.spring, value: error)
    }

    private var demoBlock: some View {
        VStack(alignment: .leading, spacing: 10) {
            Eyebrow(text: t("Демо-входы"))
            Text(t("Войдите под любой ролью — у каждой свой рабочий экран"))
                .font(.footnote).foregroundStyle(Theme.muted)
            ForEach(Array(demo.enumerated()), id: \.element.id) { i, d in
                Button {
                    login = d.login
                    password = d.password
                    Task { await submit() }
                } label: {
                    let r = RoleInfo.of(d.role)
                    HStack(spacing: 14) {
                        EdIcon(symbol: r.symbol, tone: r.tone, size: 44)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(t(Fmt.roleTitle[d.role] ?? d.role)).font(.body.weight(.semibold)).foregroundStyle(Theme.ink)
                            Text(t(r.what)).font(.footnote).foregroundStyle(Theme.muted).lineLimit(2)
                        }
                        Spacer()
                        if busy && login == d.login { ProgressView() }
                        else { Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Theme.faint) }
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 12)
                    .frame(minHeight: 64)
                    .card(radius: 18)
                }
                .buttonStyle(.pressable)
                .disabled(busy)
                .enter(i + 2)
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
            error = e.isNetwork ? t("Нет связи с сервером. Проверьте интернет.") : t(e.message)
            nudge()
        } catch {
            self.error = error.localizedDescription
            nudge()
        }
    }
}

extension LoginView {
    /// Shakes the form on a wrong password, as iOS does.
    func nudge() {
        UINotificationFeedbackGenerator().notificationOccurred(.error)
        guard !reduce else { return }
        withAnimation(.spring(response: 0.12, dampingFraction: 0.2)) { shake = 10 }
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(120))
            withAnimation(.spring(response: 0.3, dampingFraction: 0.35)) { shake = 0 }
        }
    }
}

/// What each role does, for the demo sign-in cards and the profile.
struct RoleInfo {
    var symbol: String
    var tone: EdTone
    var what: String

    static func of(_ role: String) -> RoleInfo {
        switch role {
        case "manager": return RoleInfo(symbol: "chart.bar.xaxis", tone: .sage, what: "Картина стада, выбытие, решения")
        case "zootech": return RoleInfo(symbol: "heart", tone: .mint, what: "Осеменения, УЗИ, отёлы, реестр")
        case "vet": return RoleInfo(symbol: "cross.case", tone: .peach, what: "Лечение и запрет сдачи молока")
        case "operator": return RoleInfo(symbol: "drop", tone: .milk, what: "Отёлы, переводы, лист молока")
        default: return RoleInfo(symbol: "person", tone: .milk, what: "")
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
