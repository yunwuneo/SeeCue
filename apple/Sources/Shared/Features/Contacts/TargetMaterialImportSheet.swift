import SwiftUI

// MARK: - Target Material Import Sheet

public struct TargetMaterialImportSheet: View {
    @Bindable var store: AppStore
    public let contactId: String
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public enum ImportTab: String, CaseIterable, Identifiable {
        case socialLink = "社交主页链接"
        case text = "贴文字动态"
        case screenshots = "选截图"

        public var id: String { rawValue }
    }

    enum DepthPreset: String, CaseIterable, Identifiable {
        case fast = "快速 20"
        case standard = "标准 60"
        case deep = "深度 200"
        case all = "全部"
        case custom = "自定义"

        var id: String { rawValue }

        var countValue: Int? {
            switch self {
            case .fast: return 20
            case .standard: return 60
            case .deep: return 200
            case .all: return 500
            case .custom: return nil
            }
        }
    }

    @State private var activeTab: ImportTab
    @State private var linkInput = ""
    @State private var rawText = ""
    @State private var selectedImages: [Data] = []
    @State private var supplementaryNote = ""

    @State private var depthPreset: DepthPreset = .standard
    @State private var customCountText = "40"
    @State private var collectOptions: SocialCollectOptions = SocialCollectOptions(ownerType: .contact)

    @State private var isWorking = false
    @State private var statusText = "正在读取并整理 TA 的初步印象…"
    @State private var errorMessage: String?

    private enum ActiveSheet: Identifiable {
        case collector(SocialCollectorPresentation)
        case quickKey

        var id: String {
            switch self {
            case .collector(let item): return "collector-\(item.id.uuidString)"
            case .quickKey: return "quickKey"
            }
        }
    }

    @State private var activeSheet: ActiveSheet?
    @State private var pendingSocialPayload: SocialCollectedPayload?
    @FocusState private var isCustomCountFocused: Bool

    public init(store: AppStore, contactId: String, initialTab: ImportTab = .socialLink) {
        self.store = store
        self.contactId = contactId
        self._activeTab = State(initialValue: initialTab)
    }

    private var parsedLink: ParsedSocialLink? {
        store.socialCollector.parseShareTextOrURL(linkInput)
    }

    private var resolvedMaxItems: Int {
        if let value = depthPreset.countValue {
            return value
        }
        return max(5, min(500, Int(customCountText) ?? 40))
    }

    private var canSubmit: Bool {
        guard !isWorking else { return false }
        switch activeTab {
        case .socialLink: return parsedLink != nil
        case .text: return !rawText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        case .screenshots: return !selectedImages.isEmpty
        }
    }

    public var body: some View {
        NavigationStack {
            Group {
                if isWorking {
                    workingView
                        .transition(SeeCueMotion.swapTransition(reduceMotion))
                } else {
                    inputForm
                        .transition(SeeCueMotion.swapTransition(reduceMotion))
                }
            }
            .animation(.snappy(duration: 0.26), value: isWorking)
            .background(SeeCueColor.canvas)
            .navigationTitle("读 TA 主页")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(activeTab == .socialLink ? "读取主页" : "开始整理") {
                        Task { await handleSubmit() }
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(!canSubmit)
                }
            #if os(iOS)
            ToolbarItemGroup(placement: .keyboard) {
                Spacer()
                Button("完成") {
                    isCustomCountFocused = false
                }
            }
            #endif
        }
        }
        .sheet(item: $activeSheet, onDismiss: {
            if let payload = pendingSocialPayload {
                pendingSocialPayload = nil
                Task { await processSocialPayload(payload) }
            }
        }) { sheet in
            switch sheet {
            case .collector(let item):
                SocialLoginCollectorSheet(
                    initialURL: item.url,
                    platform: item.platform,
                    options: item.options,
                    onCompleted: { payload in
                        guard case .collector(let current) = activeSheet, current.id == item.id else { return }
                        pendingSocialPayload = payload
                        activeSheet = nil
                    },
                    onCancel: {
                        pendingSocialPayload = nil
                        activeSheet = nil
                    }
                )
                .id(item.id)
            case .quickKey:
                QuickKeySheet(store: store)
            }
        }
        #if os(iOS)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 560, height: 600)
        #endif
    }

    private var inputForm: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Picker("素材类型", selection: $activeTab.animation(.snappy(duration: 0.22))) {
                    ForEach(ImportTab.allCases) { tab in
                        Text(tab.rawValue).tag(tab)
                    }
                }
                .pickerStyle(.segmented)

                Group {
                    switch activeTab {
                    case .socialLink:
                        socialLinkSection
                    case .text:
                        textSection
                    case .screenshots:
                        screenshotSection
                    }
                }
                .transition(SeeCueMotion.swapTransition(reduceMotion))

                VStack(alignment: .leading, spacing: 6) {
                    Text("补充说明（选填）")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(SeeCueColor.fgSecondary)
                    TextField("比如：线下朋友介绍的，平时其实话不多", text: $supplementaryNote, axis: .vertical)
                        .lineLimit(1...3)
                        .font(.subheadline)
                        .padding(10)
                        .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(SeeCueColor.line, lineWidth: 1))
                }

                Text("读主页整理出的条目都会先标为「待验证」，提醒你主页展示的一面不等于全部真实的 TA。")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)

                AIDisclosureNote(.profile)

                if let errorMessage, !errorMessage.isEmpty {
                    Text(errorMessage)
                        .font(.footnote)
                        .foregroundStyle(SeeCueColor.danger)
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(SeeCueColor.danger.opacity(0.08), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                }
            }
            .padding(20)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    private var socialLinkSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 8) {
                TextField("粘贴小红书 / 抖音 / 微博主页链接或口令…", text: $linkInput, axis: .vertical)
                    .lineLimit(1...3)
                    .font(.subheadline)
                Button {
                    if let pasted = PlatformClipboard.readText(), !pasted.isEmpty {
                        linkInput = pasted
                    }
                } label: {
                    Image(systemName: "doc.on.clipboard")
                }
                .buttonStyle(.glass)
            }
            .padding(12)
            .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(SeeCueColor.line, lineWidth: 1))

            if let parsed = parsedLink {
                HStack(spacing: 8) {
                    Image(systemName: parsed.platform.symbolName)
                        .foregroundStyle(SeeCueColor.accent)
                    Text("已识别：\(parsed.platform.displayName)")
                        .font(.footnote.weight(.medium))
                    Spacer()
                    Image(systemName: "checkmark.circle.fill")
                        .foregroundStyle(SeeCueColor.success)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(SeeCueColor.accentSoft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            }

            VStack(alignment: .leading, spacing: 8) {
                Text("每个板块读取条数")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(SeeCueColor.fgSecondary)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(DepthPreset.allCases) { preset in
                            let selected = depthPreset == preset
                            Button {
                                depthPreset = preset
                            } label: {
                                Text(preset.rawValue)
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(selected ? SeeCueColor.onAccent : SeeCueColor.fgSecondary)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 6)
                                    .background(selected ? SeeCueColor.accent : SeeCueColor.surface2, in: Capsule())
                            }
                            .buttonStyle(.plain)
                        }
                    }
                }
                if depthPreset == .custom {
                    HStack {
                        Text("自定义条数")
                            .font(.footnote)
                            .foregroundStyle(SeeCueColor.fgMuted)
                        TextField("40", text: $customCountText)
                            .font(.footnote)
                            .monospacedDigit()
                            .focused($isCustomCountFocused)
                            #if os(iOS)
                            .keyboardType(.numberPad)
                            #endif
                            .frame(width: 72)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                    }
                }
            }

            HStack(spacing: 12) {
                Toggle("作品", isOn: $collectOptions.includePosts)
                Toggle("喜欢", isOn: $collectOptions.includeLikes)
                Toggle("收藏", isOn: $collectOptions.includeFavorites)
            }
            .toggleStyle(.switch)
            .tint(SeeCueColor.accent)
            .font(.footnote)

            HStack(alignment: .top, spacing: 6) {
                Image(systemName: "checkmark.shield")
                    .font(.caption2)
                    .foregroundStyle(SeeCueColor.fgSubtle)
                    .padding(.top, 1)
                Text("仅限查看公开或你合法可见的信息，请遵守平台规范并尊重他人隐私；登录态与读取结果仅留本机隔离空间。")
                    .font(.caption2)
                    .foregroundStyle(SeeCueColor.fgSubtle)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.top, 2)
        }
    }

    private var textSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            TextEditor(text: $rawText)
                .font(.subheadline)
                .scrollContentBackground(.hidden)
                .padding(10)
                .frame(minHeight: 200)
                .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(SeeCueColor.line, lineWidth: 1))
                .overlay(alignment: .topLeading) {
                    if rawText.isEmpty {
                        Text("粘贴朋友圈文案、简介或你注意到的公开动态…")
                            .font(.subheadline)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                            .padding(16)
                            .allowsHitTesting(false)
                    }
                }
        }
    }

    private var screenshotSection: some View {
        ImageAttachmentBar(images: $selectedImages, maxCount: 6)
            .padding(14)
            .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(SeeCueColor.line, lineWidth: 1))
    }

    private var workingView: some View {
        VStack(spacing: 16) {
            Spacer()
            SeeCueCatHeadView(mood: .thinking, size: 74)
            Text(statusText)
                .font(.headline)
                .foregroundStyle(SeeCueColor.fg)
                .multilineTextAlignment(.center)
            Text("整理出的条目会先标为「待验证」存入档案")
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fgMuted)
            Spacer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(24)
    }

    private func configuredOptions() -> SocialCollectOptions {
        var opts = collectOptions
        opts.maxItemsPerSection = resolvedMaxItems
        opts.enableDeepDive = store.deepDivePolicy.enabled
        opts.maxDeepDiveItems = store.deepDivePolicy.maxItemsPerSnapshot
        opts.ownerType = .contact
        return opts
    }

    private func handleSubmit() async {
        guard activeSheet == nil, !isWorking else { return }
        errorMessage = nil
        dismissKeyboard()
        if store.needsAIKey {
            activeSheet = .quickKey
            return
        }
        if activeTab == .socialLink {
            guard let link = parsedLink else { return }
            guard let url = URL(string: link.urlString) else {
                errorMessage = "主页链接格式无效，请检查后重试。"
                PlatformHaptics.warning()
                return
            }
            let noticeAccepted = await store.requestSocialCollectNoticeIfNeeded()
            guard noticeAccepted else { return }
            pendingSocialPayload = nil
            activeSheet = .collector(
                SocialCollectorPresentation(
                    url: url,
                    platform: link.platform,
                    options: configuredOptions()
                )
            )
            return
        }

        isWorking = true
        statusText = "正在整理 TA 的公开印象…"
        defer { isWorking = false }

        do {
            let note = supplementaryNote.trimmingCharacters(in: .whitespacesAndNewlines)
            let result = try await store.extractTargetMaterials(
                contactId: contactId,
                text: activeTab == .text ? rawText : "",
                images: activeTab == .screenshots ? selectedImages : [],
                supplementaryNote: note.isEmpty ? nil : note
            )
            await store.loadContactBundle(contactId: contactId, force: true)
            await store.refreshAll()
            PlatformHaptics.success()
            dismiss()
            store.showToast("已整理出 \(result.traits.count) 条待验证印象", tone: .success)
        } catch let appError as AppError where appError.isComplianceCancelledOrRequired {
            return
        } catch {
            errorMessage = error.localizedDescription
            PlatformHaptics.warning()
        }
    }

    private func dismissKeyboard() {
        isCustomCountFocused = false
        #if os(iOS)
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
        #endif
    }

    private func processSocialPayload(_ payload: SocialCollectedPayload) async {
        guard !isWorking else { return }
        if store.needsAIKey {
            activeSheet = .quickKey
            return
        }
        isWorking = true
        statusText = "正在汇总 \(payload.platform.displayName) 主页内容…"
        defer { isWorking = false }

        do {
            let snapshot = try await store.socialCollector.buildSnapshot(
                from: payload,
                ownerType: .contact,
                ownerId: contactId
            )
            let note = supplementaryNote.trimmingCharacters(in: .whitespacesAndNewlines)
            let result = try await store.distillSocialSnapshotForTarget(
                snapshotId: snapshot.id,
                contactId: contactId,
                supplementaryNote: note.isEmpty ? nil : note
            )
            await store.loadContactBundle(contactId: contactId, force: true)
            await store.refreshAll()
            PlatformHaptics.success()
            dismiss()
            store.showToast("已整理出 \(result.traits.count) 条待验证印象", tone: .success)
        } catch let appError as AppError where appError.isComplianceCancelledOrRequired {
            return
        } catch {
            errorMessage = error.localizedDescription
            PlatformHaptics.warning()
        }
    }
}
