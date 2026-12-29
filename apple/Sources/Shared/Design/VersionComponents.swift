import SwiftUI

// MARK: - Copyable Version Badge (About Page)

/// 关于页标题旁的可点击复制版本胶囊（主版本 + 构建号，点击原地切为“已复制”）。
public struct CopyableVersionBadge: View {
    public let info: AppVersionInfo

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var didCopy = false
    @State private var resetTask: Task<Void, Never>?

    public init(info: AppVersionInfo = .current) {
        self.info = info
    }

    private var accessibilityText: String {
        if let build = info.buildNumber {
            return "SeeCue 版本 \(info.marketingVersion)，第 \(build) 次构建，点击复制版本信息"
        }
        return "SeeCue 版本 \(info.marketingVersion)，点击复制版本信息"
    }

    public var body: some View {
        Button {
            copyVersion()
        } label: {
            Group {
                if didCopy {
                    HStack(spacing: 4) {
                        Image(systemName: "checkmark")
                            .font(.caption.weight(.semibold))
                        Text("已复制")
                            .font(.caption.weight(.medium))
                    }
                    .foregroundStyle(SeeCueColor.success)
                } else {
                    HStack(spacing: 4) {
                        Text("v\(info.marketingVersion)")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(SeeCueColor.accentFg)
                        if let build = info.buildNumber {
                            Text("·")
                                .font(.caption)
                                .foregroundStyle(SeeCueColor.accentFg.opacity(0.45))
                            Text("Build \(build)")
                                .font(.caption.weight(.regular))
                                .foregroundStyle(SeeCueColor.accentFg.opacity(0.78))
                        }
                    }
                    .monospacedDigit()
                }
            }
            .lineLimit(1)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(didCopy ? SeeCueColor.successSoft : SeeCueColor.accentSoft, in: Capsule())
            .overlay(
                Capsule()
                    .strokeBorder(didCopy ? SeeCueColor.successBorder : SeeCueColor.accentBorder, lineWidth: 0.8)
            )
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(accessibilityText)
        .accessibilityValue(didCopy ? "已复制" : "")
        .help("点击复制版本信息")
        .onDisappear {
            resetTask?.cancel()
            resetTask = nil
        }
    }

    private func copyVersion() {
        PlatformClipboard.copyText(info.clipboardSummary)
        PlatformHaptics.selection()
        resetTask?.cancel()
        withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.2)) {
            didCopy = true
        }
        resetTask = Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(1800))
            guard !Task.isCancelled else { return }
            withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.2)) {
                didCopy = false
            }
            resetTask = nil
        }
    }
}

// MARK: - Copyable Version Footer (Settings Home / Storage Page)

/// 设置首页与存储页底部的轻量无边框版本行（点击原地切为“已复制”）。
public struct CopyableVersionFooter: View {
    public let info: AppVersionInfo
    public let alignment: Alignment

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var didCopy = false
    @State private var resetTask: Task<Void, Never>?

    public init(info: AppVersionInfo = .current, alignment: Alignment = .leading) {
        self.info = info
        self.alignment = alignment
    }

    private var accessibilityText: String {
        if let build = info.buildNumber {
            return "SeeCue 版本 \(info.marketingVersion)，第 \(build) 次构建，点击复制版本信息"
        }
        return "SeeCue 版本 \(info.marketingVersion)，点击复制版本信息"
    }

    public var body: some View {
        Button {
            copyVersion()
        } label: {
            Group {
                if didCopy {
                    HStack(spacing: 4) {
                        Image(systemName: "checkmark")
                            .font(.caption2.weight(.semibold))
                        Text("已复制")
                            .font(.caption2.weight(.medium))
                    }
                    .foregroundStyle(SeeCueColor.success)
                } else {
                    HStack(spacing: 0) {
                        Text("SeeCue v\(info.marketingVersion)")
                            .foregroundStyle(SeeCueColor.fgMuted)
                        if let build = info.buildNumber {
                            Text(" · Build \(build)")
                                .foregroundStyle(SeeCueColor.fgSubtle)
                        }
                    }
                    .font(.caption2.monospacedDigit())
                }
            }
            .padding(.vertical, 4)
            .frame(maxWidth: .infinity, alignment: alignment)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(accessibilityText)
        .accessibilityValue(didCopy ? "已复制" : "")
        .help("点击复制版本信息")
        .onDisappear {
            resetTask?.cancel()
            resetTask = nil
        }
    }

    private func copyVersion() {
        PlatformClipboard.copyText(info.clipboardSummary)
        PlatformHaptics.selection()
        resetTask?.cancel()
        withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.2)) {
            didCopy = true
        }
        resetTask = Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(1800))
            guard !Task.isCancelled else { return }
            withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.2)) {
                didCopy = false
            }
            resetTask = nil
        }
    }
}
