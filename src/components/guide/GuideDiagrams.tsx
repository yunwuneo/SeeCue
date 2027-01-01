"use client";

import { isPublicWebRuntime } from "@/lib/api-client";
import type { GuideDiagramId } from "@/content/user-guide";

function AskLoopDiagram() {
  const inputLabel = isPublicWebRuntime() ? "自然说 / 贴图 / 贴文字" : "自然说 / 贴图 / 发链接";
  return (
    <svg
      viewBox="0 0 640 190"
      className="block h-auto w-full"
      role="img"
      aria-label={`问问 SeeCue 流程图：${inputLabel}，结合档案与风格给出卡片，一键直达对应板块，重要改动前先请你点确认`}
    >
      <defs>
        <marker
          id="nm-al-arrow"
          viewBox="0 0 8 8"
          refX="6.5"
          refY="4"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path
            d="M1 1.5L6.5 4L1 6.5"
            fill="none"
            stroke="var(--nm-fg-subtle)"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
        <marker
          id="nm-al-arrow-accent"
          viewBox="0 0 8 8"
          refX="6.5"
          refY="4"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path
            d="M1 1.5L6.5 4L1 6.5"
            fill="none"
            stroke="var(--nm-accent)"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
      </defs>

      {/* Step 01 */}
      <rect
        x="24"
        y="28"
        width="164"
        height="82"
        rx="8"
        fill="var(--nm-surface)"
        stroke="var(--nm-line-strong)"
        strokeWidth="1"
      />
      <text
        x="40"
        y="52"
        fontSize="10"
        fontWeight="600"
        fill="var(--nm-accent-fg)"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        01
      </text>
      <text x="40" y="73" fontSize="13" fontWeight="600" fill="var(--nm-fg)">
        {inputLabel}
      </text>
      <text x="40" y="92" fontSize="10.5" fill="var(--nm-fg-muted)">
        像发消息一样提需求
      </text>

      {/* Arrow 1 -> 2 */}
      <line
        x1="194"
        y1="69"
        x2="230"
        y2="69"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.25"
        markerEnd="url(#nm-al-arrow)"
      />

      {/* Step 02 */}
      <rect
        x="238"
        y="28"
        width="164"
        height="82"
        rx="8"
        fill="var(--nm-surface-2)"
        stroke="var(--nm-accent)"
        strokeWidth="1.2"
      />
      <text
        x="254"
        y="52"
        fontSize="10"
        fontWeight="600"
        fill="var(--nm-accent-fg)"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        02 · 结合档案与风格
      </text>
      <text x="254" y="73" fontSize="13" fontWeight="600" fill="var(--nm-fg)">
        给出结果卡片
      </text>
      <text x="254" y="92" fontSize="10.5" fill="var(--nm-fg-muted)">
        回复、印象或记忆更新
      </text>

      {/* Arrow 2 -> 3 */}
      <line
        x1="408"
        y1="69"
        x2="444"
        y2="69"
        stroke="var(--nm-accent)"
        strokeWidth="1.25"
        markerEnd="url(#nm-al-arrow-accent)"
      />

      {/* Step 03 */}
      <rect
        x="452"
        y="28"
        width="164"
        height="82"
        rx="8"
        fill="var(--nm-surface)"
        stroke="var(--nm-line-strong)"
        strokeWidth="1"
      />
      <text
        x="468"
        y="52"
        fontSize="10"
        fontWeight="600"
        fill="var(--nm-accent-fg)"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        03 · 一键直达
      </text>
      <text x="468" y="73" fontSize="13" fontWeight="600" fill="var(--nm-fg)">
        跳到对应板块
      </text>
      <text x="468" y="92" fontSize="10.5" fill="var(--nm-fg-muted)">
        联系人 / 档案 / 设置
      </text>

      {/* Safety confirmation note bar */}
      <path
        d="M320 112 V146"
        fill="none"
        stroke="var(--nm-warning-border)"
        strokeWidth="1.15"
        strokeDasharray="3 3"
      />
      <rect
        x="170"
        y="142"
        width="300"
        height="26"
        rx="13"
        fill="var(--nm-warning-bg)"
        stroke="var(--nm-warning-border)"
        strokeWidth="1"
      />
      <circle cx="190" cy="155" r="3" fill="var(--nm-warning-fg)" />
      <text
        x="326"
        y="159"
        textAnchor="middle"
        fontSize="10.5"
        fill="var(--nm-warning-fg)"
      >
        删联系人或覆盖风格前，先请你点确认
      </text>
    </svg>
  );
}

function QuickLoopDiagram() {
  return (
    <svg
      viewBox="0 0 640 184"
      className="block h-auto w-full"
      role="img"
      aria-label="SeeCue 召唤军师闭环图：贴图或贴文字，先读懂潜台词，再给出三档顺口回，觉得好用可顺手存进 TA 的档案"
    >
      <defs>
        <marker
          id="nm-ql-arrow"
          viewBox="0 0 8 8"
          refX="6.5"
          refY="4"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path
            d="M1 1.5L6.5 4L1 6.5"
            fill="none"
            stroke="var(--nm-fg-subtle)"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
        <marker
          id="nm-ql-arrow-accent"
          viewBox="0 0 8 8"
          refX="6.5"
          refY="4"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path
            d="M1 1.5L6.5 4L1 6.5"
            fill="none"
            stroke="var(--nm-accent)"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
      </defs>

      {/* Step 01 */}
      <rect
        x="24"
        y="28"
        width="164"
        height="76"
        rx="8"
        fill="var(--nm-surface)"
        stroke="var(--nm-line-strong)"
        strokeWidth="1"
      />
      <text
        x="40"
        y="52"
        fontSize="10"
        fontWeight="600"
        fill="var(--nm-accent-fg)"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        01
      </text>
      <text x="40" y="72" fontSize="13" fontWeight="600" fill="var(--nm-fg)">
        贴图 / 文字
      </text>
      <text x="40" y="90" fontSize="10.5" fill="var(--nm-fg-muted)">
        粘贴对话或截图
      </text>

      {/* Arrow 1 -> 2 */}
      <line
        x1="194"
        y1="66"
        x2="230"
        y2="66"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.25"
        markerEnd="url(#nm-ql-arrow)"
      />

      {/* Step 02 */}
      <rect
        x="238"
        y="28"
        width="164"
        height="76"
        rx="8"
        fill="var(--nm-surface)"
        stroke="var(--nm-line-strong)"
        strokeWidth="1"
      />
      <text x="254" y="52" fontSize="10" fontWeight="600" fill="var(--nm-accent-fg)">
        02 · See
      </text>
      <text x="254" y="72" fontSize="13" fontWeight="600" fill="var(--nm-fg)">
        读懂潜台词
      </text>
      <text x="254" y="90" fontSize="10.5" fill="var(--nm-fg-muted)">
        看清 TA 的语气温度
      </text>

      {/* Arrow 2 -> 3 */}
      <line
        x1="408"
        y1="66"
        x2="444"
        y2="66"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.25"
        markerEnd="url(#nm-ql-arrow)"
      />

      {/* Step 03 */}
      <rect
        x="452"
        y="28"
        width="164"
        height="76"
        rx="8"
        fill="var(--nm-surface-2)"
        stroke="var(--nm-accent)"
        strokeWidth="1.2"
      />
      <text x="468" y="52" fontSize="10" fontWeight="600" fill="var(--nm-accent-fg)">
        03 · Cue
      </text>
      <text x="468" y="72" fontSize="13" fontWeight="600" fill="var(--nm-fg)">
        三档顺口回
      </text>
      <text x="468" y="90" fontSize="10.5" fill="var(--nm-fg-muted)">
        按你的口吻直接发
      </text>

      {/* Save loop */}
      <path
        d="M534 106 V136 Q534 146 524 146 H330 Q320 146 320 136 V112"
        fill="none"
        stroke="var(--nm-accent)"
        strokeWidth="1.15"
        strokeDasharray="4 4"
        markerEnd="url(#nm-ql-arrow-accent)"
      />
      <rect
        x="336"
        y="135"
        width="182"
        height="22"
        rx="11"
        fill="var(--nm-canvas)"
        stroke="var(--nm-line)"
        strokeWidth="1"
      />
      <text x="427" y="149.5" textAnchor="middle" fontSize="10" fill="var(--nm-fg-muted)">
        顺手存进 TA 的档案 · 越聊越懂
      </text>
    </svg>
  );
}

function WorkbenchModesDiagram() {
  const publicWeb = isPublicWebRuntime();
  return (
    <svg
      viewBox="0 0 640 228"
      className="block h-auto w-full"
      role="img"
      aria-label={publicWeb
        ? "从联系人概览选择帮我回、发前看看或聊后复盘"
        : "从联系人概览进入，或在 Mac / Windows 黑猫桌宠首次确认截屏须知后，选择帮我回、发前看看或事后复盘"}
    >
      <defs>
        <marker
          id="nm-wm-arrow"
          viewBox="0 0 8 8"
          refX="6.5"
          refY="4"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path
            d="M1 1.5L6.5 4L1 6.5"
            fill="none"
            stroke="var(--nm-fg-subtle)"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
      </defs>

      {/* Root node */}
      <rect
        x="24"
        y="84"
        width="114"
        height="60"
        rx="8"
        fill="var(--nm-surface-2)"
        stroke="var(--nm-accent)"
        strokeWidth="1.2"
      />
      <text x="81" y="110" textAnchor="middle" fontSize="11.5" fontWeight="600" fill="var(--nm-fg)">
        {publicWeb ? "联系人概览" : "联系人 / 桌宠"}
      </text>
      <text x="81" y="128" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">
        {publicWeb ? "看近况 · 选入口" : "首次截屏先确认"}
      </text>

      {/* Branch paths */}
      <path
        d="M138 114 H168 Q178 114 178 104 V56 Q178 46 188 46 H204"
        fill="none"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.15"
        markerEnd="url(#nm-wm-arrow)"
      />
      <line
        x1="138"
        y1="114"
        x2="204"
        y2="114"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.15"
        markerEnd="url(#nm-wm-arrow)"
      />
      <path
        d="M138 114 H168 Q178 114 178 124 V172 Q178 182 188 182 H204"
        fill="none"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.15"
        markerEnd="url(#nm-wm-arrow)"
      />

      {/* Row 1: Reply */}
      <rect
        x="212"
        y="22"
        width="108"
        height="48"
        rx="7"
        fill="var(--nm-surface)"
        stroke="var(--nm-line-strong)"
        strokeWidth="1"
      />
      <text x="266" y="50" textAnchor="middle" fontSize="11.5" fontWeight="500" fill="var(--nm-fg)">
        刚收到消息
      </text>
      <line
        x1="324"
        y1="46"
        x2="352"
        y2="46"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.15"
        markerEnd="url(#nm-wm-arrow)"
      />
      <rect
        x="360"
        y="22"
        width="256"
        height="48"
        rx="7"
        fill="var(--nm-info-bg)"
        stroke="var(--nm-info-border)"
        strokeWidth="1"
      />
      <text x="378" y="42" fontSize="12" fontWeight="600" fill="var(--nm-info-fg)">
        帮我回
      </text>
      <text x="378" y="58" fontSize="10.5" fill="var(--nm-fg-muted)">
        读潜台词，给 3 档顺口回复
      </text>
      {/* Subtle in-place refinement loop pill on the right */}
      <path
        d="M542 46 H554 Q560 46 560 40 V32 Q560 28 564 28 H602 Q608 28 608 34 V54 Q608 60 602 60 H560"
        fill="none"
        stroke="var(--nm-info-fg)"
        strokeWidth="1"
        strokeDasharray="3 2"
        opacity="0.7"
      />
      <text x="583" y="47" textAnchor="middle" fontSize="9.5" fontWeight="500" fill="var(--nm-info-fg)">
        再改改
      </text>

      {/* Row 2: Pre-send check */}
      <rect
        x="212"
        y="90"
        width="108"
        height="48"
        rx="7"
        fill="var(--nm-surface)"
        stroke="var(--nm-line-strong)"
        strokeWidth="1"
      />
      <text x="266" y="118" textAnchor="middle" fontSize="11.5" fontWeight="500" fill="var(--nm-fg)">
        写好了怕说错
      </text>
      <line
        x1="324"
        y1="114"
        x2="352"
        y2="114"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.15"
        markerEnd="url(#nm-wm-arrow)"
      />
      <rect
        x="360"
        y="90"
        width="256"
        height="48"
        rx="7"
        fill="var(--nm-warning-bg)"
        stroke="var(--nm-warning-border)"
        strokeWidth="1"
      />
      <text x="378" y="110" fontSize="12" fontWeight="600" fill="var(--nm-warning-fg)">
        发前看看
      </text>
      <text x="378" y="126" fontSize="10.5" fill="var(--nm-fg-muted)">
        先看看 TA 可能的反应和雷点
      </text>

      {/* Row 3: Review */}
      <rect
        x="212"
        y="158"
        width="108"
        height="48"
        rx="7"
        fill="var(--nm-surface)"
        stroke="var(--nm-line-strong)"
        strokeWidth="1"
      />
      <text x="266" y="186" textAnchor="middle" fontSize="11.5" fontWeight="500" fill="var(--nm-fg)">
        刚聊完一段
      </text>
      <line
        x1="324"
        y1="182"
        x2="352"
        y2="182"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.15"
        markerEnd="url(#nm-wm-arrow)"
      />
      <rect
        x="360"
        y="158"
        width="256"
        height="48"
        rx="7"
        fill="var(--nm-success-bg)"
        stroke="var(--nm-success-border)"
        strokeWidth="1"
      />
      <text x="378" y="178" fontSize="12" fontWeight="600" fill="var(--nm-success-fg)">
        聊后复盘
      </text>
      <text x="378" y="194" fontSize="10.5" fill="var(--nm-fg-muted)">
        找情绪拐点，存下可用经验
      </text>
      {!publicWeb && (
        <text x="24" y="221" fontSize="10.5" fill="var(--nm-fg-muted)">
          Mac 按 ⌥⇧C、Windows 按 Alt+Shift+C 截取当前屏幕，选模式前不上传
        </text>
      )}
    </svg>
  );
}

function ProfileEvolutionDiagram() {
  const publicWeb = isPublicWebRuntime();
  return (
    <svg
      viewBox="0 0 640 196"
      className="block h-auto w-full"
      role="img"
      aria-label={publicWeb ? "把截图或文字整理成待验证的印象，再结合真实聊天确认或停用。" : "印象核对流程图：读 TA 主页得到待验证印象，经过真实聊天核对，由你确认变成已确认或标为已停用"}
    >
      <defs>
        <marker
          id="nm-pe-arrow"
          viewBox="0 0 8 8"
          refX="6.5"
          refY="4"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path
            d="M1 1.5L6.5 4L1 6.5"
            fill="none"
            stroke="var(--nm-fg-subtle)"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
      </defs>

      {/* Left: Read profile guess */}
      <rect
        x="24"
        y="64"
        width="148"
        height="68"
        rx="8"
        fill="var(--nm-warning-bg)"
        stroke="var(--nm-warning-border)"
        strokeWidth="1"
      />
      <text x="98" y="92" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--nm-warning-fg)">
        {publicWeb ? "截图或文字" : "读 TA 主页"}
      </text>
      <text x="98" y="112" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">
        先算「待验证猜想」
      </text>

      {/* Arrow left -> mid */}
      <line
        x1="176"
        y1="98"
        x2="208"
        y2="98"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.2"
        markerEnd="url(#nm-pe-arrow)"
      />

      {/* Center: Verification */}
      <rect
        x="216"
        y="56"
        width="176"
        height="84"
        rx="8"
        fill="var(--nm-surface-2)"
        stroke="var(--nm-accent)"
        strokeWidth="1.2"
      />
      <text x="304" y="88" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--nm-fg)">
        真实聊天核对
      </text>
      <text x="304" y="109" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">
        提醒你来点一下确认
      </text>
      <text x="304" y="125" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">
        不会擅自改乱档案
      </text>

      {/* Split arrows mid -> right */}
      <path
        d="M394 86 H414 Q422 86 422 78 V62 Q422 54 430 54 H442"
        fill="none"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.15"
        markerEnd="url(#nm-pe-arrow)"
      />
      <path
        d="M394 110 H414 Q422 110 422 118 V134 Q422 142 430 142 H442"
        fill="none"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.15"
        markerEnd="url(#nm-pe-arrow)"
      />

      {/* Right top: Verified */}
      <rect
        x="450"
        y="24"
        width="166"
        height="60"
        rx="8"
        fill="var(--nm-success-bg)"
        stroke="var(--nm-success-border)"
        strokeWidth="1"
      />
      <text x="533" y="49" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--nm-success-fg)">
        已确认
      </text>
      <text x="533" y="68" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">
        给建议时优先参考
      </text>

      {/* Right bottom: Changed */}
      <rect
        x="450"
        y="112"
        width="166"
        height="60"
        rx="8"
        fill="var(--nm-danger-bg)"
        stroke="var(--nm-danger-border)"
        strokeWidth="1"
      />
      <text x="533" y="137" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--nm-danger-fg)">
        已停用
      </text>
      <text x="533" y="156" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">
        更新或不再沿用
      </text>
    </svg>
  );
}

function MemoryLoopDiagram() {
  const publicWeb = isPublicWebRuntime();
  return (
    <svg
      viewBox="0 0 640 202"
      className="block h-auto w-full"
      role="img"
      aria-label="记忆整理闭环图：导入聊天记录后自动整理避坑经验、记住的小事和新印象变化，下次问军师按话题自然想起来"
    >
      <defs>
        <marker
          id="nm-ml-arrow"
          viewBox="0 0 8 8"
          refX="6.5"
          refY="4"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path
            d="M1 1.5L6.5 4L1 6.5"
            fill="none"
            stroke="var(--nm-fg-subtle)"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
        <marker
          id="nm-ml-arrow-accent"
          viewBox="0 0 8 8"
          refX="6.5"
          refY="4"
          markerWidth="6"
          markerHeight="6"
          orient="auto"
        >
          <path
            d="M1 1.5L6.5 4L1 6.5"
            fill="none"
            stroke="var(--nm-accent)"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
      </defs>

      {/* Left: Import chat */}
      <rect
        x="24"
        y="54"
        width="136"
        height="68"
        rx="8"
        fill="var(--nm-surface)"
        stroke="var(--nm-line-strong)"
        strokeWidth="1"
      />
      <text x="92" y="83" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--nm-fg)">
        导入聊天记录
      </text>
      <text x="92" y="102" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">
        截图或文字粘贴
      </text>

      {/* Arrow left -> mid */}
      <line
        x1="164"
        y1="88"
        x2="196"
        y2="88"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.2"
        markerEnd="url(#nm-ml-arrow)"
      />

      {/* Center: Auto sort */}
      <rect
        x="204"
        y="54"
        width="144"
        height="68"
        rx="8"
        fill="var(--nm-surface-2)"
        stroke="var(--nm-accent)"
        strokeWidth="1.2"
      />
      <text x="276" y="83" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--nm-fg)">
        自动整理归纳
      </text>
      <text x="276" y="102" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">
        {publicWeb ? "存在此浏览器" : "存在本机小本本"}
      </text>

      {/* Branches mid -> right */}
      <path
        d="M350 88 H372 Q380 88 380 80 V44 Q380 36 388 36 H402"
        fill="none"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.15"
        markerEnd="url(#nm-ml-arrow)"
      />
      <line
        x1="350"
        y1="88"
        x2="402"
        y2="88"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.15"
        markerEnd="url(#nm-ml-arrow)"
      />
      <path
        d="M350 88 H372 Q380 88 380 96 V132 Q380 140 388 140 H402"
        fill="none"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.15"
        markerEnd="url(#nm-ml-arrow)"
      />

      {/* Right 1: Experience */}
      <rect
        x="410"
        y="16"
        width="206"
        height="40"
        rx="7"
        fill="var(--nm-surface)"
        stroke="var(--nm-line-strong)"
        strokeWidth="1"
      />
      <circle cx="426" cy="36" r="3" fill="var(--nm-success-fg)" />
      <text x="438" y="34" fontSize="11.5" fontWeight="600" fill="var(--nm-fg)">
        避坑经验
      </text>
      <text x="438" y="48" fontSize="10" fill="var(--nm-fg-muted)">
        哪种好用 · 哪种易冷场
      </text>

      {/* Right 2: Small facts */}
      <rect
        x="410"
        y="68"
        width="206"
        height="40"
        rx="7"
        fill="var(--nm-surface)"
        stroke="var(--nm-line-strong)"
        strokeWidth="1"
      />
      <circle cx="426" cy="88" r="3" fill="var(--nm-info-fg)" />
      <text x="438" y="86" fontSize="11.5" fontWeight="600" fill="var(--nm-fg)">
        记住的小事
      </text>
      <text x="438" y="100" fontSize="10" fill="var(--nm-fg-muted)">
        口味 / 行程 / 日常偏好
      </text>

      {/* Right 3: New impression updates */}
      <rect
        x="410"
        y="120"
        width="206"
        height="40"
        rx="7"
        fill="var(--nm-surface)"
        stroke="var(--nm-line-strong)"
        strokeWidth="1"
      />
      <circle cx="426" cy="140" r="3" fill="var(--nm-warning-fg)" />
      <text x="438" y="138" fontSize="11.5" fontWeight="600" fill="var(--nm-fg)">
        新印象变化
      </text>
      <text x="438" y="152" fontSize="10" fill="var(--nm-fg-muted)">
        等你点确认再更新
      </text>

      {/* Bottom return line */}
      <path
        d="M513 162 V176 Q513 184 505 184 H100 Q92 184 92 176 V128"
        fill="none"
        stroke="var(--nm-accent)"
        strokeWidth="1.15"
        strokeDasharray="4 4"
        markerEnd="url(#nm-ml-arrow-accent)"
      />
      <rect
        x="212"
        y="173"
        width="196"
        height="22"
        rx="11"
        fill="var(--nm-canvas)"
        stroke="var(--nm-line)"
        strokeWidth="1"
      />
      <text x="310" y="187.5" textAnchor="middle" fontSize="10" fill="var(--nm-fg-muted)">
        下次问军师时，顺手按话题想起来
      </text>
    </svg>
  );
}

function PrivacyBoundaryDiagram() {
  const publicWeb = isPublicWebRuntime();
  return (
    <svg
      viewBox="0 0 640 250"
      className="block h-auto w-full"
      role="img"
      aria-label={publicWeb ? "对话、截图和笔记保存在当前浏览器。使用 AI 时直连所选服务。导出 .seecue 可跨设备迁移，文件不含 API Key。" : "隐私边界图：问问对话、聊天、截图与笔记只留在你自己的设备里；仅在主动操作时直连你自己的 AI 服务；导出 .seecue 数据包兼容旧版 .newmeet 跨设备搬家，绝不含 API Key"}
    >
      <defs>
        <marker
          id="nm-pb-arrow-r"
          viewBox="0 0 8 8"
          refX="6.5"
          refY="4"
          markerWidth="5.5"
          markerHeight="5.5"
          orient="auto"
        >
          <path
            d="M1 1.5L6.5 4L1 6.5"
            fill="none"
            stroke="var(--nm-accent)"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
        <marker
          id="nm-pb-arrow-l"
          viewBox="0 0 8 8"
          refX="6.5"
          refY="4"
          markerWidth="5.5"
          markerHeight="5.5"
          orient="auto-start-reverse"
        >
          <path
            d="M1 1.5L6.5 4L1 6.5"
            fill="none"
            stroke="var(--nm-accent)"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
        <marker
          id="nm-pb-arrow-export"
          viewBox="0 0 8 8"
          refX="6.5"
          refY="4"
          markerWidth="5.5"
          markerHeight="5.5"
          orient="auto"
        >
          <path
            d="M1 1.5L6.5 4L1 6.5"
            fill="none"
            stroke="var(--nm-fg-subtle)"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </marker>
      </defs>

      {/* Left container: Local device */}
      <rect
        x="20"
        y="20"
        width="236"
        height="194"
        rx="10"
        fill="var(--nm-surface)"
        stroke="var(--nm-line-strong)"
        strokeWidth="1"
      />
      <text x="36" y="45" fontSize="12.5" fontWeight="600" fill="var(--nm-fg)">
        {publicWeb ? "当前浏览器" : "你自己的设备里"}
      </text>
      <text x="36" y="61" fontSize="10" fill="var(--nm-success-fg)">
        所有记录默认离线保存
      </text>

      <rect
        x="36"
        y="76"
        width="204"
        height="32"
        rx="6"
        fill="var(--nm-surface-2)"
        stroke="var(--nm-line)"
        strokeWidth="1"
      />
      <text x="138" y="96" textAnchor="middle" fontSize="11" fill="var(--nm-fg-secondary)">
        {publicWeb ? "浏览器 API Key 配置" : "本机 API Key 配置"}
      </text>

      <rect
        x="36"
        y="118"
        width="204"
        height="32"
        rx="6"
        fill="var(--nm-surface-2)"
        stroke="var(--nm-line)"
        strokeWidth="1"
      />
      <text x="138" y="138" textAnchor="middle" fontSize="11" fill="var(--nm-fg-secondary)">
        问问对话、聊天与印象
      </text>

      <rect
        x="36"
        y="160"
        width="204"
        height="32"
        rx="6"
        fill="var(--nm-surface-2)"
        stroke="var(--nm-line)"
        strokeWidth="1"
      />
      <text x="138" y="180" textAnchor="middle" fontSize="11" fill="var(--nm-fg-secondary)">
        {publicWeb ? "截图与图片" : "截图与本地图片"}
      </text>

      {/* Center boundary */}
      <line
        x1="330"
        y1="14"
        x2="330"
        y2="224"
        stroke="var(--nm-line-strong)"
        strokeWidth="1.1"
        strokeDasharray="4 4"
      />
      <rect
        x="274"
        y="14"
        width="112"
        height="20"
        rx="10"
        fill="var(--nm-canvas)"
        stroke="var(--nm-line)"
        strokeWidth="1"
      />
      <text x="330" y="27.5" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">
        本地 / 外部边界
      </text>

      {/* Top arrow: On-demand AI request */}
      <line
        x1="262"
        y1="72"
        x2="398"
        y2="72"
        stroke="var(--nm-accent)"
        strokeWidth="1.2"
        markerStart="url(#nm-pb-arrow-l)"
        markerEnd="url(#nm-pb-arrow-r)"
      />
      <rect
        x="268"
        y="82"
        width="124"
        height="34"
        rx="6"
        fill="var(--nm-canvas)"
        stroke="var(--nm-line)"
        strokeWidth="1"
      />
      <text x="330" y="96" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">
        仅主动点击时
      </text>
      <text x="330" y="110" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">
        发送本次内容
      </text>

      {/* Right top container: AI service */}
      <rect
        x="404"
        y="42"
        width="216"
        height="84"
        rx="10"
        fill="var(--nm-info-bg)"
        stroke="var(--nm-info-border)"
        strokeWidth="1"
      />
      <text x="512" y="69" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--nm-info-fg)">
        你自己的 AI 服务
      </text>
      <text x="512" y="89" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">
        仅按需直连
      </text>
      <text x="512" y="107" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">
        SeeCue 不留存云端副本
      </text>

      {/* Bottom arrow: Manual export */}
      <line
        x1="262"
        y1="166"
        x2="398"
        y2="166"
        stroke="var(--nm-fg-subtle)"
        strokeWidth="1.15"
        strokeDasharray="3 3"
        markerEnd="url(#nm-pb-arrow-export)"
      />
      <rect
        x="278"
        y="176"
        width="104"
        height="20"
        rx="10"
        fill="var(--nm-canvas)"
        stroke="var(--nm-line)"
        strokeWidth="1"
      />
      <text x="330" y="189.5" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">
        跨设备搬家
      </text>

      {/* Right bottom container: Export package */}
      <rect
        x="404"
        y="142"
        width="216"
        height="72"
        rx="10"
        fill="var(--nm-surface-2)"
        stroke="var(--nm-line-strong)"
        strokeWidth="1"
      />
      <text x="512" y="165" textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--nm-fg)">
        数据包（.seecue）
      </text>
      <text x="512" y="184" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">
        兼容导入旧版 .newmeet
      </text>
      <text x="512" y="200" textAnchor="middle" fontSize="10.5" fill="var(--nm-success-fg)">
        绝不含 API Key
      </text>

      {/* Bottom right note */}
      <text x="618" y="236" textAnchor="end" fontSize="10.5" fill="var(--nm-fg-muted)">
        无云端账号 · 无第三方中转
      </text>
    </svg>
  );
}

export function GuideDiagram({ id }: { id: GuideDiagramId }) {
  switch (id) {
    case "ask-loop":
      return <AskLoopDiagram />;
    case "quick-loop":
      return <QuickLoopDiagram />;
    case "workbench-modes":
      return <WorkbenchModesDiagram />;
    case "profile-evolution":
      return <ProfileEvolutionDiagram />;
    case "memory-loop":
      return <MemoryLoopDiagram />;
    case "privacy-boundary":
      return <PrivacyBoundaryDiagram />;
  }
}
