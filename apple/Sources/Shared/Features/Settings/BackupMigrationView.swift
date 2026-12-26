import SwiftUI
import UniformTypeIdentifiers

// MARK: - Backup UTType & FileDocument

public extension UTType {
    static let seecueBackup = UTType(importedAs: "com.newmeet.backup", conformingTo: .zip)
}

struct SeeCueBackupDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.seecueBackup, .zip, .data] }

    var data: Data

    init(data: Data) {
        self.data = data
    }

    init(configuration: ReadConfiguration) throws {
        self.data = configuration.file.regularFileContents ?? Data()
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: data)
    }
}

// MARK: - Backup Migration View

public struct BackupMigrationView: View {
    @Bindable var store: AppStore

    @State private var includeMedia = true
    @State private var isExporting = false
    @State private var exportDocument: SeeCueBackupDocument?
    @State private var exportFilename = "seecue-backup.seecue"
    @State private var showExporter = false

    @State private var showImporter = false
    @State private var pendingImportURL: URL?

    public init(store: AppStore) {
        self.store = store
    }

    public var body: some View {
        Form {
            Section {
                Toggle("打包时包含聊天截图与精选图片", isOn: $includeMedia)
                    .tint(SeeCueColor.accent)

                Button {
                    Task { await prepareExport() }
                } label: {
                    HStack {
                        if isExporting {
                            ProgressView().controlSize(.small)
                        } else {
                            Image(systemName: "square.and.arrow.up")
                        }
                        Text("导出 .seecue 数据包")
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(.glassProminent)
                .disabled(isExporting)
            } header: {
                Text("导出备份")
            } footer: {
                Text("为保护安全，AI 钥匙和社交平台登录状态绝不会被打包进导出文件。")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                Button {
                    showImporter = true
                } label: {
                    HStack {
                        Image(systemName: "square.and.arrow.down")
                        Text("选择 .seecue / .newmeet 文件导入")
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(.glass)
            } header: {
                Text("导入恢复")
            } footer: {
                Text("导入会替换当前设备数据；覆盖前程序会自动备份一份原有数据（保留最近 3 份）。")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)
        }
        .formStyle(.grouped)
        .warmPaperCanvas()
        .navigationTitle("数据与备份")
        .inlineNavigationTitle()
        .fileExporter(
            isPresented: $showExporter,
            document: exportDocument,
            contentType: .seecueBackup,
            defaultFilename: exportFilename
        ) { result in
            exportDocument = nil
            switch result {
            case .success:
                PlatformHaptics.success()
                store.showToast("备份包已导出", tone: .success)
            case .failure(let error):
                store.showToast("导出失败：\(error.localizedDescription)", tone: .error)
            }
        }
        .fileImporter(
            isPresented: $showImporter,
            allowedContentTypes: [.seecueBackup, .zip, .data],
            allowsMultipleSelection: false
        ) { result in
            switch result {
            case .success(let urls):
                if let url = urls.first {
                    pendingImportURL = url
                }
            case .failure(let error):
                store.showToast("无法打开文件：\(error.localizedDescription)", tone: .error)
            }
        }
        .sheet(isPresented: Binding(
            get: { pendingImportURL != nil },
            set: { if !$0 { pendingImportURL = nil } }
        )) {
            if let url = pendingImportURL {
                BackupImportConfirmSheet(store: store, url: url) {
                    pendingImportURL = nil
                }
            }
        }
    }

    private func prepareExport() async {
        isExporting = true
        defer { isExporting = false }

        do {
            let exportedURL = try await store.backupService.exportBackup(includeMedia: includeMedia)
            defer {
                try? FileManager.default.removeItem(at: exportedURL)
            }
            let data = try Data(contentsOf: exportedURL)
            exportDocument = SeeCueBackupDocument(data: data)
            exportFilename = exportedURL.lastPathComponent
            showExporter = true
        } catch {
            store.showToast("导出失败：\(error.localizedDescription)", tone: .error)
            PlatformHaptics.warning()
        }
    }
}

// MARK: - Backup Import Confirmation Sheet (Reusable for Global .onOpenURL)

public struct BackupImportConfirmSheet: View {
    @Bindable var store: AppStore
    public let url: URL
    public let onDismissed: () -> Void
    @Environment(\.dismiss) private var dismiss

    @State private var summary: BackupInspectSummary?
    @State private var isInspecting = true
    @State private var inspectError: String?
    @State private var importError: String?
    @State private var acknowledged = false
    @State private var isImporting = false

    public init(store: AppStore, url: URL, onDismissed: @escaping () -> Void) {
        self.store = store
        self.url = url
        self.onDismissed = onDismissed
    }

    public var body: some View {
        NavigationStack {
            Group {
                if isInspecting {
                    VStack(spacing: 12) {
                        ProgressView()
                        Text("正在校验备份包…")
                            .font(.footnote)
                            .foregroundStyle(SeeCueColor.fgMuted)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .warmPaperCanvas()
                } else if let inspectError {
                    ContentUnavailableView(
                        "无法读取此备份包",
                        systemImage: "exclamationmark.triangle",
                        description: Text(inspectError)
                    )
                    .warmPaperCanvas()
                } else if let summary {
                    Form {
                        Section("备份包摘要") {
                            LabeledContent("文件", value: url.lastPathComponent)
                            LabeledContent("版本", value: "v\(summary.manifest.appVersion) (格式 v\(summary.manifest.formatVersion))")
                            LabeledContent("导出时间", value: summary.manifest.exportedAt)
                            LabeledContent("联系人", value: "\(summary.manifest.counts["contacts"] ?? 0) 位")
                                .monospacedDigit()
                            LabeledContent("印象条目", value: "\(summary.manifest.counts["contact_traits"] ?? 0) 条")
                                .monospacedDigit()
                            LabeledContent("聊天会话", value: "\(summary.manifest.counts["chat_sessions"] ?? 0) 段")
                                .monospacedDigit()
                            LabeledContent("含图片附件", value: summary.manifest.includeMediaAssets ? "\(summary.manifest.mediaCount) 张 (\(BackupFormatters.bytes(summary.manifest.totalMediaBytes)))" : "不含图片")
                        }
                        .listRowBackground(Color.clear)
                        .listRowSeparatorTint(SeeCueColor.line)

                        if !summary.warnings.isEmpty {
                            Section("提醒") {
                                ForEach(summary.warnings, id: \.self) { warning in
                                    Text(warning)
                                        .font(.caption)
                                        .foregroundStyle(SeeCueColor.warning)
                                }
                            }
                            .listRowBackground(Color.clear)
                        }

                        if !summary.errors.isEmpty {
                            Section("校验问题") {
                                ForEach(summary.errors, id: \.self) { err in
                                    Text(err)
                                        .font(.caption)
                                        .foregroundStyle(SeeCueColor.danger)
                                }
                            }
                            .listRowBackground(Color.clear)
                        }

                        if let importError, !importError.isEmpty {
                            Section {
                                Text(importError)
                                    .font(.footnote)
                                    .foregroundStyle(SeeCueColor.danger)
                            }
                            .listRowBackground(Color.clear)
                        }

                        if summary.valid {
                            Section {
                                Toggle("我已知晓导入会替换当前设备数据（覆盖前会自动备份一份）", isOn: $acknowledged)
                                    .font(.subheadline)
                                    .tint(SeeCueColor.accent)
                            }
                            .listRowBackground(Color.clear)
                        }
                    }
                    .formStyle(.grouped)
                    .warmPaperCanvas()
                }
            }
            .navigationTitle("导入备份确认")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") {
                        onDismissed()
                        dismiss()
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task { await performImport() }
                    } label: {
                        if isImporting {
                            ProgressView().controlSize(.small)
                        } else {
                            Text("确认恢复")
                        }
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(!(summary?.valid == true && acknowledged && !isImporting))
                }
            }
            .task {
                await inspectFile()
            }
        }
        #if os(iOS)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 500, height: 520)
        #endif
    }

    private func inspectFile() async {
        isInspecting = true
        defer { isInspecting = false }

        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }

        do {
            summary = try await store.backupService.inspectBackup(at: url)
        } catch {
            inspectError = error.localizedDescription
        }
    }

    private func performImport() async {
        isImporting = true
        importError = nil
        defer { isImporting = false }

        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }

        do {
            let result = try await store.backupService.importBackup(from: url)
            await store.reloadAfterBackupRestore()
            PlatformHaptics.success()
            onDismissed()
            dismiss()
            store.showToast("已恢复备份（还原 \(result.restoredMediaCount) 张图片）", tone: .success)
        } catch {
            importError = "导入失败：\(error.localizedDescription)"
            PlatformHaptics.warning()
        }
    }
}

enum BackupFormatters {
    static func bytes(_ count: Int64) -> String {
        let formatter = ByteCountFormatter()
        formatter.countStyle = .file
        return formatter.string(fromByteCount: count)
    }
}
