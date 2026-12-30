import SwiftUI

/// 全端统一的 AI 生成内容显著标识（低饱和、无彩色胶囊底色，克制不刷屏）。
public struct AIDisclosureNote: View {
    public enum Variant: Sendable {
        /// 通用 AI 回复 / 军师建议标识
        case standard
        /// 画像 / 印象 / 社媒整理标识
        case profile
        /// 紧凑行内标识（仅「AI 生成」）
        case inline

        var text: String {
            switch self {
            case .standard:
                return "内容由 AI 生成，仅供参考，不构成心理、医疗或法律建议"
            case .profile:
                return "以上内容由 AI 结合公开信息整理，仅供参考，请结合真实相处核对"
            case .inline:
                return "AI 生成"
            }
        }
    }

    public let variant: Variant

    public init(_ variant: Variant = .standard) {
        self.variant = variant
    }

    public var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Image(systemName: "sparkles")
                .font(.system(size: 10, weight: .regular))
            Text(variant.text)
                .font(.caption2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(SeeCueColor.fgSubtle)
        .accessibilityElement(children: .combine)
    }
}
