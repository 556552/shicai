import Foundation
import Security
import ShicaiClipboardCore

enum HelperKeychain {
    private static let service = "com.lishihe.random-token-studio.clipboard-helper"
    static func read(_ account: String) throws -> Data? {
        var result: CFTypeRef?
        let status = SecItemCopyMatching([kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: account, kSecReturnData: true, kSecMatchLimit: kSecMatchLimitOne] as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess else { throw ClipboardHelperError.storage("钥匙串读取失败（\(status)），请解锁登录钥匙串后重试") }
        return result as? Data
    }
    static func write(_ account: String, _ data: Data) throws {
        let query: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: account]
        let update = SecItemUpdate(query as CFDictionary, [kSecValueData: data] as CFDictionary)
        if update == errSecItemNotFound {
            var attributes = query; attributes[kSecValueData] = data
            attributes[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            let status = SecItemAdd(attributes as CFDictionary, nil)
            guard status == errSecSuccess else { throw ClipboardHelperError.storage("钥匙串保存失败（\(status)）") }; return
        }
        guard update == errSecSuccess else { throw ClipboardHelperError.storage("钥匙串更新失败（\(update)）") }
    }
    static func delete(_ account: String) throws {
        let status = SecItemDelete([kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: account] as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw ClipboardHelperError.storage("钥匙串删除失败（\(status)）") }
    }
    static func deleteAll() throws {
        let status = SecItemDelete([kSecClass: kSecClassGenericPassword, kSecAttrService: service] as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw ClipboardHelperError.storage("钥匙串清理失败（\(status)）") }
    }
    static func randomData(_ count: Int) throws -> Data {
        var bytes = [UInt8](repeating: 0, count: count)
        guard SecRandomCopyBytes(kSecRandomDefault, count, &bytes) == errSecSuccess else { throw ClipboardHelperError.storage("无法生成安全随机密钥") }
        return Data(bytes)
    }
    static func encryptionKey() throws -> Data {
        if let key = try read("outbox-key-v1") { return key }
        let key = try randomData(32); try write("outbox-key-v1", key); return key
    }
}