import AppKit

@MainActor
final class DesktopPetStatusBarController: NSObject, NSMenuDelegate {
    private let controller: DesktopPetController
    private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let summonItem = NSMenuItem()
    private let visibilityItem = NSMenuItem()

    init(controller: DesktopPetController, hasShortcut: Bool) {
        self.controller = controller
        super.init()

        let image = NSImage(systemSymbolName: "cat.fill", accessibilityDescription: "SeeCue 桌宠")
            ?? NSImage(systemSymbolName: "pawprint.fill", accessibilityDescription: "SeeCue 桌宠")
        image?.isTemplate = true
        statusItem.button?.image = image
        statusItem.button?.toolTip = "SeeCue 桌宠"

        let menu = NSMenu()
        menu.delegate = self
        menu.autoenablesItems = false
        let summonTitle = hasShortcut ? "截屏召唤 (\(GlobalHotKeyManager.shortcutLabel))" : "截屏召唤"
        configure(summonItem, title: summonTitle, action: #selector(summon))
        configure(visibilityItem, title: "", action: #selector(toggleVisibility))
        menu.addItem(summonItem)
        menu.addItem(visibilityItem)
        menu.addItem(.separator())
        addItem(to: menu, title: "打开 SeeCue 主窗口", action: #selector(openMainWindow))
        menu.addItem(.separator())
        addItem(to: menu, title: "退出 SeeCue", action: #selector(quit))
        statusItem.menu = menu
        menuWillOpen(menu)
    }

    func menuWillOpen(_ menu: NSMenu) {
        visibilityItem.title = controller.isPetVisible ? "隐藏桌宠" : "显示桌宠"
        visibilityItem.state = controller.isPetVisible ? .on : .off
        summonItem.isEnabled = controller.isAvailable
    }

    private func configure(_ item: NSMenuItem, title: String, action: Selector) {
        item.title = title
        item.action = action
        item.target = self
    }

    private func addItem(to menu: NSMenu, title: String, action: Selector) {
        let item = NSMenuItem()
        configure(item, title: title, action: action)
        menu.addItem(item)
    }

    @objc private func summon() {
        controller.toggleSummon(fromScreen: NSScreen.desktopPetScreenUnderPointer)
    }

    @objc private func toggleVisibility() { controller.togglePetVisibility() }

    @objc private func openMainWindow() { controller.showMainWindow() }

    @objc private func quit() { NSApp.terminate(nil) }
}
