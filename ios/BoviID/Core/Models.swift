import Foundation

// API contract for /api/v1, mirrors web/src/api/types.ts. Decoded with
// `.convertFromSnakeCase`, so `milk_ok_from` arrives as `milkOkFrom`.
// Fields the app does not rely on are optional: a newer server must not break an old app.

struct User: Codable, Hashable {
    var id: String
    var login: String
    var fullName: String
    var role: String
    var active: Bool?
}

struct Me: Codable, Hashable {
    var user: User
    var permissions: [String]
    var asOfDate: String
}

struct DemoAccount: Codable, Hashable, Identifiable {
    var login: String
    var password: String
    var fullName: String
    var role: String
    var id: String { login }
}

struct Page<T: Codable>: Codable {
    var items: [T]
    var total: Int
    var limit: Int
    var offset: Int
}

struct AnimalListItem: Codable, Hashable, Identifiable {
    var id: String
    var inv: Int?
    var inzh: String?
    var name: String?
    var sex: String
    var birthDate: String?
    var breed: String?
    var group: String?
    var status: String
    var phys: String
    var reproDays: Int?
    var lactationNo: Int?
    var dim: Int?
    var lastMilkKg: Double?
    var milkWithholdUntil: String?
    var gapsCount: Int?
    var hasAlarm: Bool?
    /// Added on this phone and not yet on the server.
    var pendingLocal: Bool?
}

struct SearchHit: Codable, Hashable, Identifiable {
    var id: String
    var inv: Int?
    var inzh: String?
    var name: String?
    var group: String?
    var status: String
}

struct ReproState: Codable, Hashable {
    var state: String
    var since: String?
    var days: Int?
    var expectedCalving: String?
    var attempts: Int?
    var consecutiveOpen: Int?
}

struct MilkWithhold: Codable, Hashable {
    var until: String
    var drug: String?
    var diagnosis: String?
}

struct LastMilk: Codable, Hashable {
    var date: String
    var kg: Double
    var sccK: Double?
}

struct AnimalState: Codable, Hashable {
    var group: String?
    var phys: String
    var lactationNo: Int
    var dim: Int?
    var repro: ReproState?
    var milkWithhold: MilkWithhold?
    var onTreatment: Bool?
    var lastMilk: LastMilk?
}

struct Alarm: Codable, Hashable {
    var code: String
    var date: String
    var text: String
}

struct Gap: Codable, Hashable {
    var code: String
    var text: String
}

struct Disposal: Codable, Hashable {
    var date: String
    var kind: String
    var reason: String?
    var liveWeightKg: Double?
    var actNo: String?
}

struct Bull: Codable, Hashable, Identifiable {
    var id: String
    var code: String
    var name: String
    var breed: String
    var supplier: String?
    var country: String?
}

struct PedigreeAnimal: Codable, Hashable {
    var id: String
    var inv: Int?
    var inzh: String?
    var name: String?
    var birthDate: String?
    var breed: String?
}

final class PedigreeNode: Codable, Hashable {
    var animal: PedigreeAnimal?
    var bull: Bull?
    var raw: String?
    var dam: PedigreeNode?
    var sire: PedigreeNode?

    static func == (a: PedigreeNode, b: PedigreeNode) -> Bool {
        a.animal == b.animal && a.bull == b.bull && a.raw == b.raw && a.dam == b.dam && a.sire == b.sire
    }
    func hash(into h: inout Hasher) { h.combine(animal); h.combine(bull); h.combine(raw) }

    /// One line for the passport: «1034 · Liesl» or «HOL 123 · Name».
    var label: String? {
        if let a = animal { return [Fmt.inv(a.inv), a.name].compactMap { $0 }.joined(separator: " · ") }
        if let b = bull { return "\(b.name) · \(b.code)" }
        return raw
    }
}

struct PreviousHolder: Codable, Hashable {
    var id: String
    var name: String?
    var until: String?
}

struct AnimalDetail: Codable, Hashable, Identifiable {
    var id: String
    var inv: Int?
    var inzh: String?
    var name: String?
    var sex: String
    var birthDate: String?
    var breed: String?
    var origin: String
    var originCountry: String?
    var arrivalDate: String?
    var status: String
    var previousHolders: [PreviousHolder]?
    var pedigree: PedigreeNode?
    var state: AnimalState
    var gaps: [Gap]?
    var alarms: [Alarm]?
    var disposal: Disposal?
    var offspringCount: Int?
}

struct TimelineEvent: Codable, Hashable, Identifiable {
    var id: String
    var type: String
    var date: String
    var title: String
    var summary: String
    var actor: String?
    var actorRole: String?
    var tone: String?
    var createdAt: String?
}

struct MilkTestPoint: Codable, Hashable {
    var date: String
    var dim: Int
    var milkKg: Double?
    var sccK: Double?
}

struct Lactation: Codable, Hashable, Identifiable {
    var id: String
    var number: Int
    var startDate: String
    var endDate: String?
    var days: Int
    var yield305: Double?
    var peakKg: Double?
    var tests: [MilkTestPoint]
}

struct TodayColumn: Codable, Hashable {
    var key: String
    var title: String
    var numeric: Bool?
    var mono: Bool?
}

struct TodayRow: Codable, Hashable {
    var animalId: String
    var inv: Int?
    var name: String?
    var group: String?
    var cells: [String: JSONValue]
}

struct TodayList: Codable, Hashable, Identifiable {
    var key: String
    var title: String
    var empty: String
    var total: Int
    var columns: [TodayColumn]
    var rows: [TodayRow]
    var id: String { key }
}

struct Today: Codable, Hashable {
    var asOf: String
    var lists: [TodayList]
}

struct DictGroup: Codable, Hashable {
    var id: String?
    var name: String
    var kind: String
}

struct DictDiagnosis: Codable, Hashable {
    var name: String
    var category: String
}

struct DictDrug: Codable, Hashable {
    var name: String
    var courseDays: Int
    var milkWithdrawalDays: Int
    var route: String?
    var dose: String?
}

struct Dictionaries: Codable, Hashable {
    var groups: [DictGroup]
    var bulls: [Bull]
    var breeds: [String]?
    var diagnoses: [DictDiagnosis]
    var drugs: [DictDrug]
    var technicians: [String]
    var vets: [String]
    var disposalReasons: [String]
}

struct HerdGroupRow: Codable, Hashable {
    var name: String
    var kind: String
    var total: Int
    var pregnant: Int
    var open: Int
    var inseminated: Int
    var onTreatment: Int
    var withGaps: Int
}

struct HerdTotals: Codable, Hashable {
    var inHerd: Int
    var lactating: Int
    var avgMilkLastTest: Double?
    var lastTestMonth: String?
    var withGaps: Int
    var alarms: Int
    var milkWithhold: Int
}

struct MonthlyMilk: Codable, Hashable {
    var month: String
    var avgKg: Double
    var n: Int
}

struct ReasonCount: Codable, Hashable {
    var reason: String
    var count: Int
}

struct HerdSummary: Codable, Hashable {
    var asOf: String
    var totals: HerdTotals
    var groups: [HerdGroupRow]
    var monthlyMilk: [MonthlyMilk]
    var disposalReasons: [ReasonCount]
}

struct EventCreated: Codable, Hashable {
    var id: String
    var animalId: String
    var message: String
    var milkOkFrom: String?
    var calfId: String?
    var replayed: Bool?
}

struct ScanResolved: Codable, Hashable {
    var animalId: String
    var matched: String
}

struct APIErrorBody: Codable {
    var code: String?
    var message: String?
    var details: [String: String]?
}
