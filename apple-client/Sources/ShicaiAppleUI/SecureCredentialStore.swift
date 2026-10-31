import Foundation
import Security

protocol SecureCredentialStoreAdapter {
    func copyMatching(_ query: [String: Any]) -> (status: OSStatus, data: Data?)
    func update(_ query: [String: Any], attributes: [String: Any]) -> OSStatus
    func add(_ attributes: [String: Any]) -> OSStatus
    func delete(_ query: [String: Any]) -> OSStatus
}

private struct SystemSecureCredentialStoreAdapter: SecureCredentialStoreAdapter {
    func copyMatching(_ query: [String: Any]) -> (status: OSStatus, data: Data?) {
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        return (status, item as? Data)
    }

    func update(_ query: [String: Any], attributes: [String: Any]) -> OSStatus {
        SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
    }

    func add(_ attributes: [String: Any]) -> OSStatus {
        SecItemAdd(attributes as CFDictionary, nil)
    }

    func delete(_ query: [String: Any]) -> OSStatus {
        SecItemDelete(query as CFDictionary)
    }
}

enum SecureCredentialStore {
    private static let service = "com.lishihe.random-token-studio.apple"
    private static func account(for baseURL: URL) -> String {
        var scope = URLComponents(url: baseURL, resolvingAgainstBaseURL: true)
        scope?.scheme = baseURL.scheme?.lowercased()
        scope?.host = baseURL.host?.lowercased()
        if (scope?.scheme == "https" && scope?.port == 443) || (scope?.scheme == "http" && scope?.port == 80) {
            scope?.port = nil
        }
        scope?.user = nil; scope?.password = nil; scope?.query = nil; scope?.fragment = nil
        var path = scope?.percentEncodedPath ?? ""
        while path.hasSuffix("/") { path.removeLast() }
        scope?.percentEncodedPath = path
        // 密码绑定规范化服务地址；旧版无归属凭据不自动迁移，首次升级需重新输入。
        return "remote-service-password:\(scope?.string ?? baseURL.absoluteString)"
    }

    static func loadPassword(for baseURL: URL) -> String {
        loadPassword(for: baseURL, adapter: SystemSecureCredentialStoreAdapter())
    }

    static func loadPassword(for baseURL: URL, adapter: any SecureCredentialStoreAdapter) -> String {
        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account(for: baseURL),
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        let result = adapter.copyMatching(query)
        guard result.status == errSecSuccess, let data = result.data else { return "" }
        return String(data: data, encoding: .utf8) ?? ""
    }

    static func savePassword(_ password: String, for baseURL: URL) throws {
        try savePassword(password, for: baseURL, adapter: SystemSecureCredentialStoreAdapter())
    }

    static func savePassword(_ password: String, for baseURL: URL, adapter: any SecureCredentialStoreAdapter) throws {
        let key: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account(for: baseURL),
        ]
        if password.isEmpty {
            let status = adapter.delete(key)
            guard status == errSecSuccess || status == errSecItemNotFound else {
                throw saveError(status)
            }
            return
        }

        let passwordData = Data(password.utf8)
        let updateStatus = adapter.update(key, attributes: [kSecValueData as String: passwordData])
        if updateStatus == errSecSuccess { return }
        guard updateStatus == errSecItemNotFound else {
            throw saveError(updateStatus)
        }

        var value = key
        value[kSecValueData as String] = passwordData
        value[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = adapter.add(value)
        if status == errSecDuplicateItem {
            let retryStatus = adapter.update(key, attributes: [kSecValueData as String: passwordData])
            guard retryStatus == errSecSuccess else { throw saveError(retryStatus) }
            return
        }
        guard status == errSecSuccess else {
            throw saveError(status)
        }
    }

    private static func saveError(_ status: OSStatus) -> NSError {
        NSError(domain: NSOSStatusErrorDomain, code: Int(status), userInfo: [
            NSLocalizedDescriptionKey: "无法安全保存访问凭据",
        ])
    }
}

enum BackendEndpointPolicy {
    static func validatedURL(_ value: String) throws -> URL {
        guard let url = URL(string: value.trimmingCharacters(in: .whitespacesAndNewlines)),
              let scheme = url.scheme?.lowercased(), let host = url.host?.lowercased(), !host.isEmpty else {
            throw BackendClientError.unconfigured
        }
        if scheme == "https" { return url }
        guard scheme == "http", isLocalHost(host) else {
            throw BackendClientError.rejected(status: 0, message: "公网数据服务必须使用 HTTPS", requestID: "")
        }
        return url
    }

    private static func isLocalHost(_ host: String) -> Bool {
        if host == "localhost" || host == "127.0.0.1" || host == "::1" || host.hasSuffix(".local") { return true }
        let parts = host.split(separator: ".").compactMap { Int($0) }
        guard parts.count == 4, parts.allSatisfy({ (0...255).contains($0) }) else { return false }
        return parts[0] == 10
            || (parts[0] == 172 && (16...31).contains(parts[1]))
            || (parts[0] == 192 && parts[1] == 168)
            || (parts[0] == 169 && parts[1] == 254)
    }
}
