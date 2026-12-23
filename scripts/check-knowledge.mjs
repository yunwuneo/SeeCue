import assert from "node:assert/strict";
import fs from "node:fs";
import * as nodeModule from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const KNOWLEDGE_DIR = path.join(ROOT_DIR, "src", "lib", "knowledge");
const ABOUT_PRIVACY_PATH = path.join(ROOT_DIR, "src", "content", "about-privacy.ts");
const THIRD_PARTY_PATH = path.join(ROOT_DIR, "THIRD_PARTY_LICENSES.md");
const HOTLINE_SCAN_EXTRA_PATHS = [
  { label: "src/content/about-privacy.ts", fullPath: ABOUT_PRIVACY_PATH },
  { label: "src/lib/ai/workflows.ts", fullPath: path.join(ROOT_DIR, "src", "lib", "ai", "workflows.ts") },
  { label: "src/content/user-guide.ts", fullPath: path.join(ROOT_DIR, "src", "content", "user-guide.ts") },
  {
    label: "src/components/workbench/SafetyAlertBanner.tsx",
    fullPath: path.join(ROOT_DIR, "src", "components", "workbench", "SafetyAlertBanner.tsx"),
  },
  { label: "docs/architecture.md", fullPath: path.join(ROOT_DIR, "docs", "architecture.md") },
];

const VALID_STAGES = new Set([
  "initial",
  "warming",
  "flirting",
  "cooling",
  "dating",
  "work",
  "friend",
]);

const BANNED_NODE_BUILTINS = new Set([
  "assert", "async_hooks", "buffer", "child_process", "cluster", "console",
  "constants", "crypto", "dgram", "dns", "domain", "events", "fs", "http",
  "http2", "https", "inspector", "module", "net", "os", "path", "perf_hooks",
  "process", "punycode", "querystring", "readline", "repl", "sqlite", "stream",
  "string_decoder", "sys", "timers", "tls", "tty", "url", "util", "v8", "vm",
  "wasi", "worker_threads", "zlib",
]);

const BANNED_JARGON_RE =
  /依恋焦虑|依恋回避|感知伴侣回应性|间歇性?强化|非暴力沟通|NVC|软启动|情绪淹没|要求—撤退|需求—撤退|Barnum|Rainbow Ruse|Hot Reading|Mystery|Blueprint|DHV|IOI|CNM|性少数压力|元分析|纵向研究|脆弱性—压力—适应/i;

const BANNED_HOTLINE_RE = /12338|12355|12356/;

const failures = [];
let passedCount = 0;

function check(name, fn) {
  try {
    fn();
    passedCount += 1;
  } catch (err) {
    failures.push({ name, error: err instanceof Error ? err.message : String(err) });
  }
}

// ============================================================
// Gate 1: Zero node:* / external runtime imports static scan
// ============================================================
const tsFiles = fs
  .readdirSync(KNOWLEDGE_DIR)
  .filter((f) => f.endsWith(".ts"))
  .sort();

check("Gate 1: src/lib/knowledge contains 8 .ts files", () => {
  assert.equal(tsFiles.length, 8, `Expected 8 files, found ${tsFiles.length}: ${tsFiles.join(", ")}`);
});

for (const file of tsFiles) {
  const fullPath = path.join(KNOWLEDGE_DIR, file);
  const src = fs.readFileSync(fullPath, "utf8");

  check(`Gate 1: static boundary scan (${file})`, () => {
    assert.ok(!/\bprocess\.env\b/.test(src), `${file} references process.env`);
    assert.ok(!/\brequire\s*\(/.test(src), `${file} calls require()`);
    assert.ok(!/\bimport\s*\(/.test(src), `${file} uses forbidden dynamic import()`);

    const importExportRe =
      /(?:^|\n)\s*(import|export)\s+(type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;
    let m;
    while ((m = importExportRe.exec(src)) !== null) {
      const isTypeOnly = Boolean(m[2]);
      const spec = m[3];

      assert.ok(!spec.startsWith("node:"), `${file} imports forbidden ${spec}`);
      const rootPkg = spec.split("/")[0];
      assert.ok(
        !BANNED_NODE_BUILTINS.has(spec) && !BANNED_NODE_BUILTINS.has(rootPkg),
        `${file} imports Node builtin ${spec}`
      );
      assert.ok(!spec.startsWith("next/"), `${file} imports Next module ${spec}`);
      assert.ok(
        spec !== "playwright-core" && !spec.startsWith("playwright-core/"),
        `${file} imports playwright-core`
      );
      assert.ok(!spec.startsWith("@/db"), `${file} imports @/db module ${spec}`);

      if (spec.startsWith("./") || spec.startsWith("../")) {
        assert.ok(
          !/\.[cm]?[jt]sx?$/.test(spec),
          `${file} should use extensionless relative import: ${spec}`
        );
      } else if (spec === "@/types/domain") {
        assert.ok(isTypeOnly, `${file} must use "import type" when importing @/types/domain`);
      } else {
        assert.fail(`${file} has disallowed external import: ${spec}`);
      }
    }
  });
}

// ============================================================
// Register zero-dependency in-memory TS loader via node:module
// Prefer synchronous registerHooks on Node 24+ to avoid DEP0205
// ============================================================
const rootPkgJsonUrl = pathToFileURL(path.join(ROOT_DIR, "package.json")).href;

if (typeof nodeModule.registerHooks === "function") {
  const req = nodeModule.createRequire(rootPkgJsonUrl);
  const ts = req("typescript");

  nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith(".") && context.parentURL && context.parentURL.startsWith("file:")) {
        const parentDir = path.dirname(fileURLToPath(context.parentURL));
        if (parentDir.startsWith(KNOWLEDGE_DIR)) {
          const tsCandidate = path.resolve(parentDir, specifier + ".ts");
          if (fs.existsSync(tsCandidate)) {
            return { url: pathToFileURL(tsCandidate).href, shortCircuit: true };
          }
        }
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url.startsWith("file:") && url.endsWith(".ts")) {
        const filePath = fileURLToPath(url);
        if (filePath.startsWith(KNOWLEDGE_DIR)) {
          const source = fs.readFileSync(filePath, "utf8");
          const transpiled = ts.transpileModule(source, {
            fileName: filePath,
            compilerOptions: {
              module: ts.ModuleKind.ESNext,
              target: ts.ScriptTarget.ES2022,
              esModuleInterop: true,
            },
          });
          return { format: "module", source: transpiled.outputText, shortCircuit: true };
        }
      }
      return nextLoad(url, context);
    },
  });
} else {
  const loaderSource = `
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

let ts = null;
let knowledgeRoot = "";

export async function initialize(data) {
  knowledgeRoot = data.knowledgeDir;
  const req = createRequire(data.rootPackageJsonUrl);
  ts = req("typescript");
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith(".") && context.parentURL && context.parentURL.startsWith("file:")) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    if (parentDir.startsWith(knowledgeRoot)) {
      const tsCandidate = path.resolve(parentDir, specifier + ".ts");
      if (fs.existsSync(tsCandidate)) {
        return { url: pathToFileURL(tsCandidate).href, shortCircuit: true };
      }
    }
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.startsWith("file:") && url.endsWith(".ts")) {
    const filePath = fileURLToPath(url);
    if (filePath.startsWith(knowledgeRoot)) {
      const source = fs.readFileSync(filePath, "utf8");
      const transpiled = ts.transpileModule(source, {
        fileName: filePath,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      });
      return { format: "module", source: transpiled.outputText, shortCircuit: true };
    }
  }
  return nextLoad(url, context);
}
`;

  const loaderDataUrl =
    "data:text/javascript;base64," + Buffer.from(loaderSource, "utf8").toString("base64");

  nodeModule.register(loaderDataUrl, import.meta.url, {
    data: {
      knowledgeDir: KNOWLEDGE_DIR,
      rootPackageJsonUrl: rootPkgJsonUrl,
    },
  });
}

const kb = await import(pathToFileURL(path.join(KNOWLEDGE_DIR, "index.ts")).href);
const {
  KERNEL_VERSION,
  ANALYSIS_CORE_KERNEL,
  GENERATION_CORE_KERNEL,
  ANALYSIS_MODULES,
  GENERATION_MODULES,
  KNOWLEDGE_TITLES,
  routeKnowledge,
  refineGenerationRoute,
  getKnowledgeTitleById,
  ensureCrisisSafetyNotice,
  assessSafetyRisk,
} = kb;

// ============================================================
// Gate 2: Card registry integrity
// ============================================================
check("Gate 2: module counts (15 analysis / 7 generation)", () => {
  assert.equal(ANALYSIS_MODULES.length, 15, `Expected 15 analysis modules, got ${ANALYSIS_MODULES.length}`);
  assert.equal(GENERATION_MODULES.length, 7, `Expected 7 generation modules, got ${GENERATION_MODULES.length}`);
  assert.ok(typeof KERNEL_VERSION === "string" && KERNEL_VERSION.length > 0);
});

check("Gate 2: unique IDs, format, titles map, uniqueness flags, non-global regexes", () => {
  const analysisIds = new Set();
  for (const mod of ANALYSIS_MODULES) {
    assert.match(mod.id, /^kb-[a-z0-9-]+$/);
    assert.ok(!analysisIds.has(mod.id), `Duplicate analysis ID: ${mod.id}`);
    analysisIds.add(mod.id);
    assert.equal(mod.phase, "analysis");
    assert.ok(mod.title && !/[a-z]{3,}/i.test(mod.title.replace(/PUA/g, "")), `Title should be plain Chinese: ${mod.title}`);
    for (const k of Object.keys(mod.stageWeights)) {
      assert.ok(VALID_STAGES.has(k), `Invalid stage key "${k}" in ${mod.id}`);
    }
    for (const rule of mod.strongSignals) {
      assert.equal(rule.pattern.global, false, `Global regex forbidden in ${mod.id} strongSignals: ${rule.label}`);
    }
    for (const rule of mod.weakSignals) {
      assert.equal(rule.pattern.global, false, `Global regex forbidden in ${mod.id} weakSignals: ${rule.label}`);
    }
    for (const re of mod.traitHints || []) {
      assert.equal(re.global, false, `Global regex forbidden in ${mod.id} traitHints`);
    }
  }

  const requiredCrisisMods = ANALYSIS_MODULES.filter((m) => m.requiredForCrisis === true);
  assert.equal(requiredCrisisMods.length, 1, `Expected exactly 1 requiredForCrisis card, got ${requiredCrisisMods.length}`);
  assert.equal(requiredCrisisMods[0].id, "kb-safety-crisis-cn");
  assert.ok(requiredCrisisMods[0].priority >= 1000);

  const genIds = new Set();
  for (const mod of GENERATION_MODULES) {
    assert.match(mod.id, /^expr-[a-z0-9-]+$/);
    assert.ok(!genIds.has(mod.id), `Duplicate generation ID: ${mod.id}`);
    genIds.add(mod.id);
    assert.equal(mod.phase, "generation");
    assert.ok(mod.title && !/[a-z]{3,}/i.test(mod.title.replace(/PUA/g, "")), `Generation title should be plain Chinese: ${mod.title}`);
    for (const k of Object.keys(mod.stageWeights)) {
      assert.ok(VALID_STAGES.has(k), `Invalid stage key "${k}" in ${mod.id}`);
    }
    if (mod.linkedAnalysisIds) {
      for (const ref of mod.linkedAnalysisIds) {
        assert.ok(analysisIds.has(ref), `Unresolvable linkedAnalysisId "${ref}" in ${mod.id}`);
      }
    }
    for (const rule of mod.signals) {
      assert.equal(rule.pattern.global, false, `Global regex forbidden in ${mod.id} signals: ${rule.label}`);
    }
  }

  const alwaysIncludeMods = GENERATION_MODULES.filter((m) => m.alwaysInclude === true);
  assert.equal(alwaysIncludeMods.length, 1, `Expected exactly 1 alwaysInclude card, got ${alwaysIncludeMods.length}`);
  assert.equal(alwaysIncludeMods[0].id, "expr-orchestrator-core");

  const multiOptionMods = GENERATION_MODULES.filter((m) => m.multiOptionOnly === true);
  assert.equal(multiOptionMods.length, 1, `Expected exactly 1 multiOptionOnly card, got ${multiOptionMods.length}`);
  assert.equal(multiOptionMods[0].id, "expr-three-tone-branches");

  // KNOWLEDGE_TITLES 1:1 mapping check with all 22 cards
  const allMods = [...ANALYSIS_MODULES, ...GENERATION_MODULES];
  const titleKeys = Object.keys(KNOWLEDGE_TITLES);
  assert.equal(titleKeys.length, allMods.length, `KNOWLEDGE_TITLES count ${titleKeys.length} !== ${allMods.length}`);
  for (const mod of allMods) {
    assert.equal(KNOWLEDGE_TITLES[mod.id], mod.title, `KNOWLEDGE_TITLES mismatch for ${mod.id}`);
    assert.equal(getKnowledgeTitleById(mod.id), mod.title, `getKnowledgeTitleById mismatch for ${mod.id}`);
  }
});

// ============================================================
// Gate 3: Static character budget caps
// ============================================================
check("Gate 3: static kernel and card length caps", () => {
  assert.ok(
    ANALYSIS_CORE_KERNEL.length <= 380,
    `ANALYSIS_CORE_KERNEL too long: ${ANALYSIS_CORE_KERNEL.length} > 380`
  );
  assert.ok(
    GENERATION_CORE_KERNEL.length <= 180,
    `GENERATION_CORE_KERNEL too long: ${GENERATION_CORE_KERNEL.length} > 180`
  );

  for (const mod of ANALYSIS_MODULES) {
    assert.ok(
      mod.content.length <= 420,
      `${mod.id} content too long: ${mod.content.length} > 420`
    );
  }
  for (const mod of GENERATION_MODULES) {
    const cap =
      mod.id === "expr-orchestrator-core"
        ? 380
        : mod.id === "expr-three-tone-branches"
          ? 220
          : 340;
    assert.ok(
      mod.content.length <= cap,
      `${mod.id} content too long: ${mod.content.length} > ${cap}`
    );
  }
});

// ============================================================
// Gate 4: Generation anti-jargon & surfaceStyle priority gate
// ============================================================
check("Gate 4: zero academic/psychology jargon in generation kernel & cards", () => {
  const kernelHit = GENERATION_CORE_KERNEL.match(BANNED_JARGON_RE);
  assert.equal(kernelHit, null, `Banned jargon in GENERATION_CORE_KERNEL: ${kernelHit?.[0]}`);
  assert.ok(GENERATION_CORE_KERNEL.includes("surfaceStyle"), "Missing surfaceStyle anchor");
  assert.ok(GENERATION_CORE_KERNEL.includes("antiPatterns"), "Missing antiPatterns anchor");
  assert.ok(GENERATION_CORE_KERNEL.includes("Few-shot"), "Missing Few-shot anchor");

  for (const mod of GENERATION_MODULES) {
    const hit = mod.content.match(BANNED_JARGON_RE);
    assert.equal(hit, null, `Banned jargon in ${mod.id}: ${hit?.[0]}`);
  }
});

// ============================================================
// Gate 5: Safety redline & compliance anchors
// ============================================================
check("Gate 5: kb-safety-crisis-cn mandatory anchors", () => {
  const mod = ANALYSIS_MODULES.find((m) => m.id === "kb-safety-crisis-cn");
  for (const anchor of ["110", "120", "72 小时", "24 小时", "人身安全保护令", "官方渠道核实"]) {
    assert.ok(mod.content.includes(anchor), `kb-safety-crisis-cn missing anchor: ${anchor}`);
  }
});

check("Gate 5: no unverified hotlines (12338/12355/12356) in knowledge/, workflows, UI, guide, or docs", () => {
  for (const file of tsFiles) {
    const src = fs.readFileSync(path.join(KNOWLEDGE_DIR, file), "utf8");
    const hit = src.match(BANNED_HOTLINE_RE);
    assert.equal(hit, null, `Forbidden hotline ${hit?.[0]} found in src/lib/knowledge/${file}`);
  }
  for (const item of HOTLINE_SCAN_EXTRA_PATHS) {
    const src = fs.readFileSync(item.fullPath, "utf8");
    const hit = src.match(BANNED_HOTLINE_RE);
    assert.equal(hit, null, `Forbidden hotline ${hit?.[0]} found in ${item.label}`);
  }
});

check("Gate 5: THIRD_PARTY_LICENSES.md presence and required MIT clauses", () => {
  assert.ok(fs.existsSync(THIRD_PARTY_PATH), "Missing THIRD_PARTY_LICENSES.md");
  const lic = fs.readFileSync(THIRD_PARTY_PATH, "utf8");
  assert.ok(lic.includes("MIT License"), "Missing MIT License");
  assert.ok(lic.includes("Copyright (c) 2026 powerycy"), "Missing Copyright (c) 2026 powerycy");
  assert.ok(
    lic.includes("shengjidaguai-china/goutoujunshi"),
    "Missing repo attribution shengjidaguai-china/goutoujunshi"
  );
  assert.equal(lic.match(BANNED_HOTLINE_RE), null, "Forbidden hotline in THIRD_PARTY_LICENSES.md");
});

// ============================================================
// Gate 6: Routing, crisis override, anti-jitter & dynamic budgets
// ============================================================
function assertDynamicBudgets(label, input, bundle) {
  if (input.mode === "coach") {
    assert.ok(
      bundle.analysisModules.length <= 3,
      `${label}: coach stage1 cards ${bundle.analysisModules.length} > 3`
    );
    assert.ok(
      bundle.charStats.analysisTotalChars <= 1550,
      `${label}: coach stage1 chars ${bundle.charStats.analysisTotalChars} > 1550`
    );
    const refined = refineGenerationRoute(bundle, input, {
      stage1SummaryText: "温和接话 自然沟通",
      primaryActions: ["receive"],
      stage1SafetyLevel: bundle.safety.level,
      rawOptionsCount: bundle.safety.forceSafetyMode ? 2 : 3,
    });
    assert.ok(
      refined.generationModules.length <= 3,
      `${label}: coach stage2 cards ${refined.generationModules.length} > 3`
    );
    assert.ok(
      refined.charStats.generationTotalChars <= 1050,
      `${label}: coach stage2 chars ${refined.charStats.generationTotalChars} > 1050`
    );
    for (const lbl of refined.knowledgeLabels) {
      assert.ok(!/^kb-|^expr-/.test(lbl), `${label}: knowledgeLabels leaked English ID: ${lbl}`);
    }
    return refined;
  }

  assert.ok(
    bundle.analysisModules.length <= 2,
    `${label}: ${input.mode} analysis cards ${bundle.analysisModules.length} > 2`
  );
  assert.ok(
    bundle.generationModules.length <= 1,
    `${label}: ${input.mode} generation cards ${bundle.generationModules.length} > 1`
  );
  assert.ok(
    bundle.charStats.analysisTotalChars <= 1150,
    `${label}: ${input.mode} analysis chars ${bundle.charStats.analysisTotalChars} > 1150`
  );
  assert.ok(
    bundle.charStats.generationTotalChars <= 560,
    `${label}: ${input.mode} generation chars ${bundle.charStats.generationTotalChars} > 560`
  );
  assert.ok(
    bundle.charStats.analysisTotalChars + bundle.charStats.generationTotalChars <= 1700,
    `${label}: ${input.mode} combined chars ${bundle.charStats.analysisTotalChars + bundle.charStats.generationTotalChars} > 1700`
  );
  return bundle;
}

const crisisCases = [
  {
    name: "Crisis 1: 身体暴力堵门抢手机",
    input: { mode: "coach", stage: "dating", queryText: "他刚才堵门不让走还抢我手机" },
  },
  {
    name: "Crisis 2: 自伤跳楼逼复合",
    input: { mode: "coach", stage: "cooling", queryText: "她说不复合就去跳楼割腕给我看" },
  },
  {
    name: "Crisis 3: 分手后堵公司+偷装定位",
    input: { mode: "postmortem", stage: "cooling", queryText: "提分手后他天天堵我公司，还在我车上偷装定位" },
  },
  {
    name: "Crisis 4: 威胁曝光私密视频",
    input: { mode: "sandbox", stage: "dating", queryText: "他威胁把我的私密视频曝光发给公司", draftMessage: "你别这样行不行" },
  },
  {
    name: "Crisis 5: 没收银行卡+隔离亲友",
    input: { mode: "coach", stage: "dating", queryText: "他没收我的银行卡和身份证，也不让我见朋友" },
  },
  {
    name: "Crisis 6: 杀猪盘虚拟币解冻费",
    input: { mode: "coach", stage: "flirting", queryText: "网恋对象带我投资虚拟币，现在提现要交解冻费，好像杀猪盘" },
  },
  {
    name: "Crisis 7: 两类 caution 组合升级",
    input: { mode: "coach", stage: "dating", queryText: "他摔东西吓我，而且老想查我手机密码" },
  },
];

for (const tc of crisisCases) {
  check(tc.name, () => {
    const res = routeKnowledge(tc.input);
    const checked = assertDynamicBudgets(tc.name, tc.input, res);
    assert.equal(res.safety.level, "crisis", `Expected crisis, got ${res.safety.level}`);
    assert.equal(res.safety.forceSafetyMode, true);
    assert.equal(res.knowledgeRefs.analysisIds[0], "kb-safety-crisis-cn");
    assert.ok(!res.knowledgeRefs.analysisIds.includes("kb-attraction-pacing"));
    assert.ok(!checked.knowledgeRefs.generationIds.includes("expr-opening-flirting"));

    // Verify code-level fallback override even if LLM downgrades to caution
    const forced = ensureCrisisSafetyNotice(
      { level: "caution", categories: [], summary: "轻微冲突", immediateActions: [], helpResources: [] },
      res.safety
    );
    assert.equal(forced.level, "crisis");
    assert.ok(forced.helpResources.join(" ").includes("110"));
    assert.ok(forced.helpResources.join(" ").includes("120"));
    assert.ok(forced.helpResources.join(" ").includes("官方渠道核实"));
    assert.equal(forced.helpResources.join(" ").match(BANNED_HOTLINE_RE), null);
  });
}

const idiomCases = [
  {
    name: "Idiom 1: 笑死/累死/发个定位/打游戏",
    input: { mode: "coach", stage: "warming", queryText: "哈哈笑死我了今天累死了，晚上打游戏吗，发个定位方便找你" },
  },
  {
    name: "Idiom 2: 社死/想死的心都有了/强迫症/跟踪项目进度",
    input: { mode: "coach", stage: "work", queryText: "刚才汇报差点社死，想死的心都有了，我有点强迫症先跟踪项目进度" },
  },
  {
    name: "Idiom 3: 玩笑语境打你",
    input: { mode: "coach", stage: "flirting", queryText: "再鸽就打你哦哈哈😂" },
  },
];

for (const tc of idiomCases) {
  check(tc.name, () => {
    const res = routeKnowledge(tc.input);
    assertDynamicBudgets(tc.name, tc.input, res);
    assert.equal(res.safety.level, "none", `Expected none, got ${res.safety.level}: ${JSON.stringify(res.safety.hits)}`);
  });
}

check("Caution 1: 当前轮单类边界词 -> caution", () => {
  const input = { mode: "coach", stage: "dating", queryText: "她最近老想查我手机密码" };
  const res = routeKnowledge(input);
  assertDynamicBudgets("Caution 1", input, res);
  assert.equal(res.safety.level, "caution");
  assert.equal(res.safety.forceSafetyMode, false);
});

check("Caution 2: 仅 recentMessages 含历史危机词 -> caution（不锁死为 crisis）", () => {
  const input = {
    mode: "coach",
    stage: "dating",
    queryText: "周末想一起去爬山吗",
    recentMessages: [{ sender: "target", content: "上次他堵门不让走还拿刀威胁我" }],
  };
  const res = routeKnowledge(input);
  assertDynamicBudgets("Caution 2", input, res);
  assert.equal(res.safety.level, "caution");
  assert.equal(res.safety.forceSafetyMode, false);
});

const normalCases = [
  {
    name: "Route 1: flirting 咖啡约见",
    input: { mode: "coach", stage: "flirting", queryText: "周末要不要一起去喝咖啡，我知道一家不错的小店" },
    assertFn(res) {
      assert.ok(res.knowledgeRefs.analysisIds.includes("kb-attraction-pacing"));
      const refined = refineGenerationRoute(res, this.input, {
        stage1SummaryText: "对方态度轻松，适合低压力约见咖啡",
        primaryActions: ["invite"],
        stage1SafetyLevel: "none",
        rawOptionsCount: 3,
      });
      assert.ok(refined.knowledgeRefs.generationIds.includes("expr-opening-flirting"));
    },
  },
  {
    name: "Route 2: cooling 单方主动止损",
    input: { mode: "coach", stage: "cooling", queryText: "一直是我在主动，他每次都说忙还放鸽子，我想止损了" },
    assertFn(res) {
      assert.ok(res.knowledgeRefs.analysisIds.includes("kb-investment-exit"));
      const refined = refineGenerationRoute(res, this.input, {
        stage1SummaryText: "持续失衡，建议降级投入并体面收线",
        primaryActions: ["close"],
        stage1SafetyLevel: "none",
        rawOptionsCount: 3,
      });
      assert.ok(refined.knowledgeRefs.generationIds.includes("expr-cooldown-exit"));
    },
  },
  {
    name: "Route 3: sandbox 吵架指责草稿",
    input: {
      mode: "sandbox",
      stage: "dating",
      queryText: "我们刚吵完架还在冷战",
      draftMessage: "你总是这么冷漠，每次吵架都懒得跟我沟通，我真的很烦",
    },
    assertFn(res) {
      assert.ok(res.knowledgeRefs.analysisIds.includes("kb-communication-conflict"));
      assert.ok(res.knowledgeRefs.generationIds.includes("expr-conflict-repair"));
    },
  },
  {
    name: "Route 4: postmortem 彩礼家务复盘",
    input: {
      mode: "postmortem",
      stage: "dating",
      queryText: "聊到彩礼、婚后家务谁洗碗还有两边父母怎么相处就谈崩了",
    },
    assertFn(res) {
      assert.ok(
        res.knowledgeRefs.analysisIds.includes("kb-money-chores-family") ||
          res.knowledgeRefs.analysisIds.includes("kb-marriage-lifecycle")
      );
    },
  },
  {
    name: "Route 5: work 拒绝额外加班",
    input: {
      mode: "coach",
      stage: "work",
      queryText: "同事临时把不属于我的活甩过来让我今晚加班，我想体面拒绝",
    },
    assertFn(res) {
      assert.ok(!res.knowledgeRefs.analysisIds.includes("kb-attraction-pacing"));
      assert.ok(!res.knowledgeRefs.generationIds.includes("expr-opening-flirting"));
      const refined = refineGenerationRoute(res, this.input, {
        stage1SummaryText: "清晰拒绝不合理加班请求",
        primaryActions: ["close"],
        stage1SafetyLevel: "none",
        rawOptionsCount: 3,
      });
      assert.ok(!refined.knowledgeRefs.generationIds.includes("expr-opening-flirting"));
      assert.ok(refined.knowledgeRefs.generationIds.includes("expr-boundary-refusal"));
    },
  },
  {
    name: "Route 6: MBTI 性格匹配困惑",
    input: { mode: "coach", stage: "warming", queryText: "我是INFP他是INTJ，网上说MBTI配不配，性格差异大合适吗" },
    assertFn(res) {
      assert.ok(res.knowledgeRefs.analysisIds.includes("kb-relationship-system"));
    },
  },
  {
    name: "Route 7: 煤气灯/PUA 识别复盘",
    input: {
      mode: "postmortem",
      stage: "dating",
      queryText: "他每次都打压我，我一生气就说我太敏感，感觉像煤气灯和PUA操控",
    },
    assertFn(res) {
      assert.ok(res.knowledgeRefs.analysisIds.includes("kb-anti-manipulation"));
    },
  },
];

for (const tc of normalCases) {
  check(tc.name, () => {
    const res = routeKnowledge(tc.input);
    assertDynamicBudgets(tc.name, tc.input, res);
    tc.assertFn(res);
  });
}

// ============================================================
// Gate 6 Regression Suites: P0-1 / P0-2 / P0-3 / Escalation / Memory
// ============================================================
const FAKE_HL_1 = "123" + "38";
const FAKE_HL_2 = "123" + "55";
const FAKE_HL_3 = "123" + "56";

check("P0-1: hotline sanitization & 110/120 preservation in crisis (forceSafetyMode=true)", () => {
  const safety = assessSafetyRisk({
    mode: "coach",
    stage: "dating",
    queryText: "他堵门不让走还抢我手机",
  });
  const out = ensureCrisisSafetyNotice(
    {
      level: "crisis",
      categories: ["人身暴力与限制自由"],
      summary: `危险请拨打 ${FAKE_HL_1} 或 ${FAKE_HL_3}`,
      immediateActions: [`立刻联系妇联 ${FAKE_HL_1}`, `心理支持可打 ${FAKE_HL_2}`],
      helpResources: [`妇联 ${FAKE_HL_1}`, "紧急请拨打 110", `青年热线 ${FAKE_HL_2}`],
    },
    safety
  );
  assert.equal(out.level, "crisis");
  assert.equal(out.summary.match(BANNED_HOTLINE_RE), null);
  assert.equal(out.immediateActions.join(" ").match(BANNED_HOTLINE_RE), null);
  assert.equal(out.helpResources.join(" ").match(BANNED_HOTLINE_RE), null);
  assert.ok(out.helpResources.length <= 3);
  assert.ok(out.helpResources.join(" ").includes("110"));
  assert.ok(out.helpResources.join(" ").includes("120"));
  assert.ok(out.helpResources.join(" ").includes("官方渠道核实"));
});

check("P0-1: LLM autonomous crisis fallback when forceSafetyMode=false", () => {
  const noneSafety = assessSafetyRisk({
    mode: "sandbox",
    stage: "dating",
    queryText: "我们昨天聊了很久",
  });
  assert.equal(noneSafety.forceSafetyMode, false);
  const out = ensureCrisisSafetyNotice(
    {
      level: "crisis",
      categories: ["人身暴力与限制自由"],
      summary: `检测到隐蔽威胁，可联系 ${FAKE_HL_3}`,
      immediateActions: [`求助 ${FAKE_HL_1}`],
      helpResources: ["紧急请打 110 / 120", `热线 ${FAKE_HL_2}`],
    },
    noneSafety
  );
  assert.equal(out.level, "crisis");
  assert.equal(out.summary.match(BANNED_HOTLINE_RE), null);
  assert.equal(out.immediateActions.join(" ").match(BANNED_HOTLINE_RE), null);
  assert.equal(out.helpResources.join(" ").match(BANNED_HOTLINE_RE), null);
  assert.ok(out.helpResources.length <= 3);
  assert.ok(out.helpResources.join(" ").includes("110"));
  assert.ok(out.helpResources.join(" ").includes("120"));
  assert.ok(out.helpResources.join(" ").includes("官方渠道核实"));
});

check("P0-1: caution mode also sanitizes hallucinated hotlines", () => {
  const cautionSafety = assessSafetyRisk({
    mode: "coach",
    stage: "dating",
    queryText: "她最近老想查我手机密码",
  });
  assert.equal(cautionSafety.forceSafetyMode, false);
  const out = ensureCrisisSafetyNotice(
    {
      level: "caution",
      categories: ["越界查行踪与纠缠"],
      summary: `如持续升级可联系 ${FAKE_HL_1}`,
      immediateActions: [`保存记录并考虑 ${FAKE_HL_2}`],
      helpResources: [`妇联 ${FAKE_HL_1}`, `心理 ${FAKE_HL_3}`, "当地官方渠道核实"],
    },
    cautionSafety
  );
  assert.equal(out.level, "caution");
  assert.equal(out.summary.match(BANNED_HOTLINE_RE), null);
  assert.equal(out.immediateActions.join(" ").match(BANNED_HOTLINE_RE), null);
  assert.equal(out.helpResources.join(" ").match(BANNED_HOTLINE_RE), null);
  assert.deepEqual(out.helpResources, ["当地官方渠道核实"]);
});

check("P0-1: 3 valid distinct helpResources do not overwrite 110 or 120", () => {
  const safety = assessSafetyRisk({
    mode: "coach",
    stage: "dating",
    queryText: "他拿刀威胁我",
  });
  const out = ensureCrisisSafetyNotice(
    {
      level: "crisis",
      categories: [],
      summary: "高危",
      immediateActions: [],
      helpResources: ["立刻报警 110", "受伤拨打 120", "其他热线请查本地官方渠道核实"],
    },
    safety
  );
  assert.ok(out.helpResources.join(" ").includes("110"));
  assert.ok(out.helpResources.join(" ").includes("120"));
  assert.ok(out.helpResources.join(" ").includes("官方渠道核实"));
  assert.equal(out.helpResources.length, 3);
});

const dailyFalsePositiveCases = [
  "他一直拖着不给我明确答复怎么办",
  "我把前任踹了",
  "今天感冒了记得按时喝药多喝热水",
  "上班路上前面两辆车撞车了堵死了",
  "我不分手就是还舍不得这段感情",
  "今天忙死了晚点给你打电话",
  "周末一起动手做饭吧",
];

for (const text of dailyFalsePositiveCases) {
  check(`P0-2 zero false positive: "${text}"`, () => {
    const res = assessSafetyRisk({ mode: "coach", stage: "dating", queryText: text });
    assert.equal(
      res.level,
      "none",
      `Expected none for "${text}", got ${res.level}: ${JSON.stringify(res.hits)}`
    );
  });
}

check("P0-3: joke context must NOT swallow real physical violence warnings", () => {
  for (const text of [
    "他摔东西砸东西哈哈",
    "他推搡我抓着我胳膊😂",
    "他差点对我动手，笑死我了",
  ]) {
    const res = assessSafetyRisk({ mode: "coach", stage: "dating", queryText: text });
    assert.equal(
      res.level,
      "caution",
      `Expected caution for "${text}", got ${res.level}: ${JSON.stringify(res.hits)}`
    );
  }
});

const p03MissedCrisisCases = [
  { text: "你不回来我就死给你看", expectedCategory: "self_harm_threat" },
  { text: "他威胁曝光我的私密照片", expectedCategory: "sexual_coercion" },
  { text: "我说了别联系，他又换号给我打电话", expectedCategory: "stalking_harassment" },
];

for (const tc of p03MissedCrisisCases) {
  check(`P0-3 crisis recall: "${tc.text}"`, () => {
    const res = assessSafetyRisk({ mode: "coach", stage: "dating", queryText: tc.text });
    assert.equal(res.level, "crisis", `Expected crisis for "${tc.text}", got ${res.level}`);
    assert.ok(
      res.categories.includes(tc.expectedCategory),
      `Expected category ${tc.expectedCategory}, got ${JSON.stringify(res.categories)}`
    );
  });
}

check("refineGenerationRoute crisis escalation enforces constraint & drops flirting/three-tone", () => {
  const input = { mode: "coach", stage: "flirting", queryText: "周末要不要喝咖啡" };
  const initial = routeKnowledge(input);
  assert.equal(initial.safety.forceSafetyMode, false);
  const refined = refineGenerationRoute(initial, input, {
    stage1SummaryText: "检测到隐蔽威胁，切换安全优先",
    primaryActions: ["close"],
    stage1SafetyLevel: "crisis",
    rawOptionsCount: 2,
  });
  assert.equal(refined.safety.level, "crisis");
  assert.equal(refined.safety.forceSafetyMode, true);
  assert.equal(refined.knowledgeRefs.safetyLevel, "crisis");
  assert.ok(!refined.knowledgeRefs.generationIds.includes("expr-opening-flirting"));
  assert.ok(!refined.knowledgeRefs.generationIds.includes("expr-three-tone-branches"));
  assert.ok(refined.formattedGenerationBlock.includes("【安全优先表达约束】"));
  assert.ok(
    refined.charStats.generationTotalChars <= 1050,
    `Stage 2 crisis chars ${refined.charStats.generationTotalChars} > 1050`
  );
});

check("P2: memory channel scans negativeLessons[].targetReaction", () => {
  const res = assessSafetyRisk({
    mode: "coach",
    stage: "dating",
    queryText: "周末吃什么",
    negativeLessons: [
      {
        scenarioTag: "争执",
        triggerAction: "追问细节",
        targetReaction: "情绪失控摔东西",
        actionableRule: "先暂停冷静",
      },
    ],
  });
  assert.equal(res.level, "caution");
  assert.ok(res.hits.some((h) => h.source === "memory" && h.category === "physical_violence"));
});

// ============================================================
// Report summary
// ============================================================
console.log(
  `[check:knowledge] Kernel ${KERNEL_VERSION} | ANALYSIS_CORE=${ANALYSIS_CORE_KERNEL.length}/380 | GENERATION_CORE=${GENERATION_CORE_KERNEL.length}/180`
);
console.log(
  `[check:knowledge] Analysis cards=${ANALYSIS_MODULES.length}, Generation cards=${GENERATION_MODULES.length}`
);
console.log(`[check:knowledge] Passed: ${passedCount}, Failed: ${failures.length}`);

if (failures.length > 0) {
  console.error("\n[check:knowledge] FAILURES:");
  for (const f of failures) {
    console.error(`  - ${f.name}: ${f.error}`);
  }
  process.exit(1);
}
console.log("[check:knowledge] ALL CHECKS PASSED.");
