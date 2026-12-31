// Interactive .seecue portable backup packager demo

import { reducedMotion } from './motion.js';
import { announce } from './clipboard.js';

export function initBackup() {
  const card = document.querySelector('[data-pkg-card]');
  if (!card) return;

  const packBtn = card.querySelector('[data-pkg-run]');
  const iconEl = card.querySelector('[data-pkg-icon]');
  const metaEl = card.querySelector('[data-pkg-meta]');
  const mediaSwitch = card.querySelector('[data-pkg-media-switch]');
  const includeItems = Array.from(card.querySelectorAll('[data-pkg-item]'));
  const blockedItems = Array.from(card.querySelectorAll('[data-pkg-blocked]'));

  let includeMedia = true;
  let running = false;
  let runToken = 0;
  let timers = [];
  const activeAnims = new Set();

  const clearTimers = () => {
    timers.forEach((id) => window.clearTimeout(id));
    timers = [];
  };

  const cancelAnims = () => {
    activeAnims.forEach((anim) => {
      try {
        anim.cancel();
      } catch {
        // Ignore already-finished animations
      }
    });
    activeAnims.clear();
  };

  const updateMeta = () => {
    metaEl.textContent = includeMedia ? '含图片 · 可导入旧版 .newmeet' : '不含图片 · 可导入旧版 .newmeet';
  };

  const resetVisual = () => {
    includeItems.forEach((el) => el.classList.remove('is-packed'));
    blockedItems.forEach((el) => el.classList.remove('is-locked'));
    iconEl.classList.remove('is-bumping');
  };

  mediaSwitch.addEventListener('click', () => {
    includeMedia = !includeMedia;
    mediaSwitch.setAttribute('aria-checked', String(includeMedia));
    const mediaRow = card.querySelector('[data-pkg-item="media"]');
    if (mediaRow) {
      mediaRow.classList.toggle('is-skipped', !includeMedia);
      if (!includeMedia) mediaRow.classList.remove('is-packed');
    }
    runToken += 1;
    clearTimers();
    cancelAnims();
    if (running) {
      running = false;
      resetVisual();
      packBtn.textContent = '打包看看';
    }
    updateMeta();
  });

  const flyPaperDot = (fromEl, toEl) => {
    if (!fromEl || !toEl || typeof fromEl.animate !== 'function') return;
    const fr = fromEl.getBoundingClientRect();
    const tr = toEl.getBoundingClientRect();
    const sx = fr.left + fr.width / 2;
    const sy = fr.top + fr.height / 2;
    const ex = tr.left + tr.width / 2;
    const ey = tr.top + tr.height / 2;
    const cx = (sx + ex) / 2 - 24;
    const cy = Math.min(sy, ey) - 36;

    const dot = document.createElement('span');
    dot.className = 'pkg-fly-dot';
    dot.style.left = `${sx - 4}px`;
    dot.style.top = `${sy - 4}px`;
    document.body.appendChild(dot);

    const anim = dot.animate(
      [
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        { transform: `translate(${cx - sx}px, ${cy - sy}px) scale(1.1)`, opacity: 1, offset: 0.5 },
        { transform: `translate(${ex - sx}px, ${ey - sy}px) scale(0.4)`, opacity: 0.2 },
      ],
      { duration: 360, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' }
    );
    activeAnims.add(anim);
    const cleanup = () => {
      activeAnims.delete(anim);
      dot.remove();
    };
    anim.onfinish = cleanup;
    anim.oncancel = cleanup;
  };

  const bumpIcon = () => {
    iconEl.classList.remove('is-bumping');
    void iconEl.offsetWidth;
    iconEl.classList.add('is-bumping');
  };

  packBtn.addEventListener('click', () => {
    if (running) return;
    runToken += 1;
    const token = runToken;
    clearTimers();
    cancelAnims();
    resetVisual();

    const activeItems = includeItems.filter(
      (el) => includeMedia || el.dataset.pkgItem !== 'media'
    );

    if (reducedMotion()) {
      activeItems.forEach((el) => el.classList.add('is-packed'));
      blockedItems.forEach((el) => el.classList.add('is-locked'));
      packBtn.textContent = '再看一次';
      announce('演示完成：API Key 和社交平台登录状态已留在本机');
      return;
    }

    running = true;
    activeItems.forEach((el, idx) => {
      const t1 = window.setTimeout(() => {
        if (token !== runToken) return;
        if (el.dataset.pkgItem === 'media' && !includeMedia) return;
        el.classList.add('is-packed');
        flyPaperDot(el.querySelector('.pkg-status'), iconEl);
        const t2 = window.setTimeout(() => {
          if (token !== runToken) return;
          bumpIcon();
        }, 300);
        timers.push(t2);
      }, idx * 90);
      timers.push(t1);
    });

    const endDelay = activeItems.length * 90 + 380;
    const tEnd = window.setTimeout(() => {
      if (token !== runToken) return;
      blockedItems.forEach((el) => el.classList.add('is-locked'));
      packBtn.textContent = '再看一次';
      running = false;
      announce('打包演示完成：API Key 与平台登录状态留在本机');
    }, endDelay);
    timers.push(tEnd);
  });

  updateMeta();
}
