import UIKit
import WebKit

@MainActor
final class CollectorModalViewController: UIViewController, UIAdaptivePresentationControllerDelegate {
    var onClose: (() -> Void)?
    var onDone: (() -> Void)?

    private let webViewHostVC = UIViewController()
    private weak var attachedWebView: WKWebView?

    private var titleObservation: NSKeyValueObservation?
    private var urlObservation: NSKeyValueObservation?
    private var progressObservation: NSKeyValueObservation?

    private var currentTitle: String = "登录账号"
    private var isSecurePage: Bool = true
    private var currentProgress: Double = 0

    // iOS 26+ Liquid Glass views
    private var fadeGradientLayer: CAGradientLayer?
    private var fadeOverlayView: UIView?
    private var glassContainerView: UIVisualEffectView?
    private var closeGlassView: UIVisualEffectView?
    private var titleGlassView: UIVisualEffectView?
    private var doneGlassView: UIVisualEffectView?
    private var closeButton: UIButton?
    private var doneButton: UIButton?
    private var lockIconView: UIImageView?
    private var titleLabel: UILabel?
    private var progressTrackView: UIView?
    private var progressFillView: UIView?
    private var progressWidthConstraint: NSLayoutConstraint?

    // iOS 17-25 fallback views
    private var legacyHeaderBlurView: UIVisualEffectView?
    private var legacyHeaderTintView: UIView?
    private var legacyDividerView: UIView?

    private static let canvasColor = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 22 / 255, green: 20 / 255, blue: 18 / 255, alpha: 1.0)
        }
        return UIColor(red: 250 / 255, green: 248 / 255, blue: 245 / 255, alpha: 1.0)
    }

    private static let surfaceColor = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 29 / 255, green: 26 / 255, blue: 23 / 255, alpha: 1.0)
        }
        return UIColor(red: 243 / 255, green: 239 / 255, blue: 233 / 255, alpha: 1.0)
    }

    private static let neutralGlassTint = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 29 / 255, green: 26 / 255, blue: 23 / 255, alpha: 0.30)
        }
        return UIColor(red: 243 / 255, green: 239 / 255, blue: 233 / 255, alpha: 0.24)
    }

    private static let accentColor = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 223 / 255, green: 123 / 255, blue: 91 / 255, alpha: 1.0)
        }
        return UIColor(red: 184 / 255, green: 80 / 255, blue: 50 / 255, alpha: 1.0)
    }

    private static let accentGlassTint = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 223 / 255, green: 123 / 255, blue: 91 / 255, alpha: 0.88)
        }
        return UIColor(red: 184 / 255, green: 80 / 255, blue: 50 / 255, alpha: 0.88)
    }

    private static let onAccentColor = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 24 / 255, green: 19 / 255, blue: 16 / 255, alpha: 1.0)
        }
        return UIColor(red: 253 / 255, green: 251 / 255, blue: 249 / 255, alpha: 1.0)
    }

    private static let fgColor = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 243 / 255, green: 239 / 255, blue: 234 / 255, alpha: 1.0)
        }
        return UIColor(red: 31 / 255, green: 27 / 255, blue: 24 / 255, alpha: 1.0)
    }

    private static let fgMutedColor = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 167 / 255, green: 158 / 255, blue: 148 / 255, alpha: 1.0)
        }
        return UIColor(red: 92 / 255, green: 84 / 255, blue: 76 / 255, alpha: 1.0)
    }

    private static let hairlineColor = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 250 / 255, green: 245 / 255, blue: 238 / 255, alpha: 0.14)
        }
        return UIColor(red: 42 / 255, green: 35 / 255, blue: 28 / 255, alpha: 0.12)
    }

    private static let legacyHeaderTint = UIColor { traits in
        if traits.userInterfaceStyle == .dark {
            return UIColor(red: 22 / 255, green: 20 / 255, blue: 18 / 255, alpha: 0.84)
        }
        return UIColor(red: 250 / 255, green: 248 / 255, blue: 245 / 255, alpha: 0.82)
    }

    init() {
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .overFullScreen
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
        titleObservation?.invalidate()
        urlObservation?.invalidate()
        progressObservation?.invalidate()
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Self.canvasColor
        presentationController?.delegate = self

        addChild(webViewHostVC)
        webViewHostVC.view.translatesAutoresizingMaskIntoConstraints = false
        webViewHostVC.view.backgroundColor = Self.canvasColor
        view.addSubview(webViewHostVC.view)
        webViewHostVC.didMove(toParent: self)

        webViewHostVC.additionalSafeAreaInsets = .zero
        if #available(iOS 26.0, *) {
            setupLiquidGlassChrome()
        } else {
            setupLegacyChrome()
        }

        registerForTraitChanges([UITraitUserInterfaceStyle.self]) { (vc: CollectorModalViewController, _) in
            vc.refreshAppearance()
        }
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleReduceTransparencyChange),
            name: UIAccessibility.reduceTransparencyStatusDidChangeNotification,
            object: nil
        )

        refreshAppearance()
        updateTitleUI()
        updateProgressUI()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        if let fadeOverlayView, let fadeGradientLayer {
            fadeGradientLayer.frame = fadeOverlayView.bounds
        }
        updateWebViewScrollInsets()
        updateProgressUI()
    }

    @objc private func handleReduceTransparencyChange() {
        refreshAppearance()
    }

    func setTitleText(_ title: String) {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        currentTitle = trimmed.isEmpty ? "登录账号" : trimmed
        updateTitleUI()
    }

    func attachWebView(_ webView: WKWebView) {
        loadViewIfNeeded()
        if attachedWebView !== webView {
            invalidateObservers()
            attachedWebView = webView
        }

        webView.removeFromSuperview()
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.alpha = 1.0
        webView.transform = .identity
        webView.isUserInteractionEnabled = true
        webView.accessibilityElementsHidden = false
        let resolvedCanvas = Self.canvasColor.resolvedColor(with: traitCollection)
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.underPageBackgroundColor = resolvedCanvas
        if #available(iOS 26.0, *) {
            webView.scrollView.contentInsetAdjustmentBehavior = .never
        }

        webViewHostVC.view.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: webViewHostVC.view.topAnchor),
            webView.leadingAnchor.constraint(equalTo: webViewHostVC.view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: webViewHostVC.view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: webViewHostVC.view.bottomAnchor),
        ])

        isSecurePage = (webView.url?.scheme?.lowercased() ?? "https") == "https"
        currentProgress = webView.estimatedProgress
        if let t = webView.title, !t.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            currentTitle = t
        }
        updateWebViewScrollInsets()
        updateTitleUI()
        updateProgressUI()

        urlObservation = webView.observe(\.url, options: [.new]) { [weak self] wv, _ in
            Task { @MainActor [weak self] in
                guard let self else { return }
                self.isSecurePage = (wv.url?.scheme?.lowercased() ?? "https") == "https"
                self.updateTitleUI()
            }
        }
        titleObservation = webView.observe(\.title, options: [.new]) { [weak self] wv, _ in
            Task { @MainActor [weak self] in
                guard let self else { return }
                if let t = wv.title?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty {
                    self.currentTitle = t
                    self.updateTitleUI()
                }
            }
        }
        progressObservation = webView.observe(\.estimatedProgress, options: [.new]) { [weak self] wv, _ in
            Task { @MainActor [weak self] in
                guard let self else { return }
                self.currentProgress = wv.estimatedProgress
                self.updateProgressUI()
            }
        }
    }

    @discardableResult
    func detachWebView() -> WKWebView? {
        invalidateObservers()
        guard let wv = attachedWebView else { return nil }
        wv.removeFromSuperview()
        attachedWebView = nil
        return wv
    }

    private func invalidateObservers() {
        titleObservation?.invalidate()
        titleObservation = nil
        urlObservation?.invalidate()
        urlObservation = nil
        progressObservation?.invalidate()
        progressObservation = nil
    }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
        onClose?()
    }

    @available(iOS 26.0, *)
    private func setupLiquidGlassChrome() {
        NSLayoutConstraint.activate([
            webViewHostVC.view.topAnchor.constraint(equalTo: view.topAnchor),
            webViewHostVC.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webViewHostVC.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webViewHostVC.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])

        let fadeView = UIView()
        fadeView.translatesAutoresizingMaskIntoConstraints = false
        fadeView.isUserInteractionEnabled = false
        let gradient = CAGradientLayer()
        gradient.startPoint = CGPoint(x: 0.5, y: 0.0)
        gradient.endPoint = CGPoint(x: 0.5, y: 1.0)
        fadeView.layer.addSublayer(gradient)
        view.addSubview(fadeView)
        fadeOverlayView = fadeView
        fadeGradientLayer = gradient

        let containerEffect = UIGlassContainerEffect()
        containerEffect.spacing = 10
        let containerView = UIVisualEffectView(effect: containerEffect)
        containerView.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(containerView)
        glassContainerView = containerView

        NSLayoutConstraint.activate([
            fadeView.topAnchor.constraint(equalTo: view.topAnchor),
            fadeView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            fadeView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            fadeView.bottomAnchor.constraint(equalTo: containerView.bottomAnchor, constant: 16),

            containerView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 8),
            containerView.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 12),
            containerView.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -12),
            containerView.heightAnchor.constraint(equalToConstant: 44),
        ])

        // Left: Close capsule
        let closeGlass = UIVisualEffectView(effect: nil)
        closeGlass.translatesAutoresizingMaskIntoConstraints = false
        closeGlass.cornerConfiguration = .capsule()
        closeGlassView = closeGlass

        let closeBtn = ExpandedHitButton(type: .system)
        closeBtn.translatesAutoresizingMaskIntoConstraints = false
        var closeCfg = UIButton.Configuration.plain()
        closeCfg.attributedTitle = AttributedString(
            "关闭",
            attributes: AttributeContainer([.font: UIFont.systemFont(ofSize: 14, weight: .medium)])
        )
        closeCfg.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: 14, bottom: 0, trailing: 14)
        closeBtn.configuration = closeCfg
        closeBtn.addAction(
            UIAction { [weak self] _ in
                self?.onClose?()
            },
            for: .touchUpInside
        )
        closeGlass.contentView.addSubview(closeBtn)
        closeButton = closeBtn

        // Center: Title + Lock + 2pt progress capsule
        let titleGlass = UIVisualEffectView(effect: nil)
        titleGlass.translatesAutoresizingMaskIntoConstraints = false
        titleGlass.cornerConfiguration = .capsule()
        titleGlassView = titleGlass

        let titleClip = UIView()
        titleClip.translatesAutoresizingMaskIntoConstraints = false
        titleClip.clipsToBounds = true
        titleClip.cornerConfiguration = .capsule()
        titleGlass.contentView.addSubview(titleClip)

        let titleRow = UIStackView()
        titleRow.translatesAutoresizingMaskIntoConstraints = false
        titleRow.axis = .horizontal
        titleRow.alignment = .center
        titleRow.spacing = 5

        let lock = UIImageView(
            image: UIImage(
                systemName: "lock.fill",
                withConfiguration: UIImage.SymbolConfiguration(pointSize: 11, weight: .semibold)
            )
        )
        lock.translatesAutoresizingMaskIntoConstraints = false
        lock.contentMode = .scaleAspectFit
        lock.setContentHuggingPriority(.required, for: .horizontal)
        lock.setContentCompressionResistancePriority(.required, for: .horizontal)
        lockIconView = lock

        let lbl = UILabel()
        lbl.translatesAutoresizingMaskIntoConstraints = false
        lbl.font = UIFont.systemFont(ofSize: 13, weight: .semibold)
        lbl.lineBreakMode = .byTruncatingTail
        lbl.textAlignment = .center
        lbl.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        titleLabel = lbl

        titleRow.addArrangedSubview(lock)
        titleRow.addArrangedSubview(lbl)
        titleClip.addSubview(titleRow)

        let track = UIView()
        track.translatesAutoresizingMaskIntoConstraints = false
        track.backgroundColor = .clear
        track.layer.cornerRadius = 1
        track.clipsToBounds = true
        titleClip.addSubview(track)
        progressTrackView = track

        let fill = UIView()
        fill.translatesAutoresizingMaskIntoConstraints = false
        fill.backgroundColor = Self.accentColor
        fill.layer.cornerRadius = 1
        track.addSubview(fill)
        progressFillView = fill

        let progWidth = fill.widthAnchor.constraint(equalToConstant: 0)
        progressWidthConstraint = progWidth

        // Right: Done capsule
        let doneGlass = UIVisualEffectView(effect: nil)
        doneGlass.translatesAutoresizingMaskIntoConstraints = false
        doneGlass.cornerConfiguration = .capsule()
        doneGlassView = doneGlass

        let doneBtn = ExpandedHitButton(type: .system)
        doneBtn.translatesAutoresizingMaskIntoConstraints = false
        var doneCfg = UIButton.Configuration.plain()
        doneCfg.attributedTitle = AttributedString(
            "完成",
            attributes: AttributeContainer([.font: UIFont.systemFont(ofSize: 14, weight: .semibold)])
        )
        doneCfg.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 16)
        doneBtn.configuration = doneCfg
        doneBtn.addAction(
            UIAction { [weak self] _ in
                self?.onDone?()
            },
            for: .touchUpInside
        )
        doneGlass.contentView.addSubview(doneBtn)
        doneButton = doneBtn

        containerView.contentView.addSubview(closeGlass)
        containerView.contentView.addSubview(titleGlass)
        containerView.contentView.addSubview(doneGlass)

        closeGlass.setContentHuggingPriority(.required, for: .horizontal)
        closeGlass.setContentCompressionResistancePriority(.required, for: .horizontal)
        doneGlass.setContentHuggingPriority(.required, for: .horizontal)
        doneGlass.setContentCompressionResistancePriority(.required, for: .horizontal)
        titleGlass.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)

        NSLayoutConstraint.activate([
            closeGlass.leadingAnchor.constraint(equalTo: containerView.contentView.leadingAnchor),
            closeGlass.centerYAnchor.constraint(equalTo: containerView.contentView.centerYAnchor),
            closeGlass.heightAnchor.constraint(equalToConstant: 38),
            closeBtn.topAnchor.constraint(equalTo: closeGlass.contentView.topAnchor),
            closeBtn.leadingAnchor.constraint(equalTo: closeGlass.contentView.leadingAnchor),
            closeBtn.trailingAnchor.constraint(equalTo: closeGlass.contentView.trailingAnchor),
            closeBtn.bottomAnchor.constraint(equalTo: closeGlass.contentView.bottomAnchor),

            doneGlass.trailingAnchor.constraint(equalTo: containerView.contentView.trailingAnchor),
            doneGlass.centerYAnchor.constraint(equalTo: containerView.contentView.centerYAnchor),
            doneGlass.heightAnchor.constraint(equalToConstant: 38),
            doneBtn.topAnchor.constraint(equalTo: doneGlass.contentView.topAnchor),
            doneBtn.leadingAnchor.constraint(equalTo: doneGlass.contentView.leadingAnchor),
            doneBtn.trailingAnchor.constraint(equalTo: doneGlass.contentView.trailingAnchor),
            doneBtn.bottomAnchor.constraint(equalTo: doneGlass.contentView.bottomAnchor),

            titleGlass.leadingAnchor.constraint(equalTo: closeGlass.trailingAnchor, constant: 10),
            titleGlass.trailingAnchor.constraint(equalTo: doneGlass.leadingAnchor, constant: -10),
            titleGlass.centerYAnchor.constraint(equalTo: containerView.contentView.centerYAnchor),
            titleGlass.heightAnchor.constraint(equalToConstant: 38),

            titleClip.topAnchor.constraint(equalTo: titleGlass.contentView.topAnchor),
            titleClip.leadingAnchor.constraint(equalTo: titleGlass.contentView.leadingAnchor),
            titleClip.trailingAnchor.constraint(equalTo: titleGlass.contentView.trailingAnchor),
            titleClip.bottomAnchor.constraint(equalTo: titleGlass.contentView.bottomAnchor),

            titleRow.centerXAnchor.constraint(equalTo: titleClip.centerXAnchor),
            titleRow.centerYAnchor.constraint(equalTo: titleClip.centerYAnchor),
            titleRow.leadingAnchor.constraint(greaterThanOrEqualTo: titleClip.leadingAnchor, constant: 12),
            titleRow.trailingAnchor.constraint(lessThanOrEqualTo: titleClip.trailingAnchor, constant: -12),

            track.leadingAnchor.constraint(equalTo: titleClip.leadingAnchor, constant: 16),
            track.trailingAnchor.constraint(equalTo: titleClip.trailingAnchor, constant: -16),
            track.bottomAnchor.constraint(equalTo: titleClip.bottomAnchor, constant: -1),
            track.heightAnchor.constraint(equalToConstant: 2),

            fill.leadingAnchor.constraint(equalTo: track.leadingAnchor),
            fill.topAnchor.constraint(equalTo: track.topAnchor),
            fill.bottomAnchor.constraint(equalTo: track.bottomAnchor),
            progWidth,
        ])
    }

    private func setupLegacyChrome() {
        let blur = UIVisualEffectView(effect: UIBlurEffect(style: .systemUltraThinMaterial))
        blur.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(blur)
        legacyHeaderBlurView = blur

        let tintView = UIView()
        tintView.translatesAutoresizingMaskIntoConstraints = false
        blur.contentView.addSubview(tintView)
        legacyHeaderTintView = tintView

        let row = UIView()
        row.translatesAutoresizingMaskIntoConstraints = false
        blur.contentView.addSubview(row)

        let closeBtn = ExpandedHitButton(type: .system)
        closeBtn.translatesAutoresizingMaskIntoConstraints = false
        var legacyCloseCfg = UIButton.Configuration.plain()
        legacyCloseCfg.attributedTitle = AttributedString(
            "关闭",
            attributes: AttributeContainer([.font: UIFont.systemFont(ofSize: 15, weight: .medium)])
        )
        legacyCloseCfg.contentInsets = NSDirectionalEdgeInsets(top: 6, leading: 10, bottom: 6, trailing: 10)
        closeBtn.configuration = legacyCloseCfg
        closeBtn.addAction(
            UIAction { [weak self] _ in
                self?.onClose?()
            },
            for: .touchUpInside
        )
        closeButton = closeBtn

        let titleRow = UIStackView()
        titleRow.translatesAutoresizingMaskIntoConstraints = false
        titleRow.axis = .horizontal
        titleRow.alignment = .center
        titleRow.spacing = 5

        let lock = UIImageView(
            image: UIImage(
                systemName: "lock.fill",
                withConfiguration: UIImage.SymbolConfiguration(pointSize: 11, weight: .semibold)
            )
        )
        lock.translatesAutoresizingMaskIntoConstraints = false
        lock.contentMode = .scaleAspectFit
        lock.setContentHuggingPriority(.required, for: .horizontal)
        lock.setContentCompressionResistancePriority(.required, for: .horizontal)
        lockIconView = lock

        let lbl = UILabel()
        lbl.translatesAutoresizingMaskIntoConstraints = false
        lbl.font = UIFont.systemFont(ofSize: 15, weight: .semibold)
        lbl.lineBreakMode = .byTruncatingTail
        lbl.textAlignment = .center
        titleLabel = lbl

        titleRow.addArrangedSubview(lock)
        titleRow.addArrangedSubview(lbl)

        let doneBtn = ExpandedHitButton(type: .system)
        doneBtn.translatesAutoresizingMaskIntoConstraints = false
        var legacyDoneCfg = UIButton.Configuration.filled()
        legacyDoneCfg.attributedTitle = AttributedString(
            "完成",
            attributes: AttributeContainer([.font: UIFont.systemFont(ofSize: 14, weight: .semibold)])
        )
        legacyDoneCfg.contentInsets = NSDirectionalEdgeInsets(top: 7, leading: 14, bottom: 7, trailing: 14)
        legacyDoneCfg.background.cornerRadius = 10
        legacyDoneCfg.baseBackgroundColor = Self.accentColor
        legacyDoneCfg.baseForegroundColor = Self.onAccentColor
        doneBtn.configuration = legacyDoneCfg
        doneBtn.addAction(
            UIAction { [weak self] _ in
                self?.onDone?()
            },
            for: .touchUpInside
        )
        doneButton = doneBtn

        let track = UIView()
        track.translatesAutoresizingMaskIntoConstraints = false
        track.backgroundColor = .clear
        blur.contentView.addSubview(track)
        progressTrackView = track

        let fill = UIView()
        fill.translatesAutoresizingMaskIntoConstraints = false
        fill.backgroundColor = Self.accentColor
        track.addSubview(fill)
        progressFillView = fill

        let progWidth = fill.widthAnchor.constraint(equalToConstant: 0)
        progressWidthConstraint = progWidth

        let divider = UIView()
        divider.translatesAutoresizingMaskIntoConstraints = false
        blur.contentView.addSubview(divider)
        legacyDividerView = divider

        row.addSubview(closeBtn)
        row.addSubview(titleRow)
        row.addSubview(doneBtn)

        closeBtn.setContentHuggingPriority(.required, for: .horizontal)
        closeBtn.setContentCompressionResistancePriority(.required, for: .horizontal)
        doneBtn.setContentHuggingPriority(.required, for: .horizontal)
        doneBtn.setContentCompressionResistancePriority(.required, for: .horizontal)

        let px = 1.0 / max(traitCollection.displayScale, 2.0)

        NSLayoutConstraint.activate([
            blur.topAnchor.constraint(equalTo: view.topAnchor),
            blur.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            blur.trailingAnchor.constraint(equalTo: view.trailingAnchor),

            tintView.topAnchor.constraint(equalTo: blur.contentView.topAnchor),
            tintView.leadingAnchor.constraint(equalTo: blur.contentView.leadingAnchor),
            tintView.trailingAnchor.constraint(equalTo: blur.contentView.trailingAnchor),
            tintView.bottomAnchor.constraint(equalTo: blur.contentView.bottomAnchor),

            row.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            row.leadingAnchor.constraint(equalTo: blur.contentView.leadingAnchor, constant: 12),
            row.trailingAnchor.constraint(equalTo: blur.contentView.trailingAnchor, constant: -12),
            row.heightAnchor.constraint(equalToConstant: 48),
            row.bottomAnchor.constraint(equalTo: blur.contentView.bottomAnchor),

            closeBtn.leadingAnchor.constraint(equalTo: row.leadingAnchor),
            closeBtn.centerYAnchor.constraint(equalTo: row.centerYAnchor),

            doneBtn.trailingAnchor.constraint(equalTo: row.trailingAnchor),
            doneBtn.centerYAnchor.constraint(equalTo: row.centerYAnchor),

            titleRow.centerXAnchor.constraint(equalTo: row.centerXAnchor),
            titleRow.centerYAnchor.constraint(equalTo: row.centerYAnchor),
            titleRow.leadingAnchor.constraint(greaterThanOrEqualTo: closeBtn.trailingAnchor, constant: 8),
            titleRow.trailingAnchor.constraint(lessThanOrEqualTo: doneBtn.leadingAnchor, constant: -8),

            track.leadingAnchor.constraint(equalTo: blur.contentView.leadingAnchor),
            track.trailingAnchor.constraint(equalTo: blur.contentView.trailingAnchor),
            track.bottomAnchor.constraint(equalTo: blur.contentView.bottomAnchor),
            track.heightAnchor.constraint(equalToConstant: 2),

            fill.leadingAnchor.constraint(equalTo: track.leadingAnchor),
            fill.topAnchor.constraint(equalTo: track.topAnchor),
            fill.bottomAnchor.constraint(equalTo: track.bottomAnchor),
            progWidth,

            divider.leadingAnchor.constraint(equalTo: blur.contentView.leadingAnchor),
            divider.trailingAnchor.constraint(equalTo: blur.contentView.trailingAnchor),
            divider.bottomAnchor.constraint(equalTo: blur.contentView.bottomAnchor),
            divider.heightAnchor.constraint(equalToConstant: px),

            webViewHostVC.view.topAnchor.constraint(equalTo: blur.bottomAnchor),
            webViewHostVC.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webViewHostVC.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webViewHostVC.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
    }

    private func refreshAppearance() {
        let reduceTransparency = UIAccessibility.isReduceTransparencyEnabled
        let resolvedCanvas = Self.canvasColor.resolvedColor(with: traitCollection)
        view.backgroundColor = resolvedCanvas
        webViewHostVC.view.backgroundColor = resolvedCanvas
        if let attachedWebView {
            attachedWebView.isOpaque = false
            attachedWebView.backgroundColor = .clear
            attachedWebView.scrollView.backgroundColor = .clear
            attachedWebView.underPageBackgroundColor = resolvedCanvas
        }
        progressFillView?.backgroundColor = Self.accentColor
        lockIconView?.tintColor = Self.fgMutedColor
        titleLabel?.textColor = Self.fgColor

        if #available(iOS 26.0, *) {
            if let gradient = fadeGradientLayer {
                gradient.colors = [
                    resolvedCanvas.withAlphaComponent(0.72).cgColor,
                    resolvedCanvas.withAlphaComponent(0.0).cgColor,
                ]
            }
            let borderPx = 1.0 / max(traitCollection.displayScale, 2.0)
            let resolvedBorder = Self.hairlineColor.resolvedColor(with: traitCollection).cgColor

            if reduceTransparency {
                closeGlassView?.effect = nil
                closeGlassView?.contentView.backgroundColor = Self.surfaceColor
                closeGlassView?.layer.borderWidth = borderPx
                closeGlassView?.layer.borderColor = resolvedBorder
                closeGlassView?.clipsToBounds = true
                closeGlassView?.layer.cornerRadius = 19

                titleGlassView?.effect = nil
                titleGlassView?.contentView.backgroundColor = Self.surfaceColor
                titleGlassView?.layer.borderWidth = borderPx
                titleGlassView?.layer.borderColor = resolvedBorder
                titleGlassView?.clipsToBounds = true
                titleGlassView?.layer.cornerRadius = 19

                doneGlassView?.effect = nil
                doneGlassView?.contentView.backgroundColor = Self.accentColor
                doneGlassView?.layer.borderWidth = 0
                doneGlassView?.clipsToBounds = true
                doneGlassView?.layer.cornerRadius = 19
            } else {
                let closeEffect = UIGlassEffect(style: .regular)
                closeEffect.isInteractive = true
                closeEffect.tintColor = Self.neutralGlassTint.resolvedColor(with: traitCollection)
                closeGlassView?.effect = closeEffect
                closeGlassView?.contentView.backgroundColor = .clear
                closeGlassView?.layer.borderWidth = 0
                closeGlassView?.clipsToBounds = false

                let titleEffect = UIGlassEffect(style: .regular)
                titleEffect.tintColor = Self.neutralGlassTint.resolvedColor(with: traitCollection)
                titleGlassView?.effect = titleEffect
                titleGlassView?.contentView.backgroundColor = .clear
                titleGlassView?.layer.borderWidth = 0
                titleGlassView?.clipsToBounds = false

                let doneEffect = UIGlassEffect(style: .regular)
                doneEffect.isInteractive = true
                doneEffect.tintColor = Self.accentGlassTint.resolvedColor(with: traitCollection)
                doneGlassView?.effect = doneEffect
                doneGlassView?.contentView.backgroundColor = .clear
                doneGlassView?.layer.borderWidth = 0
                doneGlassView?.clipsToBounds = false
            }

            if var cfg = closeButton?.configuration {
                cfg.baseForegroundColor = Self.fgColor
                closeButton?.configuration = cfg
            }
            if var cfg = doneButton?.configuration {
                cfg.baseForegroundColor = Self.onAccentColor
                doneButton?.configuration = cfg
            }
        } else {
            if reduceTransparency {
                legacyHeaderBlurView?.effect = nil
                legacyHeaderTintView?.backgroundColor = Self.surfaceColor
            } else {
                legacyHeaderBlurView?.effect = UIBlurEffect(style: .systemUltraThinMaterial)
                legacyHeaderTintView?.backgroundColor = Self.legacyHeaderTint
            }
            legacyDividerView?.backgroundColor = Self.hairlineColor
            if var cfg = closeButton?.configuration {
                cfg.baseForegroundColor = Self.fgColor
                closeButton?.configuration = cfg
            }
            if var cfg = doneButton?.configuration {
                cfg.baseBackgroundColor = Self.accentColor
                cfg.baseForegroundColor = Self.onAccentColor
                doneButton?.configuration = cfg
            }
        }
    }

    private func updateWebViewScrollInsets() {
        guard #available(iOS 26.0, *), let webView = attachedWebView else { return }
        let topChromeInset = max(view.safeAreaInsets.top + 56, (glassContainerView?.frame.maxY ?? 0) + 4)
        let targetInset = UIEdgeInsets(top: topChromeInset, left: 0, bottom: 0, right: 0)
        if webView.scrollView.contentInset != targetInset {
            let wasNearTop = webView.scrollView.contentOffset.y <= -webView.scrollView.contentInset.top + 1
            webView.scrollView.contentInset = targetInset
            webView.scrollView.verticalScrollIndicatorInsets = targetInset
            if wasNearTop {
                webView.scrollView.contentOffset = CGPoint(x: webView.scrollView.contentOffset.x, y: -topChromeInset)
            }
        }
    }

    private func updateTitleUI() {
        titleLabel?.text = currentTitle
        lockIconView?.isHidden = !isSecurePage
    }

    private func updateProgressUI() {
        guard let track = progressTrackView, let widthConstraint = progressWidthConstraint else { return }
        let clamped = max(0, min(1, currentProgress))
        let shouldShow = clamped > 0.01 && clamped < 0.995
        progressFillView?.alpha = shouldShow ? 1.0 : 0.0
        widthConstraint.constant = track.bounds.width * CGFloat(shouldShow ? clamped : 0)
    }

    private final class ExpandedHitButton: UIButton {
        override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
            let expandedBounds = bounds.insetBy(dx: -4, dy: -6)
            return expandedBounds.contains(point)
        }
    }
}
