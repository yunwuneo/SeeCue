import SwiftUI

// MARK: - AgentStageView

/// 「问问 SeeCue」一屏对话主工作台。
/// 零耦合 `AppStore`，通过参数注入控制器与跨模块回调即可双端独立编译与运行。
public struct AgentStageView: View {
    @Bindable public var controller: AgentSessionController
    public let contacts: [ContactSummary]
    public let aiStatus: AIRuntimeStatus
    public let lessonsForContact: (String) -> [EpisodicLessonRecord]
    @Binding public var showConversationsSheet: Bool

    public let onOpenSeeCueLink: (URL) -> Void
    public let onOpenQuickKey: () -> Void
    public let onOpenAISettings: () -> Void
    public let onSaveQuickCueFromCoach: ((AgentCoachArtifact) -> Void)?
    public let onSavePostmortemLesson: ((String, SuggestedLesson) async throws -> Void)?
    public let onDeletePostmortemLesson: ((String, String) async throws -> Void)?
    public let onShowToast: ((String, ToastTone) -> Void)?

    @State private var isNearBottom = true
    @State private var detailItem: AgentArtifactDetailItem?
    @State private var imageViewerState: AgentImageViewerState?
    @State private var showRenameAlert = false
    @State private var renameDraft = ""
    @State private var showDeleteDialog = false
    @State private var pendingSwitchConversationId: String?
    @State private var showLeaveWhileStreamingAlert = false
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public init(
        controller: AgentSessionController,
        contacts: [ContactSummary],
        aiStatus: AIRuntimeStatus,
        lessonsForContact: @escaping (String) -> [EpisodicLessonRecord] = { _ in [] },
        showConversationsSheet: Binding<Bool>,
        onOpenSeeCueLink: @escaping (URL) -> Void,
        onOpenQuickKey: @escaping () -> Void,
        onOpenAISettings: @escaping () -> Void,
        onSaveQuickCueFromCoach: ((AgentCoachArtifact) -> Void)? = nil,
        onSavePostmortemLesson: ((String, SuggestedLesson) async throws -> Void)? = nil,
        onDeletePostmortemLesson: ((String, String) async throws -> Void)? = nil,
        onShowToast: ((String, ToastTone) -> Void)? = nil
    ) {
        self.controller = controller
        self.contacts = contacts
        self.aiStatus = aiStatus
        self.lessonsForContact = lessonsForContact
        self._showConversationsSheet = showConversationsSheet
        self.onOpenSeeCueLink = onOpenSeeCueLink
        self.onOpenQuickKey = onOpenQuickKey
        self.onOpenAISettings = onOpenAISettings
        self.onSaveQuickCueFromCoach = onSaveQuickCueFromCoach
        self.onSavePostmortemLesson = onSavePostmortemLesson
        self.onDeletePostmortemLesson = onDeletePostmortemLesson
        self.onShowToast = onShowToast
    }

    private var needsAIKey: Bool {
        !aiStatus.deepseekConfigured
    }

    private var isEmpty: Bool {
        controller.messages.isEmpty && !controller.isLoadingMessages
    }

    private var activeTitle: String {
        guard let conv = controller.activeConversation, !controller.messages.isEmpty else {
            return "问问 SeeCue"
        }
        let trimmed = conv.title.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? "新对话" : trimmed
    }

    private var focusContact: ContactSummary? {
        guard let fid = controller.focusContactId else { return nil }
        return contacts.first(where: { $0.id == fid })
    }

    private var lastAssistantId: String? {
        controller.messages.last(where: { $0.role == .assistant })?.id
    }

    private var horizontalPadding: CGFloat {
        #if os(iOS)
        return SeeCueSpace.lg
        #else
        return SeeCueSpace.xxl
        #endif
    }

    public var body: some View {
        ScrollViewReader { proxy in
            ZStack(alignment: .bottom) {
                ScrollView {
                    VStack(spacing: 0) {
                        if controller.isLoadingMessages && controller.messages.isEmpty {
                            loadingPlaceholder
                                .containerRelativeFrame(.vertical)
                        } else if isEmpty {
                            AgentEmptyStateView(
                                contacts: contacts,
                                focusContact: focusContact,
                                pendingCoachHandoff: controller.pendingCoachHandoff,
                                needsAIKey: needsAIKey,
                                isComposerFocused: controller.isComposerFocused,
                                onPrefillPrompt: { text in
                                    controller.prefillPrompt(text, focus: true)
                                },
                                onSendPrompt: { text in
                                    if needsAIKey {
                                        controller.prefillPrompt(text, focus: false)
                                        onOpenQuickKey()
                                    } else {
                                        let handoff = controller.pendingCoachHandoff
                                        controller.clearPendingCoachHandoff()
                                        Task {
                                            await controller.sendMessage(
                                                content: text,
                                                handoffContext: handoff,
                                                restoreDraftOnFailure: true
                                            )
                                        }
                                    }
                                },
                                onOpenQuickKey: onOpenQuickKey
                            )
                            .containerRelativeFrame(.vertical)
                            .offset(y: -28)
                        } else {
                            messageList
                                .padding(.top, 20)
                                .padding(.bottom, 16)
                        }
                    }
                    .frame(maxWidth: SeeCueLayout.readableWidth)
                    .padding(.horizontal, horizontalPadding)
                    .frame(maxWidth: .infinity)
                }
                .scrollDismissesKeyboard(.interactively)
                .defaultScrollAnchor(.bottom)
                .onScrollGeometryChange(for: Bool.self) { geometry in
                    let distanceFromBottom = (geometry.contentSize.height + geometry.contentInsets.bottom) - (geometry.contentOffset.y + geometry.containerSize.height)
                    return distanceFromBottom < 120
                } action: { _, nearBottom in
                    withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.18)) {
                        isNearBottom = nearBottom
                    }
                }
                .onChange(of: controller.scrollToBottomTrigger) { _, _ in
                    scrollToBottom(proxy: proxy, force: true)
                }
                .onChange(of: controller.softScrollToBottomTrigger) { _, _ in
                    if isNearBottom {
                        scrollToBottom(proxy: proxy, force: false)
                    }
                }
                .onChange(of: controller.liveContent) { _, _ in
                    if isNearBottom {
                        scrollToBottom(proxy: proxy, force: false)
                    }
                }
                .onChange(of: controller.liveTraces.count) { _, _ in
                    if isNearBottom {
                        scrollToBottom(proxy: proxy, force: false)
                    }
                }

                if !isNearBottom && !isEmpty {
                    jumpToLatestButton {
                        scrollToBottom(proxy: proxy, force: true)
                    }
                    .padding(.bottom, 10)
                    .transition(SeeCueMotion.slideEdge(.bottom, reduceMotion: reduceMotion))
                }
            }
            .background(SeeCueColor.canvas)
            .safeAreaInset(edge: .bottom, spacing: 0) {
                AgentComposerView(
                    text: $controller.draftText,
                    images: $controller.draftImages,
                    pendingCoachHandoff: controller.pendingCoachHandoff,
                    focusContactId: controller.focusContactId,
                    contacts: contacts,
                    aiStatus: aiStatus,
                    isStreaming: controller.isStreamingCurrentConversation,
                    hasPendingConfirmation: controller.hasPendingConfirmation,
                    hideAIKeyHint: isEmpty,
                    transientLimitHint: controller.transientLimitHint,
                    focusTrigger: controller.composerFocusTrigger,
                    photoPickerTrigger: controller.pendingPhotoPickerTrigger,
                    onAddImages: { dataItems in
                        controller.addDraftImages(dataItems)
                    },
                    onRemoveImage: { id in
                        controller.removeDraftImage(id: id)
                    },
                    onClearCoachHandoff: {
                        controller.clearPendingCoachHandoff()
                    },
                    onSelectFocusContact: { id in
                        controller.setFocusContact(id: id)
                    },
                    onSend: {
                        Task { await controller.sendDraft() }
                    },
                    onStop: {
                        Task { await controller.stopStreaming() }
                    },
                    onOpenQuickKey: onOpenQuickKey,
                    onOpenAISettings: onOpenAISettings,
                    onFocusChange: { focused in
                        controller.isComposerFocused = focused
                    }
                )
            }
        }
        .background(SeeCueColor.canvas)
        .navigationTitle(activeTitle)
        .inlineNavigationTitle()
        .contentTransition(.opacity)
        .toolbarTitleMenu {
            if let conv = controller.activeConversation, !controller.messages.isEmpty {
                Button {
                    renameDraft = conv.title
                    showRenameAlert = true
                } label: {
                    Label("重命名", systemImage: "pencil")
                }

                Button {
                    Task { await controller.togglePinConversation(id: conv.id) }
                } label: {
                    Label(conv.pinned ? "取消置顶" : "置顶", systemImage: conv.pinned ? "pin.slash" : "pin")
                }

                Divider()

                Button(role: .destructive) {
                    showDeleteDialog = true
                } label: {
                    Label("删除这段对话", systemImage: "trash")
                }
            }
        }
        .toolbar {
            #if os(iOS)
            ToolbarItem(placement: .topBarLeading) {
                Button {
                    PlatformHaptics.selection()
                    showConversationsSheet = true
                } label: {
                    Image(systemName: "clock.arrow.circlepath")
                }
                .accessibilityLabel("历史对话")
            }
            if let focusContact {
                ToolbarItem(placement: .topBarTrailing) {
                    focusContactChip(focusContact)
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    PlatformHaptics.selection()
                    controller.startNewConversation()
                } label: {
                    Image(systemName: "square.and.pencil")
                }
                .disabled(isEmpty)
                .accessibilityLabel("新对话")
            }
            #else
            ToolbarItem(placement: .navigation) {
                Button {
                    showConversationsSheet = true
                } label: {
                    Image(systemName: "clock.arrow.circlepath")
                }
                .help("历史对话 (⌘⇧H)")
                .accessibilityLabel("历史对话")
            }
            ToolbarItemGroup(placement: .primaryAction) {
                if let focusContact {
                    focusContactChip(focusContact)
                }
                Button {
                    controller.startNewConversation()
                } label: {
                    Image(systemName: "square.and.pencil")
                }
                .disabled(isEmpty)
                .help("新对话 (⌘N)")
                .accessibilityLabel("新对话")
            }
            #endif
        }
        .environment(\.openURL, OpenURLAction { url in
            guard let scheme = url.scheme?.lowercased() else { return .discarded }
            if scheme == "seecue" {
                onOpenSeeCueLink(url)
                return .handled
            }
            if scheme == "https" || scheme == "http" {
                return .systemAction
            }
            return .discarded
        })
        .sheet(isPresented: $showConversationsSheet) {
            AgentConversationsDrawer(
                controller: controller,
                contacts: contacts,
                onSelectConversation: { id in
                    if controller.isStreamingCurrentConversation && controller.activeConversation?.id != id {
                        pendingSwitchConversationId = id
                        showLeaveWhileStreamingAlert = true
                    } else {
                        Task { await controller.selectConversation(id: id) }
                    }
                },
                onNewConversation: {
                    controller.startNewConversation()
                }
            )
        }
        // 唯一挂载点：绝不在卡片内部弹 Sheet
        .sheet(
            item: $controller.activeSocialCollectSheetRequest,
            onDismiss: {
                controller.handleSocialCollectSheetDismissed()
            }
        ) { request in
            SocialLoginCollectorSheet(
                initialURL: request.presentation.url,
                platform: request.presentation.platform,
                options: request.presentation.options,
                onCompleted: { payload in
                    controller.handleSocialCollectSheetCompleted(payload: payload, request: request)
                },
                onCancel: {
                    controller.handleSocialCollectSheetCancelled(request: request)
                }
            )
        }
        .sheet(item: $detailItem) { item in
            let detailLessons: [EpisodicLessonRecord] = {
                if case .postmortem(let a) = item {
                    return lessonsForContact(a.contactId)
                }
                return []
            }()
            AgentArtifactDetailSheet(
                item: item,
                lessons: detailLessons,
                onSaveLesson: onSavePostmortemLesson.map { handler in
                    { cid, suggested in
                        try? await handler(cid, suggested)
                    }
                },
                onDeleteLesson: onDeletePostmortemLesson.map { handler in
                    { cid, lessonId in
                        try? await handler(cid, lessonId)
                    }
                },
                onCopied: { _ in
                    onShowToast?("已复制", .success)
                }
            )
        }
        #if os(iOS)
        .fullScreenCover(item: $imageViewerState) { state in
            AgentImageViewerSheet(state: state)
        }
        #else
        .sheet(item: $imageViewerState) { state in
            AgentImageViewerSheet(state: state)
        }
        #endif
        .alert("重命名对话", isPresented: $showRenameAlert) {
            TextField("输入新标题", text: $renameDraft)
            Button("取消", role: .cancel) {}
            Button("保存") {
                guard let convId = controller.activeConversation?.id else { return }
                let cleaned = String(renameDraft.trimmingCharacters(in: .whitespacesAndNewlines).prefix(80))
                guard !cleaned.isEmpty else { return }
                Task { await controller.renameConversation(id: convId, title: cleaned) }
            }
        }
        .confirmationDialog(
            "删除「\(activeTitle)」？",
            isPresented: $showDeleteDialog,
            titleVisibility: .visible
        ) {
            Button("删除", role: .destructive) {
                guard let convId = controller.activeConversation?.id else { return }
                Task { await controller.deleteConversation(id: convId) }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("这段对话和里面的回复会一起删掉，删了就找不回来。")
        }
        .alert("正在回复，确定离开吗？", isPresented: $showLeaveWhileStreamingAlert) {
            Button("留在这里", role: .cancel) {
                pendingSwitchConversationId = nil
            }
            Button("切过去") {
                if let targetId = pendingSwitchConversationId {
                    pendingSwitchConversationId = nil
                    Task { await controller.selectConversation(id: targetId) }
                }
            }
        } message: {
            Text("回复会在后台继续，随时回来都能看到。")
        }
        .task {
            await controller.bootstrapIfNeeded()
        }
    }

    // MARK: - Subviews

    private var loadingPlaceholder: some View {
        VStack(spacing: 10) {
            ProgressView().controlSize(.small)
            Text("加载对话…")
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fgSubtle)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var messageList: some View {
        LazyVStack(alignment: .leading, spacing: SeeCueSpace.messageGap) {
            ForEach(controller.messages) { message in
                Group {
                    if message.role == .user {
                        AgentUserMessageRow(
                            message: message,
                            loadImageData: { assetId in
                                await controller.loadAttachmentData(assetId: assetId)
                            },
                            onCopy: { text in
                                PlatformClipboard.copyText(text)
                                PlatformHaptics.success()
                                onShowToast?("已复制", .success)
                            },
                            onEditResend: { msg in
                                Task { await controller.editAndResendUserMessage(msg) }
                            },
                            onOpenImages: { images, idx in
                                imageViewerState = AgentImageViewerState(images: images, initialIndex: idx)
                            },
                            onOpenSeeCueLink: onOpenSeeCueLink
                        )
                    } else if message.role == .assistant {
                        let isThisStreaming = controller.isStreamingCurrentConversation
                            && (message.id == controller.activeAssistantMessageId || message.status == .streaming)
                        AgentAssistantMessageRow(
                            message: message,
                            isStreaming: isThisStreaming,
                            isLastAssistant: message.id == lastAssistantId,
                            liveStatusLabel: isThisStreaming ? controller.liveStatusLabel : nil,
                            liveStatusStep: isThisStreaming ? controller.liveStatusStep : 0,
                            contacts: contacts,
                            needsAIKey: needsAIKey,
                            pendingConfirmIds: controller.pendingConfirmIds,
                            confirmErrorsById: controller.confirmErrorsById,
                            lessonsForContact: lessonsForContact,
                            jobStateForArtifact: { art in
                                controller.currentJobState(for: art)
                            },
                            analysisStateForArtifact: { artId in
                                controller.socialCollectAnalysisByArtifactId[artId] ?? .idle
                            },
                            hasSavedLoginForPlatform: { platform in
                                controller.hasSavedLogin(for: platform)
                            },
                            activeSheetArtifactId: controller.activeSocialCollectSheetRequest?.artifactId,
                            onOpenSeeCueLink: onOpenSeeCueLink,
                            onOpenQuickKey: onOpenQuickKey,
                            onCopy: { _ in
                                onShowToast?("已复制", .success)
                            },
                            onRetry: {
                                Task { await controller.retryMessage(message) }
                            },
                            onRegenerate: {
                                Task { await controller.regenerateLastAssistantMessage() }
                            },
                            onTestDraft: { prefill in
                                controller.prefillPrompt(prefill, focus: true)
                            },
                            onSaveCoachToContact: onSaveQuickCueFromCoach,
                            onSaveLesson: onSavePostmortemLesson,
                            onDeleteLesson: onDeletePostmortemLesson,
                            onOpenDetail: { item in
                                detailItem = item
                            },
                            onConfirmDecision: { confirmationId, decision in
                                Task {
                                    await controller.confirmAction(
                                        messageId: message.id,
                                        confirmationId: confirmationId,
                                        decision: decision
                                    )
                                }
                            },
                            onConfirmationExpired: { confirmationId in
                                controller.markConfirmationExpiredLocally(
                                    messageId: message.id,
                                    confirmationId: confirmationId
                                )
                            },
                            onOpenSocialSheet: { art in
                                controller.openSocialCollectSheet(artifact: art, messageId: message.id)
                            },
                            onCancelSocialJob: { art in
                                controller.cancelSocialCollectJob(artifact: art, messageId: message.id)
                            },
                            onUseScreenshotFallback: {
                                controller.requestPhotoPickerForScreenshotFallback()
                            },
                            onAnalyzeSnapshot: { job, artId in
                                Task {
                                    await controller.analyzeCollectedSnapshot(
                                        job: job,
                                        artifactId: artId,
                                        messageId: message.id
                                    )
                                }
                            }
                        )
                    }
                }
                .id(message.id)
            }

            Color.clear
                .frame(height: 1)
                .id("__agent_bottom_anchor__")
        }
    }

    private func focusContactChip(_ contact: ContactSummary) -> some View {
        Menu {
            ForEach(Array(contacts.prefix(5))) { item in
                Button {
                    PlatformHaptics.selection()
                    controller.setFocusContact(id: item.id)
                } label: {
                    Label(
                        item.nickname,
                        systemImage: item.id == contact.id ? "checkmark" : "person"
                    )
                }
            }
            Divider()
            Button {
                let href = AgentLinks.buildSeeCueHref(
                    .contact(contactId: contact.id, openRelationDrawer: true, relationTab: "profile")
                )
                if let url = URL(string: href) {
                    onOpenSeeCueLink(url)
                }
            } label: {
                Label("打开 TA 的档案", systemImage: "person.crop.rectangle.stack")
            }
            Button {
                PlatformHaptics.selection()
                controller.setFocusContact(id: nil)
            } label: {
                Label("不聚焦任何人", systemImage: "xmark.circle")
            }
        } label: {
            HStack(spacing: 5) {
                ContactAvatarView(nickname: contact.nickname, contactId: contact.id, size: 18)
                Text(String(contact.nickname.prefix(6)))
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(SeeCueColor.fg)
                    .lineLimit(1)
                Image(systemName: "chevron.down")
                    .font(.system(size: 9, weight: .semibold))
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
        }
        #if os(macOS)
        .menuStyle(.borderlessButton)
        .menuIndicator(.hidden)
        #endif
        .accessibilityLabel("当前聚焦联系人：\(contact.nickname)")
    }

    @ViewBuilder
    private func jumpToLatestButton(action: @escaping () -> Void) -> some View {
        let icon = Image(systemName: "arrow.down")
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(SeeCueColor.fgSecondary)
            .frame(width: 32, height: 32)

        if reduceTransparency {
            Button(action: action) {
                icon
                    .background(SeeCueColor.surface, in: Circle())
                    .overlay(Circle().strokeBorder(SeeCueColor.lineStrong, lineWidth: 1))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("回到最新")
        } else {
            Button(action: action) {
                icon
                    .glassEffect(.regular.interactive(), in: .circle)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("回到最新")
        }
    }

    private func scrollToBottom(proxy: ScrollViewProxy, force: Bool) {
        let anchorId = "__agent_bottom_anchor__"
        if force {
            isNearBottom = true
        }
        DispatchQueue.main.async {
            if !force || reduceMotion {
                proxy.scrollTo(anchorId, anchor: .bottom)
            } else {
                withAnimation(.easeOut(duration: 0.2)) {
                    proxy.scrollTo(anchorId, anchor: .bottom)
                }
            }
        }
    }
}
