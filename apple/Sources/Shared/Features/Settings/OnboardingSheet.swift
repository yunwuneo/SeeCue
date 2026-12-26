import SwiftUI

// MARK: - Onboarding Sheet (4-Page Native Paged Sheet)

public struct OnboardingSheet: View {
    @Bindable var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    struct PageItem: Identifiable {
        let id: Int
        let mood: SeeCueCatMood
        let badge: String
        let title: String
        let subtitle: String
        let icon: String
    }

    private let pages: [PageItem] = [
        PageItem(
            id: 0,
            mood: .idle,
            badge: "闪回提词",
            title: "贴进来，3 秒读懂潜台词",
            subtitle: "直接粘贴聊天文字或微信截图，马上看到 TA 的语气温度，并拿到 3 档贴合你口吻的回复。",
            icon: "ear"
        ),
        PageItem(
            id: 1,
            mood: .observing,
            badge: "TA 的档案",
            title: "分清猜想与已实锤印象",
            subtitle: "读 TA 主页得来的内容先标为「待验证」，聊天核对后右滑实锤、左滑推翻，越聊越准。",
            icon: "checkmark.seal"
        ),
        PageItem(
            id: 2,
            mood: .thinking,
            badge: "学习我的风格",
            title: "让每句建议都像你本人",
            subtitle: "贴几段旧聊天或截图，勾选合入你的口头禅和好句子，告别生硬的 AI 腔。",
            icon: "sparkles"
        ),
        PageItem(
            id: 3,
            mood: .idle,
            badge: "纯本地私密",
            title: "记录只留在你自己的设备",
            subtitle: "没有云端账号，AI 钥匙保存在系统钥匙串。填好一把 DeepSeek 钥匙就能立刻开始。",
            icon: "lock.shield"
        ),
    ]

    @State private var currentPage = 0

    public init(store: AppStore) {
        self.store = store
    }

    public var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                #if os(iOS)
                TabView(selection: $currentPage) {
                    ForEach(pages) { page in
                        pageContent(page)
                            .tag(page.id)
                    }
                }
                .tabViewStyle(.page(indexDisplayMode: .always))
                #else
                pageContent(pages[currentPage])
                    .id(currentPage)
                    .transition(SeeCueMotion.swapTransition(reduceMotion))
                    .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.26), value: currentPage)

                HStack(spacing: 8) {
                    ForEach(pages) { page in
                        Circle()
                            .fill(page.id == currentPage ? SeeCueColor.accent : SeeCueColor.lineStrong)
                            .frame(width: 7, height: 7)
                    }
                }
                .padding(.bottom, 16)
                #endif

                HStack(spacing: 12) {
                    if currentPage > 0 {
                        Button("上一页") {
                            withAnimation(.snappy(duration: 0.24)) {
                                currentPage -= 1
                            }
                        }
                        .buttonStyle(.glass)
                    }

                    Spacer()

                    if currentPage < pages.count - 1 {
                        Button("下一步") {
                            withAnimation(.snappy(duration: 0.24)) {
                                currentPage += 1
                            }
                        }
                        .buttonStyle(.glassProminent)
                    } else {
                        Button(store.needsAIKey ? "去填 AI 钥匙" : "开始使用") {
                            if store.needsAIKey {
                                store.openQuickKeyAfterOnboardingDismiss = true
                            }
                            dismiss()
                        }
                        .buttonStyle(.glassProminent)
                    }
                }
                .padding(.horizontal, 24)
                .padding(.bottom, 22)
            }
            .background(SeeCueColor.canvas)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("跳过") { dismiss() }
                }
            }
        }
        #if os(iOS)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 520, height: 480)
        #endif
    }

    private func pageContent(_ page: PageItem) -> some View {
        VStack(spacing: 18) {
            Spacer()

            ZStack {
                Circle()
                    .fill(SeeCueColor.accentSoft)
                    .frame(width: 120, height: 120)
                SeeCueCatHeadView(mood: page.mood, size: 78)
            }

            HStack(spacing: 5) {
                Image(systemName: page.icon)
                    .font(.caption2.weight(.semibold))
                Text(page.badge)
                    .font(.caption.weight(.semibold))
            }
            .foregroundStyle(SeeCueColor.accentFg)
            .padding(.horizontal, 12)
            .padding(.vertical, 5)
            .background(SeeCueColor.accentSoft, in: Capsule())

            Text(page.title)
                .font(.title2.weight(.bold))
                .foregroundStyle(SeeCueColor.fg)
                .multilineTextAlignment(.center)

            Text(page.subtitle)
                .font(.subheadline)
                .foregroundStyle(SeeCueColor.fgMuted)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 28)

            Spacer()
        }
        .padding(.horizontal, 16)
    }
}
