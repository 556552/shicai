import AppKit
import SwiftUI
import ShicaiKeyboardCore

@main
struct KeyboardHelperApp: App {
    @StateObject private var store = KeyboardAgentStore()

    var body: some Scene {
        MenuBarExtra {
            KeyboardMenu(store: store)
        } label: {
            Image(systemName: store.running ? "keyboard.badge.ellipsis" : "keyboard")
        }
        .menuBarExtraStyle(.window)
        Window("蓍蔡键盘助手", id: "keyboard-settings") {
            KeyboardSettings(store: store)
        }
        .defaultSize(width: 590, height: 620)
        .windowResizability(.contentSize)
    }
}

private struct KeyboardMenu: View {
    @ObservedObject var store: KeyboardAgentStore
    @Environment(\.openWindow) private var openWindow

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Image(systemName: store.running ? "checkmark.circle.fill" : "pause.circle")
                    .foregroundStyle(store.running ? Color.green : Color.secondary)
                Text(store.modeLabel).font(.headline)
            }
            Text(store.progress).font(.subheadline).monospacedDigit()
            Text(store.message).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            Divider()
            Button(store.running ? "暂停 · ⌘⇧0" : "开启单键推进 · ⌘⇧0") { store.togglePause() }
                .disabled(!store.connected || (store.transitioning && !store.running))
            HStack {
                Button("推进 · ⌘⇧1") { store.advance() }.disabled(!store.running || store.completed)
                Button("撤销 · ⌘⇧2") { store.undo() }.disabled(!store.running)
            }
            Divider()
            Button("配对与设置…") {
                openWindow(id: "keyboard-settings")
                NSApp.activate(ignoringOtherApps: true)
            }
            Button("授权键盘控制…") { store.requestPermission() }
            HStack {
                Button("断开连接") { store.disconnect() }.disabled(!store.connected && !store.pairing)
                Spacer()
                Button("退出") { store.disconnect(); NSApp.terminate(nil) }
            }
        }
        .buttonStyle(.borderless)
        .padding(18)
        .frame(width: 330)
    }
}

private struct KeyboardSettings: View {
    @ObservedObject var store: KeyboardAgentStore

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(spacing: 12) {
                Image(systemName: "keyboard").font(.system(size: 34))
                VStack(alignment: .leading, spacing: 4) {
                    Text("一副键盘，双屏推进").font(.title2.bold())
                    Text("网页留在左屏，右屏操作时也能推进结果。")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
            }
            GroupBox("1 · 连接网页预览") {
                VStack(alignment: .leading, spacing: 10) {
                    Text("在网页全屏预览的「键盘助手」中创建配对，复制连接信息或下载配对文件。")
                        .font(.callout).foregroundStyle(.secondary)
                    HStack {
                        Button("从剪贴板粘贴配对") { store.pastePairing() }.disabled(store.connected || store.pairing)
                        Button("导入配对文件…") { store.importPairing() }.disabled(store.connected || store.pairing)
                        Spacer()
                        if store.connected { Label("已配对", systemImage: "checkmark.circle.fill").foregroundStyle(.green) }
                    }
                    TextField("服务地址，例如 https://example.com/studio", text: $store.serverURL)
                    TextField("预览会话 ID", text: $store.sessionId)
                    SecureField("一次性配对码", text: $store.pairingCode)
                    HStack {
                        if store.connected {
                            Button("断开连接") { store.disconnect() }
                        } else {
                            Button(store.pairing ? "连接中…" : "连接预览") { Task { await store.pair() } }
                                .disabled(store.pairing || store.serverURL.isEmpty || store.sessionId.isEmpty || store.pairingCode.isEmpty)
                        }
                        Text("配对不会自动开启监听").font(.caption).foregroundStyle(.secondary)
                    }
                }
                .textFieldStyle(.roundedBorder)
                .disabled(store.pairing)
                .padding(8)
            }
            GroupBox("2 · 选择按键并开启") {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Picker("推进数字键", selection: $store.digit) {
                            ForEach(0...9, id: \.self) { Text(String($0)).tag($0) }
                        }
                        .frame(width: 170)
                        .disabled(store.running || store.transitioning)
                        Spacer()
                        Button(store.running ? "暂停推进" : "开启单键推进") { store.togglePause() }
                            .disabled(!store.canStart)
                    }
                    Text("开启后，数字 \(store.digit)（含小键盘）只推进本预览，不会输入到右屏应用。暂停后立即恢复普通输入。")
                        .font(.callout).fixedSize(horizontal: false, vertical: true)
                    Text("⌘⇧1 推进  ·  ⌘⇧2 撤销  ·  ⌘⇧0 暂停 / 继续")
                        .font(.callout).foregroundStyle(.secondary)
                    HStack {
                        Button("请求键盘权限") { store.requestPermission() }
                        Button("辅助功能设置") { store.openPrivacy("Privacy_Accessibility") }
                        Button("输入监控设置") { store.openPrivacy("Privacy_ListenEvent") }
                    }
                    .font(.caption)
                }
                .padding(8)
            }
            VStack(alignment: .leading, spacing: 5) {
                Text(store.progress).font(.headline).monospacedDigit()
                Text(store.message).font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Text("助手仅识别所选数字与快捷键；不读取或保存键入文本。网页关闭、网络异常或权限中断时停止接管，恢复需手动开启。")
                .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .padding(24)
        .frame(width: 590)
    }
}