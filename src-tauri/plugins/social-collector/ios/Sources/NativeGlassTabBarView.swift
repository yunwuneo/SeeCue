import UIKit

@available(iOS 26.0, *)
@MainActor
final class NativeGlassTabBarView: UIView {
    struct TabItem {
        let key: String
        let title: String
        let symbolName: String
    }

    static let items: [TabItem] = [
        TabItem(key: "agent", title: "问问", symbolName: "ellipsis.bubble"),
        TabItem(key: "cue", title: "提词", symbolName: "waveform"),
        TabItem(key: "contact", title: "联系人", symbolName: "person.2"),
        TabItem(key: "self", title: "我的", symbolName: "person"),
        TabItem(key: "settings", title: "设置", symbolName: "slider.horizontal.3"),
    ]

    var onSelectTab: ((String) -> Void)?

    private let outerGlassView = UIVisualEffectView(effect: nil)
    private let indicatorView = UIView()
    private let stackView = UIStackView()
    private var tabButtons: [String: TabItemButton] = [:]
    private let impactGenerator = UIImpactFeedbackGenerator(style: .light)

    private var indicatorLeadingConstraint: NSLayoutConstraint?
    private var indicatorWidthConstraint: NSLayoutConstraint?

    private var activeTab: String = "agent"
    private var hasPendingProposals: Bool = false
    private var needsKey: Bool = false
    private var targetVisible: Bool = false

    private static let outerTintColor = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 29 / 255, green: 26 / 255, blue: 23 / 255, alpha: 0.28)
        }
        return UIColor(red: 243 / 255, green: 239 / 255, blue: 233 / 255, alpha: 0.22)
    }

    private static let opaqueFallbackBg = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 29 / 255, green: 26 / 255, blue: 23 / 255, alpha: 1.0)
        }
        return UIColor(red: 243 / 255, green: 239 / 255, blue: 233 / 255, alpha: 1.0)
    }

    private static let hairlineColor = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 250 / 255, green: 245 / 255, blue: 238 / 255, alpha: 0.14)
        }
        return UIColor(red: 42 / 255, green: 35 / 255, blue: 28 / 255, alpha: 0.12)
    }

    private static let indicatorFillColor = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 223 / 255, green: 123 / 255, blue: 91 / 255, alpha: 0.22)
        }
        return UIColor(red: 184 / 255, green: 80 / 255, blue: 50 / 255, alpha: 0.12)
    }

    private static let indicatorBorderColor = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 223 / 255, green: 123 / 255, blue: 91 / 255, alpha: 0.28)
        }
        return UIColor(red: 184 / 255, green: 80 / 255, blue: 50 / 255, alpha: 0.18)
    }

    static let accentColor = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 223 / 255, green: 123 / 255, blue: 91 / 255, alpha: 1.0)
        }
        return UIColor(red: 184 / 255, green: 80 / 255, blue: 50 / 255, alpha: 1.0)
    }

    static let mutedColor = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            // #B5ACA2
            return UIColor(red: 0xB5 / 255, green: 0xAC / 255, blue: 0xA2 / 255, alpha: 1.0)
        }
        return UIColor(red: 92 / 255, green: 84 / 255, blue: 76 / 255, alpha: 1.0)
    }

    static let badgeAmberColor = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 230 / 255, green: 185 / 255, blue: 94 / 255, alpha: 1.0)
        }
        return UIColor(red: 196 / 255, green: 132 / 255, blue: 22 / 255, alpha: 1.0)
    }

    override init(frame: CGRect) {
        super.init(frame: frame)
        setupView()
        observeEnvironmentChanges()
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    private func setupView() {
        translatesAutoresizingMaskIntoConstraints = false
        backgroundColor = .clear
        alpha = 0
        isHidden = true

        outerGlassView.translatesAutoresizingMaskIntoConstraints = false
        outerGlassView.cornerConfiguration = .capsule()
        addSubview(outerGlassView)

        NSLayoutConstraint.activate([
            heightAnchor.constraint(equalToConstant: 60),
            outerGlassView.topAnchor.constraint(equalTo: topAnchor),
            outerGlassView.leadingAnchor.constraint(equalTo: leadingAnchor),
            outerGlassView.trailingAnchor.constraint(equalTo: trailingAnchor),
            outerGlassView.bottomAnchor.constraint(equalTo: bottomAnchor),
        ])

        indicatorView.translatesAutoresizingMaskIntoConstraints = false
        indicatorView.isUserInteractionEnabled = false
        indicatorView.cornerConfiguration = .capsule()
        indicatorView.layer.borderWidth = 0.5
        outerGlassView.contentView.addSubview(indicatorView)

        stackView.translatesAutoresizingMaskIntoConstraints = false
        stackView.axis = .horizontal
        stackView.distribution = .fillEqually
        stackView.alignment = .fill
        outerGlassView.contentView.addSubview(stackView)

        NSLayoutConstraint.activate([
            stackView.topAnchor.constraint(equalTo: outerGlassView.contentView.topAnchor, constant: 4),
            stackView.leadingAnchor.constraint(equalTo: outerGlassView.contentView.leadingAnchor, constant: 4),
            stackView.trailingAnchor.constraint(equalTo: outerGlassView.contentView.trailingAnchor, constant: -4),
            stackView.bottomAnchor.constraint(equalTo: outerGlassView.contentView.bottomAnchor, constant: -4),
        ])

        for item in Self.items {
            let button = TabItemButton(item: item)
            button.addAction(
                UIAction { [weak self] _ in
                    self?.handleTap(tabKey: item.key)
                },
                for: .touchUpInside
            )
            tabButtons[item.key] = button
            stackView.addArrangedSubview(button)
        }

        let leading = indicatorView.leadingAnchor.constraint(equalTo: stackView.leadingAnchor)
        let width = indicatorView.widthAnchor.constraint(equalToConstant: 0)
        indicatorLeadingConstraint = leading
        indicatorWidthConstraint = width

        NSLayoutConstraint.activate([
            leading,
            width,
            indicatorView.topAnchor.constraint(equalTo: stackView.topAnchor),
            indicatorView.bottomAnchor.constraint(equalTo: stackView.bottomAnchor),
        ])

        refreshAppearance()
        updateButtonStates()
    }

    private func observeEnvironmentChanges() {
        registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (view: NativeGlassTabBarView, _) in
            view.refreshAppearance()
        }
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleReduceTransparencyChange),
            name: UIAccessibility.reduceTransparencyStatusDidChangeNotification,
            object: nil
        )
    }

    @objc private func handleReduceTransparencyChange() {
        refreshAppearance()
    }

    func refreshAppearance() {
        let reduceTransparency = UIAccessibility.isReduceTransparencyEnabled
        if reduceTransparency {
            outerGlassView.effect = nil
            outerGlassView.contentView.backgroundColor = Self.opaqueFallbackBg
            outerGlassView.layer.borderWidth = 1.0 / max(traitCollection.displayScale, 2.0)
            outerGlassView.layer.borderColor = Self.hairlineColor.resolvedColor(with: traitCollection).cgColor
            outerGlassView.layer.cornerRadius = 30
            outerGlassView.clipsToBounds = true
        } else {
            let glass = UIGlassEffect(style: .regular)
            glass.isInteractive = true
            glass.tintColor = Self.outerTintColor.resolvedColor(with: traitCollection)
            outerGlassView.effect = glass
            outerGlassView.contentView.backgroundColor = .clear
            outerGlassView.layer.borderWidth = 0
            outerGlassView.layer.borderColor = nil
            outerGlassView.clipsToBounds = false
        }

        indicatorView.backgroundColor = Self.indicatorFillColor
        indicatorView.layer.borderColor = Self.indicatorBorderColor.resolvedColor(with: traitCollection).cgColor
        updateButtonStates()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        positionIndicator(animated: false)
    }

    func applyState(
        visible: Bool,
        activeTab: String,
        hasPendingProposals: Bool,
        needsKey: Bool
    ) {
        let resolvedTab = tabButtons[activeTab] != nil ? activeTab : self.activeTab
        let tabChanged = resolvedTab != self.activeTab
        self.activeTab = resolvedTab
        self.hasPendingProposals = hasPendingProposals
        self.needsKey = needsKey
        self.targetVisible = visible

        updateButtonStates()

        if tabChanged {
            positionIndicator(animated: !isHidden && window != nil)
        } else {
            positionIndicator(animated: false)
        }

        setBarVisible(visible)
    }

    private func setBarVisible(_ visible: Bool) {
        let duration: TimeInterval = UIAccessibility.isReduceMotionEnabled ? 0.12 : 0.2
        if visible {
            if isHidden {
                alpha = 0
                isHidden = false
                layoutIfNeeded()
                positionIndicator(animated: false)
            }
            UIView.animate(withDuration: duration, delay: 0, options: [.beginFromCurrentState, .curveEaseOut]) {
                self.alpha = 1
            }
        } else {
            guard !isHidden else { return }
            UIView.animate(
                withDuration: duration,
                delay: 0,
                options: [.beginFromCurrentState, .curveEaseIn],
                animations: {
                    self.alpha = 0
                },
                completion: { [weak self] _ in
                    guard let self else { return }
                    if !self.targetVisible {
                        self.isHidden = true
                    }
                }
            )
        }
    }

    private func updateButtonStates() {
        for item in Self.items {
            guard let btn = tabButtons[item.key] else { continue }
            let isSelected = item.key == activeTab
            let showBadge: Bool
            switch item.key {
            case "contact":
                showBadge = hasPendingProposals
            case "settings":
                showBadge = needsKey
            default:
                showBadge = false
            }
            btn.configure(selected: isSelected, showBadge: showBadge)
        }
    }

    private func positionIndicator(animated: Bool) {
        let width = stackView.bounds.width
        guard width > 0, let index = Self.items.firstIndex(where: { $0.key == activeTab }) else {
            return
        }
        let segmentWidth = width / CGFloat(Self.items.count)
        let targetLeading = segmentWidth * CGFloat(index)

        indicatorWidthConstraint?.constant = segmentWidth
        indicatorLeadingConstraint?.constant = targetLeading

        guard animated else {
            outerGlassView.contentView.layoutIfNeeded()
            return
        }

        if UIAccessibility.isReduceMotionEnabled {
            UIView.animate(withDuration: 0.14, delay: 0, options: [.beginFromCurrentState, .curveEaseOut]) {
                self.outerGlassView.contentView.layoutIfNeeded()
            }
        } else {
            UIView.animate(
                withDuration: 0.32,
                delay: 0,
                usingSpringWithDamping: 0.82,
                initialSpringVelocity: 0.3,
                options: [.beginFromCurrentState, .allowUserInteraction]
            ) {
                self.outerGlassView.contentView.layoutIfNeeded()
            }
        }
    }

    private func handleTap(tabKey: String) {
        impactGenerator.prepare()
        impactGenerator.impactOccurred()
        // Single source of truth: do NOT mutate activeTab locally.
        // Frontend decides whether navigation proceeds (e.g., unsaved changes modal)
        // and updates the indicator via syncNativeChrome.
        onSelectTab?(tabKey)
    }

    private final class TabItemButton: UIControl {
        private let iconView = UIImageView()
        private let titleLabel = UILabel()
        private let badgeDot = UIView()
        private let contentStack = UIStackView()
        private let symbolName: String

        init(item: TabItem) {
            self.symbolName = item.symbolName
            super.init(frame: .zero)
            translatesAutoresizingMaskIntoConstraints = false
            isAccessibilityElement = true
            accessibilityTraits = [.button]
            accessibilityLabel = item.title

            contentStack.translatesAutoresizingMaskIntoConstraints = false
            contentStack.axis = .vertical
            contentStack.alignment = .center
            contentStack.spacing = 2
            contentStack.isUserInteractionEnabled = false
            addSubview(contentStack)

            let iconContainer = UIView()
            iconContainer.translatesAutoresizingMaskIntoConstraints = false
            iconContainer.isUserInteractionEnabled = false

            iconView.translatesAutoresizingMaskIntoConstraints = false
            iconView.contentMode = .scaleAspectFit
            iconView.image = UIImage(
                systemName: symbolName,
                withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: .regular)
            )
            iconContainer.addSubview(iconView)

            badgeDot.translatesAutoresizingMaskIntoConstraints = false
            badgeDot.backgroundColor = NativeGlassTabBarView.badgeAmberColor
            badgeDot.layer.cornerRadius = 3
            badgeDot.isHidden = true
            badgeDot.isUserInteractionEnabled = false
            iconContainer.addSubview(badgeDot)

            titleLabel.translatesAutoresizingMaskIntoConstraints = false
            titleLabel.text = item.title
            titleLabel.font = UIFont.systemFont(ofSize: 10, weight: .medium)
            titleLabel.textAlignment = .center

            contentStack.addArrangedSubview(iconContainer)
            contentStack.addArrangedSubview(titleLabel)

            NSLayoutConstraint.activate([
                contentStack.centerXAnchor.constraint(equalTo: centerXAnchor),
                contentStack.centerYAnchor.constraint(equalTo: centerYAnchor),
                iconContainer.widthAnchor.constraint(equalToConstant: 32),
                iconContainer.heightAnchor.constraint(equalToConstant: 22),
                iconView.centerXAnchor.constraint(equalTo: iconContainer.centerXAnchor),
                iconView.centerYAnchor.constraint(equalTo: iconContainer.centerYAnchor),
                badgeDot.widthAnchor.constraint(equalToConstant: 6),
                badgeDot.heightAnchor.constraint(equalToConstant: 6),
                badgeDot.topAnchor.constraint(equalTo: iconContainer.topAnchor, constant: -1),
                badgeDot.trailingAnchor.constraint(equalTo: iconContainer.trailingAnchor, constant: 2),
            ])
        }

        required init?(coder: NSCoder) {
            fatalError("init(coder:) has not been implemented")
        }

        override var isHighlighted: Bool {
            didSet {
                alpha = isHighlighted ? 0.65 : 1.0
            }
        }

        func configure(selected: Bool, showBadge: Bool) {
            let tint = selected ? NativeGlassTabBarView.accentColor : NativeGlassTabBarView.mutedColor
            let weight: UIImage.SymbolWeight = selected ? .semibold : .regular
            iconView.image = UIImage(
                systemName: symbolName,
                withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: weight)
            )
            iconView.tintColor = tint
            titleLabel.textColor = tint
            titleLabel.font = UIFont.systemFont(ofSize: 10, weight: selected ? .semibold : .medium)
            badgeDot.isHidden = !showBadge
            if selected {
                accessibilityTraits.insert(.selected)
            } else {
                accessibilityTraits.remove(.selected)
            }
        }
    }
}
