import Foundation
import XCTest
@testable import ShicaiAppleUI

final class RemoteServiceConnectionTests: XCTestCase {
    @MainActor
    func testDetachedRemoteClientIsNotReconnectedToDesktopService() async {
        let remote = BackendEndpoint(baseURL: URL(string: "https://example.com")!)
        let client = BackendClient(endpoint: remote)
        let registry = DesktopServiceClientRegistry()
        registry.register(client)
        registry.unregister(client)

        let result = await registry.reconnectAll(
            endpoint: BackendEndpoint(baseURL: URL(string: "http://127.0.0.1:1")!),
            password: "local-test-password"
        )
        let currentURL = await client.configuredBaseURL()
        XCTAssertEqual(result.attemptedCount, 0)
        XCTAssertEqual(currentURL, remote.baseURL)
        XCTAssertFalse(registry.hasActiveClients)
    }

    @MainActor
    func testDetachingOneWindowPreservesOtherLocalWindows() {
        let registry = DesktopServiceClientRegistry()
        let remoteClient = BackendClient()
        let localClient = BackendClient()
        registry.register(remoteClient)
        registry.register(localClient)
        registry.unregister(remoteClient)
        registry.unregister(remoteClient)
        XCTAssertEqual(registry.activeClientCount, 1)
        XCTAssertTrue(registry.hasActiveClients)
    }
}
