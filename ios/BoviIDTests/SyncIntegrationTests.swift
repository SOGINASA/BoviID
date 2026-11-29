import XCTest
@testable import BoviID

/// Offline → online against a running API (local copy, never production):
///   TEST_RUNNER_BOVIID_IT_BASE=http://localhost:18080/api/v1 TEST_RUNNER_BOVIID_IT_PASSWORD=… xcodebuild test
@MainActor
final class SyncIntegrationTests: XCTestCase {
    var base = ""
    var password = ""

    override func setUp() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let b = env["BOVIID_IT_BASE"], let p = env["BOVIID_IT_PASSWORD"] else {
            throw XCTSkip("set BOVIID_IT_BASE and BOVIID_IT_PASSWORD to run against a local API")
        }
        base = b
        password = p
        UserDefaults.standard.set(base, forKey: APIClient.baseKey)
        OutboxFile.save([])
    }

    override func tearDown() async throws {
        UserDefaults.standard.removeObject(forKey: APIClient.baseKey)
    }

    func testOfflineRecordsReachServerOnceWhenOnline() async throws {
        let store = AppStore()
        try await store.login("zootech", password)
        await store.sync()
        XCTAssertGreaterThan(store.animals.count, 100)
        let cow = try XCTUnwrap(store.animals.first { $0.status == "in_herd" && $0.group != "Сухостой" && $0.sex == "female" })

        // no network: the server address does not answer
        UserDefaults.standard.set("http://127.0.0.1:9/api/v1", forKey: APIClient.baseKey)
        store.enqueue(.movement, animals: [AnimalRef(cow)], summary: "→ Сухостой") { _ in
            ["date": .string(store.asOf), "to_group": "Сухостой", "reason": "тест iOS"]
        }
        let id = store.enqueueAnimal(
            body: ["sex": "female", "inv": .string("\(Int.random(in: 900_000...999_999))"), "group": "Телята до 3 мес",
                   "origin": "own", "birth_date": .string(store.asOf)],
            preview: AnimalListItem(id: "", inv: 1, sex: "female", status: "in_herd", phys: "calf"))
        store.enqueue(.movement, animals: [AnimalRef(store.animal(id)!)], summary: "") { _ in
            ["date": .string(store.asOf), "to_group": "Тёлки 3–6 мес"]
        }
        await store.sync(refresh: false)
        XCTAssertEqual(store.outbox.filter { $0.state == .pending }.count, 3, "records wait offline")
        XCTAssertTrue(store.serverDown)
        XCTAssertNotNil(store.animal(id), "the new animal is usable before it reaches the server")

        // network back
        UserDefaults.standard.set(base, forKey: APIClient.baseKey)
        await store.sync()
        XCTAssertEqual(store.outbox.filter { $0.state == .sent }.count, 3, store.outbox.compactMap(\.error).joined())
        XCTAssertEqual(store.animal(id)?.pendingLocal, nil, "the server's copy replaced the local one")

        // a lost answer: the same record sent again is not written twice
        let sent = try XCTUnwrap(store.outbox.first { $0.kind == .movement && $0.animalID == cow.id })
        let again: EventCreated = try await store.api.send("POST", sent.kind.path(animalID: cow.id), body: sent.requestBody)
        XCTAssertEqual(again.id, sent.clientID)
        XCTAssertEqual(again.replayed, true)

        // cancel within 15 minutes (cleans up the test record)
        try await store.undo(sent.id)
    }

    func testRejectedRecordKeepsServerReason() async throws {
        let store = AppStore()
        try await store.login("zootech", password)
        let gone = AnimalRef(id: UUID().uuidString.lowercased(), label: "000")
        store.enqueue(.pregnancyCheck, animals: [gone], summary: "") { _ in ["date": .string(store.asOf), "result": "open"] }
        await store.sync(refresh: false)
        let item = try XCTUnwrap(store.outbox.last)
        XCTAssertEqual(item.state, .failed)
        XCTAssertNotNil(item.error)
        store.discard(item.id)
    }
}
