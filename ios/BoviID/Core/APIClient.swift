import Foundation

struct APIError: Error, LocalizedError, Equatable {
    var status: Int
    var code: String
    var message: String
    var details: [String: String] = [:]

    /// No connection at all: the request never reached the server.
    var isNetwork: Bool { status == 0 }
    /// The server will answer the same way every time: show it to the person, do not retry.
    var isRejected: Bool { (400..<500).contains(status) && status != 401 && status != 408 && status != 429 }

    var errorDescription: String? { message }

    static let network = APIError(status: 0, code: "network",
                                  message: "Нет связи с сервером. Проверьте подключение и повторите.")
}

/// Thin JSON client for the Go API. The session is the `boviid_session` cookie the server
/// sets on login; URLSession keeps it in the shared cookie storage between launches.
final class APIClient: @unchecked Sendable {
    static let defaultBase = "https://foodtrack.beast-inside.kz/bovi/api/v1"
    static let baseKey = "boviid-api-base"

    var base: String {
        let v = UserDefaults.standard.string(forKey: Self.baseKey)?.trimmingCharacters(in: .whitespaces) ?? ""
        return (v.isEmpty ? Self.defaultBase : v).replacingOccurrences(of: "/+$", with: "", options: .regularExpression)
    }

    private let session: URLSession

    static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.keyDecodingStrategy = .convertFromSnakeCase
        return d
    }()

    init() {
        let cfg = URLSessionConfiguration.default
        cfg.timeoutIntervalForRequest = 60
        cfg.timeoutIntervalForResource = 120
        cfg.httpCookieStorage = .shared
        cfg.httpShouldSetCookies = true
        cfg.requestCachePolicy = .reloadIgnoringLocalCacheData
        cfg.waitsForConnectivity = false
        session = URLSession(configuration: cfg)
    }

    func url(_ path: String, _ query: [String: String] = [:]) -> URL {
        var c = URLComponents(string: base + path)!
        if !query.isEmpty {
            c.queryItems = query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
        }
        return c.url!
    }

    /// Raw call: returns the body bytes of a 2xx answer, throws `APIError` otherwise.
    func raw(_ method: String, _ path: String, query: [String: String] = [:], body: JSONValue? = nil) async throws -> Data {
        var req = URLRequest(url: url(path, query))
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.setValue(L10n.lang == .kk ? "kk" : "ru", forHTTPHeaderField: "Accept-Language")
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try JSONEncoder().encode(body)
        }
        let data: Data
        let resp: URLResponse
        do {
            (data, resp) = try await session.data(for: req)
        } catch {
            throw APIError.network
        }
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        if (200..<300).contains(status) {
            // A proxy answering an API path with the web page means the address is wrong.
            if data.first == UInt8(ascii: "<") {
                throw APIError(status: 502, code: "not_api", message: "По этому адресу нет API BoviID")
            }
            return data
        }
        let e = try? Self.decoder.decode(APIErrorBody.self, from: data)
        throw APIError(status: status, code: e?.code ?? "error",
                       message: e?.message ?? "Сервер не ответил. Повторите попытку.",
                       details: e?.details ?? [:])
    }

    func get<T: Decodable>(_ path: String, query: [String: String] = [:]) async throws -> T {
        try decode(try await raw("GET", path, query: query))
    }

    func send<T: Decodable>(_ method: String, _ path: String, body: JSONValue? = nil) async throws -> T {
        try decode(try await raw(method, path, body: body ?? .object([:])))
    }

    func decode<T: Decodable>(_ data: Data) throws -> T {
        do {
            return try Self.decoder.decode(T.self, from: data)
        } catch {
            throw APIError(status: 502, code: "bad_response", message: "Сервер прислал неожиданный ответ")
        }
    }

    func clearSession() {
        for c in HTTPCookieStorage.shared.cookies ?? [] { HTTPCookieStorage.shared.deleteCookie(c) }
    }
}
