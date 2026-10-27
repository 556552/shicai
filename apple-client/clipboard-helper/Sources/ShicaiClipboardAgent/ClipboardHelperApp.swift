import AppKit
import ShicaiClipboardCore
import SwiftUI

@main
struct ClipboardHelperApp: App {
    @StateObject private var store = ClipboardAgentStore()
    var body: some Scene {
        MenuBarExtra {
            ClipboardMenu(store: store)
        } label: {
            Image(systemName: store.preferences.captureEnabled ? "clipboard.fill" : "clipboard")
        }
        .menuBarExtraStyle(.window)
        Window("蓍蔡剪贴板助手", id: "clipboard-settings") {
            ClipboardSettings(store: store)
        }.defaultSize(width: 690, height: 720)
    }
}

private struct ClipboardMenu: View {
    @ObservedObject var store: ClipboardAgentStore
    @Environment(\.openWindow) private var openWindow
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("蓍蔡剪贴板助手").font(.headline)
            Text(store.status).font(.caption).foregroundStyle(.secondary).lineLimit(3)
            Text("本机待上传 \(store.queue.count) 条").font(.subheadline)
            if let success = store.lastSuccess { Text("最近确认：\(success.formatted(date: .omitted, time: .shortened))").font(.caption).foregroundStyle(.secondary) }
            Divider()
            Toggle("收录新复制内容", isOn: Binding(get: { store.preferences.captureEnabled }, set: { store.setCaptureEnabled($0) }))
            Toggle("上传到已配对工作区", isOn: Binding(get: { store.preferences.uploadEnabled }, set: { store.setUploadEnabled($0) }))
            Button("收录当前剪贴板") { Task { await store.capture(explicit: true) } }.disabled(store.connection == nil || store.busy)
            Button("立即重试上传") { Task { await store.retryUpload() } }.disabled(store.connection == nil || store.busy)
            Button("打开网页整理内容", action: store.openWeb).disabled(store.connection == nil)
            Button("连接、设置与本机队列") { NSApp.activate(ignoringOtherApps: true); openWindow(id: "clipboard-settings") }
            Divider()
            Button("退出助手") { NSApp.terminate(nil) }
        }.padding(16).frame(width: 300)
    }
}

private struct ClipboardSettings: View {
    @ObservedObject var store: ClipboardAgentStore
    @State private var destructiveAction: String?
    @State private var alertVisible = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Text("网页照常使用，助手补充桌面复制记录").font(.title3).bold()
                Text("配对后，开启采集会将新复制内容暂存并上传到您的工作区，包括 Word、微信等应用。网页的识别开关和手动粘贴继续独立使用。首次启动不会读取正文；系统权限、应用的复制格式和轮询间隔会影响收录，快速覆盖的中间内容可能无法取得。")
                    .font(.caption).foregroundStyle(.secondary)
                GroupBox("工作区连接") {
                    VStack(alignment: .leading, spacing: 9) {
                        TextField("网页服务地址，例如 https://您的域名", text: $store.serverInput)
                        TextField("设备名称", text: $store.deviceName)
                        TextField("配对编号", text: $store.pairingId)
                        SecureField("配对码", text: $store.pairingCode)
                        Toggle("配对完成后收录当前内容一次", isOn: $store.includeCurrentAtPairing)
                        HStack {
                            Button("导入网页下载的配对文件", action: store.importPairingPackage)
                            Button("连接工作区") { Task { await store.pair() } }.disabled(store.busy || store.connection != nil)
                        }
                        if let connection = store.connection {
                            Text("已连接：\(connection.server)\n设备：\(connection.deviceName)").font(.caption).textSelection(.enabled)
                            HStack {
                                Button("打开网页", action: store.openWeb)
                                Button("断开连接") { confirm("disconnect") }
                            }
                        }
                        Text("先在网页「选择剪贴板内容 → Mac 采集助手」创建设备配对；助手只取得收录权限，不保存网站登录密码。断开不会撤销云端设备，请在网页中撤销。")
                            .font(.caption).foregroundStyle(.secondary)
                    }.padding(8)
                }
                GroupBox("采集与上传") {
                    VStack(alignment: .leading, spacing: 10) {
                        Toggle("收录新复制内容", isOn: Binding(get: { store.preferences.captureEnabled }, set: { store.setCaptureEnabled($0) }))
                        Toggle("允许上传到工作区", isOn: Binding(get: { store.preferences.uploadEnabled }, set: { store.setUploadEnabled($0) }))
                        HStack {
                            Button("主动收录当前内容") { Task { await store.capture(explicit: true) } }
                            Button("打开系统设置", action: store.openSystemSettings)
                        }.disabled(store.connection == nil || store.busy)
                        Text("较新 macOS 需要在系统剪贴板隐私设置中允许助手持续读取；自动采集不会反复弹出读取请求。来源应用名称根据前台应用推测，可能不准确。")
                            .font(.caption).foregroundStyle(.secondary)
                        Toggle("登录时启动助手", isOn: Binding(get: { store.loginEnabled }, set: { store.setLoginEnabled($0) }))
                        Text(store.loginMessage).font(.caption).foregroundStyle(.secondary)
                        HStack {
                            Toggle("纯文本", isOn: $store.preferences.includeText)
                            Toggle("HTML / RTF / RTFD", isOn: $store.preferences.includeRichText)
                            Toggle("图片", isOn: $store.preferences.includeImages)
                        }
                        Text("排除应用 Bundle ID（每行一个）").font(.caption)
                        TextEditor(text: $store.excludedAppsInput).font(.system(.caption, design: .monospaced)).frame(height: 62)
                        HStack {
                            Text("检测间隔（秒）")
                            TextField("秒", value: $store.preferences.pollSeconds, format: .number).frame(width: 60)
                            Text("本机条数上限")
                            TextField("条", value: $store.preferences.maxRecords, format: .number).frame(width: 60)
                        }
                        HStack {
                            Text("队列容量（MiB）")
                            TextField("MiB", value: Binding(get: { store.preferences.maxBytes / 1048576 }, set: { store.preferences.maxBytes = min(32, max(1, $0)) * 1048576 }), format: .number).frame(width: 60)
                            Text("单条容量（MiB）")
                            TextField("MiB", value: Binding(get: { store.preferences.maxRecordBytes / 1048576 }, set: { store.preferences.maxRecordBytes = min(12, max(1, $0)) * 1048576 }), format: .number).frame(width: 60)
                        }
                        Text("检测间隔 0.5–10 秒；队列 1–32 MiB，默认 16 MiB。单条上限同时受服务器限制。容量满会暂停采集并保留原有队列和当前原始快照，请先上传或导出。")
                            .font(.caption).foregroundStyle(.secondary)
                        Button("保存采集设置", action: store.savePreferences)
                    }.padding(8)
                }
                GroupBox("本机队列与恢复") {
                    VStack(alignment: .leading, spacing: 9) {
                        Text("待上传 \(store.queue.count) 条 · 本机队列已加密，只有完整回执确认后才移除记录。")
                        HStack {
                            Button("重试上传") { Task { await store.retryUpload() } }
                            Button("重新打开存储") { Task { await store.reopenStorage() } }
                            Button("显示存储目录", action: store.revealStorage)
                        }
                        HStack {
                            Button("导出加密备份") { Task { await store.exportQueue(encrypted: true) } }
                            Button("导出可读原文") { Task { await store.exportQueue(encrypted: false) } }
                            Button("合并加密备份") { Task { await store.importQueue() } }
                            Button("导出旧工作区原文") { Task { await store.exportArchivedQueue() } }
                        }
                        if store.stagedSnapshotAvailable {
                            Text("存在待处理原始快照：转换失败、容量满或意外退出后仍保留。恢复不会读取系统当前内容。").font(.caption)
                            HStack {
                                Button("恢复原始快照") { Task { await store.recoverStagedSnapshot() } }
                                Button("导出原始快照") { Task { await store.exportStagedSnapshot() } }
                                Button("删除原始快照") { confirm("snapshot") }
                            }
                        }
                        ForEach(store.queue.prefix(100)) { record in
                            HStack {
                                VStack(alignment: .leading) { Text(record.title).lineLimit(1); Text(record.capturedAt).font(.caption).foregroundStyle(.secondary) }
                                Spacer()
                                Button("删除") { confirm(record.eventId) }
                            }
                        }
                        if store.queue.count > 100 { Text("此处展示前 100 条；完整队列可导出。").font(.caption) }
                    }.padding(8)
                }
                GroupBox("更新与卸载") {
                    VStack(alignment: .leading, spacing: 9) {
                        TextField("维护者提供的 HTTPS 更新清单地址（可选）", text: $store.preferences.updateManifestURL)
                        HStack {
                            Button("保存更新地址", action: store.savePreferences)
                            Button("检查更新") { Task { await store.checkUpdate() } }.disabled(store.updateBusy)
                            if store.update != nil { Button("下载并校验更新") { Task { await store.downloadUpdate() } }.disabled(store.updateBusy) }
                        }
                        Text(store.updateMessage).font(.caption).foregroundStyle(.secondary)
                        if let notes = store.update?.notes { Text(notes).font(.caption) }
                        Text("更新采用手动替换应用，保留队列与钥匙串。卸载前可导出队列，并在网页撤销设备；清除本机数据会删除本机队列、登录启动和助手钥匙串，云端素材继续保留。退出后把应用移至废纸篓完成卸载。")
                            .font(.caption).foregroundStyle(.secondary)
                        Button("清除本机数据并退出", role: .destructive) { confirm("uninstall") }
                    }.padding(8)
                }
                Text(store.notice).font(.caption).textSelection(.enabled)
                if !store.error.isEmpty { Text(store.error).font(.caption).foregroundStyle(.red).textSelection(.enabled) }
            }.padding(22)
        }
        .alert("确认此操作", isPresented: $alertVisible) {
            Button("取消", role: .cancel) { destructiveAction = nil }
            Button("确认", role: .destructive) {
                if destructiveAction == "disconnect" { store.disconnect() }
                else if destructiveAction == "snapshot" { Task { await store.discardStagedSnapshot() } }
                else if destructiveAction == "uninstall" { store.clearLocalDataAndQuit() }
                else if let id = destructiveAction { Task { await store.dropRecord(id) } }
                destructiveAction = nil
            }
        } message: { Text(destructiveAction == "disconnect" ? "断开会删除当前连接凭据。本机队列保留，需在网页另行撤销设备。" : "删除的本机记录或密钥无法恢复，请先导出需要保留的内容。云端素材不会被删除。") }
        .onAppear { store.refreshLoginStatus() }
    }
    private func confirm(_ action: String) { destructiveAction = action; alertVisible = true }
}