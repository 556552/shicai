import SwiftUI
#if os(macOS)
import AppKit
#elseif os(iOS)
import UIKit
#endif

struct OpenCapabilitiesView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @State private var webhookEnabled = false
    @State private var webhookURL = ""
    @State private var webhookSecret = ""
    @State private var webhookSecretConfigured = false
    @State private var webhookEvents = "*"
    @State private var revealsToken = false
    @State private var initialized = false
    @State private var copiedLabel = ""
    @State private var issueTokenTask: Task<Void, Never>?

    private var parsedEvents: [String] {
        webhookEvents.components(separatedBy: CharacterSet(charactersIn: ",，\n"))
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
    }

    private var baseURL: String {
        store.openCapabilitiesBaseURL.isEmpty ? "当前数据服务" : store.openCapabilitiesBaseURL
    }

    var body: some View {
        NavigationStack {
            Group {
                if store.openCapabilities == nil {
                    ProgressView("载入开放能力…")
                } else {
                    Form {
                        apiTokenSection
                        webhookSection
                        Section("安全说明") {
                            Label("API token 和书签工具 token 仅在签发时显示，关闭本页后会从客户端内存中清除。", systemImage: "lock.shield")
                            Text("Webhook 签名使用 HMAC SHA-256。服务端默认拒绝本机和内网回调地址，以降低 SSRF 风险。")
                                .foregroundStyle(AppleSemanticColor.secondaryText)
                        }
                    }
                    .formStyle(.grouped)
                }
            }
            .navigationTitle("开放能力")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } }
                ToolbarItem(placement: .primaryAction) {
                    Button("刷新", systemImage: "arrow.clockwise") {
                        initialized = false
                        Task { await load() }
                    }
                }
            }
            .task { await load() }
            .onDisappear {
                issueTokenTask?.cancel()
                issueTokenTask = nil
                store.clearIssuedAPIToken()
            }
        }
        #if os(macOS)
        .frame(minWidth: 680, minHeight: 680)
        #endif
    }

    @ViewBuilder
    private var apiTokenSection: some View {
        Section("HTTP API") {
            LabeledContent("命令地址", value: "\(baseURL)/api/{command}")
            Button("签发新 token", systemImage: "key") {
                issueTokenTask?.cancel()
                revealsToken = false
                issueTokenTask = Task { await store.issueAPIToken() }
            }
            if let token = store.issuedAPIToken {
                HStack(alignment: .firstTextBaseline) {
                    Text(revealsToken ? token.token : maskedToken(token.token))
                        .font(.system(.body, design: .monospaced))
                        .textSelection(.enabled)
                        .privacySensitive()
                        .accessibleLineLimit(2)
                    Spacer()
                    Button(revealsToken ? "隐藏" : "显示", systemImage: revealsToken ? "eye.slash" : "eye") {
                        revealsToken.toggle()
                    }
                    Button("复制", systemImage: "doc.on.doc") { copy(token.token, label: "API token") }
                }
                if !token.expiresAt.isEmpty {
                    LabeledContent("到期时间", value: token.expiresAt)
                }
                DisclosureGroup("CLI 示例") {
                    CapabilityCodeBlock(text: cliExample(token: token.token)) {
                        copy(cliExample(token: token.token), label: "CLI 命令")
                    }
                }
                if !token.bookmarkToken.isEmpty {
                    DisclosureGroup("浏览器书签工具") {
                        Text("该 token 只允许调用 bookmark_save，权限和有效期都独立于通用 API token。")
                            .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                        CapabilityCodeBlock(text: bookmarklet(token: token.bookmarkToken)) {
                            copy(bookmarklet(token: token.bookmarkToken), label: "书签工具")
                        }
                        if !token.bookmarkExpiresAt.isEmpty {
                            LabeledContent("书签 token 到期", value: token.bookmarkExpiresAt)
                        }
                    }
                }
                if !copiedLabel.isEmpty {
                    Label("已复制 \(copiedLabel)", systemImage: "checkmark.circle.fill").foregroundStyle(AppleSemanticColor.success)
                }
            } else {
                Text("签发后请立即安全保存；服务端不会再次返回同一 token。")
                    .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
            }
        }
    }

    @ViewBuilder
    private var webhookSection: some View {
        Section("Webhook 回调") {
            Toggle("启用命令成功回调", isOn: $webhookEnabled)
            TextField("https://example.com/webhook", text: $webhookURL)
                #if os(iOS)
                .textContentType(.URL)
                #endif
                .autocorrectionDisabled()
            AppleLabeledTextField(webhookSecretConfigured ? "已设置，输入新密钥可替换" : "签名密钥（可选）", text: $webhookSecret, isSecure: true)
            TextField("* 或 add_items, save_generation_history", text: $webhookEvents)
                .autocorrectionDisabled()
            Text("事件过滤支持 *、完整命令名，以及类似 add:* 的命令前缀。")
                .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
            HStack {
                Button("保存设置", systemImage: "square.and.arrow.down") {
                    Task {
                        await store.saveOpenCapabilities(
                            enabled: webhookEnabled,
                            url: webhookURL,
                            secret: webhookSecret,
                            secretConfigured: webhookSecretConfigured,
                            events: parsedEvents
                        )
                        guard store.errorMessage.isEmpty, let webhook = store.openCapabilities?.webhook else { return }
                        install(webhook)
                    }
                }
                Button("发送测试", systemImage: "paperplane") {
                    Task {
                        await store.testOpenWebhook(
                            enabled: webhookEnabled,
                            url: webhookURL,
                            secret: webhookSecret,
                            secretConfigured: webhookSecretConfigured,
                            events: parsedEvents
                        )
                    }
                }
                .disabled(webhookURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            if let result = store.openWebhookTestResult {
                Label(result.message, systemImage: result.ok ? "checkmark.circle.fill" : "xmark.circle.fill")
                    .foregroundStyle(result.ok ? AppleSemanticColor.success : AppleSemanticColor.danger)
                if let status = result.status { LabeledContent("HTTP 状态", value: status.formatted()) }
            }
        }
    }

    private func load() async {
        await store.loadOpenCapabilities()
        guard !initialized, let webhook = store.openCapabilities?.webhook else { return }
        install(webhook)
        initialized = true
    }

    private func install(_ webhook: OpenWebhookSettings) {
        webhookEnabled = webhook.enabled
        webhookURL = webhook.url
        webhookSecret = ""
        webhookSecretConfigured = webhook.secretConfigured
        webhookEvents = webhook.events.joined(separator: ", ")
    }

    private func cliExample(token: String) -> String {
        let apiBase = store.openCapabilitiesBaseURL.isEmpty ? "http://127.0.0.1:4174" : store.openCapabilitiesBaseURL
        return [
            "curl -X POST \"\(apiBase)/api/load_app_data\" \\",
            "  -H \"content-type: application/json\" \\",
            "  -H \"x-access-token: \(token)\" \\",
            "  -d '{\"groupId\":null}'",
        ].joined(separator: "\n")
    }

    private func bookmarklet(token: String) -> String {
        let apiBase = store.openCapabilitiesBaseURL.isEmpty ? "http://127.0.0.1:4174" : store.openCapabilitiesBaseURL
        let escapedToken = token.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
        let script = "const text=document.body&&document.body.innerText?document.body.innerText.slice(0,200000):\"\";const payload={title:document.title,url:location.href,selection:String(getSelection&&getSelection()||\"\"),text};fetch(\"\(apiBase)/api/bookmark_save\",{method:\"POST\",mode:\"cors\",headers:{\"content-type\":\"text/plain\",\"x-access-token\":\"\(escapedToken)\"},body:JSON.stringify(payload)}).then(r=>alert(r.ok?\"已保存网页文本\":\"保存失败 \"+r.status)).catch(()=>alert(\"已发送保存请求，请回到应用查看\"))"
        return "javascript:" + (script.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? script)
    }

    private func copy(_ text: String, label: String) {
        copyCapabilityText(text)
        copiedLabel = label
    }
}

private struct CapabilityCodeBlock: View {
    let text: String
    let copy: () -> Void

    var body: some View {
        VStack(alignment: .trailing, spacing: 8) {
            ScrollView(.horizontal) {
                Text(text)
                    .font(.system(.caption, design: .monospaced))
                    .textSelection(.enabled)
                    .privacySensitive()
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            Button("复制", systemImage: "doc.on.doc", action: copy)
        }
        .padding(.vertical, 6)
    }
}

private func maskedToken(_ value: String) -> String {
    guard value.count > 12 else { return String(repeating: "•", count: max(8, value.count)) }
    return "\(value.prefix(6))\(String(repeating: "•", count: 12))\(value.suffix(4))"
}

private func copyCapabilityText(_ value: String) {
    #if os(macOS)
    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(value, forType: .string)
    #elseif os(iOS)
    UIPasteboard.general.string = value
    #endif
}
