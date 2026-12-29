import SwiftUI

#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

/// SeeCue 暖纸白 / 暖炭黑双端自适应语义色板。
public enum SeeCueColor {
    // MARK: - Surfaces
    /// 主画布底色：Light `#FAF8F5` / Dark `#161412`
    public static let canvas = adaptive(light: 0xFAF8F5, dark: 0x161412)
    /// 次级表面底色：Light `#F3EFE9` / Dark `#1D1A17`
    public static let surface = adaptive(light: 0xF3EFE9, dark: 0x1D1A17)
    /// 柔和嵌套表面：Light `#EAE4DC` / Dark `#26221E`
    public static let surface2 = adaptive(light: 0xEAE4DC, dark: 0x26221E)
    /// 抬升暖纸表面（唯一输入盒/浮层卡片）：Light `#FFFFFF` / Dark `#211D1A`
    public static let elevated = adaptive(light: 0xFFFFFF, dark: 0x211D1A)

    // MARK: - Hairlines
    /// 极细分割线：Light `#2A231C@8%` / Dark `#FAF5EE@8%`
    public static let line = adaptive(light: 0x2A231C, lightAlpha: 0.08, dark: 0xFAF5EE, darkAlpha: 0.08)
    /// 强化描边：Light `#2A231C@15%` / Dark `#FAF5EE@15%`
    public static let lineStrong = adaptive(light: 0x2A231C, lightAlpha: 0.15, dark: 0xFAF5EE, darkAlpha: 0.15)

    // MARK: - Foreground Text
    /// 主文字：Light `#1F1B18` / Dark `#F3EFEA`
    public static let fg = adaptive(light: 0x1F1B18, dark: 0xF3EFEA)
    /// 次主文字：Light `#4A433C` / Dark `#D4CCC3`
    public static let fgSecondary = adaptive(light: 0x4A433C, dark: 0xD4CCC3)
    /// 辅助文字：Light `#5C544C` / Dark `#A79E94`
    public static let fgMuted = adaptive(light: 0x5C544C, dark: 0xA79E94)
    /// 弱提示文字：Light `#71685F` / Dark `#8E857B`
    public static let fgSubtle = adaptive(light: 0x71685F, dark: 0x8E857B)

    // MARK: - Brand Accent (陶土琥珀)
    /// 主强调色：Light `#B85032` / Dark `#DF7B5B`
    public static let accent = adaptive(light: 0xB85032, dark: 0xDF7B5B)
    /// 文字态强调色：Light `#A6462A` / Dark `#E5896B`
    public static let accentFg = adaptive(light: 0xA6462A, dark: 0xE5896B)
    /// 强调色上的前景色：Light `#FDFBF9` / Dark `#181310`
    public static let onAccent = adaptive(light: 0xFDFBF9, dark: 0x181310)
    /// 柔和强调底色：Light `#B85032@10%` / Dark `#DF7B5B@14%`
    public static let accentSoft = adaptive(light: 0xB85032, lightAlpha: 0.10, dark: 0xDF7B5B, darkAlpha: 0.14)
    /// 强调边框：Light `#B85032@25%` / Dark `#DF7B5B@28%`
    public static let accentBorder = adaptive(light: 0xB85032, lightAlpha: 0.25, dark: 0xDF7B5B, darkAlpha: 0.28)

    // MARK: - Liquid Glass Tint & Bubbles
    /// 液态玻璃微弱暖色染色：Light `#F3EFE9@22%` / Dark `#1D1A17@28%`
    public static let glassTint = adaptive(light: 0xF3EFE9, lightAlpha: 0.22, dark: 0x1D1A17, darkAlpha: 0.28)
    /// 右侧提词/我方回复气泡底色：Light `#FFFFFF` / Dark `#26211D`
    public static let bubbleCueBg = adaptive(light: 0xFFFFFF, dark: 0x26211D)
    /// 左侧对方模拟反应气泡底色：Light `#EFEAE3` / Dark `#1F1B18`
    public static let bubbleOtherBg = adaptive(light: 0xEFEAE3, dark: 0x1F1B18)
    /// 问问 SeeCue 用户消息气泡：Light `#F3EFE9` / Dark `#26221E`
    public static let bubbleUserBg = adaptive(light: 0xF3EFE9, dark: 0x26221E)

    // MARK: - Semantic Status
    /// 成功态：Light `#2B6B4F` / Dark `#6FC29A`
    public static let success = adaptive(light: 0x2B6B4F, dark: 0x6FC29A)
    public static let successSoft = adaptive(light: 0x2B6B4F, lightAlpha: 0.10, dark: 0x6FC29A, darkAlpha: 0.14)
    public static let successBorder = adaptive(light: 0x2B6B4F, lightAlpha: 0.26, dark: 0x6FC29A, darkAlpha: 0.30)

    /// 警告态：Light `#B87A14` / Dark `#E6B95E`
    public static let warning = adaptive(light: 0xB87A14, dark: 0xE6B95E)
    public static let warningSoft = adaptive(light: 0xB87A14, lightAlpha: 0.10, dark: 0xE6B95E, darkAlpha: 0.14)
    public static let warningBorder = adaptive(light: 0xB87A14, lightAlpha: 0.28, dark: 0xE6B95E, darkAlpha: 0.30)

    /// 危险态：Light `#B5304A` / Dark `#EE7F93`
    public static let danger = adaptive(light: 0xB5304A, dark: 0xEE7F93)
    public static let dangerSoft = adaptive(light: 0xB5304A, lightAlpha: 0.08, dark: 0xEE7F93, darkAlpha: 0.13)
    public static let dangerBorder = adaptive(light: 0xB5304A, lightAlpha: 0.24, dark: 0xEE7F93, darkAlpha: 0.28)

    /// 信息态：Light `#4B637A` / Dark `#8FAAC4`
    public static let info = adaptive(light: 0x4B637A, dark: 0x8FAAC4)
    public static let infoSoft = adaptive(light: 0x4B637A, lightAlpha: 0.10, dark: 0x8FAAC4, darkAlpha: 0.14)
    public static let infoBorder = adaptive(light: 0x4B637A, lightAlpha: 0.24, dark: 0x8FAAC4, darkAlpha: 0.28)

    /// 暖沙棕（低饱和中性语义色）：Light `#7A5448` / Dark `#C69C8E`
    public static let sand = adaptive(light: 0x7A5448, dark: 0xC69C8E)
    public static let sandSoft = adaptive(light: 0x7A5448, lightAlpha: 0.13, dark: 0xC69C8E, darkAlpha: 0.16)

    // MARK: - Brand Mascot (SeeCue Cat)
    static let catFur = adaptive(light: 0x1F1B18, dark: 0x0D0B0A)
    static let catFurDeep = adaptive(light: 0x171412, dark: 0x0A0807)
    static let catOutline = adaptive(light: 0x1F1B18, lightAlpha: 0.0, dark: 0xFAF5EE, darkAlpha: 0.20)
    static let catWhisker = adaptive(light: 0x2A231C, lightAlpha: 0.34, dark: 0xFAF5EE, darkAlpha: 0.36)
    static let catWink = adaptive(light: 0xFAF5EE, lightAlpha: 0.90, dark: 0xFAF5EE, darkAlpha: 0.92)
    static let catCrease = adaptive(light: 0xFAF5EE, lightAlpha: 0.18, dark: 0xFAF5EE, darkAlpha: 0.22)
    static let catNoteBg = adaptive(light: 0xFAF8F5, dark: 0x2A2521)
    static let catNoteBorder = adaptive(light: 0x2A231C, lightAlpha: 0.18, dark: 0xFAF5EE, darkAlpha: 0.22)
    static let catNoteLine = adaptive(light: 0x2A231C, lightAlpha: 0.20, dark: 0xFAF5EE, darkAlpha: 0.24)
    static let catDotMuted = adaptive(light: 0x5C544C, lightAlpha: 0.35, dark: 0xA79E94, darkAlpha: 0.40)

    // MARK: - Deterministic Contact Avatar Palettes
    private static let avatarPalettes: [(background: Color, foreground: Color)] = [
        (
            background: adaptive(light: 0xB85032, lightAlpha: 0.14, dark: 0xDF7B5B, darkAlpha: 0.18),
            foreground: adaptive(light: 0x8F3A21, dark: 0xF0A48A)
        ),
        (
            background: adaptive(light: 0x4B637A, lightAlpha: 0.14, dark: 0x8FAAC4, darkAlpha: 0.18),
            foreground: adaptive(light: 0x364A5E, dark: 0xAFC6DC)
        ),
        (
            background: adaptive(light: 0x2B6B4F, lightAlpha: 0.14, dark: 0x6FC29A, darkAlpha: 0.18),
            foreground: adaptive(light: 0x1E513B, dark: 0x96D7B8)
        ),
        (
            background: adaptive(light: 0x96620C, lightAlpha: 0.14, dark: 0xE6B95E, darkAlpha: 0.18),
            foreground: adaptive(light: 0x734A08, dark: 0xEECF88)
        ),
        (
            background: adaptive(light: 0x7A5448, lightAlpha: 0.14, dark: 0xC69C8E, darkAlpha: 0.18),
            foreground: adaptive(light: 0x5D3F35, dark: 0xDFBEB2)
        ),
    ]

    /// 基于联系人 ID 生成确定性的 5 组温润头像配色。
    public static func avatarPalette(for id: String) -> (background: Color, foreground: Color) {
        var hash: UInt32 = 0
        for scalar in id.unicodeScalars {
            hash = hash &* 31 &+ scalar.value
        }
        let idx = Int(hash) % avatarPalettes.count
        return avatarPalettes[idx]
    }

    // MARK: - Adaptive Color Builder
    private static func adaptive(
        light: UInt32,
        lightAlpha: CGFloat = 1.0,
        dark: UInt32,
        darkAlpha: CGFloat = 1.0
    ) -> Color {
        #if os(iOS)
        return Color(
            uiColor: UIColor { traits in
                if traits.userInterfaceStyle == .dark {
                    return uiColor(hex: dark, alpha: darkAlpha)
                }
                return uiColor(hex: light, alpha: lightAlpha)
            }
        )
        #elseif os(macOS)
        return Color(
            nsColor: NSColor(name: nil) { appearance in
                let match = appearance.bestMatch(from: [.darkAqua, .aqua])
                if match == .darkAqua {
                    return nsColor(hex: dark, alpha: darkAlpha)
                }
                return nsColor(hex: light, alpha: lightAlpha)
            }
        )
        #else
        return Color(
            red: Double((light >> 16) & 0xFF) / 255.0,
            green: Double((light >> 8) & 0xFF) / 255.0,
            blue: Double(light & 0xFF) / 255.0,
            opacity: Double(lightAlpha)
        )
        #endif
    }

    #if os(iOS)
    private static func uiColor(hex: UInt32, alpha: CGFloat) -> UIColor {
        UIColor(
            red: CGFloat((hex >> 16) & 0xFF) / 255.0,
            green: CGFloat((hex >> 8) & 0xFF) / 255.0,
            blue: CGFloat(hex & 0xFF) / 255.0,
            alpha: alpha
        )
    }
    #elseif os(macOS)
    private static func nsColor(hex: UInt32, alpha: CGFloat) -> NSColor {
        NSColor(
            srgbRed: CGFloat((hex >> 16) & 0xFF) / 255.0,
            green: CGFloat((hex >> 8) & 0xFF) / 255.0,
            blue: CGFloat(hex & 0xFF) / 255.0,
            alpha: alpha
        )
    }
    #endif
}

// MARK: - Unified Motion Tokens

/// SeeCue 全局克制动效规范，统一响应系统的「减弱动态效果」偏好。
public enum SeeCueMotion {
    public static func snappy(_ reduceMotion: Bool, duration: Double = 0.25) -> Animation {
        reduceMotion ? .easeInOut(duration: 0.14) : .snappy(duration: duration)
    }

    public static func swapTransition(_ reduceMotion: Bool) -> AnyTransition {
        reduceMotion ? .opacity : AnyTransition(.blurReplace)
    }

    public static func slideEdge(_ edge: Edge, reduceMotion: Bool) -> AnyTransition {
        reduceMotion ? .opacity : .move(edge: edge).combined(with: .opacity)
    }
}

// MARK: - Spacing Tokens

/// SeeCue 统一间距尺度（与既有视图字面量对齐）。
public enum SeeCueSpace {
    public static let xxs: CGFloat = 4
    public static let xs: CGFloat = 6
    public static let sm: CGFloat = 8
    public static let md: CGFloat = 12
    public static let lg: CGFloat = 16
    public static let xl: CGFloat = 20
    public static let xxl: CGFloat = 24
    public static let messageGap: CGFloat = 28
}

// MARK: - Corner Radius Tokens

/// SeeCue 统一圆角尺度（continuous）。
public enum SeeCueRadius {
    public static let row: CGFloat = 8
    public static let field: CGFloat = 10
    public static let thumb: CGFloat = 12
    public static let card: CGFloat = 16
    public static let composer: CGFloat = 20
    public static let bubble: CGFloat = 16
    public static let bubbleTail: CGFloat = 4
}

// MARK: - Layout Tokens

/// SeeCue 统一排版与容器宽度常量。
public enum SeeCueLayout {
    public static let readableWidth: CGFloat = 740
    public static let bubbleMaxFraction: CGFloat = 0.85
    public static let bubbleMaxWidthMac: CGFloat = 560
    public static let replyBubbleMaxWidth: CGFloat = 420
    public static let artifactBarHeight: CGFloat = 40
}

// MARK: - Shared View Modifiers

public extension View {
    /// 替换默认冷灰系统分组底色，统一铺设暖纸画布，并支持交互式下滑收起键盘。
    func warmPaperCanvas() -> some View {
        self
            .scrollContentBackground(.hidden)
            .scrollDismissesKeyboard(.interactively)
            .background(SeeCueColor.canvas)
    }

    /// 跨平台安全的内联导航标题模式。
    func inlineNavigationTitle() -> some View {
        #if os(iOS)
        self.navigationBarTitleDisplayMode(.inline)
        #else
        self
        #endif
    }
}
