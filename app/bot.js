"use strict";

const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");
const { chromium } = require("playwright-core");

const APP_DIR = __dirname;
const PROFILE_DIR = path.join(APP_DIR, "profile");
const LOGS_DIR = path.join(APP_DIR, "logs");
const DEBUG_DIR = path.join(LOGS_DIR, "debug");
const CONFIG_PATH = path.join(APP_DIR, "config.json");
const STATE_PATH = path.join(LOGS_DIR, "state.json");
const LOG_PATH = path.join(LOGS_DIR, "run.log");
const ENGINE_PATH = path.join(APP_DIR, "engine.js");
const UI_PATH = path.join(APP_DIR, "ui.html");
const UI_PORT = 18899;
const GAME_URL = "https://emberworld.net/";

for (const d of [PROFILE_DIR, LOGS_DIR, DEBUG_DIR]) {
  fs.mkdirSync(d, { recursive: true });
}

const DEFAULT_CFG = {
  mode: "push",
  difficulty: "normal",
  minFatigue: 20,
  autoMail: true,
  autoParty4: true,
  autoPrepare: true,
  prepareEveryRuns: 3,
  autoSalvage: true,
  salvageThreshold: 240,
  autoRecover: true,
  beep: true,
  maxRunMinutes: 25,
  marketOn: false,
  marketPollSec: 15,
  tradeRules: [],
};

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      return Object.assign({}, DEFAULT_CFG, JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")));
    }
  } catch (e) { }
  return Object.assign({}, DEFAULT_CFG);
}
function saveConfig() {
  try { fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2), "utf8"); } catch (e) { }
}
const cfg = loadConfig();

const runtime = {
  ver: "2.1.0",
  running: false,
  fsm: "BOOT",
  status: "正在启动浏览器…",
  alertLevel: "normal",
  beepSeq: 0,
  beepReason: "",
  runCount: 0,
  winCount: 0,
  failCount: 0,
  lastRoom: "",
  dungeonStartAt: 0,
  enteringUntil: 0,
  captchaClosedAt: 0,
  captchaAlerted: false,
  resultSeenAt: 0,
  resultCapturedOnce: false,
  resultUnknownDumped: false,
  lastClickAt: 0,
  lastMailCheckAt: 0,
  partyCheckedOnce: false,
  lastPrepareRun: -99,
  wantManualPrepare: false,
  recoverTries: 0,
  lastRecoverAt: 0,
  activeDungeonId: "",
  activeStageName: "",
  failedStages: {},
  levelGatedStages: {},
  partyWarned: false,
  milestoneNotified: {},
  snap: null,
  logs: [],
  lastErr: "",
  marketBusy: false,
  lastMarketPollAt: 0,
  marketData: {
    updatedAt: "",
    copper: null,
    goldBalance: null,
    poolCount: 0,
    goldPool: null,
    poolsById: {},
    topPools: [],
    snipeHits: [],
    tradeCount: 0,
    lastStatus: "未开启市场监控",
  },
  seenSnipeIds: {},
  ruleCooldowns: {},
};

function nowStr() {
  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function shortTs() {
  const d = new Date();
  const pad = n => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function log(msg, level = "INFO") {
  const line = `[${nowStr()}] [${level}] ${msg}`;
  try { fs.appendFileSync(LOG_PATH, line + "\n", "utf8"); } catch (e) { }
  runtime.logs.push(`[${shortTs()}] ${msg}`);
  if (runtime.logs.length > 80) runtime.logs.shift();
  console.log(line);
}
function triggerBeep(reason) {
  runtime.beepSeq++;
  runtime.beepReason = reason;
}
function writeStateFile() {
  try {
    fs.writeFileSync(STATE_PATH, JSON.stringify({
      updatedAt: nowStr(),
      ver: runtime.ver,
      running: runtime.running,
      fsm: runtime.fsm,
      status: runtime.status,
      alertLevel: runtime.alertLevel,
      runCount: runtime.runCount,
      winCount: runtime.winCount,
      failCount: runtime.failCount,
      activeDungeonId: runtime.activeDungeonId,
      activeStageName: runtime.activeStageName,
      failedStages: runtime.failedStages,
      cfg,
      snap: runtime.snap,
      lastErr: runtime.lastErr,
      recentLogs: runtime.logs.slice(-20),
    }, null, 2), "utf8");
  } catch (e) { }
}

// 热重载引擎（改 engine.js 后 0.3s 自动无缝生效，绝不关浏览器、不掉登录！）
let engine = require(ENGINE_PATH);
runtime.ver = engine.VER || runtime.ver;
let reloadTimer = null;
function reloadEngine() {
  try {
    delete require.cache[require.resolve(ENGINE_PATH)];
    const next = require(ENGINE_PATH);
    if (next && typeof next.stepFSM === "function") {
      engine = next;
      runtime.ver = engine.VER || runtime.ver;
      log(`🔥 热更新成功！已无缝加载 engine.js v${runtime.ver}（无需重启浏览器）`);
    }
  } catch (e) {
    log(`⚠ 热更新失败（已保留旧版继续运行）：${e.message}`, "ERROR");
  }
}
try {
  fs.watch(ENGINE_PATH, () => {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(reloadEngine, 300);
  });
} catch (e) { }

function getUiMtime() {
  try { return Math.floor(fs.statSync(UI_PATH).mtimeMs); } catch (e) { return 0; }
}

function findBrowserExe() {
  const cands = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    path.join(process.env.LOCALAPPDATA || "", "Google\\Chrome\\Application\\chrome.exe"),
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  for (const p of cands) if (p && fs.existsSync(p)) return p;
  return null;
}

let context = null;
let page = null;

function getCtx() {
  return { page, cfg, runtime, log, saveConfig, triggerBeep, writeStateFile, DEFAULT_CFG, LOGS_DIR, DEBUG_DIR };
}

function startControlServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${UI_PORT}`);
    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(fs.readFileSync(UI_PATH, "utf8"));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/state") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      res.end(JSON.stringify({
        ver: runtime.ver,
        uiMtime: getUiMtime(),
        running: runtime.running,
        fsm: runtime.fsm,
        status: runtime.status,
        alertLevel: runtime.alertLevel,
        beepSeq: runtime.beepSeq,
        beepReason: runtime.beepReason,
        runCount: runtime.runCount,
        winCount: runtime.winCount,
        failCount: runtime.failCount,
        activeDungeonId: runtime.activeDungeonId,
        activeStageName: runtime.activeStageName,
        failedStages: runtime.failedStages,
        cfg,
        marketData: runtime.marketData,
        snap: runtime.snap ? {
          playing: runtime.snap.playing,
          room: runtime.snap.room,
          fatigue: runtime.snap.fatigue,
          fatigueMax: runtime.snap.fatigueMax,
          energy: runtime.snap.energy,
          heroLvs: runtime.snap.heroLvs,
          captchaOpen: runtime.snap.captchaOpen,
          mailUnread: runtime.snap.mailUnread,
        } : null,
        logs: runtime.logs.slice(-40),
      }));
      return;
    }
    if (req.method === "POST") {
      let raw = "";
      req.on("data", c => { raw += c; });
      req.on("end", async () => {
        let body = {};
        try { body = raw ? JSON.parse(raw) : {}; } catch (e) { }
        try {
          await engine.handleApi(getCtx(), url.pathname, body);
        } catch (e) {
          log("⚠ API 处理异常：" + e.message, "ERROR");
        }
        res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ ok: true }));
      });
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });

  server.listen(UI_PORT, "127.0.0.1", () => {
    log(`🖥 本地热更新控制台已启动：http://127.0.0.1:${UI_PORT}`);
  });
}

async function main() {
  const exe = findBrowserExe();
  if (!exe) {
    console.error("未在本机找到 Chrome 或 Edge！");
    process.exit(1);
  }
  log(`🚀 余烬世界桌面助手 v${runtime.ver}（已开启代码/界面双热更新）启动`);
  startControlServer();

  try {
    spawn(exe, [
      `--app=http://127.0.0.1:${UI_PORT}`,
      "--window-size=410,780",
      "--window-position=1080,50",
    ], { detached: true, stdio: "ignore" }).unref();
  } catch (e) { }

  context = await chromium.launchPersistentContext(PROFILE_DIR, {
    executablePath: exe,
    headless: false,
    viewport: null,
    args: [
      "--window-size=1060,780",
      "--window-position=10,50",
      "--disable-blink-features=AutomationControlled",
    ],
  });

  page = context.pages()[0] || await context.newPage();
  page.on("crash", () => { log("⚠ 游戏页面发生崩溃", "ERROR"); });
  page.on("pageerror", err => { log("⚠ 页面脚本报错: " + String(err.message || err).slice(0, 120), "WARN"); });

  log(`🌐 打开游戏：${GAME_URL}`);
  await page.goto(GAME_URL, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(e => {
    log("⚠ 首次打开超时，将自动重试：" + e.message, "WARN");
  });

  setInterval(() => { engine.stepFSM(getCtx()); }, 1200);
  setInterval(() => { engine.pollMarketData(getCtx()); }, 3000);

  context.on("close", () => {
    log("🛑 游戏窗口已关闭，助手退出");
    process.exit(0);
  });
}

main().catch(err => {
  console.error("启动失败:", err);
  process.exit(1);
});
