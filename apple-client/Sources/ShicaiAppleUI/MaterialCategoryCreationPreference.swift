import Foundation

struct MaterialCategoryParentPreference: Codable, Equatable {
    let parentID: Int?
    let parentPath: String
}

enum MaterialCategoryCreationPreference {
    private static let storagePrefix = "apple.materialCategoryCreationParent.v1"

    static func dataSourceScope(serviceURL: String, database: DatabaseConfiguration) -> String {
        let service = serviceURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let endpoint = service.isEmpty ? "desktop-local" : service
        if database.driver == "sqlite" { return "\(endpoint)|sqlite|\(database.path)" }
        return "\(endpoint)|mysql|\(database.host)|\(database.port)|\(database.user)|\(database.database)"
    }

    static func rememberedParentID(
        scope: String,
        categories: [MaterialCategory],
        defaults: UserDefaults = .standard
    ) -> Int? {
        guard let preference = load(scope: scope, defaults: defaults) else { return nil }
        guard let storedID = preference.parentID else { return nil }
        if categories.contains(where: { $0.id == storedID }) { return storedID }
        let matches = categories.filter { categoryPath(categories, $0.id) == preference.parentPath }
        guard matches.count == 1, let restoredID = matches.first?.id else {
            defaults.removeObject(forKey: storageKey(scope))
            return nil
        }
        save(parentID: restoredID, scope: scope, categories: categories, defaults: defaults)
        return restoredID
    }

    static func save(
        parentID: Int?,
        scope: String,
        categories: [MaterialCategory],
        defaults: UserDefaults = .standard
    ) {
        let preference = MaterialCategoryParentPreference(
            parentID: parentID,
            parentPath: parentID.map { categoryPath(categories, $0) } ?? "根分类"
        )
        guard let data = try? JSONEncoder().encode(preference) else { return }
        defaults.set(data, forKey: storageKey(scope))
    }

    static func load(scope: String, defaults: UserDefaults = .standard) -> MaterialCategoryParentPreference? {
        guard let data = defaults.data(forKey: storageKey(scope)) else { return nil }
        return try? JSONDecoder().decode(MaterialCategoryParentPreference.self, from: data)
    }

    static func categoryPath(_ categories: [MaterialCategory], _ categoryID: Int) -> String {
        let byID = Dictionary(uniqueKeysWithValues: categories.map { ($0.id, $0) })
        var names: [String] = []
        var current = byID[categoryID]
        var visited: Set<Int> = []
        while let category = current, visited.insert(category.id).inserted {
            names.insert(category.name, at: 0)
            current = category.parentID.flatMap { byID[$0] }
        }
        return names.joined(separator: " › ")
    }

    private static func storageKey(_ scope: String) -> String {
        return "\(storagePrefix).\(Data(scope.utf8).base64EncodedString())"
    }
}
