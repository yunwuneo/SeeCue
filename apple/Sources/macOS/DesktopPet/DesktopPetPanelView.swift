import AppKit
import SwiftUI

struct DesktopPetPanelView: View {
    @Bindable var controller: DesktopPetController
    let requestTextFocus: () -> Void
    let relinquishTextFocus: () -> Void

    private enum Input: Hashable { case contactSearch, draft }
    private enum BodyPage: Hashable {
        case capture, modes, analysis, error, detail(PetPanelDetail), result(UUID)
    }

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @FocusState private var focusedInput: Input?
    @State private var requestedInputFocus: Input?
    @State private var contactQuery = ""
    @State private var archiveContactID: String?
    @State private var clipboardHint: String?

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 22, style: .continuous)
        let borderGradient = LinearGradient(
            colors: [
                colorScheme == .dark ? Color.white.opacity(0.16) : Color.white.opacity(0.85),
                SeeCueColor.lineStrong
            ],
            startPoint: .top,
            endPoint: .bottom
        )

        VStack(spacing: 0) {
            header
            if controller.showsCapturePrivacyNote {
                capturePrivacyNote
            }

            GeometryReader { geometry in
                ScrollView {
                    panelContent
                        .padding(.horizontal, SeeCueSpace.lg)
                        .padding(.top, topBodyPadding)
                        .padding(.bottom, SeeCueSpace.md)
                        .frame(
                            maxWidth: .infinity,
                            minHeight: centersBody ? geometry.size.height : nil,
                            alignment: centersBody ? .center : .topLeading
                        )
                }
                .scrollIndicators(.hidden)
                .defaultScrollAnchor(.top)
                .id(bodyPage)
            }

            footer
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .foregroundStyle(SeeCueColor.fg)
        .background(SeeCueColor.canvas, in: shape)
        .clipShape(shape)
        .overlay {
            shape.strokeBorder(borderGradient, lineWidth: 1)
                .allowsHitTesting(false)
        }
        .onChange(of: focusedInput) { _, input in
            if input == nil { clearTextFocus() }
        }
        .onChange(of: controller.panelDetail) { old, new in
            if old == .contactPicker || old == .archivePicker {
                clearTextFocus()
            }
            if new == nil {
                contactQuery = ""
                archiveContactID = nil
            }
        }
        .onChange(of: controller.isSandboxDraftEditorExpanded) { _, expanded in
            if !expanded, requestedInputFocus == .draft { clearTextFocus() }
        }
        .onChange(of: controller.phase) { _, phase in
            if phase != .awaitingMode, requestedInputFocus == .draft { clearTextFocus() }
            clipboardHint = nil
        }
        .onChange(of: controller.capturedAt) { _, _ in
            clipboardHint = nil
        }
        .onChange(of: controller.isPopoverOpen) { _, open in
            guard !open else { return }
            clearTextFocus()
            contactQuery = ""
            archiveContactID = nil
            clipboardHint = nil
        }
    }

    private var bodyPage: BodyPage {
        if let detail = controller.panelDetail { return .detail(detail) }
        switch controller.phase {
        case .idle, .capturing: return .capture
        case .awaitingMode: return .modes
        case .analyzing: return .analysis
        case .ready(let result): return .result(result.id)
        case .permissionRequired, .error: return .error
        }
    }

    private var centersBody: Bool {
        bodyPage == .analysis || bodyPage == .capture
    }

    private var topBodyPadding: CGFloat {
        if case .awaitingMode = controller.phase, controller.panelDetail == nil {
            return SeeCueSpace.xs
        }
        return SeeCueSpace.md
    }

    // MARK: - Header

    private var capturePrivacyNote: some View {
        VStack(spacing: 0) {
            HStack(spacing: SeeCueSpace.xs) {
                Image(systemName: "lock.shield")
                    .accessibilityHidden(true)
                Text("仅暂存内存，点下方模式后才发往你的 AI")
                Spacer(minLength: 6)
                Button("管理", action: controller.openPrivacySettingsInMainWindow)
                    .buttonStyle(.plain)
                    .foregroundStyle(SeeCueColor.accentFg)
                    .accessibilityLabel("管理桌面截屏授权")
            }
            .font(.system(size: 11))
            .foregroundStyle(SeeCueColor.fgMuted)
            .padding(.horizontal, SeeCueSpace.lg)
            .frame(maxHeight: .infinity)

            HairlineDivider()
        }
        .frame(height: 28)
        .background(SeeCueColor.surface.opacity(0.75))
    }

    private var header: some View {
        VStack(spacing: 0) {
            Group {
                if case .ready(let result) = controller.phase, controller.panelDetail == nil {
                    resultHeader(result)
                } else {
                    HStack(spacing: SeeCueSpace.sm) {
                        compactHeader
                        Spacer(minLength: 4)
                        closeButton
                    }
                    .frame(height: 48)
                }
            }
            .padding(.horizontal, SeeCueSpace.lg)

            if showsHeaderDivider {
                HairlineDivider()
            }
        }
        .background(showsTintedHeader ? SeeCueColor.surface.opacity(0.65) : .clear)
    }

    private var showsHeaderDivider: Bool {
        if controller.panelDetail != nil { return true }
        switch controller.phase {
        case .ready: return true
        default: return false
        }
    }

    private var showsTintedHeader: Bool {
        if case .ready = controller.phase, controller.panelDetail == nil { return true }
        return false
    }

    @ViewBuilder
    private var compactHeader: some View {
        switch controller.phase {
        case .awaitingMode:
            Button {
                if controller.panelDetail == .contactPicker {
                    controller.closePanelDetail()
                } else {
                    clearTextFocus()
                    controller.openPanelDetail(.contactPicker)
                }
            } label: {
                HStack(spacing: 7) {
                    if let contact = controller.selectedContact {
                        ContactAvatarView(nickname: contact.nickname, contactId: contact.id, size: 20)
                    } else {
                        Image(systemName: "sparkles")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(SeeCueColor.accentFg)
                            .frame(width: 20, height: 20)
                            .background(SeeCueColor.accentSoft, in: Circle())
                    }
                    Text(controller.selectedContact?.nickname ?? "不绑定具体联系人")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(SeeCueColor.fg)
                        .lineLimit(1)
                    Image(systemName: "chevron.down")
                        .font(.system(size: 9, weight: .bold))
                        .foregroundStyle(SeeCueColor.fgMuted)
                }
                .padding(.leading, 5)
                .padding(.trailing, 10)
                .frame(height: 30)
                .background(SeeCueColor.surface, in: Capsule())
                .overlay { Capsule().strokeBorder(SeeCueColor.line, lineWidth: 1) }
                .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .accessibilityHint("选择本次分析的对象")

        case .analyzing(let mode, _):
            HStack(spacing: 6) {
                Text(mode.desktopPetName)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(SeeCueColor.accentFg)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(SeeCueColor.accentSoft, in: Capsule())
                Text(controller.analysisObjectName)
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(SeeCueColor.fgSecondary)
                    .lineLimit(1)
            }

        case .permissionRequired, .error:
            HStack(spacing: 7) {
                SeeCueCatHeadView(staticMood: .alert, size: 22)
                Text("SeeCue")
                    .font(.system(size: 13, weight: .semibold))
            }

        case .idle, .capturing, .ready:
            HStack(spacing: 7) {
                SeeCueCatHeadView(staticMood: .observing, size: 22)
                Text("SeeCue")
                    .font(.system(size: 13, weight: .semibold))
            }
        }
    }

    private func resultHeader(_ result: PetAnalysisResult) -> some View {
        HStack(spacing: SeeCueSpace.sm) {
            if controller.catMood == .alert {
                SeeCueCatHeadView(staticMood: .alert, size: 22)
            }
            Text(result.mode.desktopPetName)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(SeeCueColor.accentFg)
                .padding(.horizontal, 9)
                .padding(.vertical, 4)
                .background(SeeCueColor.accentSoft, in: Capsule())

            Text(result.objectName)
                .font(.system(size: 13, weight: .medium))
                .foregroundStyle(SeeCueColor.fgSecondary)
                .lineLimit(1)

            Spacer(minLength: 4)

            closeButton
        }
        .frame(height: 52)
    }

    private var closeButton: some View {
        PetCloseIconButton(
            label: controller.currentResult == nil ? "收起桌宠浮层" : "结束本次查看",
            action: controller.closePopover
        )
    }

    // MARK: - Body Content

    @ViewBuilder
    private var panelContent: some View {
        switch controller.panelDetail {
        case .screenshot:
            expandedScreenshot
        case .contactPicker:
            contactPicker(archiving: false)
        case .archivePicker:
            contactPicker(archiving: true)
        case nil:
            switch controller.phase {
            case .idle, .capturing:
                VStack(spacing: SeeCueSpace.sm) {
                    SeeCueCatHeadView(staticMood: .observing, size: 42)
                    Text("正在看当前屏幕…")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(SeeCueColor.fgSecondary)
                }

            case .awaitingMode:
                modeSelection

            case .analyzing(_, let stageText):
                VStack(spacing: SeeCueSpace.md) {
                    SeeCueCatHeadView(mood: .thinking, size: 46)
                    VStack(spacing: 6) {
                        SeeCueDotsView(active: !reduceMotion, dotSize: 5.5)
                        Text(stageText)
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(SeeCueColor.fgSecondary)
                    }
                    Button(action: controller.cancelAnalysis) {
                        Text("先停一下")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(SeeCueColor.fgMuted)
                            .padding(.horizontal, 12)
                            .frame(height: 26)
                            .background(SeeCueColor.surface, in: Capsule())
                            .overlay { Capsule().strokeBorder(SeeCueColor.line, lineWidth: 1) }
                    }
                    .buttonStyle(.plain)
                    .padding(.top, 2)
                }

            case .ready(let result):
                VStack(alignment: .leading, spacing: SeeCueSpace.md) {
                    if let error = controller.saveError {
                        Text(error)
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.danger)
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(SeeCueColor.dangerSoft, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                    }
                    DesktopPetResultView(result: result)
                }

            case .permissionRequired:
                VStack(alignment: .leading, spacing: SeeCueSpace.sm) {
                    errorMessage(
                        title: "需要录屏权限",
                        message: "在系统设置里允许 SeeCue 截取当前整块屏幕，之后点小猫就能直接看聊天。现在也可以直接 ⌘V 粘贴截图。"
                    )
                    if !controller.hasScreenCapturePermission {
                        action("已开启？重新检测", perform: controller.refreshScreenCapturePermission)
                    }
                }

            case .error(let message, let kind):
                switch kind {
                case .captureFailed:
                    errorMessage(title: "没截到屏幕", message: message)
                case .aiNotConfigured:
                    errorMessage(title: "还没连上 AI 服务", message: "请先在设置里填入 API Key 并开启看图能力。")
                case .analysisFailed:
                    errorMessage(title: "这次没分析成功", message: message)
                }
            }
        }
    }

    // MARK: - State A: Clean Capture Status + 3 Tactile Mode Cards

    private var modeSelection: some View {
        VStack(alignment: .leading, spacing: 14) {
            captureStatusStrip

            if controller.isSandboxDraftEditorExpanded {
                sandboxDraftSection
            } else {
                modeActionCards
            }
        }
    }

    private var captureStatusStrip: some View {
        let isClipboard = controller.imageSource == .clipboardPaste
        let statusTitle = isClipboard ? "已读取剪贴板截图" : "已截取当前屏幕"
        let subtitle: String = {
            if let notice = controller.captureNotice {
                return notice
            }
            if controller.isSandboxDraftEditorExpanded {
                return "写一句想发的话，留空也会尝试自动读输入框"
            }
            return "选一种方式，我立刻帮你看"
        }()

        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Circle()
                    .fill(controller.captureNotice == nil ? SeeCueColor.success : SeeCueColor.warning)
                    .frame(width: 7, height: 7)

                Text(statusTitle)
                    .font(.system(size: 13.5, weight: .semibold))
                    .foregroundStyle(SeeCueColor.fg)

                if let appName = controller.detectedSocialAppName {
                    Text("· \(appName)")
                        .font(.system(size: 12.5))
                        .foregroundStyle(SeeCueColor.fgMuted)
                        .lineLimit(1)
                }

                Spacer(minLength: 6)

                Button {
                    controller.summonAndCapture(fromScreen: nil)
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: "arrow.clockwise")
                            .font(.system(size: 10.5, weight: .semibold))
                        Text("重截")
                            .font(.system(size: 11.5, weight: .medium))
                    }
                    .foregroundStyle(SeeCueColor.fgMuted)
                    .padding(.horizontal, 8)
                    .frame(height: 24)
                    .background(SeeCueColor.surface, in: Capsule())
                    .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("重新截取当前屏幕")
            }

            Text(subtitle)
                .font(.system(size: 12))
                .foregroundStyle(controller.captureNotice == nil ? SeeCueColor.fgMuted : SeeCueColor.warning)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var modeActionCards: some View {
        HStack(spacing: 8) {
            PetModeTileButton(
                title: "帮我回",
                subtitle: "给 3 档回复",
                systemImage: "bubble.left.and.text.bubble.right.fill",
                isPrimary: true
            ) {
                controller.selectMode(.coach)
            }

            PetModeTileButton(
                title: "发前看看",
                subtitle: "排雷改写",
                systemImage: "shield.lefthalf.filled",
                isPrimary: false
            ) {
                controller.selectMode(.sandbox)
            }

            PetModeTileButton(
                title: "事后复盘",
                subtitle: "拆局转折",
                systemImage: "sparkles.rectangle.stack",
                isPrimary: false
            ) {
                controller.selectMode(.postmortem)
            }
        }
    }

    private var sandboxDraftSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let hint = controller.sandboxDraftMissingHint {
                HStack(spacing: 5) {
                    Image(systemName: "info.circle.fill")
                        .font(.system(size: 11))
                    Text(hint)
                        .font(.caption)
                }
                .foregroundStyle(SeeCueColor.warning)
            }

            TextField("写一句打算发的话（留空则自动读聊天输入框）", text: $controller.sandboxDraftText)
                .font(.system(size: 13))
                .textFieldStyle(.plain)
                .padding(.horizontal, 12)
                .frame(height: 36)
                .background(SeeCueColor.elevated, in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                .overlay {
                    RoundedRectangle(cornerRadius: 11, style: .continuous)
                        .strokeBorder(focusedInput == .draft ? SeeCueColor.accentBorder : SeeCueColor.lineStrong, lineWidth: 1)
                        .allowsHitTesting(false)
                }
                .focused($focusedInput, equals: .draft)
                .simultaneousGesture(TapGesture().onEnded { focus(.draft) })
                .onSubmit(startSandbox)
        }
    }

    private var expandedScreenshot: some View {
        Group {
            if let image = controller.capturedScreenData.flatMap(NSImage.init(data:)) ?? controller.capturedPreviewImage {
                Image(nsImage: image)
                    .resizable()
                    .aspectRatio(contentMode: .fit)
                    .frame(maxWidth: .infinity, maxHeight: 410)
                    .background(SeeCueColor.surface2)
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .overlay {
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .strokeBorder(SeeCueColor.lineStrong, lineWidth: 1)
                    }
                    .accessibilityLabel("截屏原图")
            }
        }
    }

    // MARK: - Contact / Archive Picker

    private func contactPicker(archiving: Bool) -> some View {
        let contacts = controller.matchingContacts(contactQuery)
        return VStack(alignment: .leading, spacing: SeeCueSpace.sm) {
            Text(archiving ? "存给哪位联系人？" : "这次分析谁？")
                .font(.system(size: 14, weight: .semibold))
            if controller.contacts.count > 6 {
                TextField("搜索联系人", text: $contactQuery)
                    .font(.system(size: 13))
                    .textFieldStyle(.plain)
                    .padding(.horizontal, 10)
                    .frame(height: 32)
                    .background(SeeCueColor.elevated, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                    .overlay {
                        RoundedRectangle(cornerRadius: 9, style: .continuous)
                            .strokeBorder(focusedInput == .contactSearch ? SeeCueColor.accentBorder : SeeCueColor.lineStrong, lineWidth: 1)
                            .allowsHitTesting(false)
                    }
                    .focused($focusedInput, equals: .contactSearch)
                    .simultaneousGesture(TapGesture().onEnded { focus(.contactSearch) })
            }
            if let error = controller.saveError, archiving {
                Text(error).font(.caption).foregroundStyle(SeeCueColor.danger)
            }
            VStack(spacing: 2) {
                if !archiving {
                    contactRow(contact: nil, isSelected: controller.selectedContact == nil) {
                        controller.selectedContactId = nil
                        controller.closePanelDetail()
                    }
                }
                ForEach(contacts) { contact in
                    contactRow(
                        contact: contact,
                        isSelected: contact.id == (archiving ? archiveContactID : controller.selectedContactId)
                    ) {
                        clearTextFocus()
                        if archiving {
                            archiveContactID = contact.id
                        } else {
                            controller.selectedContactId = contact.id
                            controller.closePanelDetail()
                        }
                    }
                    .disabled(archiving && controller.savingResultId != nil)
                }
            }
            if contacts.isEmpty, archiving || !contactQuery.isEmpty {
                Text(contactQuery.isEmpty ? "暂无联系人" : "没找到匹配的联系人")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)
                    .padding(.top, 4)
            }
        }
    }

    private func contactRow(contact: ContactSummary?, isSelected: Bool, select: @escaping () -> Void) -> some View {
        Button(action: select) {
            HStack(spacing: SeeCueSpace.sm) {
                if let contact {
                    ContactAvatarView(nickname: contact.nickname, contactId: contact.id, size: 24)
                } else {
                    Image(systemName: "sparkles")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(SeeCueColor.accentFg)
                        .frame(width: 24, height: 24)
                        .background(SeeCueColor.accentSoft, in: Circle())
                }
                Text(contact?.nickname ?? "不绑定具体联系人")
                    .font(.system(size: 13, weight: isSelected ? .semibold : .regular))
                    .lineLimit(1)
                Spacer(minLength: 4)
                if isSelected {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 14))
                        .foregroundStyle(SeeCueColor.accent)
                }
            }
            .padding(.horizontal, 10)
            .frame(minHeight: 36)
            .background(
                isSelected ? SeeCueColor.accentSoft.opacity(0.65) : .clear,
                in: RoundedRectangle(cornerRadius: 10, style: .continuous)
            )
            .contentShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    // MARK: - Footer

    @ViewBuilder
    private var footer: some View {
        switch controller.panelDetail {
        case .screenshot, .contactPicker:
            footerBar {
                Spacer(minLength: 0)
                action("返回", perform: controller.closePanelDetail)
            }
        case .archivePicker:
            footerBar {
                action("返回", perform: controller.closePanelDetail)
                Spacer(minLength: 0)
                action(controller.savingResultId == nil ? "确认保存" : "正在保存", primary: true) {
                    if let archiveContactID { controller.saveCurrentQuickCue(toContactId: archiveContactID) }
                }
                .disabled(archiveContactID == nil || controller.savingResultId != nil)
            }
        case nil:
            switch controller.phase {
            case .idle, .capturing, .analyzing:
                EmptyView()
            case .awaitingMode:
                if controller.isSandboxDraftEditorExpanded {
                    footerBar {
                        action("返回") {
                            clearTextFocus()
                            controller.closeSandboxDraftEditor()
                        }
                        Spacer(minLength: 0)
                        action("开始看看", primary: true, perform: startSandbox)
                    }
                } else {
                    EmptyView()
                }
            case .ready(let result):
                footerBar { resultActions(result) }
            case .permissionRequired:
                footerBar {
                    action("粘贴截图", perform: pasteScreenshot)
                    Spacer(minLength: 0)
                    if controller.hasScreenCapturePermission {
                        action("重新截屏", primary: true) { controller.summonAndCapture(fromScreen: nil) }
                    } else {
                        action("打开系统设置", primary: true, perform: DesktopScreenCaptureService.openScreenCaptureSystemSettings)
                    }
                }
            case .error(_, let kind):
                footerBar {
                    switch kind {
                    case .captureFailed:
                        action("粘贴截图", perform: pasteScreenshot)
                        Spacer(minLength: 0)
                        action("重试截屏", primary: true) { controller.summonAndCapture(fromScreen: nil) }
                    case .aiNotConfigured:
                        Spacer(minLength: 0)
                        action("打开 AI 设置", primary: true, perform: controller.openAISettingsInMainWindow)
                    case .analysisFailed:
                        Spacer(minLength: 0)
                        action("重试分析", primary: true, perform: controller.retryAnalysis)
                    }
                }
            }
        }
    }

    private func footerBar<Content: View>(@ViewBuilder content: () -> Content) -> some View {
        VStack(spacing: 0) {
            HairlineDivider()
            HStack(spacing: 8) {
                content()
            }
            .padding(.horizontal, SeeCueSpace.lg)
            .frame(height: 50)
        }
        .background(SeeCueColor.canvas)
    }

    @ViewBuilder
    private func resultActions(_ result: PetAnalysisResult) -> some View {
        Menu {
            ForEach(SimulationMode.allCases) { mode in
                Button { controller.selectMode(mode) } label: {
                    if mode == result.mode {
                        Label(mode.desktopPetName, systemImage: "checkmark")
                    } else {
                        Text(mode.desktopPetName)
                    }
                }
                .disabled(mode == result.mode)
            }
        } label: {
            HStack(spacing: 4) {
                Text("换个模式")
                Image(systemName: "chevron.up.chevron.down")
                    .font(.system(size: 9, weight: .semibold))
            }
            .font(.system(size: 12, weight: .medium))
            .foregroundStyle(SeeCueColor.fgSecondary)
            .padding(.horizontal, 10)
            .frame(height: 30)
            .background(SeeCueColor.surface, in: Capsule())
            .overlay { Capsule().strokeBorder(SeeCueColor.line, lineWidth: 1) }
        }
        .menuStyle(.borderlessButton)
        .fixedSize()

        if let name = controller.savedContactNameByResultId[result.id] {
            savedLabel(name)
        } else if case .contactSimulation = result.source {
            savedLabel(result.objectName)
        } else {
            action("存给 TA") { controller.openPanelDetail(.archivePicker) }
                .disabled(controller.savingResultId != nil)
        }

        Spacer(minLength: 4)

        action("在主窗口打开", primary: true, perform: controller.openInMainWindow)
            .layoutPriority(1)
    }

    private func savedLabel(_ name: String) -> some View {
        HStack(spacing: 4) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 11))
            Text("已存给\(name)")
                .lineLimit(1)
                .truncationMode(.tail)
        }
        .font(.system(size: 12, weight: .medium))
        .foregroundStyle(SeeCueColor.success)
        .help("已存给\(name)")
    }

    private func action(_ title: String, primary: Bool = false, perform: @escaping () -> Void) -> some View {
        Button(action: perform) {
            Text(title)
                .font(.system(size: 12, weight: primary ? .semibold : .medium))
                .lineLimit(1)
        }
        .buttonStyle(DesktopPetActionStyle(primary: primary))
    }

    private func errorMessage(title: String, message: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .font(.system(size: 15, weight: .semibold))
            Text(message)
                .font(.system(size: 13))
                .foregroundStyle(SeeCueColor.fgSecondary)
                .fixedSize(horizontal: false, vertical: true)
            if let clipboardHint {
                Text(clipboardHint)
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.warning)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func pasteScreenshot() {
        clipboardHint = controller.acceptPastedImageFromClipboard() ? nil : "剪贴板里没有可用的截图。"
    }

    private func startSandbox() {
        clearTextFocus()
        controller.runAnalysis(mode: .sandbox)
    }

    private func clearTextFocus() {
        guard requestedInputFocus != nil || focusedInput != nil else { return }
        requestedInputFocus = nil
        focusedInput = nil
        relinquishTextFocus()
    }

    private func focus(_ input: Input) {
        requestTextFocus()
        requestedInputFocus = input
        focusedInput = input
    }
}

// MARK: - Tactile Mode Tile Button

private struct PetModeTileButton: View {
    let title: String
    let subtitle: String
    let systemImage: String
    let isPrimary: Bool
    let action: () -> Void

    @State private var isHovered = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 13, style: .continuous)
        Button(action: action) {
            VStack(alignment: .leading, spacing: 6) {
                Image(systemName: systemImage)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(isPrimary ? SeeCueColor.onAccent : (isHovered ? SeeCueColor.accentFg : SeeCueColor.fgSecondary))

                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(isPrimary ? SeeCueColor.onAccent : SeeCueColor.fg)
                        .lineLimit(1)
                    Text(subtitle)
                        .font(.system(size: 10.5))
                        .foregroundStyle(isPrimary ? SeeCueColor.onAccent.opacity(0.84) : SeeCueColor.fgMuted)
                        .lineLimit(1)
                }
            }
            .padding(.horizontal, 11)
            .padding(.vertical, 11)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                isPrimary
                    ? (isHovered ? SeeCueColor.accent.opacity(0.92) : SeeCueColor.accent)
                    : (isHovered ? SeeCueColor.surface : SeeCueColor.elevated),
                in: shape
            )
            .overlay {
                if !isPrimary {
                    shape.strokeBorder(isHovered ? SeeCueColor.accentBorder : SeeCueColor.lineStrong, lineWidth: 1)
                }
            }
            .contentShape(shape)
        }
        .buttonStyle(.plain)
        .onHover { isHovered = $0 }
        .animation(.easeOut(duration: 0.14), value: isHovered)
    }
}

private struct PetCloseIconButton: View {
    let label: String
    let action: () -> Void

    @State private var isHovered = false

    var body: some View {
        Button(action: action) {
            Image(systemName: "xmark")
                .font(.system(size: 10.5, weight: .bold))
                .foregroundStyle(isHovered ? SeeCueColor.fg : SeeCueColor.fgMuted)
                .frame(width: 26, height: 26)
                .background(isHovered ? SeeCueColor.surface2 : SeeCueColor.surface.opacity(0.7), in: Circle())
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .onHover { isHovered = $0 }
        .animation(.easeOut(duration: 0.12), value: isHovered)
        .accessibilityLabel(label)
    }
}

private struct DesktopPetActionStyle: ButtonStyle {
    let primary: Bool
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(primary ? SeeCueColor.onAccent : SeeCueColor.fgSecondary)
            .padding(.horizontal, primary ? 13 : 10)
            .frame(height: 30)
            .background(
                primary
                    ? SeeCueColor.accent
                    : (configuration.isPressed ? SeeCueColor.surface2 : SeeCueColor.surface),
                in: Capsule()
            )
            .overlay {
                if !primary {
                    Capsule().strokeBorder(SeeCueColor.line, lineWidth: 1)
                }
            }
            .contentShape(Capsule())
            .opacity(isEnabled ? (configuration.isPressed && primary ? 0.85 : 1) : 0.45)
    }
}
