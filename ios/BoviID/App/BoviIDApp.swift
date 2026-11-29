import SwiftUI

@main
struct BoviIDApp: App {
    @State private var store = AppStore()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .tint(Theme.accent)
                .preferredColorScheme(.light)
                // switching РУС/ҚАЗ redraws every screen with the new dictionary
                .id(store.lang)
                .onAppear {
                    store.startMonitoring()
                    DebugLaunch.autoLogin(store)
                }
        }
        .onChange(of: phase) { _, p in
            // back to the app: send the queue at once; reload the herd if the copy is older than 5 minutes
            guard p == .active, store.me != nil else { return }
            let stale = Date().timeIntervalSince(store.lastSync ?? .distantPast) > 300
            Task { await store.sync(refresh: stale) }
        }
    }
}

struct RootView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        if store.me == nil {
            LoginView()
        } else {
            MainTabs()
        }
    }
}

enum Tab: Hashable { case today, animals, herd, records, more }

struct MainTabs: View {
    @Environment(AppStore.self) private var store
    @State private var tab: Tab = .today
    @State private var relogin = false

    var body: some View {
        TabView(selection: $tab) {
            NavigationStack { TodayView() }
                .tabItem { Label(t("Сегодня"), systemImage: "checklist") }
                .tag(Tab.today)
            NavigationStack { AnimalsView() }
                .tabItem { Label(t("Животные"), systemImage: "list.number") }
                .tag(Tab.animals)
            NavigationStack { HerdView() }
                .tabItem { Label(t("Стадо"), systemImage: "chart.bar.xaxis") }
                .tag(Tab.herd)
            NavigationStack { RecordsView() }
                .tabItem { Label(t("Записи"), systemImage: "square.and.pencil") }
                .badge(store.pendingCount)
                .tag(Tab.records)
            NavigationStack { SettingsView() }
                .tabItem { Label(t("Ещё"), systemImage: "ellipsis.circle") }
                .tag(Tab.more)
        }
        .onAppear {
            // the manager starts on the herd picture, everyone else on today's work
            if store.role == "manager" { tab = .herd }
            if let t = DebugLaunch.tab { tab = t }
        }
        .toasts()
        .sheet(isPresented: $relogin) { LoginView(relogin: true) }
        .onChange(of: store.needsLogin) { _, v in relogin = v }
    }
}

/// Debug builds only: launch straight into a screen for screenshots and simulator checks.
/// BOVIID_LOGIN=zootech:password, BOVIID_TAB=today|animals|herd|records|more,
/// BOVIID_PASSPORT=<animal id>, BOVIID_FORM=treatment|calving|…|animal, BOVIID_LANG=kk,
/// BOVIID_TOAST=1 (shows a sample confirmation).
enum DebugLaunch {
    static var env: [String: String] {
        #if DEBUG
        return ProcessInfo.processInfo.environment
        #else
        return [:]
        #endif
    }

    static var tab: Tab? {
        switch env["BOVIID_TAB"] {
        case "today": return .today
        case "animals": return .animals
        case "herd": return .herd
        case "records": return .records
        case "more": return .more
        default: return nil
        }
    }

    static var passport: String? { env["BOVIID_PASSPORT"] }
    static var form: RecordKind? { env["BOVIID_FORM"].flatMap(RecordKind.init(rawValue:)) }

    @MainActor static func autoLogin(_ store: AppStore) {
        if let l = env["BOVIID_LANG"].flatMap(L10n.Lang.init(rawValue:)), l != store.lang { store.setLang(l) }
        if env["BOVIID_TOAST"] != nil {
            Task { try? await Task.sleep(for: .seconds(2)); store.flash("\(t("Отправлено на сервер")): 3", "checkmark.icloud") }
        }
        guard store.me == nil, let pair = env["BOVIID_LOGIN"]?.split(separator: ":", maxSplits: 1), pair.count == 2 else { return }
        Task { try? await store.login(String(pair[0]), String(pair[1])) }
    }
}
