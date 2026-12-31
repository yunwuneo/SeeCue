// iOS screenshots scrollytelling (desktop >= 960) & horizontal scroll-snap carousel (< 960)

import { setDeviceShot, setDeviceHighlight, bindTablistKeys } from './device.js';
import { reducedMotion } from './motion.js';

// Pixel-verified normalized bounding boxes against 1320x2868 iOS screenshots
const STEP_CONFIG = [
  { shot: '01-agent', shotAfter: '03-agent-coach', box: null },
  { shot: '04-cue-coach', box: { x: 0.036, y: 0.411, w: 0.834, h: 0.093 } },
  { shot: '07-sandbox', box: { x: 0.785, y: 0.228, w: 0.178, h: 0.034 } },
  { shot: '06-contact', box: { x: 0.030, y: 0.340, w: 0.940, h: 0.048 } },
  { shot: '08-self-profile', box: { x: 0.078, y: 0.271, w: 0.406, h: 0.023 } },
];

export function initScreens({ onTryMode }) {
  const section = document.getElementById('screens');
  if (!section) return;

  // Bind "在上面试试这个 ↑" links
  section.querySelectorAll('[data-try-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (onTryMode) onTryMode(btn.dataset.tryMode);
    });
  });

  // Desktop scrollytelling
  const steps = Array.from(section.querySelectorAll('.screens-step'));
  const stickyDevice = section.querySelector('[data-screens-device]');
  const scrollHint = section.querySelector('[data-scroll-hint]');
  let step1Played = false;
  let step1Timer = null;

  const updateScrollHint = (activeIdx) => {
    if (!scrollHint) return;
    scrollHint.classList.toggle('is-hidden', activeIdx > 0);
  };

  const activateDesktopStep = (idx) => {
    const cfg = STEP_CONFIG[idx];
    if (!cfg || !stickyDevice) return;

    steps.forEach((el, i) => el.classList.toggle('is-active', i === idx));
    updateScrollHint(idx);

    if (step1Timer) {
      window.clearTimeout(step1Timer);
      step1Timer = null;
    }

    if (idx === 0 && cfg.shotAfter) {
      setDeviceHighlight(stickyDevice, null);
      if (!step1Played && !reducedMotion()) {
        setDeviceShot(stickyDevice, cfg.shot);
        step1Played = true;
        step1Timer = window.setTimeout(() => {
          setDeviceShot(stickyDevice, cfg.shotAfter);
        }, 1800);
      } else {
        setDeviceShot(stickyDevice, cfg.shotAfter);
      }
      return;
    }

    setDeviceShot(stickyDevice, cfg.shot);
    setDeviceHighlight(stickyDevice, cfg.box);
  };

  if (steps.length && stickyDevice && typeof IntersectionObserver !== 'undefined') {
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const idx = Number(entry.target.dataset.stepIdx || 0);
            activateDesktopStep(idx);
          }
        }
      },
      { rootMargin: '-32% 0px -38% 0px', threshold: 0.2 }
    );
    steps.forEach((el) => io.observe(el));
  }

  if (scrollHint) {
    let hintRaf = null;
    const onScroll = () => {
      if (hintRaf) return;
      hintRaf = window.requestAnimationFrame(() => {
        hintRaf = null;
        const firstStep = steps[0];
        if (!firstStep) return;
        const rect = firstStep.getBoundingClientRect();
        // Fade out cleanly as soon as step 1 begins scrolling off the top zone
        if (rect.top < 10) {
          scrollHint.classList.add('is-hidden');
        } else if (steps[0].classList.contains('is-active')) {
          scrollHint.classList.remove('is-hidden');
        }
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // Mobile horizontal carousel sync
  const carousel = section.querySelector('[data-screens-carousel]');
  const pillsWrap = section.querySelector('.screens-mobile__pills');
  const pills = Array.from(section.querySelectorAll('[data-mobile-step]'));
  const dots = Array.from(section.querySelectorAll('[data-mobile-dot]'));
  const slides = Array.from(section.querySelectorAll('.screens-slide'));

  if (!carousel || !slides.length) return;

  const setActiveMobile = (idx) => {
    pills.forEach((p, i) => {
      const active = i === idx;
      p.setAttribute('aria-selected', String(active));
      p.tabIndex = active ? 0 : -1;
    });
    dots.forEach((d, i) => {
      const active = i === idx;
      d.classList.toggle('is-active', active);
      if (active) {
        d.setAttribute('aria-current', 'true');
      } else {
        d.removeAttribute('aria-current');
      }
    });
  };

  const scrollToSlide = (idx) => {
    const slide = slides[idx];
    if (!slide) return;
    carousel.scrollTo({
      left: slide.offsetLeft - carousel.offsetLeft - (carousel.clientWidth - slide.clientWidth) / 2,
      behavior: reducedMotion() ? 'auto' : 'smooth',
    });
    setActiveMobile(idx);
  };

  pills.forEach((btn, i) => btn.addEventListener('click', () => scrollToSlide(i)));
  if (pillsWrap) {
    bindTablistKeys(pillsWrap, pills, (_, i) => scrollToSlide(i));
  }
  dots.forEach((btn, i) => btn.addEventListener('click', () => scrollToSlide(i)));

  let scrollRaf = null;
  carousel.addEventListener(
    'scroll',
    () => {
      if (scrollRaf) return;
      scrollRaf = window.requestAnimationFrame(() => {
        scrollRaf = null;
        const center = carousel.scrollLeft + carousel.clientWidth / 2;
        let closest = 0;
        let best = Infinity;
        slides.forEach((s, i) => {
          const sc = s.offsetLeft + s.clientWidth / 2;
          const dist = Math.abs(sc - center);
          if (dist < best) {
            best = dist;
            closest = i;
          }
        });
        setActiveMobile(closest);
      });
    },
    { passive: true }
  );
}
