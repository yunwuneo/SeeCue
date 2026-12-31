// Shared motion preferences and single rAF-throttled pointermove dispatcher

const reducedMq = window.matchMedia('(prefers-reduced-motion: reduce)');
const fineMq = window.matchMedia('(pointer: fine)');

export function reducedMotion() {
  return reducedMq.matches;
}

export function finePointer() {
  return fineMq.matches;
}

export function onMotionChange(cb) {
  const handler = () => cb({ reduced: reducedMq.matches, fine: fineMq.matches });
  reducedMq.addEventListener('change', handler);
  fineMq.addEventListener('change', handler);
  return () => {
    reducedMq.removeEventListener('change', handler);
    fineMq.removeEventListener('change', handler);
  };
}

// Shared global pointermove listener
const pointerSubs = new Set();
let listening = false;
let rafId = null;
let lastPoint = null;

function flush() {
  rafId = null;
  if (!lastPoint) return;
  for (const fn of pointerSubs) {
    fn(lastPoint.x, lastPoint.y);
  }
}

function onPointerMove(e) {
  lastPoint = { x: e.clientX, y: e.clientY };
  if (rafId === null) {
    rafId = window.requestAnimationFrame(flush);
  }
}

function onPointerLeave() {
  for (const fn of pointerSubs) {
    fn(null, null);
  }
}

function syncPointerListener() {
  const shouldListen = pointerSubs.size > 0 && fineMq.matches && !reducedMq.matches;
  if (shouldListen && !listening) {
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave, { passive: true });
    listening = true;
  } else if (!shouldListen && listening) {
    window.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerleave', onPointerLeave);
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    listening = false;
    onPointerLeave();
  }
}

onMotionChange(syncPointerListener);

export function subscribePointer(fn) {
  pointerSubs.add(fn);
  syncPointerListener();
  return () => {
    pointerSubs.delete(fn);
    syncPointerListener();
  };
}

export function lastPointer() {
  return lastPoint;
}
