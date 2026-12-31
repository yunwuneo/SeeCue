// Interactive SeeCue experience sandbox with progressive enhancement,
// simulated generation, targeted style swap, copy flash, OOC loop, and profile jump.

import { SCENARIOS, STYLES, RISK_MAP, FEEDBACK_OPTIONS } from './sandbox-data.js';
import { initSegmentedGroup, bindTablistKeys } from './device.js';
import { reducedMotion } from './motion.js';
import { copyText, flashButtonCopied, announce, iconMarkup } from './clipboard.js';

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function animateCounters(root) {
  const nodes = root.querySelectorAll('[data-count-to]');
  nodes.forEach((el) => {
    const target = Number(el.dataset.countTo || 0);
    if (reducedMotion()) {
      el.textContent = String(target);
      return;
    }
    const start = performance.now();
    const dur = 420;
    const step = (now) => {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = String(Math.round(eased * target));
      if (t < 1) window.requestAnimationFrame(step);
    };
    el.textContent = '0';
    window.requestAnimationFrame(step);
  });
}

function playTourRing(el, count = 2) {
  if (!el || reducedMotion()) return;
  const cls = count >= 3 ? 'is-tour-ring-3' : 'is-tour-ring';
  el.classList.remove('is-tour-ring', 'is-tour-ring-3');
  void el.offsetWidth;
  el.classList.add(cls);
  el.addEventListener(
    'animationend',
    () => el.classList.remove(cls),
    { once: true }
  );
}

export function initSandbox({ cat, onJumpToProfile }) {
  const section = document.getElementById('try');
  if (!section) return null;

  const scenarioBtns = Array.from(section.querySelectorAll('[data-scenario]'));
  const scenarioList = section.querySelector('[data-scenario-list]');
  const modeGroupEl = section.querySelector('[data-mode-group]');
  const styleGroupEl = section.querySelector('[data-style-group]');
  const inputPane = section.querySelector('[data-sandbox-input]');
  const outputPane = section.querySelector('[data-sandbox-output]');

  const state = {
    scenario: 'cafe',
    mode: 'coach',
    style: 'short',
    edited: false,
    customText: '',
    feedback: null,
    styleFlash: false,
  };

  let pendingTimer = null;
  let isLoadingOutput = false;
  let renderSeq = 0;
  let swapTimers = [];

  const clearSwapTimers = () => {
    swapTimers.forEach((id) => window.clearTimeout(id));
    swapTimers = [];
  };

  const getScenario = () => SCENARIOS.find((s) => s.id === state.scenario) || SCENARIOS[0];

  const modeSeg = initSegmentedGroup(modeGroupEl, (val) => {
    if (val === state.mode) return;
    state.mode = val;
    state.edited = false;
    state.customText = '';
    state.feedback = null;
    state.styleFlash = false;
    scheduleRender({ kind: 'full' });
  });

  const styleSeg = initSegmentedGroup(styleGroupEl, (val) => {
    if (val === state.style) return;
    state.style = val;
    state.styleFlash = true;
    const loading = isLoadingOutput || Boolean(outputPane.querySelector('.sandbox-loading'));
    scheduleRender({ kind: loading ? 'full' : 'style' });
  });

  const selectScenario = (id) => {
    if (id === state.scenario) return;
    state.scenario = id;
    state.edited = false;
    state.customText = '';
    state.feedback = null;
    state.styleFlash = false;
    scenarioBtns.forEach((b) => {
      const active = b.dataset.scenario === id;
      b.setAttribute('aria-selected', String(active));
      b.tabIndex = active ? 0 : -1;
    });
    scheduleRender({ kind: 'full' });
  };

  scenarioBtns.forEach((btn) => {
    btn.addEventListener('click', () => selectScenario(btn.dataset.scenario));
  });
  if (scenarioList) {
    bindTablistKeys(scenarioList, scenarioBtns, (btn) => selectScenario(btn.dataset.scenario));
  }

  function renderInput() {
    if (cat) cat.setFocus(false);
    const sc = getScenario();
    const isPost = state.mode === 'postmortem';
    const isSandbox = state.mode === 'sandbox';
    const defaultVal = isSandbox ? sc.sandbox.draft : sc.incoming;
    const val = state.edited ? state.customText : defaultVal;

    let bodyHtml = '';
    if (isPost) {
      const lines = sc.postmortem.transcript
        .map((m) => {
          const whoCls = m.who === 'me' ? 'chat-bubble--cue' : 'chat-bubble--other';
          return `
            <div class="transcript-item ${m.turning ? 'is-turning' : ''}">
              <div class="chat-bubble ${whoCls}">${escapeHtml(m.text)}</div>
              ${m.turning ? '<span class="transcript-item__tag">拐点</span>' : ''}
            </div>
          `;
        })
        .join('');
      bodyHtml = `
        <div>
          <span class="sandbox-input__label">这段聊天</span>
          <div class="transcript-list">${lines}</div>
        </div>
      `;
    } else {
      const fieldLabel = isSandbox ? '我想这样回' : 'TA 发来的话';
      bodyHtml = `
        <div>
          <span class="sandbox-input__label">TA 刚说的</span>
          <div class="sandbox-bubble-stack">
            <div class="chat-bubble chat-bubble--other">${escapeHtml(sc.incoming)}</div>
          </div>
        </div>
        <div>
          <label class="sandbox-input__label" for="sandbox-textarea">${fieldLabel}</label>
          <textarea id="sandbox-textarea" class="sandbox-textarea" rows="4"></textarea>
        </div>
      `;
    }

    inputPane.innerHTML = `
      <div class="sandbox-input__head">
        <div class="sandbox-contact">
          <span class="avatar-monogram" aria-hidden="true">${escapeHtml(sc.contact.monogram)}</span>
          <span class="sandbox-contact__name">${escapeHtml(sc.contact.name)}</span>
        </div>
        <span class="badge badge--neutral">${escapeHtml(sc.contact.stage)}</span>
      </div>
      ${bodyHtml}
      <div class="sandbox-input__footer">
        <button type="button" class="btn btn--primary" data-run-sandbox>
          ${iconMarkup('sparkles')}
          <span>让 SeeCue 看看</span>
        </button>
        <p class="sandbox-disclaimer">
          ${iconMarkup('sparkles')}
          <span>示例为预设演示，真实使用会结合你的档案与说话风格，由你自己的 AI 服务生成</span>
        </p>
      </div>
    `;

    const ta = inputPane.querySelector('#sandbox-textarea');
    if (ta) {
      ta.value = val;
      ta.addEventListener('focus', () => cat && cat.setFocus(true));
      ta.addEventListener('blur', () => cat && cat.setFocus(false));
      ta.addEventListener('input', () => {
        state.edited = true;
        state.customText = ta.value;
        if (cat) cat.setFocus(true);
      });
    }

    const runBtn = inputPane.querySelector('[data-run-sandbox]');
    if (runBtn) {
      runBtn.addEventListener('click', () => {
        state.styleFlash = false;
        scheduleRender({ kind: 'full' });
      });
    }
  }

  function renderFeedbackBar() {
    const pills = FEEDBACK_OPTIONS.map((label) => {
      const pressed = state.feedback === label;
      return `
        <button type="button" class="feedback-chip" data-feedback="${escapeHtml(label)}" aria-pressed="${pressed}">
          <span class="feedback-chip__dot" aria-hidden="true"></span>
          <span>${escapeHtml(label)}</span>
        </button>
      `;
    }).join('');
    return `
      <div class="feedback-bar">
        <span class="feedback-bar__label">这次感觉</span>
        ${pills}
      </div>
    `;
  }

  function renderCoachHtml(sc) {
    const c = sc.coach;
    const styleObj = STYLES[state.style];
    const tiersHtml = c.tiers
      .map((tier, idx) => {
        const bubbles = tier.bubbles[state.style]
          .map((txt) => `<div class="chat-bubble chat-bubble--cue">${escapeHtml(txt)}</div>`)
          .join('');
        const baseDelay = 400 + idx * 90;
        return `
          <div class="tier-item out-row" style="--d:${baseDelay}ms" data-tier-idx="${idx}">
            <div class="tier-item__head">
              <div class="tier-item__title">
                <span class="tier-dot tier-dot--${tier.tone}" aria-hidden="true"></span>
                <span>${escapeHtml(tier.level)}</span>
                <span style="color:var(--nm-fg-subtle);font-weight:400">·</span>
                <span>${escapeHtml(tier.strategy)}</span>
              </div>
              <div class="tier-item__actions">
                <button type="button" class="btn btn--text" data-copy-tier="${idx}" data-copy-label="复制">
                  ${iconMarkup('copy')}
                  <span>复制</span>
                </button>
                <button type="button" class="btn btn--text" data-try-draft="${idx}">
                  ${iconMarkup('shield-check')}
                  <span>发前看看</span>
                </button>
              </div>
            </div>
            <div class="tier-bubbles" data-tier-bubbles="${idx}">${bubbles}</div>
            <button type="button" class="why-toggle" aria-expanded="false" data-why-toggle="${idx}">
              ${iconMarkup('chevron-right')}
              <span>为什么这样说</span>
            </button>
            <div class="why-body" data-why-body="${idx}">
              <div><p>${escapeHtml(tier.why)}</p></div>
            </div>
          </div>
        `;
      })
      .join('');

    const redFlags = c.redFlags.map((f) => `<li>· ${escapeHtml(f)}</li>`).join('');

    return `
      ${state.edited ? '<div class="sandbox-info-note out-row" style="--d:0ms">示例只演示预设场景，真实使用会读你输入的内容</div>' : ''}
      <div class="out-kicker-row out-row" style="--d:0ms">
        <span class="out-kicker">See · 读懂 TA</span>
        <span class="badge badge--neutral">${iconMarkup('thermometer')}${escapeHtml(c.temperature)}</span>
      </div>
      <p class="out-subtext out-row" style="--d:60ms">${escapeHtml(c.subtext)}</p>
      <p class="out-muted out-row" style="--d:120ms">字面上：${escapeHtml(c.literal)}</p>
      <p class="out-caution out-row" style="--d:180ms">留意：${escapeHtml(c.caution)}</p>
      <div class="red-flag out-row" style="--d:260ms">
        <div class="red-flag__title">${iconMarkup('alert-triangle')}<span>这句先别这样回</span></div>
        <ul class="red-flag__list">${redFlags}</ul>
      </div>
      <div class="out-divider out-row" style="--d:320ms"></div>
      <div class="out-kicker-row out-row" style="--d:340ms">
        <span class="out-kicker">Cue · 挑一句顺口的回</span>
        ${state.styleFlash ? `<span class="out-style-flash">按你的风格：${escapeHtml(styleObj.label)}</span>` : ''}
      </div>
      <div class="tier-list">${tiersHtml}</div>
      ${renderFeedbackBar()}
    `;
  }

  function renderSandboxModeHtml(sc) {
    const s = sc.sandbox;
    const risk = RISK_MAP[s.risk] || RISK_MAP.medium;
    const styleObj = STYLES[state.style];

    const plusHtml = s.plus.map((p) => `<li class="plus-minus__item">· ${escapeHtml(p)}</li>`).join('');
    const minusHtml = s.minus.map((m) => `<li class="plus-minus__item">· ${escapeHtml(m)}</li>`).join('');
    const reactionsHtml = s.reactions
      .map((r, idx) => {
        const bHtml = r.bubbles
          .map((t) => `<div class="chat-bubble chat-bubble--other">${escapeHtml(t)}</div>`)
          .join('');
        return `
          <div class="reaction-item out-row" style="--d:${240 + idx * 80}ms">
            <div class="reaction-item__head">
              <span class="reaction-item__title">${escapeHtml(r.title)}</span>
              <span class="reaction-item__pct tabular">可能性 约 <strong data-count-to="${r.pct}">${r.pct}</strong>%</span>
            </div>
            <div class="sandbox-bubble-stack">${bHtml}</div>
            <p class="out-muted">心里可能在想：${escapeHtml(r.thinking)}</p>
            ${r.caution ? `<p class="out-caution">留意：${escapeHtml(r.caution)}</p>` : ''}
          </div>
        `;
      })
      .join('');

    const rewriteHtml = s.rewrite
      ? `
        <div class="out-row" style="--d:500ms">
          <div class="out-kicker-row" style="margin-bottom:10px">
            <span class="out-kicker">更稳的说法</span>
            <button type="button" class="btn btn--text" data-copy-rewrite data-copy-label="复制">
              ${iconMarkup('copy')}
              <span>复制</span>
            </button>
          </div>
          <div class="tier-bubbles" data-rewrite-bubbles>
            ${s.rewrite[state.style].map((t) => `<div class="chat-bubble chat-bubble--cue">${escapeHtml(t)}</div>`).join('')}
          </div>
        </div>
      `
      : `<p class="out-row" style="--d:500ms;color:var(--nm-success-fg);font-size:var(--fs-small);font-weight:500">${iconMarkup('check')} 这句可以直接发</p>`;

    return `
      ${state.edited ? '<div class="sandbox-info-note out-row" style="--d:0ms">示例只演示预设场景，真实使用会读你输入的内容</div>' : ''}
      <div class="out-kicker-row out-row" style="--d:0ms">
        <span class="out-kicker out-kicker--plain">发前看一眼</span>
        <span class="badge badge--${risk.tone}">${escapeHtml(risk.label)}</span>
      </div>
      <div class="out-row" style="--d:60ms">
        <p class="out-subtext" style="font-size:16.5px;font-weight:500" data-sounds-like>听起来：${escapeHtml(s.soundsLike[state.style])}</p>
        ${state.styleFlash ? `<span class="out-style-flash" style="display:inline-block;margin-top:8px">按你的风格：${escapeHtml(styleObj.label)}</span>` : ''}
      </div>
      <div class="plus-minus out-row" style="--d:140ms">
        <div class="plus-minus__col">
          <div class="plus-minus__head"><span class="tier-dot tier-dot--success"></span><span>加分的地方</span></div>
          <ul>${plusHtml}</ul>
        </div>
        <div class="plus-minus__col">
          <div class="plus-minus__head"><span class="tier-dot tier-dot--danger"></span><span>可能会别扭</span></div>
          <ul>${minusHtml}</ul>
        </div>
      </div>
      <div class="out-row" style="--d:200ms">
        <span class="out-kicker out-kicker--plain" style="display:block;margin-bottom:10px">TA 可能会这样回</span>
        <div class="reaction-list">${reactionsHtml}</div>
      </div>
      <div class="out-divider"></div>
      ${rewriteHtml}
      ${renderFeedbackBar()}
    `;
  }

  function renderPostmortemHtml(sc) {
    const pm = sc.postmortem;
    return `
      <div class="out-kicker-row out-row" style="--d:0ms">
        <span class="out-kicker">聊后复盘</span>
        <span class="badge badge--neutral">温度：${escapeHtml(pm.temperature)}</span>
      </div>
      <p class="out-subtext out-row" style="--d:80ms">${escapeHtml(pm.turningPoint)}</p>
      <div class="out-row" style="--d:160ms">
        <span class="out-kicker out-kicker--plain" style="display:block;margin-bottom:4px">沉淀下来</span>
        <div class="pm-rows">
          <div class="pm-row pm-row--ok">
            <span class="pm-row__ico">${iconMarkup('check')}</span>
            <span><strong>绿灯：</strong>${escapeHtml(pm.keep)}</span>
          </div>
          <div class="pm-row pm-row--warn">
            <span class="pm-row__ico">${iconMarkup('alert-triangle')}</span>
            <span><strong>红灯：</strong>${escapeHtml(pm.avoid)}</span>
          </div>
          <div class="pm-row pm-row--mem">
            <span class="pm-row__ico">${iconMarkup('bookmark')}</span>
            <span><strong>记住的小事：</strong>${escapeHtml(pm.memory)}</span>
          </div>
        </div>
      </div>
      ${pm.proposal ? `
        <div class="pm-proposal out-row" style="--d:280ms">
          <span>印象修正提案：<strong>${escapeHtml(pm.proposal.trait)}</strong> · ${escapeHtml(pm.proposal.from)} → ${escapeHtml(pm.proposal.to)}</span>
          <button type="button" class="btn btn--text" style="color:var(--nm-warning-fg);font-weight:600" data-jump-profile>
            去档案确认 ${iconMarkup('arrow-down')}
          </button>
        </div>
      ` : ''}
      ${renderFeedbackBar()}
    `;
  }

  function bindOutputEvents() {
    const sc = getScenario();

    // Copy tier
    outputPane.querySelectorAll('[data-copy-tier]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.copyTier);
        const tier = sc.coach.tiers[idx];
        const text = tier.bubbles[state.style].join('\n');
        const ok = await copyText(text);
        if (!ok) {
          announce('复制失败，请手动复制');
          return;
        }
        flashButtonCopied(btn, { resetLabel: '复制', resetIcon: 'copy' });
        const bubbleWrap = outputPane.querySelector(`[data-tier-bubbles="${idx}"]`);
        if (bubbleWrap) {
          bubbleWrap.querySelectorAll('.chat-bubble--cue').forEach((b) => {
            b.classList.remove('chat-bubble--flash');
            void b.offsetWidth;
            b.classList.add('chat-bubble--flash');
          });
        }
        announce(`已复制${tier.level}这档回复`);
        if (cat) cat.pet('发出去看看？');
      });
    });

    // Send tier to sandbox mode
    outputPane.querySelectorAll('[data-try-draft]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.tryDraft);
        const tier = sc.coach.tiers[idx];
        state.mode = 'sandbox';
        state.edited = true;
        state.customText = tier.bubbles[state.style].join(' ');
        state.feedback = null;
        state.styleFlash = false;
        modeSeg.setValue('sandbox');
        scheduleRender({ kind: 'full' });
      });
    });

    // Why accordion
    outputPane.querySelectorAll('[data-why-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = btn.dataset.whyToggle;
        const body = outputPane.querySelector(`[data-why-body="${idx}"]`);
        const expanded = btn.getAttribute('aria-expanded') === 'true';
        btn.setAttribute('aria-expanded', String(!expanded));
        if (body) body.classList.toggle('is-open', !expanded);
      });
    });

    // Copy rewrite
    const rewriteBtn = outputPane.querySelector('[data-copy-rewrite]');
    if (rewriteBtn && sc.sandbox.rewrite) {
      rewriteBtn.addEventListener('click', async () => {
        const text = sc.sandbox.rewrite[state.style].join('\n');
        const ok = await copyText(text);
        if (!ok) {
          announce('复制失败，请手动复制');
          return;
        }
        flashButtonCopied(rewriteBtn, { resetLabel: '复制', resetIcon: 'copy' });
        outputPane.querySelectorAll('[data-rewrite-bubbles] .chat-bubble--cue').forEach((b) => {
          b.classList.remove('chat-bubble--flash');
          void b.offsetWidth;
          b.classList.add('chat-bubble--flash');
        });
        announce('已复制更稳的说法');
        if (cat) cat.pet('发出去看看？');
      });
    }

    // Jump to profile proposal
    const jumpBtn = outputPane.querySelector('[data-jump-profile]');
    if (jumpBtn && onJumpToProfile) {
      jumpBtn.addEventListener('click', () => onJumpToProfile());
    }

    // Feedback pills
    outputPane.querySelectorAll('[data-feedback]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.feedback;
        state.feedback = val;
        outputPane.querySelectorAll('[data-feedback]').forEach((p) => {
          p.setAttribute('aria-pressed', String(p === btn));
        });

        if (val === '不像我会说的') {
          if (cat) cat.pet('那换个口吻试试');
          playTourRing(styleGroupEl, 2);
          announce('提示：可以切换上方的说话风格试试');
        } else if (val === '翻车了') {
          if (cat) cat.pet('复盘一下？');
          const pmTab = modeGroupEl.querySelector('[data-value="postmortem"]');
          playTourRing(pmTab, 1);
          announce('提示：可以切换到聊后复盘看看');
        } else {
          if (cat) cat.pet('这句挺像你');
        }
      });
    });
  }

  function renderOutputFull() {
    const sc = getScenario();
    if (state.mode === 'coach') {
      outputPane.innerHTML = renderCoachHtml(sc);
    } else if (state.mode === 'sandbox') {
      outputPane.innerHTML = renderSandboxModeHtml(sc);
      animateCounters(outputPane);
    } else {
      outputPane.innerHTML = renderPostmortemHtml(sc);
    }
    bindOutputEvents();

    // Trigger cat alert on high risk sandbox mode
    if (state.mode === 'sandbox' && sc.sandbox.risk === 'high' && cat) {
      cat.alert('这句先别急');
    }
  }

  function applyStyleSwap(seq) {
    clearSwapTimers();
    const sc = getScenario();
    const styleObj = STYLES[state.style];

    if (state.mode === 'coach') {
      const tierWraps = outputPane.querySelectorAll('[data-tier-bubbles]');
      if (!tierWraps.length) {
        renderOutputFull();
        return;
      }
      tierWraps.forEach((wrap, idx) => {
        const tier = sc.coach.tiers[idx];
        const nextHtml = tier.bubbles[state.style]
          .map((t) => `<div class="chat-bubble chat-bubble--cue">${escapeHtml(t)}</div>`)
          .join('');
        if (reducedMotion()) {
          wrap.innerHTML = nextHtml;
          wrap.classList.remove('is-swapping');
          return;
        }
        wrap.classList.add('is-swapping');
        const id = window.setTimeout(() => {
          if (seq !== renderSeq) return;
          wrap.innerHTML = nextHtml;
          wrap.classList.remove('is-swapping');
        }, 120 + idx * 50);
        swapTimers.push(id);
      });
      // Update style flash pill
      const kickerRow = outputPane.querySelectorAll('.out-kicker-row')[1];
      if (kickerRow) {
        let pill = kickerRow.querySelector('.out-style-flash');
        if (!pill) {
          pill = document.createElement('span');
          pill.className = 'out-style-flash';
          kickerRow.appendChild(pill);
        }
        pill.textContent = `按你的风格：${styleObj.label}`;
      }
      announce(`已切换为${styleObj.label}`);
      return;
    }

    if (state.mode === 'sandbox') {
      const sounds = outputPane.querySelector('[data-sounds-like]');
      if (!sounds) {
        renderOutputFull();
        return;
      }
      sounds.textContent = `听起来：${sc.sandbox.soundsLike[state.style]}`;
      const soundsWrap = sounds.parentElement;
      if (soundsWrap) {
        let pill = soundsWrap.querySelector('.out-style-flash');
        if (!pill) {
          pill = document.createElement('span');
          pill.className = 'out-style-flash';
          pill.style.display = 'inline-block';
          pill.style.marginTop = '8px';
          soundsWrap.appendChild(pill);
        }
        pill.textContent = `按你的风格：${styleObj.label}`;
      }
      const rw = outputPane.querySelector('[data-rewrite-bubbles]');
      if (rw && sc.sandbox.rewrite) {
        const nextHtml = sc.sandbox.rewrite[state.style]
          .map((t) => `<div class="chat-bubble chat-bubble--cue">${escapeHtml(t)}</div>`)
          .join('');
        if (reducedMotion()) {
          rw.innerHTML = nextHtml;
          rw.classList.remove('is-swapping');
        } else {
          rw.classList.add('is-swapping');
          const id = window.setTimeout(() => {
            if (seq !== renderSeq) return;
            rw.innerHTML = nextHtml;
            rw.classList.remove('is-swapping');
          }, 120);
          swapTimers.push(id);
        }
      }
      announce(`已切换为${styleObj.label}`);
    } else {
      renderOutputFull();
    }
  }

  function scheduleRender({ kind }) {
    renderSeq += 1;
    const seq = renderSeq;
    clearSwapTimers();
    if (pendingTimer) {
      window.clearTimeout(pendingTimer);
      pendingTimer = null;
    }

    const effectiveKind =
      kind === 'style' && (isLoadingOutput || Boolean(outputPane.querySelector('.sandbox-loading')))
        ? 'full'
        : kind;

    if (reducedMotion()) {
      isLoadingOutput = false;
      outputPane.setAttribute('aria-busy', 'false');
      if (cat) cat.setThinking(false);
      if (effectiveKind === 'style') {
        applyStyleSwap(seq);
      } else {
        renderInput();
        renderOutputFull();
      }
      return;
    }

    const delay = effectiveKind === 'style' ? 400 : 700;
    isLoadingOutput = effectiveKind === 'full';
    outputPane.setAttribute('aria-busy', 'true');
    if (cat) cat.setThinking(true);

    if (effectiveKind === 'full') {
      renderInput();
      outputPane.innerHTML = `
        <div class="sandbox-loading">
          <div class="seecue-dots is-active" aria-hidden="true"><span></span><span></span><span></span></div>
          <span>SeeCue 正在看这段对话…</span>
        </div>
      `;
    }

    pendingTimer = window.setTimeout(() => {
      if (seq !== renderSeq) return;
      pendingTimer = null;
      isLoadingOutput = false;
      outputPane.setAttribute('aria-busy', 'false');
      if (cat) cat.setThinking(false);
      if (effectiveKind === 'style') {
        applyStyleSwap(seq);
      } else {
        renderOutputFull();
      }
    }, delay);
  }

  // Hydrate events on the statically pre-rendered HTML without overwriting it on load
  const initialTa = inputPane.querySelector('#sandbox-textarea');
  if (initialTa) {
    initialTa.addEventListener('focus', () => cat && cat.setFocus(true));
    initialTa.addEventListener('blur', () => cat && cat.setFocus(false));
    initialTa.addEventListener('input', () => {
      state.edited = true;
      state.customText = initialTa.value;
      if (cat) cat.setFocus(true);
    });
  }
  const initialRun = inputPane.querySelector('[data-run-sandbox]');
  if (initialRun) {
    initialRun.addEventListener('click', () => {
      state.styleFlash = false;
      scheduleRender({ kind: 'full' });
    });
  }
  bindOutputEvents();

  return {
    switchMode(mode) {
      state.mode = mode;
      state.edited = false;
      state.customText = '';
      state.feedback = null;
      state.styleFlash = false;
      modeSeg.setValue(mode);
      scheduleRender({ kind: 'full' });
    },
    focusSection(mode) {
      section.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth' });
      if (mode && mode !== state.mode) {
        this.switchMode(mode);
      }
    },
  };
}
