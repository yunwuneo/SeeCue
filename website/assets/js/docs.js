// Support pages controller: reuse site theme switcher, container scroll-spy,
// direct hash navigation, and accessible mobile TOC drawer.

import { initTheme } from './theme.js';
import { reducedMotion } from './motion.js';

function scrollToSection(mainEl, id, { smooth = true, focusHeading = false } = {}) {
  if (!mainEl || !id) return false;
  const target = document.getElementById(id);
  if (!target || target === mainEl || !mainEl.contains(target)) return false;

  const mainRect = mainEl.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  const top = Math.max(0, mainEl.scrollTop + (targetRect.top - mainRect.top) - 16);

  mainEl.scrollTo({
    top,
    behavior: smooth && !reducedMotion() ? 'smooth' : 'instant',
  });

  if (focusHeading) {
    const heading = target.querySelector('h1, h2, h3') || target;
    if (!heading.hasAttribute('tabindex')) {
      heading.setAttribute('tabindex', '-1');
    }
    heading.focus({ preventScroll: true });
  }
  return true;
}

function safeDecodeHash(raw) {
  if (!raw) return '';
  const stripped = raw.startsWith('#') ? raw.slice(1) : raw;
  try {
    return decodeURIComponent(stripped);
  } catch {
    return stripped;
  }
}

function initDocNavigation() {
  const mainEl = document.getElementById('doc-main');
  if (!mainEl) return;

  const tocLinks = Array.from(document.querySelectorAll('.doc-toc__link[href^="#"]'));
  const sections = Array.from(mainEl.querySelectorAll('.doc-section[id]'));
  let activeSection = '';

  const setActive = (id) => {
    if (id === activeSection) return;
    activeSection = id;
    tocLinks.forEach((link) => {
      const match = link.getAttribute('href') === `#${id}`;
      link.classList.toggle('is-active', match);
      if (match) {
        link.setAttribute('aria-current', 'location');
      } else {
        link.removeAttribute('aria-current');
      }
    });
  };

  // Initial scroll-spy state (guarded against malformed percent-encoded hashes)
  const initialHash = safeDecodeHash(window.location.hash);
  if (initialHash && scrollToSection(mainEl, initialHash, { smooth: false, focusHeading: false })) {
    setActive(initialHash);
  } else if (sections.length) {
    setActive(sections[0].id);
  }

  if (sections.length) {
    let frame = null;
    const syncActive = () => {
      frame = null;
      const atBottom = mainEl.scrollTop > 0 && mainEl.scrollTop + mainEl.clientHeight >= mainEl.scrollHeight - 1;
      const readingLine = mainEl.getBoundingClientRect().top + 32;
      const section = atBottom
        ? sections.at(-1)
        : sections.findLast((entry) => entry.getBoundingClientRect().top <= readingLine) || sections[0];
      setActive(section.id);
    };
    const queueSync = () => {
      if (frame === null) frame = window.requestAnimationFrame(syncActive);
    };
    mainEl.addEventListener('scroll', queueSync, { passive: true });
    window.addEventListener('resize', queueSync, { passive: true });
  }

  // Handle direct hash changes (browser back/forward or manual hash edits)
  window.addEventListener('hashchange', () => {
    const id = safeDecodeHash(window.location.hash);
    if (!id) {
      mainEl.scrollTo({ top: 0, behavior: 'instant' });
      mainEl.focus({ preventScroll: true });
      return;
    }
    if (scrollToSection(mainEl, id, { smooth: true, focusHeading: true })) {
      setActive(id);
    }
  });

  // Native <dialog> mobile TOC drawer (built-in Esc, focus trap & focus restore)
  const drawer = document.getElementById('doc-toc-drawer');
  const openBtn = document.querySelector('[data-toc-open]');
  const closeEls = drawer ? drawer.querySelectorAll('[data-toc-close]') : [];
  let skipNextRestore = false;

  const openDrawer = () => {
    if (!drawer || !openBtn || typeof drawer.showModal !== 'function') return;
    skipNextRestore = false;
    drawer.showModal();
    openBtn.setAttribute('aria-expanded', 'true');
  };

  const closeDrawer = ({ skipRestore = false } = {}) => {
    if (!drawer || !drawer.open) return;
    skipNextRestore = skipRestore;
    drawer.close();
  };

  if (openBtn && drawer) {
    openBtn.addEventListener('click', openDrawer);
    closeEls.forEach((el) => el.addEventListener('click', () => closeDrawer()));
    drawer.addEventListener('click', (e) => {
      if (e.target === drawer) closeDrawer();
    });
    drawer.addEventListener('close', () => {
      openBtn.setAttribute('aria-expanded', 'false');
      if (skipNextRestore) {
        skipNextRestore = false;
      } else if (typeof openBtn.focus === 'function') {
        openBtn.focus({ preventScroll: true });
      }
    });
    window.matchMedia('(min-width: 960px)').addEventListener('change', ({ matches }) => {
      if (!matches || !drawer.open) return;
      closeDrawer({ skipRestore: true });
      mainEl.focus({ preventScroll: true });
    });
  }

  document.querySelector('.skip-link')?.addEventListener('click', (event) => {
    event.preventDefault();
    mainEl.focus({ preventScroll: true });
  });

  tocLinks.forEach((link) => {
    link.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const href = link.getAttribute('href');
      const id = safeDecodeHash(href);
      if (!id) return;
      const inDrawer = drawer && drawer.contains(link);
      if (inDrawer) {
        closeDrawer({ skipRestore: true });
      }
      if (scrollToSection(mainEl, id, { smooth: true, focusHeading: true })) {
        e.preventDefault();
        setActive(id);
        if (window.location.hash !== href) {
          window.history.pushState(null, '', href);
        }
      }
    });
  });
}

function bootstrap() {
  initTheme();
  initDocNavigation();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
