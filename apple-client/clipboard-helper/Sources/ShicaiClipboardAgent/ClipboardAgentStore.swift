import AppKit
import Foundation
import ServiceManagement
import ShicaiClipboardCore
import SwiftUI

@MainActor
final class ClipboardAgentStore: ObservableObject {
    @Published var preferences = HelperPreferences()
    @Published var connection: HelperConnection?
    @Published var queue: [QueuedClipboardCapture] = []
    @Published var notice = "配对后可启用新复制内容采集。首次运行不会读取当前剪贴板正文。"
    @Published var error = ""
    @Published var busy = false
    @Published var lastSuccess: Date?
    @Published var serverInput = ""
    @Published var pairingId = ""
    @Published var pairingCode = ""
    @Published var deviceName = Host.current().localizedName ?? "我的 Mac"
    @Published var excludedAppsInput = ""
    @Published var loginEnabled = false
    @Published var loginMessage = ""
    @Published var includeCurrentAtPairing = false
    @Published var stagedSnapshotAvailable = false
    @Published var update: HelperUpdateManifest?
    @Published var updateMessage = ""
    @Published var updateBusy = false
    private var outbox: ClipboardOutboxStorage?
    private var outboxSnapshot: ClipboardOutboxSnapshot?
    private var credential: HelperCredential?
    private var timer: Timer?
    private var lastChangeCount: Int?
    private var capturing = false
    private var uploading = false
    private var stoppingUpload = false
    private var generation = 0
    private var lastStatusCheck = Date.distantPast
    private let configurationKey = "clipboard-helper-configuration-v1"
    private let directory: URL
    private var appVersion: String { Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0.1.0" }
    private var stagedSnapshotURL: URL? { connection.map { directory.appendingPathComponent($0.storageIdentity + ".snapshot.sealed") } }
    // Optional draft address keeps older configurations readable and preserves a saved manual preset.
    private struct Configuration: Codable { var connection: HelperConnection?; var preferences: HelperPreferences; var deviceName: String; var serverInput: String? }

    init() {
        directory = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!.appendingPathComponent("ShicaiClipboardHelper", isDirectory: true)
        if let bytes = UserDefaults.standard.data(forKey: configurationKey) {
            do {
                let config = try helperDecoder().decode(Configuration.self, from: bytes)
                connection = config.connection; preferences = config.preferences; deviceName = config.deviceName; serverInput = config.serverInput ?? ""
            } catch { self.error = "连接配置无法读取，原配置及加密队列保留。请导出旧队列或重新配对：\(error.localizedDescription)" }
        }
        preferences.clamp(); excludedAppsInput = preferences.excludedBundleIds.joined(separator: "\n")
        do { serverInput = try helperInitialServer(existing: connection?.server ?? serverInput, bundledDefault: Bundle.main.infoDictionary?["ShicaiClipboardServerURL"] as? String) }
        catch { self.error = "安装包默认服务地址无效，请手动填写网页地址：\(error.localizedDescription)" }
        if let connection {
            busy = true
            Task {
                defer { busy = false }
                do {
                    credential = try HelperKeychain.read("credentials:" + connection.storageIdentity).map { try helperDecoder().decode(HelperCredential.self, from: $0) }
                    guard credential != nil else { throw ClipboardHelperError.storage("连接凭据不存在，请重新配对；本机队列未删除") }
                    try await openOutbox(connection)
                    if stagedSnapshotAvailable { preferences.captureEnabled = false; notice = "发现尚未转换的原始快照，请恢复或导出后再启用采集。" }
                } catch { self.error = error.localizedDescription; preferences.captureEnabled = false; preferences.uploadEnabled = false; await refreshQueue() }
                // Startup disk recovery must not make copies from before activation eligible.
                if preferences.captureEnabled { lastChangeCount = NativePasteboardReader.baseline() }
            }
        }
        // A baseline count is metadata only; neither launch nor enabling capture imports old content.
        if preferences.captureEnabled { lastChangeCount = NativePasteboardReader.baseline() }
        refreshLoginStatus(); startTimer()
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didWakeNotification, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.lastStatusCheck = .distantPast; await self?.upload() }
        }
    }
    deinit { timer?.invalidate() }
    var status: String {
        if connection == nil { return "尚未连接工作区" }
        if !error.isEmpty { return "需要处理：\(error)" }
        if !preferences.captureEnabled { return "采集已暂停" }
        if !NativePasteboardReader.backgroundAccessAllowed { return "等待剪贴板读取授权" }
        return preferences.uploadEnabled ? "正在收录新复制内容" : "正在收录，上传已暂停"
    }
    private func startTimer() {
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: preferences.pollSeconds, repeats: true) { [weak self] _ in
            Task { @MainActor in await self?.tick() }
        }
        if let timer { RunLoop.main.add(timer, forMode: .common) }
    }
    private func tick() async {
        if preferences.captureEnabled && !capturing && connection != nil {
            let count = NativePasteboardReader.baseline()
            if lastChangeCount == nil { lastChangeCount = count }
            else if count != lastChangeCount {
                if NativePasteboardReader.backgroundAccessAllowed { await capture(explicit: false) }
                else { notice = "系统未允许后台剪贴板访问。可显式收录当前内容，或在系统设置中选择始终允许。" }
            }
        }
        await upload()
    }
    func savePreferences() {
        preferences.excludedBundleIds = excludedAppsInput.split(whereSeparator: { $0 == "\n" || $0 == "," }).map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        preferences.clamp(); persistConfiguration(); startTimer()
    }
    func setCaptureEnabled(_ enabled: Bool) {
        if enabled && stagedSnapshotAvailable { error = "请先恢复、导出或明确删除待处理原始快照"; return }
        if enabled && (busy || connection == nil || outbox == nil) { error = "请先完成配对并解决本机存储问题"; return }
        preferences.captureEnabled = enabled
        if enabled { lastChangeCount = NativePasteboardReader.baseline(); error = ""; notice = "从接下来新复制的内容开始；当前仍在剪贴板中的内容需主动收录。" }
        savePreferences()
    }
    func setUploadEnabled(_ enabled: Bool) {
        preferences.uploadEnabled = enabled; stoppingUpload = !enabled; persistConfiguration()
        if enabled { error = ""; Task { await retryUpload() } }
    }
    func pair() async {
        guard !busy, !capturing, !uploading else { return }
        busy = true; defer { busy = false }
        let operation = generation
        do {
            let server = try normalizedHelperServer(serverInput).absoluteString
            let pendingAccount = "pending-claim:" + helperHash(Data(server.utf8))
            var pending: HelperCredential
            if let saved = try HelperKeychain.read(pendingAccount), let existing = try? helperDecoder().decode(HelperCredential.self, from: saved), existing.claim.normalizedIdentityMatches(pairingId: pairingId, pairingCode: pairingCode) {
                pending = existing
            } else {
                let random = try HelperKeychain.randomData(32).base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
                pending = HelperCredential(server: server, claim: HelperPairClaim(pairingId: pairingId, pairingCode: pairingCode, deviceId: UUID().uuidString.lowercased(), refreshToken: random, agentVersion: appVersion))
                // Persist the claimed identity/refresh secret BEFORE HTTP; lost replies can retry.
                try HelperKeychain.write(pendingAccount, helperEncoder().encode(pending))
            }
            let response = try await ClipboardHelperTransport(server: server).claim(pending.claim)
            guard operation == generation else { return }
            try pending.accept(response)
            let connected = HelperConnection(server: server, workspaceScope: response.scope, deviceId: pending.claim.deviceId, deviceName: deviceName)
            try HelperKeychain.write("credentials:" + connected.storageIdentity, helperEncoder().encode(pending))
            let key = try HelperKeychain.encryptionKey()
            let opened = ClipboardOutboxStorage(directory: directory, identity: connected.storageIdentity, keyData: key)
            let openedSnapshot = try await opened.snapshot()
            guard operation == generation else { return }
            generation += 1; credential = pending; connection = connected; outbox = opened; outboxSnapshot = openedSnapshot
            preferences.captureEnabled = false; preferences.uploadEnabled = true; stoppingUpload = false
            persistConfiguration(); await refreshQueue()
            // Connection is saved before removing the retry claim; cleanup failure must not lose pairing.
            try? HelperKeychain.delete(pendingAccount)
            error = ""; notice = "已连接工作区。可在网页素材库整理已上传内容；采集开关仍由您决定。"
            if includeCurrentAtPairing { busy = false; await capture(explicit: true) }
        } catch { self.error = error.localizedDescription }
    }
    func importPairingPackage() {
        let panel = NSOpenPanel(); panel.allowedContentTypes = [.json]; panel.allowsMultipleSelection = false
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do {
            let size = (try FileManager.default.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.intValue ?? 0
            guard size <= 8192 else { throw ClipboardHelperError.rejected("配对文件超过容量") }
            let bytes = try Data(contentsOf: url)
            guard bytes.count <= 8192, let fields = try JSONSerialization.jsonObject(with: bytes) as? [String: Any], let server = fields["serverURL"] as? String, let id = fields["pairingId"] as? String, let code = fields["pairingCode"] as? String else { throw ClipboardHelperError.rejected("配对文件格式不正确") }
            guard fields["protocolVersion"] as? Int == 1, let expiresAt = fields["expiresAt"] as? String, let expiry = helperParseDate(expiresAt), expiry > Date() else { throw ClipboardHelperError.rejected("配对文件版本不支持或已过期，请在网页重新生成") }
            serverInput = try normalizedHelperServer(server).absoluteString; pairingId = id; pairingCode = code
        } catch { self.error = error.localizedDescription }
    }
    func capture(explicit: Bool) async {
        guard !capturing, !busy, let connection, let outbox else { return }
        capturing = true; defer { capturing = false }
        let operation = generation
        do {
            guard let snapshot = try NativePasteboardReader.snapshot(explicit: explicit, preferences: preferences) else {
                lastChangeCount = NativePasteboardReader.baseline(); notice = "本次为空、不支持的内容或排除的来源，未收录"; return
            }
            let maximum = preferences.maxRecordBytes
            try await outbox.perform { try $0.stage(snapshot, maxBytes: maximum) }
            guard operation == generation else { return }
            stagedSnapshotAvailable = true
            try await convertStagedSnapshot(snapshot, connection: connection, outbox: outbox, operation: operation)
            lastChangeCount = snapshot.changeCount; error = ""
        } catch {
            if let failure = error as? ClipboardHelperError, case .clipboardChanged = failure { notice = failure.localizedDescription; return }
            self.error = error.localizedDescription
            if !explicit { self.preferences.captureEnabled = false; persistConfiguration() }
        }
    }
    private func convertStagedSnapshot(_ snapshot: NativeClipboardSnapshot, connection: HelperConnection, outbox: ClipboardOutboxStorage, operation: Int) async throws {
        let committedEventID = try await outbox.perform { $0.state.lastCommittedStagingEventId }
        guard operation == generation else { return }
        if committedEventID == snapshot.eventId {
            try await outbox.perform { try $0.discardStagedSnapshot() }; await refreshQueue(); notice = "该原始快照已提交过队列，已清理残留快照，不重新收录"; return
        }
        let options = preferences
        let secrets = [pairingCode, credential?.claim.pairingCode ?? "", credential?.claim.refreshToken ?? "", credential?.accessToken ?? ""]
        let record = try await Task.detached(priority: .utility) { try NativeClipboardConversion.convert(snapshot, preferences: options, protectedSecrets: secrets) }.value
        guard operation == generation else { return }
        // The immutable reader snapshot remains valid even if a newer copy arrives during conversion.
        if let record {
            try await outbox.perform { try $0.finishStagedSnapshot(record, snapshot: snapshot, connection: connection, preferences: options) }
            notice = record.warnings.isEmpty ? "已安全暂存新内容，等待上传" : "已暂存，原始格式保留；\(record.warnings.joined(separator: "；"))"
        } else { try await outbox.perform { try $0.discardStagedSnapshot() }; notice = "本次属于排除的内容或助手配对凭据，未收录" }
        await refreshQueue()
    }
    func recoverStagedSnapshot() async {
        guard !capturing, !busy, let connection else { return }
        guard let outbox else { error = "本机队列尚未打开。可先导出原始快照，解决存储问题后重新打开存储并恢复。"; return }
        capturing = true; defer { capturing = false }
        do {
            guard let snapshot = try await outbox.perform({ try $0.stagedSnapshot() }) else { return }
            try await convertStagedSnapshot(snapshot, connection: connection, outbox: outbox, operation: generation)
            lastChangeCount = snapshot.changeCount
            error = ""; notice = "原始快照已恢复到队列；采集开关保持暂停，由您主动开启。"
        } catch { self.error = error.localizedDescription }
    }
    func exportStagedSnapshot() async {
        guard !busy, !capturing, !uploading else { return }
        busy = true; defer { busy = false }
        guard let connection, let snapshotURL = stagedSnapshotURL else { error = "当前没有工作区连接，请使用导出旧工作区原文选择原始快照文件。"; return }
        let panel = NSSavePanel(); panel.nameFieldStringValue = "clipboard-raw-private.json"
        panel.message = "导出含原始剪贴板字节的未加密恢复文件。请保存到可信位置。"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do {
            // A corrupt queue must not prevent recovery of its independently encrypted raw snapshot.
            let key = try HelperKeychain.encryptionKey()
            try await Task.detached(priority: .utility) {
                try EncryptedClipboardOutbox.exportStagedSnapshot(from: snapshotURL, identity: connection.storageIdentity, keyData: key, to: url)
            }.value
            notice = "原始快照已导出，原文件仍保留"
        }
        catch { self.error = error.localizedDescription }
    }
    func discardStagedSnapshot() async {
        guard !busy, !capturing, !uploading else { return }
        busy = true; defer { busy = false }
        do {
            if let outbox { try await outbox.perform { try $0.discardStagedSnapshot() } }
            else if let file = stagedSnapshotURL, FileManager.default.fileExists(atPath: file.path) { try FileManager.default.removeItem(at: file) }
            await refreshQueue(); if outbox != nil { error = "" }
        }
        catch { self.error = error.localizedDescription }
    }
    func reopenStorage() async {
        guard !busy, !capturing, !uploading, let connection else { return }
        busy = true; defer { busy = false }
        do { try await openOutbox(connection); error = ""; notice = "本机存储已重新打开，可恢复原始快照或重试上传" }
        catch { self.error = error.localizedDescription }
    }
    func revealStorage() { NSWorkspace.shared.open(directory) }
    func checkUpdate() async {
        guard !updateBusy else { return }
        // A failed/new channel check must never leave an older downloadable manifest active.
        update = nil; updateMessage = ""
        updateBusy = true; defer { updateBusy = false }
        do {
            let manifest = try await HelperUpdateService.check(preferences.updateManifestURL)
            if HelperUpdateService.isNewerVersion(manifest.version, than: appVersion) {
                update = manifest; updateMessage = "可下载版本 \(manifest.version)，下载后校验 SHA-256。"
            } else { updateMessage = "当前版本已是最新，无需下载渠道版本 \(manifest.version)。" }
        } catch { updateMessage = error.localizedDescription }
    }
    func downloadUpdate() async {
        guard !updateBusy, let update else { return }
        let panel = NSSavePanel(); panel.nameFieldStringValue = "ShicaiClipboardHelper-\(update.version).zip"
        guard panel.runModal() == .OK, let destination = panel.url else { return }
        updateBusy = true; defer { updateBusy = false }
        do {
            try await HelperUpdateService.download(update, to: destination)
            updateMessage = "下载及 SHA-256 校验完成。退出助手，解压并替换 Applications 中旧版本；数据和钥匙串会保留。"
            NSWorkspace.shared.activateFileViewerSelecting([destination])
        } catch { updateMessage = error.localizedDescription }
    }
    func clearLocalDataAndQuit() {
        guard !busy, !capturing, !uploading else { error = "请先暂停采集和上传，等待当前操作结束"; return }
        generation += 1; preferences.captureEnabled = false; preferences.uploadEnabled = false
        stoppingUpload = true; timer?.invalidate(); persistConfiguration(); outbox = nil
        do {
            if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() }
            // Files are removed before their key; a failed removal keeps remaining files decryptable.
            if FileManager.default.fileExists(atPath: directory.path) { try FileManager.default.removeItem(at: directory) }
            try HelperKeychain.deleteAll()
            UserDefaults.standard.removeObject(forKey: configurationKey)
            preferences.captureEnabled = false; preferences.uploadEnabled = false; timer?.invalidate()
            NSApplication.shared.terminate(nil)
        } catch { self.error = "清理未完成，助手继续运行：\(error.localizedDescription)" }
    }
    func retryUpload() async {
        guard !busy, !capturing, !uploading, let outbox else { return }
        busy = true
        do { try await outbox.perform { try $0.retryNow() }; await refreshQueue(); error = "" }
        catch { busy = false; self.error = error.localizedDescription; return }
        busy = false
        await upload(force: true)
    }
    private func freshCredential(_ value: HelperCredential, transport: ClipboardHelperTransport, force: Bool = false) async throws -> HelperCredential {
        let expiry = value.accessExpiresAt.flatMap(helperParseDate) ?? .distantPast
        if !force && value.accessToken != nil && expiry.timeIntervalSinceNow > 30 { return value }
        let response = try await transport.refresh(value); var next = value; try next.accept(response)
        guard let connection, next.scope == connection.workspaceScope else { throw ClipboardHelperError.protocolMismatch("凭据工作区不匹配") }
        try HelperKeychain.write("credentials:" + connection.storageIdentity, helperEncoder().encode(next)); credential = next; return next
    }
    func upload(force: Bool = false) async {
        guard !uploading, !busy, preferences.uploadEnabled, !stoppingUpload, let connection, let outbox, let credential else { return }
        if !force && (outboxSnapshot?.state.retryAfter.map({ $0 > Date() }) == true || outboxSnapshot?.state.lastError != nil && outboxSnapshot?.state.retryAfter == nil) { return }
        if queue.isEmpty && !force && Date().timeIntervalSince(lastStatusCheck) < 60 { return }
        uploading = true; defer { uploading = false }
        let operation = generation
        do {
            let transport = try ClipboardHelperTransport(server: connection.server)
            var credentials = try await freshCredential(credential, transport: transport)
            guard operation == generation && !stoppingUpload else { return }
            if queue.isEmpty {
                let status: HelperDeviceStatus
                do { status = try await transport.status(connection, accessToken: credentials.accessToken!, agentVersion: appVersion) }
                catch let failure as HelperHTTPError where failure.status == 401 {
                    credentials = try await freshCredential(credentials, transport: transport, force: true)
                    guard operation == generation && !stoppingUpload && preferences.uploadEnabled else { return }
                    status = try await transport.status(connection, accessToken: credentials.accessToken!, agentVersion: appVersion)
                }
                guard status.protocolVersion == 1, status.scope == connection.workspaceScope else { throw ClipboardHelperError.protocolMismatch("服务器工作区已更换，请重新配对") }
                lastStatusCheck = Date(); error = ""; return
            }
            let limits = credentials.limits ?? HelperServerLimits()
            // Only the server knows whether an old event already has a receipt, including
            // restored backups. It confirms prior captures while rejecting expired new content.
            let maxRecords = limits.maxBatchRecords ?? 10, maxBytes = limits.maxBatchBytes ?? 8 * 1024 * 1024
            guard let batch = try await outbox.perform({ try $0.prepareBatch(connection: connection, maxRecords: maxRecords, maxBytes: maxBytes) }) else { return }
            guard operation == generation && !stoppingUpload && preferences.uploadEnabled else { return }
            let ack: ClipboardUploadAcknowledgement
            do { ack = try await transport.append(batch, accessToken: credentials.accessToken!) }
            catch let failure as HelperHTTPError where failure.status == 401 {
                credentials = try await freshCredential(credentials, transport: transport, force: true)
                guard operation == generation && !stoppingUpload && preferences.uploadEnabled else { return }
                ack = try await transport.append(batch, accessToken: credentials.accessToken!)
            }
            guard operation == generation else { return }
            try await outbox.perform { try $0.acknowledge(ack) }; await refreshQueue(); error = ""; notice = "服务端已确认 \(ack.outcomes.count) 条；在网页中选择内容并保存素材。"
        } catch {
            guard operation == generation else { return }
            let failure = error as? HelperHTTPError
            let retryable = failure?.retryable ?? (error is URLError)
            let message = error.localizedDescription, retryAfter = failure?.retryAfter
            do { try await outbox.perform { try $0.markFailure(message, retryable: retryable, retryAfter: retryAfter) } }
            catch { self.error = error.localizedDescription; preferences.captureEnabled = false; preferences.uploadEnabled = false; persistConfiguration(); return }
            self.error = error.localizedDescription; await refreshQueue()
        }
    }
    func openWeb() {
        guard let connection, let url = URL(string: connection.server)?.appendingPathComponent("") else { return }
        NSWorkspace.shared.open(url)
    }
    func openSystemSettings() {
        if let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.apple.systempreferences") { NSWorkspace.shared.open(url) }
    }
    func refreshLoginStatus() {
        let status = SMAppService.mainApp.status
        loginEnabled = status == .enabled; loginMessage = status == .requiresApproval ? "需要在系统设置中批准登录启动" : status == .enabled ? "已启用登录启动" : "登录启动未启用"
    }
    func setLoginEnabled(_ enabled: Bool) {
        do { if enabled { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }; refreshLoginStatus() }
        catch { self.error = "登录启动设置失败：\(error.localizedDescription)"; refreshLoginStatus() }
    }
    func exportQueue(encrypted: Bool) async {
        guard !busy, !capturing, !uploading, let outbox else { return }
        busy = true; defer { busy = false }
        let panel = NSSavePanel(); panel.nameFieldStringValue = encrypted ? "clipboard-queue.sealed" : "clipboard-queue-private.json"
        panel.message = encrypted ? "加密备份仅能由当前 Mac 的钥匙串密钥恢复。请同时保留本机工作区配置。" : "此文件包含剪贴板正文和原始格式，未加密。仅保存到您信任的位置。"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do { try await outbox.perform { if encrypted { try $0.exportEncrypted(to: url) } else { try $0.exportJSON(to: url) } }; notice = "队列已导出，原记录仍保留" }
        catch { self.error = error.localizedDescription }
    }
    func exportArchivedQueue() async {
        guard !busy, !capturing, !uploading else { return }
        busy = true; defer { busy = false }
        let panel = NSOpenPanel(); panel.directoryURL = directory; panel.allowsMultipleSelection = false
        panel.message = "选择存储目录中原始名称的旧 .sealed 队列文件，凭当前 Mac 钥匙串密钥导出原文，不重新上传。"
        guard panel.runModal() == .OK, let file = panel.url else { return }
        let baseName = file.deletingPathExtension().lastPathComponent
        let rawSnapshot = baseName.hasSuffix(".snapshot")
        let identity = rawSnapshot ? String(baseName.dropLast(".snapshot".count)) : baseName
        guard file.pathExtension.lowercased() == "sealed", identity.count == 64, identity.allSatisfy({ $0.isHexDigit && $0.isASCII }) else { error = "请选择存储目录中原始名称的完整队列文件"; return }
        let save = NSSavePanel(); save.nameFieldStringValue = "clipboard-archived-private.json"; save.message = "该导出包含未加密原文，请保存到可信位置。"
        guard save.runModal() == .OK, let destination = save.url else { return }
        do {
            let key = try HelperKeychain.encryptionKey(), storageDirectory = directory
            try await Task.detached(priority: .utility) {
                try EncryptedClipboardOutbox.validateExportDestination(destination, storageDirectories: [storageDirectory])
                if rawSnapshot { try EncryptedClipboardOutbox.exportStagedSnapshot(from: file, identity: identity, keyData: key, to: destination) }
                else {
                    let archive = try EncryptedClipboardOutbox(directory: file.deletingLastPathComponent(), identity: identity, keyData: key)
                    try archive.exportJSON(to: destination)
                }
            }.value
            notice = "旧工作区队列已导出，未改写或上传旧内容"
        } catch { self.error = error.localizedDescription }
    }
    func importQueue() async {
        guard !busy, let outbox, !uploading, !capturing else { return }
        busy = true; defer { busy = false }
        let panel = NSOpenPanel(); panel.allowsMultipleSelection = false; panel.message = "仅合并当前 Mac、当前设备及工作区的加密队列，不覆盖现有内容。"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        let options = preferences
        do { try await outbox.perform { try $0.importEncrypted(from: url, maxRecords: options.maxRecords, maxBytes: options.maxBytes) }; await refreshQueue(); notice = "已合并队列备份" }
        catch { self.error = error.localizedDescription }
    }
    func dropRecord(_ id: String) async {
        guard !busy, !uploading, !capturing, let outbox else { return }
        busy = true; defer { busy = false }
        do { try await outbox.perform { try $0.delete(eventId: id) }; await refreshQueue(); error = "" }
        catch { self.error = error.localizedDescription }
    }
    func disconnect() {
        guard !busy, !uploading, !capturing else { return }
        do {
            if let connection { try HelperKeychain.delete("credentials:" + connection.storageIdentity) }
            generation += 1; credential = nil; connection = nil; outbox = nil; outboxSnapshot = nil; queue = []; stagedSnapshotAvailable = false; lastSuccess = nil
            preferences.captureEnabled = false; preferences.uploadEnabled = false; persistConfiguration()
            notice = "已断开。本机加密队列保留在原工作区目录；请在网页撤销设备。云端已有内容不受影响。"
        } catch { self.error = error.localizedDescription }
    }
    private func openOutbox(_ connection: HelperConnection) async throws {
        let opened = ClipboardOutboxStorage(directory: directory, identity: connection.storageIdentity, keyData: try HelperKeychain.encryptionKey())
        let snapshot = try await opened.snapshot()
        outbox = opened; outboxSnapshot = nil
        applySnapshot(snapshot)
    }
    private func refreshQueue() async {
        guard let current = outbox else {
            outboxSnapshot = nil; queue = []; lastSuccess = nil
            stagedSnapshotAvailable = stagedSnapshotURL.map { FileManager.default.fileExists(atPath: $0.path) } == true
            return
        }
        guard let snapshot = try? await current.snapshot(), current === outbox else { return }
        applySnapshot(snapshot)
    }
    private func applySnapshot(_ snapshot: ClipboardOutboxSnapshot) {
        // Concurrent capture/ACK continuations may resume out of order; never publish an older queue.
        guard snapshot.revision >= (outboxSnapshot?.revision ?? 0) else { return }
        outboxSnapshot = snapshot; queue = snapshot.state.records; lastSuccess = snapshot.state.lastSuccess
        stagedSnapshotAvailable = snapshot.hasStagedSnapshot
    }
    private func persistConfiguration() {
        do { UserDefaults.standard.set(try helperEncoder().encode(Configuration(connection: connection, preferences: preferences, deviceName: deviceName, serverInput: serverInput)), forKey: configurationKey) }
        catch { self.error = "配置保存失败：\(error.localizedDescription)" }
    }
}