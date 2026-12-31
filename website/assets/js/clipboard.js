// Clipboard helper with fallback + polite aria-live announcer

let liveEl = null;
let liveTimer = null;

export function announce(message) {
  if (!liveEl) {
    liveEl = document.getElementById('live-announcer');
  }
  if (!liveEl) return;
  liveEl.textContent = '';
  if (liveTimer) window.clearTimeout(liveTimer);
  liveTimer = window.setTimeout(() => {
    liveEl.textContent = message;
  }, 30);
}

export async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea fallback
    }
  }
  const prevActive = document.activeElement;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    ta.style.top = '0';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (prevActive && typeof prevActive.focus === 'function') {
      prevActive.focus({ preventScroll: true });
    }
    return ok;
  } catch {
    if (prevActive && typeof prevActive.focus === 'function') {
      prevActive.focus({ preventScroll: true });
    }
    return false;
  }
}

export function iconMarkup(name, cls = 'ico') {
  return `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

export function flashButtonCopied(btn, { label = '已复制', resetLabel, resetIcon = 'copy', duration = 1600 } = {}) {
  const originalHtml = btn.dataset.origHtml || btn.innerHTML;
  btn.dataset.origHtml = originalHtml;

  const hasText = Boolean(btn.dataset.copyLabel || btn.textContent.trim());
  btn.innerHTML = hasText
    ? `${iconMarkup('check')}<span>${label}</span>`
    : iconMarkup('check');
  btn.classList.remove('is-copy-pop');
  void btn.offsetWidth;
  btn.classList.add('is-copy-pop');

  if (btn._copyTimer) window.clearTimeout(btn._copyTimer);
  btn._copyTimer = window.setTimeout(() => {
    if (resetLabel !== undefined) {
      btn.innerHTML = `${iconMarkup(resetIcon)}<span>${resetLabel}</span>`;
    } else {
      btn.innerHTML = btn.dataset.origHtml;
    }
    btn.classList.remove('is-copy-pop');
    btn._copyTimer = null;
  }, duration);
}
