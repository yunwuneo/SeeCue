"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  listenPetEvent,
  PET_EVENTS,
  petBeginOrbDrag,
  petEndOrbDrag,
  petGetState,
  petMoveOrbDrag,
  petShowOrbContextMenu,
  petToggleSummon,
  type PetOrbMood,
  type PetOrbMoodPayload,
  type PetStateSnapshot,
} from "@/lib/desktop-pet-bridge";
import { SeeCueDots } from "@/components/SeeCueCat";

type IdleAct =
  | "rest"
  | "singleBlink"
  | "curiousLookAround"
  | "tailSwish"
  | "pawGroom"
  | "doubleBlinkAndEarTwitch"
  | "cozyYawn"
  | "microDoze";

const IDLE_SEQUENCE: ReadonlyArray<{ act: IdleAct; durationMs: number }> = [
  { act: "singleBlink", durationMs: 260 },
  { act: "curiousLookAround", durationMs: 2200 },
  { act: "tailSwish", durationMs: 1700 },
  { act: "pawGroom", durationMs: 1600 },
  { act: "doubleBlinkAndEarTwitch", durationMs: 820 },
  { act: "cozyYawn", durationMs: 1650 },
  { act: "curiousLookAround", durationMs: 2200 },
  { act: "tailSwish", durationMs: 1700 },
  { act: "microDoze", durationMs: 2700 },
];

const DRAG_THRESHOLD_PX = 5;

const LEFT_EAR_NORMAL =
  "M 35 27 C 31 21, 27.2 16, 24.5 14.5 C 23.2 13.7, 22 15, 22 16.7 C 21.8 24, 22.2 32, 23.5 38 Z";
const LEFT_INNER_NORMAL = "M 31.8 27.5 L 25.4 19.3 L 25.2 33.8 Z";
const LEFT_EAR_ALERT =
  "M 35 27 C 31 21, 27.2 12.7, 24.5 11.2 C 23.2 10.4, 22 11.7, 22 13.4 C 21.8 24, 22.2 32, 23.5 38 Z";
const LEFT_INNER_ALERT = "M 31.8 27.5 L 25.4 16.0 L 25.2 33.8 Z";

const RIGHT_EAR_NORMAL =
  "M 61 27 C 65 21, 68.8 16, 71.5 14.5 C 72.8 13.7, 74 15, 74 16.7 C 74.2 24, 73.8 32, 72.5 38 Z";
const RIGHT_INNER_NORMAL = "M 64.2 27.5 L 70.6 19.3 L 70.8 33.8 Z";
const RIGHT_EAR_ALERT =
  "M 61 27 C 65 21, 68.8 12.7, 71.5 11.2 C 72.8 10.4, 74 11.7, 74 13.4 C 74.2 24, 73.8 32, 72.5 38 Z";
const RIGHT_INNER_ALERT = "M 64.2 27.5 L 70.6 16.0 L 70.8 33.8 Z";

const HEAD_PATH =
  "M 48 24.5 C 33 24.5, 22.5 31.5, 22.5 40.5 C 22.5 55.5, 34.5 63.5, 48 63.5 C 61.5 63.5, 73.5 55.5, 73.5 40.5 C 73.5 31.5, 63 24.5, 48 24.5 Z";

const BODY_PATH =
  "M 34 54 C 27 61, 23.5 71, 24.5 80 C 25.2 88.5, 31 92.5, 38 92.5 L 61 92.5 C 68.5 92.5, 73.5 87.5, 72.5 79.5 C 71.5 70, 68 60.5, 62.5 54 Z";

const TAIL_PATH =
  "M 65 84 C 78 85.5, 88.5 78.5, 87.5 69 C 87 62, 85.5 57, 83.5 54.5 C 81.5 52.5, 78.2 54, 78.5 56.5 C 79.2 60, 80.8 64, 80.2 68.5 C 79.6 74, 73 78.5, 63 78 Z";

const LEFT_EYE_PATH =
  "M 29.4 40.6 C 32.4 36.6, 39.4 37.8, 42.8 43.2 C 40.6 48.0, 31.8 47.4, 29.4 40.6 Z";
const RIGHT_EYE_PATH =
  "M 66.6 40.6 C 63.6 36.6, 56.6 37.8, 53.2 43.2 C 55.4 48.0, 64.2 47.4, 66.6 40.6 Z";

export function DesktopPetOrb() {
  const uid = useId().replace(/:/g, "");
  const furGradId = `pet-fur-${uid}`;
  const chestGradId = `pet-chest-${uid}`;
  const irisGradId = `pet-iris-${uid}`;
  const shadowGradId = `pet-shadow-${uid}`;
  const glowGradId = `pet-glow-${uid}`;
  const eyeClipL = `pet-eclip-l-${uid}`;
  const eyeClipR = `pet-eclip-r-${uid}`;

  const [mood, setMood] = useState<PetOrbMood>("idle");
  const [panelOpen, setPanelOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isPressed, setIsPressed] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [idleAct, setIdleAct] = useState<IdleAct>("rest");
  const [reduceMotion, setReduceMotion] = useState(false);
  const [docHidden, setDocHidden] = useState(false);

  const dragRef = useRef<{
    active: boolean;
    startedDrag: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    rafId: number | null;
  }>({
    active: false,
    startedDrag: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    rafId: null,
  });

  const theaterTimerRef = useRef<number | null>(null);
  const theaterIndexRef = useRef(0);

  // Ensure transparent window flag is active even on hot reload
  useEffect(() => {
    document.documentElement.dataset.transparentWindow = "true";
    const syncDark = () => {
      setIsDark(document.documentElement.classList.contains("dark"));
    };
    syncDark();
    const observer = new MutationObserver(syncDark);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  // Track reduced-motion and visibility state
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const syncMotion = () => setReduceMotion(Boolean(mq?.matches));
    syncMotion();
    mq?.addEventListener("change", syncMotion);

    const syncVis = () => setDocHidden(document.hidden);
    syncVis();
    document.addEventListener("visibilitychange", syncVis);

    return () => {
      mq?.removeEventListener("change", syncMotion);
      document.removeEventListener("visibilitychange", syncVis);
    };
  }, []);

  // Subscribe to Rust pet state & mood events
  useEffect(() => {
    let active = true;
    void petGetState().then((snap) => {
      if (!active || !snap) return;
      setMood(snap.mood || "idle");
      setPanelOpen(Boolean(snap.panelOpen));
    });

    const unlisteners: Array<() => void> = [];
    void listenPetEvent<PetStateSnapshot>(PET_EVENTS.stateChanged, (snap) => {
      if (!active || !snap) return;
      setMood(snap.mood || "idle");
      setPanelOpen(Boolean(snap.panelOpen));
    }).then((fn) => {
      if (!active) {
        fn();
        return;
      }
      unlisteners.push(fn);
    });

    void listenPetEvent<PetOrbMoodPayload>(PET_EVENTS.orbMood, (payload) => {
      if (!active || !payload) return;
      setMood(payload.mood || "idle");
    }).then((fn) => {
      if (!active) {
        fn();
        return;
      }
      unlisteners.push(fn);
    });

    return () => {
      active = false;
      for (const fn of unlisteners) fn();
    };
  }, []);

  // Low-power single setTimeout 9-act idle theater scheduler (NO 60fps rAF loop)
  useEffect(() => {
    const clearTheater = () => {
      if (theaterTimerRef.current !== null) {
        window.clearTimeout(theaterTimerRef.current);
        theaterTimerRef.current = null;
      }
    };

    const shouldRun =
      mood === "idle" &&
      !isHovered &&
      !isDragging &&
      !isPressed &&
      !reduceMotion &&
      !docHidden;

    if (!shouldRun) {
      clearTheater();
      setIdleAct("rest");
      return;
    }

    const scheduleNext = (delayMs: number) => {
      clearTheater();
      theaterTimerRef.current = window.setTimeout(() => {
        const entry = IDLE_SEQUENCE[theaterIndexRef.current % IDLE_SEQUENCE.length];
        const actIndex = theaterIndexRef.current;
        theaterIndexRef.current = (theaterIndexRef.current + 1) % IDLE_SEQUENCE.length;
        setIdleAct(entry.act);

        theaterTimerRef.current = window.setTimeout(() => {
          setIdleAct("rest");
          const restMs = (actIndex + 1) % 3 === 0 ? 3600 : 2500;
          scheduleNext(restMs);
        }, entry.durationMs);
      }, delayMs);
    };

    scheduleNext(1800);
    return clearTheater;
  }, [mood, isHovered, isDragging, isPressed, reduceMotion, docHidden]);

  const stopDragRaf = useCallback(() => {
    if (dragRef.current.rafId !== null) {
      window.cancelAnimationFrame(dragRef.current.rafId);
      dragRef.current.rafId = null;
    }
  }, []);

  useEffect(() => {
    return () => stopDragRaf();
  }, [stopDragRaf]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsPressed(true);
    dragRef.current = {
      active: true,
      startedDrag: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      rafId: null,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    const dist = Math.hypot(e.clientX - state.startX, e.clientY - state.startY);
    if (!state.startedDrag && dist >= DRAG_THRESHOLD_PX) {
      state.startedDrag = true;
      setIsDragging(true);
      void petBeginOrbDrag();
    }

    if (state.startedDrag && state.rafId === null) {
      state.rafId = window.requestAnimationFrame(() => {
        dragRef.current.rafId = null;
        if (dragRef.current.active && dragRef.current.startedDrag) {
          void petMoveOrbDrag();
        }
      });
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const state = dragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    stopDragRaf();
    const wasDragging = state.startedDrag;
    dragRef.current = {
      active: false,
      startedDrag: false,
      pointerId: -1,
      startX: 0,
      startY: 0,
      rafId: null,
    };
    setIsPressed(false);
    setIsDragging(false);

    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }

    if (wasDragging) {
      void petEndOrbDrag();
    } else if (!cancelled) {
      void petToggleSummon();
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    void petShowOrbContextMenu();
  };

  // Wallpaper-independent sculpture colors
  const furTop = isDark ? "#201C19" : "#2A2420";
  const furMid = isDark ? "#13100E" : "#1B1714";
  const furDeep = isDark ? "#0B0908" : "#120F0D";
  const rimStroke = isDark
    ? isHovered
      ? "rgb(250 243 232 / 0.40)"
      : "rgb(250 243 232 / 0.28)"
    : isHovered
      ? "rgb(255 251 245 / 0.46)"
      : "rgb(255 251 245 / 0.28)";
  const chestOpacity = isDark ? 0.06 : 0.08;
  const whiskerStroke = isDark
    ? "rgb(250 245 238 / 0.44)"
    : "rgb(140 128 116 / 0.56)";
  const shadowOpacity = isDragging ? 0.08 : isHovered ? 0.24 : 0.20;
  const svgDropShadow = isDark
    ? "drop-shadow(0 1px 1.5px rgb(0 0 0 / 0.28))"
    : "drop-shadow(0 1px 1.2px rgb(20 15 12 / 0.16))";

  const isAlert = mood === "alert";
  const isThinking = mood === "thinking";
  const isObserving = mood === "observing";
  const showCueNote =
    isObserving || (isHovered && mood === "idle" && !isDragging);
  const showWink = isHovered && mood === "idle" && !isDragging && !isPressed;
  const showHappyEyes = idleAct === "pawGroom" || idleAct === "cozyYawn";
  const showThinkingCapsule = isThinking && !panelOpen;

  const baseHeadRotate = isDragging
    ? 0
    : isHovered
      ? -4.5
      : isObserving
        ? -2.0
        : isThinking
          ? 4.5
          : 0;
  const baseTailRotate = isDragging
    ? 0
    : isHovered
      ? 11
      : isObserving
        ? 6
        : 0;

  const pupilOffset = isObserving
    ? { x: 0, y: 1.1 }
    : isThinking
      ? { x: 1.4, y: -0.7 }
      : { x: 0, y: 0 };

  const eyeBaseScaleY = isAlert ? 1.08 : isThinking ? 0.86 : 1.0;

  const containerTransform = isDragging
    ? "scale(1.05) translateY(-4px) rotate(-4.5deg)"
    : isPressed
      ? "scale(0.94) translateY(1.5px)"
      : isHovered
        ? "scale(1.03) translateY(-1.5px) rotate(-1.5deg)"
        : "scale(1) translateY(0px) rotate(0deg)";

  const containerTransition = isDragging
    ? "transform 120ms ease-out"
    : isPressed
      ? "transform 100ms ease-out"
      : "transform 260ms cubic-bezier(0.22, 1.2, 0.36, 1)";

  const canBreathe =
    !reduceMotion && !docHidden && !isDragging && !isAlert;

  return (
    <div
      className="pet-cat-orb relative flex h-[88px] w-[84px] cursor-pointer items-center justify-center overflow-hidden bg-transparent select-none touch-none"
      data-mood={mood}
      data-idle-act={mood === "idle" && !isHovered && !isDragging ? idleAct : "rest"}
      role="button"
      tabIndex={0}
      aria-label="SeeCue 黑猫桌宠，点击截屏召唤，右键打开菜单"
      onPointerEnter={() => setIsHovered(true)}
      onPointerLeave={() => {
        if (!dragRef.current.active) setIsHovered(false);
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
      onContextMenu={handleContextMenu}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          void petToggleSummon();
        }
      }}
    >
      {/* Thinking three-dot capsule badge when panel is collapsed */}
      {showThinkingCapsule && (
        <div
          className="pointer-events-none absolute top-[1px] left-1/2 z-20 -translate-x-1/2 rounded-full border border-line-strong bg-elevated/92 px-[7px] py-[4px] shadow-[0_2px_8px_rgb(28_22_18/0.14)] backdrop-blur-md"
          aria-hidden="true"
        >
          <SeeCueDots active size="sm" className="gap-[3px] [&>span]:size-[4.5px]" />
        </div>
      )}

      <div
        className="flex h-[88px] w-[84px] items-center justify-center"
        style={{
          transformOrigin: "50% 100%",
          transform: containerTransform,
          transition: containerTransition,
        }}
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 100 104"
          width={84}
          height={88}
          fill="none"
          style={{ filter: svgDropShadow }}
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id={furGradId}
              x1="44"
              y1="14"
              x2="56"
              y2="94"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor={furTop} />
              <stop offset="50%" stopColor={furMid} />
              <stop offset="100%" stopColor={furDeep} />
            </linearGradient>

            <radialGradient id={chestGradId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#FAF2E6" stopOpacity={chestOpacity} />
              <stop offset="100%" stopColor="#FAF2E6" stopOpacity={0} />
            </radialGradient>

            <radialGradient id={irisGradId} cx="48%" cy="62%" r="60%">
              <stop offset="0%" stopColor="#FFE69C" />
              <stop offset="52%" stopColor="#EDA63A" />
              <stop offset="100%" stopColor="#B86116" />
            </radialGradient>

            <radialGradient id={shadowGradId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#16110C" stopOpacity={shadowOpacity} />
              <stop offset="100%" stopColor="#16110C" stopOpacity={0} />
            </radialGradient>

            <radialGradient id={glowGradId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#C85833" stopOpacity={0.24} />
              <stop offset="100%" stopColor="#C85833" stopOpacity={0} />
            </radialGradient>

            <clipPath id={eyeClipL}>
              <path d={LEFT_EYE_PATH} />
            </clipPath>
            <clipPath id={eyeClipR}>
              <path d={RIGHT_EYE_PATH} />
            </clipPath>
          </defs>

          {/* 1. Floor contact shadow + hover warm glow */}
          <g id="layer-floor-shadow">
            {isHovered && !isDragging && (
              <ellipse cx="49" cy="93.5" rx="29" ry="5.5" fill={`url(#${glowGradId})`} />
            )}
            <ellipse
              cx="49"
              cy={isDragging ? 96.75 : 94.25}
              rx={isDragging ? 23 : 30}
              ry={isDragging ? 3.25 : 4.75}
              fill={`url(#${shadowGradId})`}
            />
          </g>

          {/* 2. Tail */}
          <g
            id="layer-tail"
            style={{
              transformBox: "view-box",
              transformOrigin: "68px 85px",
              transform: `rotate(${baseTailRotate}deg)`,
              transition: "transform 220ms ease-out",
            }}
          >
            <g
              data-pet-part="tail-act"
              style={{ transformBox: "view-box", transformOrigin: "68px 85px" }}
            >
              <path
                d={TAIL_PATH}
                fill={furDeep}
                stroke={rimStroke}
                strokeWidth="1.05"
                strokeLinejoin="round"
              />
            </g>
          </g>

          {/* 3. Body + Chest Sheen */}
          <g
            id="layer-body"
            className={canBreathe ? "pet-cat-breathe-body" : undefined}
            style={{ transformBox: "view-box", transformOrigin: "48px 92.5px" }}
          >
            <path
              d={BODY_PATH}
              fill={`url(#${furGradId})`}
              stroke={rimStroke}
              strokeWidth="1.05"
              strokeLinejoin="round"
            />
            <ellipse cx="48" cy="71" rx="8.5" ry="9.5" fill={`url(#${chestGradId})`} />
          </g>

          {/* 4. Resting front paws */}
          <g id="layer-paws">
            <rect
              x="49"
              y="84.5"
              width="11.5"
              height="8.8"
              rx="4.4"
              fill={furTop}
              stroke="rgb(250 245 238 / 0.18)"
              strokeWidth="0.9"
            />
            <rect
              x="35.5"
              y="84.5"
              width="11.5"
              height="8.8"
              rx="4.4"
              fill={furTop}
              stroke="rgb(250 245 238 / 0.18)"
              strokeWidth="0.9"
              opacity={idleAct === "pawGroom" ? 0 : 1}
            />
          </g>

          {/* 5. Signature folded Cue Note */}
          {showCueNote && (
            <g id="layer-cue-note" transform="translate(62.5 73.5) rotate(10)">
              <path
                d="M 0 2 Q 0 0 2 0 L 11.5 0 L 16.5 5 L 16.5 17 Q 16.5 19 14.5 19 L 2 19 Q 0 19 0 17 Z"
                fill={isDark ? "#2F2924" : "#FDFBF7"}
                stroke={isDark ? "rgb(250 245 238 / 0.28)" : "rgb(42 35 28 / 0.20)"}
                strokeWidth="0.9"
                strokeLinejoin="round"
              />
              <path d="M 11.5 0 L 11.5 5 L 16.5 5 Z" fill="#C85833" />
              <g
                stroke={isDark ? "rgb(250 245 238 / 0.34)" : "rgb(113 104 95 / 0.42)"}
                strokeWidth="1.2"
                strokeLinecap="round"
              >
                <line x1="3.5" y1="8.5" x2="11.5" y2="8.5" />
                <line x1="3.5" y1="13" x2="13" y2="13" />
              </g>
            </g>
          )}

          {/* 6. Head shell (breathe + mood tilt + idle act + think sway) */}
          <g
            id="layer-head"
            className={canBreathe ? "pet-cat-breathe-head" : undefined}
            style={{ transformBox: "view-box", transformOrigin: "48px 46px" }}
          >
            <g
              className={isThinking && !reduceMotion && !docHidden ? "pet-cat-think-sway" : undefined}
              style={{ transformBox: "view-box", transformOrigin: "48px 46px" }}
            >
              <g
                style={{
                  transformBox: "view-box",
                  transformOrigin: "48px 46px",
                  transform: `rotate(${baseHeadRotate}deg)`,
                  transition: "transform 180ms ease-out",
                }}
              >
                <g
                  data-pet-part="head-act"
                  style={{ transformBox: "view-box", transformOrigin: "48px 46px" }}
                >
                  {/* Left ear */}
                  <g>
                    <path
                      d={isAlert ? LEFT_EAR_ALERT : LEFT_EAR_NORMAL}
                      fill={`url(#${furGradId})`}
                      stroke={rimStroke}
                      strokeWidth="1.05"
                      strokeLinejoin="round"
                    />
                    <path
                      d={isAlert ? LEFT_INNER_ALERT : LEFT_INNER_NORMAL}
                      fill="#4D2D24"
                      opacity="0.88"
                    />
                  </g>

                  {/* Right ear (twitches independently) */}
                  <g
                    data-pet-part="right-ear"
                    style={{ transformBox: "view-box", transformOrigin: "64px 28px" }}
                  >
                    <path
                      d={isAlert ? RIGHT_EAR_ALERT : RIGHT_EAR_NORMAL}
                      fill={`url(#${furGradId})`}
                      stroke={rimStroke}
                      strokeWidth="1.05"
                      strokeLinejoin="round"
                    />
                    <path
                      d={isAlert ? RIGHT_INNER_ALERT : RIGHT_INNER_NORMAL}
                      fill="#4D2D24"
                      opacity="0.88"
                    />
                  </g>

                  {/* Head silhouette */}
                  <path
                    d={HEAD_PATH}
                    fill={`url(#${furGradId})`}
                    stroke={rimStroke}
                    strokeWidth="1.05"
                    strokeLinejoin="round"
                  />

                  {/* 7. Eyes */}
                  <g id="layer-eyes">
                    {/* Left eye */}
                    {showHappyEyes ? (
                      <path
                        d="M 30.6 43.2 Q 36.2 38.0 41.8 43.0"
                        stroke="#FFE29A"
                        strokeWidth="2.1"
                        strokeLinecap="round"
                        fill="none"
                      />
                    ) : (
                      <g
                        data-pet-part="eye-lid"
                        style={{
                          transformBox: "view-box",
                          transformOrigin: "36.2px 42.2px",
                        }}
                      >
                        <g
                          transform={`translate(36.2 42.2) scale(1 ${eyeBaseScaleY}) translate(-36.2 -42.2)`}
                        >
                          <path d={LEFT_EYE_PATH} fill={`url(#${irisGradId})`} />
                          <g clipPath={`url(#${eyeClipL})`}>
                            <g
                              data-pet-part="pupil"
                              style={{
                                transform: `translate(${pupilOffset.x}px, ${pupilOffset.y}px)`,
                                transition: "transform 180ms ease-out",
                              }}
                            >
                              <ellipse cx="36.2" cy="42.2" rx="2.9" ry="4.1" fill="#151210" />
                              <circle cx="35.35" cy="40.35" r="1.15" fill="#FFF8EE" opacity="0.92" />
                              <circle cx="37.55" cy="43.95" r="0.55" fill="#FFF8EE" opacity="0.50" />
                            </g>
                            {isThinking && (
                              <rect x="28.2" y="36.2" width="16" height="5.2" fill={furTop} />
                            )}
                          </g>
                        </g>
                      </g>
                    )}

                    {/* Right eye */}
                    {showHappyEyes ? (
                      <path
                        d="M 54.2 43.0 Q 59.8 38.0 65.4 43.2"
                        stroke="#FFE29A"
                        strokeWidth="2.1"
                        strokeLinecap="round"
                        fill="none"
                      />
                    ) : showWink ? (
                      <path
                        d="M 53.6 43.0 Q 59.6 46.2 65.4 41.2"
                        stroke="#FFE29A"
                        strokeWidth="2.1"
                        strokeLinecap="round"
                        fill="none"
                      />
                    ) : (
                      <g
                        data-pet-part="eye-lid"
                        style={{
                          transformBox: "view-box",
                          transformOrigin: "59.8px 42.2px",
                        }}
                      >
                        <g
                          transform={`translate(59.8 42.2) scale(1 ${eyeBaseScaleY}) translate(-59.8 -42.2)`}
                        >
                          <path d={RIGHT_EYE_PATH} fill={`url(#${irisGradId})`} />
                          <g clipPath={`url(#${eyeClipR})`}>
                            <g
                              data-pet-part="pupil"
                              style={{
                                transform: `translate(${pupilOffset.x}px, ${pupilOffset.y}px)`,
                                transition: "transform 180ms ease-out",
                              }}
                            >
                              <ellipse cx="59.8" cy="42.2" rx="2.9" ry="4.1" fill="#151210" />
                              <circle cx="58.95" cy="40.35" r="1.15" fill="#FFF8EE" opacity="0.92" />
                              <circle cx="61.15" cy="43.95" r="0.55" fill="#FFF8EE" opacity="0.50" />
                            </g>
                            {isThinking && (
                              <rect x="51.8" y="36.2" width="16" height="5.2" fill={furTop} />
                            )}
                          </g>
                        </g>
                      </g>
                    )}
                  </g>

                  {/* 8. Terracotta nose & mouth / yawn mouth */}
                  <g id="layer-nose-mouth">
                    <path
                      d="M 45.8 49.4 C 46.5 48.5, 49.5 48.5, 50.2 49.4 C 50.2 50.6, 48.9 51.6, 48.0 51.6 C 47.1 51.6, 45.8 50.6, 45.8 49.4 Z"
                      fill="#C85833"
                    />
                    <path
                      d="M 44.2 53.0 Q 46.2 54.4 48.0 52.3 Q 49.8 54.4 51.8 53.0"
                      stroke="rgb(250 242 232 / 0.32)"
                      strokeWidth="1.0"
                      strokeLinecap="round"
                      fill="none"
                      opacity={idleAct === "cozyYawn" ? 0.15 : 1}
                    />
                    <g
                      data-pet-part="yawn-mouth"
                      opacity="0"
                      style={{ transformBox: "view-box", transformOrigin: "48px 56.3px" }}
                    >
                      <ellipse cx="48" cy="56.3" rx="3.6" ry="3.9" fill="rgb(184 78 70 / 0.92)" />
                      <ellipse cx="48" cy="58.6" rx="2.45" ry="1.48" fill="rgb(230 138 122 / 0.90)" />
                    </g>
                  </g>

                  {/* 9. Whiskers */}
                  <g
                    id="layer-whiskers"
                    stroke={whiskerStroke}
                    strokeWidth="1.0"
                    strokeLinecap="round"
                    fill="none"
                  >
                    <path d="M 27.5 48.8 Q 20.5 47.5 14.5 48.4" />
                    <path d="M 28.2 52.0 Q 22.0 52.4 16.5 54.2" />
                    <path d="M 68.5 48.8 Q 75.5 47.5 81.5 48.4" />
                    <path d="M 67.8 52.0 Q 74.0 52.4 79.5 54.2" />
                  </g>
                </g>
              </g>
            </g>
          </g>

          {/* 10. Lifted grooming paw overlay */}
          <g
            id="layer-lifted-paw"
            data-pet-part="lifted-paw"
            opacity="0"
            style={{ transformBox: "view-box", transformOrigin: "41.25px 88.9px" }}
          >
            <rect
              x="35.5"
              y="84.5"
              width="11.5"
              height="8.8"
              rx="4.4"
              fill={furTop}
              stroke="rgb(250 245 238 / 0.20)"
              strokeWidth="0.9"
            />
            <ellipse cx="41.3" cy="88.7" rx="1.8" ry="1.4" fill="rgb(200 88 51 / 0.72)" />
          </g>

          {/* 11. Alert dot overlay */}
          {isAlert && (
            <g id="layer-status-overlays">
              <circle
                cx="78.5"
                cy="18.5"
                r="4.5"
                fill="#C85833"
                stroke="rgb(253 251 247 / 0.90)"
                strokeWidth="1.4"
              />
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
