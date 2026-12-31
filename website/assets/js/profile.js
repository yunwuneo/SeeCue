// Interactive TA 的档案 drawer with sliding tab underline, segmented status counts,
// expandable diff proposals, accept/skip transitions, and reset.

import { initSegmentedGroup, bindTablistKeys } from './device.js';
import { announce, iconMarkup } from './clipboard.js';
import { reducedMotion } from './motion.js';

function createInitialData() {
  return {
    tab: 'traits',
    status: 'confirmed',
    expanded: false,
    proposalIdx: 0,
    traits: [
      { id: 't1', cat: '艺术与展览', text: '喜欢当代插画、木版画和独立摄影展', source: '聊天得出', status: 'confirmed' },
      { id: 't2', cat: '咖啡偏好', text: '偏好浅烘手冲和澳白，不太喝加糖拿铁', source: '聊天得出', status: 'confirmed' },
      { id: 't3', cat: '宠物', text: '养了一只橘白短毛猫，叫“年糕”', source: '聊天得出', status: 'confirmed' },
      { id: 't4', cat: '回复节奏', text: '工作时间回复偏慢，晚八点后话变多', source: '聊天得出', status: 'confirmed' },
      {
        id: 't5',
        cat: '社交偏好',
        text: '偏好安静的文艺空间',
        source: '读主页',
        status: 'pending',
        evidence: '12-24 的聊天里她说“人多的地方待久了会累”',
      },
      {
        id: 't6',
        cat: '兴趣喜好',
        text: '最近可能在准备一场插画小展',
        source: '读主页',
        status: 'pending',
        evidence: '主页动态里反复提到画稿收尾和布展排期',
      },
    ],
    memories: [
      { id: 'm1', cat: '偏好', text: '林夏偏好浅烘手冲，不太喝加糖拿铁', meta: '12-28' },
      { id: 'm2', cat: '生活', text: '养了一只叫“年糕”的橘白短毛猫', meta: '12-22' },
      { id: 'm3', cat: '习惯', text: '周日常去西岸美术馆和独立书店看展', meta: '12-19' },
    ],
    records: [
      { id: 'r1', cat: '帮我回', text: '林夏周六看展怎么接', meta: '12-31 12:03' },
      { id: 'r2', cat: '发前看看', text: '约看展的消息', meta: '12-31 11:48' },
    ],
  };
}

function popEl(el) {
  if (!el || reducedMotion()) return;
  el.classList.remove('is-copy-pop');
  void el.offsetWidth;
  el.classList.add('is-copy-pop');
}

export function initProfile() {
  const drawer = document.getElementById('profile-drawer');
  if (!drawer) return null;

  let data = createInitialData();
  let lastEnteredId = null;
  let acceptTimer = null;
  let enterTimer = null;
  let resetToken = 0;

  const cancelPendingAccept = () => {
    resetToken += 1;
    if (acceptTimer) {
      window.clearTimeout(acceptTimer);
      acceptTimer = null;
    }
    if (enterTimer) {
      window.clearTimeout(enterTimer);
      enterTimer = null;
    }
  };

  const tabsWrap = drawer.querySelector('[data-drawer-tabs]');
  const tabBtns = Array.from(drawer.querySelectorAll('[data-drawer-tab]'));
  const tabLine = drawer.querySelector('[data-drawer-tab-line]');
  const segEl = drawer.querySelector('[data-drawer-seg]');
  const banner = drawer.querySelector('[data-proposal-banner]');
  const bannerLabel = drawer.querySelector('[data-proposal-label]');
  const bannerTrigger = drawer.querySelector('[data-proposal-trigger]');
  const expandWrap = drawer.querySelector('[data-proposal-expand]');
  const card = drawer.querySelector('[data-proposal-card]');
  const listEl = drawer.querySelector('[data-drawer-list]');
  const filterRow = drawer.querySelector('[data-drawer-filter-row]');
  const resetBtn = drawer.querySelector('[data-profile-reset]');

  const syncTabLine = () => {
    const active = tabBtns.find((b) => b.getAttribute('aria-selected') === 'true');
    if (!active || !tabLine) return;
    tabLine.style.width = `${active.offsetWidth}px`;
    tabLine.style.transform = `translateX(${active.offsetLeft}px)`;
  };

  const statusSeg = initSegmentedGroup(segEl, (val) => {
    data.status = val;
    renderList();
  });

  const getPending = () => data.traits.filter((t) => t.status === 'pending' && !t.skipped);

  function updateCounts({ pop = false } = {}) {
    const cConfirmed = data.traits.filter((t) => t.status === 'confirmed').length;
    const cPending = data.traits.filter((t) => t.status === 'pending').length;
    const cDisabled = data.traits.filter((t) => t.status === 'disabled').length;

    const tabTraits = drawer.querySelector('[data-tab-count="traits"]');
    const tabMemories = drawer.querySelector('[data-tab-count="memories"]');
    const tabRecords = drawer.querySelector('[data-tab-count="records"]');
    if (tabTraits) tabTraits.textContent = String(data.traits.length);
    if (tabMemories) tabMemories.textContent = String(data.memories.length);
    if (tabRecords) tabRecords.textContent = String(data.records.length);

    const elConf = segEl.querySelector('[data-count="confirmed"]');
    const elPend = segEl.querySelector('[data-count="pending"]');
    const elDis = segEl.querySelector('[data-count="disabled"]');
    if (elConf) {
      elConf.textContent = String(cConfirmed);
      if (pop) popEl(elConf);
    }
    if (elPend) {
      elPend.textContent = String(cPending);
      if (pop) popEl(elPend);
    }
    if (elDis) elDis.textContent = String(cDisabled);
  }

  function renderBanner() {
    const pending = getPending();
    if (data.tab !== 'traits') {
      banner.hidden = true;
      return;
    }

    if (pending.length === 0) {
      banner.hidden = false;
      banner.classList.add('is-done');
      banner.style.opacity = '1';
      bannerLabel.textContent = '待确认的变化已处理';
      bannerTrigger.hidden = true;
      expandWrap.classList.remove('is-open');
      return;
    }

    banner.hidden = false;
    banner.classList.remove('is-done');
    banner.style.opacity = '1';
    bannerTrigger.hidden = false;
    bannerLabel.textContent =
      pending.length === 2
        ? '有 2 条新印象变化待你确认'
        : `还有 ${pending.length} 条待你确认`;

    const current = pending[0];
    expandWrap.classList.toggle('is-open', data.expanded);
    bannerTrigger.setAttribute('aria-expanded', String(data.expanded));

    card.innerHTML = `
      <div class="proposal-card__title">${current.text}</div>
      <div class="proposal-card__diff">
        <span class="badge badge--warning">待验证</span>
        <span style="color:var(--nm-fg-subtle)">→</span>
        <span class="badge badge--success">已确认</span>
      </div>
      <p class="proposal-card__evidence">依据：${current.evidence}</p>
      <div class="proposal-card__actions">
        <button type="button" class="btn btn--ghost-accent btn--sm" data-proposal-accept="${current.id}">
          ${iconMarkup('check')}
          <span>采纳</span>
        </button>
        <button type="button" class="btn btn--text" data-proposal-skip="${current.id}">先不改</button>
      </div>
    `;

    card.querySelector('[data-proposal-accept]').addEventListener('click', (e) => {
      const btn = e.currentTarget;
      popEl(btn);
      acceptProposal(current.id);
    });
    card.querySelector('[data-proposal-skip]').addEventListener('click', () => {
      skipProposal(current.id);
    });
  }

  function acceptProposal(id) {
    if (acceptTimer) {
      window.clearTimeout(acceptTimer);
      acceptTimer = null;
    }
    const item = data.traits.find((t) => t.id === id);
    if (!item) return;

    const actionBtns = card.querySelectorAll('button');
    actionBtns.forEach((b) => {
      b.disabled = true;
    });

    const token = resetToken;
    const finalize = () => {
      acceptTimer = null;
      if (token !== resetToken) return;
      item.status = 'confirmed';
      item.source = '聊天得出';
      lastEnteredId = item.id;
      data.status = 'confirmed';
      statusSeg.setValue('confirmed');
      updateCounts({ pop: true });
      renderList();
      renderBanner();
      announce(`已采纳：${item.text}`);
      if (enterTimer) window.clearTimeout(enterTimer);
      enterTimer = window.setTimeout(() => {
        enterTimer = null;
        if (token !== resetToken) return;
        lastEnteredId = null;
      }, 800);
    };

    const existingRow = listEl.querySelector(`[data-trait-id="${id}"]`);
    if (existingRow && !reducedMotion()) {
      existingRow.classList.add('is-leaving');
      acceptTimer = window.setTimeout(finalize, 220);
    } else {
      finalize();
    }
  }

  function skipProposal(id) {
    cancelPendingAccept();
    const item = data.traits.find((t) => t.id === id);
    if (!item) return;
    item.skipped = true;
    data.expanded = false;
    renderBanner();
    announce('已暂缓这条印象变化');
  }

  function renderList() {
    filterRow.hidden = data.tab !== 'traits';

    if (data.tab === 'traits') {
      const rows = data.traits.filter((t) => t.status === data.status);
      if (!rows.length) {
        const emptyText =
          data.status === 'disabled'
            ? '还没有停用的印象'
            : data.status === 'pending'
              ? '当前没有待验证的印象'
              : '还没有已确认的印象';
        listEl.innerHTML = `<div class="drawer-empty">${emptyText}</div>`;
        return;
      }
      // Put newly promoted item at top
      const ordered = [...rows].sort((a, b) => (a.id === lastEnteredId ? -1 : b.id === lastEnteredId ? 1 : 0));
      listEl.innerHTML = ordered
        .map(
          (r) => `
          <div class="trait-row ${r.id === lastEnteredId ? 'is-entering' : ''}" data-trait-id="${r.id}">
            <span class="badge badge--sand">${r.cat}</span>
            <span class="trait-row__text">${r.text}</span>
            <span class="trait-row__meta">${r.source}</span>
          </div>
        `
        )
        .join('');
      return;
    }

    if (data.tab === 'memories') {
      listEl.innerHTML = data.memories
        .map(
          (m) => `
          <div class="trait-row">
            <span class="badge badge--neutral">${m.cat}</span>
            <span class="trait-row__text">${m.text}</span>
            <span class="trait-row__meta tabular">${m.meta}</span>
          </div>
        `
        )
        .join('');
      return;
    }

    listEl.innerHTML = data.records
      .map(
        (r) => `
        <div class="trait-row">
          <span class="badge badge--accent">${r.cat}</span>
          <span class="trait-row__text">${r.text}</span>
          <span class="trait-row__meta tabular">${r.meta}</span>
        </div>
      `
      )
      .join('');
  }

  const selectTab = (tab) => {
    data.tab = tab;
    tabBtns.forEach((b) => {
      const active = b.dataset.drawerTab === tab;
      b.setAttribute('aria-selected', String(active));
      b.tabIndex = active ? 0 : -1;
    });
    syncTabLine();
    renderBanner();
    renderList();
    if (tab === 'traits') {
      statusSeg.refresh();
    }
  };

  tabBtns.forEach((btn) => btn.addEventListener('click', () => selectTab(btn.dataset.drawerTab)));
  bindTablistKeys(tabsWrap, tabBtns, (btn) => selectTab(btn.dataset.drawerTab));

  bannerTrigger.addEventListener('click', () => {
    data.expanded = !data.expanded;
    renderBanner();
  });

  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      cancelPendingAccept();
      data = createInitialData();
      lastEnteredId = null;
      selectTab('traits');
      statusSeg.setValue('confirmed');
      updateCounts();
      renderBanner();
      renderList();
      statusSeg.refresh();
      announce('已重置林夏的示例档案');
    });
  }

  window.addEventListener('resize', syncTabLine, { passive: true });
  window.requestAnimationFrame(syncTabLine);
  updateCounts();
  renderBanner();
  renderList();

  return {
    highlightProposal() {
      const sec = document.getElementById('profile');
      if (sec) sec.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth' });
      selectTab('traits');
      if (getPending().length === 0) {
        cancelPendingAccept();
        data = createInitialData();
        lastEnteredId = null;
        updateCounts();
        renderBanner();
        renderList();
        statusSeg.refresh();
      }
      window.setTimeout(() => {
        banner.classList.remove('is-tour-ring-3');
        void banner.offsetWidth;
        banner.classList.add('is-tour-ring-3');
        if (bannerTrigger && !bannerTrigger.hidden) bannerTrigger.focus({ preventScroll: true });
      }, 420);
    },
  };
}
