import AppKit
import Observation

enum PetErrorKind: Equatable {
    case captureFailed
    case aiNotConfigured
    case analysisFailed
}

enum PetPhase: Equatable {
    case idle
    case capturing
    case awaitingMode
    case analyzing(mode: SimulationMode, stageText: String)
    case ready(PetAnalysisResult)
    case permissionRequired
    case error(message: String, kind: PetErrorKind)
}

enum PetPanelDetail: Hashable {
    case screenshot
    case contactPicker
    case archivePicker
}

enum CapturedImageSource {
    case screenCapture
    case clipboardPaste

    var previewLabel: String {
        switch self {
        case .screenCapture: "当前整块屏幕 · 请确认画面"
        case .clipboardPaste: "已粘贴 · 请确认画面"
        }
    }
}

extension SimulationMode {
    var desktopPetName: String { self == .postmortem ? "事后复盘" : displayName }

    var desktopPetAnalysisStage: String {
        switch self {
        case .coach: "正在整理回复"
        case .sandbox: "正在检查草稿"
        case .postmortem: "正在回看对话"
        }
    }
}

struct ResultCacheKey: Hashable {
    let contactId: String?
    let mode: SimulationMode
    let draftText: String
}

struct PetAnalysisResult: Identifiable, Hashable {
    enum Source: Hashable {
        case quickCue(request: QuickCueRequest, result: QuickCueResult)
        case contactSimulation(SimulationRecord)
    }

    let id = UUID()
    let source: Source
    let objectName: String
    let detectedDraft: String?

    var output: SimulationOutput {
        switch source {
        case .quickCue(_, let result): result.output
        case .contactSimulation(let record): record.outputJson
        }
    }

    var mode: SimulationMode { output.mode }

    var contactId: String? {
        guard case .contactSimulation(let record) = source else { return nil }
        return record.contactId
    }
}

@Observable
@MainActor
final class DesktopPetController {
    private static let visibilityKey = "desktop_pet.visible"

    private(set) var isPetVisible: Bool
    private(set) var isPopoverOpen = false
    private(set) var phase: PetPhase = .idle {
        didSet {
            if oldValue != phase {
                panelDetail = nil
                detailBeforeScreenshot = nil
            }
        }
    }
    private(set) var panelDetail: PetPanelDetail?
    private(set) var hasScreenCapturePermission = false
    private(set) var analysisObjectName = "不绑定具体联系人"

    private(set) var capturedScreenData: Data?
    private(set) var capturedPreviewImage: NSImage?
    private(set) var capturedAt: Date?
    private(set) var capturedDisplayID: CGDirectDisplayID?
    private(set) var summonDisplayID: CGDirectDisplayID?
    private(set) var captureNotice: String?
    private(set) var imageSource: CapturedImageSource?
    private(set) var detectedSocialAppName: String?

    var selectedContactId: String?
    var sandboxDraftText = ""
    private(set) var isSandboxDraftEditorExpanded = false
    private(set) var sandboxCachedTranscript: String?
    private(set) var sandboxDraftMissingHint: String?

    private(set) var resultCache: [ResultCacheKey: PetAnalysisResult] = [:]
    private(set) var savedContactNameByResultId: [UUID: String] = [:]
    private(set) var savedSimulationByResultId: [UUID: SimulationRecord] = [:]
    private(set) var savingResultId: UUID?
    private(set) var saveError: String?

    private let store: AppStore
    private let defaults: UserDefaults
    private let captureService: DesktopScreenCaptureService
    private let privacyGate: any DesktopCapturePrivacyGateProtocol
    private let openMainWindow: () -> Void

    // 取消后保留句柄，直到任务退出，供备份恢复等待。
    @ObservationIgnored private var auxiliaryTasks: [UUID: Task<Void, Never>] = [:]
    @ObservationIgnored private var captureToken: UUID?
    @ObservationIgnored private var runToken: UUID?
    @ObservationIgnored private var analyzedContactId: String?
    @ObservationIgnored private var savingContactId: String?
    @ObservationIgnored private var imageMaxPixelSize: Int?
    @ObservationIgnored private var analysisMode: SimulationMode?
    @ObservationIgnored private var detectedDraft: String?
    @ObservationIgnored private var detailBeforeScreenshot: PetPanelDetail?
    @ObservationIgnored private var lastReadyResult: PetAnalysisResult?
    @ObservationIgnored private var transcriptContactId: String?

    init(
        store: AppStore,
        captureService: DesktopScreenCaptureService,
        privacyGate: any DesktopCapturePrivacyGateProtocol,
        defaults: UserDefaults = .standard,
        openMainWindow: @escaping () -> Void
    ) {
        self.store = store
        self.captureService = captureService
        self.privacyGate = privacyGate
        self.defaults = defaults
        self.openMainWindow = openMainWindow
        isPetVisible = defaults.object(forKey: Self.visibilityKey) as? Bool ?? true

        let previousHandler = store.onSensitiveStateCleared
        store.onSensitiveStateCleared = { [weak self] reason in
            switch reason {
            case .all: self?.clearSensitiveState()
            case .desktopCaptureRevoked: self?.clearDesktopCaptureState()
            }
            previousHandler?(reason)
        }
        store.waitForAuxiliaryTasksBeforeRestore = { [weak self] in
            await self?.waitForAuxiliaryTasks()
        }
        store.onContactsUpdated = { [weak self] validIds in
            self?.handleContactsUpdated(validIds)
        }
    }

    var contacts: [ContactSummary] { store.contacts }
    var isAvailable: Bool { store.isBootstrapped && !store.isRestoringBackup }
    var showsCapturePrivacyNote: Bool {
        phase == .awaitingMode && panelDetail == nil && imageSource == .screenCapture
    }

    var currentResult: PetAnalysisResult? {
        guard case .ready(let result) = phase else { return nil }
        return result
    }

    var selectedContact: ContactSummary? { contacts.first { $0.id == selectedContactId } }

    var catMood: SeeCueCatMood {
        switch phase {
        case .idle: .idle
        case .capturing, .awaitingMode: .observing
        case .ready(let result):
            if case .sandbox(let output) = result.output, output.draftDiagnosis.overallRisk == .high {
                .alert
            } else {
                .observing
            }
        case .analyzing: .thinking
        case .permissionRequired, .error: .alert
        }
    }

    var allowsOutsideDismissal: Bool {
        guard phase == .awaitingMode, panelDetail == nil, !isSandboxDraftEditorExpanded,
              lastReadyResult == nil, captureToken == nil, store.activeComplianceSheet == nil else { return false }
        return trimmedDraftText.isEmpty
    }

    var canPasteScreenshot: Bool {
        switch phase {
        case .awaitingMode, .error, .permissionRequired: true
        default: false
        }
    }

    func matchingContacts(_ query: String) -> [ContactSummary] {
        let query = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return contacts }
        return contacts.filter { $0.nickname.localizedCaseInsensitiveContains(query) }
    }

    func togglePetVisibility() {
        isPetVisible.toggle()
        defaults.set(isPetVisible, forKey: Self.visibilityKey)
        if !isPetVisible {
            dismissPopover(releaseSession: true)
        }
    }

    func toggleSummon(fromScreen screen: NSScreen?) {
        guard isAvailable else { return }
        if isPopoverOpen {
            closePopover()
        } else if capturedScreenData != nil, imageSource != .screenCapture || store.canUseDesktopCapture {
            summonDisplayID = screen?.desktopPetDisplayID ?? summonDisplayID
            isPopoverOpen = true
            refreshScreenCapturePermission()
        } else if captureToken == nil {
            summonAndCapture(fromScreen: screen)
        }
    }

    func closePopover() {
        if case .analyzing = phase {
            isPopoverOpen = false
        } else {
            dismissPopover(releaseSession: true)
        }
    }

    func handleEscape() {
        if panelDetail != nil {
            closePanelDetail()
        } else if phase == .awaitingMode, isSandboxDraftEditorExpanded {
            closeSandboxDraftEditor()
        } else {
            closePopover()
        }
    }

    func openPanelDetail(_ detail: PetPanelDetail) {
        guard panelDetail != detail else { return }
        detailBeforeScreenshot = detail == .screenshot ? panelDetail : nil
        panelDetail = detail
    }

    func closePanelDetail() {
        panelDetail = panelDetail == .screenshot ? detailBeforeScreenshot : nil
        detailBeforeScreenshot = nil
    }

    func refreshScreenCapturePermission() {
        if phase == .permissionRequired {
            hasScreenCapturePermission = DesktopScreenCaptureService.hasScreenCapturePermission()
        } else if phase != .capturing {
            _ = validateCapturedImagePermission()
        }
    }

    func summonAndCapture(fromScreen screen: NSScreen?) {
        guard isAvailable else { return }
        let needsConsent = !store.canUseDesktopCapture
        if captureToken != nil, phase != .capturing { return }
        cancelCapture()
        cancelAnalysis()
        _ = validateCapturedImagePermission()
        let previousPhase = phase == .capturing ? phaseAfterAnalysis : phase
        let frontmostSocialApp = DesktopScreenCaptureService.detectFrontmostSocialAppName()
        let screen = screen ?? NSScreen.desktopPetScreenUnderPointer
        summonDisplayID = screen?.desktopPetDisplayID
        captureNotice = nil
        if needsConsent, imageSource != .clipboardPaste {
            isPopoverOpen = false
        }

        let token = UUID()
        captureToken = token
        auxiliaryTasks[token] = Task { [weak self] in
            guard let self else { return }
            defer {
                auxiliaryTasks.removeValue(forKey: token)
                if captureToken == token {
                    captureToken = nil
                    if phase == .capturing { phase = previousPhase }
                }
            }
            guard captureToken == token, !Task.isCancelled else { return }

            let allowed = await privacyGate.ensureCaptureAllowed()
            guard captureToken == token, !Task.isCancelled else { return }
            guard allowed, store.canUseDesktopCapture else {
                if imageSource != .clipboardPaste { clearDesktopCaptureState() }
                return
            }
            if needsConsent {
                try? await Task.sleep(for: .milliseconds(180))
                guard captureToken == token, !Task.isCancelled, store.canUseDesktopCapture else { return }
            }
            if let error = configurationError(needsVision: true) {
                handleCaptureFailure(error, previousPhase: previousPhase, kind: .aiNotConfigured)
                isPopoverOpen = true
                return
            }

            phase = .capturing
            if !needsConsent { isPopoverOpen = true }
            do {
                let capture = try await captureService.capture(screen: screen)
                guard captureToken == token, !Task.isCancelled, store.canUseDesktopCapture else { return }
                accept(
                    capture,
                    source: .screenCapture,
                    detectedSocialApp: needsConsent ? nil : frontmostSocialApp
                )
            } catch DesktopCaptureError.permissionRequired {
                guard captureToken == token, !Task.isCancelled, store.canUseDesktopCapture else { return }
                enterCapturePermissionRequired()
                isPopoverOpen = true
            } catch {
                guard captureToken == token, !Task.isCancelled, store.canUseDesktopCapture else { return }
                handleCaptureFailure(error.localizedDescription, previousPhase: previousPhase)
                isPopoverOpen = true
            }
        }
    }

    @discardableResult
    func acceptPastedImageFromClipboard() -> Bool {
        guard isAvailable, canPasteScreenshot, let image = DesktopScreenCaptureService.pastedImage() else { return false }
        cancelCapture()
        cancelAnalysis()
        accept(image, source: .clipboardPaste)
        return true
    }

    func selectMode(_ mode: SimulationMode) {
        guard capturedScreenData != nil, validateCapturedImagePermission() else { return }
        if let result = currentResult {
            switch result.source {
            case .quickCue: selectedContactId = nil
            case .contactSimulation(let record): selectedContactId = record.contactId
            }
        }
        let key = cacheKey(for: mode)
        if let cached = resultCache[key] {
            cancelAnalysis()
            show(cached)
        } else if mode == .sandbox {
            cancelAnalysis()
            saveError = nil
            isSandboxDraftEditorExpanded = true
            phase = .awaitingMode
        } else {
            runAnalysis(mode: mode)
        }
    }

    func closeSandboxDraftEditor() {
        isSandboxDraftEditorExpanded = false
    }

    func runAnalysis(mode: SimulationMode) {
        guard isAvailable, capturedScreenData != nil, phase != .capturing,
              validateCapturedImagePermission() else { return }
        cancelAnalysis()
        let key = cacheKey(for: mode)
        if let cached = resultCache[key] {
            show(cached)
            return
        }

        analysisMode = mode
        let objectName = selectedContact?.nickname ?? "不绑定具体联系人"
        analysisObjectName = objectName
        detectedDraft = nil
        let transcript = mode == .sandbox && transcriptContactId == key.contactId
            && !key.draftText.isEmpty ? sandboxCachedTranscript : nil
        if let error = configurationError(needsVision: transcript == nil) {
            phase = .error(message: error, kind: .aiNotConfigured)
            return
        }

        let token = UUID()
        let draft = key.draftText.isEmpty ? nil : key.draftText
        runToken = token
        analyzedContactId = key.contactId
        saveError = nil
        phase = .analyzing(
            mode: mode,
            stageText: "准备分析"
        )
        let targets: [ConnectionTestTarget] = transcript == nil ? [.chat, .vision] : [.chat]
        let analysisStarted: @Sendable (String?) async -> Void = { [weak self] draft in
            await self?.didStartAnalysis(mode: mode, token: token, detectedDraft: draft)
        }

        auxiliaryTasks[token] = Task { [weak self] in
            guard let self else { return }
            defer {
                auxiliaryTasks.removeValue(forKey: token)
                if runToken == token {
                    runToken = nil
                    analyzedContactId = nil
                }
            }
            guard runToken == token, !Task.isCancelled else { return }
            do {
                // Wait for consent before taking a copy of the screenshot for the AI request.
                let result = try await store.withAIConsent(targets: targets) {
                    try Task.checkCancellation()
                    guard self.runToken == token, self.validateCapturedImagePermission(),
                          let screenshot = self.capturedScreenData else {
                        throw AppError.cancelled
                    }
                    self.phase = .analyzing(mode: mode, stageText: transcript == nil ? "正在读截图" : mode.desktopPetAnalysisStage)
                    let images = transcript == nil ? [screenshot] : []
                    let inputContext = transcript ?? ""
                    let alreadyNormalized = self.imageSource == .screenCapture
                    if let contactId = key.contactId {
                        let request = ContactSimulationRequest(
                            contactId: contactId, mode: mode, inputContext: inputContext,
                            draftMessage: draft, imageDataList: images,
                            imageMaxPixelSize: self.imageMaxPixelSize,
                            skipReencodingIfAlreadyNormalized: alreadyNormalized
                        )
                        let record = try await self.store.aiService.runContactSimulation(request, onAnalysisStarted: analysisStarted)
                        return PetAnalysisResult(source: .contactSimulation(record), objectName: objectName, detectedDraft: self.detectedDraft)
                    }

                    var request = QuickCueRequest(
                        mode: mode, inputContext: inputContext,
                        draftMessage: draft, imageDataList: images,
                        imageMaxPixelSize: self.imageMaxPixelSize,
                        skipReencodingIfAlreadyNormalized: alreadyNormalized
                    )
                    let result = try await self.store.aiService.runQuickCue(request, onAnalysisStarted: analysisStarted)
                    request.imageDataList.removeAll()
                    return PetAnalysisResult(source: .quickCue(request: request, result: result), objectName: objectName, detectedDraft: result.detectedDraft)
                }

                guard runToken == token, !Task.isCancelled else { return }
                if case .contactSimulation(let record) = result.source {
                    await store.loadContactBundle(contactId: record.contactId, force: true)
                    guard runToken == token, !Task.isCancelled else { return }
                }
                resultCache[key] = result
                show(result)
            } catch AppError.sandboxDraftMissing(let transcript) {
                guard runToken == token, !Task.isCancelled else { return }
                sandboxCachedTranscript = transcript
                transcriptContactId = key.contactId
                sandboxDraftMissingHint = "没看清输入框里的草稿。补一句，或重截。"
                isSandboxDraftEditorExpanded = true
                phase = .awaitingMode
            } catch AppError.cancelled {
                guard runToken == token else { return }
                phase = phaseAfterAnalysis
            } catch {
                guard runToken == token, !Task.isCancelled else { return }
                switch error {
                case AppError.aiNotConfigured, AppError.visionNotConfigured:
                    phase = .error(message: error.localizedDescription, kind: .aiNotConfigured)
                default:
                    phase = .error(message: error.localizedDescription, kind: .analysisFailed)
                }
            }
        }
    }

    func retryAnalysis() {
        if let analysisMode { runAnalysis(mode: analysisMode) }
    }

    private func didStartAnalysis(mode: SimulationMode, token: UUID, detectedDraft: String?) {
        guard runToken == token, !Task.isCancelled else { return }
        self.detectedDraft = detectedDraft
        phase = .analyzing(mode: mode, stageText: mode.desktopPetAnalysisStage)
    }

    func cancelAnalysis() {
        if let runToken { auxiliaryTasks[runToken]?.cancel() }
        runToken = nil
        analyzedContactId = nil
        if case .analyzing = phase {
            phase = phaseAfterAnalysis
        }
    }

    func saveCurrentQuickCue(toContactId contactId: String) {
        guard isAvailable, let result = currentResult, savingResultId == nil,
              savedSimulationByResultId[result.id] == nil,
              case .quickCue(let request, let quickCue) = result.source,
              let contactName = contacts.first(where: { $0.id == contactId })?.nickname else { return }

        savingResultId = result.id
        savingContactId = contactId
        saveError = nil
        auxiliaryTasks[result.id] = Task { [weak self] in
            guard let self else { return }
            defer {
                auxiliaryTasks.removeValue(forKey: result.id)
                if savingResultId == result.id {
                    savingResultId = nil
                    savingContactId = nil
                }
            }
            do {
                let record = try await store.persistQuickCueToContact(contactId: contactId, request: request, result: quickCue)
                guard savingResultId == result.id,
                      !Task.isCancelled,
                      store.contacts.contains(where: { $0.id == contactId }) else { return }
                savedSimulationByResultId[result.id] = record
                savedContactNameByResultId[result.id] = contactName
                if currentResult?.id == result.id {
                    if panelDetail == .archivePicker { closePanelDetail() }
                    if detailBeforeScreenshot == .archivePicker { detailBeforeScreenshot = nil }
                }
            } catch {
                guard savingResultId == result.id, currentResult?.id == result.id, !Task.isCancelled else { return }
                saveError = error.localizedDescription
            }
        }
    }

    func showMainWindow() {
        openMainWindow()
    }

    func openInMainWindow() {
        if let result = currentResult {
            store.showSaveQuickCueSheet = false
            switch result.source {
            case .contactSimulation(let record):
                store.openSimulation(record, for: record.contactId)
            case .quickCue(let request, let quickCue):
                if let record = savedSimulationByResultId[result.id] {
                    store.openSimulation(record, for: record.contactId)
                } else {
                    store.adoptQuickCueFromDesktopPet(request: request, result: quickCue)
                }
            }
        }
        dismissPopover(releaseSession: true)
        openMainWindow()
    }

    func openAISettingsInMainWindow() {
        store.activeSettingsSection = .ai
        store.activeTab = .settings
        dismissPopover(releaseSession: true)
        openMainWindow()
    }

    func openPrivacySettingsInMainWindow() {
        store.activeSettingsSection = .storage
        store.activeTab = .settings
        dismissPopover(releaseSession: true)
        openMainWindow()
    }

    func dismissPopover(releaseSession: Bool) {
        cancelCapture()
        cancelAnalysis()
        if releaseSession {
            clearImageSession()
            summonDisplayID = nil
            phase = .idle
        } else if phase == .capturing {
            phase = phaseAfterAnalysis
        }
        panelDetail = nil
        detailBeforeScreenshot = nil
        isPopoverOpen = false
    }

    func clearSensitiveState() {
        dismissPopover(releaseSession: true)
        selectedContactId = nil
    }

    private func clearDesktopCaptureState() {
        if imageSource == .clipboardPaste {
            cancelCapture()
            if phase == .capturing { phase = phaseAfterAnalysis }
        } else {
            dismissPopover(releaseSession: true)
        }
    }

    private func waitForAuxiliaryTasks() async {
        for task in auxiliaryTasks.values {
            await task.value
        }
    }

    private func handleContactsUpdated(_ validIds: Set<String>) {
        func wasDeleted(_ contactId: String?) -> Bool {
            contactId.map { !validIds.contains($0) } ?? false
        }

        let displayedContactId = lastReadyResult.flatMap {
            $0.contactId ?? savedSimulationByResultId[$0.id]?.contactId
        }
        if wasDeleted(selectedContactId)
            || wasDeleted(analyzedContactId)
            || wasDeleted(savingContactId)
            || wasDeleted(displayedContactId) {
            clearSensitiveState()
            return
        }

        resultCache = resultCache.filter {
            !wasDeleted($0.key.contactId ?? savedSimulationByResultId[$0.value.id]?.contactId)
        }
        let deletedArchives = savedSimulationByResultId.filter { wasDeleted($0.value.contactId) }.keys
        for resultId in deletedArchives {
            savedSimulationByResultId.removeValue(forKey: resultId)
            savedContactNameByResultId.removeValue(forKey: resultId)
        }
        if wasDeleted(transcriptContactId) {
            sandboxCachedTranscript = nil
            transcriptContactId = nil
            sandboxDraftMissingHint = nil
        }
    }

    private var phaseAfterAnalysis: PetPhase {
        if let lastReadyResult { return .ready(lastReadyResult) }
        return capturedScreenData == nil ? .idle : .awaitingMode
    }

    private var trimmedDraftText: String {
        sandboxDraftText.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func cacheKey(for mode: SimulationMode) -> ResultCacheKey {
        let contactId = contacts.contains(where: { $0.id == selectedContactId }) ? selectedContactId : nil
        return ResultCacheKey(
            contactId: contactId, mode: mode, draftText: mode == .sandbox ? trimmedDraftText : ""
        )
    }

    private func show(_ result: PetAnalysisResult) {
        lastReadyResult = result
        saveError = nil
        if result.mode == .sandbox { sandboxDraftMissingHint = nil }
        phase = .ready(result)
    }

    private func configurationError(needsVision: Bool) -> String? {
        if store.needsAIKey { return "请先在 SeeCue 的 AI 设置里配置 API Key。" }
        if needsVision && !store.aiStatus.visionConfigured { return "请先在 SeeCue 的 AI 设置里配置看图服务。" }
        return nil
    }

    private func accept(
        _ capture: DesktopCapturedImage,
        source: CapturedImageSource,
        detectedSocialApp: String? = nil
    ) {
        clearResultState()
        capturedScreenData = capture.data
        capturedPreviewImage = capture.preview
        capturedAt = capture.capturedAt
        capturedDisplayID = capture.displayID
        imageSource = source
        imageMaxPixelSize = capture.maxPixelSize
        detectedSocialAppName = source == .screenCapture ? detectedSocialApp : nil
        captureNotice = nil
        phase = .awaitingMode
        isPopoverOpen = true
    }

    private func clearResultState() {
        if let savingResultId { auxiliaryTasks[savingResultId]?.cancel() }
        savingResultId = nil
        savingContactId = nil
        saveError = nil
        lastReadyResult = nil
        resultCache.removeAll()
        savedContactNameByResultId.removeAll()
        savedSimulationByResultId.removeAll()
        sandboxDraftText = ""
        sandboxCachedTranscript = nil
        transcriptContactId = nil
        detectedDraft = nil
        analysisMode = nil
        sandboxDraftMissingHint = nil
        isSandboxDraftEditorExpanded = false
    }

    private func cancelCapture() {
        if let captureToken { auxiliaryTasks[captureToken]?.cancel() }
        captureToken = nil
    }

    private func clearImageSession() {
        clearResultState()
        capturedScreenData = nil
        capturedPreviewImage = nil
        capturedAt = nil
        capturedDisplayID = nil
        imageSource = nil
        imageMaxPixelSize = nil
        detectedSocialAppName = nil
        captureNotice = nil
    }

    private func validateCapturedImagePermission() -> Bool {
        guard imageSource == .screenCapture else { return true }
        guard store.canUseDesktopCapture else {
            clearDesktopCaptureState()
            return false
        }
        guard DesktopScreenCaptureService.hasScreenCapturePermission() else {
            enterCapturePermissionRequired()
            return false
        }
        return true
    }

    private func enterCapturePermissionRequired() {
        cancelAnalysis()
        clearImageSession()
        phase = .permissionRequired
        refreshScreenCapturePermission()
    }

    private func handleCaptureFailure(_ message: String, previousPhase: PetPhase, kind: PetErrorKind = .captureFailed) {
        if capturedScreenData != nil {
            captureNotice = "重截失败，仍显示上一张。\(message)"
            phase = previousPhase
        } else {
            phase = .error(message: message, kind: kind)
        }
    }
}
