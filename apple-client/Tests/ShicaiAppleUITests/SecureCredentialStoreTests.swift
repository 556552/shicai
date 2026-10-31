import Security
import XCTest
@testable import ShicaiAppleUI

final class SecureCredentialStoreTests: XCTestCase {
    private let serviceURL = URL(string: "https://example.com")!
    func testExistingPasswordIsUpdatedWithoutDeleteOrAdd() throws {
        let adapter = CredentialStoreAdapterStub(updateStatus: errSecSuccess)

        try SecureCredentialStore.savePassword("updated", for: serviceURL, adapter: adapter)

        XCTAssertEqual(adapter.calls, [.update])
        XCTAssertEqual(adapter.updatedPassword, "updated")
    }

    func testMissingPasswordIsAddedAfterUpdateReportsNotFound() throws {
        let adapter = CredentialStoreAdapterStub(updateStatus: errSecItemNotFound)

        try SecureCredentialStore.savePassword("new-password", for: serviceURL, adapter: adapter)

        XCTAssertEqual(adapter.calls, [.update, .add])
        XCTAssertEqual(adapter.addedPassword, "new-password")
    }

    func testConcurrentAddConflictRetriesTheUpdateWithoutDeleting() throws {
        let adapter = CredentialStoreAdapterStub(
            updateStatus: errSecItemNotFound,
            retryUpdateStatus: errSecSuccess,
            addStatus: errSecDuplicateItem
        )

        try SecureCredentialStore.savePassword("winner", for: serviceURL, adapter: adapter)

        XCTAssertEqual(adapter.calls, [.update, .add, .update])
        XCTAssertEqual(adapter.updatedPassword, "winner")
    }

    func testUpdateFailurePreservesExistingPassword() {
        let adapter = CredentialStoreAdapterStub(updateStatus: errSecInteractionNotAllowed)

        XCTAssertThrowsError(try SecureCredentialStore.savePassword("replacement", for: serviceURL, adapter: adapter)) { error in
            XCTAssertEqual((error as NSError).code, Int(errSecInteractionNotAllowed))
        }
        XCTAssertEqual(adapter.calls, [.update])
    }

    func testEmptyPasswordOnlyDeletesCredential() throws {
        let adapter = CredentialStoreAdapterStub(updateStatus: errSecSuccess)

        try SecureCredentialStore.savePassword("", for: serviceURL, adapter: adapter)

        XCTAssertEqual(adapter.calls, [.delete])
    }

    func testPasswordLoadUsesInjectedAdapter() {
        let adapter = CredentialStoreAdapterStub(
            updateStatus: errSecSuccess,
            copyResult: (errSecSuccess, Data("stored".utf8))
        )

        XCTAssertEqual(SecureCredentialStore.loadPassword(for: serviceURL, adapter: adapter), "stored")
        XCTAssertEqual(adapter.calls, [.copy])
    }
    func testPasswordsAreIsolatedByServiceAndNormalizedAddress() throws {
        let adapter = ScopedCredentialStoreAdapter()
        let first = URL(string: "https://example.com/project")!
        let equivalent = URL(string: "https://EXAMPLE.com:443/project/")!
        let otherHost = URL(string: "https://other.example/project")!
        let otherProject = URL(string: "https://example.com/other-project")!
        let otherPort = URL(string: "https://example.com:8443/project")!
        try SecureCredentialStore.savePassword("private-password", for: first, adapter: adapter)
        XCTAssertEqual(SecureCredentialStore.loadPassword(for: equivalent, adapter: adapter), "private-password")
        for url in [otherHost, otherProject, otherPort] {
            XCTAssertEqual(SecureCredentialStore.loadPassword(for: url, adapter: adapter), "")
        }
        try SecureCredentialStore.savePassword("", for: otherHost, adapter: adapter)
        XCTAssertEqual(SecureCredentialStore.loadPassword(for: first, adapter: adapter), "private-password")
    }

    func testUnboundLegacyPasswordIsNotSentToAnyService() {
        let adapter = ScopedCredentialStoreAdapter()
        adapter.values["remote-service-password"] = Data("legacy-password".utf8)
        XCTAssertEqual(SecureCredentialStore.loadPassword(for: serviceURL, adapter: adapter), "")
    }

}

private final class CredentialStoreAdapterStub: SecureCredentialStoreAdapter {
    enum Call: Equatable {
        case copy
        case update
        case add
        case delete
    }

    private var updateStatuses: [OSStatus]
    private let addStatus: OSStatus
    private let copyResult: (OSStatus, Data?)
    private(set) var calls: [Call] = []
    private(set) var updatedPassword: String?
    private(set) var addedPassword: String?

    init(
        updateStatus: OSStatus,
        retryUpdateStatus: OSStatus? = nil,
        addStatus: OSStatus = errSecSuccess,
        copyResult: (OSStatus, Data?) = (errSecItemNotFound, nil)
    ) {
        updateStatuses = [updateStatus] + (retryUpdateStatus.map { [$0] } ?? [])
        self.addStatus = addStatus
        self.copyResult = copyResult
    }

    func copyMatching(_ query: [String: Any]) -> (status: OSStatus, data: Data?) {
        calls.append(.copy)
        return copyResult
    }

    func update(_ query: [String: Any], attributes: [String: Any]) -> OSStatus {
        calls.append(.update)
        updatedPassword = password(in: attributes)
        return updateStatuses.count > 1 ? updateStatuses.removeFirst() : updateStatuses[0]
    }

    func add(_ attributes: [String: Any]) -> OSStatus {
        calls.append(.add)
        addedPassword = password(in: attributes)
        return addStatus
    }

    func delete(_ query: [String: Any]) -> OSStatus {
        calls.append(.delete)
        return errSecSuccess
    }

    private func password(in attributes: [String: Any]) -> String? {
        guard let data = attributes[kSecValueData as String] as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }
}

private final class ScopedCredentialStoreAdapter: SecureCredentialStoreAdapter {
    var values: [String: Data] = [:]

    func copyMatching(_ query: [String: Any]) -> (status: OSStatus, data: Data?) {
        let value = values[query[kSecAttrAccount as String] as! String]
        return (value == nil ? errSecItemNotFound : errSecSuccess, value)
    }

    func update(_ query: [String: Any], attributes: [String: Any]) -> OSStatus {
        let key = query[kSecAttrAccount as String] as! String
        guard values[key] != nil else { return errSecItemNotFound }
        values[key] = attributes[kSecValueData as String] as? Data
        return errSecSuccess
    }

    func add(_ attributes: [String: Any]) -> OSStatus {
        values[attributes[kSecAttrAccount as String] as! String] = attributes[kSecValueData as String] as? Data
        return errSecSuccess
    }

    func delete(_ query: [String: Any]) -> OSStatus {
        values[query[kSecAttrAccount as String] as! String] = nil
        return errSecSuccess
    }
}