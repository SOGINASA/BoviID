import Foundation
import Security

/// Last server answer per key, on disk (Application Support/cache). Every screen reads from
/// here first, so the app opens and works without a connection; a sync overwrites the files.
enum DiskCache {
    private static let dir: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let d = base.appendingPathComponent("cache", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()

    private static func file(_ key: String) -> URL {
        let safe = key.replacingOccurrences(of: "[^A-Za-z0-9_.-]", with: "_", options: .regularExpression)
        return dir.appendingPathComponent(safe + ".json")
    }

    static func save(_ data: Data, for key: String) {
        try? data.write(to: file(key), options: .atomic)
    }

    static func save<T: Encodable>(_ value: T, for key: String) {
        let enc = JSONEncoder()
        enc.keyEncodingStrategy = .convertToSnakeCase
        if let d = try? enc.encode(value) { save(d, for: key) }
    }

    static func load<T: Decodable>(_ type: T.Type, for key: String) -> T? {
        guard let d = try? Data(contentsOf: file(key)) else { return nil }
        return try? APIClient.decoder.decode(T.self, from: d)
    }

    static func savedAt(_ key: String) -> Date? {
        (try? FileManager.default.attributesOfItem(atPath: file(key).path))?[.modificationDate] as? Date
    }

    static func has(_ key: String) -> Bool { FileManager.default.fileExists(atPath: file(key).path) }

    static func clear() {
        try? FileManager.default.removeItem(at: dir)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    }
}

/// Login and password in the Keychain (this device only), so a sync after the 12-hour session
/// expired can sign in again by itself instead of holding records back until someone notices.
enum Keychain {
    private static let service = "kz.boviid.app.login"

    static func save(login: String, password: String) {
        delete()
        let data = try? JSONEncoder().encode([login, password])
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: "default",
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
            kSecValueData as String: data ?? Data(),
        ]
        SecItemAdd(q as CFDictionary, nil)
    }

    static func load() -> (login: String, password: String)? {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: "default",
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess,
              let d = out as? Data,
              let pair = try? JSONDecoder().decode([String].self, from: d), pair.count == 2
        else { return nil }
        return (pair[0], pair[1])
    }

    static func delete() {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
        ]
        SecItemDelete(q as CFDictionary)
    }
}
