// Shared IntersectionObserver helper, scroll reveals, and ambient loop pausing

import { reducedMotion } from './motion.js';

export function observe(el, cb, opts = {}) {
  if (!el || typeof IntersectionObserver === 'undefined') {
    cb(true, null);
    return () => {};
  }
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      cb(entry.isIntersecting, entry);
    }
  }, opts);
  io.observe(el);
  return () => io.disconnect();
}

export function initReveals() {
  const nodes = document.querySelectorAll('.reveal');
  if (!nodes.length) return;

  if (reducedMotion() || typeof IntersectionObserver === 'undefined') {
    nodes.forEach((el) => el.classList.add('is-in'));
    return;
  }

  document.documentElement.classList.add('js-reveal');

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in');
          io.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.14, rootMargin: '0px 0px -4% 0px' }
  );

  nodes.forEach((el) => io.observe(el));
}

export function initPauseOffscreen() {
  const nodes = document.querySelectorAll('[data-ambient-loop]');
  if (!nodes.length) return;

  if (typeof IntersectionObserver === 'undefined') return;

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        entry.target.classList.toggle('is-paused', !entry.isIntersecting);
      }
    },
    { rootMargin: '80px 0px 80px 0px' }
  );

  nodes.forEach((el) => io.observe(el));
}
