import Foundation

#if DEBUG
extension WorkspaceStore {
    func installNativeTestFixture() {
        let createdAt = "2026-07-22 09:00:00"
        let testVariant = ProcessInfo.processInfo.environment["SHICAI_UI_TEST_VARIANT"] ?? "standard"
        snapshot = WorkspaceSnapshot(.object([
            "status": .object(["ok": .bool(true), "message": .string("原生验收数据")]),
            "dbConfig": .object([
                "driver": .string("sqlite"), "path": .string("server-data/random-token-studio.sqlite3"),
                "host": .string(""), "port": .number(0), "user": .string(""), "database": .string("random_token_studio"),
            ]),
            "settings": .object([
                "defaultAllowRepeat": .bool(false),
                "memoryEnabled": .bool(true),
                "quoteSpotlightMode": .string("daily"),
                "quoteSpotlightVisibility": .string("auto"),
                "quoteSpotlightGroupId": .number(1),
                "theme": .string(testVariant.hasPrefix("dark") ? "dark" : "light"),
            ]),
            "groups": .array([
                .object(["id": .number(1), "name": .string("默认素材库"), "itemCount": .number(3), "enabledCount": .number(3)]),
                .object(["id": .number(2), "name": .string("核心方法"), "itemCount": .number(1), "enabledCount": .number(1)]),
            ]),
            "activeGroupId": .number(1),
            "items": .array([
                fixtureMaterial(id: 1, value: "先确认问题边界，再选择最小但完整的实现路径。", createdAt: createdAt),
                fixtureMaterial(id: 2, value: "界面层使用系统控件，业务规则保持单一事实来源。", createdAt: createdAt),
                fixtureMaterial(id: 3, value: "所有发布结论必须附带可复现的证据。", createdAt: createdAt),
            ]),
            "history": .array([
                .object([
                    "id": .number(1), "groupId": .number(1), "groupName": .string("默认素材库"),
                    "sourceLabel": .string("默认素材库"), "countRequested": .number(3), "favorite": .bool(true),
                    "resultPreview": .string("先确认问题边界\n界面层使用系统控件\n所有发布结论必须附带证据"),
                    "createdAt": .string(createdAt),
                ]),
            ]),
            "quoteGroups": .array([
                .object(["id": .number(1), "name": .string("产品原则"), "itemCount": .number(2)]),
            ]),
            "quoteItems": .array([
                .object(["id": .number(1), "groupId": .number(1), "value": .string("复杂性应当由系统承担，而不是交给使用者。"), "enabled": .bool(true), "pinned": .bool(true), "weight": .number(1), "clickCount": .number(8), "tags": .array([])]),
                .object(["id": .number(2), "groupId": .number(1), "value": .string("像素精度最终服务于清晰、可达和可信。"), "enabled": .bool(true), "pinned": .bool(false), "weight": .number(1), "clickCount": .number(3), "tags": .array([])]),
            ]),
            "memory": .object([
                "dueReviews": .array([
                    .object([
                        "id": .number(1), "planId": .number(1), "historyId": .number(1), "groupId": .number(1),
                        "groupName": .string("默认素材库"), "resultPreview": .string("主动回忆：发布结论需要哪些证据？"),
                        "intervalLabel": .string("10 分钟"), "memoryState": .string("learning"), "status": .string("pending"),
                        "effectiveDueAt": .string(createdAt),
                    ]),
                ]),
                "upcomingReviews": .array([]),
            ]),
        ]))
        selectedGroupID = 1
        selectedQuoteGroupID = 1
        quoteSpotlight = QuoteItem(.object([
            "id": .number(1), "groupId": .number(1),
            "value": .string("复杂性应当由系统承担，而不是交给使用者。"),
            "enabled": .bool(true), "pinned": .bool(true), "weight": .number(1), "clickCount": .number(8),
        ]))
        serviceDescription = "原生验收数据"
        feedbackState = AppleFeedbackState(.object([
            "settings": .object(["enabled": .bool(true), "trainingReminders": .bool(true)]),
            "events": .array([
                fixtureFeedbackEvent(id: "fixture-prediction", stage: "prediction", phase: "intent", value: "predicted", note: "把任务拆成可独立验证的三步", createdAt: "2026-07-22T09:00:00.000Z", meta: ["goal": .string("验证实现路径"), "confidence": .number(70)]),
                fixtureFeedbackEvent(id: "fixture-result", stage: "result", phase: "outcome", value: "partial", note: "前两步通过，发布验证仍需补齐", createdAt: "2026-07-22T10:00:00.000Z"),
                fixtureFeedbackEvent(id: "fixture-calibration", stage: "calibration", phase: "assessment", value: "calibrated", note: "低估了签名环境的差异", createdAt: "2026-07-22T10:05:00.000Z"),
                fixtureFeedbackEvent(id: "fixture-adjustment", stage: "adjustment", phase: "action", value: "adjusted", note: "下次先验证发布环境", createdAt: "2026-07-22T10:10:00.000Z", meta: ["followUpAt": .string("2026-07-23T10:10:00.000Z")]),
            ]),
        ]))
        importSessions = [ImportSession(.object([
            "id": .number(1), "sourceFileName": .string("apple-native.md"), "targetGroupName": .string("默认素材库"),
            "status": .string("completed"), "totalCount": .number(3), "savedCount": .number(3), "failedCount": .number(0),
            "updatedAt": .string(createdAt),
        ]))]
        backgrounds = [BackgroundAsset(.object([
            "id": .number(1), "title": .string("晨雾"), "fileName": .string("morning-mist.jpg"),
            "mimeType": .string("image/jpeg"), "fileSize": .number(1_048_576),
            "enabled": .bool(true), "weight": .number(1.5), "motionPreset": .string("soft"),
            "tags": .array([.string("自然"), .string("宁静")]),
        ]))]
        if ProcessInfo.processInfo.environment["SHICAI_UI_TEST_PRESENTATION"] == "1" {
            generationValues = snapshot.materials.map(\.value)
            generationItems = snapshot.materials
        }
        if let rawSection = ProcessInfo.processInfo.environment["SHICAI_UI_TEST_SECTION"],
           let section = WorkspaceSection(rawValue: rawSection) {
            selectedSection = section
        }
    }
}

private func fixtureMaterial(id: Int, value: String, createdAt: String) -> JSONValue {
    .object([
        "id": .number(Double(id)), "groupId": .number(1), "itemType": .string("text"),
        "title": .string("验收素材 \(id)"), "value": .string(value), "tags": .array([.string("native")]),
        "enabled": .bool(true), "favorite": .bool(id == 1), "pinned": .bool(false), "weight": .number(1),
        "updatedAt": .string(createdAt),
    ])
}

private func fixtureFeedbackEvent(
    id: String,
    stage: String,
    phase: String,
    value: String,
    note: String,
    createdAt: String,
    meta: [String: JSONValue] = [:]
) -> JSONValue {
    .object([
        "id": .string(id), "loopId": .string("fixture-feedback-loop"), "context": .string("work"),
        "phase": .string(phase), "source": .string("explicit"), "label": .string("反馈训练"),
        "value": .string(value), "note": .string(note), "createdAt": .string(createdAt),
        "meta": .object(meta.merging(["training": .bool(true), "trainingStage": .string(stage)]) { current, _ in current }),
    ])
}
#endif
