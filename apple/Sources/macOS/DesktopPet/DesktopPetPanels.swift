import AppKit
import Observation
import QuartzCore
import SwiftUI

protocol DesktopPetAuxiliaryPanel: AnyObject {}

@MainActor
final class PetBadgePanel: NSPanel, DesktopPetAuxiliaryPanel {
    static let size = NSSize(width: 84, height: 88)

    let interaction = DesktopPetBadgeInteraction()
    var onClick: (() -> Void)?
    var onDrag: ((NSPoint) -> Void)?
    var onDragEnd: (() -> Void)?
    var onContextMenu: ((NSEvent) -> Void)?

    private var dragStart: (pointer: NSPoint, origin: NSPoint)?
    private var isDraggingBadge = false

    init() {
        super.init(
            contentRect: NSRect(origin: .zero, size: Self.size),
            styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false
        )
        configureDesktopPetPanel()
        hasShadow = false
        acceptsMouseMovedEvents = true
    }

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }

    override func sendEvent(_ event: NSEvent) {
        switch event.type {
        case .leftMouseDown:
            dragStart = (NSEvent.mouseLocation, frame.origin)
            isDraggingBadge = false
            interaction.isPressed = true
        case .leftMouseDragged:
            guard let dragStart else { return }
            let pointer = NSEvent.mouseLocation
            let dx = pointer.x - dragStart.pointer.x
            let dy = pointer.y - dragStart.pointer.y
            if isDraggingBadge || hypot(dx, dy) >= 5 {
                isDraggingBadge = true
                interaction.isPressed = false
                interaction.isDragging = true
                onDrag?(NSPoint(x: dragStart.origin.x + dx, y: dragStart.origin.y + dy))
            }
        case .leftMouseUp:
            interaction.isPressed = false
            interaction.isDragging = false
            guard dragStart != nil else { return }
            dragStart = nil
            if isDraggingBadge {
                isDraggingBadge = false
                onDragEnd?()
            } else {
                onClick?()
            }
        case .rightMouseDown:
            interaction.isPressed = false
            interaction.isDragging = false
            onContextMenu?(event)
        default:
            super.sendEvent(event)
        }
    }

    override func orderOut(_ sender: Any?) {
        dragStart = nil
        isDraggingBadge = false
        interaction.isPressed = false
        interaction.isDragging = false
        super.orderOut(sender)
    }
}

@MainActor
final class PetPopoverPanel: NSPanel, DesktopPetAuxiliaryPanel {
    var onPasteImage: (() -> Bool)?
    var onEscape: (() -> Void)?
    private var hasRequestedKeyFocus = false

    init() {
        super.init(
            contentRect: NSRect(x: 0, y: 0, width: 396, height: 212),
            styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false
        )
        configureDesktopPetPanel()
        isFloatingPanel = true
        becomesKeyOnlyIfNeeded = true
    }

    override var canBecomeKey: Bool { hasRequestedKeyFocus }
    override var canBecomeMain: Bool { false }

    override func sendEvent(_ event: NSEvent) {
        if event.type == .keyDown, event.keyCode == 53,
           (firstResponder as? NSTextView)?.hasMarkedText() != true {
            if !event.isARepeat { onEscape?() }
            return
        }
        super.sendEvent(event)
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        let modifiers = event.modifierFlags.intersection([.command, .shift, .control, .option])
        guard isKeyWindow, let key = event.charactersIgnoringModifiers?.lowercased(),
              modifiers == .command || (modifiers == [.command, .shift] && key == "z") else {
            return super.performKeyEquivalent(with: event)
        }

        if let text = firstResponder as? NSText {
            switch key {
            case "a": text.selectAll(nil)
            case "c": text.copy(nil)
            case "v":
                if NSPasteboard.general.string(forType: .string) == nil,
                   onPasteImage?() == true { return true }
                text.paste(nil)
            case "x": text.cut(nil)
            case "z":
                if modifiers.contains(.shift) {
                    text.undoManager?.redo()
                } else {
                    text.undoManager?.undo()
                }
            default: return super.performKeyEquivalent(with: event)
            }
            return true
        }

        if key == "v", onPasteImage?() == true { return true }
        return super.performKeyEquivalent(with: event)
    }

    override func cancelOperation(_ sender: Any?) {
        onEscape?()
    }

    func requestKeyFocusForTextInput() {
        guard isVisible else { return }
        hasRequestedKeyFocus = true
        if !isKeyWindow { makeKey() }
    }

    func relinquishKeyFocus() {
        guard hasRequestedKeyFocus else { return }
        hasRequestedKeyFocus = false
        makeFirstResponder(nil)
        if isKeyWindow { resignKey() }
    }

    override func orderOut(_ sender: Any?) {
        relinquishKeyFocus()
        super.orderOut(sender)
    }
}

private extension NSPanel {
    func configureDesktopPetPanel() {
        isReleasedWhenClosed = false
        isOpaque = false
        backgroundColor = .clear
        level = .floating
        hidesOnDeactivate = false
        hasShadow = true
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
    }
}

private final class PetPopoverHostingView: NSHostingView<DesktopPetPanelView> {
    override var needsPanelToBecomeKey: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

private final class PetBadgeHostingView: NSHostingView<DesktopPetOrbView> {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

@MainActor
final class DesktopPetWindowController: NSObject {
    private struct Presentation: Equatable {
        let isPetVisible: Bool
        let isPopoverOpen: Bool
        let summonDisplayID: CGDirectDisplayID?
        let height: CGFloat
    }

    private static let displayKey = "desktop_pet.display_id"
    private static let relativeXKey = "desktop_pet.relative_x"
    private static let relativeYKey = "desktop_pet.relative_y"
    private static let edgeInset: CGFloat = 12
    private static let gap: CGFloat = 8

    private let controller: DesktopPetController
    private let defaults: UserDefaults
    private let badge = PetBadgePanel()
    private let popover = PetPopoverPanel()
    private var lastPresentation: Presentation?
    private var followsDraggedBadge = false
    private var globalClickMonitor: Any?
    private var localClickMonitor: Any?

    init(controller: DesktopPetController, defaults: UserDefaults = .standard) {
        self.controller = controller
        self.defaults = defaults
        super.init()

        badge.contentView = PetBadgeHostingView(rootView: DesktopPetOrbView(
            controller: controller, interaction: badge.interaction, onSummon: { [weak self] in self?.summonFromBadge() }
        ))
        let hostsPopover = PetPopoverHostingView(rootView: DesktopPetPanelView(
            controller: controller,
            requestTextFocus: { [weak self] in self?.requestKeyFocusForTextInput() },
            relinquishTextFocus: { [weak self] in self?.relinquishKeyFocus() }
        ))
        hostsPopover.sizingOptions = []
        popover.contentView = hostsPopover
        badge.onClick = { [weak self] in self?.summonFromBadge() }
        badge.onDrag = { [weak self] in self?.moveBadge(to: $0) }
        badge.onDragEnd = { [weak self] in self?.finishDraggingBadge() }
        badge.onContextMenu = { [weak self] in self?.showBadgeMenu(for: $0) }
        popover.onPasteImage = { [weak controller] in controller?.acceptPastedImageFromClipboard() ?? false }
        popover.onEscape = { [weak controller] in controller?.handleEscape() }

        NotificationCenter.default.addObserver(
            self, selector: #selector(screenParametersChanged),
            name: NSApplication.didChangeScreenParametersNotification, object: nil
        )
        NotificationCenter.default.addObserver(
            self, selector: #selector(refreshPermission),
            name: NSApplication.didBecomeActiveNotification, object: nil
        )
        NotificationCenter.default.addObserver(
            self, selector: #selector(refreshPermission),
            name: NSWindow.didBecomeKeyNotification, object: popover
        )
        restoreBadgePosition()
        observePresentation()
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
        if let globalClickMonitor { NSEvent.removeMonitor(globalClickMonitor) }
        if let localClickMonitor { NSEvent.removeMonitor(localClickMonitor) }
    }

    func requestKeyFocusForTextInput() {
        popover.requestKeyFocusForTextInput()
    }

    func relinquishKeyFocus() {
        popover.relinquishKeyFocus()
    }

    private func summonFromBadge() {
        controller.toggleSummon(fromScreen: badge.screen ?? screen(containing: badge.frame))
    }

    private func observePresentation() {
        let presentation = withObservationTracking {
            Presentation(
                isPetVisible: controller.isPetVisible,
                isPopoverOpen: controller.isPopoverOpen,
                summonDisplayID: controller.summonDisplayID,
                height: popoverHeight
            )
        } onChange: { [weak self] in
            Task { @MainActor in self?.observePresentation() }
        }
        if presentation.summonDisplayID != lastPresentation?.summonDisplayID || lastPresentation?.isPopoverOpen != true {
            followsDraggedBadge = false
        }
        lastPresentation = presentation

        if presentation.isPetVisible {
            if !badge.isVisible { badge.orderFrontRegardless() }
        } else if badge.isVisible {
            badge.orderOut(nil)
        }
        if presentation.isPopoverOpen {
            updatePopoverFrame()
            if !popover.isVisible {
                popover.orderFrontRegardless()
                refreshPermission()
            }
            startClickMonitors()
        } else {
            if popover.isVisible { popover.orderOut(nil) }
            stopClickMonitors()
        }
    }

    private var popoverHeight: CGFloat {
        switch controller.panelDetail {
        case .screenshot: return 516
        case .contactPicker: return 360
        case .archivePicker: return 440
        case nil: break
        }
        switch controller.phase {
        case .awaitingMode:
            let baseHeight: CGFloat = controller.isSandboxDraftEditorExpanded ? 256 : 212
            return baseHeight + (controller.showsCapturePrivacyNote ? 28 : 0)
        case .idle, .capturing, .analyzing: return 232
        case .ready: return 468
        case .permissionRequired, .error: return 244
        }
    }

    @objc private func refreshPermission() {
        controller.refreshScreenCapturePermission()
    }

    private func restoreBadgePosition() {
        let savedID = (defaults.object(forKey: Self.displayKey) as? NSNumber)?.uint32Value
        guard let screen = NSScreen.screens.first(where: { $0.desktopPetDisplayID == savedID })
                ?? NSScreen.screens.first ?? NSScreen.main else { return }
        let frame = screen.visibleFrame
        if let x = defaults.object(forKey: Self.relativeXKey) as? Double,
           let y = defaults.object(forKey: Self.relativeYKey) as? Double {
            let origin = NSPoint(
                x: frame.minX + x * max(0, frame.width - PetBadgePanel.size.width),
                y: frame.minY + y * max(0, frame.height - PetBadgePanel.size.height)
            )
            badge.setFrameOrigin(clamp(NSRect(origin: origin, size: PetBadgePanel.size), to: frame).origin)
        } else {
            badge.setFrameOrigin(defaultBadgeFrame(in: frame).origin)
        }
    }

    private func defaultBadgeFrame(in visibleFrame: NSRect) -> NSRect {
        let size = PetBadgePanel.size
        return clamp(NSRect(
            x: visibleFrame.maxX - size.width - 16, y: visibleFrame.minY + 16,
            width: size.width, height: size.height
        ), to: visibleFrame)
    }

    private func moveBadge(to origin: NSPoint) {
        followsDraggedBadge = true
        badge.setFrameOrigin(origin)
        updatePopoverFrame()
    }

    private func finishDraggingBadge() {
        let badgeFrame = badge.frame
        guard let screen = screen(containing: badgeFrame) ?? NSScreen.main else { return }
        let visible = screen.visibleFrame
        var frame = clamp(badgeFrame, to: visible)
        if frame.minX - visible.minX <= 20 {
            frame.origin.x = visible.minX + Self.edgeInset
        } else if visible.maxX - frame.maxX <= 20 {
            frame.origin.x = visible.maxX - frame.width - Self.edgeInset
        }
        if frame.minY - visible.minY <= 20 {
            frame.origin.y = visible.minY + Self.edgeInset
        } else if visible.maxY - frame.maxY <= 20 {
            frame.origin.y = visible.maxY - frame.height - Self.edgeInset
        }
        frame = clamp(frame, to: visible)
        let popoverFrame = anchoredPopoverFrame(nextTo: frame, on: screen)
        if NSWorkspace.shared.accessibilityDisplayShouldReduceMotion || frame == badgeFrame {
            badge.setFrame(frame, display: true)
            if let popoverFrame { popover.setFrame(popoverFrame, display: true) }
        } else {
            NSAnimationContext.runAnimationGroup { context in
                context.duration = 0.16
                context.timingFunction = CAMediaTimingFunction(name: .easeOut)
                badge.animator().setFrame(frame, display: true)
                if let popoverFrame { popover.animator().setFrame(popoverFrame, display: true) }
            }
        }
        persistBadgePosition(frame, on: screen)
    }

    private func persistBadgePosition(_ frame: NSRect, on screen: NSScreen) {
        guard let displayID = screen.desktopPetDisplayID else { return }
        let visible = screen.visibleFrame
        defaults.set(Int(displayID), forKey: Self.displayKey)
        defaults.set((frame.minX - visible.minX) / max(1, visible.width - frame.width), forKey: Self.relativeXKey)
        defaults.set((frame.minY - visible.minY) / max(1, visible.height - frame.height), forKey: Self.relativeYKey)
    }

    @objc private func screenParametersChanged() {
        restoreBadgePosition()
        updatePopoverFrame()
    }

    private func updatePopoverFrame() {
        guard let presentation = lastPresentation, presentation.isPopoverOpen else { return }
        let badgeScreen = screen(containing: badge.frame)
        let summonScreen = NSScreen.screens.first { $0.desktopPetDisplayID == presentation.summonDisplayID }
        let screen = (followsDraggedBadge ? badgeScreen : summonScreen) ?? badgeScreen ?? NSScreen.main
        guard let screen else { return }
        let anchorsToBadge = presentation.isPetVisible && screen.desktopPetDisplayID == badgeScreen?.desktopPetDisplayID
        let anchor = anchorsToBadge ? badge.frame : defaultBadgeFrame(in: screen.visibleFrame)
        if let frame = anchoredPopoverFrame(nextTo: anchor, on: screen), frame != popover.frame {
            popover.setFrame(frame, display: true)
        }
    }

    private func anchoredPopoverFrame(nextTo anchor: NSRect, on screen: NSScreen) -> NSRect? {
        guard let presentation = lastPresentation, presentation.isPopoverOpen else { return nil }
        let safe = screen.visibleFrame.insetBy(dx: Self.edgeInset, dy: Self.edgeInset)
        let width = min(396, safe.width)
        let height = min(presentation.height, safe.height)
        guard width > 0, height > 0 else { return nil }

        let left = anchor.minX - Self.gap - width
        let right = anchor.maxX + Self.gap
        let above = anchor.maxY + Self.gap
        let below = anchor.minY - Self.gap - height
        let xPositions = anchor.midX < safe.midX ? [right, left] : [left, right]
        let yPositions = anchor.midY < safe.midY ? [above, below] : [below, above]
        let candidates = yPositions.flatMap { y in
            xPositions.map { x in NSRect(x: x, y: y, width: width, height: height) }
        }
        return candidates.first(where: safe.contains) ?? clamp(candidates[0], to: safe)
    }

    private func screen(containing frame: NSRect) -> NSScreen? {
        let center = NSPoint(x: frame.midX, y: frame.midY)
        return NSScreen.screens.first(where: { $0.frame.contains(center) })
            ?? NSScreen.desktopPetScreenUnderPointer
    }

    private func clamp(_ rect: NSRect, to bounds: NSRect) -> NSRect {
        NSRect(
            x: min(max(rect.minX, bounds.minX), max(bounds.minX, bounds.maxX - rect.width)),
            y: min(max(rect.minY, bounds.minY), max(bounds.minY, bounds.maxY - rect.height)),
            width: rect.width, height: rect.height
        )
    }

    private func startClickMonitors() {
        let events: NSEvent.EventTypeMask = [.leftMouseDown, .rightMouseDown]
        if globalClickMonitor == nil {
            globalClickMonitor = NSEvent.addGlobalMonitorForEvents(matching: events) { [weak self] event in
                MainActor.assumeIsolated { self?.handleOutsideClick(at: event.locationInWindow) }
            }
        }
        if localClickMonitor == nil {
            localClickMonitor = NSEvent.addLocalMonitorForEvents(matching: events) { [weak self] event in
                MainActor.assumeIsolated {
                    let point = event.window?.convertPoint(toScreen: event.locationInWindow) ?? NSEvent.mouseLocation
                    self?.handleOutsideClick(at: point)
                }
                return event
            }
        }
    }

    private func stopClickMonitors() {
        if let globalClickMonitor { NSEvent.removeMonitor(globalClickMonitor) }
        if let localClickMonitor { NSEvent.removeMonitor(localClickMonitor) }
        globalClickMonitor = nil
        localClickMonitor = nil
    }

    private func handleOutsideClick(at point: NSPoint) {
        guard controller.isPopoverOpen, controller.allowsOutsideDismissal,
              !popover.frame.contains(point),
              !(badge.isVisible && badge.frame.contains(point)) else { return }
        controller.dismissPopover(releaseSession: true)
    }

    private func showBadgeMenu(for event: NSEvent) {
        guard let view = badge.contentView else { return }
        let menu = NSMenu()
        let summon = menu.addItem(withTitle: "截屏召唤 (⌥⇧C)", action: #selector(summonFromMenu), keyEquivalent: "")
        summon.target = self
        menu.addItem(.separator())
        let item = menu.addItem(withTitle: "打开 SeeCue 主窗口", action: #selector(openMainWindow), keyEquivalent: "")
        item.target = self
        let hide = menu.addItem(withTitle: "隐藏桌宠", action: #selector(hideBadge), keyEquivalent: "")
        hide.target = self
        NSMenu.popUpContextMenu(menu, with: event, for: view)
    }

    @objc private func summonFromMenu() { summonFromBadge() }

    @objc private func openMainWindow() { controller.showMainWindow() }

    @objc private func hideBadge() { controller.togglePetVisibility() }
}
