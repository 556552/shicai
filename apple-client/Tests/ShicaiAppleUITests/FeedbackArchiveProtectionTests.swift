import Foundation
import XCTest
@testable import ShicaiAppleUI

final class FeedbackArchiveProtectionTests: XCTestCase {
    func testDecryptsSharedWebAndAppleCompatibilityFixture() throws {
        let encrypted = #"{"ciphertext":"FODFy2pJFtX3WgN+YwJBPRj4/UWx95GdYIB55tQbpI1DFeIZjmYXjz7QFw94QZzj8sA3Zi9pux8w","format":"shicai-feedback-encrypted-v1","iterations":210000,"iv":"EBESExQVFhcYGRob","kdf":"PBKDF2-SHA-256","salt":"AAECAwQFBgcICQoLDA0ODw=="}"#
        let archive = try FeedbackArchiveProtection.decode(Data(encrypted.utf8), password: "🔐🔐")

        XCTAssertEqual(archive.objectValue?["version"]?.numberValue, 1)
        XCTAssertEqual(archive.objectValue?["events"]?.arrayValue, [])
    }

    func testUsesTheSameUTF8PasswordBoundaryAsTheWebClient() throws {
        let archive: JSONValue = .object([
            "events": .array([]),
            "settings": .null,
            "version": .number(1),
        ])

        let encrypted = try FeedbackArchiveProtection.encode(archive, password: "🔐🔐")
        XCTAssertEqual(try FeedbackArchiveProtection.decode(encrypted, password: "🔐🔐")["version"]?.numberValue, 1)
    }
}
