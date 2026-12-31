// Exact SVG port of src/components/SeeCueCat.tsx with shared gaze tracking,
// priority mood state machine, tap-to-wink, and Cue Note speech bubbles.

import { subscribePointer, lastPointer, reducedMotion, finePointer } from './motion.js';
import { observe } from './reveal.js';
import { announce } from './clipboard.js';

const HEAD_BASE_PATH =
  'M 32 15.5 C 27 15.5, 22.8 16.4, 20.6 17.3 Q 14.5 19.8, 10.8 25.4 C 8.2 30.8, 8.6 38.6, 13.6 44.2 C 18.2 49.4, 25.0 51.5, 32 51.5 C 39.0 51.5, 45.8 49.4, 50.4 44.2 C 55.4 38.6, 55.8 30.8, 53.2 25.4 Q 49.5 19.8, 43.4 17.3 C 41.2 16.4, 37 15.5, 32 15.5 Z';

const LEFT_EAR_PATH =
  'M 20.6 17.3 C 17.8 13.6, 14.9 9.5, 13.2 8.2 C 12.1 7.4, 10.9 8.1, 10.8 9.6 C 10.5 13.3, 10.4 20.6, 10.8 25.4 L 18.5 29.5 L 25.5 22 Z';

const RIGHT_EAR_PATH =
  'M 53.2 25.4 C 53.6 20.6, 53.5 13.3, 53.2 9.6 C 53.1 8.1, 51.9 7.4, 50.8 8.2 C 49.1 9.5, 46.2 13.6, 43.4 17.3 L 38.5 22 L 45.5 29.5 Z';

const HEAD_BASE_ALERT_PATH =
  'M 32 15.2 C 26.8 15.2, 22.6 16.2, 20.2 17.2 Q 14.3 19.7, 10.6 25.3 C 8.0 30.8, 8.5 38.7, 13.6 44.3 C 18.2 49.5, 25.0 51.5, 32 51.5 C 39.0 51.5, 45.8 49.5, 50.4 44.3 C 55.5 38.7, 56.0 30.8, 53.4 25.3 Q 49.7 19.7, 43.8 17.2 C 41.4 16.2, 37.2 15.2, 32 15.2 Z';

const LEFT_EAR_ALERT_PATH =
  'M 20.2 17.2 C 17.1 13.0, 13.8 8.2, 11.9 6.6 C 10.7 5.7, 9.4 6.5, 9.4 8.2 C 9.3 12.5, 9.8 20.2, 10.6 25.3 L 18.5 29.5 L 25.5 22 Z';

const RIGHT_EAR_ALERT_PATH =
  'M 53.4 25.3 C 54.2 20.2, 54.7 12.5, 54.6 8.2 C 54.6 6.5, 53.3 5.7, 52.1 6.6 C 50.2 8.2, 46.9 13.0, 43.8 17.2 L 38.5 22 L 45.5 29.5 Z';

const LEFT_EYE_PATH =
  'M 14.2 30.0 C 16.1 26.4, 23.2 27.3, 27.8 33.4 C 26.2 38.0, 19.0 38.5, 15.0 34.4 C 13.9 33.2, 13.5 31.4, 14.2 30.0 Z';

const RIGHT_EYE_PATH =
  'M 49.8 30.0 C 47.9 26.4, 40.8 27.3, 36.2 33.4 C 37.8 38.0, 45.0 38.5, 49.0 34.4 C 50.1 33.2, 50.5 31.4, 49.8 30.0 Z';

const RIGHT_WINK_PATH = 'M 36.8 33.4 Q 42.6 35.4 48.2 31.6';

const TAIL_TIP_PATH =
  'M 184 106 C 185 96, 189 89, 194 82 C 197 77, 196 72, 199.5 69.5 C 203.5 67, 207.5 70.5, 205.5 76 C 203 82.5, 198 87, 195.5 93.5 C 194 97.5, 193.5 101.5, 193.5 106 Z';

const PET_LINES = [
  '我在看呢',
  '先读懂，再开口',
  '留点白，TA 会接的',
  '这句挺像你',
  '别急，慢慢挑',
];

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

let uidCounter = 0;
function nextUid(prefix) {
  uidCounter += 1;
  return `${prefix}-${uidCounter}`;
}

function silhouetteMarkup(outlineWidth) {
  return `
    <g class="cat-rim" fill="#FAF5EE" stroke="#FAF5EE" stroke-width="${outlineWidth * 2}" stroke-linejoin="round">
      <path class="js-ear-l" d="${LEFT_EAR_PATH}" />
      <g class="cat-ear-twitch" style="transform-box:view-box;transform-origin:48px 21px">
        <path class="js-ear-r" d="${RIGHT_EAR_PATH}" />
      </g>
      <path class="js-head-base" d="${HEAD_BASE_PATH}" />
    </g>
    <g fill="var(--nm-cat-fur)">
      <path class="js-ear-l" d="${LEFT_EAR_PATH}" />
      <g class="cat-ear-twitch" style="transform-box:view-box;transform-origin:48px 21px">
        <path class="js-ear-r" d="${RIGHT_EAR_PATH}" />
      </g>
      <path class="js-head-base" d="${HEAD_BASE_PATH}" />
    </g>
  `;
}

function pupilMarkup(cx, cy, rx, ry, tilt, cls) {
  return `
    <g class="cat-pupil-group ${cls}" style="transition:transform 150ms ease-out">
      <ellipse class="js-ellipse" cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#161412" transform="rotate(${tilt} ${cx} ${cy})" />
      <circle class="js-hl1" cx="${(cx - 0.85).toFixed(2)}" cy="${(cy - 1.7).toFixed(2)}" r="0.85" fill="#FFF6EB" opacity="0.82" />
      <circle class="js-hl2" cx="${(cx + 0.85).toFixed(2)}" cy="${(cy + 1.55).toFixed(2)}" r="0.4" fill="#FFF6EB" opacity="0.45" />
    </g>
  `;
}

function updatePupilAttrs(group, cx, cy, rx, ry, tilt) {
  if (!group) return;
  const el = group.querySelector('.js-ellipse');
  const h1 = group.querySelector('.js-hl1');
  const h2 = group.querySelector('.js-hl2');
  if (el) {
    el.setAttribute('cx', cx);
    el.setAttribute('cy', cy);
    el.setAttribute('rx', rx);
    el.setAttribute('ry', ry);
    el.setAttribute('transform', `rotate(${tilt} ${cx} ${cy})`);
  }
  if (h1) {
    h1.setAttribute('cx', (cx - 0.85).toFixed(2));
    h1.setAttribute('cy', (cy - 1.7).toFixed(2));
  }
  if (h2) {
    h2.setAttribute('cx', (cx + 0.85).toFixed(2));
    h2.setAttribute('cy', (cy + 1.55).toFixed(2));
  }
}

export function createCatHead(rootEl, { size = 96 } = {}) {
  const uid = nextUid('sc-head');
  const height = Math.round((size * 56) / 64);

  rootEl.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 56" width="${size}" height="${height}" fill="none" style="overflow:visible" aria-hidden="true">
      <defs>
        <radialGradient id="${uid}-el" cx="0.46" cy="0.68" r="0.72" gradientUnits="objectBoundingBox">
          <stop offset="0%" stop-color="#F4A95D" />
          <stop offset="52%" stop-color="#E88B4B" />
          <stop offset="100%" stop-color="#B85032" />
        </radialGradient>
        <radialGradient id="${uid}-er" cx="0.54" cy="0.68" r="0.72" gradientUnits="objectBoundingBox">
          <stop offset="0%" stop-color="#F4A95D" />
          <stop offset="52%" stop-color="#E88B4B" />
          <stop offset="100%" stop-color="#B85032" />
        </radialGradient>
        <clipPath id="${uid}-cl"><path d="${LEFT_EYE_PATH}" /></clipPath>
        <clipPath id="${uid}-cr"><path d="${RIGHT_EYE_PATH}" /></clipPath>
      </defs>
      <g class="cat-breathe">
        ${silhouetteMarkup(1.2)}
        <g class="cat-blink" style="transform-box:view-box;transform-origin:21px 32.5px">
          <path d="${LEFT_EYE_PATH}" fill="url(#${uid}-el)" />
          <g clip-path="url(#${uid}-cl)">
            ${pupilMarkup(23.2, 32.8, 2.55, 4.6, -8, 'js-pl')}
          </g>
        </g>
        <g class="js-right-eye-open">
          <g class="cat-blink" style="transform-box:view-box;transform-origin:43px 32.5px">
            <path d="${RIGHT_EYE_PATH}" fill="url(#${uid}-er)" />
            <g clip-path="url(#${uid}-cr)">
              ${pupilMarkup(43.8, 32.8, 2.55, 4.6, 8, 'js-pr')}
            </g>
          </g>
        </g>
        <path class="js-right-eye-wink" d="${RIGHT_WINK_PATH}" stroke="var(--nm-cat-wink)" stroke-width="2.1" stroke-linecap="round" fill="none" style="opacity:0" />
        <path d="M 30.4 39.2 C 30.4 38.5, 33.6 38.5, 33.6 39.2 C 33.6 40.0, 32.6 40.8, 32 40.8 C 31.4 40.8, 30.4 40.0, 30.4 39.2 Z" fill="#C4562F" />
        <g stroke="var(--nm-cat-whisker)" stroke-width="0.9" stroke-linecap="round" fill="none">
          <path d="M 14.5 39.4 Q 9.5 38.8 5.2 39.9" />
          <path d="M 15.2 42.1 Q 10.6 42.3 6.8 44.0" />
          <path d="M 49.5 39.4 Q 54.5 38.8 58.8 39.9" />
          <path d="M 48.8 42.1 Q 53.4 42.3 57.2 44.0" />
        </g>
      </g>
    </svg>
    <button type="button" class="cat-hit" aria-label="摸摸 SeeCue"></button>
    <div class="hero__cat-bubble cue-note" aria-hidden="true"></div>
  `;

  const svg = rootEl.querySelector('svg');
  const pl = rootEl.querySelector('.js-pl');
  const pr = rootEl.querySelector('.js-pr');
  const eyeOpen = rootEl.querySelector('.js-right-eye-open');
  const eyeWink = rootEl.querySelector('.js-right-eye-wink');
  const hit = rootEl.querySelector('.cat-hit');
  const bubble = rootEl.querySelector('.hero__cat-bubble');

  let inView = true;
  let winkTimer = null;
  let bubbleTimer = null;

  const setWink = (on) => {
    eyeOpen.style.opacity = on ? '0' : '1';
    eyeWink.style.opacity = on ? '1' : '0';
    rootEl.dataset.mood = on ? 'wink' : 'observe';
  };

  const showNote = (text, duration = 2000) => {
    bubble.textContent = text;
    bubble.classList.remove('is-visible');
    void bubble.offsetWidth;
    bubble.classList.add('is-visible');
    announce(text);
    if (bubbleTimer) window.clearTimeout(bubbleTimer);
    bubbleTimer = window.setTimeout(() => {
      bubble.classList.remove('is-visible');
    }, duration);
  };

  const triggerWink = (withNote = false) => {
    setWink(true);
    if (withNote) showNote('往下翻，带你试一次');
    if (winkTimer) window.clearTimeout(winkTimer);
    winkTimer = window.setTimeout(() => setWink(false), 1200);
  };

  hit.addEventListener('click', () => triggerWink(true));

  // Initial playful wink once after entrance settles
  if (!reducedMotion()) {
    window.setTimeout(() => triggerWink(false), 900);
  }

  observe(rootEl, (vis) => {
    inView = vis;
    rootEl.classList.toggle('is-paused', !vis);
  });

  subscribePointer((x, y) => {
    if (!inView || reducedMotion() || !finePointer()) return;
    if (x === null || y === null) {
      pl.style.transform = '';
      pr.style.transform = '';
      return;
    }
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.58;
    const nx = clamp((x - cx) / 260, -1, 1);
    const ny = clamp((y - cy) / 240, -1, 1);
    const dx = nx * 2.0;
    const dy = ny < 0 ? ny * 1.1 : ny * 1.5;
    const t = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`;
    pl.style.transform = t;
    pr.style.transform = t;
  });

  return { wink: triggerWink, say: showNote };
}

export function createCatPeek(rootEl) {
  const uid = nextUid('sc-peek');

  rootEl.innerHTML = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 116" width="220" height="116" fill="none" aria-hidden="true">
      <defs>
        <radialGradient id="${uid}-el" cx="0.46" cy="0.68" r="0.72" gradientUnits="objectBoundingBox">
          <stop offset="0%" stop-color="#F4A95D" />
          <stop offset="52%" stop-color="#E88B4B" />
          <stop offset="100%" stop-color="#B85032" />
        </radialGradient>
        <radialGradient id="${uid}-er" cx="0.54" cy="0.68" r="0.72" gradientUnits="objectBoundingBox">
          <stop offset="0%" stop-color="#F4A95D" />
          <stop offset="52%" stop-color="#E88B4B" />
          <stop offset="100%" stop-color="#B85032" />
        </radialGradient>
        <clipPath id="${uid}-cl"><path d="${LEFT_EYE_PATH}" /></clipPath>
        <clipPath id="${uid}-cr"><path d="${RIGHT_EYE_PATH}" /></clipPath>
        <clipPath id="${uid}-tc"><rect x="0" y="0" width="220" height="102" /></clipPath>
      </defs>

      <!-- Swaying tail clipped at composer top border (y=102) -->
      <g clip-path="url(#${uid}-tc)">
        <g class="cat-tail-sway" style="transform-box:view-box;transform-origin:188px 102px">
          <path d="${TAIL_TIP_PATH}" fill="var(--nm-cat-fur-deep)" stroke="var(--nm-cat-outline)" stroke-width="1.2" stroke-linejoin="round" />
        </g>
      </g>

      <!-- Shoulders anchored behind border -->
      <path d="M 48 102 C 52 89, 59 80, 72 78 L 122 80 C 132 82, 138 90, 141 102 Z" fill="var(--nm-cat-fur-deep)" stroke="var(--nm-cat-outline)" stroke-width="1.2" stroke-linejoin="round" />

      <!-- Breathing upper body -->
      <g class="cat-breathe">
        <g class="js-right-arm" style="transition:transform 280ms ease-out">
          <path d="M 118 83 C 128 82, 137 74, 146 72.5 C 152.5 71.5, 156.5 76, 154 81.5 C 151.5 86.5, 143 88, 136.5 90 C 128 92.5, 121 95, 114 96 Z" fill="var(--nm-cat-fur)" stroke="var(--nm-cat-outline)" stroke-width="1.2" stroke-linejoin="round" />
        </g>

        <g class="cat-head-group js-head-pos" style="transform-box:view-box;transform-origin:97px 54px;transform:translateY(0px) rotate(-4.5deg);transition:transform 280ms ease-out">
          <g transform="translate(48 8) scale(1.56)">
          <g class="js-head-think" style="transform-box:view-box;transform-origin:32px 46px">
            ${silhouetteMarkup(0.85)}

            <g class="cat-blink js-eye-blink-l" style="transform-box:view-box;transform-origin:21px 32.5px">
              <path d="${LEFT_EYE_PATH}" fill="url(#${uid}-el)" />
              <g clip-path="url(#${uid}-cl)">
                <g class="js-scan-l">
                  ${pupilMarkup(23.0, 32.9, 2.55, 4.6, -8, 'js-pl')}
                </g>
                <path class="js-lid-l" d="M 12 24 H 30 V 29.8 C 25.4 30.8, 17.8 30.4, 12 28.4 Z" fill="var(--nm-cat-fur)" style="opacity:0;transition:opacity 180ms ease-out" />
              </g>
            </g>

            <g class="js-right-eye-open">
              <g class="cat-blink js-eye-blink-r" style="transform-box:view-box;transform-origin:43px 32.5px">
                <path d="${RIGHT_EYE_PATH}" fill="url(#${uid}-er)" />
                <g clip-path="url(#${uid}-cr)">
                  <g class="js-scan-r">
                    ${pupilMarkup(43.4, 32.9, 2.55, 4.6, 8, 'js-pr')}
                  </g>
                  <path class="js-lid-r" d="M 34 24 H 52 V 29.8 C 46.2 30.8, 38.6 30.4, 34 28.4 Z" fill="var(--nm-cat-fur)" style="opacity:0;transition:opacity 180ms ease-out" />
                </g>
              </g>
            </g>

            <path class="js-right-eye-wink" d="${RIGHT_WINK_PATH}" stroke="var(--nm-cat-wink)" stroke-width="1.55" stroke-linecap="round" fill="none" style="opacity:0" />

            <path d="M 30.5 39.2 C 30.5 38.55, 33.5 38.55, 33.5 39.2 C 33.5 39.95, 32.55 40.75, 32 40.75 C 31.45 40.75, 30.5 39.95, 30.5 39.2 Z" fill="#C4562F" />

            <g stroke="var(--nm-cat-whisker)" stroke-width="0.65" stroke-linecap="round" fill="none">
              <path d="M 15.2 39.2 Q 9.2 38.6 4.4 39.8" />
              <path d="M 15.8 41.8 Q 10.4 42.1 6.2 43.9" />
              <path d="M 48.8 39.2 Q 54.8 38.6 59.6 39.8" />
              <path d="M 48.2 41.8 Q 53.6 42.1 57.8 43.9" />
            </g>
          </g>
          </g>
        </g>

        <!-- Cue Note handed over border (y=102 -> y=113) -->
        <g transform="translate(150 71) rotate(12)">
          <g class="js-note-wrap" style="transform-box:fill-box;transform-origin:0 0;transition:transform 280ms ease-out">
            <path d="M 0 3 A 3 3 0 0 1 3 0 L 22.5 0 L 32 9.5 L 32 33 A 3 3 0 0 1 29 36 L 3 36 A 3 3 0 0 1 0 33 Z" fill="var(--nm-cat-note-bg)" stroke="var(--nm-cat-note-border)" stroke-width="1.2" stroke-linejoin="round" />
            <path d="M 22.5 0 L 22.5 7.8 A 1.7 1.7 0 0 0 24.2 9.5 L 32 9.5 Z" fill="#B85032" />
            <g stroke="var(--nm-cat-note-line)" stroke-width="2.0" stroke-linecap="round">
              <line x1="6.5" y1="13" x2="20" y2="13" />
              <line x1="6.5" y1="19.5" x2="24.5" y2="19.5" />
              <line x1="6.5" y1="26" x2="17.5" y2="26" />
            </g>
          </g>
        </g>

        <g class="js-right-paw" style="transition:transform 280ms ease-out">
          <path d="M 138.5 73 C 144.5 69.8, 154 70.6, 155.5 76.2 C 156.8 80.8, 151.4 85.6, 144 84.6 C 139.2 83.9, 136.5 80.2, 137 76.6 Z" fill="var(--nm-cat-fur)" stroke="var(--nm-cat-outline)" stroke-width="1.1" stroke-linejoin="round" />
        </g>
      </g>

      <!-- Left paw firmly anchored over border -->
      <path d="M 62 95 C 65.5 87.8, 78.5 85.4, 88 91.6 C 94.2 95.6, 95.8 102.8, 91.2 108 C 86.8 112.8, 75.8 113, 68.8 108.6 C 62.6 104.8, 60.2 100, 62 95 Z" fill="var(--nm-cat-fur)" stroke="var(--nm-cat-outline)" stroke-width="1.2" stroke-linejoin="round" />
      <path d="M 63.8 95.8 C 67 89.4, 78 87.4, 86.6 92.6" stroke="var(--nm-cat-crease)" stroke-width="1.1" stroke-linecap="round" fill="none" />
    </svg>
    <button type="button" class="sandbox-cat__hit" aria-label="摸摸 SeeCue"></button>
    <button type="button" class="sandbox-cat__body-hit" aria-label="轻拍 SeeCue" tabindex="-1"></button>
    <div class="sandbox-cat__bubble cue-note" aria-hidden="true"></div>
  `;

  const svg = rootEl.querySelector('svg');
  const headPos = rootEl.querySelector('.js-head-pos');
  const headThink = rootEl.querySelector('.js-head-think');
  const earLs = rootEl.querySelectorAll('.js-ear-l');
  const earRs = rootEl.querySelectorAll('.js-ear-r');
  const headBases = rootEl.querySelectorAll('.js-head-base');
  const pl = rootEl.querySelector('.js-pl');
  const pr = rootEl.querySelector('.js-pr');
  const scanL = rootEl.querySelector('.js-scan-l');
  const scanR = rootEl.querySelector('.js-scan-r');
  const lidL = rootEl.querySelector('.js-lid-l');
  const lidR = rootEl.querySelector('.js-lid-r');
  const blinkL = rootEl.querySelector('.js-eye-blink-l');
  const blinkR = rootEl.querySelector('.js-eye-blink-r');
  const eyeOpen = rootEl.querySelector('.js-right-eye-open');
  const eyeWink = rootEl.querySelector('.js-right-eye-wink');
  const rightArm = rootEl.querySelector('.js-right-arm');
  const rightPaw = rootEl.querySelector('.js-right-paw');
  const noteWrap = rootEl.querySelector('.js-note-wrap');
  const bubble = rootEl.querySelector('.sandbox-cat__bubble');
  const hitBtns = rootEl.querySelectorAll('button');

  let inView = true;
  let lastLineIdx = -1;
  let petTimer = null;
  let alertTimer = null;
  let bubbleTimer = null;

  const flags = {
    petted: false,
    thinking: false,
    alert: false,
    focus: false,
  };

  const applyPupilOffset = (dx, dy) => {
    const t = `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px)`;
    pl.style.transform = t;
    pr.style.transform = t;
  };

  const updateGaze = (x, y) => {
    if (flags.thinking || flags.focus || !inView || reducedMotion() || !finePointer()) return;
    if (x === null || y === null) {
      pl.style.transform = '';
      pr.style.transform = '';
      return;
    }
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const cx = rect.left + rect.width * 0.445;
    const cy = rect.top + rect.height * 0.46;
    const nx = clamp((x - cx) / 260, -1, 1);
    const ny = clamp((y - cy) / 240, -1, 1);
    const dx = nx * 2.0;
    const dy = ny < 0 ? ny * 1.1 : ny * 1.5;
    applyPupilOffset(dx, dy);
  };

  const currentMood = () => {
    if (flags.petted) return 'petted';
    if (flags.thinking) return 'thinking';
    if (flags.alert) return 'alert';
    if (flags.focus) return 'focus';
    return 'idle';
  };

  const render = () => {
    const m = currentMood();
    rootEl.dataset.mood = m;

    const isAlert = m === 'alert';
    const isThinking = m === 'thinking';
    const isPetted = m === 'petted';

    // Head transform
    const tf = isPetted
      ? 'translateY(-2.4px) rotate(-6deg)'
      : isThinking
        ? 'translateY(2.2px) rotate(2deg)'
        : isAlert
          ? 'translateY(-1.5px) rotate(-3deg)'
          : flags.focus
            ? 'translateY(1.5px) rotate(-2.5deg)'
            : 'translateY(0px) rotate(-4.5deg)';
    headPos.style.transform = tf;

    // Alert ears & head base
    earLs.forEach((p) => p.setAttribute('d', isAlert ? LEFT_EAR_ALERT_PATH : LEFT_EAR_PATH));
    earRs.forEach((p) => p.setAttribute('d', isAlert ? RIGHT_EAR_ALERT_PATH : RIGHT_EAR_PATH));
    headBases.forEach((p) => p.setAttribute('d', isAlert ? HEAD_BASE_ALERT_PATH : HEAD_BASE_PATH));

    // Pupils & lids
    if (isThinking) {
      updatePupilAttrs(pl, 20.6, 33.9, 2.5, 4.3, -8);
      updatePupilAttrs(pr, 41.2, 33.9, 2.5, 4.3, 8);
    } else if (isAlert) {
      updatePupilAttrs(pl, 21.8, 32.4, 2.2, 4.7, -8);
      updatePupilAttrs(pr, 42.6, 32.4, 2.2, 4.7, 8);
    } else {
      updatePupilAttrs(pl, 23.0, 32.9, 2.55, 4.6, -8);
      updatePupilAttrs(pr, 43.4, 32.9, 2.55, 4.6, 8);
    }

    lidL.style.opacity = isThinking ? '1' : '0';
    lidR.style.opacity = isThinking ? '1' : '0';

    headThink.classList.toggle('cat-head-think', isThinking);
    scanL.classList.toggle('cat-eye-scan', isThinking);
    scanR.classList.toggle('cat-eye-scan', isThinking);

    blinkL.classList.toggle('cat-blink', !isAlert);
    blinkR.classList.toggle('cat-blink', !isAlert);

    // Wink
    eyeOpen.style.opacity = isPetted ? '0' : '1';
    eyeWink.style.opacity = isPetted ? '1' : '0';

    // Arm / Paw / Note
    rightArm.style.transform = isPetted ? 'translateY(1.5px)' : '';
    rightPaw.style.transform = isPetted ? 'translateY(1.5px)' : '';
    noteWrap.style.transform = isPetted
      ? 'translateY(3px) rotate(3deg)'
      : isThinking
        ? 'rotate(2deg)'
        : '';

    // Pupil gaze sync
    if (isThinking) {
      pl.style.transform = '';
      pr.style.transform = '';
    } else if (flags.focus) {
      applyPupilOffset(0, 1.45);
    } else {
      const lp = lastPointer();
      if (lp && finePointer() && !reducedMotion()) {
        updateGaze(lp.x, lp.y);
      } else {
        pl.style.transform = '';
        pr.style.transform = '';
      }
    }
  };

  const say = (text, duration = 1800) => {
    bubble.textContent = text;
    bubble.classList.remove('is-visible');
    void bubble.offsetWidth;
    bubble.classList.add('is-visible');
    announce(text);
    if (bubbleTimer) window.clearTimeout(bubbleTimer);
    bubbleTimer = window.setTimeout(() => {
      bubble.classList.remove('is-visible');
    }, duration);
  };

  const pickLine = () => {
    let idx = Math.floor(Math.random() * PET_LINES.length);
    if (idx === lastLineIdx) idx = (idx + 1) % PET_LINES.length;
    lastLineIdx = idx;
    return PET_LINES[idx];
  };

  const pet = (customText = null) => {
    flags.petted = true;
    render();
    say(customText || pickLine());
    if (petTimer) window.clearTimeout(petTimer);
    petTimer = window.setTimeout(() => {
      flags.petted = false;
      render();
    }, 1200);
  };

  const triggerAlert = (customText = null) => {
    flags.alert = true;
    render();
    if (customText) say(customText, 1900);
    if (alertTimer) window.clearTimeout(alertTimer);
    alertTimer = window.setTimeout(() => {
      flags.alert = false;
      render();
    }, 1600);
  };

  const setThinking = (on) => {
    flags.thinking = Boolean(on);
    render();
  };

  const setFocus = (on) => {
    flags.focus = Boolean(on);
    render();
  };

  hitBtns.forEach((btn) => {
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      pet();
    });
  });

  observe(rootEl, (vis) => {
    inView = vis;
    rootEl.classList.toggle('is-paused', !vis);
  });

  subscribePointer(updateGaze);
  render();

  return { pet, say, alert: triggerAlert, setThinking, setFocus };
}
