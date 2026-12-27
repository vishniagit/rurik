// Рюрик web server: Next.js behind a small gate that knows the visitor's real address and applies «Сеть и доступ».
import { createPortalGate } from "./src/server/director/portal-gate.mjs";
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { isIP } from "node:net";
import next from "next";
import postgres from "postgres";
import { isAllowed, isLoopback, normalizeIp } from "./src/lib/network-access.mjs";

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "0.0.0.0";
const app = next({ dev: false, port });
const handle = app.getRequestHandler();
await app.prepare(); // also loads .env

// CompDeb runs this server directly, without the Windows Compose defaults.
// Keep explicit server settings and the isolated Playwright provider intact.
if (process.env.RYURIK_E2E !== "1") {
  process.env.RURIK_LOCAL_LLM ??= "1";
}

const sql = globalThis.pg ?? postgres(process.env.DATABASE_URL, { max: 1, idle_timeout: 30, connect_timeout: 5 });
/** Until the database has answered once, only local networks get in. */
let policy = { mode: "local", allow: [] };
let readAt = 0;
let reading = null;

async function currentPolicy() {
  if (Date.now() - readAt < 3000) return policy;
  reading ??= sql`select value from app_setting where key = 'network'`
    .then(([row]) => {
      const v = row?.value ?? {};
      policy = { mode: ["any", "local", "list"].includes(v.mode) ? v.mode : "any", allow: Array.isArray(v.allow) ? v.allow : [] };
      readAt = Date.now();
    })
    .catch((e) => {
      console.error("network policy: keeping the previous one —", e.message);
      readAt = Date.now();
    })
    .finally(() => { reading = null; });
  // A database that does not answer must not hold every visitor: after 2 s the last known rule applies.
  const timedOut = await Promise.race([reading.then(() => false), new Promise((r) => setTimeout(() => r(true), 2000).unref())]);
  if (timedOut) {
    console.error("network policy: the database did not answer in 2 s — keeping the previous rule");
    reading = null;
    readAt = Date.now();
  }
  return policy;
}

/** Journal only what helps when «the site is loading forever»: slow, failed and dropped requests. */
function logRequest(req, res, client) {
  const start = Date.now();
  const path = (req.url ?? "").split("?")[0].slice(0, 200);
  let finished = false;
  res.on("finish", () => {
    finished = true;
    const ms = Date.now() - start;
    if (ms > 3000 || res.statusCode >= 500) console.log(`[http] ${req.method} ${path} ${res.statusCode} ${ms}ms from ${client}`);
  });
  res.on("close", () => {
    const ms = Date.now() - start;
    if (!finished && ms > 3000) console.log(`[http] ${req.method} ${path} dropped after ${ms}ms from ${client}`);
  });
}

/** The address to judge and to log. Only a proxy on this computer (Caddy) may name someone else. */
function visitor(req) {
  const socket = normalizeIp(req.socket.remoteAddress ?? "");
  let client = socket;
  if (isLoopback(socket)) {
    const forwarded = normalizeIp(String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1) ?? "");
    if (isIP(forwarded)) client = forwarded;
  } else {
    delete req.headers["x-forwarded-host"];
    delete req.headers["x-forwarded-proto"];
  }
  req.headers["x-forwarded-for"] = client;
  delete req.headers["x-real-ip"];
  return client;
}

/**
 * Pages opened before a deploy still ask for the previous build's script chunks. The deploy keeps that build in the
 * other slot (PREV_DIST_DIR): if the current build has no such file, it is served from there — otherwise the old page
 * fails with «This page couldn't load» the moment it opens a dialog.
 */
const distDir = process.env.NEXT_DIST_DIR || ".next";
const prevDir = process.env.PREV_DIST_DIR || "";
const TYPES = { ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".map": "application/json", ".json": "application/json", ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".txt": "text/plain; charset=utf-8" };
function previousStatic(req, res) {
  if (!prevDir || prevDir === distDir || req.method !== "GET" || !req.url?.startsWith("/_next/static/")) return false;
  let rel;
  try { rel = normalize(decodeURIComponent(req.url.split("?")[0].slice("/_next/static/".length))); } catch { return false; }
  if (rel.startsWith("..") || rel.includes("\0")) return false;
  const exists = (path) => { try { return statSync(path).isFile(); } catch { return false; } };
  if (exists(join(distDir, "static", rel))) return false;
  const old = join(prevDir, "static", rel);
  if (!exists(old)) return false;
  res.writeHead(200, { "content-type": TYPES[extname(old)] ?? "application/octet-stream", "cache-control": "public, max-age=31536000, immutable" });
  createReadStream(old).pipe(res);
  return true;
}

const permitRequest = createPortalGate(distDir);
const server = createServer((req, res) => {
  if (!permitRequest(req,res)) return;
  const client = visitor(req);
  logRequest(req, res, client);
  currentPolicy()
    .then((p) => {
      if (isAllowed(client, p)) return previousStatic(req, res) || handle(req, res);
      res.writeHead(403, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(`<!doctype html><meta charset="utf-8"><title>Доступ закрыт</title><body style="font-family:system-ui;padding:2rem"><h1>Доступ закрыт</h1><p>С адреса ${client} Рюрик не открывается. Разрешить его может администратор: Настройки → Сеть и доступ.</p>`);
    })
    .catch((e) => {
      console.error(e);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
});

server.listen(port, host, () => console.log(`Рюрик: http://${host}:${port}`));
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    server.close();
    setTimeout(() => process.exit(0), 300);
  });
}
