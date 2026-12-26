import SwiftUI

// MARK: - Toast Models

public enum ToastTone: Sendable, Equatable {
    case success
    case info
    case warning
    case error

    var color: Color {
        switch self {
        case .success: return SeeCueColor.success
        case .info: return SeeCueColor.info
        case .warning: return SeeCueColor.warning
        case .error: return SeeCueColor.danger
        }
    }

    var softBackground: Color {
        switch self {
        case .success: return SeeCueColor.successSoft
        case .info: return SeeCueColor.infoSoft
        case .warning: return SeeCueColor.warningSoft
        case .error: return SeeCueColor.dangerSoft
        }
    }

    var borderColor: Color {
        switch self {
        case .success: return SeeCueColor.successBorder
        case .info: return SeeCueColor.infoBorder
        case .warning: return SeeCueColor.warningBorder
        case .error: return SeeCueColor.dangerBorder
        }
    }

    var defaultSymbol: String {
        switch self {
        case .success: return "checkmark.circle.fill"
        case .info: return "info.circle.fill"
        case .warning: return "exclamationmark.triangle.fill"
        case .error: return "xmark.circle.fill"
        }
    }
}

public struct GlassToastMessage: Identifiable, Equatable, Sendable {
    public let id: UUID
    public var text: String
    public var tone: ToastTone
    public var undoTitle: String?

    public init(
        id: UUID = UUID(),
        text: String,
        tone: ToastTone = .info,
        undoTitle: String? = nil
    ) {
        self.id = id
        self.text = text
        self.tone = tone
        self.undoTitle = undoTitle
    }
}

// MARK: - GlassToastOverlay

/// OS 26 原生 Liquid Glass 顶部悬浮胶囊 HUD，支持「撤销」与轻扫关闭。
public struct GlassToastOverlay: View {
    public let toast: GlassToastMessage?
    public let onDismiss: () -> Void
    public let onUndo: (() -> Void)?

    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public init(
        toast: GlassToastMessage?,
        onDismiss: @escaping () -> Void,
        onUndo: (() -> Void)? = nil
    ) {
        self.toast = toast
        self.onDismiss = onDismiss
        self.onUndo = onUndo
    }

    public var body: some View {
        VStack {
            if let toast {
                toastCapsule(toast)
                    .padding(.top, 10)
                    .padding(.horizontal, 16)
                    .transition(SeeCueMotion.slideEdge(.top, reduceMotion: reduceMotion))
                    .gesture(
                        DragGesture(minimumDistance: 12)
                            .onEnded { value in
                                if value.translation.height < -14 {
                                    onDismiss()
                                }
                            }
                    )
                    .onTapGesture {
                        if toast.undoTitle == nil {
                            onDismiss()
                        }
                    }
            }
            Spacer(minLength: 0)
        }
        .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.26), value: toast?.id)
        .allowsHitTesting(toast != nil)
    }

    @ViewBuilder
    private func toastCapsule(_ toast: GlassToastMessage) -> some View {
        let content = HStack(spacing: 9) {
            Image(systemName: toast.tone.defaultSymbol)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(toast.tone.color)

            Text(toast.text)
                .font(.subheadline)
                .foregroundStyle(SeeCueColor.fg)
                .lineLimit(2)

            if let undoTitle = toast.undoTitle, let onUndo {
                HairlineDivider(axis: .vertical)
                    .frame(height: 14)

                Button {
                    PlatformHaptics.selection()
                    onUndo()
                } label: {
                    Text(undoTitle)
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(SeeCueColor.accentFg)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 9)

        if reduceTransparency {
            content
                .background(SeeCueColor.surface, in: Capsule())
                .overlay(
                    Capsule()
                        .strokeBorder(SeeCueColor.lineStrong, lineWidth: 1)
                )
        } else {
            content
                .glassEffect(.regular, in: .capsule)
        }
    }
}

// MARK: - ContactAvatarView

/// 确定性配色的联系人首字圆形头像。
public struct ContactAvatarView: View {
    public let nickname: String
    public let contactId: String
    public let size: CGFloat

    public init(nickname: String, contactId: String, size: CGFloat = 38) {
        self.nickname = nickname
        self.contactId = contactId
        self.size = size
    }

    public var body: some View {
        let palette = SeeCueColor.avatarPalette(for: contactId)
        let initial: String = {
            let trimmed = nickname.trimmingCharacters(in: .whitespacesAndNewlines)
            guard let first = trimmed.first else { return "TA" }
            return String(first).uppercased()
        }()

        Text(initial)
            .font(.system(size: max(10, size * 0.40), weight: .medium, design: .rounded))
            .foregroundStyle(palette.foreground)
            .frame(width: size, height: size)
            .background(palette.background, in: Circle())
            .accessibilityHidden(true)
    }
}

// MARK: - WarmTagPill

/// 克制的暖色状态/标签胶囊。
public struct WarmTagPill: View {
    public let text: String
    public let tone: ToastTone?
    public let systemImage: String?

    public init(
        text: String,
        tone: ToastTone? = nil,
        systemImage: String? = nil
    ) {
        self.text = text
        self.tone = tone
        self.systemImage = systemImage
    }

    public var body: some View {
        let fgColor = tone?.color ?? SeeCueColor.fgSecondary
        let bgColor = tone?.softBackground ?? SeeCueColor.surface2
        let borderColor = tone?.borderColor ?? SeeCueColor.line

        HStack(spacing: 4) {
            if let systemImage {
                Image(systemName: systemImage)
                    .font(.system(size: 11, weight: .medium))
            }
            Text(text)
                .font(.caption)
                .monospacedDigit()
        }
        .foregroundStyle(fgColor)
        .padding(.horizontal, 9)
        .padding(.vertical, 4)
        .background(bgColor, in: Capsule())
        .overlay(
            Capsule()
                .strokeBorder(borderColor, lineWidth: 1)
        )
    }
}

// MARK: - HairlineDivider

/// 1px 低透明度极细分割线。
public struct HairlineDivider: View {
    public let axis: Axis

    public init(axis: Axis = .horizontal) {
        self.axis = axis
    }

    public var body: some View {
        if axis == .horizontal {
            Rectangle()
                .fill(SeeCueColor.line)
                .frame(height: 1)
                .accessibilityHidden(true)
        } else {
            Rectangle()
                .fill(SeeCueColor.line)
                .frame(width: 1)
                .accessibilityHidden(true)
        }
    }
}
