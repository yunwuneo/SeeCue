"use client";

import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";

export type SeeCueCatMood = "observe" | "wink" | "thinking" | "alert";
export type SeeCueCatPeekMood = "peek" | "thinking" | "alert";

export interface SeeCueCatHeadProps {
  mood?: SeeCueCatMood;
  size?: number;
  className?: string;
  /** Hide ultra-fine whiskers & ear twitch for crisp micro rendering (e.g. 20px sidebar glyph). */
  minimal?: boolean;
  /** Enable gentle head tilt + eye-scan reading motion when mood === "thinking". */
  animated?: boolean;
  /** Switch right eye into a playful wink when parent `.group/brand` is hovered. */
  hoverWink?: boolean;
}

const HEAD_BASE_PATH =
  "M 32 15.5 C 27 15.5, 22.8 16.4, 20.6 17.3 Q 14.5 19.8, 10.8 25.4 C 8.2 30.8, 8.6 38.6, 13.6 44.2 C 18.2 49.4, 25.0 51.5, 32 51.5 C 39.0 51.5, 45.8 49.4, 50.4 44.2 C 55.4 38.6, 55.8 30.8, 53.2 25.4 Q 49.5 19.8, 43.4 17.3 C 41.2 16.4, 37 15.5, 32 15.5 Z";

const LEFT_EAR_PATH =
  "M 20.6 17.3 C 17.8 13.6, 14.9 9.5, 13.2 8.2 C 12.1 7.4, 10.9 8.1, 10.8 9.6 C 10.5 13.3, 10.4 20.6, 10.8 25.4 L 18.5 29.5 L 25.5 22 Z";

const RIGHT_EAR_PATH =
  "M 53.2 25.4 C 53.6 20.6, 53.5 13.3, 53.2 9.6 C 53.1 8.1, 51.9 7.4, 50.8 8.2 C 49.1 9.5, 46.2 13.6, 43.4 17.3 L 38.5 22 L 45.5 29.5 Z";

const HEAD_BASE_ALERT_PATH =
  "M 32 15.2 C 26.8 15.2, 22.6 16.2, 20.2 17.2 Q 14.3 19.7, 10.6 25.3 C 8.0 30.8, 8.5 38.7, 13.6 44.3 C 18.2 49.5, 25.0 51.5, 32 51.5 C 39.0 51.5, 45.8 49.5, 50.4 44.3 C 55.5 38.7, 56.0 30.8, 53.4 25.3 Q 49.7 19.7, 43.8 17.2 C 41.4 16.2, 37.2 15.2, 32 15.2 Z";

const LEFT_EAR_ALERT_PATH =
  "M 20.2 17.2 C 17.1 13.0, 13.8 8.2, 11.9 6.6 C 10.7 5.7, 9.4 6.5, 9.4 8.2 C 9.3 12.5, 9.8 20.2, 10.6 25.3 L 18.5 29.5 L 25.5 22 Z";

const RIGHT_EAR_ALERT_PATH =
  "M 53.4 25.3 C 54.2 20.2, 54.7 12.5, 54.6 8.2 C 54.6 6.5, 53.3 5.7, 52.1 6.6 C 50.2 8.2, 46.9 13.0, 43.8 17.2 L 38.5 22 L 45.5 29.5 Z";

const LEFT_EYE_PATH =
  "M 14.2 30.0 C 16.1 26.4, 23.2 27.3, 27.8 33.4 C 26.2 38.0, 19.0 38.5, 15.0 34.4 C 13.9 33.2, 13.5 31.4, 14.2 30.0 Z";

const RIGHT_EYE_PATH =
  "M 49.8 30.0 C 47.9 26.4, 40.8 27.3, 36.2 33.4 C 37.8 38.0, 45.0 38.5, 49.0 34.4 C 50.1 33.2, 50.5 31.4, 49.8 30.0 Z";

const RIGHT_WINK_PATH = "M 36.8 33.4 Q 42.6 35.4 48.2 31.6";

const TAIL_TIP_PATH =
  "M 184 106 C 185 96, 189 89, 194 82 C 197 77, 196 72, 199.5 69.5 C 203.5 67, 207.5 70.5, 205.5 76 C 203 82.5, 198 87, 195.5 93.5 C 194 97.5, 193.5 101.5, 193.5 106 Z";

const RIGHT_EAR_ORIGIN: React.CSSProperties = {
  transformBox: "view-box",
  transformOrigin: "48px 21px",
};

const LEFT_EYE_ORIGIN: React.CSSProperties = {
  transformBox: "view-box",
  transformOrigin: "21px 32.5px",
};

const RIGHT_EYE_ORIGIN: React.CSSProperties = {
  transformBox: "view-box",
  transformOrigin: "43px 32.5px",
};

const HEAD_THINK_ORIGIN: React.CSSProperties = {
  transformBox: "view-box",
  transformOrigin: "32px 46px",
};

const TAIL_ORIGIN: React.CSSProperties = {
  transformBox: "view-box",
  transformOrigin: "188px 102px",
};

function CatSilhouette({
  alert,
  outlineWidth,
  twitchEar,
}: {
  alert: boolean;
  outlineWidth: number;
  twitchEar: boolean;
}) {
  const headBase = alert ? HEAD_BASE_ALERT_PATH : HEAD_BASE_PATH;
  const leftEar = alert ? LEFT_EAR_ALERT_PATH : LEFT_EAR_PATH;
  const rightEar = alert ? RIGHT_EAR_ALERT_PATH : RIGHT_EAR_PATH;
  const earClass = twitchEar ? "motion-safe:animate-cat-ear-twitch" : undefined;

  return (
    <>
      {/* Pass 1: Unified seamless rim outline in dark mode (zero double-blending at ear root) */}
      <g
        className="opacity-0 dark:opacity-[0.16]"
        fill="#FAF5EE"
        stroke="#FAF5EE"
        strokeWidth={outlineWidth * 2}
        strokeLinejoin="round"
      >
        <path d={leftEar} />
        <g className={earClass} style={RIGHT_EAR_ORIGIN}>
          <path d={rightEar} />
        </g>
        <path d={headBase} />
      </g>

      {/* Pass 2: Clean opaque fur fill concealing internal ear roots */}
      <g fill="var(--nm-cat-fur)">
        <path d={leftEar} />
        <g className={earClass} style={RIGHT_EAR_ORIGIN}>
          <path d={rightEar} />
        </g>
        <path d={headBase} />
      </g>
    </>
  );
}

function PupilWithCatchlight({
  cx,
  cy,
  rx,
  ry,
  tilt,
}: {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  tilt: number;
}) {
  return (
    <>
      <ellipse
        cx={cx}
        cy={cy}
        rx={rx}
        ry={ry}
        fill="#161412"
        transform={`rotate(${tilt} ${cx} ${cy})`}
      />
      <circle cx={cx - 0.85} cy={cy - 1.7} r={0.85} fill="#FFF6EB" opacity={0.82} />
      <circle cx={cx + 0.85} cy={cy + 1.55} r={0.4} fill="#FFF6EB" opacity={0.45} />
    </>
  );
}

export function SeeCueCatHead({
  mood = "observe",
  size = 32,
  className,
  minimal = false,
  animated = false,
  hoverWink = false,
}: SeeCueCatHeadProps) {
  const uid = useId().replace(/:/g, "");
  const eyeGradL = `seecue-eye-l-${uid}`;
  const eyeGradR = `seecue-eye-r-${uid}`;
  const eyeClipL = `seecue-eclip-l-${uid}`;
  const eyeClipR = `seecue-eclip-r-${uid}`;

  const height = Math.round((size * 56) / 64);

  const leftPupil =
    mood === "thinking"
      ? { cx: 19.8, cy: 33.8, rx: 2.5, ry: 4.3 }
      : mood === "alert"
        ? { cx: 21.5, cy: 32.3, rx: 2.15, ry: 4.8 }
        : mood === "wink"
          ? { cx: 22.3, cy: 32.9, rx: 2.55, ry: 4.6 }
          : { cx: 23.2, cy: 32.8, rx: 2.55, ry: 4.6 };

  const rightPupil =
    mood === "thinking"
      ? { cx: 40.6, cy: 33.8, rx: 2.5, ry: 4.3 }
      : mood === "alert"
        ? { cx: 42.5, cy: 32.3, rx: 2.15, ry: 4.8 }
        : { cx: 43.8, cy: 32.8, rx: 2.55, ry: 4.6 };

  const eyeScaleY = mood === "alert" ? 1.07 : mood === "thinking" ? 0.96 : 1;
  const shouldBlink = mood === "observe" || mood === "thinking" || mood === "wink";
  const isThinkingAnimated = animated && mood === "thinking";
  const showHoverWink = hoverWink && mood !== "wink";

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 56"
      width={size}
      height={height}
      fill="none"
      className={cn("shrink-0 overflow-visible", className)}
      aria-hidden="true"
    >
      <defs>
        <radialGradient
          id={eyeGradL}
          cx="0.46"
          cy="0.68"
          r="0.72"
          gradientUnits="objectBoundingBox"
        >
          <stop offset="0%" stopColor="#F4A95D" />
          <stop offset="52%" stopColor="#E88B4B" />
          <stop offset="100%" stopColor="#B85032" />
        </radialGradient>
        <radialGradient
          id={eyeGradR}
          cx="0.54"
          cy="0.68"
          r="0.72"
          gradientUnits="objectBoundingBox"
        >
          <stop offset="0%" stopColor="#F4A95D" />
          <stop offset="52%" stopColor="#E88B4B" />
          <stop offset="100%" stopColor="#B85032" />
        </radialGradient>
        <clipPath id={eyeClipL}>
          <path d={LEFT_EYE_PATH} />
        </clipPath>
        <clipPath id={eyeClipR}>
          <path d={RIGHT_EYE_PATH} />
        </clipPath>
      </defs>

      <g
        className={cn(isThinkingAnimated && "motion-safe:animate-cat-head-think")}
        style={isThinkingAnimated ? HEAD_THINK_ORIGIN : undefined}
      >
        <CatSilhouette
          alert={mood === "alert"}
          outlineWidth={1.2}
          twitchEar={!minimal}
        />

        {/* Left Eye */}
        <g transform={`translate(21 32.5) scale(1 ${eyeScaleY}) translate(-21 -32.5)`}>
          <g
            className={cn(shouldBlink && "motion-safe:animate-cat-blink")}
            style={LEFT_EYE_ORIGIN}
          >
            <path d={LEFT_EYE_PATH} fill={`url(#${eyeGradL})`} />
            <g clipPath={`url(#${eyeClipL})`}>
              <g className={cn(isThinkingAnimated && "motion-safe:animate-cat-eye-scan")}>
                <PupilWithCatchlight
                  cx={leftPupil.cx}
                  cy={leftPupil.cy}
                  rx={leftPupil.rx}
                  ry={leftPupil.ry}
                  tilt={-8}
                />
              </g>
              {mood === "thinking" && (
                <path
                  d="M 12 24 H 30 V 29.8 C 25.4 30.8, 17.8 30.4, 12 28.4 Z"
                  fill="var(--nm-cat-fur)"
                />
              )}
            </g>
          </g>
        </g>

        {/* Right Eye */}
        {mood === "wink" ? (
          <path
            d={RIGHT_WINK_PATH}
            stroke="var(--nm-cat-wink)"
            strokeWidth="2.1"
            strokeLinecap="round"
            fill="none"
          />
        ) : (
          <>
            <g
              className={cn(
                showHoverWink &&
                  "transition-opacity duration-150 motion-reduce:transition-none group-hover/brand:opacity-0 group-focus-visible/brand:opacity-0"
              )}
            >
              <g transform={`translate(43 32.5) scale(1 ${eyeScaleY}) translate(-43 -32.5)`}>
                <g
                  className={cn(shouldBlink && "motion-safe:animate-cat-blink")}
                  style={RIGHT_EYE_ORIGIN}
                >
                  <path d={RIGHT_EYE_PATH} fill={`url(#${eyeGradR})`} />
                  <g clipPath={`url(#${eyeClipR})`}>
                    <g className={cn(isThinkingAnimated && "motion-safe:animate-cat-eye-scan")}>
                      <PupilWithCatchlight
                        cx={rightPupil.cx}
                        cy={rightPupil.cy}
                        rx={rightPupil.rx}
                        ry={rightPupil.ry}
                        tilt={8}
                      />
                    </g>
                    {mood === "thinking" && (
                      <path
                        d="M 34 24 H 52 V 29.8 C 46.2 30.8, 38.6 30.4, 34 28.4 Z"
                        fill="var(--nm-cat-fur)"
                      />
                    )}
                  </g>
                </g>
              </g>
            </g>

            {showHoverWink && (
              <path
                d={RIGHT_WINK_PATH}
                stroke="var(--nm-cat-wink)"
                strokeWidth="2.1"
                strokeLinecap="round"
                fill="none"
                className="opacity-0 transition-opacity duration-150 motion-reduce:transition-none group-hover/brand:opacity-100 group-focus-visible/brand:opacity-100"
              />
            )}
          </>
        )}

        {/* Tiny Terracotta Nose */}
        <path
          d="M 30.4 39.2 C 30.4 38.5, 33.6 38.5, 33.6 39.2 C 33.6 40.0, 32.6 40.8, 32 40.8 C 31.4 40.8, 30.4 40.0, 30.4 39.2 Z"
          fill="#C4562F"
        />

        {/* Delicate Whiskers */}
        {!minimal && (
          <g
            stroke="var(--nm-cat-whisker)"
            strokeWidth="0.9"
            strokeLinecap="round"
            fill="none"
          >
            <path d="M 14.5 39.4 Q 9.5 38.8 5.2 39.9" />
            <path d="M 15.2 42.1 Q 10.6 42.3 6.8 44.0" />
            <path d="M 49.5 39.4 Q 54.5 38.8 58.8 39.9" />
            <path d="M 48.8 42.1 Q 53.4 42.3 57.2 44.0" />
          </g>
        )}
      </g>
    </svg>
  );
}

export interface SeeCueCatPeekProps {
  mood?: SeeCueCatPeekMood;
  /** Lower head and gaze softly toward the composer while focused or typing. */
  lookingDown?: boolean;
  className?: string;
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Peeking SeeCue cat resting its left paw on the top edge of CueInputPane (y=102)
 * and handing out a folded terracotta-corner Cue Note with its right paw.
 */
export function SeeCueCatPeek({
  mood = "peek",
  lookingDown = false,
  className,
}: SeeCueCatPeekProps) {
  const uid = useId().replace(/:/g, "");
  const eyeGradL = `seecue-peek-eye-l-${uid}`;
  const eyeGradR = `seecue-peek-eye-r-${uid}`;
  const eyeClipL = `seecue-peek-eclip-l-${uid}`;
  const eyeClipR = `seecue-peek-eclip-r-${uid}`;
  const tailClip = `seecue-peek-tclip-${uid}`;

  const [petted, setPetted] = useState(false);
  const petTimerRef = useRef<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const leftPupilGroupRef = useRef<SVGGElement | null>(null);
  const rightPupilGroupRef = useRef<SVGGElement | null>(null);
  const lookingDownRef = useRef(lookingDown);
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const trackingActiveRef = useRef(false);

  lookingDownRef.current = lookingDown;

  const isThinking = mood === "thinking";
  const isAlert = mood === "alert";

  const applyPupilOffset = (dx: number, dy: number) => {
    const t = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`;
    if (leftPupilGroupRef.current) {
      leftPupilGroupRef.current.style.transform = t;
    }
    if (rightPupilGroupRef.current) {
      rightPupilGroupRef.current.style.transform = t;
    }
  };

  const resetPupilOffset = () => {
    if (leftPupilGroupRef.current) {
      leftPupilGroupRef.current.style.transform = "";
    }
    if (rightPupilGroupRef.current) {
      rightPupilGroupRef.current.style.transform = "";
    }
  };

  const updateGazeForPointer = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg || lookingDownRef.current) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const headCenterX = rect.left + rect.width * 0.445;
    const headCenterY = rect.top + rect.height * 0.46;
    const normX = clamp((clientX - headCenterX) / 260, -1, 1);
    const normY = clamp((clientY - headCenterY) / 240, -1, 1);

    const dx = normX * 2.0;
    const dy = normY < 0 ? normY * 1.1 : normY * 1.5;
    applyPupilOffset(dx, dy);
  };

  // Cleanup tap-to-wink timer
  useEffect(() => {
    return () => {
      if (petTimerRef.current !== null) {
        window.clearTimeout(petTimerRef.current);
      }
    };
  }, []);

  // Gentle pointer gaze tracking (fine pointer + no reduced motion)
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;

    const reducedMotionMq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const finePointerMq = window.matchMedia("(pointer: fine)");

    let rafId: number | null = null;
    let listening = false;

    const handlePointerMove = (event: PointerEvent) => {
      lastPointerRef.current = { x: event.clientX, y: event.clientY };
      if (lookingDownRef.current || rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (lastPointerRef.current) {
          updateGazeForPointer(lastPointerRef.current.x, lastPointerRef.current.y);
        }
      });
    };

    const syncListener = () => {
      const enabled = !reducedMotionMq.matches && finePointerMq.matches;
      trackingActiveRef.current = enabled;

      if (enabled && !listening) {
        window.addEventListener("pointermove", handlePointerMove, { passive: true });
        listening = true;
      } else if (!enabled && listening) {
        window.removeEventListener("pointermove", handlePointerMove);
        listening = false;
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        resetPupilOffset();
      }
    };

    syncListener();
    reducedMotionMq.addEventListener("change", syncListener);
    finePointerMq.addEventListener("change", syncListener);

    return () => {
      reducedMotionMq.removeEventListener("change", syncListener);
      finePointerMq.removeEventListener("change", syncListener);
      if (listening) {
        window.removeEventListener("pointermove", handlePointerMove);
      }
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Look down smoothly when focusing or typing inside the composer,
  // and re-sync right pupil immediately after a tap-to-wink ends.
  useEffect(() => {
    if (lookingDown) {
      applyPupilOffset(0, 1.45);
    } else if (trackingActiveRef.current && lastPointerRef.current) {
      updateGazeForPointer(lastPointerRef.current.x, lastPointerRef.current.y);
    } else {
      resetPupilOffset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookingDown, petted]);

  const handlePet = (event: React.MouseEvent<SVGGElement>) => {
    event.stopPropagation();
    setPetted(true);
    if (petTimerRef.current !== null) {
      window.clearTimeout(petTimerRef.current);
    }
    petTimerRef.current = window.setTimeout(() => {
      setPetted(false);
      petTimerRef.current = null;
    }, 1200);
  };

  const headCssTransform = petted
    ? "translateY(-2.4px) rotate(-6deg)"
    : isThinking
      ? "translateY(2.2px) rotate(2deg)"
      : isAlert
        ? "translateY(-1.5px) rotate(-3deg)"
        : lookingDown
          ? "translateY(1.5px) rotate(-2.5deg)"
          : "translateY(0px) rotate(-4.5deg)";

  const leftPupil = isThinking
    ? { cx: 20.6, cy: 33.9, rx: 2.5, ry: 4.3 }
    : isAlert
      ? { cx: 21.8, cy: 32.4, rx: 2.2, ry: 4.7 }
      : { cx: 23.0, cy: 32.9, rx: 2.55, ry: 4.6 };

  const rightPupil = isThinking
    ? { cx: 41.2, cy: 33.9, rx: 2.5, ry: 4.3 }
    : isAlert
      ? { cx: 42.6, cy: 32.4, rx: 2.2, ry: 4.7 }
      : { cx: 43.4, cy: 32.9, rx: 2.55, ry: 4.6 };

  const shouldBlink = !isAlert;

  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 220 116"
      width={220}
      height={116}
      fill="none"
      className={cn("pointer-events-none block shrink-0 overflow-visible", className)}
      aria-hidden="true"
    >
      <defs>
        <radialGradient
          id={eyeGradL}
          cx="0.46"
          cy="0.68"
          r="0.72"
          gradientUnits="objectBoundingBox"
        >
          <stop offset="0%" stopColor="#F4A95D" />
          <stop offset="52%" stopColor="#E88B4B" />
          <stop offset="100%" stopColor="#B85032" />
        </radialGradient>
        <radialGradient
          id={eyeGradR}
          cx="0.54"
          cy="0.68"
          r="0.72"
          gradientUnits="objectBoundingBox"
        >
          <stop offset="0%" stopColor="#F4A95D" />
          <stop offset="52%" stopColor="#E88B4B" />
          <stop offset="100%" stopColor="#B85032" />
        </radialGradient>
        <clipPath id={eyeClipL}>
          <path d={LEFT_EYE_PATH} />
        </clipPath>
        <clipPath id={eyeClipR}>
          <path d={RIGHT_EYE_PATH} />
        </clipPath>
        <clipPath id={tailClip}>
          <rect x="0" y="0" width="220" height="102" />
        </clipPath>
      </defs>

      {/* Swaying tail tip peeking up behind the composer top border (clipped at y=102) */}
      <g clipPath={`url(#${tailClip})`}>
        <g className="motion-safe:animate-cat-tail-sway" style={TAIL_ORIGIN}>
          <path
            d={TAIL_TIP_PATH}
            fill="var(--nm-cat-fur-deep)"
            stroke="var(--nm-cat-outline)"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </g>
      </g>

      {/* Body / Shoulders anchored behind the top border (y=102) */}
      <g
        className="pointer-events-auto cursor-pointer"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handlePet}
      >
        <path
          d="M 48 102 C 52 89, 59 80, 72 78 L 122 80 C 132 82, 138 90, 141 102 Z"
          fill="var(--nm-cat-fur-deep)"
          stroke="var(--nm-cat-outline)"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      </g>

      {/* Breathing upper group (head + right arm + cue note + right paw); left paw stays anchored */}
      <g className="motion-safe:animate-cat-breathe">
        {/* Right Arm reaching out to present the Cue Note */}
        <g
          className={cn(
            "pointer-events-auto cursor-pointer transition-transform duration-300 ease-out motion-reduce:transition-none",
            petted && "translate-y-[1.5px]"
          )}
          onMouseDown={(e) => e.preventDefault()}
          onClick={handlePet}
        >
          <path
            d="M 118 83 C 128 82, 137 74, 146 72.5 C 152.5 71.5, 156.5 76, 154 81.5 C 151.5 86.5, 143 88, 136.5 90 C 128 92.5, 121 95, 114 96 Z"
            fill="var(--nm-cat-fur)"
            stroke="var(--nm-cat-outline)"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </g>

        {/* Interactive Head (tap to wink!) */}
        <g
          className="pointer-events-auto cursor-pointer transition-transform duration-300 ease-out motion-reduce:transition-none"
          style={{
            transformBox: "view-box",
            transformOrigin: "97px 54px",
            transform: headCssTransform,
          }}
          onMouseDown={(e) => e.preventDefault()}
          onClick={handlePet}
        >
          <g transform="translate(48 8) scale(1.56)">
            <CatSilhouette
              alert={isAlert}
              outlineWidth={0.85}
              twitchEar
            />

            {/* Left Eye */}
            <g
              className={cn(shouldBlink && "motion-safe:animate-cat-blink")}
              style={LEFT_EYE_ORIGIN}
            >
              <path d={LEFT_EYE_PATH} fill={`url(#${eyeGradL})`} />
              <g clipPath={`url(#${eyeClipL})`}>
                <g
                  ref={leftPupilGroupRef}
                  className="transition-transform duration-150 ease-out motion-reduce:transition-none"
                >
                  <PupilWithCatchlight
                    cx={leftPupil.cx}
                    cy={leftPupil.cy}
                    rx={leftPupil.rx}
                    ry={leftPupil.ry}
                    tilt={-8}
                  />
                </g>
                {isThinking && (
                  <path
                    d="M 12 24 H 30 V 29.8 C 25.4 30.8, 17.8 30.4, 12 28.4 Z"
                    fill="var(--nm-cat-fur)"
                  />
                )}
              </g>
            </g>

            {/* Right Eye (playful wink when petted!) */}
            {petted ? (
              <path
                d={RIGHT_WINK_PATH}
                stroke="var(--nm-cat-wink)"
                strokeWidth="1.55"
                strokeLinecap="round"
                fill="none"
              />
            ) : (
              <g
                className={cn(shouldBlink && "motion-safe:animate-cat-blink")}
                style={RIGHT_EYE_ORIGIN}
              >
                <path d={RIGHT_EYE_PATH} fill={`url(#${eyeGradR})`} />
                <g clipPath={`url(#${eyeClipR})`}>
                  <g
                    ref={rightPupilGroupRef}
                    className="transition-transform duration-150 ease-out motion-reduce:transition-none"
                  >
                    <PupilWithCatchlight
                      cx={rightPupil.cx}
                      cy={rightPupil.cy}
                      rx={rightPupil.rx}
                      ry={rightPupil.ry}
                      tilt={8}
                    />
                  </g>
                  {isThinking && (
                    <path
                      d="M 34 24 H 52 V 29.8 C 46.2 30.8, 38.6 30.4, 34 28.4 Z"
                      fill="var(--nm-cat-fur)"
                    />
                  )}
                </g>
              </g>
            )}

            {/* Nose */}
            <path
              d="M 30.5 39.2 C 30.5 38.55, 33.5 38.55, 33.5 39.2 C 33.5 39.95, 32.55 40.75, 32 40.75 C 31.45 40.75, 30.5 39.95, 30.5 39.2 Z"
              fill="#C4562F"
            />

            {/* Whiskers */}
            <g
              stroke="var(--nm-cat-whisker)"
              strokeWidth="0.65"
              strokeLinecap="round"
              fill="none"
            >
              <path d="M 15.2 39.2 Q 9.2 38.6 4.4 39.8" />
              <path d="M 15.8 41.8 Q 10.4 42.1 6.2 43.9" />
              <path d="M 48.8 39.2 Q 54.8 38.6 59.6 39.8" />
              <path d="M 48.2 41.8 Q 53.6 42.1 57.8 43.9" />
            </g>
          </g>
        </g>

        {/* Cue Note handed across the composer top border (y=102 -> y=113) */}
        <g transform="translate(150 71) rotate(12)">
          <g
            className={cn(
              "transition-transform duration-300 ease-out motion-reduce:transition-none motion-safe:group-hover/composer:translate-y-[1.5px]",
              petted && "translate-y-[3px]"
            )}
          >
            <g
              className={cn(
                "transition-transform duration-300 ease-out motion-reduce:transition-none motion-safe:group-hover/composer:rotate-[2deg]",
                isThinking && "rotate-[2deg]",
                petted && "rotate-[3deg]"
              )}
              style={{ transformBox: "fill-box", transformOrigin: "0 0" }}
            >
              {/* Paper Sheet */}
              <path
                d="M 0 3 A 3 3 0 0 1 3 0 L 22.5 0 L 32 9.5 L 32 33 A 3 3 0 0 1 29 36 L 3 36 A 3 3 0 0 1 0 33 Z"
                fill="var(--nm-cat-note-bg)"
                stroke="var(--nm-cat-note-border)"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
              {/* Terracotta Folded Corner */}
              <path
                d="M 22.5 0 L 22.5 7.8 A 1.7 1.7 0 0 0 24.2 9.5 L 32 9.5 Z"
                fill="#B85032"
              />
              {/* Minimal Gray Lines */}
              <g
                stroke="var(--nm-cat-note-line)"
                strokeWidth="2.0"
                strokeLinecap="round"
              >
                <line x1="6.5" y1="13" x2="20" y2="13" />
                <line x1="6.5" y1="19.5" x2="24.5" y2="19.5" />
                <line x1="6.5" y1="26" x2="17.5" y2="26" />
              </g>
            </g>
          </g>
        </g>

        {/* Right Paw overlapping the top-left corner of the Cue Note */}
        <g
          className={cn(
            "pointer-events-auto cursor-pointer transition-transform duration-300 ease-out motion-reduce:transition-none",
            petted && "translate-y-[1.5px]"
          )}
          onMouseDown={(e) => e.preventDefault()}
          onClick={handlePet}
        >
          <path
            d="M 138.5 73 C 144.5 69.8, 154 70.6, 155.5 76.2 C 156.8 80.8, 151.4 85.6, 144 84.6 C 139.2 83.9, 136.5 80.2, 137 76.6 Z"
            fill="var(--nm-cat-fur)"
            stroke="var(--nm-cat-outline)"
            strokeWidth="1.1"
            strokeLinejoin="round"
          />
        </g>
      </g>

      {/* Left Paw anchored firmly over the top border of CueInputPane (y=102 -> y=112) */}
      <path
        d="M 62 95 C 65.5 87.8, 78.5 85.4, 88 91.6 C 94.2 95.6, 95.8 102.8, 91.2 108 C 86.8 112.8, 75.8 113, 68.8 108.6 C 62.6 104.8, 60.2 100, 62 95 Z"
        fill="var(--nm-cat-fur)"
        stroke="var(--nm-cat-outline)"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Subtle crease line defining the left paw over the dark shoulder */}
      <path
        d="M 63.8 95.8 C 67 89.4, 78 87.4, 86.6 92.6"
        stroke="var(--nm-cat-crease)"
        strokeWidth="1.1"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  );
}

export interface SeeCueDotsProps {
  active?: boolean;
  size?: "sm" | "md";
  className?: string;
}

/**
 * Signature SeeCue three-dot mark: warm gray · warm gray · terracotta accent.
 */
export function SeeCueDots({
  active = false,
  size = "md",
  className,
}: SeeCueDotsProps) {
  const dotClass = size === "sm" ? "size-1.5" : "size-2";
  return (
    <span
      className={cn("inline-flex items-center gap-1.5", className)}
      aria-hidden="true"
    >
      <span
        className={cn(
          "rounded-full bg-[var(--nm-cat-dot-muted)]",
          dotClass,
          active && "motion-safe:animate-cue-dot-pulse"
        )}
        style={active ? { animationDelay: "0ms" } : undefined}
      />
      <span
        className={cn(
          "rounded-full bg-[var(--nm-cat-dot-muted)]",
          dotClass,
          active && "motion-safe:animate-cue-dot-pulse"
        )}
        style={active ? { animationDelay: "180ms" } : undefined}
      />
      <span
        className={cn(
          "rounded-full bg-accent",
          dotClass,
          active && "motion-safe:animate-cue-dot-pulse"
        )}
        style={active ? { animationDelay: "360ms" } : undefined}
      />
    </span>
  );
}
