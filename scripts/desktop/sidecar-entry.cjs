"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const SERVER_DIR = __dirname;
process.chdir(SERVER_DIR);
process.env.NODE_ENV = "production";

const BOOTSTRAP_TTL_MS = 60 * 1000;
const ISSUED_BOOTSTRAP_TTL_MS = 30 * 1000;
const MAX_BOOTSTRAP_NONCES = 16;
const MAX_INTERNAL_JSON_BYTES = 4096;
const SESSION_COOKIE_NAME = "__nm_desktop";
const TOKEN_HEADER_NAME = "x-newmeet-token";

const ALLOWED_BOOTSTRAP_NEXT_PATHS = new Set([
  "/",
  "/desktop-pet/orb",
  "/desktop-pet/panel",
  "/desktop-pet/consent",
]);

const ALLOWED_CONFIG_ENV_KEYS = new Set([
  "DEEPSEEK_API_KEY",
  "VISION_API_KEY",
  "DEEPSEEK_BASE_URL",
  "DEEPSEEK_CHAT_MODEL",
  "DEEPSEEK_REASONER_MODEL",
  "DEEPSEEK_VISION_MODEL",
  "VISION_BASE_URL",
  "VISION_MODEL",
  "DATABASE_PATH",
  "UPLOAD_DIR",
  "SOCIAL_BROWSER_EXECUTABLE_PATH",
  "SOCIAL_BROWSER_DATA_DIR",
]);

const SANDBOXED_STORAGE_KEYS = new Set([
  "DATABASE_PATH",
  "UPLOAD_DIR",
  "SOCIAL_BROWSER_DATA_DIR",
]);

function resolveRealWithExistingAncestor(targetPath) {
  const resolved = path.resolve(targetPath);
  const missingParts = [];
  let current = resolved;
  let exists = false;

  while (true) {
    try {
      fs.lstatSync(current);
      exists = true;
      break;
    } catch (err) {
      if (err && err.code === "ENOENT") {
        const parent = path.dirname(current);
        if (parent === current) break;
        missingParts.unshift(path.basename(current));
        current = parent;
        continue;
      }
      return null;
    }
  }

  let realAncestor = current;
  if (exists) {
    try {
      realAncestor = fs.realpathSync(current);
    } catch {
      return null;
    }
  }
  return missingParts.length > 0
    ? path.join(realAncestor, ...missingParts)
    : realAncestor;
}

function isStrictlyInsideDir(parentDir, candidatePath) {
  if (!parentDir || !candidatePath) return false;
  const rel = path.relative(parentDir, candidatePath);
  return (
    rel !== "" &&
    rel !== ".." &&
    !rel.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(rel)
  );
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseUnquotedEnvValue(rawToken) {
  const leadingTrimmed = rawToken.replace(/^\s+/, "");
  if (!leadingTrimmed) return "";
  const hashIdx = leadingTrimmed.indexOf("#");
  const unquoted = (
    hashIdx === -1 ? leadingTrimmed : leadingTrimmed.slice(0, hashIdx)
  ).trim();
  return unquoted.replace(/\\\$/g, "$");
}

function unquoteAndExpandEnvValue(rawToken) {
  const leadingTrimmed = rawToken.replace(/^\s+/, "");
  if (!leadingTrimmed) {
    return { value: "", closed: true, quote: null };
  }
  const first = leadingTrimmed[0];
  if (first === '"' || first === "'" || first === "`") {
    let i = 1;
    let foundClose = false;
    while (i < leadingTrimmed.length) {
      const ch = leadingTrimmed[i];
      if (ch === "\\" && leadingTrimmed[i + 1] === first) {
        i += 2;
        continue;
      }
      if (ch === first) {
        foundClose = true;
        break;
      }
      i++;
    }
    if (!foundClose) {
      return { value: leadingTrimmed.slice(1), closed: false, quote: first };
    }
    let inner = leadingTrimmed.slice(1, i);
    if (first === '"') {
      inner = inner.replace(/\\n/g, "\n").replace(/\\r/g, "\r");
    }
    inner = inner.replace(/\\\$/g, "$");
    return { value: inner, closed: true, quote: first };
  }
  return { value: parseUnquotedEnvValue(leadingTrimmed), closed: true, quote: null };
}

function findClosingQuoteIndex(line, quote) {
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === "\\" && line[i + 1] === quote) {
      i += 2;
      continue;
    }
    if (ch === quote) return i;
    i++;
  }
  return -1;
}

function parseEnvFileContent(content) {
  let text = content;
  if (text.startsWith("\uFEFF")) {
    text = text.slice(1);
  }
  const normalized = text.replace(/\r\n?/g, "\n");
  const lines = normalized === "" ? [] : normalized.split("\n");
  const values = {};

  let openQuote = null;
  let pendingKey = null;
  let pendingParts = [];
  let pendingFirstLine = null;
  let queue = lines;
  let idx = 0;

  while (idx < queue.length || pendingKey !== null) {
    if (idx >= queue.length && pendingKey !== null) {
      const match = pendingFirstLine.match(
        /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/
      );
      if (match) {
        values[match[1]] = parseUnquotedEnvValue(match[2] ?? "");
      }
      const remaining = pendingParts.slice(1);
      openQuote = null;
      pendingKey = null;
      pendingParts = [];
      pendingFirstLine = null;
      queue = remaining;
      idx = 0;
      continue;
    }

    const line = queue[idx++];
    if (openQuote !== null && pendingKey !== null) {
      const closeIdx = findClosingQuoteIndex(line, openQuote);
      if (closeIdx === -1) {
        pendingParts.push(line);
      } else {
        pendingParts.push(line.slice(0, closeIdx));
        let fullVal = pendingParts.join("\n");
        if (openQuote === '"') {
          fullVal = fullVal.replace(/\\n/g, "\n").replace(/\\r/g, "\r");
        }
        fullVal = fullVal.replace(/\\\$/g, "$");
        values[pendingKey] = fullVal;
        openQuote = null;
        pendingKey = null;
        pendingParts = [];
        pendingFirstLine = null;
      }
      continue;
    }

    const match = line.match(
      /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/
    );
    if (!match) continue;
    const key = match[1];
    const rest = match[2] ?? "";
    const parsed = unquoteAndExpandEnvValue(rest);
    if (!parsed.closed && parsed.quote) {
      openQuote = parsed.quote;
      pendingKey = key;
      pendingFirstLine = line;
      pendingParts = [parsed.value];
      continue;
    }
    values[key] = parsed.value;
  }

  return values;
}

function loadConfigEnv(envFilePath, dataDir) {
  if (!envFilePath || !fs.existsSync(envFilePath)) return;
  let raw;
  try {
    const stat = fs.lstatSync(envFilePath);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      console.error(`[sidecar] Refusing non-regular config env file: ${envFilePath}`);
      return;
    }
    raw = fs.readFileSync(envFilePath, "utf8");
  } catch (err) {
    console.error(`[sidecar] Failed to read config env file ${envFilePath}:`, err);
    return;
  }
  const dataDirReal = resolveRealWithExistingAncestor(dataDir);
  const parsed = parseEnvFileContent(raw);
  for (const [key, value] of Object.entries(parsed)) {
    if (!ALLOWED_CONFIG_ENV_KEYS.has(key)) {
      continue;
    }
    if (SANDBOXED_STORAGE_KEYS.has(key)) {
      const trimmed = typeof value === "string" ? value.trim() : "";
      if (!trimmed) continue;
      const candidateAbs = path.isAbsolute(trimmed)
        ? path.resolve(trimmed)
        : path.resolve(SERVER_DIR, trimmed);
      const candidateReal = resolveRealWithExistingAncestor(candidateAbs);
      if (!dataDirReal || !isStrictlyInsideDir(dataDirReal, candidateReal)) {
        console.error(
          `[sidecar] Ignoring ${key} outside app data dir: ${trimmed}`
        );
        continue;
      }
      process.env[key] = candidateReal;
      continue;
    }
    process.env[key] = value;
  }
}

function parseCookies(headerValue) {
  const map = new Map();
  if (!headerValue || typeof headerValue !== "string") return map;
  for (const part of headerValue.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (!name) continue;
    map.set(name, val);
  }
  return map;
}

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function sendUnauthorized(res) {
  const body = "Unauthorized";
  res.writeHead(401, {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBodyWithLimit(req, maxBytes = MAX_INTERNAL_JSON_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;
    req.on("data", (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        reject(Object.assign(new Error("Payload too large"), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      try {
        const text = Buffer.concat(chunks).toString("utf8").trim();
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(Object.assign(new Error("Invalid JSON"), { statusCode: 400 }));
      }
    });
    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function loadStandaloneNextConfig() {
  const manifestPath = path.join(SERVER_DIR, ".next", "required-server-files.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing Next.js manifest: ${manifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!manifest || typeof manifest.config !== "object") {
    throw new Error("Invalid required-server-files.json: missing config");
  }
  return manifest.config;
}

async function closeSocialBrowserSafely() {
  const collector = globalThis.__newMeetSocialCollector;
  if (!collector) return;

  if (collector.idleTimer) {
    try {
      clearTimeout(collector.idleTimer);
    } catch {}
    collector.idleTimer = null;
  }

  collector.closing = true;
  if (collector.activeJobId && collector.jobs) {
    const job = collector.jobs[collector.activeJobId];
    if (job) {
      try {
        job.cancelRequested = true;
        job.abortController?.abort("browser_closed");
        job.deepDiveAbortController?.abort("browser_closed");
        if (typeof job.waitResolver === "function") {
          const r = job.waitResolver;
          job.waitResolver = null;
          r("cancel");
        }
        job.detachListeners?.();
      } catch {}
    }
  }

  if (collector.escalatingPromise) {
    try {
      await Promise.race([
        collector.escalatingPromise,
        new Promise((r) => setTimeout(r, 1500)),
      ]);
    } catch {}
  }

  if (collector.context && typeof collector.context.close === "function") {
    try {
      await Promise.race([
        collector.context.close(),
        new Promise((r) => setTimeout(r, 1500)),
      ]);
    } catch {}
    collector.context = null;
    collector.page = null;
    collector.headless = true;
    collector.executablePath = null;
    collector.dataDir = null;
  }
  collector.closing = false;
}

function checkpointAndCloseDb() {
  const db = globalThis.__newMeetDb;
  if (!db) return;
  try {
    if (typeof db.exec === "function") {
      db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
    }
  } catch (err) {
    console.error("[sidecar] WAL checkpoint warning:", err);
  }
  try {
    if (typeof db.close === "function") {
      db.close();
    }
  } catch {}
  globalThis.__newMeetDb = undefined;
}

async function main() {
  const dataDirRaw = (process.env.NEWMEET_DATA_DIR || "").trim();
  if (!dataDirRaw) {
    throw new Error("NEWMEET_DATA_DIR is required for desktop sidecar");
  }
  const dataDir = path.resolve(dataDirRaw);
  fs.mkdirSync(dataDir, { recursive: true });
  process.env.NEWMEET_DATA_DIR = dataDir;

  const envFileRaw = (process.env.NEWMEET_ENV_FILE || "").trim();
  const envFilePath = envFileRaw
    ? path.resolve(envFileRaw)
    : path.join(dataDir, "config.env");
  process.env.NEWMEET_ENV_FILE = envFilePath;
  process.env.NEWMEET_DESKTOP_MODE = "1";

  const desktopToken = (process.env.NEWMEET_DESKTOP_TOKEN || "").trim();
  const initialBootstrapNonce = (process.env.NEWMEET_BOOTSTRAP_NONCE || "").trim();
  delete process.env.NEWMEET_DESKTOP_TOKEN;
  delete process.env.NEWMEET_BOOTSTRAP_NONCE;
  if (!desktopToken || !initialBootstrapNonce) {
    throw new Error(
      "NEWMEET_DESKTOP_TOKEN and NEWMEET_BOOTSTRAP_NONCE are required"
    );
  }

  // Load persisted user settings (API keys, model overrides, browser path) before Next.js boots
  loadConfigEnv(envFilePath, dataDir);

  // Strip wrapper-only secrets from child env after capturing in closure
  const sessionToken = crypto.randomBytes(32).toString("hex");
  const bootstrapNonces = new Map();
  bootstrapNonces.set(initialBootstrapNonce, {
    next: "/",
    expiresAt: Date.now() + BOOTSTRAP_TTL_MS,
  });

  function pruneExpiredBootstrapNonces(now = Date.now()) {
    for (const [key, entry] of bootstrapNonces.entries()) {
      if (!entry || entry.expiresAt < now) {
        bootstrapNonces.delete(key);
      }
    }
  }

  function consumeBootstrapNonce(rawNonce) {
    const now = Date.now();
    pruneExpiredBootstrapNonces(now);
    if (typeof rawNonce !== "string" || rawNonce.length === 0) {
      return null;
    }
    let matchedKey = null;
    let matchedEntry = null;
    // Scan all entries without short-circuiting so comparisons stay constant-time across keys
    for (const [key, entry] of bootstrapNonces.entries()) {
      if (timingSafeEqualStr(rawNonce, key)) {
        matchedKey = key;
        matchedEntry = entry;
      }
    }
    if (!matchedKey || !matchedEntry) {
      return null;
    }
    // Single-use nonce: invalidate immediately upon first valid exchange
    bootstrapNonces.delete(matchedKey);
    if (!ALLOWED_BOOTSTRAP_NEXT_PATHS.has(matchedEntry.next)) {
      return "/";
    }
    return matchedEntry.next;
  }

  const nextConfig = loadStandaloneNextConfig();
  process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(nextConfig);

  let requestHandler = null;
  let upgradeHandler = null;
  let nextServer = null;
  let boundPort = 0;
  let shuttingDown = false;

  function hasValidDesktopToken(req) {
    const rawHeader = req.headers[TOKEN_HEADER_NAME];
    const token = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    return typeof token === "string" && timingSafeEqualStr(token, desktopToken);
  }

  function hasValidSessionCookie(req) {
    const cookies = parseCookies(req.headers.cookie);
    const val = cookies.get(SESSION_COOKIE_NAME);
    return typeof val === "string" && timingSafeEqualStr(val, sessionToken);
  }

  function isAuthenticatedRequest(req) {
    return hasValidSessionCookie(req) || hasValidDesktopToken(req);
  }

  async function gracefulShutdown(reason) {
    if (shuttingDown) return;
    shuttingDown = true;

    const forceTimer = setTimeout(() => {
      process.exit(0);
    }, 3500);
    if (typeof forceTimer.unref === "function") forceTimer.unref();

    try {
      await Promise.race([
        new Promise((resolve) => {
          server.close(() => resolve());
          if (typeof server.closeIdleConnections === "function") {
            server.closeIdleConnections();
          }
        }),
        new Promise((resolve) => setTimeout(resolve, 1000)),
      ]);
      if (typeof server.closeAllConnections === "function") {
        server.closeAllConnections();
      }
    } catch {}

    try {
      await closeSocialBrowserSafely();
    } catch {}

    try {
      checkpointAndCloseDb();
    } catch {}

    try {
      if (nextServer && typeof nextServer.close === "function") {
        await nextServer.close();
      }
    } catch {}

    if (reason) {
      // keep silent on stdout
    }
    process.exit(0);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const rawUrl = req.url || "/";
      let parsedUrl;
      try {
        parsedUrl = new URL(rawUrl, `http://127.0.0.1:${boundPort || 80}`);
      } catch {
        sendUnauthorized(res);
        return;
      }

      const pathname = parsedUrl.pathname;
      const method = (req.method || "GET").toUpperCase();

      if (pathname === "/__nm_internal/health" && method === "GET") {
        if (!hasValidDesktopToken(req)) {
          sendUnauthorized(res);
          return;
        }
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname === "/__nm_internal/shutdown" && method === "POST") {
        if (!hasValidDesktopToken(req)) {
          sendUnauthorized(res);
          return;
        }
        sendJson(res, 200, { ok: true });
        setImmediate(() => {
          void gracefulShutdown("http_shutdown");
        });
        return;
      }

      if (pathname === "/__nm_internal/issue-bootstrap") {
        if (!hasValidDesktopToken(req)) {
          sendJson(res, 403, { error: "Forbidden" });
          return;
        }
        if (method !== "POST") {
          sendJson(res, 405, { error: "Method Not Allowed" });
          return;
        }
        if (shuttingDown) {
          sendJson(res, 503, { error: "Server is shutting down" });
          return;
        }
        let body;
        try {
          body = await readJsonBodyWithLimit(req, MAX_INTERNAL_JSON_BYTES);
        } catch (err) {
          const status =
            err && typeof err.statusCode === "number" ? err.statusCode : 400;
          sendJson(res, status, { error: err?.message || "Invalid JSON" });
          return;
        }
        const nextPath = body && typeof body.next === "string" ? body.next : "";
        if (!ALLOWED_BOOTSTRAP_NEXT_PATHS.has(nextPath)) {
          sendJson(res, 400, { error: "Invalid bootstrap next path" });
          return;
        }
        const now = Date.now();
        pruneExpiredBootstrapNonces(now);
        while (bootstrapNonces.size >= MAX_BOOTSTRAP_NONCES) {
          const oldestKey = bootstrapNonces.keys().next().value;
          if (oldestKey === undefined) break;
          bootstrapNonces.delete(oldestKey);
        }
        const issuedNonce = crypto.randomBytes(24).toString("hex");
        const expiresAt = now + ISSUED_BOOTSTRAP_TTL_MS;
        bootstrapNonces.set(issuedNonce, { next: nextPath, expiresAt });
        sendJson(res, 200, {
          nonce: issuedNonce,
          url: `http://127.0.0.1:${boundPort}/__nm_internal/bootstrap?nonce=${encodeURIComponent(issuedNonce)}`,
          expiresAt,
        });
        return;
      }

      if (pathname === "/__nm_internal/bootstrap" && method === "GET") {
        const nonce = parsedUrl.searchParams.get("nonce") || "";
        const nextPath = consumeBootstrapNonce(nonce);
        if (!nextPath) {
          sendUnauthorized(res);
          return;
        }
        const isTransparentPetPage =
          nextPath === "/desktop-pet/orb" || nextPath === "/desktop-pet/panel";
        const styleCss = isTransparentPetPage
          ? "html,body{margin:0;height:100%;background:transparent}"
          : "html,body{margin:0;height:100%;background:#faf8f5}@media(prefers-color-scheme:dark){html,body{background:#161412}}";
        const metaColorScheme = isTransparentPetPage
          ? ""
          : '<meta name="color-scheme" content="light dark">';
        // Return 200 HTML instead of 302 so WebView persists the HttpOnly
        // cookie before issuing a true same-origin navigation to nextPath.
        const html =
          `<!doctype html><html><head><meta charset="utf-8">${metaColorScheme}<title>SeeCue</title><style>${styleCss}</style><noscript><meta http-equiv="refresh" content="0;url=${nextPath}"></noscript></head><body><script>window.location.replace(${JSON.stringify(nextPath)});</script></body></html>`;
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Set-Cookie": `${SESSION_COOKIE_NAME}=${sessionToken}; HttpOnly; SameSite=Lax; Path=/`,
          "Cache-Control": "no-store",
          "Content-Length": Buffer.byteLength(html),
        });
        res.end(html);
        return;
      }

      if (shuttingDown) {
        sendJson(res, 503, { error: "Server is shutting down" });
        return;
      }

      if (!isAuthenticatedRequest(req)) {
        sendUnauthorized(res);
        return;
      }

      if (!requestHandler) {
        sendJson(res, 503, { error: "Server is still starting" });
        return;
      }

      await requestHandler(req, res);
    } catch (err) {
      console.error("[sidecar] Request error:", err);
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("Internal Server Error");
      } else {
        res.end();
      }
    }
  });

  server.on("upgrade", async (req, socket, head) => {
    try {
      if (!isAuthenticatedRequest(req) || !upgradeHandler) {
        socket.destroy();
        return;
      }
      await upgradeHandler(req, socket, head);
    } catch {
      socket.destroy();
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  if (!addr || typeof addr !== "object" || typeof addr.port !== "number") {
    throw new Error("Failed to determine bound ephemeral port");
  }
  boundPort = addr.port;
  process.env.PORT = String(boundPort);
  process.env.HOSTNAME = "127.0.0.1";
  process.env.__NEXT_PRIVATE_ORIGIN = `http://127.0.0.1:${boundPort}`;

  require("next");
  const { getRequestHandlers } = require("next/dist/server/lib/start-server");

  const initResult = await getRequestHandlers({
    dir: SERVER_DIR,
    port: boundPort,
    isDev: false,
    server,
    hostname: "127.0.0.1",
    minimalMode: false,
    quiet: true,
  });

  requestHandler = initResult.requestHandler;
  upgradeHandler = initResult.upgradeHandler;
  nextServer = initResult.server;

  process.stdin.resume();
  process.stdin.on("end", () => {
    void gracefulShutdown("stdin_end");
  });
  process.on("SIGINT", () => {
    void gracefulShutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void gracefulShutdown("SIGTERM");
  });

  // Print exactly one clean JSON ready line to stdout for the Tauri host
  process.stdout.write(
    JSON.stringify({ event: "ready", port: boundPort, pid: process.pid }) + "\n"
  );
}

main().catch((err) => {
  console.error("[sidecar] Fatal startup error:", err && err.stack ? err.stack : err);
  process.exit(1);
});
