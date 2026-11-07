import AppKit
import Combine
import ShicaiKeyboardCore

@MainActor
final class KeyboardAgentStore: ObservableObject {
    @Published var serverURL: String
    @Published var sessionId = ""
    @Published var pairingCode = ""
    @Published var digit: Int { didSet { UserDefaults.standard.set(digit, forKey: "advanceDigit") } }
    @Published private(set) var connected = false
    @Published private(set) var running = false
    @Published private(set) var transitioning = false
    @Published private(set) var pairing = false
    @Published private(set) var status: PreviewStatus?
    @Published private(set) var message = "请从网页的全屏预览中导出配对信息，再连接本助手。"

    private let transport = ControlTransport()
    private let tap = KeyboardTap()
    private var connection: DeviceConnection?
    private var buffer = CommandBuffer()
    private var worker: Task<Void, Never>?
    private var heartbeat: Task<Void, Never>?
    private var healthTimer: Timer?
    private var sessionGeneration = 0
    private var desiredActive = false

    init() {
        serverURL = UserDefaults.standard.string(forKey: "serverURL")
            ?? Bundle.main.object(forInfoDictionaryKey: "ShicaiKeyboardServerURL") as? String ?? ""
        digit = UserDefaults.standard.object(forKey: "advanceDigit") as? Int ?? 1
        tap.onCommand = { [weak self] command in
            Task { @MainActor in self?.handleKey(command) }
        }
        tap.onFault = { [weak self] reason in
            Task { @MainActor in self?.suspend(reason) }
        }
        // A short local health check restores typing even while a network request is waiting.
        healthTimer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.tap.checkHealth() }
        }
    }

    var canStart: Bool { connected && !pairing && !transitioning }
    var progress: String { status.map { "已标记 \($0.markedCount) / \($0.totalCount)" } ?? "尚未连接预览" }
    var completed: Bool { status.map { $0.markedCount >= $0.totalCount } ?? false }
    var modeLabel: String { running ? (completed ? "已完成 · 数字恢复输入" : "单键推进已开启") : "键盘正常输入" }

    func requestPermission() { tap.requestPermission() }

    func openPrivacy(_ pane: String) {
        if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?\(pane)") { NSWorkspace.shared.open(url) }
    }

    func importPairing() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.json]
        panel.allowsMultipleSelection = false
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do {
            try acceptPairing(Data(contentsOf: url))
        } catch { message = error.localizedDescription }
    }

    func pastePairing() {
        // Clipboard access is user-initiated; there is no background pasteboard monitoring.
        guard let text = NSPasteboard.general.string(forType: .string) else {
            message = "剪贴板没有配对信息，请先在网页点击「复制连接信息」。"
            return
        }
        do { try acceptPairing(Data(text.utf8)) }
        catch { message = error.localizedDescription }
    }

    private func acceptPairing(_ data: Data) throws {
        let value = try PairingPackage.decode(data)
        serverURL = value.serverURL
        sessionId = value.sessionId
        pairingCode = value.pairingCode
        message = "已读取配对信息。请确认服务地址后点击连接。"
    }

    func pair() async {
        guard !pairing else { return }
        disconnect()
        pairing = true
        message = "正在连接预览…"
        let generation = sessionGeneration
        defer { if generation == sessionGeneration { pairing = false } }
        do {
            let address = try ServiceAddress.parse(serverURL)
            let id = sessionId.trimmingCharacters(in: .whitespacesAndNewlines)
            let code = pairingCode.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !id.isEmpty, !code.isEmpty else { throw HelperError.invalidPairing }
            let paired = try await transport.pair(serverURL: address, sessionId: id, pairingCode: code)
            guard generation == sessionGeneration else { return }
            connection = paired
            pairingCode = ""
            serverURL = address.absoluteString
            UserDefaults.standard.set(serverURL, forKey: "serverURL")
            let reply = try await transport.status(paired)
            guard generation == sessionGeneration else { return }
            guard reply.connected else { throw HelperError.service("预览页面未连接，请保持页面打开后重新配对。") }
            connected = true
            status = reply.status
            message = "已连接，尚未接管键盘。准备好后点击「开启单键推进」。"
            startHeartbeat(generation)
        } catch {
            guard generation == sessionGeneration else { return }
            connection = nil
            message = error.localizedDescription
        }
    }

    func disconnect() {
        sessionGeneration += 1
        desiredActive = false
        buffer.invalidate()
        worker?.cancel()
        worker = nil
        heartbeat?.cancel()
        heartbeat = nil
        tap.stop()
        connection = nil
        connected = false
        running = false
        transitioning = false
        pairing = false
        status = nil
        message = "已断开，键盘恢复普通输入。再次连接请在网页重新创建配对。"
    }

    func togglePause() {
        if desiredActive || running { pause() }
        else { resume() }
    }

    func pause() {
        guard connection != nil else { return }
        // Local capture stops immediately; the server pause then follows the single in-flight command.
        desiredActive = false
        running = false
        tap.routing.captureDigit = false
        buffer.invalidate()
        transitioning = true
        message = "已恢复普通输入，正在确认暂停…"
        enqueue(.pause)
    }

    func resume() {
        guard let connection, connected, !desiredActive else { return }
        desiredActive = true
        transitioning = true
        buffer.invalidate()
        let generation = buffer.generation
        let session = sessionGeneration
        message = "正在确认预览与键盘权限…"
        Task {
            do {
                let reply = try await transport.status(connection)
                guard session == sessionGeneration, generation == buffer.generation, desiredActive else { return }
                guard reply.connected else { throw HelperError.service("预览已离线，请回到网页重新配对。") }
                try tap.start()
                tap.routing.digit = digit
                status = reply.status
                enqueue(.resume)
            } catch {
                guard session == sessionGeneration, generation == buffer.generation else { return }
                suspend(error.localizedDescription)
            }
        }
    }

    func advance() { if running && !completed { enqueue(.next) } }
    func undo() { if running { enqueue(.undo) } }

    private func handleKey(_ key: KeyCommand) {
        switch key {
        case .next: advance()
        case .undo: undo()
        case .togglePause: togglePause()
        }
    }

    private func enqueue(_ action: ControlAction) {
        guard connection != nil else { return }
        guard buffer.append(action) else {
            pause()
            message = "按键过快，已暂停并清空待处理按键。请确认预览进度后手动恢复。"
            return
        }
        guard worker == nil else { return }
        let session = sessionGeneration
        worker = Task { [weak self] in await self?.drain(session) }
    }

    private func drain(_ session: Int) async {
        defer { if session == sessionGeneration { worker = nil } }
        while session == sessionGeneration, !Task.isCancelled, let action = buffer.pop(), let connection {
            let generation = buffer.generation
            do {
                let reply = try await transport.command(action, connection: connection)
                guard session == sessionGeneration, !Task.isCancelled else { return }
                guard generation == buffer.generation else { continue }
                if let current = reply.status { status = current }
                guard reply.ok else {
                    if reply.error == "nothing_to_undo" {
                        message = "没有可撤销的标记。"
                    } else if reply.error == "complete" {
                        tap.routing.captureDigit = false
                        message = "已全部标记完成，数字键恢复输入；⌘⇧2 可撤销。"
                    } else {
                        suspend(reply.error == "paused" || reply.code == "CONTROL_PAUSED"
                            ? "网页已暂停，键盘恢复普通输入。" : (reply.error ?? "预览未确认操作，已暂停。"))
                    }
                    continue
                }
                if action == .resume && desiredActive && reply.status?.paused == false {
                    running = true
                    transitioning = false
                    tap.routing.captureDigit = !completed
                    message = completed ? "已全部标记完成，数字键恢复输入；⌘⇧2 可撤销。"
                        : "单键推进已开启：数字 \(digit) 只推进预览，不会输入到其他应用。"
                } else if action == .pause {
                    transitioning = false
                    message = "已暂停，数字键恢复普通输入；⌘⇧0 可继续。"
                } else if action == .resume {
                    suspend("预览没有确认恢复，请检查页面后手动开启。")
                } else if reply.status?.paused == true {
                    suspend("网页已暂停，键盘恢复普通输入。")
                } else if running {
                    tap.routing.captureDigit = !completed
                    message = completed ? "已全部标记完成，数字键恢复输入；⌘⇧2 可撤销。"
                        : "单键推进已开启：数字 \(digit) 只推进预览，不会输入到其他应用。"
                }
            } catch {
                guard session == sessionGeneration, !Task.isCancelled else { return }
                // A failed/uncertain request is never retried; its key press may already have arrived.
                suspend("\(error.localizedDescription) 未确认的按键不会重放，请检查预览进度后手动恢复。")
            }
        }
    }

    private func suspend(_ reason: String) {
        desiredActive = false
        running = false
        transitioning = false
        tap.routing.captureDigit = false
        buffer.invalidate()
        message = reason
    }

    private func startHeartbeat(_ generation: Int) {
        heartbeat?.cancel()
        heartbeat = Task { [weak self] in
            while !Task.isCancelled {
                do { try await Task.sleep(nanoseconds: 2_000_000_000) } catch { return }
                guard let self, generation == self.sessionGeneration, let connection = self.connection else { return }
                let wasRunning = self.running
                let commandGeneration = self.buffer.generation
                do {
                    let reply = try await self.transport.status(connection)
                    guard generation == self.sessionGeneration, !Task.isCancelled else { return }
                    guard reply.connected else {
                        self.disconnect()
                        self.message = "预览已离线，已恢复普通输入。请回到网页重新配对。"
                        return
                    }
                    self.status = reply.status
                    if reply.paused && wasRunning && self.running && commandGeneration == self.buffer.generation {
                        self.suspend("网页已暂停，键盘恢复普通输入。")
                    }
                } catch {
                    guard generation == self.sessionGeneration, !Task.isCancelled else { return }
                    self.suspend("连接中断，已恢复普通输入。请检查网络后手动恢复。")
                    // Polling may update connectivity, but never resumes capture automatically.
                }
            }
        }
    }
}