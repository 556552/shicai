import Foundation
import XCTest
@testable import ShicaiClipboardCore

final class PairingRecoveryTests: XCTestCase {
    private let pairingId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
    private let deviceId = "11111111-2222-3333-4444-555555555555"

    func testLostClaimReplyReusesPersistedIdentityForNormalizedInput() throws {
        let original = HelperCredential(server: "https://example.invalid", claim: HelperPairClaim(pairingId: " \(pairingId.uppercased())\n", pairingCode: " 0123-ABCD-4567-EFAB\n", deviceId: deviceId, refreshToken: "stable-refresh-secret", agentVersion: "fixture"))
        let pending = try helperDecoder().decode(HelperCredential.self, from: helperEncoder().encode(original))
        XCTAssertEqual(pending.claim.pairingId, pairingId)
        XCTAssertEqual(pending.claim.pairingCode, "0123-ABCD-4567-EFAB")
        // Lost HTTP replies resume the pre-request identity, even when input formatting changes.
        XCTAssertTrue(pending.claim.normalizedIdentityMatches(pairingId: "\n\(pairingId.uppercased()) ", pairingCode: " 0123abcd4567efab\n"))
        XCTAssertEqual(pending.claim.deviceId, deviceId)
        XCTAssertEqual(pending.claim.refreshToken, original.claim.refreshToken)
    }

    func testChangedPairingNeverReusesPendingIdentity() {
        let pending = HelperPairClaim(pairingId: pairingId, pairingCode: "0123-ABCD-4567-EFAB", deviceId: deviceId, refreshToken: "stable-refresh-secret", agentVersion: "fixture")
        XCTAssertFalse(pending.normalizedIdentityMatches(pairingId: "bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee", pairingCode: pending.pairingCode))
        XCTAssertFalse(pending.normalizedIdentityMatches(pairingId: pairingId, pairingCode: "0123-ABCD-4567-EFAC"))
    }
}