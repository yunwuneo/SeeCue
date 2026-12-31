// Sticky glass nav, scroll progress fallback, active section dots, and mobile drawer menu

export function initNav() {
  const header = document.querySelector('.nav');
  if (!header) return;

  const progressSupported = CSS.supports && CSS.supports('animation-timeline', 'scroll()');
  let rafId = null;

  const updateScroll = () => {
    rafId = null;
    const y = window.scrollY;
    header.classList.toggle('is-stuck', y > 8);

    if (!progressSupported) {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, y / max)) : 0;
      header.style.setProperty('--scroll-progress', p.toFixed(4));
    }
  };

  window.addEventListener(
    'scroll',
    () => {
      if (rafId === null) rafId = window.requestAnimationFrame(updateScroll);
    },
    { passive: true }
  );
  updateScroll();

  // Active section highlight (clears when scrolled to #top or #get)
  const navLinks = Array.from(document.querySelectorAll('.nav__link[href^="#"]'));
  const sectionMap = new Map();
  navLinks.forEach((link) => {
    const id = link.getAttribute('href').slice(1);
    const sec = document.getElementById(id);
    if (sec) sectionMap.set(sec, link);
  });

  const nonNavSections = ['top', 'get']
    .map((id) => document.getElementById(id))
    .filter(Boolean);

  if (sectionMap.size && typeof IntersectionObserver !== 'undefined') {
    const visible = new Set();
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            visible.add(entry.target);
          } else {
            visible.delete(entry.target);
          }
        }
        navLinks.forEach((l) => l.classList.remove('is-active'));
        for (const [sec, link] of sectionMap.entries()) {
          if (visible.has(sec)) {
            link.classList.add('is-active');
            break;
          }
        }
      },
      { rootMargin: '-45% 0px -50% 0px', threshold: 0 }
    );
    sectionMap.forEach((_, sec) => io.observe(sec));
    nonNavSections.forEach((sec) => io.observe(sec));
  }

  // Mobile drawer menu with focus trap & Esc handling
  const menuBtn = document.querySelector('[data-menu-open]');
  const menu = document.getElementById('mobile-menu');
  if (!menuBtn || !menu) return;

  const closeEls = menu.querySelectorAll('[data-menu-close]');
  const menuLinks = menu.querySelectorAll('a[href^="#"]');
  let lastFocus = null;

  const focusableSelector = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

  const openMenu = () => {
    lastFocus = document.activeElement;
    menu.hidden = false;
    menuBtn.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
    const first = menu.querySelector(focusableSelector);
    if (first) first.focus();
    document.addEventListener('keydown', onKeydown);
  };

  const closeMenu = ({ restoreFocus = true } = {}) => {
    if (menu.hidden) return;
    menu.hidden = true;
    menuBtn.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
    document.removeEventListener('keydown', onKeydown);
    if (restoreFocus && lastFocus && typeof lastFocus.focus === 'function') {
      lastFocus.focus();
    }
  };

  const onKeydown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeMenu();
      return;
    }
    if (e.key !== 'Tab') return;
    const focusables = Array.from(menu.querySelectorAll(focusableSelector));
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  menuBtn.addEventListener('click', openMenu);
  closeEls.forEach((el) => el.addEventListener('click', () => closeMenu()));
  menuLinks.forEach((a) => a.addEventListener('click', () => closeMenu({ restoreFocus: false })));
}
