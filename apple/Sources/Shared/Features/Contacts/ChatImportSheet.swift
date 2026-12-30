import SwiftUI

// MARK: - Chat Import Sheet (2-Step Push Preview)

public struct ChatImportSheet: View {
    @Bindable var store: AppStore
    public let contactId: String
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    enum InputSource: String, CaseIterable, Identifiable {
        case text = "贴聊天文字"
        case screenshots = "选聊天截图"

        var id: String { rawValue }
    }

    enum StepRoute: Hashable {
        case preview
    }

    @State private var navPath: [StepRoute] = []
    @State private var inputSource: InputSource = .text
    @State private var rawText = ""
    @State private var selectedImages: [Data] = []
    @State private var autoExtractMemory = true

    @State private var isParsing = false
    @State private var isSaving = false
    @State private var isSwapped = false
    @State private var previewTitle: String?
    @State private var previewMessages: [ChatMessageRecord] = []
    @State private var showLocalQuickKeySheet = false
    @State private var errorMessage: String?

    public init(store: AppStore, contactId: String) {
        self.store = store
        self.contactId = contactId
    }

    private var canProceed: Bool {
        guard !isParsing else { return false }
        switch inputSource {
        case .text: return !rawText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        case .screenshots: return !selectedImages.isEmpty
        }
    }

    public var body: some View {
        NavigationStack(path: $navPath) {
            Group {
                if isParsing {
                    VStack(spacing: 16) {
                        Spacer()
                        SeeCueCatHeadView(mood: .thinking, size: 70)
                        Text("正在识别对话与气泡顺序…")
                            .font(.headline)
                            .foregroundStyle(SeeCueColor.fg)
                        Spacer()
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .transition(SeeCueMotion.swapTransition(reduceMotion))
                } else {
                    inputStepView
                        .transition(SeeCueMotion.swapTransition(reduceMotion))
                }
            }
            .animation(.snappy(duration: 0.25), value: isParsing)
            .background(SeeCueColor.canvas)
            .navigationTitle("导入聊天")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("解析预览") {
                        Task { await parseChat() }
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(!canProceed)
                }
            }
            .navigationDestination(for: StepRoute.self) { route in
                if route == .preview {
                    previewStepView
                }
            }
        }
        .sheet(isPresented: $showLocalQuickKeySheet) {
            QuickKeySheet(store: store)
        }
        #if os(iOS)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 560, height: 600)
        #endif
    }

    private var inputStepView: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Picker("导入方式", selection: $inputSource.animation(.snappy(duration: 0.22))) {
                    ForEach(InputSource.allCases) { item in
                        Text(item.rawValue).tag(item)
                    }
                }
                .pickerStyle(.segmented)

                if inputSource == .text {
                    TextEditor(text: $rawText)
                        .font(.subheadline)
                        .scrollContentBackground(.hidden)
                        .padding(10)
                        .frame(minHeight: 240)
                        .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(SeeCueColor.line, lineWidth: 1))
                        .overlay(alignment: .topLeading) {
                            if rawText.isEmpty {
                                Text("粘贴一段聊天记录，如：\nTA：今天加班好累\n我：辛苦啦 要不要早点歇着")
                                    .font(.subheadline)
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                                    .padding(16)
                                    .allowsHitTesting(false)
                            }
                        }

                    HStack {
                        Spacer()
                        Button {
                            if let pasted = PlatformClipboard.readText(), !pasted.isEmpty {
                                rawText = rawText.isEmpty ? pasted : rawText + "\n" + pasted
                            }
                        } label: {
                            Label("粘贴文字", systemImage: "doc.on.clipboard")
                                .font(.caption.weight(.medium))
                        }
                        .buttonStyle(.glass)
                    }
                } else {
                    ImageAttachmentBar(images: $selectedImages, maxCount: 8)
                        .padding(14)
                        .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(SeeCueColor.line, lineWidth: 1))
                }

                Toggle("同时提炼记住的小事、经验与新印象变化", isOn: $autoExtractMemory)
                    .font(.subheadline)
                    .tint(SeeCueColor.accent)

                if let errorMessage, !errorMessage.isEmpty {
                    Text(errorMessage)
                        .font(.footnote)
                        .foregroundStyle(SeeCueColor.danger)
                }
            }
            .padding(20)
        }
        .scrollDismissesKeyboard(.interactively)
    }

    private var previewStepView: some View {
        VStack(spacing: 0) {
            HStack {
                Text("共识别 \(previewMessages.count) 条消息")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)
                    .monospacedDigit()
                Spacer()
                Button {
                    withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.24)) {
                        isSwapped.toggle()
                    }
                } label: {
                    Label("互换双方", systemImage: "arrow.left.arrow.right")
                        .font(.caption.weight(.medium))
                }
                .buttonStyle(.glass)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 10)

            HairlineDivider()

            ScrollView {
                LazyVStack(spacing: 10) {
                    ForEach(previewMessages) { msg in
                        if msg.sender == .system {
                            Text(msg.content)
                                .font(.caption2)
                                .foregroundStyle(SeeCueColor.fgSubtle)
                                .multilineTextAlignment(.center)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 4)
                                .background(SeeCueColor.surface2, in: Capsule())
                                .frame(maxWidth: .infinity)
                        } else {
                            let isMe = isSwapped ? (msg.sender == .target) : (msg.sender == .me)
                            HStack {
                                if isMe { Spacer(minLength: 48) }
                                Text(msg.content)
                                    .font(.subheadline)
                                    .foregroundStyle(isMe ? SeeCueColor.onAccent : SeeCueColor.fg)
                                    .padding(.horizontal, 12)
                                    .padding(.vertical, 8)
                                    .background(
                                        isMe ? SeeCueColor.accent : SeeCueColor.bubbleOtherBg,
                                        in: RoundedRectangle(cornerRadius: 14, style: .continuous)
                                    )
                                if !isMe { Spacer(minLength: 48) }
                            }
                        }
                    }
                }
                .padding(16)
            }

            if let errorMessage, !errorMessage.isEmpty {
                Text(errorMessage)
                    .font(.footnote)
                    .foregroundStyle(SeeCueColor.danger)
                    .padding(.horizontal, 16)
                    .padding(.bottom, 10)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .background(SeeCueColor.canvas)
        .navigationTitle("气泡预览")
        .inlineNavigationTitle()
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button {
                    Task { await confirmSave() }
                } label: {
                    if isSaving {
                        ProgressView().controlSize(.small)
                    } else {
                        Text("确认存下")
                    }
                }
                .buttonStyle(.glassProminent)
                .disabled(isSaving || previewMessages.isEmpty)
            }
        }
    }

    private func parseChat() async {
        if store.needsAIKey {
            showLocalQuickKeySheet = true
            return
        }
        isParsing = true
        errorMessage = nil
        defer { isParsing = false }

        do {
            let preview = try await store.parseChatPreview(
                contactId: contactId,
                rawText: inputSource == .text ? rawText : "",
                images: inputSource == .screenshots ? selectedImages : [],
                source: inputSource == .screenshots ? .screenshot : .textPaste
            )
            previewTitle = preview.title
            previewMessages = preview.messages
            isSwapped = false
            navPath.append(.preview)
        } catch let appError as AppError where appError.isComplianceCancelledOrRequired {
            return
        } catch {
            errorMessage = error.localizedDescription
            PlatformHaptics.warning()
        }
    }

    private func confirmSave() async {
        guard !isSaving, !previewMessages.isEmpty else { return }
        isSaving = true
        errorMessage = nil
        defer { isSaving = false }

        let finalMessages = previewMessages.map { msg -> ChatMessageRecord in
            var copy = msg
            if isSwapped {
                if msg.sender == .me {
                    copy.sender = .target
                } else if msg.sender == .target {
                    copy.sender = .me
                }
            }
            return copy
        }

        do {
            let saved = try await store.commitImportedChat(
                contactId: contactId,
                title: previewTitle,
                messages: finalMessages,
                source: inputSource == .screenshots ? .screenshot : .textPaste,
                autoExtractMemory: autoExtractMemory
            )
            await store.loadContactBundle(contactId: contactId, force: true)
            await store.refreshAll()
            PlatformHaptics.success()
            dismiss()
            store.showToast("已存下 \(saved.messages.count) 条聊天记录", tone: .success)
        } catch let appError as AppError where appError.isComplianceCancelledOrRequired {
            return
        } catch {
            errorMessage = error.localizedDescription
            PlatformHaptics.warning()
        }
    }
}
