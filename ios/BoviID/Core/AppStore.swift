import Foundation
import Network
import Observation

/// App state and the sync engine.
///
/// Offline-first: every screen shows what is on disk; every record goes to the outbox first.
/// A sync (on launch, when the network comes back, after each record, on pull-to-refresh)
/// sends the outbox in order, then reloads the herd, today lists and dictionaries.
@MainActor
@Observable
final class AppStore {
    let api = APIClient()

    var me: Me?
    var dict: Dictionaries?
    var animals: [AnimalListItem] = []
    var today: Today?
    var herd: HerdSummary?
    var outbox: [OutboxItem] = []

    var online = true
    /// The phone has a network, but the server did not answer (wrong address, server down).
    var serverDown = false
    var syncing = false
    var lastSync: Date?
    var syncError: String?
    /// The session expired and the saved password no longer works: records wait for a new sign-in.
    var needsLogin = false
    var lang: L10n.Lang = L10n.lang
    /// Progress of «Загрузить паспорта» (offline copy of every passport).
    var prefetch: (done: Int, total: Int)?
    /// Short confirmation shown over the app (saved, sent, rejected).
    var toast: Toast?
    private var toastTask: Task<Void, Never>?

    private var monitor: NWPathMonitor?
    private var retryTask: Task<Void, Never>?

    /// The server the phone's copy belongs to. Data and records of one server never go to another.
    static let cacheBaseKey = "boviid-cache-base"

    init() {
        if let owner = UserDefaults.standard.string(forKey: Self.cacheBaseKey), owner != api.base {
            Self.wipeLocal()
        }
        me = DiskCache.load(Me.self, for: "me")
        dict = DiskCache.load(Dictionaries.self, for: "dict")
        animals = DiskCache.load([AnimalListItem].self, for: "animals") ?? []
        today = DiskCache.load(Today.self, for: "today")
        herd = DiskCache.load(HerdSummary.self, for: "herd")
        outbox = OutboxFile.load()
        lastSync = DiskCache.savedAt("animals")
    }

    // MARK: - permissions and dates

    func can(_ permission: String) -> Bool { me?.permissions.contains(permission) ?? false }
    var role: String { me?.user.role ?? "" }
    /// The farm's working date (AS_OF_DATE on the demo server), the default for new records.
    var asOf: String { me?.asOfDate ?? Fmt.isoDate(Date()) }
    var kinds: [RecordKind] { RecordKind.allCases.filter { can($0.permission) } }

    var pendingCount: Int { outbox.filter { $0.state != .sent }.count }
    var failedCount: Int { outbox.filter { $0.state == .failed }.count }

    func flash(_ text: String, _ symbol: String = "checkmark", _ tone: Tone = .ok) {
        toast = Toast(text: text, symbol: symbol, tone: tone)
        toastTask?.cancel()
        toastTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(2.8))
            guard !Task.isCancelled else { return }
            self?.toast = nil
        }
    }

    /// Confirmation after a record is saved: where it is now and when it goes to the server.
    private func flashSaved(_ n: Int) {
        let what = n > 1 ? "\(t("Сохранено записей")): \(n)" : t("Запись сохранена")
        if online && !serverDown { flash("\(what) · \(t("отправляем"))", "checkmark") }
        else { flash("\(what) \(t("на телефоне · отправится, когда будет сеть"))", "tray.and.arrow.down", .info) }
    }

    func setLang(_ l: L10n.Lang) {
        L10n.lang = l
        lang = l
    }

    // MARK: - auth

    func login(_ login: String, _ password: String) async throws {
        let body: JSONValue = .object(["login": .string(login), "password": .string(password)])
        let data = try await api.raw("POST", "/auth/login", body: body)
        let m: Me = try api.decode(data)
        if let old = me, old.user.id != m.user.id {
            // another person on this phone: their cached work lists are not ours
            DiskCache.clear()
            animals = []; today = nil; herd = nil; dict = nil
        }
        me = m
        DiskCache.save(data, for: "me")
        UserDefaults.standard.set(api.base, forKey: Self.cacheBaseKey)
        Keychain.save(login: login, password: password)
        needsLogin = false
        Task { await sync() }
    }

    /// Everything this phone keeps for one server: cache, outbox, saved password, cookie.
    static func wipeLocal() {
        DiskCache.clear()
        OutboxFile.save([])
        Keychain.delete()
        for c in HTTPCookieStorage.shared.cookies ?? [] { HTTPCookieStorage.shared.deleteCookie(c) }
        UserDefaults.standard.removeObject(forKey: cacheBaseKey)
    }

    /// Another server address: sign out here and start clean — its animals and ids are different.
    func switchServer(to base: String) {
        let v = base.trimmingCharacters(in: .whitespaces)
        if v.isEmpty { UserDefaults.standard.removeObject(forKey: APIClient.baseKey) }
        else { UserDefaults.standard.set(v, forKey: APIClient.baseKey) }
        Self.wipeLocal()
        outbox = []; animals = []; today = nil; herd = nil; dict = nil; me = nil
        lastSync = nil; needsLogin = false; syncError = nil; serverDown = false
    }

    func logout() async {
        _ = try? await api.raw("POST", "/auth/logout")
        api.clearSession()
        Keychain.delete()
        DiskCache.clear()
        OutboxFile.save([])
        outbox = []; animals = []; today = nil; herd = nil; dict = nil; me = nil
        lastSync = nil
    }

    func demoAccounts() async -> [DemoAccount] {
        (try? await api.get("/auth/demo-accounts")) ?? []
    }

    private func relogin() async -> Bool {
        guard let c = Keychain.load() else { return false }
        let body: JSONValue = .object(["login": .string(c.login), "password": .string(c.password)])
        guard let data = try? await api.raw("POST", "/auth/login", body: body),
              let m: Me = try? api.decode(data) else { return false }
        me = m
        DiskCache.save(data, for: "me")
        return true
    }

    /// Runs a request; on 401 signs in again with the saved password once and repeats it.
    func authed<T>(_ op: () async throws -> T) async throws -> T {
        do {
            let r = try await op()
            online = true
            serverDown = false
            return r
        } catch let e as APIError {
            if e.isNetwork || e.status >= 500 { serverDown = true }
            guard e.status == 401 else { throw e }
            guard await relogin() else {
                needsLogin = true
                throw e
            }
            return try await op()
        }
    }

    /// GET with an offline copy: fresh answer when the server is reachable, the last saved one otherwise.
    func fetch<T: Decodable>(_ path: String, query: [String: String] = [:], key: String) async throws -> T {
        let data = try await authed { try await api.raw("GET", path, query: query) }
        let v: T = try api.decode(data)
        DiskCache.save(data, for: key)
        return v
    }

    // MARK: - sync

    func startMonitoring() {
        guard monitor == nil else { return }
        let m = NWPathMonitor()
        m.pathUpdateHandler = { [weak self] path in
            Task { @MainActor in
                guard let self else { return }
                let was = self.online
                self.online = path.status == .satisfied
                if self.online && !was {
                    self.serverDown = false
                    await self.sync()
                }
            }
        }
        m.start(queue: DispatchQueue(label: "kz.boviid.network"))
        monitor = m
        // records made offline go out as soon as the server answers again
        retryTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(30))
                guard let self else { return }
                if self.outbox.contains(where: { $0.state == .pending }), !self.syncing, self.me != nil, !self.needsLogin {
                    await self.sync(refresh: false)
                }
            }
        }
    }

    /// Sends the outbox, then (with `refresh`) reloads the cached herd.
    func sync(refresh: Bool = true) async {
        guard me != nil, !syncing else { return }
        syncing = true
        defer { syncing = false }
        do {
            let touched = try await flushOutbox()
            if refresh || !touched.isEmpty { try await reload(touched: touched) }
            syncError = nil
            if refresh { lastSync = Date() }
        } catch let e as APIError {
            if e.isNetwork || e.status >= 500 { serverDown = true } else if e.status != 401 { syncError = e.message }
        } catch {
            syncError = error.localizedDescription
        }
    }

    private func reload(touched: Set<String>) async throws {
        let m: Me = try await fetch("/auth/me", key: "me")
        me = m
        // each part is saved on its own: a slow register must not cost the today lists
        async let d: Dictionaries = fetch("/dictionaries", key: "dict")
        async let td: Today = fetch("/today", key: "today")
        async let h: HerdSummary = fetch("/herd/summary", key: "herd")
        async let all = loadAllAnimals()
        var failure: Error?
        do { dict = try await d } catch { failure = error }
        do { today = try await td } catch { failure = error }
        do { herd = try await h } catch { failure = error }
        do {
            let server = try await all
            // animals added offline stay visible until the server has them
            let local = animals.filter { a in a.pendingLocal == true && !server.contains { $0.id == a.id } }
            animals = server + local
            DiskCache.save(animals, for: "animals")
        } catch { failure = error }
        for id in touched {
            _ = try? await fetch("/animals/\(id)", key: "animal-\(id)") as AnimalDetail
            _ = try? await fetch("/animals/\(id)/timeline", key: "timeline-\(id)") as [TimelineEvent]
        }
        if let failure { throw failure }
    }

    private func loadAllAnimals() async throws -> [AnimalListItem] {
        let limit = 200
        let first: Page<AnimalListItem> = try await authed {
            try await api.get("/animals", query: ["status": "all", "limit": "\(limit)", "offset": "0"])
        }
        var items = first.items
        let offsets = Array(stride(from: limit, to: first.total, by: limit))
        // three pages at a time, one retry each: a slow farm connection still gets the whole register
        for batch in stride(from: 0, to: offsets.count, by: 3).map({ Array(offsets[$0..<min($0 + 3, offsets.count)]) }) {
            let pages = try await withThrowingTaskGroup(of: (Int, [AnimalListItem]).self) { g in
                for off in batch {
                    g.addTask { [api] in
                        let q = ["status": "all", "limit": "\(limit)", "offset": "\(off)"]
                        do {
                            let p: Page<AnimalListItem> = try await api.get("/animals", query: q)
                            return (off, p.items)
                        } catch {
                            let p: Page<AnimalListItem> = try await api.get("/animals", query: q)
                            return (off, p.items)
                        }
                    }
                }
                var out: [(Int, [AnimalListItem])] = []
                for try await p in g { out.append(p) }
                return out
            }
            for p in pages.sorted(by: { $0.0 < $1.0 }) { items += p.1 }
        }
        return items
    }

    /// Sends pending records oldest first. Stops at the first network or server failure (the
    /// rest waits for the next attempt); a record the server rejects is marked failed with the
    /// server's reason and the queue goes on. Returns the animals whose data changed.
    private func flushOutbox() async throws -> Set<String> {
        var touched = Set<String>()
        var sent = 0, rejected = 0
        defer {
            if rejected > 0 { flash("\(t("Сервер не принял записей")): \(rejected)", "exclamationmark", .danger) }
            else if sent > 0 { flash("\(t("Отправлено на сервер")): \(sent)", "checkmark.icloud") }
        }
        for id in outbox.filter({ $0.state == .pending }).map(\.id) {
            guard let i = outbox.firstIndex(where: { $0.id == id }) else { continue }
            let item = outbox[i]
            if blocker(of: item) != nil { continue }
            do {
                let r: EventCreated = try await authed {
                    try await api.send("POST", item.kind.path(animalID: item.animalID), body: item.requestBody)
                }
                update(id) {
                    $0.state = .sent
                    $0.serverID = r.id
                    $0.message = r.message
                    $0.sentAt = Date()
                    $0.error = nil
                    $0.fieldErrors = [:]
                }
                if item.kind == .animal, r.animalId != item.animalID {
                    // a server without client ids gave the animal its own id: repoint the queue
                    for j in outbox.indices where outbox[j].animalID == item.animalID && outbox[j].id != id {
                        outbox[j].animalID = r.animalId
                    }
                }
                touched.insert(r.animalId)
                sent += 1
            } catch let e as APIError where e.isRejected {
                update(id) {
                    $0.state = .failed
                    $0.error = e.message
                    $0.fieldErrors = e.details
                    $0.attempts += 1
                }
                rejected += 1
            }
        }
        // keep a day of sent records: the person sees what went out and may cancel within 15 minutes
        outbox.removeAll { $0.state == .sent && Date().timeIntervalSince($0.sentAt ?? .distantPast) > 24 * 3600 }
        OutboxFile.save(outbox)
        return touched
    }

    /// Why a record cannot be sent yet: its animal was added offline and is not on the server.
    func blocker(of item: OutboxItem) -> String? {
        guard item.kind != .animal,
              let dep = outbox.first(where: { $0.kind == .animal && $0.animalID == item.animalID }),
              dep.state != .sent
        else { return nil }
        return dep.state == .failed
            ? t("Сначала исправьте запись о новом животном")
            : t("Отправится после записи о новом животном")
    }

    private func update(_ id: UUID, _ change: (inout OutboxItem) -> Void) {
        guard let i = outbox.firstIndex(where: { $0.id == id }) else { return }
        change(&outbox[i])
        OutboxFile.save(outbox)
    }

    // MARK: - records

    /// Queues one record per animal and tries to send at once.
    func enqueue(_ kind: RecordKind, animals targets: [AnimalRef], summary: String, body: (AnimalRef) -> JSONObject) {
        for a in targets {
            outbox.append(OutboxItem(id: UUID(), kind: kind, animalID: a.id, animalLabel: a.label,
                                     summary: summary, body: body(a), createdAt: Date()))
        }
        OutboxFile.save(outbox)
        flashSaved(targets.count)
        Task { await sync(refresh: false) }
    }

    /// A new animal is usable at once: it appears in the herd list and can get events offline.
    @discardableResult
    func enqueueAnimal(body: JSONObject, preview: AnimalListItem) -> String {
        let uuid = UUID()
        let id = uuid.uuidString.lowercased()
        var a = preview
        a.id = id
        a.pendingLocal = true
        animals.append(a)
        DiskCache.save(animals, for: "animals")
        outbox.append(OutboxItem(id: uuid, kind: .animal, animalID: id, animalLabel: AnimalRef(a).label,
                                 summary: [a.group, Fmt.sex(a.sex, adult: false)].compactMap { $0 }.joined(separator: " · "),
                                 body: body, createdAt: Date()))
        OutboxFile.save(outbox)
        flashSaved(1)
        Task { await sync(refresh: false) }
        return id
    }

    /// A failed record corrected in its form goes back to the queue.
    func resubmit(_ id: UUID, body: JSONObject, summary: String) {
        update(id) {
            $0.body = body
            $0.summary = summary
            $0.state = .pending
            $0.error = nil
            $0.fieldErrors = [:]
        }
        Task { await sync(refresh: false) }
    }

    /// Removes an unsent record. Removing a new animal also removes the records made for it.
    func discard(_ id: UUID) {
        guard let item = outbox.first(where: { $0.id == id }), item.state != .sent else { return }
        if item.kind == .animal {
            outbox.removeAll { $0.animalID == item.animalID && $0.state != .sent }
            animals.removeAll { $0.id == item.animalID && $0.pendingLocal == true }
            DiskCache.save(animals, for: "animals")
        } else {
            outbox.removeAll { $0.id == id }
        }
        OutboxFile.save(outbox)
    }

    /// Cancels a sent record on the server (allowed to its author for 15 minutes).
    func undo(_ id: UUID) async throws {
        guard let item = outbox.first(where: { $0.id == id }), let sid = item.serverID else { return }
        let _: Data = try await authed { try await api.raw("DELETE", "/events/\(sid)") }
        outbox.removeAll { $0.id == id }
        OutboxFile.save(outbox)
        try? await reload(touched: [item.animalID])
    }

    func records(for animalID: String) -> [OutboxItem] {
        outbox.filter { $0.animalID == animalID && $0.state != .sent }
    }

    // MARK: - animals

    func animal(_ id: String) -> AnimalListItem? { animals.first { $0.id == id } }

    /// Local search over the cached herd: inventory number, ИНЖ in any spelling, name.
    func search(_ q: String, inHerdOnly: Bool = false) -> [AnimalListItem] {
        let base = inHerdOnly ? animals.filter { $0.status == "in_herd" } : animals
        let s = q.trimmingCharacters(in: .whitespaces).lowercased()
        guard !s.isEmpty else { return base }
        let compact = s.replacingOccurrences(of: " ", with: "")
        let digits = compact.filter(\.isNumber)
        return base.filter { a in
            if !digits.isEmpty, digits == compact, let n = a.inv, String(n).hasPrefix(digits) { return true }
            if let z = a.inzh?.lowercased().replacingOccurrences(of: " ", with: ""), compact.count >= 3, z.contains(compact) { return true }
            return a.name?.lowercased().contains(s) ?? false
        }
        .sorted { l, r in
            // exact number first
            let le = digits == compact && l.inv.map(String.init) == digits
            let re = digits == compact && r.inv.map(String.init) == digits
            if le != re { return le }
            return (l.inv ?? .max) < (r.inv ?? .max)
        }
    }

    /// Camera scan: printout QR (server only), ear-tag ИНЖ or inventory number (works offline).
    func resolveScan(_ code: String) async -> Result<String, APIError> {
        let compact = code.uppercased().replacingOccurrences(of: " ", with: "")
        if !compact.contains("/VERIFY/") {
            let inzh = compact.hasPrefix("T") ? "KZ" + compact : compact
            if let a = animals.first(where: { ($0.inzh ?? "").replacingOccurrences(of: " ", with: "").uppercased() == inzh }) {
                return .success(a.id)
            }
            if let n = Int(compact), let a = animals.first(where: { $0.inv == n && $0.status == "in_herd" }) {
                return .success(a.id)
            }
        }
        do {
            let r: ScanResolved = try await authed { try await api.get("/scan/resolve", query: ["code": code]) }
            return .success(r.animalId)
        } catch let e as APIError {
            return .failure(e.isNetwork ? APIError(status: 0, code: "network",
                message: t("QR выписки проверяется на сервере. Без сети найдите животное по номеру.")) : e)
        } catch {
            return .failure(.network)
        }
    }

    /// Saves every in-herd passport for offline use.
    func prefetchPassports() async {
        let ids = animals.filter { $0.status == "in_herd" && $0.pendingLocal != true }.map(\.id)
        prefetch = (0, ids.count)
        var done = 0
        for chunk in stride(from: 0, to: ids.count, by: 6).map({ Array(ids[$0..<min($0 + 6, ids.count)]) }) {
            await withTaskGroup(of: Void.self) { g in
                for id in chunk {
                    g.addTask { [api] in
                        if let d = try? await api.raw("GET", "/animals/\(id)") { DiskCache.save(d, for: "animal-\(id)") }
                        if let d = try? await api.raw("GET", "/animals/\(id)/timeline") { DiskCache.save(d, for: "timeline-\(id)") }
                    }
                }
            }
            done += chunk.count
            prefetch = (done, ids.count)
            if !online { break }
        }
        prefetch = nil
    }
}

/// An animal chosen in a form.
struct AnimalRef: Hashable, Identifiable {
    var id: String
    var inv: Int?
    var name: String?
    var group: String?
    var sex: String

    init(_ a: AnimalListItem) {
        id = a.id; inv = a.inv; name = a.name; group = a.group; sex = a.sex
    }

    init(_ a: AnimalDetail) {
        id = a.id; inv = a.inv; name = a.name; group = a.state.group; sex = a.sex
    }

    var label: String { [Fmt.inv(inv), name].compactMap { $0 }.joined(separator: " · ") }
}
