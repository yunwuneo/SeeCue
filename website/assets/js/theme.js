// Three-state theme switcher (light / dark / system) with View Transition & themed image sync

import { reducedMotion } from './motion.js';
import { announce } from './clipboard.js';

const STORAGE_KEY = 'seecue-site-theme';
const ORDER = ['light', 'dark', 'system'];
const LABELS = {
  light: '当前浅色主题，点击切换为深色',
  dark: '当前深色主题，点击切换为跟随系统',
  system: '当前跟随系统，点击切换为浅色',
};
const ICONS = {
  light: 'sun',
  dark: 'moon',
  system: 'monitor',
};

const darkMq = window.matchMedia('(prefers-color-scheme: dark)');
let themeTransitionTimer = null;

function readPref() {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    return ORDER.includes(val) ? val : 'system';
  } catch {
    return 'system';
  }
}

function resolveDark(pref) {
  return pref === 'dark' || (pref === 'system' && darkMq.matches);
}

function syncThemedImages(isDark, { fade = true } = {}) {
  const pictures = document.querySelectorAll('picture[data-themed-picture]');
  pictures.forEach((pic) => {
    const body = pic.closest('.web-frame__body');
    const sources = pic.querySelectorAll('source[data-light][data-dark]');
    const img = pic.querySelector('img[data-light][data-dark]');

    if (body && fade) body.classList.add('is-fading');

    sources.forEach((source) => {
      source.removeAttribute('media');
      source.setAttribute('srcset', isDark ? source.dataset.dark : source.dataset.light);
    });
    if (img) {
      img.setAttribute('src', isDark ? img.dataset.dark : img.dataset.light);
    }

    if (body && fade) {
      if (body._fadeTimer) window.clearTimeout(body._fadeTimer);
      body._fadeTimer = window.setTimeout(() => {
        body.classList.remove('is-fading');
        body._fadeTimer = null;
      }, 240);
    }
  });
}

function syncButtons(pref, animate = false) {
  const btns = document.querySelectorAll('[data-theme-toggle]');
  btns.forEach((btn) => {
    btn.setAttribute('aria-label', LABELS[pref]);
    btn.setAttribute('title', LABELS[pref]);
    const use = btn.querySelector('use');
    if (btn._swapTimer) {
      window.clearTimeout(btn._swapTimer);
      btn._swapTimer = null;
    }
    if (animate && !reducedMotion()) {
      btn.classList.add('is-swapping');
      btn._swapTimer = window.setTimeout(() => {
        if (use) use.setAttribute('href', `#i-${ICONS[pref]}`);
        btn.classList.remove('is-swapping');
        btn._swapTimer = null;
      }, 110);
    } else if (use) {
      btn.classList.remove('is-swapping');
      use.setAttribute('href', `#i-${ICONS[pref]}`);
    }
  });
}

function applyTheme(pref, { animate = false, originBtn = null, fadeImages = animate && !reducedMotion() } = {}) {
  const isDark = resolveDark(pref);
  const root = document.documentElement;

  const commit = () => {
    root.classList.toggle('dark', isDark);
    root.dataset.themePref = pref;
    syncThemedImages(isDark, { fade: fadeImages });
  };

  try {
    localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    // Ignore storage quota / private mode errors
  }

  syncButtons(pref, animate);

  if (!animate || reducedMotion()) {
    commit();
    return;
  }

  // Circular reveal via View Transition API when supported
  if (typeof document.startViewTransition === 'function' && originBtn) {
    const rect = originBtn.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const maxR = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const vt = document.startViewTransition(() => commit());
    vt.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${maxR}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 420,
            easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)',
            pseudoElement: '::view-transition-new(root)',
          }
        );
      })
      .catch(() => {});
    return;
  }

  // Smooth fallback transition class
  root.classList.add('theme-transition');
  commit();
  if (themeTransitionTimer) window.clearTimeout(themeTransitionTimer);
  themeTransitionTimer = window.setTimeout(() => {
    root.classList.remove('theme-transition');
    themeTransitionTimer = null;
  }, 380);
}

export function initTheme() {
  let pref = readPref();
  applyTheme(pref, { animate: false, fadeImages: false });

  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = ORDER.indexOf(pref);
      pref = ORDER[(idx + 1) % ORDER.length];
      applyTheme(pref, { animate: true, originBtn: btn });
      const text = pref === 'light' ? '浅色主题' : pref === 'dark' ? '深色主题' : '跟随系统主题';
      announce(`已切换为${text}`);
    });
  });

  darkMq.addEventListener('change', () => {
    if (pref === 'system') {
      applyTheme('system', { animate: false });
    }
  });
}
