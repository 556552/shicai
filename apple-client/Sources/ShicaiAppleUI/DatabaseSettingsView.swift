import SwiftUI

struct DatabaseSettingsView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @State private var driver = "sqlite"
    @State private var sqlitePath = "server-data/random-token-studio.sqlite3"
    @State private var host = ""
    @State private var port = 3306
    @State private var user = ""
    @State private var password = ""
    @State private var database = "random_token_studio"
    @State private var confirmingInitialization = false
    @State private var initialized = false

    private var canSubmit: Bool {
        if driver == "sqlite" {
            return !sqlitePath.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
        return !host.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && (1...65_535).contains(port)
            && !user.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !database.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("数据库模式") {
                    Picker("驱动", selection: $driver) {
                        Text("本地 SQLite").tag("sqlite")
                        Text("MySQL 服务").tag("mysql")
                    }
                    .pickerStyle(.segmented)
                    Text(driver == "sqlite"
                         ? "SQLite 零配置、单文件，适合本机默认使用。"
                         : "MySQL 适合服务器部署、多设备和多连接访问。")
                        .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                }
                if driver == "sqlite" {
                    Section("SQLite") {
                        TextField("数据文件路径", text: $sqlitePath)
                            .autocorrectionDisabled()
                        Text("相对路径由当前数据服务解析；macOS 内置服务默认位于应用支持目录。")
                            .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                    }
                } else {
                    Section("MySQL") {
                        TextField("主机", text: $host)
                            #if os(iOS)
                            .textContentType(.URL)
                            #endif
                            .autocorrectionDisabled()
                        TextField("端口", value: $port, format: .number).monospacedDigit()
                        TextField("用户", text: $user).textContentType(.username).autocorrectionDisabled()
                        AppleLabeledTextField("密码（留空保留服务端已存密码）", text: $password, isSecure: true)
                            .textContentType(.password)
                        TextField("数据库", text: $database).autocorrectionDisabled()
                    }
                }
                Section {
                    HStack {
                        Button("测试连接", systemImage: "network") {
                            Task { await testConnection() }
                        }
                        Button("保存并初始化", systemImage: "cylinder.split.1x2") {
                            confirmingInitialization = true
                        }
                        .buttonStyle(ApplePrimaryButtonStyle())
                    }
                    .disabled(!canSubmit || store.isBusy)
                    if let result = store.databaseConnectionResult {
                        Label(result.message, systemImage: result.ok ? "checkmark.circle.fill" : "xmark.circle.fill")
                            .foregroundStyle(result.ok ? AppleSemanticColor.success : AppleSemanticColor.danger)
                            .textSelection(.enabled)
                    }
                }
                Section("安全与切换说明") {
                    Label("密码只会发送给当前已验证的数据服务，Apple 客户端不会保存数据库密码。", systemImage: "lock.shield")
                    Text("切换连接不会删除原数据库，但应用将立即改用新数据源。建议切换前导出 ZIP 备份。")
                        .foregroundStyle(AppleSemanticColor.secondaryText)
                }
            }
            .formStyle(.grouped)
            .navigationTitle("数据库连接")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } } }
            .task {
                guard !initialized else { return }
                install(store.snapshot.database)
                initialized = true
            }
            .confirmationDialog(
                driver == "mysql" ? "切换到 MySQL 并初始化？" : "切换到 SQLite 并初始化？",
                isPresented: $confirmingInitialization,
                titleVisibility: .visible
            ) {
                Button("保存连接并初始化") {
                    Task {
                        await store.initializeDatabase(
                            driver: driver, path: sqlitePath, host: host, port: port,
                            user: user, password: password, database: database
                        )
                        guard store.errorMessage.isEmpty else { return }
                        password = ""
                        install(store.snapshot.database)
                    }
                }
                Button("取消", role: .cancel) {}
            } message: {
                Text("当前应用会立即切换到该数据源，并自动创建或升级所需表结构。")
            }
        }
        #if os(macOS)
        .frame(minWidth: 600, minHeight: 600)
        #endif
    }

    private func testConnection() async {
        await store.testDatabaseConnection(
            driver: driver, path: sqlitePath, host: host, port: port,
            user: user, password: password, database: database
        )
    }

    private func install(_ config: DatabaseConfiguration) {
        driver = config.driver == "mysql" ? "mysql" : "sqlite"
        sqlitePath = config.path
        host = config.host
        port = config.port > 0 ? config.port : 3306
        user = config.user
        database = config.database
    }
}
