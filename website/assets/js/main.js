// Entry point: wire up all SeeCue website modules

import { initTheme } from './theme.js';
import { initNav } from './nav.js';
import { initReveals, initPauseOffscreen } from './reveal.js';
import { createCatHead, createCatPeek } from './cat.js';
import { initSandbox } from './sandbox.js';
import { initScreens } from './screens.js';
import { initProfile } from './profile.js';
import { initBackup } from './backup.js';
import { initPlatforms } from './platforms.js';
import { subscribePointer, finePointer, reducedMotion } from './motion.js';
import { copyText, flashButtonCopied, announce, iconMarkup } from './clipboard.js';
import { bindTablistKeys, initSegmentedGroup } from './device.js';

const GITHUB_RELEASE_TAG = 'v0.1.1';
const GITHUB_MIRROR_PREFIX = 'https://gh-proxy.com/';

/**
 * 各平台下载与体验链接统一配置
 * - 留空（''）时，页面自动显示为柔和禁用态「即将开放」
 * - 填入完整 URL（如 https://...）后，自动变为可点击跳转链接
 */
const DOWNLOAD_LINKS = {
  ios: 'https://testflight.apple.com/join/TUzatQXS', // TestFlight 链接
  macos: 'https://github.com/yunwuneo/SeeCue/releases/download/v0.1.1/SeeCue-0.1.1-macos-arm64.dmg', // Apple Silicon .dmg
  macosUniversal: 'https://github.com/yunwuneo/SeeCue/releases/download/v0.1.1/SeeCue-0.1.1-macos-universal.dmg', // 通用版 .dmg
  windows: 'https://github.com/yunwuneo/SeeCue/releases/download/v0.1.1/SeeCue_0.1.1_x64-setup.exe', // .exe 安装包
  android: 'https://github.com/yunwuneo/SeeCue/releases/download/v0.1.1/SeeCue-0.1.1-android-arm64.apk', // .apk 安装包
  web: '', // 在线体验链接
  github: 'https://github.com/yunwuneo/SeeCue', // GitHub 自部署仓库链接
  releases: 'https://github.com/yunwuneo/SeeCue/releases/tag/v0.1.1', // Release 发布页
};

function toMirrorUrl(url) {
  if (!url) return '';
  return url.startsWith('https://github.com/') ? `${GITHUB_MIRROR_PREFIX}${url}` : url;
}

const HERO_CARD_META = {
  coach: {
    label: '帮我回界面',
    noteA: { kicker: 'See · 读懂 TA', text: '她在等你的主动邀约' },
    noteB: { kicker: 'Cue · 稳妥', text: '周六下午正好空着' },
  },
  contact: {
    label: '联系人概览界面',
    noteA: { kicker: '档案 · 待验证', text: '有 2 条新印象变化待你确认' },
    noteB: { kicker: '记忆 · 留存', text: '聊过的细节都收在一页里' },
  },
  sandbox: {
    label: '发前看看界面',
    noteA: { kicker: '发前预演', text: '先看一眼哪里可能会别扭' },
    noteB: { kicker: '反应预测', text: 'TA 可能会顺着这个接话' },
  },
};

function initHeroDeck() {
  const wrap = document.querySelector('[data-hero-deck]');
  if (!wrap) return;

  const cards = Array.from(wrap.querySelectorAll('[data-hero-card]'));
  if (cards.length < 3) return;

  const noteAKicker = wrap.querySelector('[data-note-a-kicker]');
  const noteAText = wrap.querySelector('[data-note-a-text]');
  const noteBKicker = wrap.querySelector('[data-note-b-kicker]');
  const noteBText = wrap.querySelector('[data-note-b-text]');
  const notes = Array.from(wrap.querySelectorAll('.hero__note'));

  const swapToCenter = (targetCard) => {
    const targetSlot = targetCard.dataset.slot;
    if (targetSlot === 'center') return;

    const currentCenter = cards.find((c) => c.dataset.slot === 'center');
    if (!currentCenter) return;

    currentCenter.dataset.slot = targetSlot;
    currentCenter.setAttribute('aria-pressed', 'false');
    const prevMeta = HERO_CARD_META[currentCenter.dataset.heroCard];
    if (prevMeta) currentCenter.setAttribute('aria-label', `查看${prevMeta.label}`);

    targetCard.dataset.slot = 'center';
    targetCard.setAttribute('aria-pressed', 'true');
    const nextMeta = HERO_CARD_META[targetCard.dataset.heroCard];
    if (nextMeta) {
      targetCard.setAttribute('aria-label', `当前展示：${nextMeta.label}`);
      notes.forEach((n) => n.classList.add('is-swapping'));
      window.setTimeout(() => {
        if (noteAKicker) noteAKicker.textContent = nextMeta.noteA.kicker;
        if (noteAText) noteAText.textContent = nextMeta.noteA.text;
        if (noteBKicker) noteBKicker.textContent = nextMeta.noteB.kicker;
        if (noteBText) noteBText.textContent = nextMeta.noteB.text;
        notes.forEach((n) => n.classList.remove('is-swapping'));
      }, 120);
      announce(`已切换主屏为${nextMeta.label}`);
    }
  };

  cards.forEach((card) => {
    card.addEventListener('click', () => swapToCenter(card));
  });
}

const DOWNLOAD_META = {
  ios: { label: 'TestFlight', icon: 'external-link', mirrorable: false },
  macos: { label: '下载 .dmg', icon: 'download', mirrorable: true },
  windows: { label: '下载 .exe', icon: 'download', mirrorable: true },
  android: { label: '下载 .apk', icon: 'download', mirrorable: true },
  web: { label: '在线体验', icon: 'external-link', mirrorable: false },
};

function initDownloadLinks() {
  const grid = document.querySelector('[data-download-grid]');
  const sourceGroup = document.querySelector('[data-download-source-group]');
  const sourceHint = document.querySelector('[data-download-source-hint]');

  const renderDownloads = (sourceMode = 'direct') => {
    const isMirror = sourceMode === 'mirror';

    if (sourceHint) {
      const releasesLink = DOWNLOAD_LINKS.releases
        ? ` <a href="${DOWNLOAD_LINKS.releases}" target="_blank" rel="noopener noreferrer">查看 ${GITHUB_RELEASE_TAG} 发布页</a>`
        : '';
      sourceHint.innerHTML = isMirror
        ? `<span>当前通过 gh-proxy.com 国内镜像加速 GitHub Release · iOS 直连 TestFlight</span>${releasesLink}`
        : `<span>当前为 GitHub Release ${GITHUB_RELEASE_TAG} 直连 · 国内可切换镜像加速</span>${releasesLink}`;
    }

    if (!grid) return;

    Object.entries(DOWNLOAD_META).forEach(([key, meta]) => {
      const item = grid.querySelector(`[data-download-item="${key}"]`);
      const actionEl = item && item.querySelector('[data-download-action]');
      const subEl = item && item.querySelector('[data-download-sub]');
      if (!item || !actionEl) return;

      const rawUrl = (DOWNLOAD_LINKS[key] || '').trim();
      if (rawUrl) {
        const primaryUrl = meta.mirrorable && isMirror ? toMirrorUrl(rawUrl) : rawUrl;

        item.classList.remove('is-soon');
        item.classList.add('is-ready');

        const link = document.createElement('a');
        link.className = 'download-item__action';
        link.dataset.downloadAction = '';
        link.href = primaryUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.innerHTML = `${iconMarkup(meta.icon)}<span>${meta.label}</span>`;
        actionEl.replaceWith(link);

        if (subEl) {
          if (key === 'ios') {
            subEl.innerHTML = '<span class="download-item__sub-note">Apple 官方通道</span>';
          } else if (key === 'macos' && DOWNLOAD_LINKS.macosUniversal) {
            const univUrl = isMirror
              ? toMirrorUrl(DOWNLOAD_LINKS.macosUniversal)
              : DOWNLOAD_LINKS.macosUniversal;
            subEl.innerHTML = `<a class="download-item__sub-link" href="${univUrl}" target="_blank" rel="noopener noreferrer">通用版</a>`;
          } else {
            subEl.innerHTML = '';
          }
        }
      } else {
        item.classList.add('is-soon');
        item.classList.remove('is-ready');
        if (subEl) subEl.innerHTML = '';
      }
    });
  };

  renderDownloads('direct');

  if (sourceGroup) {
    initSegmentedGroup(sourceGroup, (mode) => {
      renderDownloads(mode);
      announce(mode === 'mirror' ? '已切换至国内镜像加速下载' : '已切换至 GitHub 直连下载');
    });
  }

  const githubLink = document.querySelector('[data-github-link]');
  if (githubLink) {
    const repoUrl = (DOWNLOAD_LINKS.github || '').trim();
    if (repoUrl) {
      githubLink.href = repoUrl;
      githubLink.hidden = false;
    } else {
      githubLink.hidden = true;
    }
  }
}

function initHeroParallax() {
  const stage = document.querySelector('.hero__stage');
  const notes = Array.from(document.querySelectorAll('.hero__note'));
  if (!stage || !notes.length) return;

  subscribePointer((x, y) => {
    if (!finePointer() || reducedMotion()) return;
    if (x === null || y === null) {
      notes.forEach((n) => (n.style.transform = ''));
      return;
    }
    const r = stage.getBoundingClientRect();
    const nx = Math.max(-1, Math.min(1, (x - (r.left + r.width / 2)) / (r.width / 1.5)));
    const ny = Math.max(-1, Math.min(1, (y - (r.top + r.height / 2)) / (r.height / 1.5)));
    notes.forEach((n, i) => {
      const mul = i === 0 ? 5.5 : -5.5;
      n.style.transform = `translate(${(nx * mul).toFixed(2)}px, ${(ny * mul).toFixed(2)}px)`;
    });
  });
}

const CMD_DATA = {
  apple: {
    req: '需要 Xcode 26 与 XcodeGen',
    lines: ['pnpm apple:gen', 'pnpm apple:ios:install', 'pnpm apple:macos:build'],
    hint: 'iOS 真机安装与 macOS 原生构建命令',
  },
  windows: {
    req: '需要 Rust 与 Tauri v2 CLI',
    lines: ['pnpm desktop:fetch-node', 'pnpm desktop:prepare', 'pnpm desktop:build'],
    hint: 'Windows 桌面端打包便携运行时与安装包',
  },
  android: {
    req: '需要 Rust、Tauri v2 CLI 与 Android SDK / NDK',
    lines: ['pnpm mobile:android:init', 'pnpm mobile:android:build'],
    hint: '生成 Android Debug APK（release 请加 :release）',
  },
  web: {
    req: 'Node.js ≥ 22.5 与 pnpm',
    lines: ['pnpm install', 'pnpm dev'],
    hint: '启动后打开 http://localhost:3000 即可使用',
  },
};

function initGetCommands() {
  const card = document.querySelector('[data-cmd-card]');
  if (!card) return;

  const tabs = Array.from(card.querySelectorAll('[data-cmd-tab]'));
  const reqEl = card.querySelector('[data-cmd-req]');
  const linesEl = card.querySelector('[data-cmd-lines]');
  const hintEl = card.querySelector('[data-cmd-hint]');

  const renderLines = (key) => {
    const d = CMD_DATA[key] || CMD_DATA.apple;
    reqEl.textContent = d.req;
    hintEl.textContent = d.hint;
    linesEl.innerHTML = d.lines
      .map(
        (cmd) => `
        <div class="cmd-line">
          <code>${cmd}</code>
          <button type="button" class="icon-btn" style="width:36px;height:36px" data-copy-cmd="${cmd}" aria-label="复制命令 ${cmd}">
            ${iconMarkup('copy')}
          </button>
        </div>
      `
      )
      .join('');

    linesEl.querySelectorAll('[data-copy-cmd]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cmd = btn.dataset.copyCmd;
        const ok = await copyText(cmd);
        if (!ok) {
          announce('复制失败，请手动复制');
          return;
        }
        flashButtonCopied(btn, { resetLabel: undefined, resetIcon: 'copy' });
        announce(`已复制命令：${cmd}`);
      });
    });
  };

  const tabsWrap = card.querySelector('.cmd-tabs');
  const selectCmdTab = (btn) => {
    const key = btn.dataset.cmdTab;
    tabs.forEach((t) => {
      const active = t === btn;
      t.setAttribute('aria-selected', String(active));
      t.tabIndex = active ? 0 : -1;
    });
    renderLines(key);
  };

  tabs.forEach((btn) => {
    btn.addEventListener('click', () => selectCmdTab(btn));
  });
  if (tabsWrap) {
    bindTablistKeys(tabsWrap, tabs, (btn) => selectCmdTab(btn));
  }

  renderLines('apple');
}

function bootstrap() {
  initTheme();
  initNav();
  initReveals();
  initPauseOffscreen();
  initHeroDeck();
  initHeroParallax();

  // Official black cat IP instances
  const heroCatEl = document.getElementById('hero-cat');
  if (heroCatEl) createCatHead(heroCatEl, { size: 96 });

  const sandboxCatEl = document.getElementById('sandbox-cat');
  const peekCat = sandboxCatEl ? createCatPeek(sandboxCatEl) : null;

  // Interactive modules
  const profileApi = initProfile();
  const sandboxApi = initSandbox({
    cat: peekCat,
    onJumpToProfile: () => profileApi && profileApi.highlightProposal(),
  });

  initScreens({
    onTryMode: (mode) => sandboxApi && sandboxApi.focusSection(mode),
  });

  initBackup();
  initPlatforms();
  initDownloadLinks();
  initGetCommands();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
