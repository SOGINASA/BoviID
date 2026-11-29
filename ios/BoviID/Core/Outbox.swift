import Foundation

/// What a person can record on the phone. Order = how often it happens on a dairy farm
/// (web/src/features/events/catalog.ts).
enum RecordKind: String, Codable, CaseIterable, Identifiable {
    case treatment
    case insemination
    case pregnancyCheck = "pregnancy-check"
    case calving
    case movement
    case animal
    case disposal

    var id: String { rawValue }

    var title: String {
        switch self {
        case .treatment: return "Лечение"
        case .insemination: return "Осеменение"
        case .pregnancyCheck: return "УЗИ на стельность"
        case .calving: return "Отёл"
        case .movement: return "Перевод в группу"
        case .animal: return "Новое животное"
        case .disposal: return "Выбытие"
        }
    }

    var short: String {
        switch self {
        case .pregnancyCheck: return "УЗИ"
        case .movement: return "Перевод"
        case .animal: return "Животное"
        default: return title
        }
    }

    var permission: String {
        switch self {
        case .treatment: return "vet:write"
        case .insemination, .pregnancyCheck: return "repro:write"
        case .calving: return "calvings:write"
        case .movement: return "movements:write"
        case .animal: return "registry:write"
        case .disposal: return "disposal:write"
        }
    }

    var symbol: String {
        switch self {
        case .treatment: return "pills"
        case .insemination: return "heart"
        case .pregnancyCheck: return "waveform.path.ecg"
        case .calving: return "figure.and.child.holdinghands"
        case .movement: return "arrow.left.arrow.right"
        case .animal: return "plus.circle"
        case .disposal: return "rectangle.portrait.and.arrow.right"
        }
    }

    /// The same record can be written for several animals at once (one request per animal).
    var allowsMany: Bool { [.treatment, .pregnancyCheck, .calving, .movement].contains(self) }

    /// Server path: POST /animals/{id}/{path}, or POST /animals for a new animal.
    func path(animalID: String) -> String {
        switch self {
        case .treatment: return "/animals/\(animalID)/treatments"
        case .insemination: return "/animals/\(animalID)/inseminations"
        case .pregnancyCheck: return "/animals/\(animalID)/pregnancy-checks"
        case .calving: return "/animals/\(animalID)/calvings"
        case .movement: return "/animals/\(animalID)/movements"
        case .disposal: return "/animals/\(animalID)/disposal"
        case .animal: return "/animals"
        }
    }

    static let perAnimal: [RecordKind] = [.treatment, .insemination, .pregnancyCheck, .calving, .movement, .disposal]
}

/// One record waiting for (or done with) the server. `id` is sent as `client_id`: the server
/// stores the event (or the new animal) under it, so resending after a lost answer is safe.
struct OutboxItem: Codable, Identifiable, Hashable {
    enum State: String, Codable { case pending, failed, sent }

    var id: UUID
    var kind: RecordKind
    /// Server id of the animal; for a new animal its own client id.
    var animalID: String
    var animalLabel: String
    var summary: String
    var body: JSONObject
    var createdAt: Date
    var state: State = .pending
    var error: String?
    var fieldErrors: [String: String] = [:]
    var attempts: Int = 0
    var serverID: String?
    var message: String?
    var sentAt: Date?

    var clientID: String { id.uuidString.lowercased() }

    var requestBody: JSONValue {
        var b = body
        b["client_id"] = .string(clientID)
        return .object(b)
    }

    /// Recorded date of the event (YYYY-MM-DD), for the passport list.
    var date: String? { body["date"]?.string ?? body["arrival_date"]?.string ?? body["birth_date"]?.string }

    /// The server lets the author cancel a manual record for 15 minutes.
    var canUndo: Bool {
        kind != .animal && state == .sent && serverID != nil
            && Date().timeIntervalSince(sentAt ?? .distantPast) < 15 * 60
    }
}

/// The queue, persisted as one JSON file. Order is the order of entry and is kept when sending,
/// so a new animal reaches the server before the events recorded for it.
struct OutboxFile {
    private static let url: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        return base.appendingPathComponent("outbox.json")
    }()

    static func load() -> [OutboxItem] {
        guard let d = try? Data(contentsOf: url) else { return [] }
        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        return (try? dec.decode([OutboxItem].self, from: d)) ?? []
    }

    static func save(_ items: [OutboxItem]) {
        let enc = JSONEncoder()
        enc.dateEncodingStrategy = .iso8601
        if let d = try? enc.encode(items) { try? d.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) }
    }
}
