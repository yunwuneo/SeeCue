import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

// MARK: - AgentComposerView

/// 底部固定输入盒：最多 4 张截图、聚焦联系人选择、唯一主按钮（发送/停止双态）。
public struct AgentComposerView: View {
    public static let maxImages = AgentSessionController.maxDraftImages

    @Binding public var text: String
    @Binding public var images: [PendingImageAttachment]
    public let pendingCoachHandoff: AgentCoachHandoffDraft?
    public let focusContactId: String?
    public let contacts: [ContactSummary]
    public let aiStatus: AIRuntimeStatus
    public let isStreaming: Bool
    public let hasPendingConfirmation: Bool
    public let hideAIKeyHint: Bool
    public let transientLimitHint: String?
    public let focusTrigger: Int
    public let photoPickerTrigger: Int

    public let onAddImages: ([Data]) -> Void
    public let onRemoveImage: (UUID) -> Void
    public let onClearCoachHandoff: (() -> Void)?
    public let onSelectFocusContact: (String?) -> Void
    public let onSend: () -> Void
    public let onStop: () -> Void
    public let onOpenQuickKey: () -> Void
    public let onOpenAISettings: () -> Void
    public let onFocusChange: ((Bool) -> Void)?

    @FocusState private var isFieldFocused: Bool
    @State private var pickerItems: [PhotosPickerItem] = []
    @State private var showPhotosPicker = false
    @State private var showFileImporter = false
    @State private var isDropTargeted = false
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    public init(
        text: Binding<String>,
        images: Binding<[PendingImageAttachment]>,
        pendingCoachHandoff: AgentCoachHandoffDraft? = nil,
        focusContactId: String?,
        contacts: [ContactSummary],
        aiStatus: AIRuntimeStatus,
        isStreaming: Bool,
        hasPendingConfirmation: Bool,
        hideAIKeyHint: Bool = false,
        transientLimitHint: String?,
        focusTrigger: Int,
        photoPickerTrigger: Int,
        onAddImages: @escaping ([Data]) -> Void,
        onRemoveImage: @escaping (UUID) -> Void,
        onClearCoachHandoff: (() -> Void)? = nil,
        onSelectFocusContact: @escaping (String?) -> Void,
        onSend: @escaping () -> Void,
        onStop: @escaping () -> Void,
        onOpenQuickKey: @escaping () -> Void,
        onOpenAISettings: @escaping () -> Void,
        onFocusChange: ((Bool) -> Void)? = nil
    ) {
        self._text = text
        self._images = images
        self.pendingCoachHandoff = pendingCoachHandoff
        self.focusContactId = focusContactId
        self.contacts = contacts
        self.aiStatus = aiStatus
        self.isStreaming = isStreaming
        self.hasPendingConfirmation = hasPendingConfirmation
        self.hideAIKeyHint = hideAIKeyHint
        self.transientLimitHint = transientLimitHint
        self.focusTrigger = focusTrigger
        self.photoPickerTrigger = photoPickerTrigger
        self.onAddImages = onAddImages
        self.onRemoveImage = onRemoveImage
        self.onClearCoachHandoff = onClearCoachHandoff
        self.onSelectFocusContact = onSelectFocusContact
        self.onSend = onSend
        self.onStop = onStop
        self.onOpenQuickKey = onOpenQuickKey
        self.onOpenAISettings = onOpenAISettings
        self.onFocusChange = onFocusChange
    }

    private var needsAIKey: Bool {
        !aiStatus.deepseekConfigured
    }

    private var hasVisionBlocker: Bool {
        !images.isEmpty && !aiStatus.visionConfigured
    }

    private var hasContent: Bool {
        !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !images.isEmpty
    }

    private var remainingSlots: Int {
        max(0, Self.maxImages - images.count)
    }

    private var canTapSend: Bool {
        guard !hasPendingConfirmation else { return false }
        if needsAIKey { return true }
        guard hasContent else { return false }
        if hasVisionBlocker { return false }
        return true
    }

    private var recentContacts: [ContactSummary] {
        Array(contacts.prefix(5))
    }

    private var hintContent: (symbol: String, text: String, linkLabel: String?, tint: Color, action: (() -> Void)?)? {
        if hasPendingConfirmation {
            return ("hand.raised", "先处理上面的确认", nil, SeeCueColor.fgMuted, nil)
        }
        if needsAIKey && !hideAIKeyHint {
            return ("key", "还没连上 AI", "去填 API Key", SeeCueColor.warning, onOpenQuickKey)
        }
        if hasVisionBlocker {
            return ("photo.badge.exclamationmark", "截图识别还没配置，附带截图暂时发不出", "去设置", SeeCueColor.warning, onOpenAISettings)
        }
        if let transientLimitHint, !transientLimitHint.isEmpty {
            return ("info.circle", transientLimitHint, nil, SeeCueColor.warning, nil)
        }
        return nil
    }

    public var body: some View {
        let shape = RoundedRectangle(cornerRadius: SeeCueRadius.composer, style: .continuous)
        let horizontalOuter: CGFloat = {
            #if os(iOS)
            return 12
            #else
            return 24
            #endif
        }()
        let bottomOuter: CGFloat = {
            #if os(iOS)
            return 8
            #else
            return 16
            #endif
        }()

        VStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 0) {
                if let handoff = pendingCoachHandoff {
                    coachHandoffBanner(handoff)
                }

                if let hint = hintContent {
                    hintRow(hint)
                }

                if !images.isEmpty {
                    attachmentStrip
                }

                textInputField

                accessoryBar
            }
            .background(isDropTargeted ? SeeCueColor.accentSoft : SeeCueColor.elevated, in: shape)
            .overlay {
                if isDropTargeted {
                    shape.strokeBorder(
                        SeeCueColor.accent,
                        style: StrokeStyle(lineWidth: 1, dash: [5, 4])
                    )
                } else {
                    shape.strokeBorder(
                        isFieldFocused ? SeeCueColor.accentBorder : SeeCueColor.lineStrong,
                        lineWidth: 1
                    )
                }
            }
            .frame(maxWidth: SeeCueLayout.readableWidth)
            .padding(.horizontal, horizontalOuter)
            .padding(.top, 8)
            .padding(.bottom, 4)

            AIDisclosureNote(.standard)
                .frame(maxWidth: SeeCueLayout.readableWidth, alignment: .center)
                .padding(.horizontal, horizontalOuter)
                .padding(.bottom, bottomOuter)
        }
        .frame(maxWidth: .infinity)
        .background(SeeCueColor.canvas)
        .photosPicker(
            isPresented: $showPhotosPicker,
            selection: $pickerItems,
            maxSelectionCount: max(1, remainingSlots),
            matching: .images
        )
        .fileImporter(
            isPresented: $showFileImporter,
            allowedContentTypes: [.image],
            allowsMultipleSelection: true
        ) { result in
            guard case .success(let urls) = result else { return }
            var loaded: [Data] = []
            for url in urls {
                let accessed = url.startAccessingSecurityScopedResource()
                defer { if accessed { url.stopAccessingSecurityScopedResource() } }
                if let data = try? Data(contentsOf: url) {
                    loaded.append(normalizeImageData(data))
                }
            }
            if !loaded.isEmpty {
                onAddImages(loaded)
            }
        }
        .onChange(of: pickerItems) { _, newItems in
            guard !newItems.isEmpty else { return }
            Task { @MainActor in
                var loaded: [Data] = []
                for item in newItems {
                    if let raw = try? await item.loadTransferable(type: Data.self) {
                        loaded.append(normalizeImageData(raw))
                    }
                }
                if !loaded.isEmpty {
                    onAddImages(loaded)
                }
                pickerItems = []
            }
        }
        .onAppear {
            guard focusTrigger > 0 else { return }
            DispatchQueue.main.async {
                isFieldFocused = true
            }
        }
        .onChange(of: focusTrigger) { _, _ in
            isFieldFocused = true
        }
        .onChange(of: photoPickerTrigger) { _, _ in
            if remainingSlots > 0 {
                showPhotosPicker = true
            }
        }
        .onChange(of: isFieldFocused) { _, focused in
            onFocusChange?(focused)
        }
        #if os(macOS)
        .onPasteCommand(of: [.png, .tiff, .image]) { _ in
            pasteClipboardImage()
        }
        .dropDestination(for: URL.self) { urls, _ in
            guard remainingSlots > 0 else { return false }
            var loaded: [Data] = []
            for url in urls {
                if let type = try? url.resourceValues(forKeys: [.contentTypeKey]).contentType,
                   type.conforms(to: .image),
                   let data = try? Data(contentsOf: url) {
                    loaded.append(normalizeImageData(data))
                }
            }
            if !loaded.isEmpty {
                onAddImages(loaded)
                return true
            }
            return false
        } isTargeted: { targeted in
            isDropTargeted = targeted
        }
        #endif
    }

    private func coachHandoffBanner(_ handoff: AgentCoachHandoffDraft) -> some View {
        let rawWho = handoff.contactNickname?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let who = rawWho.isEmpty ? "召唤军师" : rawWho
        let versionPart = handoff.version > 1 ? " · 第 \(handoff.version) 版" : ""
        let preview = ContextAssembler.clipForBudget(
            handoff.inputContext.split(whereSeparator: { $0.isWhitespace }).joined(separator: " "),
            maxLength: 56
        )
        return HStack(spacing: 8) {
            Image(systemName: "arrow.turn.down.right")
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(SeeCueColor.accentFg)

            VStack(alignment: .leading, spacing: 1) {
                Text("来自帮我回 · \(who)\(versionPart)")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SeeCueColor.fgSecondary)
                    .monospacedDigit()
                    .lineLimit(1)
                if !preview.isEmpty {
                    Text(preview)
                        .font(.caption2)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                        .lineLimit(1)
                }
            }

            Spacer(minLength: 4)

            if let onClearCoachHandoff {
                Button {
                    PlatformHaptics.selection()
                    onClearCoachHandoff()
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(SeeCueColor.fgSubtle)
                        .frame(width: 24, height: 24)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("移除带入的帮我回上下文")
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 7)
        .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .strokeBorder(SeeCueColor.line, lineWidth: 1)
        )
        .padding(.horizontal, 10)
        .padding(.top, 10)
    }

    private func hintRow(
        _ hint: (symbol: String, text: String, linkLabel: String?, tint: Color, action: (() -> Void)?)
    ) -> some View {
        HStack(spacing: 5) {
            Image(systemName: hint.symbol)
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(hint.tint)

            Text(hint.text)
                .font(.caption)
                .foregroundStyle(hint.tint)
                .lineLimit(1)

            if let linkLabel = hint.linkLabel, let action = hint.action {
                Text("·")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
                Button {
                    PlatformHaptics.selection()
                    action()
                } label: {
                    HStack(spacing: 2) {
                        Text(linkLabel)
                        Image(systemName: "arrow.right")
                            .font(.system(size: 9, weight: .semibold))
                    }
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SeeCueColor.accentFg)
                }
                .buttonStyle(.plain)
            }

            Spacer(minLength: 0)
        }
        .padding(.horizontal, 14)
        .padding(.top, 10)
    }

    private var attachmentStrip: some View {
        HStack(alignment: .center, spacing: 8) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(Array(images.enumerated()), id: \.element.id) { idx, item in
                        ZStack(alignment: .topTrailing) {
                            PlatformDataImage(data: item.data)
                                .frame(width: 56, height: 56)
                                .clipShape(RoundedRectangle(cornerRadius: SeeCueRadius.field, style: .continuous))
                                .overlay(
                                    RoundedRectangle(cornerRadius: SeeCueRadius.field, style: .continuous)
                                        .strokeBorder(SeeCueColor.lineStrong, lineWidth: 1)
                                )

                            Button {
                                onRemoveImage(item.id)
                            } label: {
                                Image(systemName: "xmark")
                                    .font(.system(size: 9, weight: .bold))
                                    .foregroundStyle(SeeCueColor.onAccent)
                                    .frame(width: 18, height: 18)
                                    .background(SeeCueColor.fg.opacity(0.78), in: Circle())
                                    .frame(width: 32, height: 32)
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .offset(x: 10, y: -10)
                            .accessibilityLabel("移除第 \(idx + 1) 张截图")
                        }
                        .padding(.top, 4)
                        .padding(.trailing, 4)
                    }
                }
            }

            Text("\(images.count) / \(Self.maxImages)")
                .font(.caption2.monospacedDigit())
                .foregroundStyle(SeeCueColor.fgSubtle)
        }
        .padding(.horizontal, 14)
        .padding(.top, 10)
    }

    private var textInputField: some View {
        let placeholder = hasPendingConfirmation ? "先处理上面的确认" : "问点什么，或粘贴截图…"
        let lineRange: ClosedRange<Int> = {
            #if os(iOS)
            return 1...6
            #else
            return 1...8
            #endif
        }()

        return TextField(placeholder, text: $text, axis: .vertical)
            .textFieldStyle(.plain)
            .font(.body)
            .foregroundStyle(SeeCueColor.fg)
            .lineLimit(lineRange)
            .focused($isFieldFocused)
            .disabled(hasPendingConfirmation)
            .padding(.horizontal, 16)
            .padding(.top, 12)
            .padding(.bottom, 4)
            .frame(minHeight: 44, alignment: .topLeading)
            #if os(macOS)
            .onKeyPress(keys: [.return]) { press in
                if press.modifiers.contains(.shift) {
                    return .ignored
                }
                if Self.isMacIMEComposing() {
                    return .ignored
                }
                if isStreaming {
                    return .handled
                }
                triggerSend()
                return .handled
            }
            #endif
            #if os(iOS)
            .toolbar {
                ToolbarItemGroup(placement: .keyboard) {
                    Button {
                        showPhotosPicker = true
                    } label: {
                        Label("贴截图", systemImage: "photo.on.rectangle.angled")
                    }
                    .disabled(remainingSlots == 0)

                    if UIPasteboard.general.hasImages {
                        Button {
                            pasteClipboardImage()
                        } label: {
                            Label("粘贴图片", systemImage: "doc.on.clipboard")
                        }
                        .disabled(remainingSlots == 0)
                    }

                    Spacer()

                    Button {
                        isFieldFocused = false
                    } label: {
                        Image(systemName: "keyboard.chevron.compact.down")
                    }
                    .accessibilityLabel("收起键盘")
                }
            }
            #endif
    }

    private var accessoryBar: some View {
        HStack(spacing: 4) {
            // 添加截图
            #if os(iOS)
            Button {
                PlatformHaptics.selection()
                if remainingSlots > 0 {
                    showPhotosPicker = true
                }
            } label: {
                Image(systemName: "photo.on.rectangle.angled")
                    .font(.system(size: 15))
                    .foregroundStyle(remainingSlots > 0 ? SeeCueColor.fgMuted : SeeCueColor.fgSubtle)
                    .frame(width: 32, height: 32)
            }
            .buttonStyle(.plain)
            .disabled(remainingSlots == 0 || hasPendingConfirmation)
            .accessibilityLabel("添加截图")
            #else
            Menu {
                Button {
                    showPhotosPicker = true
                } label: {
                    Label("从照片选…", systemImage: "photo.on.rectangle")
                }
                Button {
                    showFileImporter = true
                } label: {
                    Label("从文件选…", systemImage: "doc")
                }
                Button {
                    pasteClipboardImage()
                } label: {
                    Label("粘贴剪贴板图片", systemImage: "doc.on.clipboard")
                }
            } label: {
                Image(systemName: "paperclip")
                    .font(.system(size: 15))
                    .foregroundStyle(remainingSlots > 0 ? SeeCueColor.fgMuted : SeeCueColor.fgSubtle)
                    .frame(width: 32, height: 32)
            }
            .menuStyle(.borderlessButton)
            .menuIndicator(.hidden)
            .frame(width: 32, height: 32)
            .disabled(remainingSlots == 0 || hasPendingConfirmation)
            .help(remainingSlots > 0 ? "添加截图" : "最多附 \(Self.maxImages) 张截图")
            #endif

            // 聊谁（聚焦联系人）
            Menu {
                ForEach(recentContacts) { contact in
                    Button {
                        PlatformHaptics.selection()
                        onSelectFocusContact(contact.id)
                    } label: {
                        Label(
                            contact.nickname,
                            systemImage: contact.id == focusContactId ? "checkmark" : "person"
                        )
                    }
                }
                if focusContactId != nil {
                    Divider()
                    Button {
                        PlatformHaptics.selection()
                        onSelectFocusContact(nil)
                    } label: {
                        Label("不聚焦任何人", systemImage: "xmark.circle")
                    }
                }
            } label: {
                Image(systemName: focusContactId == nil ? "person.crop.circle" : "person.crop.circle.fill")
                    .font(.system(size: 15))
                    .foregroundStyle(focusContactId == nil ? SeeCueColor.fgMuted : SeeCueColor.accentFg)
                    .frame(width: 32, height: 32)
            }
            #if os(macOS)
            .menuStyle(.borderlessButton)
            .menuIndicator(.hidden)
            .frame(width: 32, height: 32)
            .help("选择聊谁")
            #endif
            .disabled(contacts.isEmpty || hasPendingConfirmation)
            .accessibilityLabel("选择聚焦的联系人")

            Spacer(minLength: 8)

            // 发送 / 停止 双态按钮（全视图唯一主按钮）
            if isStreaming {
                stopButton
            } else {
                sendButton
            }
        }
        .padding(.horizontal, 8)
        .padding(.bottom, 8)
        .frame(height: 44)
    }

    private var sendButtonSize: CGFloat {
        #if os(iOS)
        return 36
        #else
        return 30
        #endif
    }

    @ViewBuilder
    private var sendButton: some View {
        let icon = Image(systemName: "arrow.up")
            .font(.system(size: 14, weight: .semibold))
            .contentTransition(.symbolEffect(.replace))
            .frame(width: sendButtonSize, height: sendButtonSize)

        if reduceTransparency {
            Button {
                triggerSend()
            } label: {
                icon
                    .foregroundStyle(SeeCueColor.onAccent)
                    .background(SeeCueColor.accent, in: Circle())
                    .opacity(canTapSend ? 1.0 : 0.4)
            }
            .buttonStyle(.plain)
            .disabled(!canTapSend)
            .accessibilityLabel("发送")
        } else {
            Button {
                triggerSend()
            } label: {
                Image(systemName: "arrow.up")
                    .font(.system(size: 14, weight: .semibold))
                    .contentTransition(.symbolEffect(.replace))
                    .frame(width: sendButtonSize, height: sendButtonSize)
            }
            .buttonStyle(.glassProminent)
            .buttonBorderShape(.circle)
            .tint(SeeCueColor.accent)
            .disabled(!canTapSend)
            .accessibilityLabel("发送")
        }
    }

    private var stopButton: some View {
        Button {
            PlatformHaptics.selection()
            onStop()
        } label: {
            Image(systemName: "stop.fill")
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(SeeCueColor.fg)
                .contentTransition(.symbolEffect(.replace))
                .frame(width: sendButtonSize, height: sendButtonSize)
                .background(SeeCueColor.surface2, in: Circle())
                .overlay(Circle().strokeBorder(SeeCueColor.lineStrong, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("停止生成")
        #if os(macOS)
        .help("停止生成（Esc）")
        #endif
    }

    private func triggerSend() {
        guard canTapSend else { return }
        if needsAIKey {
            onOpenQuickKey()
            return
        }
        PlatformHaptics.lightImpact()
        #if os(iOS)
        isFieldFocused = false
        #endif
        onSend()
    }

    private func pasteClipboardImage() {
        guard remainingSlots > 0 else { return }
        if let raw = PlatformClipboard.readImageData() {
            onAddImages([normalizeImageData(raw)])
        }
    }

    private func normalizeImageData(_ data: Data) -> Data {
        #if os(iOS)
        if let image = UIImage(data: data), let jpeg = image.jpegData(compressionQuality: 0.88) {
            return jpeg
        }
        return data
        #elseif os(macOS)
        if let nsImage = NSImage(data: data),
           let tiff = nsImage.tiffRepresentation,
           let rep = NSBitmapImageRep(data: tiff),
           let jpeg = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.88]) {
            return jpeg
        }
        return data
        #else
        return data
        #endif
    }

    #if os(macOS)
    private static func isMacIMEComposing() -> Bool {
        guard let client = NSApp.keyWindow?.firstResponder as? any NSTextInputClient else {
            return false
        }
        return client.hasMarkedText()
    }
    #endif
}
