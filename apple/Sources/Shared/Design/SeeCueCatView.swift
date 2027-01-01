import SwiftUI

/// SeeCue 品牌黑猫情绪状态。
public enum SeeCueCatMood: Sendable {
    case idle
    case observing
    case thinking
    case alert
}

// MARK: - Shared Geometry (64 x 56 Head Space)

private enum CatGeometry {
    static func headBase(alert: Bool) -> Path {
        var p = Path()
        if alert {
            p.move(to: CGPoint(x: 32, y: 15.2))
            p.addCurve(to: CGPoint(x: 20.2, y: 17.2), control1: CGPoint(x: 26.8, y: 15.2), control2: CGPoint(x: 22.6, y: 16.2))
            p.addQuadCurve(to: CGPoint(x: 10.6, y: 25.3), control: CGPoint(x: 14.3, y: 19.7))
            p.addCurve(to: CGPoint(x: 13.6, y: 44.3), control1: CGPoint(x: 8.0, y: 30.8), control2: CGPoint(x: 8.5, y: 38.7))
            p.addCurve(to: CGPoint(x: 32, y: 51.5), control1: CGPoint(x: 18.2, y: 49.5), control2: CGPoint(x: 25.0, y: 51.5))
            p.addCurve(to: CGPoint(x: 50.4, y: 44.3), control1: CGPoint(x: 39.0, y: 51.5), control2: CGPoint(x: 45.8, y: 49.5))
            p.addCurve(to: CGPoint(x: 53.4, y: 25.3), control1: CGPoint(x: 55.5, y: 38.7), control2: CGPoint(x: 56.0, y: 30.8))
            p.addQuadCurve(to: CGPoint(x: 43.8, y: 17.2), control: CGPoint(x: 49.7, y: 19.7))
            p.addCurve(to: CGPoint(x: 32, y: 15.2), control1: CGPoint(x: 41.4, y: 16.2), control2: CGPoint(x: 37.2, y: 15.2))
        } else {
            p.move(to: CGPoint(x: 32, y: 15.5))
            p.addCurve(to: CGPoint(x: 20.6, y: 17.3), control1: CGPoint(x: 27, y: 15.5), control2: CGPoint(x: 22.8, y: 16.4))
            p.addQuadCurve(to: CGPoint(x: 10.8, y: 25.4), control: CGPoint(x: 14.5, y: 19.8))
            p.addCurve(to: CGPoint(x: 13.6, y: 44.2), control1: CGPoint(x: 8.2, y: 30.8), control2: CGPoint(x: 8.6, y: 38.6))
            p.addCurve(to: CGPoint(x: 32, y: 51.5), control1: CGPoint(x: 18.2, y: 49.4), control2: CGPoint(x: 25.0, y: 51.5))
            p.addCurve(to: CGPoint(x: 50.4, y: 44.2), control1: CGPoint(x: 39.0, y: 51.5), control2: CGPoint(x: 45.8, y: 49.4))
            p.addCurve(to: CGPoint(x: 53.2, y: 25.4), control1: CGPoint(x: 55.4, y: 38.6), control2: CGPoint(x: 55.8, y: 30.8))
            p.addQuadCurve(to: CGPoint(x: 43.4, y: 17.3), control: CGPoint(x: 49.5, y: 19.8))
            p.addCurve(to: CGPoint(x: 32, y: 15.5), control1: CGPoint(x: 41.2, y: 16.4), control2: CGPoint(x: 37, y: 15.5))
        }
        p.closeSubpath()
        return p
    }

    static func leftEar(alert: Bool) -> Path {
        var p = Path()
        if alert {
            p.move(to: CGPoint(x: 20.2, y: 17.2))
            p.addCurve(to: CGPoint(x: 11.9, y: 6.6), control1: CGPoint(x: 17.1, y: 13.0), control2: CGPoint(x: 13.8, y: 8.2))
            p.addCurve(to: CGPoint(x: 9.4, y: 8.2), control1: CGPoint(x: 10.7, y: 5.7), control2: CGPoint(x: 9.4, y: 6.5))
            p.addCurve(to: CGPoint(x: 10.6, y: 25.3), control1: CGPoint(x: 9.3, y: 12.5), control2: CGPoint(x: 9.8, y: 20.2))
        } else {
            p.move(to: CGPoint(x: 20.6, y: 17.3))
            p.addCurve(to: CGPoint(x: 13.2, y: 8.2), control1: CGPoint(x: 17.8, y: 13.6), control2: CGPoint(x: 14.9, y: 9.5))
            p.addCurve(to: CGPoint(x: 10.8, y: 9.6), control1: CGPoint(x: 12.1, y: 7.4), control2: CGPoint(x: 10.9, y: 8.1))
            p.addCurve(to: CGPoint(x: 10.8, y: 25.4), control1: CGPoint(x: 10.5, y: 13.3), control2: CGPoint(x: 10.4, y: 20.6))
        }
        p.addLine(to: CGPoint(x: 18.5, y: 29.5))
        p.addLine(to: CGPoint(x: 25.5, y: 22.0))
        p.closeSubpath()
        return p
    }

    static func rightEar(alert: Bool) -> Path {
        var p = Path()
        if alert {
            p.move(to: CGPoint(x: 53.4, y: 25.3))
            p.addCurve(to: CGPoint(x: 54.6, y: 8.2), control1: CGPoint(x: 54.2, y: 20.2), control2: CGPoint(x: 54.7, y: 12.5))
            p.addCurve(to: CGPoint(x: 52.1, y: 6.6), control1: CGPoint(x: 54.6, y: 6.5), control2: CGPoint(x: 53.3, y: 5.7))
            p.addCurve(to: CGPoint(x: 43.8, y: 17.2), control1: CGPoint(x: 50.2, y: 8.2), control2: CGPoint(x: 46.9, y: 13.0))
        } else {
            p.move(to: CGPoint(x: 53.2, y: 25.4))
            p.addCurve(to: CGPoint(x: 53.2, y: 9.6), control1: CGPoint(x: 53.6, y: 20.6), control2: CGPoint(x: 53.5, y: 13.3))
            p.addCurve(to: CGPoint(x: 50.8, y: 8.2), control1: CGPoint(x: 53.1, y: 8.1), control2: CGPoint(x: 51.9, y: 7.4))
            p.addCurve(to: CGPoint(x: 43.4, y: 17.3), control1: CGPoint(x: 49.1, y: 9.5), control2: CGPoint(x: 46.2, y: 13.6))
        }
        p.addLine(to: CGPoint(x: 38.5, y: 22.0))
        p.addLine(to: CGPoint(x: 45.5, y: 29.5))
        p.closeSubpath()
        return p
    }

    static var leftEye: Path {
        var p = Path()
        p.move(to: CGPoint(x: 14.2, y: 30.0))
        p.addCurve(to: CGPoint(x: 27.8, y: 33.4), control1: CGPoint(x: 16.1, y: 26.4), control2: CGPoint(x: 23.2, y: 27.3))
        p.addCurve(to: CGPoint(x: 15.0, y: 34.4), control1: CGPoint(x: 26.2, y: 38.0), control2: CGPoint(x: 19.0, y: 38.5))
        p.addCurve(to: CGPoint(x: 14.2, y: 30.0), control1: CGPoint(x: 13.9, y: 33.2), control2: CGPoint(x: 13.5, y: 31.4))
        p.closeSubpath()
        return p
    }

    static var rightEye: Path {
        var p = Path()
        p.move(to: CGPoint(x: 49.8, y: 30.0))
        p.addCurve(to: CGPoint(x: 36.2, y: 33.4), control1: CGPoint(x: 47.9, y: 26.4), control2: CGPoint(x: 40.8, y: 27.3))
        p.addCurve(to: CGPoint(x: 49.0, y: 34.4), control1: CGPoint(x: 37.8, y: 38.0), control2: CGPoint(x: 45.0, y: 38.5))
        p.addCurve(to: CGPoint(x: 49.8, y: 30.0), control1: CGPoint(x: 50.1, y: 33.2), control2: CGPoint(x: 50.5, y: 31.4))
        p.closeSubpath()
        return p
    }

    static var rightWink: Path {
        var p = Path()
        p.move(to: CGPoint(x: 36.8, y: 33.4))
        p.addQuadCurve(to: CGPoint(x: 48.2, y: 31.6), control: CGPoint(x: 42.6, y: 35.4))
        return p
    }

    static var nose: Path {
        var p = Path()
        p.move(to: CGPoint(x: 30.4, y: 39.2))
        p.addCurve(to: CGPoint(x: 33.6, y: 39.2), control1: CGPoint(x: 30.4, y: 38.5), control2: CGPoint(x: 33.6, y: 38.5))
        p.addCurve(to: CGPoint(x: 32.0, y: 40.8), control1: CGPoint(x: 33.6, y: 40.0), control2: CGPoint(x: 32.6, y: 40.8))
        p.addCurve(to: CGPoint(x: 30.4, y: 39.2), control1: CGPoint(x: 31.4, y: 40.8), control2: CGPoint(x: 30.4, y: 40.0))
        p.closeSubpath()
        return p
    }

    static var tailTip: Path {
        var p = Path()
        p.move(to: CGPoint(x: 184, y: 106))
        p.addCurve(to: CGPoint(x: 194, y: 82), control1: CGPoint(x: 185, y: 96), control2: CGPoint(x: 189, y: 89))
        p.addCurve(to: CGPoint(x: 199.5, y: 69.5), control1: CGPoint(x: 197, y: 77), control2: CGPoint(x: 196, y: 72))
        p.addCurve(to: CGPoint(x: 205.5, y: 76), control1: CGPoint(x: 203.5, y: 67), control2: CGPoint(x: 207.5, y: 70.5))
        p.addCurve(to: CGPoint(x: 195.5, y: 93.5), control1: CGPoint(x: 203, y: 82.5), control2: CGPoint(x: 198, y: 87))
        p.addCurve(to: CGPoint(x: 193.5, y: 106), control1: CGPoint(x: 194, y: 97.5), control2: CGPoint(x: 193.5, y: 101.5))
        p.closeSubpath()
        return p
    }

    static let amberEyeGradient = Gradient(stops: [
        .init(color: Color(red: 0xF4 / 255.0, green: 0xA9 / 255.0, blue: 0x5D / 255.0), location: 0.0),
        .init(color: Color(red: 0xE8 / 255.0, green: 0x8B / 255.0, blue: 0x4B / 255.0), location: 0.52),
        .init(color: Color(red: 0xB8 / 255.0, green: 0x50 / 255.0, blue: 0x32 / 255.0), location: 1.0),
    ])

    static func blinkScale(time: TimeInterval) -> CGFloat {
        let period = 4.6
        let phase = time.truncatingRemainder(dividingBy: period)
        if phase > 4.22 && phase < 4.44 {
            let local = (phase - 4.22) / 0.22
            let wave = sin(local * .pi)
            return max(0.08, 1.0 - CGFloat(wave) * 0.92)
        }
        return 1.0
    }

    static func earTwitchDegrees(time: TimeInterval) -> Double {
        let period = 6.2
        let phase = time.truncatingRemainder(dividingBy: period)
        if phase > 5.4 && phase < 5.75 {
            let t = (phase - 5.4) / 0.35
            return sin(t * .pi * 2.0) * 5.0
        }
        return 0
    }

    static func drawHead(
        in context: inout GraphicsContext,
        mood: SeeCueCatMood,
        wink: Bool,
        pupilOffset: CGSize,
        blinkScaleY: CGFloat,
        earTwitchAngle: Angle,
        outlineWidth: CGFloat,
        whiskerWidth: CGFloat,
        showWhiskers: Bool,
        furColor: Color,
        outlineColor: Color,
        whiskerColor: Color,
        winkColor: Color
    ) {
        let isAlert = mood == .alert
        let headPath = CatGeometry.headBase(alert: isAlert)
        let lEar = CatGeometry.leftEar(alert: isAlert)
        let rEar = CatGeometry.rightEar(alert: isAlert)

        // Pass 1: Seamless outer rim outline (visible in dark mode)
        let rimContext = context
        rimContext.stroke(lEar, with: .color(outlineColor), style: StrokeStyle(lineWidth: outlineWidth * 2, lineJoin: .round))
        rimContext.fill(lEar, with: .color(outlineColor))

        var rimREar = context
        rimREar.translateBy(x: 48, y: 21)
        rimREar.rotate(by: earTwitchAngle)
        rimREar.translateBy(x: -48, y: -21)
        rimREar.stroke(rEar, with: .color(outlineColor), style: StrokeStyle(lineWidth: outlineWidth * 2, lineJoin: .round))
        rimREar.fill(rEar, with: .color(outlineColor))

        rimContext.stroke(headPath, with: .color(outlineColor), style: StrokeStyle(lineWidth: outlineWidth * 2, lineJoin: .round))
        rimContext.fill(headPath, with: .color(outlineColor))

        // Pass 2: Clean opaque fur fill concealing ear root overlaps
        context.fill(lEar, with: .color(furColor))
        var furREar = context
        furREar.translateBy(x: 48, y: 21)
        furREar.rotate(by: earTwitchAngle)
        furREar.translateBy(x: -48, y: -21)
        furREar.fill(rEar, with: .color(furColor))
        context.fill(headPath, with: .color(furColor))

        // Pupils per mood
        let lPupil: (cx: CGFloat, cy: CGFloat, rx: CGFloat, ry: CGFloat) = switch mood {
        case .thinking: (19.8, 33.8, 2.5, 4.3)
        case .alert: (21.5, 32.3, 2.15, 4.8)
        case .observing: (22.6, 33.6, 2.55, 4.5)
        case .idle: (23.0, 32.9, 2.55, 4.6)
        }
        let rPupil: (cx: CGFloat, cy: CGFloat, rx: CGFloat, ry: CGFloat) = switch mood {
        case .thinking: (40.6, 33.8, 2.5, 4.3)
        case .alert: (42.5, 32.3, 2.15, 4.8)
        case .observing: (43.2, 33.6, 2.55, 4.5)
        case .idle: (43.4, 32.9, 2.55, 4.6)
        }
        let moodScaleY: CGFloat = mood == .alert ? 1.07 : (mood == .thinking ? 0.96 : 1.0)
        let effectiveBlink = isAlert ? 1.0 : blinkScaleY

        // Left Eye
        var lEyeCtx = context
        lEyeCtx.translateBy(x: 21, y: 32.5)
        lEyeCtx.scaleBy(x: 1.0, y: moodScaleY * effectiveBlink)
        lEyeCtx.translateBy(x: -21, y: -32.5)
        lEyeCtx.fill(
            CatGeometry.leftEye,
            with: .radialGradient(
                amberEyeGradient,
                center: CGPoint(x: 20.5, y: 35.0),
                startRadius: 0.5,
                endRadius: 9.8
            )
        )
        lEyeCtx.clip(to: CatGeometry.leftEye)
        drawPupil(
            in: &lEyeCtx,
            cx: lPupil.cx + pupilOffset.width,
            cy: lPupil.cy + pupilOffset.height,
            rx: lPupil.rx,
            ry: lPupil.ry,
            tiltDegrees: -8
        )
        if mood == .thinking {
            var lid = Path()
            lid.move(to: CGPoint(x: 12, y: 24))
            lid.addLine(to: CGPoint(x: 30, y: 24))
            lid.addLine(to: CGPoint(x: 30, y: 29.8))
            lid.addCurve(to: CGPoint(x: 12, y: 28.4), control1: CGPoint(x: 25.4, y: 30.8), control2: CGPoint(x: 17.8, y: 30.4))
            lid.closeSubpath()
            lEyeCtx.fill(lid, with: .color(furColor))
        }

        // Right Eye
        if wink {
            context.stroke(
                CatGeometry.rightWink,
                with: .color(winkColor),
                style: StrokeStyle(lineWidth: 1.8, lineCap: .round)
            )
        } else {
            var rEyeCtx = context
            rEyeCtx.translateBy(x: 43, y: 32.5)
            rEyeCtx.scaleBy(x: 1.0, y: moodScaleY * effectiveBlink)
            rEyeCtx.translateBy(x: -43, y: -32.5)
            rEyeCtx.fill(
                CatGeometry.rightEye,
                with: .radialGradient(
                    amberEyeGradient,
                    center: CGPoint(x: 43.5, y: 35.0),
                    startRadius: 0.5,
                    endRadius: 9.8
                )
            )
            rEyeCtx.clip(to: CatGeometry.rightEye)
            drawPupil(
                in: &rEyeCtx,
                cx: rPupil.cx + pupilOffset.width,
                cy: rPupil.cy + pupilOffset.height,
                rx: rPupil.rx,
                ry: rPupil.ry,
                tiltDegrees: 8
            )
            if mood == .thinking {
                var lid = Path()
                lid.move(to: CGPoint(x: 34, y: 24))
                lid.addLine(to: CGPoint(x: 52, y: 24))
                lid.addLine(to: CGPoint(x: 52, y: 29.8))
                lid.addCurve(to: CGPoint(x: 34, y: 28.4), control1: CGPoint(x: 46.2, y: 30.8), control2: CGPoint(x: 38.6, y: 30.4))
                lid.closeSubpath()
                rEyeCtx.fill(lid, with: .color(furColor))
            }
        }

        // Tiny Terracotta Nose
        context.fill(CatGeometry.nose, with: .color(Color(red: 0xC4 / 255.0, green: 0x56 / 255.0, blue: 0x2F / 255.0)))

        // Delicate Whiskers
        if showWhiskers {
            var whiskers = Path()
            whiskers.move(to: CGPoint(x: 14.5, y: 39.4))
            whiskers.addQuadCurve(to: CGPoint(x: 5.2, y: 39.9), control: CGPoint(x: 9.5, y: 38.8))
            whiskers.move(to: CGPoint(x: 15.2, y: 42.1))
            whiskers.addQuadCurve(to: CGPoint(x: 6.8, y: 44.0), control: CGPoint(x: 10.6, y: 42.3))
            whiskers.move(to: CGPoint(x: 49.5, y: 39.4))
            whiskers.addQuadCurve(to: CGPoint(x: 58.8, y: 39.9), control: CGPoint(x: 54.5, y: 38.8))
            whiskers.move(to: CGPoint(x: 48.8, y: 42.1))
            whiskers.addQuadCurve(to: CGPoint(x: 57.2, y: 44.0), control: CGPoint(x: 53.4, y: 42.3))
            context.stroke(whiskers, with: .color(whiskerColor), style: StrokeStyle(lineWidth: whiskerWidth, lineCap: .round))
        }
    }

    private static func drawPupil(
        in context: inout GraphicsContext,
        cx: CGFloat,
        cy: CGFloat,
        rx: CGFloat,
        ry: CGFloat,
        tiltDegrees: Double
    ) {
        var pupilCtx = context
        pupilCtx.translateBy(x: cx, y: cy)
        pupilCtx.rotate(by: .degrees(tiltDegrees))
        let oval = Path(ellipseIn: CGRect(x: -rx, y: -ry, width: rx * 2, height: ry * 2))
        pupilCtx.fill(oval, with: .color(Color(red: 0x16 / 255.0, green: 0x14 / 255.0, blue: 0x12 / 255.0)))

        let catchMain = Path(ellipseIn: CGRect(x: -0.85 - 0.85, y: -1.7 - 0.85, width: 1.7, height: 1.7))
        context.fill(
            catchMain.applying(CGAffineTransform(translationX: cx, y: cy)),
            with: .color(Color(red: 1.0, green: 0xF6 / 255.0, blue: 0xEB / 255.0).opacity(0.82))
        )
        let catchSub = Path(ellipseIn: CGRect(x: 0.85 - 0.4, y: 1.55 - 0.4, width: 0.8, height: 0.8))
        context.fill(
            catchSub.applying(CGAffineTransform(translationX: cx, y: cy)),
            with: .color(Color(red: 1.0, green: 0xF6 / 255.0, blue: 0xEB / 255.0).opacity(0.45))
        )
    }
}

// MARK: - SeeCueCatHeadView

/// 纯原生 SwiftUI Canvas 绘制的 SeeCue 黑猫头像（支持四种情绪与减弱动态效果）。
public struct SeeCueCatHeadView: View {
    public let mood: SeeCueCatMood
    public let size: CGFloat
    private let staticEyesClosed: Bool?

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var colorScheme

    public init(mood: SeeCueCatMood = .idle, size: CGFloat = 44) {
        self.mood = mood
        self.size = size
        staticEyesClosed = nil
    }

    init(staticMood mood: SeeCueCatMood, size: CGFloat, eyesClosed: Bool = false) {
        self.mood = mood
        self.size = size
        staticEyesClosed = eyesClosed
    }

    public var body: some View {
        Group {
            if let staticEyesClosed {
                head(blink: staticEyesClosed && !reduceMotion ? 0.08 : 1)
            } else {
                TimelineView(.animation(paused: reduceMotion)) { timeline in
                    let t = reduceMotion ? 0 : timeline.date.timeIntervalSinceReferenceDate
                    head(
                        blink: reduceMotion ? 1 : CatGeometry.blinkScale(time: t),
                        earAngle: (reduceMotion || size < 26) ? .zero : .degrees(CatGeometry.earTwitchDegrees(time: t)),
                        tilt: mood == .thinking && !reduceMotion ? .degrees(sin(t * 2.1) * 3.5) : .zero,
                        scanX: mood == .thinking && !reduceMotion ? CGFloat(sin(t * 3.2) * 1.6) : 0
                    )
                }
            }
        }
        .frame(width: size, height: size * 56 / 64)
        .accessibilityHidden(true)
    }

    private func head(blink: CGFloat, earAngle: Angle = .zero, tilt: Angle = .zero, scanX: CGFloat = 0) -> some View {
        let fur = colorScheme == .dark ? Color(red: 0x0D / 255.0, green: 0x0B / 255.0, blue: 0x0A / 255.0) : Color(red: 0x1F / 255.0, green: 0x1B / 255.0, blue: 0x18 / 255.0)
        let outline = colorScheme == .dark ? Color(red: 0xFA / 255.0, green: 0xF5 / 255.0, blue: 0xEE / 255.0).opacity(0.20) : .clear
        let whisker = colorScheme == .dark ? Color(red: 0xFA / 255.0, green: 0xF5 / 255.0, blue: 0xEE / 255.0).opacity(0.36) : Color(red: 0x2A / 255.0, green: 0x23 / 255.0, blue: 0x1C / 255.0).opacity(0.34)
        let winkColor = Color(red: 0xFA / 255.0, green: 0xF5 / 255.0, blue: 0xEE / 255.0).opacity(0.92)

        return Canvas { context, canvasSize in
            context.scaleBy(x: canvasSize.width / 64.0, y: canvasSize.height / 56.0)
            context.translateBy(x: 32, y: 46)
            context.rotate(by: tilt)
            context.translateBy(x: -32, y: -46)

            CatGeometry.drawHead(
                in: &context,
                mood: mood,
                wink: false,
                pupilOffset: CGSize(width: scanX, height: mood == .observing ? 1.1 : 0),
                blinkScaleY: blink,
                earTwitchAngle: earAngle,
                outlineWidth: 1.2,
                whiskerWidth: 0.9,
                showWhiskers: size >= 26,
                furColor: fur,
                outlineColor: outline,
                whiskerColor: whisker,
                winkColor: winkColor
            )
        }
    }
}

// MARK: - SeeCueCatPeekView

/// 闪回提词输入框上方探头的 SeeCue 黑猫（左爪扶边、右爪递出折角小纸条、眨眼与输入时低头看字）。
public struct SeeCueCatPeekView: View {
    public let isObserving: Bool
    public let mood: SeeCueCatMood

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorScheme) private var colorScheme
    @State private var isPetted = false

    public init(isObserving: Bool = false, mood: SeeCueCatMood = .idle) {
        self.isObserving = isObserving
        self.mood = mood
    }

    public var body: some View {
        let isDark = colorScheme == .dark
        let fur = isDark ? Color(red: 0x0D / 255.0, green: 0x0B / 255.0, blue: 0x0A / 255.0) : Color(red: 0x1F / 255.0, green: 0x1B / 255.0, blue: 0x18 / 255.0)
        let furDeep = isDark ? Color(red: 0x0A / 255.0, green: 0x08 / 255.0, blue: 0x07 / 255.0) : Color(red: 0x17 / 255.0, green: 0x14 / 255.0, blue: 0x12 / 255.0)
        let outline = isDark ? Color(red: 0xFA / 255.0, green: 0xF5 / 255.0, blue: 0xEE / 255.0).opacity(0.20) : .clear
        let whisker = isDark ? Color(red: 0xFA / 255.0, green: 0xF5 / 255.0, blue: 0xEE / 255.0).opacity(0.36) : Color(red: 0x2A / 255.0, green: 0x23 / 255.0, blue: 0x1C / 255.0).opacity(0.34)
        let crease = Color(red: 0xFA / 255.0, green: 0xF5 / 255.0, blue: 0xEE / 255.0).opacity(isDark ? 0.22 : 0.18)
        let winkColor = Color(red: 0xFA / 255.0, green: 0xF5 / 255.0, blue: 0xEE / 255.0).opacity(0.92)
        let noteBg = isDark ? Color(red: 0x2A / 255.0, green: 0x25 / 255.0, blue: 0x21 / 255.0) : Color(red: 0xFA / 255.0, green: 0xF8 / 255.0, blue: 0xF5 / 255.0)
        let noteBorder = isDark ? Color(red: 0xFA / 255.0, green: 0xF5 / 255.0, blue: 0xEE / 255.0).opacity(0.22) : Color(red: 0x2A / 255.0, green: 0x23 / 255.0, blue: 0x1C / 255.0).opacity(0.18)
        let noteLine = isDark ? Color(red: 0xFA / 255.0, green: 0xF5 / 255.0, blue: 0xEE / 255.0).opacity(0.24) : Color(red: 0x2A / 255.0, green: 0x23 / 255.0, blue: 0x1C / 255.0).opacity(0.20)
        let terracotta = Color(red: 0xB8 / 255.0, green: 0x50 / 255.0, blue: 0x32 / 255.0)

        let effectiveMood: SeeCueCatMood = mood != .idle ? mood : (isObserving ? .observing : .idle)

        TimelineView(.animation(paused: reduceMotion)) { timeline in
            let t = reduceMotion ? 0 : timeline.date.timeIntervalSinceReferenceDate
            let breatheY: CGFloat = reduceMotion ? 0 : CGFloat(sin(t * 1.9) * 1.1)
            let tailDeg: Double = reduceMotion ? 0 : sin(t * 2.2) * 5.0
            let blink = reduceMotion ? 1.0 : CatGeometry.blinkScale(time: t)
            let earAngle: Angle = reduceMotion ? .zero : .degrees(CatGeometry.earTwitchDegrees(time: t))
            let headOffsetY: CGFloat = (isPetted && !reduceMotion) ? -2.2 : (effectiveMood == .thinking ? 2.2 : (isObserving ? 2.2 : 0))
            let headRotateDeg: Double = (isPetted && !reduceMotion) ? -6.0 : (effectiveMood == .thinking ? 2.0 : (isObserving ? -2.2 : -4.5))
            let pupilOffset = CGSize(width: 0, height: (isObserving || effectiveMood == .observing) ? 1.6 : 0)

            Canvas { context, size in
                context.scaleBy(x: size.width / 220.0, y: size.height / 116.0)

                // Tail clipped above top border (y=102)
                var tailClipCtx = context
                tailClipCtx.clip(to: Path(CGRect(x: 0, y: 0, width: 220, height: 102)))
                tailClipCtx.translateBy(x: 188, y: 102)
                tailClipCtx.rotate(by: .degrees(tailDeg))
                tailClipCtx.translateBy(x: -188, y: -102)
                let tail = CatGeometry.tailTip
                tailClipCtx.fill(tail, with: .color(furDeep))
                if isDark {
                    tailClipCtx.stroke(tail, with: .color(outline), style: StrokeStyle(lineWidth: 1.2, lineJoin: .round))
                }

                // Body / shoulders anchored behind y=102
                var body = Path()
                body.move(to: CGPoint(x: 48, y: 102))
                body.addCurve(to: CGPoint(x: 72, y: 78), control1: CGPoint(x: 52, y: 89), control2: CGPoint(x: 59, y: 80))
                body.addLine(to: CGPoint(x: 122, y: 80))
                body.addCurve(to: CGPoint(x: 141, y: 102), control1: CGPoint(x: 132, y: 82), control2: CGPoint(x: 138, y: 90))
                body.closeSubpath()
                context.fill(body, with: .color(furDeep))
                if isDark {
                    context.stroke(body, with: .color(outline), style: StrokeStyle(lineWidth: 1.2, lineJoin: .round))
                }

                // Breathing upper group
                var upper = context
                upper.translateBy(x: 0, y: breatheY)

                // Right arm reaching toward Cue Note
                var rArm = Path()
                rArm.move(to: CGPoint(x: 118, y: 83))
                rArm.addCurve(to: CGPoint(x: 146, y: 72.5), control1: CGPoint(x: 128, y: 82), control2: CGPoint(x: 137, y: 74))
                rArm.addCurve(to: CGPoint(x: 154, y: 81.5), control1: CGPoint(x: 152.5, y: 71.5), control2: CGPoint(x: 156.5, y: 76))
                rArm.addCurve(to: CGPoint(x: 136.5, y: 90), control1: CGPoint(x: 151.5, y: 86.5), control2: CGPoint(x: 143, y: 88))
                rArm.addCurve(to: CGPoint(x: 114, y: 96), control1: CGPoint(x: 128, y: 92.5), control2: CGPoint(x: 121, y: 95))
                rArm.closeSubpath()
                if isDark {
                    upper.stroke(rArm, with: .color(outline), style: StrokeStyle(lineWidth: 2.0, lineJoin: .round))
                }
                upper.fill(rArm, with: .color(fur))

                // Interactive Head
                var headCtx = upper
                headCtx.translateBy(x: 97, y: 54 + headOffsetY)
                headCtx.rotate(by: .degrees(headRotateDeg))
                headCtx.translateBy(x: -97, y: -54)
                headCtx.translateBy(x: 48, y: 8)
                headCtx.scaleBy(x: 1.56, y: 1.56)
                CatGeometry.drawHead(
                    in: &headCtx,
                    mood: effectiveMood,
                    wink: isPetted,
                    pupilOffset: pupilOffset,
                    blinkScaleY: blink,
                    earTwitchAngle: earAngle,
                    outlineWidth: 0.85,
                    whiskerWidth: 0.65,
                    showWhiskers: true,
                    furColor: fur,
                    outlineColor: outline,
                    whiskerColor: whisker,
                    winkColor: winkColor
                )

                // Folded terracotta-corner Cue Note
                var noteCtx = upper
                noteCtx.translateBy(x: 150, y: 71 + ((isPetted && !reduceMotion) ? 2.5 : 0))
                noteCtx.rotate(by: .degrees((isPetted && !reduceMotion) ? 15 : (effectiveMood == .thinking ? 14 : 12)))
                var sheet = Path()
                sheet.move(to: CGPoint(x: 0, y: 3))
                sheet.addArc(center: CGPoint(x: 3, y: 3), radius: 3, startAngle: .degrees(180), endAngle: .degrees(270), clockwise: false)
                sheet.addLine(to: CGPoint(x: 22.5, y: 0))
                sheet.addLine(to: CGPoint(x: 32, y: 9.5))
                sheet.addLine(to: CGPoint(x: 32, y: 33))
                sheet.addArc(center: CGPoint(x: 29, y: 33), radius: 3, startAngle: .degrees(0), endAngle: .degrees(90), clockwise: false)
                sheet.addLine(to: CGPoint(x: 3, y: 36))
                sheet.addArc(center: CGPoint(x: 3, y: 33), radius: 3, startAngle: .degrees(90), endAngle: .degrees(180), clockwise: false)
                sheet.closeSubpath()
                noteCtx.fill(sheet, with: .color(noteBg))
                noteCtx.stroke(sheet, with: .color(noteBorder), style: StrokeStyle(lineWidth: 1.2, lineJoin: .round))

                var fold = Path()
                fold.move(to: CGPoint(x: 22.5, y: 0))
                fold.addLine(to: CGPoint(x: 22.5, y: 7.8))
                fold.addArc(center: CGPoint(x: 24.2, y: 7.8), radius: 1.7, startAngle: .degrees(180), endAngle: .degrees(90), clockwise: true)
                fold.addLine(to: CGPoint(x: 32, y: 9.5))
                fold.closeSubpath()
                noteCtx.fill(fold, with: .color(terracotta))

                var lines = Path()
                lines.move(to: CGPoint(x: 6.5, y: 13))
                lines.addLine(to: CGPoint(x: 20, y: 13))
                lines.move(to: CGPoint(x: 6.5, y: 19.5))
                lines.addLine(to: CGPoint(x: 24.5, y: 19.5))
                lines.move(to: CGPoint(x: 6.5, y: 26))
                lines.addLine(to: CGPoint(x: 17.5, y: 26))
                noteCtx.stroke(lines, with: .color(noteLine), style: StrokeStyle(lineWidth: 2.0, lineCap: .round))

                // Right paw resting over note corner
                var rPaw = Path()
                rPaw.move(to: CGPoint(x: 138.5, y: 73))
                rPaw.addCurve(to: CGPoint(x: 155.5, y: 76.2), control1: CGPoint(x: 144.5, y: 69.8), control2: CGPoint(x: 154, y: 70.6))
                rPaw.addCurve(to: CGPoint(x: 144, y: 84.6), control1: CGPoint(x: 156.8, y: 80.8), control2: CGPoint(x: 151.4, y: 85.6))
                rPaw.addCurve(to: CGPoint(x: 137, y: 76.6), control1: CGPoint(x: 139.2, y: 83.9), control2: CGPoint(x: 136.5, y: 80.2))
                rPaw.closeSubpath()
                if isDark {
                    upper.stroke(rPaw, with: .color(outline), style: StrokeStyle(lineWidth: 2.0, lineJoin: .round))
                }
                upper.fill(rPaw, with: .color(fur))

                // Left paw anchored firmly over top edge (y=102 -> y=112)
                var lPaw = Path()
                lPaw.move(to: CGPoint(x: 62, y: 95))
                lPaw.addCurve(to: CGPoint(x: 88, y: 91.6), control1: CGPoint(x: 65.5, y: 87.8), control2: CGPoint(x: 78.5, y: 85.4))
                lPaw.addCurve(to: CGPoint(x: 91.2, y: 108), control1: CGPoint(x: 94.2, y: 95.6), control2: CGPoint(x: 95.8, y: 102.8))
                lPaw.addCurve(to: CGPoint(x: 68.8, y: 108.6), control1: CGPoint(x: 86.8, y: 112.8), control2: CGPoint(x: 75.8, y: 113))
                lPaw.addCurve(to: CGPoint(x: 62, y: 95), control1: CGPoint(x: 62.6, y: 104.8), control2: CGPoint(x: 60.2, y: 100))
                lPaw.closeSubpath()
                if isDark {
                    context.stroke(lPaw, with: .color(outline), style: StrokeStyle(lineWidth: 2.2, lineJoin: .round))
                }
                context.fill(lPaw, with: .color(fur))

                var pawCrease = Path()
                pawCrease.move(to: CGPoint(x: 63.8, y: 95.8))
                pawCrease.addCurve(to: CGPoint(x: 86.6, y: 92.6), control1: CGPoint(x: 67, y: 89.4), control2: CGPoint(x: 78, y: 87.4))
                context.stroke(pawCrease, with: .color(crease), style: StrokeStyle(lineWidth: 1.1, lineCap: .round))
            }
        }
        .frame(width: 220, height: 116)
        .contentShape(Rectangle())
        .onTapGesture {
            PlatformHaptics.lightImpact()
            withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.22)) {
                isPetted = true
            }
            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(1100))
                withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.22)) {
                    isPetted = false
                }
            }
        }
        .accessibilityHidden(true)
    }
}

// MARK: - SeeCueDotsView

/// SeeCue 经典三点标识：暖灰 · 暖灰 · 陶土琥珀。
public struct SeeCueDotsView: View {
    public let active: Bool
    public let dotSize: CGFloat

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public init(active: Bool = true, dotSize: CGFloat = 6) {
        self.active = active
        self.dotSize = dotSize
    }

    public var body: some View {
        TimelineView(.animation(paused: !active || reduceMotion)) { timeline in
            let t = (!active || reduceMotion) ? 0 : timeline.date.timeIntervalSinceReferenceDate
            HStack(spacing: 6) {
                ForEach(0..<3, id: \.self) { index in
                    let wave = (!active || reduceMotion) ? 1.0 : (0.55 + 0.45 * sin(t * 4.2 - Double(index) * 0.9))
                    Circle()
                        .fill(index == 2 ? SeeCueColor.accent : SeeCueColor.catDotMuted)
                        .frame(width: dotSize, height: dotSize)
                        .opacity(wave)
                        .scaleEffect((!active || reduceMotion) ? 1.0 : (0.85 + 0.15 * wave))
                }
            }
        }
        .accessibilityHidden(true)
    }
}
