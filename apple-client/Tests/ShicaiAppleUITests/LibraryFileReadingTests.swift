import Foundation
import XCTest
@testable import ShicaiAppleUI

final class LibraryFileReadingTests: XCTestCase {
    private var directory: URL!
    override func setUpWithError() throws {
        directory = FileManager.default.temporaryDirectory.appendingPathComponent("shicai-library-test-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }
    override func tearDownWithError() throws {
        LibraryReadingProtocol.handler = nil
        try FileManager.default.removeItem(at: directory)
    }

    func testDirectoryPlanPreservesEmptyFoldersSpecialCharactersAndSameNamedResources() throws {
        let root = directory.appendingPathComponent("资料#?%20")
        for path in ["图片/深入/空目录", "另一处"] {
            try FileManager.default.createDirectory(at: root.appendingPathComponent(path), withIntermediateDirectories: true)
        }
        for path in ["README.md", "图片/a.png", "另一处/a.png"] {
            try Data(path.utf8).write(to: root.appendingPathComponent(path))
        }
        let draft = try LibraryFolderDraft(directory: root)
        XCTAssertEqual(draft.preferredMainPath, "资料#?%20/README.md")
        XCTAssertTrue(draft.directories.contains("资料#?%20/图片/深入/空目录"))
        XCTAssertEqual(Set(draft.files.filter { $0.url.lastPathComponent == "a.png" }.map(\.relativePath)),
                       Set(["资料#?%20/图片/a.png", "资料#?%20/另一处/a.png"]))
        let outside = directory.appendingPathComponent("outside")
        try Data([1]).write(to: outside)
        try FileManager.default.createSymbolicLink(at: root.appendingPathComponent("link"), withDestinationURL: outside)
        XCTAssertThrowsError(try LibraryFolderDraft(directory: root))
    }

    func testNativeOutlineTargetsTableContainerAndRetainsInlineFormatting() throws {
        let node: JSONValue = .object(["type": .string("table"), "position": .object(["start": .object(["line": .number(7)])]),
            "children": .array([.object(["type": .string("tableRow"), "position": .object(["start": .object(["line": .number(7)])])])])])
        XCTAssertEqual(libraryDocumentAnchors([node])[7], "node-0")
        let paragraph: JSONValue = .object(["type": .string("paragraph"), "children": .array([
            .object(["type": .string("strong"), "children": .array([.object(["type": .string("text"), "value": .string("加粗内容")])])]),
            .object(["type": .string("link"), "url": .string("/api/library-files/1/resources/2?ticket=session.sample"),
                     "children": .array([.object(["type": .string("text"), "value": .string("附件")])])]),
        ])])
        let value = libraryInlineText(paragraph)
        XCTAssertEqual(String(value.characters), "加粗内容附件")
        XCTAssertTrue(value.runs.contains { $0.font != nil })
        XCTAssertTrue(value.runs.contains { $0.link?.path == "/api/library-files/1/resources/2" })
        let unsafe: JSONValue = .object(["type": .string("link"), "url": .string("file:///etc/passwd"), "value": .string("不可跳转")])
        XCTAssertFalse(libraryInlineText(unsafe).runs.contains { $0.link != nil })
    }

    func testLinkedAndInlineImagesRemainVisibleWithinTheReadingBudget() throws {
        let linked: JSONValue = .object(["type": .string("link"), "children": .array([.object(["type": .string("image")])])])
        XCTAssertTrue(libraryNodeContainsMedia(linked))
        XCTAssertEqual(try libraryInlineImageData("data:image/png;base64,AQIDBA==", maximumBytes: 4), Data([1, 2, 3, 4]))
        XCTAssertNil(try libraryInlineImageData("/api/library-files/1/resources/2", maximumBytes: 4))
        XCTAssertThrowsError(try libraryInlineImageData("data:image/png;base64," + String(repeating: "A", count: 100), maximumBytes: 4))
    }

    func testHtmlSnapshotDownloadsDependenciesWithOriginalHierarchyAndPrivateLifetime() async throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [LibraryReadingProtocol.self]
        let client = BackendClient(endpoint: BackendEndpoint(baseURL: URL(string: "https://native.example")!, accessToken: "test-only"),
                                   session: URLSession(configuration: config), backupTemporaryDirectory: directory)
        let detail: JSONValue = .object([
            "file": .object(["id": .number(1), "relativePath": .string("site/index.html")]),
            "preview": .object(["resourcePath": .string("site/index.html")]),
            "originalUrl": .string("/api/library-files/1/original?ticket=session.test-only"),
            "metadata": .object(["directories": .array([.string("site/empty/deep")])]),
            "resources": .array([
                .object(["relativePath": .string("site/css/main.css"), "mimeType": .string("text/css"), "role": .string("resource"),
                         "url": .string("/api/library-files/1/resources/2?ticket=session.test-only")]),
                .object(["relativePath": .string("site/images/a#?%.png"), "mimeType": .string("image/png"), "role": .string("resource"),
                         "url": .string("/api/library-files/1/resources/3?ticket=session.test-only")]),
            ]),
        ])
        LibraryReadingProtocol.handler = { request in
            XCTAssertEqual(request.value(forHTTPHeaderField: "x-access-token"), "test-only")
            let parts = URLComponents(url: try XCTUnwrap(request.url), resolvingAgainstBaseURL: false)!
            let query = Dictionary(uniqueKeysWithValues: (parts.queryItems ?? []).map { ($0.name, $0.value ?? "") })
            switch parts.path {
            case "/api/library-files/1/reading":
                XCTAssertEqual(query["format"], "local")
                return Data("<link rel=stylesheet href=css/main.css><img src='images/a%23%3F%25.png'>".utf8)
            case "/api/library-files/1/original":
                XCTAssertEqual(query["reading"], "local")
                return Data("<p>原始 HTML 的安全阅读副本</p>".utf8)
            case "/api/library-files/1/resources/2":
                XCTAssertEqual(query["local"], "1")
                return Data("body{color:black}".utf8)
            default:
                XCTAssertEqual(query["download"], "1")
                return Data([137, 80, 78, 71])
            }
        }
        var snapshot: LibraryLocalSnapshot? = try await client.libraryHtmlSnapshot(detail: detail, resource: nil, maximumBytes: 4096)
        let root = try XCTUnwrap(snapshot?.directory)
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("site/css/main.css").path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("site/images/a#?%.png").path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("site/empty/deep").path))
        XCTAssertThrowsError(try snapshot?.destination("../outside"))
        snapshot = nil
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.path))
        var original: LibraryLocalSnapshot? = try await client.libraryHtmlSnapshot(detail: detail, resource: nil, maximumBytes: 4096, original: true)
        let originalPath = try XCTUnwrap(original?.url)
        XCTAssertEqual(try String(contentsOf: originalPath, encoding: .utf8), "<p>原始 HTML 的安全阅读副本</p>")
        original = nil
        XCTAssertFalse(FileManager.default.fileExists(atPath: originalPath.path))
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: directory.path), [])
    }

    func testDocumentReadHasBoundedBytesAndCorrectQueryParsing() async throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [LibraryReadingProtocol.self]
        let client = BackendClient(endpoint: BackendEndpoint(baseURL: URL(string: "https://native.example")!),
                                   session: URLSession(configuration: config), backupTemporaryDirectory: directory)
        LibraryReadingProtocol.handler = { request in
            XCTAssertEqual(request.url?.path, "/api/library-files/1/reading")
            XCTAssertEqual(URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems?.first?.value, "native")
            return Data("{\"nodes\":[]}".utf8)
        }
        let value = try await client.libraryFileDocument(path: "/api/library-files/1/reading?format=native", maximumBytes: 128)
        XCTAssertEqual(value["nodes"]?.arrayValue, [])
        do {
            _ = try await client.libraryFileDocument(path: "/api/library-files/1/reading?format=native", maximumBytes: 4)
            XCTFail("不得读完超预算的结构化正文")
        } catch BackendClientError.resourceTooLarge(let bytes) { XCTAssertEqual(bytes, 4) }
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: directory.path), [])
    }
}

private final class LibraryReadingProtocol: URLProtocol {
    static var handler: ((URLRequest) throws -> Data)?
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        do {
            let data = try Self.handler?(request) ?? Data()
            let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["content-length": String(data.count)])!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch { client?.urlProtocol(self, didFailWithError: error) }
    }
    override func stopLoading() {}
}