import XCTest
@testable import ShicaiAppleUI

final class JSONValueTests: XCTestCase {
    func testRoundTripsNestedPayload() throws {
        let original: JSONValue = .object([
            "name": .string("蓍蔡"),
            "count": .number(3),
            "enabled": .bool(true),
            "values": .array([.string("甲"), .null]),
        ])
        let data = try JSONEncoder().encode(original)
        XCTAssertEqual(try JSONDecoder().decode(JSONValue.self, from: data), original)
    }

    func testIntegerProjectionRequiresFiniteExactValue() {
        XCTAssertEqual(JSONValue.number(42).intValue, 42)
        XCTAssertEqual(JSONValue.number(Double(Int.min)).intValue, Int.min)
        XCTAssertNil(JSONValue.number(Double(Int.max)).intValue)
        XCTAssertNil(JSONValue.number(1.5).intValue)
        XCTAssertNil(JSONValue.number(1e100).intValue)
        XCTAssertNil(JSONValue.number(.infinity).intValue)
        XCTAssertNil(JSONValue.number(.nan).intValue)
    }

    func testGeneratedContractContainsCoreCommands() {
        XCTAssertTrue(BackendCommand.allCases.contains(.load_app_data))
        XCTAssertTrue(BackendCommand.generate_random_selection.isRetryable)
        XCTAssertFalse(BackendCommand.save_app_settings.isRetryable)
    }

    func testMaterialVersionAndMetadataProjection() {
        let item = MaterialItem(.object([
            "id": .number(7), "groupId": .number(3), "value": .string("当前内容"),
            "note": .string("个人备注"), "favorite": .bool(true), "pinned": .bool(true),
        ]))
        XCTAssertEqual(item.note, "个人备注")
        XCTAssertTrue(item.favorite)
        XCTAssertTrue(item.pinned)

        let version = MaterialVersion(.object([
            "id": .number(11), "action": .string("update_item"), "actorLabel": .string("测试用户"),
            "createdAt": .string("2026-07-22 21:00:00"),
            "before": .object(["value": .string("旧内容")]),
            "after": .object(["value": .string("当前内容")]),
        ]))
        XCTAssertEqual(version.preview, "旧内容")
        XCTAssertTrue(version.canRestore)
    }

    func testSearchIndexOverviewProjection() {
        let overview = SearchIndexOverview(.object([
            "enabled": .bool(true), "status": .string("indexing"), "pendingCount": .number(4),
            "counts": .object(["documents": .number(12), "embeddings": .number(28)]),
            "lastError": .string("模型暂不可用"),
        ]))
        XCTAssertTrue(overview.enabled)
        XCTAssertEqual(overview.status, "indexing")
        XCTAssertEqual(overview.pendingCount, 4)
        XCTAssertEqual(overview.documentCount, 12)
        XCTAssertEqual(overview.embeddingCount, 28)
        XCTAssertEqual(overview.lastError, "模型暂不可用")
    }

    func testComplexMaterialDetailAndAssetProjection() {
        let detail = MaterialDetail(.object([
            "item": .object([
                "id": .number(21), "groupId": .number(3), "itemType": .string("mixed"),
                "title": .string("活动海报"), "value": .string("正文"), "assetCount": .number(2),
            ]),
            "assets": .array([
                .object([
                    "id": .number(31), "itemId": .number(21), "fileName": .string("cover.png"),
                    "mimeType": .string("image/png"), "fileSize": .number(2048), "sortOrder": .number(0),
                    "url": .string("/api/media/material/31/original"),
                    "thumbnailUrl": .string("/api/media/material/31/thumbnail"),
                ]),
                .object([
                    "id": .number(32), "itemId": .number(21), "fileName": .string("detail.webp"),
                    "mimeType": .string("image/webp"), "fileSize": .number(1024), "sortOrder": .number(1),
                ]),
            ]),
        ]))
        XCTAssertEqual(detail.item.type, "mixed")
        XCTAssertEqual(detail.item.assetCount, 2)
        XCTAssertEqual(detail.assets.map(\.id), [31, 32])
        XCTAssertEqual(detail.assets.first?.thumbnailPath, "/api/media/material/31/thumbnail")

        let upload = MaterialImageUpload(fileName: "new.gif", mimeType: "image/gif", data: Data([1, 2, 3]))
        XCTAssertEqual(upload.data.count, 3)
        XCTAssertEqual(upload.mimeType, "image/gif")
    }

    func testMemoryReviewAndTextExportProjection() {
        let review = MemoryReview(.object([
            "id": .number(4), "planId": .number(8), "historyId": .number(12),
            "resultPreview": .string("复习内容"), "note": .string("记忆备注"),
            "reviewCount": .number(5), "lapseCount": .number(2), "retrievability": .number(0.86),
        ]))
        XCTAssertEqual(review.planID, 8)
        XCTAssertEqual(review.historyID, 12)
        XCTAssertEqual(review.note, "记忆备注")
        XCTAssertEqual(review.retrievability, 0.86, accuracy: 0.001)

        let exported = ExportedTextFile(.object([
            "fileName": .string("reviews.csv"), "content": .string("a,b"),
        ]), defaultFileName: "fallback.csv")
        XCTAssertEqual(exported.fileName, "reviews.csv")
        XCTAssertEqual(exported.content, "a,b")
    }

    func testImportSessionDetailProjection() {
        let session = ImportSession(.object([
            "id": .number(18), "sourceFileName": .string("library.md"), "sourceType": .string("markdown"),
            "status": .string("failed"), "priority": .number(6), "totalCount": .number(2),
            "savedCount": .number(1), "failedCount": .number(1), "errorMessage": .string("一项失败"),
            "items": .array([
                .object([
                    "id": .number(41), "sessionId": .number(18), "clientItemId": .string("line-2"),
                    "status": .string("failed"), "itemType": .string("text"), "title": .string("第二项"),
                    "textPreview": .string("第二项内容"), "errorMessage": .string("保存失败"), "retryCount": .number(2),
                ]),
            ]),
        ]))
        XCTAssertEqual(session.fileName, "library.md")
        XCTAssertEqual(session.priority, 6)
        XCTAssertEqual(session.items.count, 1)
        XCTAssertEqual(session.items.first?.sessionID, 18)
        XCTAssertEqual(session.items.first?.errorMessage, "保存失败")
        XCTAssertEqual(session.items.first?.retryCount, 2)

        let staged = ImportStagedAsset(.object([
            "fileName": .string("page-1.png"), "mimeType": .string("image/png"),
            "fileSize": .number(3), "assetIndex": .number(2),
            "dataUrl": .string("data:image/png;base64,AQID"),
        ]))
        XCTAssertEqual(staged.id, "2:page-1.png")
        XCTAssertEqual(staged.data, Data([1, 2, 3]))
    }

    func testHistoryAndGovernanceProjection() {
        let history = GenerationHistory(.object([
            "id": .number(12), "resultName": .string("周会抽取"), "resultPreview": .string("甲\n乙"),
            "countRequested": .number(2), "allowRepeat": .bool(false), "outputFormat": .string("lines"),
            "includeIndex": .bool(true), "hasMedia": .bool(true), "resultLength": .number(3),
        ]))
        XCTAssertEqual(history.resultName, "周会抽取")
        XCTAssertTrue(history.hasMedia)
        XCTAssertFalse(history.allowRepeat)

        let detail = HistoryDetail(.object([
            "text": .string("甲\n乙"),
            "assets": .array([.object([
                "id": .number(9), "itemId": .number(3), "fileName": .string("card.png"),
                "url": .string("/media/history/9"), "thumbnailUrl": .string("/media/history/9?variant=thumbnail"),
            ])]),
        ]))
        XCTAssertEqual(detail.assets.first?.itemID, 3)
        XCTAssertEqual(detail.assets.first?.fileName, "card.png")

        let audit = AccessAuditState(.object([
            "access": .object(["required": .bool(true), "readOnly": .bool(true), "writable": .bool(true)]),
            "sessions": .array([.object([
                "id": .string("current"), "current": .bool(true), "lastIp": .string("127.0.0.1"),
                "lastUserAgent": .string("ShicaiMac"), "deviceName": .string("测试手表"),
                "lastTransport": .string("direct"), "pendingCount": .number(2),
                "retryCount": .number(1), "syncCount": .number(8),
            ])]),
            "failures": .array([]), "lockedSources": .array([.object(["key": .string("ip:blocked")])]),
        ]))
        XCTAssertTrue(audit.required)
        XCTAssertTrue(audit.readOnly)
        XCTAssertEqual(audit.sessions.first?.ip, "127.0.0.1")
        XCTAssertEqual(audit.sessions.first?.deviceName, "测试手表")
        XCTAssertEqual(audit.sessions.first?.lastTransport, "direct")
        XCTAssertEqual(audit.sessions.first?.pendingCount, 2)
        XCTAssertEqual(audit.sessions.first?.retryCount, 1)
        XCTAssertEqual(audit.sessions.first?.syncCount, 8)
        XCTAssertEqual(audit.lockedSourceCount, 1)
    }

    func testLibraryCategoryAndTagProjection() {
        let category = MaterialCategory(.object([
            "id": .number(5), "name": .string("工作"), "sortOrder": .number(1),
            "parentId": .number(2), "directGroupCount": .number(1), "directItemCount": .number(20),
            "groupCount": .number(3), "itemCount": .number(80), "childCount": .number(2), "depth": .number(1),
        ]))
        XCTAssertEqual(category.name, "工作")
        XCTAssertEqual(category.parentID, 2)
        XCTAssertEqual(category.directGroupCount, 1)
        XCTAssertEqual(category.childCount, 2)
        XCTAssertEqual(category.depth, 1)
        XCTAssertEqual(category.itemCount, 80)

        let tag = TagCenterEntry(.object([
            "id": .number(9), "name": .string("重点"), "color": .string("#ff3b30"),
            "groupName": .string("状态"), "materialCount": .number(12), "quoteCount": .number(4),
            "materialGroupCount": .number(2), "quoteGroupCount": .number(1), "totalCount": .number(16),
        ]))
        XCTAssertEqual(tag.totalCount, 16)
        XCTAssertEqual(tag.groupName, "状态")

        let rule = AutoTagRule(.object([
            "id": .number(3), "name": .string("紧急事项"), "sourceType": .string("all"),
            "matchMode": .string("contains"), "pattern": .string("紧急"),
            "targetTags": .array([.string("重点"), .string("待办")]), "enabled": .bool(true), "priority": .number(20),
        ]))
        XCTAssertEqual(rule.targetTags, ["重点", "待办"])
        XCTAssertTrue(rule.enabled)
    }

    func testAnalyticsAndFairnessProjection() {
        let report = AnalyticsReport(.object([
            "generatedAt": .string("2026-07-22T12:00:00Z"), "rangeDays": .number(30),
            "materialGrowth": .array([.object(["date": .string("2026-07-22"), "count": .number(4), "total": .number(104)])]),
            "importSuccess": .object(["totals": .object(["sessions": .number(3), "savedCount": .number(18), "failedCount": .number(2), "successRate": .number(90)])]),
            "memoryAccuracy": .object([
                "overall": .object(["total": .number(20), "correct": .number(16), "again": .number(4), "accuracy": .number(80)]),
                "trend": .array([]),
            ]),
            "randomHits": .array([]), "tagUsage": .array([]), "quoteClicks": .array([]),
            "historyFrequency": .object(["trend": .array([])]), "libraryPerformance": .array([]),
        ]))
        XCTAssertEqual(report.materialGrowth.first?.total, 104)
        XCTAssertEqual(report.importSummary.successRate, 0.9, accuracy: 0.001)
        XCTAssertEqual(report.memoryOverall.accuracy, 0.8, accuracy: 0.001)

        let row = RandomStatsRow(.object([
            "itemId": .number(8), "groupId": .number(2), "value": .string("候选内容"),
            "enabled": .bool(true), "weight": .number(1.5), "hitCount": .number(7), "missRounds": .number(3),
            "lastHitAt": .string("2026-07-22 20:00:00"),
        ]))
        XCTAssertEqual(row.hitCount, 7)
        XCTAssertEqual(row.missRounds, 3)
        XCTAssertEqual(row.weight, 1.5, accuracy: 0.001)
    }

    func testAdvancedGenerationAndConfigTemplateProjection() {
        let group = MaterialGroup(.object([
            "id": .number(4), "name": .string("活动素材"), "categoryId": .number(2),
            "displayConfig": .object(["defaultMode": .string("cards")]),
            "itemCount": .number(30), "enabledCount": .number(28),
        ]))
        XCTAssertEqual(group.categoryID, 2)
        XCTAssertEqual(group.displayConfig.string("defaultMode"), "cards")

        let preset = GenerationPreset(.object([
            "id": .number(6), "name": .string("会议抽取"), "countRequested": .number(5),
            "outputFormat": .string("template"), "outputTemplate": .string("第{序号}项：{内容}"),
        ]))
        XCTAssertEqual(preset.outputTemplate, "第{序号}项：{内容}")

        let template = ConfigTemplate(.object([
            "id": .number(9), "templateType": .string("random"), "name": .string("均衡混合"),
            "description": .string("用于跨库公平抽取"), "sourceGroupId": .number(4),
            "config": .object([
                "countRequested": .number(12), "randomFairnessMode": .string("balanced"),
                "activeMixedGroupIds": .array([.number(4), .number(7)]),
            ]),
        ]))
        XCTAssertEqual(template.templateType, "random")
        XCTAssertEqual(template.sourceGroupID, 4)
        XCTAssertEqual(template.config.int("countRequested"), 12)
        XCTAssertEqual(template.config.array("activeMixedGroupIds").compactMap(\.intValue), [4, 7])
    }

    func testQuoteSpotlightAndBackgroundProjection() {
        let quote = QuoteItem(.object([
            "id": .number(12), "revision": .number(5), "groupId": .number(4), "value": .string("原生体验从细节开始。"),
            "tags": .array([.string("产品"), .string("设计")]), "enabled": .bool(true),
            "weight": .number(2.5), "clickCount": .number(9), "lastClickedAt": .string("2026-07-22 22:00:00"),
        ]))
        XCTAssertEqual(quote.groupID, 4)
        XCTAssertEqual(quote.revision, 5)
        XCTAssertEqual(quote.tags, ["产品", "设计"])
        XCTAssertEqual(quote.lastClickedAt, "2026-07-22 22:00:00")
        let staleClickResponse = quote.recordingClick(count: 8, at: "2026-07-22 21:00:00")
        XCTAssertEqual(staleClickResponse.clickCount, 9)
        XCTAssertEqual(staleClickResponse.lastClickedAt, "2026-07-22 22:00:00")

        let background = BackgroundAsset(.object([
            "id": .number(8), "title": .string("湖光"), "fileName": .string("lake.webp"),
            "mimeType": .string("image/webp"), "fileSize": .number(4096),
            "thumbnailUrl": .string("/media/background/8/thumbnail"), "url": .string("/media/background/8/original"),
            "enabled": .bool(true), "weight": .number(3), "motionPreset": .string("slow"),
            "tags": .array([.string("自然")]), "palette": .object(["dominant": .string("#8ca9b8")]),
            "updatedAt": .string("2026-07-22 22:10:00"),
        ]))
        XCTAssertEqual(background.fileName, "lake.webp")
        XCTAssertEqual(background.fileSize, 4096)
        XCTAssertEqual(background.weight, 3, accuracy: 0.001)
        XCTAssertEqual(background.tags, ["自然"])
        XCTAssertEqual(background.palette.string("dominant"), "#8ca9b8")
    }

    func testOpenCapabilitiesProjection() {
        let state = OpenCapabilitiesState(.object([
            "settings": .object([
                "webhook": .object([
                    "enabled": .bool(true), "url": .string("https://example.com/webhook"),
                    "secret": .string(""), "secretConfigured": .bool(true),
                    "events": .array([.string("add_items"), .string("save_generation_history")]),
                ]),
            ]),
        ]))
        XCTAssertTrue(state.webhook.enabled)
        XCTAssertTrue(state.webhook.secretConfigured)
        XCTAssertEqual(state.webhook.events, ["add_items", "save_generation_history"])

        let token = IssuedAPIToken(.object([
            "token": .string("api-token"), "bookmarkToken": .string("bookmark-token"),
            "headerName": .string("x-access-token"), "expiresAt": .string("2026-07-23T00:00:00Z"),
        ]))
        XCTAssertEqual(token.token, "api-token")
        XCTAssertEqual(token.bookmarkToken, "bookmark-token")
        XCTAssertEqual(token.headerName, "x-access-token")

        let result = OpenWebhookTestResult(.object([
            "ok": .bool(true), "status": .number(204), "message": .string("已发送"),
        ]))
        XCTAssertTrue(result.ok)
        XCTAssertEqual(result.status, 204)
    }

    func testApplePresentationModesMatchSharedSettingsValues() {
        XCTAssertEqual(AppleResultDisplayMode.allCases.map(\.rawValue), ["auto", "card", "list", "table", "raw"])
        XCTAssertEqual(AppleResultDensity.allCases.map(\.rawValue), ["comfortable", "standard", "compact", "presentation"])
    }

    func testDatabaseConfigurationProjectionDoesNotRequirePassword() {
        let config = DatabaseConfiguration(.object([
            "driver": .string("mysql"), "path": .string(""), "host": .string("db.example.com"),
            "port": .number(3307), "user": .string("shicai"), "password": .string(""),
            "database": .string("materials"),
        ]))
        XCTAssertEqual(config.driver, "mysql")
        XCTAssertEqual(config.host, "db.example.com")
        XCTAssertEqual(config.port, 3307)
        XCTAssertEqual(config.database, "materials")

        let result = DatabaseConnectionResult(.object(["ok": .bool(true), "message": .string("MySQL 连接正常")]))
        XCTAssertTrue(result.ok)
        XCTAssertEqual(result.message, "MySQL 连接正常")
    }

    func testCalendarMatchesFixedPillarGoldenVectors() throws {
        let url = try XCTUnwrap(Bundle.module.url(forResource: "fixed-pillars", withExtension: "json"))
        let fixture = try JSONDecoder().decode(FixedPillarFixture.self, from: Data(contentsOf: url))
        let engine = BaziCalendarEngine()
        XCTAssertEqual(fixture.vectorCount, fixture.vectors.count)
        for vector in fixture.vectors {
            let rule: BaziDayBoundary = vector.ruleId == "midnight_day_v1" ? .civilMidnight : .ziStartNextDay
            let values = try engine.calculate(
                date: vector.input.date,
                time: vector.input.time.time,
                timeZoneIdentifier: vector.input.zoneId,
                boundary: rule
            )
            XCTAssertEqual(values.map(\.id).sorted(), vector.expected.pillars.sorted(), vector.id)
        }
    }

    func testCalendarCalculationPerformance() throws {
        let engine = BaziCalendarEngine()
        measure {
            _ = try? engine.calculate(
                date: BaziCivilDate(year: 2000, month: 1, day: 7),
                time: nil,
                timeZoneIdentifier: "Asia/Shanghai"
            )
        }
    }

    func testLargeWorkspaceSnapshotPerformance() {
        let materials: [JSONValue] = (0..<10_000).map { index in
            .object([
                "id": .number(Double(index + 1)),
                "groupId": .number(1),
                "itemType": .string("text"),
                "title": .string("素材 \(index + 1)"),
                "value": .string("用于原生大数据模型性能验证的确定性内容 \(index + 1)"),
                "tags": .array([.string("performance")]),
                "enabled": .bool(true),
                "weight": .number(1),
            ])
        }
        let value = JSONValue.object([
            "items": .array(materials),
            "materialPage": .object(["total": .number(10_000), "hasMore": .bool(false)]),
        ])
        let startedAt = ProcessInfo.processInfo.systemUptime
        XCTAssertEqual(WorkspaceSnapshot(value).materials.count, 10_000)
        let elapsed = ProcessInfo.processInfo.systemUptime - startedAt
        let budget = Double(ProcessInfo.processInfo.environment["SHICAI_WORKSPACE_SNAPSHOT_MAX_SECONDS"] ?? "1.5") ?? 1.5
        XCTAssertLessThan(elapsed, budget, "10,000 条素材快照耗时 \(elapsed) 秒，预算为 \(budget) 秒")
        measure(metrics: [XCTClockMetric(), XCTMemoryMetric()]) {
            XCTAssertEqual(WorkspaceSnapshot(value).materials.count, 10_000)
        }
    }
}

private struct FixedPillarFixture: Decodable {
    let vectorCount: Int
    let vectors: [FixedPillarVector]
}

private struct FixedPillarVector: Decodable {
    struct Input: Decodable {
        struct TimeInput: Decodable { let time: BaziCivilTime }
        let date: BaziCivilDate
        let time: TimeInput
        let zoneId: String
    }
    struct Expected: Decodable { let pillars: [String] }
    let id: String
    let input: Input
    let ruleId: String
    let expected: Expected
}
