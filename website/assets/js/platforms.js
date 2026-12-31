// Platforms tablist <-> independent per-platform preview synchronization

import { bindTablistKeys } from './device.js';
import { reducedMotion } from './motion.js';

const CAPTION = {
  iphone: 'iPhone 原生界面 · iOS 26 SwiftUI',
  mac: 'macOS 原生界面 · 联系人概览',
  windows: 'Windows 桌面版 · 共用工作台界面（以网页版截图示意）',
  android: '',
  web: '网页版 · 跟随你的浅色 / 深色主题',
};

export function initPlatforms() {
  const section = document.getElementById('platforms');
  if (!section) return;

  const list = section.querySelector('[data-platform-list]');
  const btns = Array.from(section.querySelectorAll('[data-platform]'));
  const panels = Array.from(section.querySelectorAll('[data-platform-panel]'));
  const preview = section.querySelector('#platform-preview');
  const caption = section.querySelector('[data-platform-caption]');

  if (!list || !btns.length || !panels.length) return;

  const select = (key) => {
    btns.forEach((b) => {
      const active = b.dataset.platform === key;
      b.setAttribute('aria-selected', String(active));
      b.tabIndex = active ? 0 : -1;
    });

    panels.forEach((panel) => {
      const active = panel.dataset.platformPanel === key;
      panel.classList.toggle('is-active', active);
      panel.setAttribute('aria-hidden', String(!active));
      panel.tabIndex = active ? 0 : -1;
    });

    if (caption) caption.textContent = CAPTION[key];
  };

  const stacked = window.matchMedia('(max-width: 959px)');
  btns.forEach((b) => b.addEventListener('click', (event) => {
    select(b.dataset.platform);
    if (event.detail && stacked.matches && preview && preview.getBoundingClientRect().top > window.innerHeight - 120) {
      preview.scrollIntoView({ behavior: reducedMotion() ? 'instant' : 'smooth', block: 'start' });
    }
  }));
  bindTablistKeys(list, btns, (b) => select(b.dataset.platform));
}
