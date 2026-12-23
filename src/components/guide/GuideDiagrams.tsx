"use client";

import type { GuideDiagramId } from "@/content/user-guide";

function QuickLoopDiagram() {
  return (
    <svg
      viewBox="0 0 640 184"
      className="block h-auto w-full"
      role="img"
      aria-label="三步使用闭环图：写好自己、给对方建档、参谋与复盘，聊完归档后回流修正印象与记忆"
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
          <path d="M1 1.5L6.5 4L1 6.5" fill="none" stroke="var(--nm-fg-subtle)" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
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
          <path d="M1 1.5L6.5 4L1 6.5" fill="none" stroke="var(--nm-accent)" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      </defs>

      {/* Step 01 */}
      <rect x="24" y="28" width="164" height="76" rx="8" fill="var(--nm-surface)" stroke="var(--nm-line-strong)" strokeWidth="1" />
      <text x="40" y="52" fontSize="10" fontWeight="600" fill="var(--nm-accent-fg)">01</text>
      <text x="40" y="72" fontSize="13" fontWeight="600" fill="var(--nm-fg)">写好自己</text>
      <text x="40" y="90" fontSize="10.5" fill="var(--nm-fg-muted)">说话习惯 · 雷区 · 原话</text>

      {/* Arrow 1 -> 2 */}
      <line x1="194" y1="66" x2="230" y2="66" stroke="var(--nm-fg-subtle)" strokeWidth="1.25" markerEnd="url(#nm-ql-arrow)" />

      {/* Step 02 */}
      <rect x="238" y="28" width="164" height="76" rx="8" fill="var(--nm-surface)" stroke="var(--nm-line-strong)" strokeWidth="1" />
      <text x="254" y="52" fontSize="10" fontWeight="600" fill="var(--nm-accent-fg)">02</text>
      <text x="254" y="72" fontSize="13" fontWeight="600" fill="var(--nm-fg)">给对方建档</text>
      <text x="254" y="90" fontSize="10.5" fill="var(--nm-fg-muted)">关系阶段 · 初始印象</text>

      {/* Arrow 2 -> 3 */}
      <line x1="408" y1="66" x2="444" y2="66" stroke="var(--nm-fg-subtle)" strokeWidth="1.25" markerEnd="url(#nm-ql-arrow)" />

      {/* Step 03 */}
      <rect x="452" y="28" width="164" height="76" rx="8" fill="var(--nm-surface-2)" stroke="var(--nm-accent)" strokeWidth="1.2" />
      <text x="468" y="52" fontSize="10" fontWeight="600" fill="var(--nm-accent-fg)">03</text>
      <text x="468" y="72" fontSize="13" fontWeight="600" fill="var(--nm-fg)">参谋与复盘</text>
      <text x="468" y="90" fontSize="10.5" fill="var(--nm-fg-muted)">想回复 · 测草稿 · 看拐点</text>

      {/* Feedback loop */}
      <path
        d="M534 106 V136 Q534 146 524 146 H330 Q320 146 320 136 V112"
        fill="none"
        stroke="var(--nm-accent)"
        strokeWidth="1.15"
        strokeDasharray="4 4"
        markerEnd="url(#nm-ql-arrow-accent)"
      />
      <rect x="348" y="135" width="158" height="22" rx="11" fill="var(--nm-canvas)" stroke="var(--nm-line)" strokeWidth="1" />
      <text x="427" y="149.5" textAnchor="middle" fontSize="10" fill="var(--nm-fg-muted)">
        聊完归档 · 修正印象与记忆
      </text>
    </svg>
  );
}

function WorkbenchModesDiagram() {
  return (
    <svg
      viewBox="0 0 640 228"
      className="block h-auto w-full"
      role="img"
      aria-label="三种参谋模式场景决策图：刚收到消息选帮我想怎么回，写好怕说错选测测草稿，刚聊完一段选对话复盘"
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
          <path d="M1 1.5L6.5 4L1 6.5" fill="none" stroke="var(--nm-fg-subtle)" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      </defs>

      {/* Root node */}
      <rect x="24" y="84" width="114" height="60" rx="8" fill="var(--nm-surface-2)" stroke="var(--nm-accent)" strokeWidth="1.2" />
      <text x="81" y="110" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--nm-fg)">当前卡在哪？</text>
      <text x="81" y="128" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">按当下场景选</text>

      {/* Branch paths */}
      <path d="M138 114 H168 Q178 114 178 104 V56 Q178 46 188 46 H204" fill="none" stroke="var(--nm-fg-subtle)" strokeWidth="1.15" markerEnd="url(#nm-wm-arrow)" />
      <line x1="138" y1="114" x2="204" y2="114" stroke="var(--nm-fg-subtle)" strokeWidth="1.15" markerEnd="url(#nm-wm-arrow)" />
      <path d="M138 114 H168 Q178 114 178 124 V172 Q178 182 188 182 H204" fill="none" stroke="var(--nm-fg-subtle)" strokeWidth="1.15" markerEnd="url(#nm-wm-arrow)" />

      {/* Row 1: Coach */}
      <rect x="212" y="22" width="108" height="48" rx="7" fill="var(--nm-surface)" stroke="var(--nm-line-strong)" strokeWidth="1" />
      <text x="266" y="50" textAnchor="middle" fontSize="11.5" fontWeight="500" fill="var(--nm-fg)">刚收到消息</text>
      <line x1="324" y1="46" x2="352" y2="46" stroke="var(--nm-fg-subtle)" strokeWidth="1.15" markerEnd="url(#nm-wm-arrow)" />
      <rect x="360" y="22" width="256" height="48" rx="7" fill="var(--nm-info-bg)" stroke="var(--nm-info-border)" strokeWidth="1" />
      <text x="378" y="42" fontSize="12" fontWeight="600" fill="var(--nm-info-fg)">帮我想怎么回</text>
      <text x="378" y="58" fontSize="10.5" fill="var(--nm-fg-muted)">3 档策略与分条台词</text>

      {/* Row 2: Sandbox */}
      <rect x="212" y="90" width="108" height="48" rx="7" fill="var(--nm-surface)" stroke="var(--nm-line-strong)" strokeWidth="1" />
      <text x="266" y="118" textAnchor="middle" fontSize="11.5" fontWeight="500" fill="var(--nm-fg)">写好怕说错</text>
      <line x1="324" y1="114" x2="352" y2="114" stroke="var(--nm-fg-subtle)" strokeWidth="1.15" markerEnd="url(#nm-wm-arrow)" />
      <rect x="360" y="90" width="256" height="48" rx="7" fill="var(--nm-warning-bg)" stroke="var(--nm-warning-border)" strokeWidth="1" />
      <text x="378" y="110" fontSize="12" fontWeight="600" fill="var(--nm-warning-fg)">测测草稿</text>
      <text x="378" y="126" fontSize="10.5" fill="var(--nm-fg-muted)">风险体检与反应预演</text>

      {/* Row 3: Postmortem */}
      <rect x="212" y="158" width="108" height="48" rx="7" fill="var(--nm-surface)" stroke="var(--nm-line-strong)" strokeWidth="1" />
      <text x="266" y="186" textAnchor="middle" fontSize="11.5" fontWeight="500" fill="var(--nm-fg)">刚聊完一段</text>
      <line x1="324" y1="182" x2="352" y2="182" stroke="var(--nm-fg-subtle)" strokeWidth="1.15" markerEnd="url(#nm-wm-arrow)" />
      <rect x="360" y="158" width="256" height="48" rx="7" fill="var(--nm-success-bg)" stroke="var(--nm-success-border)" strokeWidth="1" />
      <text x="378" y="178" fontSize="12" fontWeight="600" fill="var(--nm-success-fg)">对话复盘</text>
      <text x="378" y="194" fontSize="10.5" fill="var(--nm-fg-muted)">转折拆解与可沉淀经验</text>
    </svg>
  );
}

function ProfileEvolutionDiagram() {
  return (
    <svg
      viewBox="0 0 640 196"
      className="block h-auto w-full"
      role="img"
      aria-label="对方印象演变图：待验证猜想经聊完天导入生成更新提醒，由你确认后变成已确认印象，或标为已推翻或修正不再采信"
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
          <path d="M1 1.5L6.5 4L1 6.5" fill="none" stroke="var(--nm-fg-subtle)" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      </defs>

      {/* Left: Hypothesis */}
      <rect x="24" y="64" width="144" height="68" rx="8" fill="var(--nm-warning-bg)" stroke="var(--nm-warning-border)" strokeWidth="1" />
      <text x="96" y="92" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--nm-warning-fg)">待验证猜想</text>
      <text x="96" y="112" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">谨慎参考</text>

      {/* Arrow left -> mid */}
      <line x1="174" y1="98" x2="208" y2="98" stroke="var(--nm-fg-subtle)" strokeWidth="1.2" markerEnd="url(#nm-pe-arrow)" />

      {/* Center: Confirmation gate */}
      <rect x="216" y="56" width="176" height="84" rx="8" fill="var(--nm-surface-2)" stroke="var(--nm-accent)" strokeWidth="1.2" />
      <text x="304" y="88" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--nm-fg)">聊完天导入</text>
      <text x="304" y="109" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">生成更新提醒，由你确认</text>
      <text x="304" y="125" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">不会擅自改动档案</text>

      {/* Split arrows mid -> right */}
      <path d="M394 86 H414 Q422 86 422 78 V62 Q422 54 430 54 H442" fill="none" stroke="var(--nm-fg-subtle)" strokeWidth="1.15" markerEnd="url(#nm-pe-arrow)" />
      <path d="M394 110 H414 Q422 110 422 118 V134 Q422 142 430 142 H442" fill="none" stroke="var(--nm-fg-subtle)" strokeWidth="1.15" markerEnd="url(#nm-pe-arrow)" />

      {/* Right top: Verified */}
      <rect x="450" y="24" width="166" height="60" rx="8" fill="var(--nm-success-bg)" stroke="var(--nm-success-border)" strokeWidth="1" />
      <text x="533" y="49" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--nm-success-fg)">已确认印象</text>
      <text x="533" y="68" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">参与参谋</text>

      {/* Right bottom: Contradicted / Overridden */}
      <rect x="450" y="112" width="166" height="60" rx="8" fill="var(--nm-danger-bg)" stroke="var(--nm-danger-border)" strokeWidth="1" />
      <text x="533" y="137" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--nm-danger-fg)">已推翻或修正</text>
      <text x="533" y="156" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">不再采信</text>
    </svg>
  );
}

function MemoryLoopDiagram() {
  return (
    <svg
      viewBox="0 0 640 202"
      className="block h-auto w-full"
      role="img"
      aria-label="聊天记录变长期记忆流向图：聊天归档经智能整理提炼后存入本机，分为客观小事实、红绿灯经验和印象更新提醒，下次参谋按话题精准回忆"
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
          <path d="M1 1.5L6.5 4L1 6.5" fill="none" stroke="var(--nm-fg-subtle)" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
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
          <path d="M1 1.5L6.5 4L1 6.5" fill="none" stroke="var(--nm-accent)" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      </defs>

      {/* Left: Chat archive */}
      <rect x="24" y="54" width="136" height="68" rx="8" fill="var(--nm-surface)" stroke="var(--nm-line-strong)" strokeWidth="1" />
      <text x="92" y="83" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--nm-fg)">聊天归档</text>
      <text x="92" y="102" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">截图或文字粘贴</text>

      {/* Arrow left -> mid */}
      <line x1="164" y1="88" x2="196" y2="88" stroke="var(--nm-fg-subtle)" strokeWidth="1.2" markerEnd="url(#nm-ml-arrow)" />

      {/* Center: Distill */}
      <rect x="204" y="54" width="144" height="68" rx="8" fill="var(--nm-surface-2)" stroke="var(--nm-accent)" strokeWidth="1.2" />
      <text x="276" y="83" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--nm-fg)">智能整理提炼</text>
      <text x="276" y="102" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">存入本机</text>

      {/* Branches mid -> right */}
      <path d="M350 88 H372 Q380 88 380 80 V44 Q380 36 388 36 H402" fill="none" stroke="var(--nm-fg-subtle)" strokeWidth="1.15" markerEnd="url(#nm-ml-arrow)" />
      <line x1="350" y1="88" x2="402" y2="88" stroke="var(--nm-fg-subtle)" strokeWidth="1.15" markerEnd="url(#nm-ml-arrow)" />
      <path d="M350 88 H372 Q380 88 380 96 V132 Q380 140 388 140 H402" fill="none" stroke="var(--nm-fg-subtle)" strokeWidth="1.15" markerEnd="url(#nm-ml-arrow)" />

      {/* Right 1: Facts */}
      <rect x="410" y="16" width="206" height="40" rx="7" fill="var(--nm-surface)" stroke="var(--nm-line-strong)" strokeWidth="1" />
      <circle cx="426" cy="36" r="3" fill="var(--nm-info-fg)" />
      <text x="438" y="34" fontSize="11.5" fontWeight="600" fill="var(--nm-fg)">客观小事实</text>
      <text x="438" y="48" fontSize="10" fill="var(--nm-fg-muted)">喜好 / 日程 / 雷区</text>

      {/* Right 2: Lessons */}
      <rect x="410" y="68" width="206" height="40" rx="7" fill="var(--nm-surface)" stroke="var(--nm-line-strong)" strokeWidth="1" />
      <circle cx="426" cy="88" r="3" fill="var(--nm-success-fg)" />
      <text x="438" y="86" fontSize="11.5" fontWeight="600" fill="var(--nm-fg)">红绿灯经验</text>
      <text x="438" y="100" fontSize="10" fill="var(--nm-fg-muted)">有效套路 / 踩坑避雷</text>

      {/* Right 3: Proposals */}
      <rect x="410" y="120" width="206" height="40" rx="7" fill="var(--nm-surface)" stroke="var(--nm-line-strong)" strokeWidth="1" />
      <circle cx="426" cy="140" r="3" fill="var(--nm-warning-fg)" />
      <text x="438" y="138" fontSize="11.5" fontWeight="600" fill="var(--nm-fg)">印象更新提醒</text>
      <text x="438" y="152" fontSize="10" fill="var(--nm-fg-muted)">确认后改档案</text>

      {/* Bottom return line */}
      <path
        d="M513 162 V176 Q513 184 505 184 H100 Q92 184 92 176 V128"
        fill="none"
        stroke="var(--nm-accent)"
        strokeWidth="1.15"
        strokeDasharray="4 4"
        markerEnd="url(#nm-ml-arrow-accent)"
      />
      <rect x="218" y="173" width="184" height="22" rx="11" fill="var(--nm-canvas)" stroke="var(--nm-line)" strokeWidth="1" />
      <text x="310" y="187.5" textAnchor="middle" fontSize="10" fill="var(--nm-fg-muted)">
        下次参谋按话题精准回忆
      </text>
    </svg>
  );
}

function PrivacyBoundaryDiagram() {
  return (
    <svg
      viewBox="0 0 640 250"
      className="block h-auto w-full"
      role="img"
      aria-label="本地数据与联网隐私边界图：左侧你的设备本地默认离线保存 AI 钥匙配置、本地档案库和本地图片目录；右侧上方是你配置的 AI 服务，仅在主动点击时直连发送当前内容；右侧下方是手动导出的 .newmeet 数据包，仅在手动导出时离开设备，可选密码加密且不含 AI 钥匙"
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
          <path d="M1 1.5L6.5 4L1 6.5" fill="none" stroke="var(--nm-accent)" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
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
          <path d="M1 1.5L6.5 4L1 6.5" fill="none" stroke="var(--nm-accent)" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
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
          <path d="M1 1.5L6.5 4L1 6.5" fill="none" stroke="var(--nm-fg-subtle)" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      </defs>

      {/* Left container: Local device */}
      <rect x="20" y="20" width="236" height="194" rx="10" fill="var(--nm-surface)" stroke="var(--nm-line-strong)" strokeWidth="1" />
      <text x="36" y="45" fontSize="12.5" fontWeight="600" fill="var(--nm-fg)">你的设备本地</text>
      <text x="36" y="61" fontSize="10" fill="var(--nm-success-fg)">电脑 / 手机均默认离线</text>

      <rect x="36" y="76" width="204" height="32" rx="6" fill="var(--nm-surface-2)" stroke="var(--nm-line)" strokeWidth="1" />
      <text x="138" y="96" textAnchor="middle" fontSize="11" fill="var(--nm-fg-secondary)">本机 AI 钥匙配置</text>

      <rect x="36" y="118" width="204" height="32" rx="6" fill="var(--nm-surface-2)" stroke="var(--nm-line)" strokeWidth="1" />
      <text x="138" y="138" textAnchor="middle" fontSize="11" fill="var(--nm-fg-secondary)">本地档案库</text>

      <rect x="36" y="160" width="204" height="32" rx="6" fill="var(--nm-surface-2)" stroke="var(--nm-line)" strokeWidth="1" />
      <text x="138" y="180" textAnchor="middle" fontSize="11" fill="var(--nm-fg-secondary)">本地图片目录</text>

      {/* Center boundary */}
      <line x1="330" y1="14" x2="330" y2="224" stroke="var(--nm-line-strong)" strokeWidth="1.1" strokeDasharray="4 4" />
      <rect x="274" y="14" width="112" height="20" rx="10" fill="var(--nm-canvas)" stroke="var(--nm-line)" strokeWidth="1" />
      <text x="330" y="27.5" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">本地 / 外部边界</text>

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
      <rect x="268" y="82" width="124" height="34" rx="6" fill="var(--nm-canvas)" stroke="var(--nm-line)" strokeWidth="1" />
      <text x="330" y="96" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">仅主动点击时</text>
      <text x="330" y="110" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">发送当前内容</text>

      {/* Right top container: AI service */}
      <rect x="404" y="42" width="216" height="84" rx="10" fill="var(--nm-info-bg)" stroke="var(--nm-info-border)" strokeWidth="1" />
      <text x="512" y="69" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--nm-info-fg)">你配置的 AI 服务</text>
      <text x="512" y="89" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">仅按需直连</text>
      <text x="512" y="107" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">本应用不留存云端副本</text>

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
      <rect x="284" y="176" width="92" height="20" rx="10" fill="var(--nm-canvas)" stroke="var(--nm-line)" strokeWidth="1" />
      <text x="330" y="189.5" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">仅手动导出</text>

      {/* Right bottom container: Export package */}
      <rect x="404" y="142" width="216" height="72" rx="10" fill="var(--nm-surface-2)" stroke="var(--nm-line-strong)" strokeWidth="1" />
      <text x="512" y="165" textAnchor="middle" fontSize="12" fontWeight="600" fill="var(--nm-fg)">导出数据包（.newmeet）</text>
      <text x="512" y="184" textAnchor="middle" fontSize="10.5" fill="var(--nm-fg-muted)">仅手动导出离开设备</text>
      <text x="512" y="200" textAnchor="middle" fontSize="10.5" fill="var(--nm-success-fg)">可选密码加密 · 不含钥匙</text>

      {/* Bottom right note */}
      <text x="618" y="236" textAnchor="end" fontSize="10.5" fill="var(--nm-fg-muted)">
        无云端账号 · 无第三方中转
      </text>
    </svg>
  );
}

export function GuideDiagram({ id }: { id: GuideDiagramId }) {
  switch (id) {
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
