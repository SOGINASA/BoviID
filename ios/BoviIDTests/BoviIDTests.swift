import XCTest
@testable import BoviID

final class OutboxTests: XCTestCase {
    func testRequestBodyCarriesClientID() throws {
        let item = OutboxItem(id: UUID(), kind: .treatment, animalID: "a1", animalLabel: "1034 · Liesl",
                              summary: "", body: ["date": "2026-10-31", "course_days": 3], createdAt: Date())
        guard case .object(let b) = item.requestBody else { return XCTFail("object expected") }
        XCTAssertEqual(b["client_id"], .string(item.id.uuidString.lowercased()))
        XCTAssertEqual(b["date"], .string("2026-10-31"))
        // integers go out as JSON integers, as the server's intValue expects
        let json = String(data: try JSONEncoder().encode(item.requestBody), encoding: .utf8)!
        XCTAssertTrue(json.contains("\"course_days\":3"))
    }

    func testPaths() {
        XCTAssertEqual(RecordKind.pregnancyCheck.path(animalID: "x"), "/animals/x/pregnancy-checks")
        XCTAssertEqual(RecordKind.disposal.path(animalID: "x"), "/animals/x/disposal")
        XCTAssertEqual(RecordKind.animal.path(animalID: "x"), "/animals")
    }

    func testUndoWindow() {
        var item = OutboxItem(id: UUID(), kind: .movement, animalID: "a", animalLabel: "1", summary: "",
                              body: [:], createdAt: Date())
        XCTAssertFalse(item.canUndo)
        item.state = .sent
        item.serverID = "e1"
        item.sentAt = Date().addingTimeInterval(-60)
        XCTAssertTrue(item.canUndo)
        item.sentAt = Date().addingTimeInterval(-16 * 60)
        XCTAssertFalse(item.canUndo)
    }

    func testOutboxRoundTrip() throws {
        let item = OutboxItem(id: UUID(), kind: .calving, animalID: "a", animalLabel: "1", summary: "s",
                              body: ["calf_alive": true, "calf_sex": "female"], createdAt: Date())
        let enc = JSONEncoder(); enc.dateEncodingStrategy = .iso8601
        let dec = JSONDecoder(); dec.dateDecodingStrategy = .iso8601
        let back = try dec.decode([OutboxItem].self, from: enc.encode([item]))
        XCTAssertEqual(back.first?.body["calf_alive"], .bool(true))
        XCTAssertEqual(back.first?.kind, .calving)
    }
}

final class FormatTests: XCTestCase {
    func testDate() {
        XCTAssertEqual(Fmt.date("2026-05-12"), "12.05.2026")
        XCTAssertEqual(Fmt.date(nil), "—")
        XCTAssertEqual(Fmt.addDays("2026-10-31", 3), "2026-11-03")
    }

    func testPluralRussian() {
        L10n.lang = .ru
        XCTAssertEqual(Fmt.count(1, "животное", "животных", "животных"), "1 животное")
        XCTAssertEqual(Fmt.count(2, "корова", "коровы", "коров"), "2 коровы")
        XCTAssertEqual(Fmt.count(11, "корова", "коровы", "коров"), "11 коров")
    }

    func testListItemDecodesServerJSON() throws {
        let json = #"{"id":"x","inv":1001,"inzh":"KZT146509510","name":"Thea","sex":"female","birth_date":"2020-04-14","breed":"Голштинская","group":"Раздой","status":"in_herd","phys":"inseminated","repro_days":1,"lactation_no":5,"dim":72,"last_milk_kg":39.4,"milk_withhold_until":null,"gaps_count":1,"has_alarm":false}"#
        let a = try APIClient.decoder.decode(AnimalListItem.self, from: Data(json.utf8))
        XCTAssertEqual(a.inv, 1001)
        XCTAssertEqual(a.lastMilkKg, 39.4)
        XCTAssertEqual(a.lactationNo, 5)
    }
}
