import XCTest
@testable import ShicaiAppleUI

final class MaterialCategoryCreationPreferenceTests: XCTestCase {
    private func category(_ id: Int, _ name: String, parentID: Int? = nil) -> MaterialCategory {
        MaterialCategory(.object([
            "id": .number(Double(id)),
            "name": .string(name),
            "parentId": parentID.map { .number(Double($0)) } ?? .null,
        ]))
    }

    func testRemembersDirectoryPerServiceAndRecoversItByPath() throws {
        let suite = "MaterialCategoryCreationPreferenceTests.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let original = [
            category(10, "判断推理"),
            category(20, "图形推理", parentID: 10),
            category(30, "样式规律", parentID: 20),
        ]
        MaterialCategoryCreationPreference.save(
            parentID: 30,
            scope: "http://127.0.0.1:4174|sqlite|a.sqlite3",
            categories: original,
            defaults: defaults
        )
        XCTAssertEqual(
            MaterialCategoryCreationPreference.load(scope: "http://127.0.0.1:4174|sqlite|a.sqlite3", defaults: defaults),
            MaterialCategoryParentPreference(parentID: 30, parentPath: "判断推理 › 图形推理 › 样式规律")
        )
        let restored = [
            category(110, "判断推理"),
            category(120, "图形推理", parentID: 110),
            category(130, "样式规律", parentID: 120),
        ]
        XCTAssertEqual(
            MaterialCategoryCreationPreference.rememberedParentID(
                scope: "http://127.0.0.1:4174|sqlite|a.sqlite3",
                categories: restored,
                defaults: defaults
            ),
            130
        )
        XCTAssertNil(
            MaterialCategoryCreationPreference.rememberedParentID(
                scope: "http://127.0.0.1:9999|sqlite|a.sqlite3",
                categories: restored,
                defaults: defaults
            )
        )
    }
}
