// Reusable device screenshot crossfade, highlight ring, segmented thumb & tablist keyboard helpers

import { reducedMotion } from './motion.js';

export function bindTablistKeys(container, items, onSelect) {
  container.addEventListener('keydown', (e) => {
    const idx = items.indexOf(document.activeElement);
    if (idx === -1) return;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      next = (idx + 1) % items.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      next = (idx - 1 + items.length) % items.length;
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = items.length - 1;
    }
    if (next === -1) return;
    e.preventDefault();
    items[next].focus();
    onSelect(items[next], next);
  });
}

export function syncSegmentedThumb(groupEl) {
  if (!groupEl) return;
  const thumb = groupEl.querySelector('.segmented__thumb');
  const active = groupEl.querySelector('[aria-selected="true"]');
  if (!thumb || !active) return;

  const left = active.offsetLeft;
  const width = active.offsetWidth;
  if (!width) return;
  thumb.style.width = `${width}px`;
  thumb.style.transform = `translateX(${left}px)`;
}

export function initSegmentedGroup(groupEl, onSelect) {
  const items = Array.from(groupEl.querySelectorAll('.segmented__item'));
  const select = (item) => {
    items.forEach((btn) => {
      const active = btn === item;
      btn.setAttribute('aria-selected', String(active));
      btn.tabIndex = active ? 0 : -1;
    });
    syncSegmentedThumb(groupEl);
    if (onSelect) onSelect(item.dataset.value, item);
  };

  items.forEach((btn) => {
    btn.addEventListener('click', () => select(btn));
  });
  bindTablistKeys(groupEl, items, (item) => select(item));

  // Initial measure (and on resize)
  window.requestAnimationFrame(() => syncSegmentedThumb(groupEl));
  window.addEventListener('resize', () => syncSegmentedThumb(groupEl), { passive: true });

  return {
    setValue(val, { emit = false } = {}) {
      const target = items.find((b) => b.dataset.value === val);
      if (!target) return;
      items.forEach((btn) => {
        const active = btn === target;
        btn.setAttribute('aria-selected', String(active));
        btn.tabIndex = active ? 0 : -1;
      });
      syncSegmentedThumb(groupEl);
      if (emit && onSelect) onSelect(val, target);
    },
    refresh() {
      syncSegmentedThumb(groupEl);
    },
  };
}

export function setDeviceShot(deviceEl, shotKey) {
  if (!deviceEl) return;
  const shots = Array.from(deviceEl.querySelectorAll('.device__shot'));
  const next = shots.find((s) => s.dataset.shot === shotKey);
  if (!next || next.classList.contains('is-active')) return;

  shots.forEach((s) => {
    if (s._leaveTimer) {
      window.clearTimeout(s._leaveTimer);
      s._leaveTimer = null;
    }
    if (s === next) {
      s.classList.remove('is-leaving');
      s.classList.add('is-active');
    } else if (s.classList.contains('is-active')) {
      s.classList.remove('is-active');
      if (!reducedMotion()) {
        s.classList.add('is-leaving');
        s._leaveTimer = window.setTimeout(() => {
          s.classList.remove('is-leaving');
          s._leaveTimer = null;
        }, 440);
      }
    }
  });
}

export function setDeviceHighlight(deviceEl, box) {
  if (!deviceEl) return;
  const ring = deviceEl.querySelector('.device__highlight');
  if (!ring) return;

  if (!box) {
    ring.classList.remove('is-visible', 'is-tour-ring');
    return;
  }

  ring.style.left = `${(box.x * 100).toFixed(2)}%`;
  ring.style.top = `${(box.y * 100).toFixed(2)}%`;
  ring.style.width = `${(box.w * 100).toFixed(2)}%`;
  ring.style.height = `${(box.h * 100).toFixed(2)}%`;
  ring.classList.add('is-visible');

  ring.classList.remove('is-tour-ring');
  if (!reducedMotion()) {
    void ring.offsetWidth;
    ring.classList.add('is-tour-ring');
  }
}
