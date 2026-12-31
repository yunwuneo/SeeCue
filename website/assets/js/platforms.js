// Platforms tablist <-> Apple / Web device preview synchronization

import { bindTablistKeys } from './device.js';

const FAMILY = {
  iphone: 'apple',
  mac: 'apple',
  windows: 'web',
  android: 'web',
  web: 'web',
};

const CAPTION = {
  iphone: 'iPhone 原生界面',
  mac: '图为 iPhone 版；Mac 版使用同一套原生 SwiftUI 设计',
  windows: '图为网页版界面；Windows 版使用同一套界面',
  android: '图为网页版界面；Android 版使用同一套界面（手机布局）',
  web: '网页版 · 跟随你的浅色 / 深色主题',
};

export function initPlatforms() {
  const section = document.getElementById('platforms');
  if (!section) return;

  const list = section.querySelector('[data-platform-list]');
  const btns = Array.from(section.querySelectorAll('[data-platform]'));
  const appleFrame = section.querySelector('[data-family="apple"]');
  const webFrame = section.querySelector('[data-family="web"]');
  const caption = section.querySelector('[data-platform-caption]');

  if (!list || !btns.length) return;

  let captionTimer = null;

  const select = (key) => {
    const fam = FAMILY[key] || 'apple';
    btns.forEach((b) => {
      const active = b.dataset.platform === key;
      b.setAttribute('aria-selected', String(active));
      b.tabIndex = active ? 0 : -1;
    });

    if (appleFrame) appleFrame.classList.toggle('is-active', fam === 'apple');
    if (webFrame) webFrame.classList.toggle('is-active', fam === 'web');

    if (caption) {
      if (captionTimer) {
        window.clearTimeout(captionTimer);
        captionTimer = null;
      }
      caption.classList.add('is-fading');
      captionTimer = window.setTimeout(() => {
        caption.textContent = CAPTION[key] || '';
        caption.classList.remove('is-fading');
        captionTimer = null;
      }, 150);
    }
  };

  btns.forEach((b) => b.addEventListener('click', () => select(b.dataset.platform)));
  bindTablistKeys(list, btns, (b) => select(b.dataset.platform));
}
