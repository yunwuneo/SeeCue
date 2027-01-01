import Observation
import SwiftUI

@Observable
@MainActor
final class DesktopPetBadgeInteraction {
    var isPressed = false
    var isDragging = false
}

/// 蹲在桌面上的 SeeCue 雕塑感黑猫桌宠。
/// - 待机态自带丝滑低功耗微动作剧场：柔和呼吸、单/双眨眼、好奇偷看屏幕、摇尾抖耳、抬爪蹭脸理毛、伸懒腰打小哈欠、小打盹惊醒。
/// - 通过 `Animatable` 插值驱动动作，静止间隔零 GPU 唤醒，尊重「减弱动态效果」。
struct DesktopPetOrbView: View {
    let controller: DesktopPetController
    let interaction: DesktopPetBadgeInteraction
    let onSummon: () -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorScheme) private var colorScheme

    @State private var isHovered = false
    @State private var pose = CatIdlePose()
    @State private var breathIn = false
    @State private var happyEyes = false
    @State private var alertPerk = false

    private var effectiveMood: SeeCueCatMood {
        controller.catMood
    }

    private var isThinkingBadge: Bool {
        effectiveMood == .thinking && !controller.isPopoverOpen
    }

    private var shouldRunIdleLife: Bool {
        controller.isPetVisible
            && effectiveMood == .idle
            && !reduceMotion
            && !isHovered
            && !interaction.isDragging
            && !interaction.isPressed
    }

    private var showsCueNote: Bool {
        effectiveMood == .observing || (isHovered && effectiveMood == .idle && !interaction.isDragging)
    }

    private var isWinking: Bool {
        !reduceMotion && isHovered && effectiveMood == .idle && !interaction.isDragging && !interaction.isPressed
    }

    private var activePose: CatIdlePose {
        if reduceMotion { return CatIdlePose() }
        if isHovered || interaction.isDragging || effectiveMood != .idle {
            return CatIdlePose(
                blink: 0,
                gazeX: effectiveMood == .thinking ? 1.4 : 0,
                gazeY: effectiveMood == .observing ? 1.1 : 0,
                headTilt: effectiveMood == .thinking ? 4.5 : (isHovered ? -4.5 : (effectiveMood == .observing ? -2.0 : 0)),
                headNodY: 0,
                tailDegrees: isHovered ? 11.0 : (effectiveMood == .observing ? 6.0 : 0),
                earTwitch: 0,
                pawLift: 0,
                yawn: 0,
                breath: 0
            )
        }
        return pose
    }

    var body: some View {
        let liftScale: CGFloat = reduceMotion ? 1.0
            : interaction.isDragging ? 1.05
            : interaction.isPressed ? 0.94
            : (isHovered ? 1.03 : 1.0)

        let bodyOffsetY: CGFloat = reduceMotion ? 0
            : interaction.isDragging ? -4
            : interaction.isPressed ? 1.5
            : (isHovered ? -1.5 : 0)

        let bodyTilt: Double = reduceMotion ? 0
            : interaction.isDragging ? -4.5
            : (isHovered ? -1.5 : 0)

        ZStack(alignment: .top) {
            if isThinkingBadge {
                SeeCueDotsView(active: !reduceMotion, dotSize: 4.5)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 4)
                    .background {
                        if reduceTransparency {
                            Capsule().fill(SeeCueColor.elevated)
                        } else {
                            Capsule().fill(.ultraThinMaterial)
                        }
                    }
                    .overlay {
                        Capsule().strokeBorder(SeeCueColor.lineStrong, lineWidth: 0.75)
                    }
                    .offset(y: 1)
                    .transition(.opacity.combined(with: .scale(scale: 0.85)))
            }

            SittingBlackCatCanvas(
                mood: effectiveMood,
                isDark: colorScheme == .dark,
                isHovered: isHovered,
                isDragging: interaction.isDragging,
                wink: isWinking,
                happyEyes: !reduceMotion && happyEyes && shouldRunIdleLife,
                alertPerk: !reduceMotion && alertPerk && shouldRunIdleLife,
                showsCueNote: showsCueNote,
                pose: activePose
            )
            .frame(width: PetBadgePanel.size.width, height: PetBadgePanel.size.height)
            .scaleEffect(liftScale, anchor: .bottom)
            .offset(y: bodyOffsetY)
            .rotationEffect(.degrees(bodyTilt), anchor: .bottom)
        }
        .frame(width: PetBadgePanel.size.width, height: PetBadgePanel.size.height)
        .animation(reduceMotion ? nil : .spring(response: 0.28, dampingFraction: 0.72), value: isHovered)
        .animation(reduceMotion ? nil : .spring(response: 0.24, dampingFraction: 0.74), value: interaction.isDragging)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.10), value: interaction.isPressed)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: isThinkingBadge)
        .contentShape(Ellipse().inset(by: 4))
        .onHover { isHovered = $0 }
        .task(id: shouldRunIdleLife) {
            guard shouldRunIdleLife else {
                withAnimation(reduceMotion ? nil : .easeOut(duration: 0.18)) {
                    pose = CatIdlePose()
                    happyEyes = false
                    alertPerk = false
                }
                return
            }
            await withTaskGroup(of: Void.self) { group in
                group.addTask { await runGentleBreathing() }
                group.addTask { await runIdleActionTheater() }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("SeeCue 黑猫桌宠，点击截屏召唤")
        .accessibilityAddTraits(.isButton)
        .accessibilityAction { onSummon() }
    }

    // MARK: - 1. 柔和慢呼吸（每 ~2.6s 轻缓起伏）

    private func runGentleBreathing() async {
        do {
            while !Task.isCancelled {
                breathIn.toggle()
                let nextBreath: Double = breathIn ? 1.0 : 0.0
                withAnimation(.easeInOut(duration: 2.3)) {
                    pose.breath = nextBreath
                }
                try await Task.sleep(for: .milliseconds(2550), tolerance: .milliseconds(200))
            }
        } catch {}
    }

    // MARK: - 2. 有生命感的待机小剧场

    private enum IdleBehavior: CaseIterable {
        case singleBlink
        case doubleBlinkAndEarTwitch
        case curiousLookAround
        case tailSwish
        case pawGroom
        case cozyYawn
        case microDoze
    }

    private func runIdleActionTheater() async {
        // 编排自然节奏：穿插轻动作（眨眼/张望/摇尾）与可爱大动作（理毛/打哈欠/小打盹）
        let sequence: [IdleBehavior] = [
            .singleBlink,
            .curiousLookAround,
            .tailSwish,
            .pawGroom,
            .doubleBlinkAndEarTwitch,
            .cozyYawn,
            .curiousLookAround,
            .tailSwish,
            .microDoze,
        ]
        var index = 0

        do {
            // 刚进入待机先温柔停顿 1.8 秒，立刻给一点活气
            try await Task.sleep(for: .milliseconds(1800), tolerance: .milliseconds(150))

            while !Task.isCancelled {
                let behavior = sequence[index % sequence.count]
                index += 1

                switch behavior {
                case .singleBlink:
                    try await performBlink(count: 1)

                case .doubleBlinkAndEarTwitch:
                    try await performBlink(count: 2)
                    try await Task.sleep(for: .milliseconds(180))
                    try await performEarTwitch()

                case .curiousLookAround:
                    try await performCuriousLookAround()

                case .tailSwish:
                    try await performTailSwish()

                case .pawGroom:
                    try await performPawGroom()

                case .cozyYawn:
                    try await performCozyYawn()

                case .microDoze:
                    try await performMicroDoze()
                }

                // 动作之间安静呼吸休息 2.4 ~ 3.8 秒
                let restMs = index.isMultiple(of: 3) ? 3600 : 2500
                try await Task.sleep(for: .milliseconds(restMs), tolerance: .milliseconds(250))
            }
        } catch {}
    }

    private func performBlink(count: Int) async throws {
        for i in 0..<count {
            withAnimation(.easeIn(duration: 0.08)) { pose.blink = 1.0 }
            try await Task.sleep(for: .milliseconds(115))
            withAnimation(.easeOut(duration: 0.11)) { pose.blink = 0.0 }
            if i + 1 < count {
                try await Task.sleep(for: .milliseconds(160))
            }
        }
    }

    private func performEarTwitch() async throws {
        withAnimation(.easeOut(duration: 0.09)) { pose.earTwitch = -10 }
        try await Task.sleep(for: .milliseconds(110))
        withAnimation(.spring(response: 0.24, dampingFraction: 0.52)) { pose.earTwitch = 0 }
        try await Task.sleep(for: .milliseconds(180))
    }

    /// 好奇往左瞟屏幕 → 往右看看 → 回正
    private func performCuriousLookAround() async throws {
        withAnimation(.easeInOut(duration: 0.34)) {
            pose.gazeX = -2.3
            pose.gazeY = -0.3
            pose.headTilt = -5.5
            pose.tailDegrees = 5.5
        }
        try await Task.sleep(for: .milliseconds(1050))

        withAnimation(.easeInOut(duration: 0.38)) {
            pose.gazeX = 2.0
            pose.gazeY = 0.2
            pose.headTilt = 4.2
            pose.tailDegrees = -4.0
        }
        try await Task.sleep(for: .milliseconds(820))

        withAnimation(.spring(response: 0.36, dampingFraction: 0.78)) {
            pose.gazeX = 0
            pose.gazeY = 0
            pose.headTilt = 0
            pose.tailDegrees = 0
        }
        try await Task.sleep(for: .milliseconds(320))
    }

    /// 尾巴优雅画弧轻摆两下 + 耳尖轻抖
    private func performTailSwish() async throws {
        withAnimation(.easeInOut(duration: 0.42)) { pose.tailDegrees = 14 }
        try await Task.sleep(for: .milliseconds(440))
        withAnimation(.easeInOut(duration: 0.46)) { pose.tailDegrees = -8 }
        try await Task.sleep(for: .milliseconds(480))
        withAnimation(.easeInOut(duration: 0.38)) {
            pose.tailDegrees = 9
            pose.earTwitch = -6
        }
        try await Task.sleep(for: .milliseconds(360))
        withAnimation(.spring(response: 0.42, dampingFraction: 0.72)) {
            pose.tailDegrees = 0
            pose.earTwitch = 0
        }
    }

    /// 抬起左爪轻轻蹭脸理毛 + 开心眯眼
    private func performPawGroom() async throws {
        happyEyes = true
        withAnimation(.spring(response: 0.30, dampingFraction: 0.76)) {
            pose.pawLift = 1.0
            pose.headTilt = -7.0
            pose.headNodY = 1.4
            pose.tailDegrees = 5.0
        }
        try await Task.sleep(for: .milliseconds(360))

        // 轻轻蹭脸两次
        for _ in 0..<2 {
            withAnimation(.easeInOut(duration: 0.22)) {
                pose.pawLift = 0.78
                pose.headTilt = -4.2
            }
            try await Task.sleep(for: .milliseconds(240))
            withAnimation(.easeInOut(duration: 0.22)) {
                pose.pawLift = 1.0
                pose.headTilt = -7.8
            }
            try await Task.sleep(for: .milliseconds(240))
        }

        happyEyes = false
        withAnimation(.spring(response: 0.36, dampingFraction: 0.78)) {
            pose.pawLift = 0
            pose.headTilt = 0
            pose.headNodY = 0
            pose.tailDegrees = 0
        }
        try await Task.sleep(for: .milliseconds(280))
    }

    /// 舒服地微仰头打个小哈欠，眼睛眯成弯月
    private func performCozyYawn() async throws {
        happyEyes = true
        withAnimation(.easeInOut(duration: 0.38)) {
            pose.yawn = 1.0
            pose.headNodY = -1.6
            pose.headTilt = 3.5
            pose.tailDegrees = 10
            pose.earTwitch = 6
        }
        try await Task.sleep(for: .milliseconds(980))

        withAnimation(.easeInOut(duration: 0.32)) {
            pose.yawn = 0
            pose.headNodY = 0
            pose.headTilt = 0
            pose.tailDegrees = 0
            pose.earTwitch = 0
        }
        try await Task.sleep(for: .milliseconds(260))
        happyEyes = false
        try await performBlink(count: 1)
    }

    /// 闭眼点两下头小打盹 → 突然竖耳清醒
    private func performMicroDoze() async throws {
        withAnimation(.easeInOut(duration: 0.45)) {
            pose.blink = 1.0
            pose.headNodY = 2.6
            pose.headTilt = -3.0
        }
        try await Task.sleep(for: .milliseconds(1050))

        // 轻轻再点一下头
        withAnimation(.easeInOut(duration: 0.42)) {
            pose.headNodY = 4.0
            pose.headTilt = -4.5
        }
        try await Task.sleep(for: .milliseconds(900))

        // 咻地惊醒竖耳
        alertPerk = true
        withAnimation(.spring(response: 0.22, dampingFraction: 0.56)) {
            pose.blink = 0
            pose.headNodY = -1.2
            pose.headTilt = 1.5
            pose.tailDegrees = 8
        }
        try await Task.sleep(for: .milliseconds(420))

        alertPerk = false
        withAnimation(.spring(response: 0.34, dampingFraction: 0.78)) {
            pose.headNodY = 0
            pose.headTilt = 0
            pose.tailDegrees = 0
        }
    }
}

// MARK: - Animatable Pose Vector

private struct CatIdlePose: Equatable {
    var blink: Double = 0          // 0 = 睁眼, 1 = 闭眼
    var gazeX: Double = 0          // 瞳孔水平偏移
    var gazeY: Double = 0          // 瞳孔垂直偏移
    var headTilt: Double = 0       // 歪头角度（度）
    var headNodY: Double = 0       // 点头/仰头垂直偏移
    var tailDegrees: Double = 0    // 尾巴摆动角度（度）
    var earTwitch: Double = 0      // 右耳抖动角度（度）
    var pawLift: Double = 0        // 0 = 乖坐, 1 = 左爪抬起蹭脸
    var yawn: Double = 0           // 0 = 闭嘴, 1 = 打小哈欠
    var breath: Double = 0         // 0 = 呼气, 1 = 吸气
}

// MARK: - Sculptural Sitting Black Cat Canvas (100 x 104 Coordinate Space)

private struct SittingBlackCatCanvas: View, Animatable {
    let mood: SeeCueCatMood
    let isDark: Bool
    let isHovered: Bool
    let isDragging: Bool
    let wink: Bool
    let happyEyes: Bool
    let alertPerk: Bool
    let showsCueNote: Bool
    var pose: CatIdlePose

    var animatableData: AnimatablePair<
        AnimatablePair<AnimatablePair<Double, Double>, AnimatablePair<Double, Double>>,
        AnimatablePair<AnimatablePair<Double, Double>, AnimatablePair<AnimatablePair<Double, Double>, AnimatablePair<Double, Double>>>
    > {
        get {
            AnimatablePair(
                AnimatablePair(
                    AnimatablePair(pose.blink, pose.gazeX),
                    AnimatablePair(pose.gazeY, pose.headTilt)
                ),
                AnimatablePair(
                    AnimatablePair(pose.headNodY, pose.tailDegrees),
                    AnimatablePair(
                        AnimatablePair(pose.earTwitch, pose.pawLift),
                        AnimatablePair(pose.yawn, pose.breath)
                    )
                )
            )
        }
        set {
            pose.blink = newValue.first.first.first
            pose.gazeX = newValue.first.first.second
            pose.gazeY = newValue.first.second.first
            pose.headTilt = newValue.first.second.second
            pose.headNodY = newValue.second.first.first
            pose.tailDegrees = newValue.second.first.second
            pose.earTwitch = newValue.second.second.first.first
            pose.pawLift = newValue.second.second.first.second
            pose.yawn = newValue.second.second.second.first
            pose.breath = newValue.second.second.second.second
        }
    }

    var body: some View {
        Canvas { context, size in
            context.scaleBy(x: size.width / 100.0, y: size.height / 104.0)

            let breathOffsetY = CGFloat(-pose.breath * 1.15)
            let stretchY = CGFloat(pose.yawn * 1.6)

            let furTop = isDark
                ? Color(red: 0x20 / 255.0, green: 0x1C / 255.0, blue: 0x19 / 255.0)
                : Color(red: 0x2A / 255.0, green: 0x24 / 255.0, blue: 0x20 / 255.0)
            let furMid = isDark
                ? Color(red: 0x13 / 255.0, green: 0x10 / 255.0, blue: 0x0E / 255.0)
                : Color(red: 0x1B / 255.0, green: 0x17 / 255.0, blue: 0x14 / 255.0)
            let furDeep = isDark
                ? Color(red: 0x0B / 255.0, green: 0x09 / 255.0, blue: 0x08 / 255.0)
                : Color(red: 0x12 / 255.0, green: 0x0F / 255.0, blue: 0x0D / 255.0)

            let furGradient = GraphicsContext.Shading.linearGradient(
                Gradient(colors: [furTop, furMid, furDeep]),
                startPoint: CGPoint(x: 44, y: 14),
                endPoint: CGPoint(x: 56, y: 94)
            )
            let rimStroke = isDark
                ? Color(red: 0xFA / 255.0, green: 0xF3 / 255.0, blue: 0xE8 / 255.0).opacity(isHovered ? 0.34 : 0.24)
                : Color(red: 0xFF / 255.0, green: 0xFB / 255.0, blue: 0xF5 / 255.0).opacity(isHovered ? 0.42 : 0.22)
            let innerEarColor = Color(red: 0x4D / 255.0, green: 0x2D / 255.0, blue: 0x24 / 255.0).opacity(0.88)
            let terracotta = Color(red: 0xC8 / 255.0, green: 0x58 / 255.0, blue: 0x33 / 255.0)
            let whiskerColor = isDark
                ? Color(red: 0xFA / 255.0, green: 0xF5 / 255.0, blue: 0xEE / 255.0).opacity(0.42)
                : Color(red: 0x2A / 255.0, green: 0x23 / 255.0, blue: 0x1C / 255.0).opacity(0.36)

            // 1. 贴地接触阴影
            let shadowOpacity = isDragging ? 0.08 : (isHovered ? 0.24 : 0.20)
            let shadowRect = CGRect(
                x: isDragging ? 26 : 19,
                y: isDragging ? 93.5 : 89.5,
                width: isDragging ? 46 : 60,
                height: isDragging ? 6.5 : 9.5
            )
            context.fill(
                Path(ellipseIn: shadowRect),
                with: .radialGradient(
                    Gradient(colors: [
                        Color(red: 0x16 / 255.0, green: 0x11 / 255.0, blue: 0x0C / 255.0).opacity(shadowOpacity),
                        Color(red: 0x16 / 255.0, green: 0x11 / 255.0, blue: 0x0C / 255.0).opacity(0)
                    ]),
                    center: CGPoint(x: shadowRect.midX, y: shadowRect.midY),
                    startRadius: 2,
                    endRadius: shadowRect.width * 0.54
                )
            )

            if isHovered && !isDragging {
                let glowRect = CGRect(x: 20, y: 88, width: 58, height: 11)
                context.fill(
                    Path(ellipseIn: glowRect),
                    with: .radialGradient(
                        Gradient(colors: [terracotta.opacity(0.24), terracotta.opacity(0)]),
                        center: CGPoint(x: glowRect.midX, y: glowRect.midY),
                        startRadius: 1,
                        endRadius: 28
                    )
                )
            }

            // 2. 优雅上翘的小尾巴（丝滑摆动）
            var tailCtx = context
            tailCtx.translateBy(x: 68, y: 85)
            tailCtx.rotate(by: .degrees(pose.tailDegrees))
            tailCtx.translateBy(x: -68, y: -85)
            var tail = Path()
            tail.move(to: CGPoint(x: 65, y: 84))
            tail.addCurve(to: CGPoint(x: 87.5, y: 69), control1: CGPoint(x: 78, y: 85.5), control2: CGPoint(x: 88.5, y: 78.5))
            tail.addCurve(to: CGPoint(x: 83.5, y: 54.5), control1: CGPoint(x: 87, y: 62), control2: CGPoint(x: 85.5, y: 57))
            tail.addCurve(to: CGPoint(x: 78.5, y: 56.5), control1: CGPoint(x: 81.5, y: 52.5), control2: CGPoint(x: 78.2, y: 54))
            tail.addCurve(to: CGPoint(x: 80.2, y: 68.5), control1: CGPoint(x: 79.2, y: 60), control2: CGPoint(x: 80.8, y: 64))
            tail.addCurve(to: CGPoint(x: 63, y: 78), control1: CGPoint(x: 79.6, y: 74), control2: CGPoint(x: 73, y: 78.5))
            tail.closeSubpath()
            tailCtx.fill(tail, with: .color(furDeep))
            tailCtx.stroke(tail, with: .color(rimStroke), style: StrokeStyle(lineWidth: 1.0, lineJoin: .round))

            // 3. 圆润坐姿小身子（随呼吸与打哈欠轻柔起伏）
            var bodyPath = Path()
            bodyPath.move(to: CGPoint(x: 34, y: 54 + breathOffsetY - stretchY))
            bodyPath.addCurve(to: CGPoint(x: 24.5, y: 80), control1: CGPoint(x: 27, y: 61 + breathOffsetY), control2: CGPoint(x: 23.5, y: 71))
            bodyPath.addCurve(to: CGPoint(x: 38, y: 92.5), control1: CGPoint(x: 25.2, y: 88.5), control2: CGPoint(x: 31, y: 92.5))
            bodyPath.addLine(to: CGPoint(x: 61, y: 92.5))
            bodyPath.addCurve(to: CGPoint(x: 72.5, y: 79.5), control1: CGPoint(x: 68.5, y: 92.5), control2: CGPoint(x: 73.5, y: 87.5))
            bodyPath.addCurve(to: CGPoint(x: 62.5, y: 54 + breathOffsetY - stretchY), control1: CGPoint(x: 71.5, y: 70), control2: CGPoint(x: 68, y: 60.5 + breathOffsetY))
            bodyPath.closeSubpath()
            context.fill(bodyPath, with: furGradient)
            context.stroke(bodyPath, with: .color(rimStroke), style: StrokeStyle(lineWidth: 1.0, lineJoin: .round))

            // 胸口淡淡毛绒光泽
            var chestSheen = Path()
            chestSheen.addEllipse(in: CGRect(x: 39.5, y: 61.5 + breathOffsetY * 0.7, width: 17, height: 19))
            context.fill(
                chestSheen,
                with: .radialGradient(
                    Gradient(colors: [
                        Color(red: 0xFA / 255.0, green: 0xF2 / 255.0, blue: 0xE6 / 255.0).opacity(isDark ? 0.06 : 0.08),
                        .clear
                    ]),
                    center: CGPoint(x: 48, y: 70 + breathOffsetY * 0.7),
                    startRadius: 1,
                    endRadius: 11
                )
            )

            // 4. 前爪（右爪稳坐；左爪平时乖坐，理毛时轻柔抬起蹭脸！）
            let pawOutline = Color(red: 0xFA / 255.0, green: 0xF5 / 255.0, blue: 0xEE / 255.0).opacity(isDark ? 0.22 : 0.16)
            let rightPaw = Path(roundedRect: CGRect(x: 49.0, y: 84.5, width: 11.5, height: 8.8), cornerRadius: 4.4)
            context.fill(rightPaw, with: .color(furTop))
            context.stroke(rightPaw, with: .color(pawOutline), style: StrokeStyle(lineWidth: 0.9))

            if pose.pawLift <= 0.02 {
                let leftPaw = Path(roundedRect: CGRect(x: 35.5, y: 84.5, width: 11.5, height: 8.8), cornerRadius: 4.4)
                context.fill(leftPaw, with: .color(furTop))
                context.stroke(leftPaw, with: .color(pawOutline), style: StrokeStyle(lineWidth: 0.9))
            }

            // 5. 标志性迷你折角小纸条
            if showsCueNote {
                var noteCtx = context
                noteCtx.translateBy(x: 62.5, y: 73.5)
                noteCtx.rotate(by: .degrees(10))
                let noteBg = isDark
                    ? Color(red: 0x2F / 255.0, green: 0x29 / 255.0, blue: 0x24 / 255.0)
                    : Color(red: 0xFD / 255.0, green: 0xFB / 255.0, blue: 0xF7 / 255.0)
                let noteBorder = isDark
                    ? Color(red: 0xFA / 255.0, green: 0xF5 / 255.0, blue: 0xEE / 255.0).opacity(0.28)
                    : Color(red: 0x2A / 255.0, green: 0x23 / 255.0, blue: 0x1C / 255.0).opacity(0.20)
                var sheet = Path()
                sheet.move(to: CGPoint(x: 0, y: 2))
                sheet.addQuadCurve(to: CGPoint(x: 2, y: 0), control: CGPoint(x: 0, y: 0))
                sheet.addLine(to: CGPoint(x: 11.5, y: 0))
                sheet.addLine(to: CGPoint(x: 16.5, y: 5))
                sheet.addLine(to: CGPoint(x: 16.5, y: 17))
                sheet.addQuadCurve(to: CGPoint(x: 14.5, y: 19), control: CGPoint(x: 16.5, y: 19))
                sheet.addLine(to: CGPoint(x: 2, y: 19))
                sheet.addQuadCurve(to: CGPoint(x: 0, y: 17), control: CGPoint(x: 0, y: 19))
                sheet.closeSubpath()
                noteCtx.fill(sheet, with: .color(noteBg))
                noteCtx.stroke(sheet, with: .color(noteBorder), style: StrokeStyle(lineWidth: 0.9, lineJoin: .round))

                var fold = Path()
                fold.move(to: CGPoint(x: 11.5, y: 0))
                fold.addLine(to: CGPoint(x: 11.5, y: 5))
                fold.addLine(to: CGPoint(x: 16.5, y: 5))
                fold.closeSubpath()
                noteCtx.fill(fold, with: .color(terracotta))

                var lines = Path()
                lines.move(to: CGPoint(x: 3.5, y: 8.5))
                lines.addLine(to: CGPoint(x: 11.5, y: 8.5))
                lines.move(to: CGPoint(x: 3.5, y: 13))
                lines.addLine(to: CGPoint(x: 13, y: 13))
                noteCtx.stroke(lines, with: .color(noteBorder), style: StrokeStyle(lineWidth: 1.2, lineCap: .round))
            }

            // 6. 灵动猫头（呼吸 + 点头 + 歪头 + 竖耳）
            var headCtx = context
            headCtx.translateBy(x: 48, y: 46 + breathOffsetY + CGFloat(pose.headNodY) - stretchY * 0.8)
            headCtx.rotate(by: .degrees(pose.headTilt))
            headCtx.translateBy(x: -48, y: -46)

            let isAlert = mood == .alert || alertPerk
            let earTipY: CGFloat = isAlert ? 11.2 : 14.5

            // 左耳
            var leftEar = Path()
            leftEar.move(to: CGPoint(x: 35, y: 27))
            leftEar.addCurve(to: CGPoint(x: 24.5, y: earTipY), control1: CGPoint(x: 31, y: 21), control2: CGPoint(x: 27.2, y: earTipY + 1.5))
            leftEar.addCurve(to: CGPoint(x: 22, y: earTipY + 2.2), control1: CGPoint(x: 23.2, y: earTipY - 0.8), control2: CGPoint(x: 22, y: earTipY + 0.5))
            leftEar.addCurve(to: CGPoint(x: 23.5, y: 38), control1: CGPoint(x: 21.8, y: 24), control2: CGPoint(x: 22.2, y: 32))
            leftEar.closeSubpath()
            headCtx.fill(leftEar, with: .color(furTop))
            headCtx.stroke(leftEar, with: .color(rimStroke), style: StrokeStyle(lineWidth: 1.0, lineJoin: .round))

            var leftInnerEar = Path()
            leftInnerEar.move(to: CGPoint(x: 31.8, y: 27.5))
            leftInnerEar.addLine(to: CGPoint(x: 25.4, y: earTipY + 4.8))
            leftInnerEar.addLine(to: CGPoint(x: 25.2, y: 33.8))
            leftInnerEar.closeSubpath()
            headCtx.fill(leftInnerEar, with: .color(innerEarColor))

            // 右耳（抖耳动画）
            var rEarCtx = headCtx
            rEarCtx.translateBy(x: 64, y: 28)
            rEarCtx.rotate(by: .degrees(pose.earTwitch))
            rEarCtx.translateBy(x: -64, y: -28)
            var rightEar = Path()
            rightEar.move(to: CGPoint(x: 61, y: 27))
            rightEar.addCurve(to: CGPoint(x: 71.5, y: earTipY), control1: CGPoint(x: 65, y: 21), control2: CGPoint(x: 68.8, y: earTipY + 1.5))
            rightEar.addCurve(to: CGPoint(x: 74, y: earTipY + 2.2), control1: CGPoint(x: 72.8, y: earTipY - 0.8), control2: CGPoint(x: 74, y: earTipY + 0.5))
            rightEar.addCurve(to: CGPoint(x: 72.5, y: 38), control1: CGPoint(x: 74.2, y: 24), control2: CGPoint(x: 73.8, y: 32))
            rightEar.closeSubpath()
            rEarCtx.fill(rightEar, with: .color(furTop))
            rEarCtx.stroke(rightEar, with: .color(rimStroke), style: StrokeStyle(lineWidth: 1.0, lineJoin: .round))

            var rightInnerEar = Path()
            rightInnerEar.move(to: CGPoint(x: 64.2, y: 27.5))
            rightInnerEar.addLine(to: CGPoint(x: 70.6, y: earTipY + 4.8))
            rightInnerEar.addLine(to: CGPoint(x: 70.8, y: 33.8))
            rightInnerEar.closeSubpath()
            rEarCtx.fill(rightInnerEar, with: .color(innerEarColor))

            // 圆润猫头轮廓
            var headShape = Path()
            headShape.move(to: CGPoint(x: 48, y: 24.5))
            headShape.addCurve(to: CGPoint(x: 22.5, y: 40.5), control1: CGPoint(x: 33, y: 24.5), control2: CGPoint(x: 22.5, y: 31.5))
            headShape.addCurve(to: CGPoint(x: 48, y: 63.5), control1: CGPoint(x: 22.5, y: 55.5), control2: CGPoint(x: 34.5, y: 63.5))
            headShape.addCurve(to: CGPoint(x: 73.5, y: 40.5), control1: CGPoint(x: 61.5, y: 63.5), control2: CGPoint(x: 73.5, y: 55.5))
            headShape.addCurve(to: CGPoint(x: 48, y: 24.5), control1: CGPoint(x: 73.5, y: 31.5), control2: CGPoint(x: 63, y: 24.5))
            headShape.closeSubpath()
            headCtx.fill(headShape, with: furGradient)
            headCtx.stroke(headShape, with: .color(rimStroke), style: StrokeStyle(lineWidth: 1.0))

            // 7. 眼睛（发光琥珀大眼 / 眨眼 / 开心弯月眼 ^ ^ / 俏皮 wink）
            let amberGradient = Gradient(stops: [
                .init(color: Color(red: 0xFF / 255.0, green: 0xE6 / 255.0, blue: 0x9C / 255.0), location: 0.0),
                .init(color: Color(red: 0xED / 255.0, green: 0xA6 / 255.0, blue: 0x3A / 255.0), location: 0.52),
                .init(color: Color(red: 0xB8 / 255.0, green: 0x61 / 255.0, blue: 0x16 / 255.0), location: 1.0),
            ])
            let baseEyeScaleY: CGFloat = mood == .alert || alertPerk ? 1.08 : (mood == .thinking ? 0.86 : 1.0)
            let eyeScaleY = max(0.06, baseEyeScaleY * CGFloat(1.0 - pose.blink * 0.94))
            let pupilShift = CGSize(width: pose.gazeX, height: pose.gazeY)
            let warmArcColor = Color(red: 0xFF / 255.0, green: 0xE2 / 255.0, blue: 0x9A / 255.0)

            if happyEyes {
                // 弯弯月牙眼 ^ ^（理毛或打哈欠时的满足表情）
                var lArc = Path()
                lArc.move(to: CGPoint(x: 30.6, y: 43.2))
                lArc.addQuadCurve(to: CGPoint(x: 41.8, y: 43.0), control: CGPoint(x: 36.2, y: 38.0))
                var rArc = Path()
                rArc.move(to: CGPoint(x: 54.2, y: 43.0))
                rArc.addQuadCurve(to: CGPoint(x: 65.4, y: 43.2), control: CGPoint(x: 59.8, y: 38.0))
                headCtx.stroke(lArc, with: .color(warmArcColor), style: StrokeStyle(lineWidth: 2.1, lineCap: .round))
                headCtx.stroke(rArc, with: .color(warmArcColor), style: StrokeStyle(lineWidth: 2.1, lineCap: .round))
            } else {
                drawAmberEye(
                    in: &headCtx,
                    center: CGPoint(x: 36.2, y: 42.2),
                    isLeft: true,
                    scaleY: eyeScaleY,
                    pupilShift: pupilShift,
                    amberGradient: amberGradient,
                    furColor: furTop,
                    hooded: mood == .thinking
                )

                if wink && pose.blink < 0.4 {
                    var winkArc = Path()
                    winkArc.move(to: CGPoint(x: 53.6, y: 43.0))
                    winkArc.addQuadCurve(to: CGPoint(x: 65.4, y: 41.2), control: CGPoint(x: 59.6, y: 46.2))
                    headCtx.stroke(winkArc, with: .color(warmArcColor), style: StrokeStyle(lineWidth: 2.1, lineCap: .round))
                } else {
                    drawAmberEye(
                        in: &headCtx,
                        center: CGPoint(x: 59.8, y: 42.2),
                        isLeft: false,
                        scaleY: eyeScaleY,
                        pupilShift: pupilShift,
                        amberGradient: amberGradient,
                        furColor: furTop,
                        hooded: mood == .thinking
                    )
                }
            }

            // 8. 陶土小鼻头 + 小猫嘴 / 打哈欠圆嘴
            var nose = Path()
            nose.move(to: CGPoint(x: 45.8, y: 49.4))
            nose.addCurve(to: CGPoint(x: 50.2, y: 49.4), control1: CGPoint(x: 46.5, y: 48.5), control2: CGPoint(x: 49.5, y: 48.5))
            nose.addCurve(to: CGPoint(x: 48.0, y: 51.6), control1: CGPoint(x: 50.2, y: 50.6), control2: CGPoint(x: 48.9, y: 51.6))
            nose.addCurve(to: CGPoint(x: 45.8, y: 49.4), control1: CGPoint(x: 47.1, y: 51.6), control2: CGPoint(x: 45.8, y: 50.6))
            nose.closeSubpath()
            headCtx.fill(nose, with: .color(terracotta))

            if pose.yawn > 0.12 {
                let yawnW = CGFloat(3.4 + pose.yawn * 3.8)
                let yawnH = CGFloat(1.8 + pose.yawn * 6.0)
                let mouthRect = CGRect(x: 48.0 - yawnW / 2, y: 52.4, width: yawnW, height: yawnH)
                headCtx.fill(
                    Path(ellipseIn: mouthRect),
                    with: .color(Color(red: 0xB8 / 255.0, green: 0x4E / 255.0, blue: 0x46 / 255.0).opacity(0.92))
                )
                let tongueRect = CGRect(
                    x: 48.0 - yawnW * 0.34,
                    y: mouthRect.maxY - yawnH * 0.42,
                    width: yawnW * 0.68,
                    height: yawnH * 0.38
                )
                headCtx.fill(
                    Path(ellipseIn: tongueRect),
                    with: .color(Color(red: 0xE6 / 255.0, green: 0x8A / 255.0, blue: 0x7A / 255.0).opacity(0.9))
                )
            } else {
                var mouth = Path()
                mouth.move(to: CGPoint(x: 44.2, y: 53.0))
                mouth.addQuadCurve(to: CGPoint(x: 48.0, y: 52.3), control: CGPoint(x: 46.2, y: 54.4))
                mouth.addQuadCurve(to: CGPoint(x: 51.8, y: 53.0), control: CGPoint(x: 49.8, y: 54.4))
                headCtx.stroke(
                    mouth,
                    with: .color(Color(red: 0xFA / 255.0, green: 0xF2 / 255.0, blue: 0xE8 / 255.0).opacity(0.32)),
                    style: StrokeStyle(lineWidth: 1.0, lineCap: .round, lineJoin: .round)
                )
            }

            // 9. 精致小胡须
            var whiskers = Path()
            whiskers.move(to: CGPoint(x: 27.5, y: 48.8))
            whiskers.addQuadCurve(to: CGPoint(x: 14.5, y: 48.4), control: CGPoint(x: 20.5, y: 47.5))
            whiskers.move(to: CGPoint(x: 28.2, y: 52.0))
            whiskers.addQuadCurve(to: CGPoint(x: 16.5, y: 54.2), control: CGPoint(x: 22.0, y: 52.4))
            whiskers.move(to: CGPoint(x: 68.5, y: 48.8))
            whiskers.addQuadCurve(to: CGPoint(x: 81.5, y: 48.4), control: CGPoint(x: 75.5, y: 47.5))
            whiskers.move(to: CGPoint(x: 67.8, y: 52.0))
            whiskers.addQuadCurve(to: CGPoint(x: 79.5, y: 54.2), control: CGPoint(x: 74.0, y: 52.4))
            headCtx.stroke(whiskers, with: .color(whiskerColor), style: StrokeStyle(lineWidth: 1.0, lineCap: .round))

            // 10. 抬爪蹭脸理毛（叠画在脸颊前）
            if pose.pawLift > 0.02 {
                let p = CGFloat(pose.pawLift)
                let pawX = 35.5 - p * 8.0
                let pawY = 84.5 - p * 31.5
                var pawCtx = context
                pawCtx.translateBy(x: pawX + 5.7, y: pawY + 4.4)
                pawCtx.rotate(by: .degrees(Double(p * 32.0)))
                pawCtx.translateBy(x: -(pawX + 5.7), y: -(pawY + 4.4))
                let liftedPaw = Path(roundedRect: CGRect(x: pawX, y: pawY, width: 11.8, height: 9.2), cornerRadius: 4.6)
                pawCtx.fill(liftedPaw, with: .color(furTop))
                pawCtx.stroke(liftedPaw, with: .color(pawOutline), style: StrokeStyle(lineWidth: 1.0))

                // 小小肉垫露一点点可爱暖粉
                if p > 0.45 {
                    let pad = Path(ellipseIn: CGRect(x: pawX + 4.0, y: pawY + 2.8, width: 3.6, height: 2.8))
                    pawCtx.fill(pad, with: .color(terracotta.opacity(Double((p - 0.45) / 0.55) * 0.72)))
                }
            }

            // 11. Alert 状态提示点（仅真实 alert 态出现）
            if mood == .alert {
                let badge = Path(ellipseIn: CGRect(x: 74, y: 14, width: 9, height: 9))
                context.fill(badge, with: .color(terracotta))
                context.stroke(
                    badge,
                    with: .color(Color(red: 0xFD / 255.0, green: 0xFB / 255.0, blue: 0xF7 / 255.0).opacity(0.9)),
                    style: StrokeStyle(lineWidth: 1.4)
                )
            }
        }
    }

    private func drawAmberEye(
        in context: inout GraphicsContext,
        center: CGPoint,
        isLeft: Bool,
        scaleY: CGFloat,
        pupilShift: CGSize,
        amberGradient: Gradient,
        furColor: Color,
        hooded: Bool
    ) {
        var eyeCtx = context
        eyeCtx.translateBy(x: center.x, y: center.y)
        eyeCtx.scaleBy(x: 1.0, y: scaleY)
        eyeCtx.translateBy(x: -center.x, y: -center.y)

        let dx: CGFloat = isLeft ? 1.0 : -1.0
        var eyePath = Path()
        eyePath.move(to: CGPoint(x: center.x - dx * 6.8, y: center.y - 1.6))
        eyePath.addCurve(
            to: CGPoint(x: center.x + dx * 6.6, y: center.y + 1.0),
            control1: CGPoint(x: center.x - dx * 3.8, y: center.y - 5.6),
            control2: CGPoint(x: center.x + dx * 3.2, y: center.y - 4.4)
        )
        eyePath.addCurve(
            to: CGPoint(x: center.x - dx * 6.8, y: center.y - 1.6),
            control1: CGPoint(x: center.x + dx * 4.4, y: center.y + 5.8),
            control2: CGPoint(x: center.x - dx * 4.4, y: center.y + 5.2)
        )
        eyePath.closeSubpath()

        eyeCtx.fill(
            eyePath,
            with: .radialGradient(
                amberGradient,
                center: CGPoint(x: center.x, y: center.y + 1.6),
                startRadius: 0.5,
                endRadius: 8.6
            )
        )

        eyeCtx.clip(to: eyePath)
        let pupilCenter = CGPoint(x: center.x + pupilShift.width, y: center.y + pupilShift.height)
        let pupilRect = CGRect(x: pupilCenter.x - 2.9, y: pupilCenter.y - 4.1, width: 5.8, height: 8.2)
        eyeCtx.fill(Path(ellipseIn: pupilRect), with: .color(Color(red: 0x15 / 255.0, green: 0x12 / 255.0, blue: 0x10 / 255.0)))

        let mainLight = Path(ellipseIn: CGRect(x: pupilCenter.x - 2.0, y: pupilCenter.y - 3.0, width: 2.3, height: 2.3))
        eyeCtx.fill(mainLight, with: .color(Color(red: 1.0, green: 0xF8 / 255.0, blue: 0xEE / 255.0).opacity(0.92)))
        let subLight = Path(ellipseIn: CGRect(x: pupilCenter.x + 0.8, y: pupilCenter.y + 1.2, width: 1.1, height: 1.1))
        eyeCtx.fill(subLight, with: .color(Color(red: 1.0, green: 0xF8 / 255.0, blue: 0xEE / 255.0).opacity(0.50)))

        if hooded {
            let lid = Path(CGRect(x: center.x - 8, y: center.y - 7, width: 16, height: 5.2))
            eyeCtx.fill(lid, with: .color(furColor))
        }
    }
}
