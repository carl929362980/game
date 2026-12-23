"use strict";

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const VER = "2.83.2";
// S1 正式服开服时间：2026-12-17 20:00:00 (+08:00)；开服前 5 小时(15:00)进入「只卖不买防砸手清仓期」
const S1_LAUNCH_MS = Date.parse("2026-12-17T20:00:00+08:00");
const S1_LIQUIDATE_MS = S1_LAUNCH_MS - 5 * 3600 * 1000;
const S1_ENERGY_NOCAP_END_MS = S1_LAUNCH_MS + 7 * 24 * 3600 * 1000; // S1 前 7 天电路能量持有无上限窗口（至 12-24 20:00）

function sendWinDesktopAlert(title, message, opts = {}) {
  try {
    if (process.platform !== "win32") return;
    const hr = new Date().getHours();
    const min = new Date().getMinutes();
    const isNightQuiet = (hr === 23 && min >= 30) || hr < 7 || (hr === 7 && min < 30);
    const playSound = (opts.sound !== false) && !isNightQuiet;
    const durationMs = Math.max(5000, Math.min(30000, Number(opts.durationMs) || 18000));
    const safeTitle = String(title || "余烬助手提醒").replace(/'/g, "''");
    const safeMsg = String(message || "").replace(/'/g, "''");

    const ps = [
      "Add-Type -AssemblyName System.Windows.Forms",
      "Add-Type -AssemblyName System.Drawing",
      playSound
        ? "try { [Console]::Beep(880, 160); Start-Sleep -Milliseconds 100; [Console]::Beep(1175, 160); Start-Sleep -Milliseconds 100; [Console]::Beep(1397, 260) } catch {}"
        : "",
      "$form = New-Object System.Windows.Forms.Form",
      "$form.FormBorderStyle = 'None'",
      "$form.StartPosition = 'Manual'",
      "$form.TopMost = $true",
      "$form.ShowInTaskbar = $false",
      "$form.Size = New-Object System.Drawing.Size(380, 138)",
      "$form.BackColor = [System.Drawing.Color]::FromArgb(30, 18, 22)",
      "$wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea",
      "$form.Location = New-Object System.Drawing.Point(($wa.Right - 398), ($wa.Bottom - 156))",
      "$border = New-Object System.Windows.Forms.Panel",
      "$border.Dock = 'Fill'",
      "$border.Padding = New-Object System.Windows.Forms.Padding(3)",
      "$border.BackColor = [System.Drawing.Color]::FromArgb(235, 155, 52)",
      "$inner = New-Object System.Windows.Forms.Panel",
      "$inner.Dock = 'Fill'",
      "$inner.BackColor = [System.Drawing.Color]::FromArgb(34, 20, 24)",
      "$inner.Padding = New-Object System.Windows.Forms.Padding(14, 10, 14, 10)",
      "$lblTitle = New-Object System.Windows.Forms.Label",
      "$lblTitle.Text = '" + safeTitle + "'",
      "$lblTitle.ForeColor = [System.Drawing.Color]::FromArgb(255, 214, 102)",
      "$lblTitle.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 12, [System.Drawing.FontStyle]::Bold)",
      "$lblTitle.Location = New-Object System.Drawing.Point(14, 12)",
      "$lblTitle.Size = New-Object System.Drawing.Size(315, 28)",
      "$btnClose = New-Object System.Windows.Forms.Button",
      "$btnClose.Text = '×'",
      "$btnClose.FlatStyle = 'Flat'",
      "$btnClose.FlatAppearance.BorderSize = 0",
      "$btnClose.ForeColor = [System.Drawing.Color]::FromArgb(220, 200, 180)",
      "$btnClose.BackColor = [System.Drawing.Color]::FromArgb(60, 32, 36)",
      "$btnClose.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 11, [System.Drawing.FontStyle]::Bold)",
      "$btnClose.Location = New-Object System.Drawing.Point(334, 10)",
      "$btnClose.Size = New-Object System.Drawing.Size(28, 26)",
      "$btnClose.Add_Click({ $form.Close() })",
      "$lblBody = New-Object System.Windows.Forms.Label",
      "$lblBody.Text = '" + safeMsg + "'",
      "$lblBody.ForeColor = [System.Drawing.Color]::FromArgb(245, 238, 228)",
      "$lblBody.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 9.5)",
      "$lblBody.Location = New-Object System.Drawing.Point(14, 46)",
      "$lblBody.Size = New-Object System.Drawing.Size(346, 56)",
      "$lblHint = New-Object System.Windows.Forms.Label",
      "$lblHint.Text = '点击卡片关闭 · 18 秒后自动收起'",
      "$lblHint.ForeColor = [System.Drawing.Color]::FromArgb(180, 155, 130)",
      "$lblHint.Font = New-Object System.Drawing.Font('Microsoft YaHei UI', 8)",
      "$lblHint.Location = New-Object System.Drawing.Point(14, 106)",
      "$lblHint.Size = New-Object System.Drawing.Size(346, 18)",
      "$closeHandler = { $form.Close() }",
      "$inner.Add_Click($closeHandler); $lblTitle.Add_Click($closeHandler); $lblBody.Add_Click($closeHandler); $lblHint.Add_Click($closeHandler)",
      "$inner.Controls.AddRange(@($lblTitle, $btnClose, $lblBody, $lblHint))",
      "$border.Controls.Add($inner)",
      "$form.Controls.Add($border)",
      "$timer = New-Object System.Windows.Forms.Timer",
      "$timer.Interval = " + durationMs,
      "$timer.Add_Tick({ $timer.Stop(); $form.Close() })",
      "$form.Add_Shown({ $timer.Start() })",
      "[void]$form.ShowDialog()",
      "$timer.Dispose(); $form.Dispose()"
    ].filter(Boolean).join("\r\n");

    const b64 = Buffer.from(ps, "utf16le").toString("base64");
    const child = spawn("powershell.exe", ["-NoProfile", "-WindowStyle", "Hidden", "-STA", "-EncodedCommand", b64], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    });
    child.unref();
  } catch (e) { }
}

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

function matchPool(pools, query) {
  if (!Array.isArray(pools) || !query) return null;
  const q = String(query).trim().toLowerCase();
  return pools.find(p => String(p.id || "").toLowerCase() === q)
    || pools.find(p => String(p.name || p.label || "").toLowerCase() === q)
    || pools.find(p => String(p.id || "").toLowerCase().includes(q) || String(p.name || p.label || "").toLowerCase().includes(q))
    || null;
}

function pruneDebugDir(DEBUG_DIR, keepFiles = 60) {
  try {
    if (!DEBUG_DIR || !fs.existsSync(DEBUG_DIR)) return 0;
    const files = fs.readdirSync(DEBUG_DIR)
      .map(name => {
        const full = path.join(DEBUG_DIR, name);
        try { return { full, mtime: fs.statSync(full).mtimeMs }; } catch (e) { return null; }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtime - a.mtime);
    let removed = 0;
    for (let i = keepFiles; i < files.length; i++) {
      try { fs.unlinkSync(files[i].full); removed++; } catch (e) { }
    }
    return removed;
  } catch (e) { return 0; }
}

async function captureDebug(ctx, tag, selector) {
  const { page, DEBUG_DIR, log } = ctx;
  if (!page || page.isClosed()) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const base = `${tag}_${stamp}`;
  const shotPath = path.join(DEBUG_DIR, `${base}.png`);
  const htmlPath = path.join(DEBUG_DIR, `${base}.html`);
  try {
    await page.screenshot({ path: shotPath, fullPage: false }).catch(() => { });
    const html = await page.evaluate((sel) => {
      if (sel) {
        const el = document.querySelector(sel);
        if (el) return el.outerHTML;
      }
      const modals = Array.from(document.querySelectorAll('[role="dialog"], .modal, #result-modal, .ew-human-check'))
        .filter(el => !el.hidden)
        .map(el => el.outerHTML)
        .join("\n<!-- MODAL_SPLIT -->\n");
      return modals || (document.body ? document.body.innerHTML.slice(0, 20000) : "");
    }, selector || "").catch(() => "");
    if (html) fs.writeFileSync(htmlPath, html, "utf8");
    pruneDebugDir(DEBUG_DIR, 60);
    log(`📸 已自动抓拍排障文件：logs/debug/${base}.png & .html`);
    return { shotPath, htmlPath };
  } catch (e) {
    return null;
  }
}

async function readPageSnapshot(page) {
  if (!page || page.isClosed()) return { closed: true };
  return await page.evaluate(() => {
    const isVis = (el) => {
      if (!el || el.hidden) return false;
      const st = window.getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || st.opacity === "0") return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };

    const body = document.body;
    const playing = !!(body && body.classList.contains("playing"));
    const room = (body && body.dataset && body.dataset.room != null) ? String(body.dataset.room) : "";
    const inTown = playing && room === "0";
    const inDungeon = playing && room !== "" && room !== "0";
    const mailUnread = !!(body && body.classList.contains("ew-mail-unread"));

    const humanEl = document.querySelector(".ew-human-check:not([hidden])");
    const captchaOpen = !!(humanEl && isVis(humanEl));
    const captchaStage = captchaOpen ? (humanEl.getAttribute("data-stage") || "active") : "";

    const resultEl = document.querySelector("#result-modal:not([hidden])");
    const resultOpen = !!(resultEl && isVis(resultEl));
    let resultText = "";
    let resultButtons = [];
    if (resultOpen) {
      resultText = (resultEl.innerText || "").slice(0, 600);
      resultButtons = Array.from(resultEl.querySelectorAll("button"))
        .filter(b => isVis(b))
        .map((b, idx) => ({
          idx,
          text: (b.textContent || "").trim(),
          disabled: !!b.disabled,
          cls: b.className || "",
          id: b.id || "",
        }));
    }

    const mapModal = document.querySelector(".regional-map-modal");
    const mapOpen = !!(mapModal && isVis(mapModal));
    const atlasModal = document.querySelector("section.world-atlas-dialog, #world-atlas-modal:not([hidden])");
    const atlasOpen = !!(atlasModal && isVis(atlasModal));
    let unlockedStages = [];
    let selectedDungeonId = "";
    let selectedStageName = "";
    let currentDiff = "";
    let startBtnInfo = null;
    let lastNodeCleared = false;

    if (mapOpen) {
      const nodes = Array.from(document.querySelectorAll("#map-cards button.regional-node"));
      for (const n of nodes) {
        const id = n.getAttribute("data-dungeon") || "";
        const rawTxt = (n.getAttribute("aria-label") || n.textContent || "");
        const name = rawTxt.replace(/·.*$/, "").trim();
        const unlocked = n.classList.contains("unlocked") && !n.disabled;
        const selected = n.classList.contains("selected") || n.getAttribute("aria-pressed") === "true";
        const cleared = n.classList.contains("cleared") || n.classList.contains("completed") || /✓|已通关/.test(rawTxt);
        if (unlocked && id) unlockedStages.push({ id, name, selected, cleared });
        if (selected) { selectedDungeonId = id; selectedStageName = name; }
      }
      if (nodes.length > 0 && unlockedStages.length === nodes.length) {
        lastNodeCleared = !!unlockedStages[unlockedStages.length - 1].cleared;
      }
      const diffSel = document.querySelector('#v457-preparation select[data-v457-difficulty="true"]');
      if (diffSel) currentDiff = diffSel.value || "";
      const sb = document.querySelector("#dungeon-side, #dungeon-enter");
      if (sb && isVis(sb)) {
        startBtnInfo = { text: (sb.textContent || "").trim(), disabled: !!sb.disabled };
      }
    }

    let fatigue = null, fatigueMax = null, energy = null;
    const fEl = document.querySelector("#live-dungeon-fatigue");
    if (fEl) {
      const m = (fEl.textContent || "").match(/(\d+)\s*\/\s*(\d+)/);
      if (m) { fatigue = parseInt(m[1], 10); fatigueMax = parseInt(m[2], 10); }
    }
    const eEl = document.querySelector("#live-performance .circuit-energy");
    if (eEl) {
      const m = (eEl.textContent || "").match(/(\d+)/);
      if (m) energy = parseInt(m[1], 10);
    }

    const heroLvs = [];
    const heroHpPcts = [];
    const heroMpPcts = [];
    // v2.40.0 兼容读取左下角主控角色 + 左上角 3 名同行队友（去重元素，防漏读主控等级、血量与蓝量/能量）
    const hudSet = new Set();
    const hudNodes = [];
    for (const h of document.querySelectorAll(".player-card, .leader-card, #player-hud, #player-vitals, [id*='player-card'], [class*='player-status'], #party-vitals .party-health")) {
      if (!isVis(h) || hudSet.has(h)) continue;
      hudSet.add(h);
      hudNodes.push(h);
    }
    for (const h of hudNodes) {
      const lvEl = h.querySelector(".level, .lv, .hero-lv, [class*='level'], [class*='lv']");
      const src = lvEl ? (lvEl.textContent || "") : (h.innerText || "");
      const m = src.match(/Lv\.?\s*(\d{1,2})(?!\d)/i) || (h.innerText || "").match(/Lv\.?\s*(\d{1,2})(?!\d)/i);
      if (m) {
        const v = parseInt(m[1], 10);
        if (v >= 1 && v <= 99) heroLvs.push(v);
      }
      const txt = h.innerText || "";
      const hm = txt.match(/生命\s*(\d+)\s*\/\s*(\d+)|HP\s*(\d+)\s*\/\s*(\d+)/i);
      if (hm) {
        const curH = parseInt(hm[1] || hm[3] || "0", 10);
        const maxH = parseInt(hm[2] || hm[4] || "0", 10);
        if (maxH > 0) heroHpPcts.push(Math.round((curH / maxH) * 100));
      }
      const mm = txt.match(/(?:能量|法力|MP)\s*(\d+)\s*\/\s*(\d+)/i);
      if (mm) {
        const curM = parseInt(mm[1] || "0", 10);
        const maxM = parseInt(mm[2] || "0", 10);
        if (maxM > 0) heroMpPcts.push(Math.round((curM / maxM) * 100));
      }
    }
    // v2.61.1 只读按钮本体显示的数字堆叠数(b.textContent 去小数冷却与快捷键字母)，绝不误读 title/aria-label 里的「回复 103 生命 / 60 法力」！
    const parsePotSlot = (sel) => {
      const b = document.querySelector(sel);
      if (!b) return { present: false, empty: false, count: 0, ready: false };
      const empty = b.classList.contains("empty");
      const countEl = b.querySelector(".count, .stack, .qty, .ws-stack-count, small, b");
      const rawTxt = countEl ? (countEl.textContent || "") : (b.textContent || "");
      const cleaned = rawTxt.replace(/\d+\.\d+/g, " ").replace(/[RTYP×xX]/g, " ").trim();
      const cm = cleaned.match(/\b(\d{1,3})\b/);
      const count = empty ? 0 : (cm ? parseInt(cm[1], 10) : 1);
      const ready = !empty && !b.disabled && !b.classList.contains("cooling") && !b.classList.contains("cooldown");
      return { present: true, empty, count, ready };
    };
    const hpSlot = parsePotSlot("button.skill.heal");
    const enSlot = parsePotSlot("button.skill.energy-potion");
    // 兜底：若只读到 3 名同行队友、漏了左下角主控，从屏幕左下角区域补读主控 Lv.N
    if (heroLvs.length === 3) {
      const wh = window.innerHeight || 780;
      const ww = window.innerWidth || 1060;
      const candEls = Array.from(document.querySelectorAll("div, section, aside, span")).filter(el => {
        if (!isVis(el) || el.closest("#party-vitals") || el.closest('[role="dialog"]')) return false;
        const r = el.getBoundingClientRect();
        return r.left < ww * 0.35 && r.top > wh * 0.65 && r.width > 40 && r.width < 360 && r.height < 180;
      });
      for (const el of candEls) {
        const t = (el.innerText || "");
        if (/生命\s*\d+\s*\/\s*\d+/.test(t)) {
          const lm = t.match(/Lv\.?\s*(\d{1,2})(?!\d)/i);
          if (lm) {
            const v = parseInt(lm[1], 10);
            if (v >= 1 && v <= 99) { heroLvs.unshift(v); break; }
          }
        }
      }
    }

    // 城镇回城汇总弹窗 (.br-return-overlay：「胜利/失败 · 本次出征汇总」)
    const retEl = document.querySelector(".br-return-overlay");
    const returnSummaryOpen = !!(retEl && isVis(retEl));
    const returnSummaryTitle = returnSummaryOpen ? ((retEl.querySelector("#br-return-title")?.textContent || "").trim()) : "";

    // 背包容量不足警告弹窗（「了解风险，继续出征」/「先整理背包」）
    const bagFullBtn = Array.from(document.querySelectorAll("button")).find(b => isVis(b) && !b.disabled && /^了解风险，继续出征$/.test((b.textContent || "").trim()));
    const bagFullOpen = !!bagFullBtn;

    // 电路能量不足警告弹窗（「直接购买」/「手动 + 队友 AI 继续出征」）
    const energyLowBtn = Array.from(document.querySelectorAll("button")).find(b => isVis(b) && /^手动\s*\+\s*队友\s*AI\s*继续出征$|^直接购买$/.test((b.textContent || "").trim()));
    const energyLowOpen = !!energyLowBtn && /电路能量不足/.test((document.body && document.body.innerText) || "");

    // 困难副本「整备包不足」弹窗（「困难副本每场需要1个对应章节整备包，请先购买或到工坊合成」）
    const fullBodyTxt = (document.body && document.body.innerText) || "";
    const kitLowOpen = /整备包不足/.test(fullBodyTxt) && /对应章节整备包|工坊合成/.test(fullBodyTxt);
    const mapTitle = (document.querySelector("#map-title")?.textContent || "").trim();

    const bodyTxt = (body && body.innerText) ? body.innerText.slice(0, 1200) : "";
    const autoReconnecting = /正在自动重新连接|正在恢复服务器确认的进度/.test(bodyTxt);
    const disconnected = !autoReconnecting && /连接已断开|网络异常|正在维护|服务器维护|session expired/i.test(bodyTxt);

    return {
      closed: false,
      url: location.href,
      playing, room, inTown, inDungeon, mailUnread,
      captchaOpen, captchaStage,
      resultOpen, resultText, resultButtons,
      returnSummaryOpen, returnSummaryTitle, bagFullOpen, energyLowOpen, kitLowOpen, mapTitle,
      mapOpen, atlasOpen, unlockedStages, lastNodeCleared, selectedDungeonId, selectedStageName, currentDiff, startBtnInfo,
      fatigue, fatigueMax, energy, heroLvs, heroHpPcts, heroMpPcts,
      hudHpPotEmpty: hpSlot.empty, hudHpPotCount: hpSlot.count, hudHpPotReady: hpSlot.ready,
      hudEnPotEmpty: enSlot.empty, hudEnPotCount: enSlot.count, hudEnPotReady: enSlot.ready,
      disconnected, autoReconnecting,
    };
  });
}

async function closeMarketModalOnly(page) {
  try {
    await page.evaluate(() => {
      const dlgs = Array.from(document.querySelectorAll('[role="dialog"][aria-label="交易"], .exchange-modal, .cm-final-review'));
      for (const dlg of dlgs) {
        const btns = dlg.querySelectorAll('button[aria-label*="关闭"], button.ex-close, button.close-modal, header button, button[data-ws-go="close"]');
        for (const b of btns) {
          const t = (b.textContent || "").trim();
          if (b.matches('[aria-label*="关闭"], .ex-close, .close-modal, [data-ws-go="close"]') || t === "×" || t === "✕") {
            try { b.click(); } catch (e) { }
          }
        }
      }
      // 顺手清掉交易/操作完成后残留的「操作完成 → 知道了」提示窗
      for (const b of Array.from(document.querySelectorAll("button"))) {
        if (b.disabled || b.hidden || b.closest(".regional-map-modal") || b.closest(".wallet-panel")) continue;
        const r = b.getBoundingClientRect();
        if (r.width > 20 && r.height > 14 && /^知道了$/.test((b.textContent || "").trim())) {
          try { b.click(); } catch (e) { }
        }
      }
    });
    await page.waitForTimeout(300);
  } catch (e) { }
}

async function closeWorkspaceModals(page) {
  try {
    await page.evaluate(() => {
      const explicitClose = document.querySelectorAll(
        '#ew-trade-equipment-modal button.ex-close, ' +
        '.native-gear-window button[data-close-all], ' +
        '.native-gear-window button[data-ws-go="close"], ' +
        'button[data-mail-close], ' +
        'button.close-modal, ' +
        '[aria-label="关闭邮箱"], ' +
        '[aria-label="关闭窗口"]'
      );
      for (const b of explicitClose) {
        if (b.closest(".regional-map-modal") || b.closest(".wallet-panel")) continue;
        const r = b.getBoundingClientRect();
        if (!b.disabled && r.width > 0 && r.height > 0) {
          try { b.click(); } catch (e) { }
        }
      }
      const txtBtns = Array.from(document.querySelectorAll('footer button, [role="dialog"] button, button'));
      for (const b of txtBtns) {
        if (b.closest(".regional-map-modal") || b.closest(".wallet-panel")) continue;
        const r = b.getBoundingClientRect();
        if (!b.disabled && r.width > 0 && /^关闭窗口$|^关闭$|^返回旅途|^知道了$/.test((b.textContent || "").trim())) {
          try { b.click(); } catch (e) { }
        }
      }
    });
    await page.waitForTimeout(300);
    // 若备战/行囊/工坊或「合成完成 → 知道了」弹窗仍未关掉，补点一次「知道了」或发 Esc 彻底退回城镇主视野
    const stillGotIt = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(b => {
        if (b.disabled || b.hidden || b.closest(".regional-map-modal") || b.closest(".wallet-panel") || b.closest(".ew-human-check")) return false;
        const r = b.getBoundingClientRect();
        return r.width > 20 && r.height > 14 && /^知道了$/.test((b.textContent || "").trim());
      });
      if (!btn) return null;
      const r = btn.getBoundingClientRect();
      try { btn.click(); } catch (e) { }
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    if (stillGotIt) {
      try { await page.mouse.click(stillGotIt.x, stillGotIt.y); } catch (e) { }
      await page.waitForTimeout(250);
    }
    const stillOpen = await page.evaluate(() => {
      const el = document.querySelector(".native-gear-window.ws-panel, section.forge-window, #ew-trade-equipment-modal.both-open");
      if (!el || el.hidden) return false;
      const st = window.getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return st.display !== "none" && st.visibility !== "hidden" && r.width > 50 && r.height > 50;
    });
    if (stillOpen) {
      await page.keyboard.press("Escape");
      await page.waitForTimeout(250);
    }
  } catch (e) { }
}

async function autoSetupPartyAndCircuit(ctx) {
  const { page, log } = ctx;
  try {
    const opened = await page.evaluate(() => {
      const b = document.querySelector('nav.ws-main-nav button[data-ws-go="party"]');
      if (b && !b.disabled) { b.click(); return true; }
      return false;
    });
    if (!opened) return false;
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      const t = document.querySelector('.ws-tabs button[data-ws-go="party"]');
      if (t) t.click();
    });
    await page.waitForTimeout(400);

    const readRoster = async () => await page.evaluate(() =>
      Array.from(document.querySelectorAll('aside.ws-roster button[data-ws-hero][data-member-role]:not([data-member-role="none"])'))
        .map(b => ({
          id: b.getAttribute("data-ws-hero") || "",
          role: b.getAttribute("data-member-role") || "",
          title: (b.getAttribute("title") || b.textContent || "").trim(),
        }))
        .filter(x => x.id)
    );

    const TARGET_PLAN = [
      { id: "5", role: "lead", name: "磐玥" },      // 磐玥（主控前排坦+盾奶，Lv.14）
      { id: "0", role: "companion", name: "烬" },   // 烬（近战火系主C，Lv.14）
      { id: "1", role: "companion", name: "霜" },   // 霜（冰系控制+碎冰副C，Lv.14）
      { id: "7", role: "companion", name: "祈禾" }, // 祈禾（治疗回能辅助，Lv.14）
    ];
    const keepIds = TARGET_PLAN.map(x => x.id);
    const isExactLineup = (list) =>
      list.length === 4 &&
      list.some(h => h.id === "5" && h.role === "leader") &&
      keepIds.every(id => list.some(h => h.id === id));

    let curRoster = await readRoster();
    if (isExactLineup(curRoster)) {
      if (!ctx.cfg.s1LineupLongApplied) {
        ctx.cfg.s1LineupLongApplied = true;
        ctx.saveConfig();
        ctx.runtime.lastKnownAvgLv = 0;
        ctx.runtime.wantManualPrepare = true;
        log(`✅ 校验确认当前出战阵容已是主力满级队「${curRoster.map(h => h.title + (h.role === "leader" ? "(主控)" : "")).join(" + ")}」！`);
      }
    } else if (!ctx.cfg.s1LineupLongApplied || !isExactLineup(curRoster)) {
      log(`👥 自动切换回主力满级冰火双C队（磐玥主控+烬+霜+祈禾，当前：${curRoster.map(h => h.title).join("/") || "未知"}）…`);
      const editOk = await page.evaluate(() => {
        const b = document.querySelector('button[data-ws-party="edit"]');
        if (b && !b.disabled) { b.click(); return true; }
        return false;
      });
      if (editOk) {
        await page.waitForTimeout(650);

        // 1) 先把 磐玥(5) 设为主控（确保非目标旧主控退为同行，便于下面统一移出）
        await page.evaluate(() => {
          const card = document.querySelector('#party-grid article.hero-card[data-hero="5"]');
          if (card && card.getAttribute("data-selected") !== "leader") {
            const btn = card.querySelector(".hero-card-actions button.hero-lead");
            if (btn && !btn.disabled) btn.click();
          }
        });
        await page.waitForTimeout(450);

        // 2) 逐个移出不在目标阵容里的同行角色（真实按钮文本为「移出队伍」，aria-pressed="true"）
        for (let step = 0; step < 6; step++) {
          const removedId = await page.evaluate((keep) => {
            const cards = Array.from(document.querySelectorAll('#party-grid article.hero-card[data-hero]'));
            for (const c of cards) {
              const hid = c.getAttribute("data-hero") || "";
              const sel = c.getAttribute("data-selected") || "none";
              if (!keep.includes(hid) && sel === "companion") {
                const rm = c.querySelector(".hero-card-actions button.hero-companion");
                if (rm && !rm.disabled) {
                  rm.click();
                  return hid;
                }
              }
            }
            return "";
          }, keepIds);
          if (!removedId) break;
          await page.waitForTimeout(420);
        }

        // 3) 逐个邀请目标同行角色（烬 0、霜 1、祈禾 7）上阵
        for (const p of TARGET_PLAN.filter(x => x.role === "companion")) {
          const added = await page.evaluate((hid) => {
            const card = document.querySelector(`#party-grid article.hero-card[data-hero="${hid}"]`);
            if (!card) return false;
            if (card.getAttribute("data-selected") !== "none") return false;
            const btn = card.querySelector(".hero-card-actions button.hero-companion");
            if (btn && !btn.disabled) { btn.click(); return true; }
            return false;
          }, p.id);
          if (added) await page.waitForTimeout(420);
        }

        // 4) 再次确认 磐玥(5) 为主控，点击「确认编队」保存
        await page.evaluate(() => {
          const card = document.querySelector('#party-grid article.hero-card[data-hero="5"]');
          if (card && card.getAttribute("data-selected") !== "leader") {
            const btn = card.querySelector(".hero-card-actions button.hero-lead");
            if (btn && !btn.disabled) btn.click();
          }
        });
        await page.waitForTimeout(300);
        await page.evaluate(() => {
          const save = document.querySelector('button#party-confirm[data-ws-party="save"], button#party-confirm');
          if (save && !save.disabled) save.click();
        });
        await page.waitForTimeout(850);

        // 5) 严格校验左侧出战名单（若点「确认编队」顺带关掉了备战窗，先重开一次再校验！）
        curRoster = await readRoster();
        if (curRoster.length === 0) {
          await page.evaluate(() => {
            const b = document.querySelector('nav.ws-main-nav button[data-ws-go="party"]');
            if (b && !b.disabled) b.click();
          });
          await page.waitForTimeout(700);
          curRoster = await readRoster();
        }
        if (isExactLineup(curRoster)) {
          ctx.cfg.s1LineupLongApplied = true;
          ctx.cfg.s1TacticsApplied = false; // 换阵成功后强制刷新 4 人战术
          ctx.saveConfig();
          ctx.runtime.lastKnownAvgLv = 0; // 清掉旧阵容缓存均级，防新角色未刷新均级时误判章节门槛
          ctx.runtime.wantManualPrepare = true;
          log(`✅ 换阵并校验成功！「${curRoster.map(h => h.title + (h.role === "leader" ? "(主控)" : "")).join(" + ")}」（马上自动全队配装/技能/天赋/战术！）`);
        } else {
          log(`⚠ 换阵后校验未通过，当前出战名单：${curRoster.map(h => `${h.title}(#${h.id},${h.role})`).join(" / ") || "空"}，下次进城将重试`, "WARN");
          await captureDebug(ctx, "party_swap_verify_fail");
        }
      }
    }

    const switchedCircuit = await page.evaluate(() => {
      const b = document.querySelector('button.ws-leader-control[data-ws-control="circuit"]');
      if (b && !b.disabled && !b.classList.contains("active") && b.getAttribute("aria-pressed") !== "true") {
        b.click();
        return true;
      }
      return false;
    });
    if (switchedCircuit) {
      log("🤖 已自动切换主控为「电路控制」（全队自动战斗）");
      await page.waitForTimeout(300);
    }

    // v2.77.2 源码级逐项序列化保存（修复 native-client.mjs 中 data-remote-key 并发修改被 uiPending 丢弃/preset 回包覆盖 reach 的竞态 Bug！）：
    //  - 每改一个控件间隔 260~500ms 逐一等服务端确认，先改 preset 等回包再改 reach/retreat/riskHp/reserve/keepDistance；
    //  - 磐玥额外下调 circuit-riskHp=65（高血量硬扛不断嘲讽，低于 65% 再自动躲圈）；
    //  - 点「保存战术」(#ai-rule-save) 后实测轮询 #ai-rule-status 确认服务端返回「已保存」才算成功！
    if (!ctx.cfg.s1TacticsApplied) {
      const openedTac = await page.evaluate(() => {
        const tb = document.querySelector('.ws-tabs button[data-ws-go="tactics"]');
        if (tb && !tb.disabled) { tb.click(); return true; }
        return false;
      });
      if (openedTac) {
        await page.waitForTimeout(750);
        const plan = [
          {
            id: "5", name: "磐玥", presetVal: "assault", targetVal: "crowd",
            nums: [
              ["circuit-reach", 28],
              ["circuit-retreat", 0],
              ["circuit-leaderRetreat", 20],
              ["circuit-riskHp", 50],
              ["circuit-reserve", 0],
            ],
            bools: [
              ["circuit-keepDistance", false],
              ["circuit-guardEnabled", true],
              ["circuit-tauntEnabled", true],
              ["circuit-shieldEnabled", true],
              ["circuit-manaEnabled", true],
            ],
            enableAllSkills: true,
          },
          {
            id: "1", name: "霜", presetVal: "ranged", targetVal: "focus",
            nums: [["circuit-reach", 112], ["circuit-retreat", 55]],
            bools: [["circuit-keepDistance", true]],
          },
          {
            id: "0", name: "烬", presetVal: "assault", targetVal: "focus",
            nums: [["circuit-reach", 52], ["circuit-retreat", 38]],
            bools: [["circuit-keepDistance", true]],
          },
          {
            id: "7", name: "祈禾", presetVal: "protect", targetVal: "role",
            nums: [["circuit-reach", 95], ["circuit-retreat", 50], ["circuit-leaderHealBelow", 88], ["circuit-healBelow", 75]],
            bools: [["circuit-keepDistance", true], ["circuit-supportMove", true], ["circuit-healEnabled", true]],
          },
        ];
        const setRemoteField = async (name, val, isBool) => {
          return await page.evaluate(({ nm, v, b }) => {
            const el = document.querySelector(`#ai-rule-fields [name="${nm}"], .native-gear-window [name="${nm}"]`);
            if (!el || el.disabled) return false;
            if (b) {
              if (el.checked === !!v) return "same";
              el.click();
              return "set";
            }
            if (String(el.value) === String(v)) return "same";
            const proto = el.tagName === "SELECT" ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
            if (setter) setter.call(el, String(v));
            else el.value = String(v);
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
            return "set";
          }, { nm: name, v: val, b: isBool });
        };
        let appliedCnt = 0;
        const summaryParts = [];
        for (const h of plan) {
          const pickedHero = await page.evaluate((hid) => {
            const hb = document.querySelector(`aside.ws-roster button[data-ws-hero="${hid}"], #ai-rule-roster button[data-hero="${hid}"], #ai-rule-roster button[data-ws-hero="${hid}"]`);
            if (hb) { hb.click(); return true; }
            return false;
          }, h.id);
          if (!pickedHero) continue;
          await page.waitForTimeout(550);
          // 1) 先点「恢复推荐」并等服务端回包重置干净基线
          await page.evaluate(() => {
            const rb = document.querySelector("#ai-rule-reset");
            if (rb && !rb.disabled) rb.click();
          });
          await page.waitForTimeout(550);
          const changed = [];
          // 2) 先改战术模板并等 500ms（防止服务端 preset 回包覆盖后面的 reach/retreat！）
          if (h.presetVal) {
            const r = await setRemoteField("circuit-preset", h.presetVal, false);
            if (r === "set") { changed.push("preset=" + h.presetVal); await page.waitForTimeout(500); }
          }
          // 3) 改优先目标
          if (h.targetVal) {
            const r = await setRemoteField("circuit-target", h.targetVal, false);
            if (r === "set") { changed.push("target=" + h.targetVal); await page.waitForTimeout(300); }
          }
          // 4) 逐项改数值滑块（每项间隔 280ms 走完 controlQueue，绝不并发丢包）
          for (const [nm, val] of (h.nums || [])) {
            const r = await setRemoteField(nm, val, false);
            if (r === "set") { changed.push(nm.replace("circuit-", "") + "=" + val); await page.waitForTimeout(280); }
          }
          // 5) 逐项改布尔开关（如磐玥 keepDistance=false）
          for (const [nm, val] of (h.bools || [])) {
            const r = await setRemoteField(nm, val, true);
            if (r === "set") { changed.push(nm.replace("circuit-", "") + "=" + val); await page.waitForTimeout(280); }
          }
          // 6) 磐玥确保「允许使用的招式」全部勾选
          if (h.enableAllSkills) {
            const skOn = await page.evaluate(() => {
              let n = 0;
              for (const cb of Array.from(document.querySelectorAll('#ai-rule-skills input[type="checkbox"]'))) {
                if (!cb.disabled && !cb.checked) { cb.click(); n++; }
              }
              return n;
            });
            if (skOn > 0) { changed.push(`skills+${skOn}`); await page.waitForTimeout(300); }
          }
          // 7) 等控制队列排空后点击「保存战术」(#ai-rule-save)，并轮询 #ai-rule-status 核验服务端真实保存确认！
          await page.waitForTimeout(450);
          let saveConfirmed = false;
          let statusTxt = "";
          for (let sTry = 0; sTry < 2 && !saveConfirmed; sTry++) {
            await page.evaluate(() => {
              const sb = document.querySelector("#ai-rule-save")
                || Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /保存战术/.test((b.textContent || "").trim()));
              if (sb && !sb.disabled) sb.click();
            });
            for (let w = 0; w < 6; w++) {
              await page.waitForTimeout(300);
              statusTxt = await page.evaluate(() => (document.querySelector("#ai-rule-status")?.textContent || "").trim());
              if (/已保存|保存成功|saved/i.test(statusTxt)) { saveConfirmed = true; break; }
            }
          }
          if (saveConfirmed) appliedCnt++;
          summaryParts.push(`${h.name}[${saveConfirmed ? "已保存" : "待核:" + statusTxt.slice(0, 12)}](${changed.join(",") || "默认已匹配"})`);
        }
        if (appliedCnt >= 4) {
          ctx.cfg.s1TacticsApplied = true;
          ctx.saveConfig();
          log(`🧠 [前排吸火力电路v2·服务端已确认保存] 全队 ${appliedCnt}/4 人已落盘：${summaryParts.join(" | ")}！`);
        } else {
          log(`⚠ [前排吸火力电路v2] 仅服务端确认保存 ${appliedCnt}/4 人（${summaryParts.join(" | ")}），下次回城自动补齐！`, "WARN");
        }
      }
    }

    await closeWorkspaceModals(page);
    return true;
  } catch (e) {
    log("⚠ 自动编队异常：" + String(e.message || e), "WARN");
    await closeWorkspaceModals(page);
    return false;
  }
}

async function autoPrepareAndSalvage(ctx) {
  const { page, cfg, runtime = {}, log, saveConfig, triggerBeep } = ctx;
  try {
    const alreadyWs = await page.evaluate(() => !!document.querySelector(".ws-tabs button[data-ws-go]"));
    if (!alreadyWs) {
      const opened = await page.evaluate(() => {
        const b = document.querySelector('nav.ws-main-nav button[data-ws-go="party"]');
        if (b && !b.disabled) { b.click(); return true; }
        return false;
      });
      if (!opened) return false;
      await page.waitForTimeout(650);
    }

    const heroIds = await page.evaluate(() =>
      Array.from(document.querySelectorAll('aside.ws-roster button[data-ws-hero][data-member-role]:not([data-member-role="none"])'))
        .map(b => b.getAttribute("data-ws-hero"))
        .filter(Boolean)
    );

    // v2.8.0 严格顺序：必须先「元素」→「配装」→「技能」→「天赋」，且每次点一键后必须点弹窗里的「确认操作」！
    const tabs = [
      { go: "elements", btn: "#quick-prepare-elements", label: "元素" },
      { go: "gear", btn: "#quick-prepare-equipment", label: "配装" },
      { go: "skills", btn: "#quick-prepare-skills", label: "技能" },
      { go: "career", btn: "#quick-prepare-talents", label: "天赋" },
    ];

    const dismissConfirmPopup = async (allowConfirm) => {
      return await page.evaluate((okToConfirm) => {
        const btns = Array.from(document.querySelectorAll("button")).filter(b => {
          if (b.disabled || b.hidden) return false;
          const st = window.getComputedStyle(b);
          if (st.display === "none" || st.visibility === "hidden") return false;
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        const confirmBtn = btns.find(b => /^(确认操作|确认回收|确认出售|确认交易|确认购买|确认应用|确认批量回收|确认|确定)(\s*[·(（].*)?$/.test((b.textContent || "").trim()));
        const cancelBtn = btns.find(b => /^(取消|算了|返回)$/.test((b.textContent || "").trim()));
        if (confirmBtn && cancelBtn) {
          // 如果弹窗标题提示「请先分配元素」或费用异常需要花金币，点取消避免误跳/误花；正常免费/铜币整备直接点「确认操作」！
          const dlg = confirmBtn.closest('[role="dialog"], .modal, .dialog, div');
          const txt = (dlg && dlg.textContent) || "";
          if (okToConfirm && !/请先分配元素|需要消耗.*金币/.test(txt)) {
            confirmBtn.click();
            return "confirmed";
          }
          cancelBtn.click();
          return "cancelled";
        }
        const gotItBtn = btns.find(b => /^知道了$/.test((b.textContent || "").trim()));
        if (gotItBtn) {
          gotItBtn.click();
          return "dismissed_info";
        }
        return "";
      }, allowConfirm);
    };

    const counts = { 元素: 0, 配装: 0, 技能: 0, 天赋: 0 };

    // v2.78.0 Lv.20 全自动最优转职（圣盾骑士·磐玥 / 炎拳斗士·烬 / 冰咒法师·霜 / 白鹿牧师·祈禾）：
    //  - 仅在队内已有英雄 ≥Lv.20 且尚未记录转职时执行，严格过滤「改修/重置书/金币」，绝不误花重置书！
    //  - 转职完成后立刻紧接下方 [元素→配装→技能→天赋] 自动学满新职业招式与换装，并刷新一次电路勾选新技能！
    const maxLvNow = Math.max(Number(runtime._lastSeenMaxLv || 0), Number(runtime.lastKnownAvgLv || 0));
    if (!cfg.s1ClassChosen || typeof cfg.s1ClassChosen !== "object") cfg.s1ClassChosen = {};
    const LV20_CLASS_PLAN = [
      { id: "5", name: "磐玥", className: "圣盾骑士", alt: "磐盾" },
      { id: "0", name: "烬", className: "炎拳斗士", alt: "燃脉" },
      { id: "1", name: "霜", className: "冰咒法师", alt: "凝晶" },
      { id: "7", name: "祈禾", className: "白鹿牧师", alt: "鹿佑" },
    ];
    const pendingClasses = LV20_CLASS_PLAN.filter(h => !cfg.s1ClassChosen[h.id] && heroIds.includes(h.id));
    if (maxLvNow >= 20 && pendingClasses.length > 0) {
      await dismissConfirmPopup(false);
      const profTabOk = await page.evaluate(() => {
        const el = document.querySelector('.ws-tabs button[data-ws-go="profession"]');
        if (el && !el.disabled) { el.click(); return true; }
        return false;
      });
      if (profTabOk) {
        await page.waitForTimeout(700);
        if (!runtime._lv20ProfDiagShot) {
          runtime._lv20ProfDiagShot = true;
          await captureDebug(ctx, "lv20_profession_diag");
        }
        let advancedAny = false;
        for (const h of pendingClasses) {
          const swOk = await page.evaluate((hid) => {
            const hb = document.querySelector(`aside.ws-roster button[data-ws-hero="${hid}"]`);
            if (hb && !hb.disabled) { hb.click(); return true; }
            return false;
          }, h.id);
          if (!swOk) continue;
          await page.waitForTimeout(550);
          // v2.78.3 按真实抓拍 DOM（#career-branches article.career-branch > h3 + button[data-career-branch]）精准转职！
          const step1 = await page.evaluate(({ cls }) => {
            const root = document.querySelector("#career-professions, .native-gear-window.ws-panel, #career-modal") || document;
            const fullTxt = (root.textContent || "");
            const branches = Array.from(root.querySelectorAll("#career-branches article.career-branch, article.career-branch"));
            const targetCard = branches.find(card => {
              const h3 = card.querySelector("h3");
              return h3 && (h3.textContent || "").trim().includes(cls);
            });
            if (!targetCard) {
              if (branches.length === 0 && /已转职|当前职业/.test(fullTxt)) return { status: "already" };
              return { status: "not_found" };
            }
            const btn = targetCard.querySelector("button[data-career-branch], button");
            if (!btn) return { status: "not_found" };
            const bTxt = (btn.textContent || "").trim();
            if (btn.disabled && /当前|已选|已转/.test(bTxt)) return { status: "already" };
            if (/改修|重置/.test(bTxt)) return { status: "already" }; // 已转过其他/同职业，绝不点改修！
            if (btn.disabled) return { status: "disabled" };
            const branchKey = btn.getAttribute("data-career-branch") || "";
            return { status: "ready", branchKey, bTxt };
          }, { cls: h.className });

          if (step1.status === "already") {
            cfg.s1ClassChosen[h.id] = h.className;
            saveConfig();
            continue;
          }
          if (step1.status !== "ready" || !step1.branchKey) {
            log(`ℹ [Lv.20转职跳过] ${h.name}(${h.className}) 状态=${step1.status} (${step1.bTxt || "-"})`);
            continue;
          }
          const clickedBranch = await page.evaluate((bk) => {
            const b = document.querySelector(`button[data-career-branch="${bk}"]`);
            if (!b || b.disabled) return false;
            try { b.scrollIntoView({ block: "center" }); } catch (e) { }
            b.click();
            return true;
          }, step1.branchKey);
          if (!clickedBranch) continue;
          await page.waitForTimeout(650);
          // 核验二次确认框（仅拦截真正扣费「需要消耗重置书 / 消耗N金币」，不误拦「首次免费，后续改修需重置书」提示语！）
          const confirmedCls = await page.evaluate(() => {
            const btns = Array.from(document.querySelectorAll("button")).filter(b => !b.disabled && !b.hidden && b.getBoundingClientRect().width > 0);
            const okBtn = btns.find(b => /^(确认转职|确认选择|确认操作|确认|确定)(\s*[·(（].*)?$/.test((b.textContent || "").trim()));
            if (!okBtn) return { res: "direct", txt: "" };
            const dlg = okBtn.closest('[role="dialog"], .modal, .dialog, section, div');
            const txt = ((dlg && dlg.textContent) || "").replace(/\s+/g, " ").trim().slice(0, 120);
            if (/需要消耗.*重置书|消耗\s*[1-9]\d*.*(?:重置书|金币)/.test(txt)) {
              const cancelBtn = btns.find(b => /^(取消|返回)$/.test((b.textContent || "").trim()));
              if (cancelBtn) cancelBtn.click();
              return { res: "blocked_cost", txt };
            }
            okBtn.click();
            return { res: "confirmed", txt };
          });
          await page.waitForTimeout(800);
          await dismissConfirmPopup(false);
          if (confirmedCls.res === "confirmed" || confirmedCls.res === "direct") {
            cfg.s1ClassChosen[h.id] = h.className;
            saveConfig();
            advancedAny = true;
            log(`🌟 [Lv.20全自动转职成功] ${h.name} 已自动转职为「${h.className}」（${confirmedCls.res}）！立刻同步学习新职业招式与换装！`);
          } else {
            log(`⚠ [Lv.20转职拦截] ${h.name} → ${h.className} 被安全拦截（${confirmedCls.res}：${confirmedCls.txt}）`, "WARN");
          }
        }
        if (advancedAny) {
          cfg.s1TacticsApplied = false; // 强制下次回城刷新一次电路，确保圣盾骑士「圣盾震波」等新职业招式全部勾选启用！
          saveConfig();
          triggerBeep("Lv.20全队自动转职完成");
          sendWinDesktopAlert("🌟 Lv.20 全自动转职完成！", "已按最优闭环自动转职（圣盾骑士/炎拳斗士/冰咒法师/白鹿牧师）并同步点满新技能与换装！", { sound: cfg.beep !== false, durationMs: 20000 });
        }
      }
    }

    if (cfg.autoPrepare && heroIds.length > 0) {
      for (const t of tabs) {
        // 先清掉可能残留的二次确认弹窗，防止「界面切换未完成」
        await dismissConfirmPopup(false);
        const tabOk = await page.evaluate((go) => {
          const el = document.querySelector(`.ws-tabs button[data-ws-go="${go}"]`);
          if (el && !el.disabled) { el.click(); return true; }
          return false;
        }, t.go);
        if (!tabOk) continue;
        await page.waitForTimeout(600);

        // 优先坦克+双C先选装（磐玥5 → 烬0 → 霜1 → 祈禾7），避免好胸甲/武器全被最后一位或奶妈先挑走！
        const prefOrder = ["5", "0", "1", "7"];
        const orderedHeroIds = [...heroIds].sort((a, b) => {
          const ia = prefOrder.indexOf(String(a));
          const ib = prefOrder.indexOf(String(b));
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        });

        for (const hid of orderedHeroIds) {
          // v2.50.0 100% 可靠切人：先点「人物」确保 #character-panel 可见 → 点左侧 aside.ws-roster → 若 data-folio-hero 仍未变再补点 #bag-roster，确保 4 人全部正确点到「一键配装」！
          for (let sw = 0; sw < 4; sw++) {
            if (t.go === "gear") {
              await page.evaluate(() => {
                // v2.58.1 修复同款开关 Bug：绝不对已是 aria-pressed="true" 的「人物 V」重复点击（此前导致人物面板被点关，一键配装配装:0！）
                const toggleGear = document.querySelector('button[data-gear-toggle="gear"]');
                if (toggleGear && !toggleGear.disabled && toggleGear.getAttribute("aria-pressed") !== "true") {
                  toggleGear.click();
                } else if (!toggleGear) {
                  const pTab = Array.from(document.querySelectorAll(".ws-content button, .gear-panel button"))
                    .find(b => !b.disabled && /^人物$/.test((b.textContent || "").trim()) && b.getAttribute("aria-pressed") !== "true");
                  if (pTab) pTab.click();
                }
              });
              await page.waitForTimeout(250);
            }
            await page.evaluate(({ id }) => {
              const hb = document.querySelector(`aside.ws-roster button[data-ws-hero="${id}"]`);
              if (hb) hb.click();
            }, { id: hid });
            await page.waitForTimeout(380);
            if (t.go !== "gear") break;
            let curFolio = await page.evaluate(() => document.querySelector("#character-panel")?.getAttribute("data-folio-hero") || "");
            if (curFolio !== String(hid)) {
              await page.evaluate((id) => {
                const bb = document.querySelector(`#bag-roster button[data-bag-character="${id}"]`);
                if (bb) bb.click();
              }, hid);
              await page.waitForTimeout(380);
              curFolio = await page.evaluate(() => document.querySelector("#character-panel")?.getAttribute("data-folio-hero") || "");
            }
            if (curFolio === String(hid)) break;
          }
          const did = await page.evaluate((sel) => {
            const b = document.querySelector(sel);
            if (b && !b.disabled) { b.click(); return true; }
            return false;
          }, t.btn);
          if (did) {
            await page.waitForTimeout(350);
            const popRes = await dismissConfirmPopup(true);
            if (popRes !== "cancelled") counts[t.label]++;
            await page.waitForTimeout(450);
          }

          // v2.38.0 元素被动树/元素点兜底：点了「一键元素」(#quick-prepare-elements) 后，自动循环点亮 Lv.8/12/18/24/28/30 所有可用元素被动与掌握节点！
          if (t.go === "elements") {
            for (let k = 0; k < 10; k++) {
              const elUp = await page.evaluate(() => {
                const root = document.querySelector("#elements-modal, .elements-panel, [data-ws-panel='elements'], .ws-content") || document;
                const cand = Array.from(root.querySelectorAll("button")).find(b => {
                  if (b.disabled || b.hidden) return false;
                  const st = window.getComputedStyle(b);
                  if (st.display === "none" || st.visibility === "hidden") return false;
                  const r = b.getBoundingClientRect();
                  if (r.width <= 0 || r.height <= 0) return false;
                  const txt = (b.textContent || "").trim();
                  if (b.hasAttribute("data-element-refund") || /重置|洗点|遗忘|返还|卸下|取消|关闭|切换|reset|一键|确认/i.test(txt)) return false;
                  if (b.hasAttribute("data-book-learn") || b.classList.contains("skill-upgrade-confirm") || b.hasAttribute("data-element-learn") || b.hasAttribute("data-element-upgrade") || b.hasAttribute("data-passive-learn")) return true;
                  return /^(学习|升级|习得|点亮|激活|解锁|领悟|修习|提升|投入|分配|\+1)/.test(txt);
                });
                if (cand) { cand.click(); return (cand.textContent || "").trim() || "elem"; }
                return "";
              });
              if (!elUp) break;
              await page.waitForTimeout(300);
              const popRes = await dismissConfirmPopup(true);
              if (popRes === "cancelled") break;
              counts.元素++;
              await page.waitForTimeout(350);
            }
          }

          // v2.38.0 技能点全面吃满兜底：循环自动点亮/升级/装配所有可用技能点（最多 12 次）！
          if (t.go === "skills") {
            for (let k = 0; k < 12; k++) {
              const up = await page.evaluate(() => {
                const root = document.querySelector("#skills-modal, .skills-panel, [data-ws-panel='skills'], .ws-content") || document;
                const cand = Array.from(root.querySelectorAll("button")).find(b => {
                  if (b.disabled || b.hidden) return false;
                  const st = window.getComputedStyle(b);
                  if (st.display === "none" || st.visibility === "hidden") return false;
                  const r = b.getBoundingClientRect();
                  if (r.width <= 0 || r.height <= 0) return false;
                  const txt = (b.textContent || "").trim();
                  if (b.hasAttribute("data-element-refund") || /重置|洗点|遗忘|返还|卸下|取消|关闭|reset|一键|确认/i.test(txt)) return false;
                  if (b.hasAttribute("data-book-learn") || b.classList.contains("skill-upgrade-confirm") || b.hasAttribute("data-skill-upgrade") || b.hasAttribute("data-skill-learn") || b.hasAttribute("data-skill-equip")) return true;
                  return /^(学习|升级|习得|点亮|提升|解锁|进阶|突破|装配|\+1)/.test(txt);
                });
                if (cand) { cand.click(); return (cand.textContent || "").trim() || "skill"; }
                return "";
              });
              if (!up) break;
              await page.waitForTimeout(300);
              const popRes = await dismissConfirmPopup(true);
              if (popRes === "cancelled") break;
              counts.技能++;
              await page.waitForTimeout(350);
            }
          }

          // v2.38.0 天赋全面吃满兜底：循环点亮 #career-talents 内所有可学节点（最多 12 次，绝不触碰转职/重置）！
          if (t.go === "career") {
            for (let k = 0; k < 12; k++) {
              const learned = await page.evaluate(() => {
                const root = document.querySelector("#career-talents") || document.querySelector("#career-modal") || document.querySelector(".ws-content") || document;
                const cand = Array.from(root.querySelectorAll("button")).find(b => {
                  if (b.disabled || b.hidden) return false;
                  const st = window.getComputedStyle(b);
                  if (st.display === "none" || st.visibility === "hidden") return false;
                  const r = b.getBoundingClientRect();
                  if (r.width <= 0 || r.height <= 0) return false;
                  const txt = (b.textContent || "").trim();
                  if (/重置|洗点|遗忘|返还|reset|关闭|取消|选择职业|转职|一键|确认/i.test(txt)) return false;
                  if (b.hasAttribute("data-career-learn") || b.hasAttribute("data-talent-learn") || b.hasAttribute("data-learn")) return true;
                  return /^(学习|修习|点亮|升级|激活|解锁|投入|分配|\+1|习得)/.test(txt);
                });
                if (cand) { cand.click(); return (cand.textContent || "").trim() || "node"; }
                return "";
              });
              if (!learned) break;
              await page.waitForTimeout(300);
              const popRes = await dismissConfirmPopup(true);
              if (popRes === "cancelled") break;
              counts.天赋++;
              await page.waitForTimeout(350);
            }
          }
        }
      }
      log(`🛠 全队 ${heroIds.length} 人自动整备完成（元素:${counts.元素} · 配装:${counts.配装} · 技能:${counts.技能} · 天赋:${counts.天赋}）`);

      // v2.50.0 严控防误穿逐部位补缺/升阶（先由游戏自带「一键配装」配齐正确职业武器与防具，再仅针对「空槽」或「显著低级装」且通过 #bag-equip[data-target-slot] + 官方属性对比净增益校验的装备才替换！）
      try {
        // v2.55.0 确保处于「装备」页签，且严禁把已是 aria-pressed="true" 的「人物 V」切换按钮误点关掉！
        await page.evaluate(() => {
          const gTab = document.querySelector('.ws-tabs button[data-ws-go="gear"]');
          if (gTab && !gTab.disabled && gTab.getAttribute("aria-pressed") !== "true") gTab.click();
        });
        await page.waitForTimeout(650);
        const upgradeHeroes = [
          { id: "5", name: "磐玥" },
          { id: "0", name: "烬" },
          { id: "1", name: "霜" },
          { id: "7", name: "祈禾" },
        ];
        // v2.69.1 按指令完全使用游戏官方「一键配装」(#quick-prepare-equipment)，关闭耗时 35 秒的自定义逐部位换装（不与官方配装来回打架！），仅快速读取 4 人装等日志
        const PART_MAP = [];
        const swappedList = [];
        const heroGearSummary = [];
        const heroWepLvs = [];
        for (const h of upgradeHeroes) {
          let switchedOk = false;
          for (let sw = 0; sw < 4; sw++) {
            await page.evaluate(() => {
              const gTab = document.querySelector('.ws-tabs button[data-ws-go="gear"]');
              if (gTab && !gTab.disabled && gTab.getAttribute("aria-pressed") !== "true") gTab.click();
              const toggleGear = document.querySelector('button[data-gear-toggle="gear"]');
              if (toggleGear && !toggleGear.disabled && toggleGear.getAttribute("aria-pressed") !== "true") {
                toggleGear.click();
              } else if (!toggleGear) {
                const pTab = Array.from(document.querySelectorAll(".ws-content button, .gear-panel button"))
                  .find(b => !b.disabled && /^人物$/.test((b.textContent || "").trim()) && b.getAttribute("aria-pressed") !== "true");
                if (pTab) pTab.click();
              }
            });
            await page.waitForTimeout(280);
            await page.evaluate((id) => {
              const hb = document.querySelector(`aside.ws-roster button[data-ws-hero="${id}"]`);
              if (hb) hb.click();
            }, h.id);
            await page.waitForTimeout(420);
            let ready = await page.evaluate((id) => {
              const cp = document.querySelector("#character-panel");
              if (!cp) return false;
              const st = window.getComputedStyle(cp);
              if (cp.hidden || st.display === "none" || st.visibility === "hidden") return false;
              return (cp.getAttribute("data-folio-hero") || "") === id && cp.querySelectorAll("button[data-bag-slot]").length >= 6;
            }, h.id);
            if (!ready) {
              await page.evaluate((id) => {
                const bb = document.querySelector(`#bag-roster button[data-bag-character="${id}"]`);
                if (bb) bb.click();
              }, h.id);
              await page.waitForTimeout(420);
              ready = await page.evaluate((id) => {
                const cp = document.querySelector("#character-panel");
                if (!cp) return false;
                const st = window.getComputedStyle(cp);
                if (cp.hidden || st.display === "none" || st.visibility === "hidden") return false;
                return (cp.getAttribute("data-folio-hero") || "") === id && cp.querySelectorAll("button[data-bag-slot]").length >= 6;
              }, h.id);
            }
            if (ready) { switchedOk = true; break; }
          }
          if (!switchedOk) {
            log(`⚠ [逐部位换装] 未能切换到 ${h.name}(${h.id})`, "WARN");
            continue;
          }

          // v2.69.0 核实真实装备数据修正：烬(汀灯流火连拳=物理攻击/物穿) 为 phys，仅曜翎为 magic，磐玥为 tank，祈禾为 heal！
          const heroRole = /祈禾/.test(h.name) ? "heal" : (/磐玥/.test(h.name) ? "tank" : (/曜翎/.test(h.name) ? "magic" : "phys"));
          const curGear = await page.evaluate((role) => {
            const RAR_W = { common: 0, fine: 20, rare: 45, epic: 75, legendary: 115, mythic: 150, limited: 150 };
            const scoreTip = (fullTip, rar) => {
              const lines = String(fullTip || "").split("\n");
              const head = lines[0] || "";
              const lvM = head.match(/Lv\.?\s*(\d+)/i);
              const lv = lvM ? parseInt(lvM[1], 10) : 0;
              const upM = head.match(/\+(\d+)/);
              const up = upM ? parseInt(upM[1], 10) : 0;
              let statSc = 0;
              for (let i = 1; i < lines.length; i++) {
                const m = lines[i].match(/([^\d+\-:：]+?)\s*[+:：]?\s*([0-9]+(?:\.[0-9]+)?)/);
                if (!m) continue;
                const k = m[1].trim();
                const v = parseFloat(m[2]) || 0;
                if (role === "phys") {
                  if (/物理攻击/.test(k)) statSc += v * 3.0;
                  else if (/攻击增幅|物理暴击/.test(k)) statSc += v * 2.8;
                  else if (/暴击伤害|攻击速度|物理穿甲|伤害吸血/.test(k)) statSc += v * 2.0;
                  else if (/元素附伤|冷却缩减/.test(k)) statSc += v * 1.4;
                  else if (/生命上限/.test(k)) statSc += v * 0.12;
                  else if (/防御|减伤/.test(k)) statSc += v * 0.45;
                } else if (role === "magic") {
                  if (/法术攻击/.test(k)) statSc += v * 3.0;
                  else if (/法术强度|法术暴击/.test(k)) statSc += v * 2.8;
                  else if (/暴击伤害|施法速度|法术穿透|冷却缩减/.test(k)) statSc += v * 2.1;
                  else if (/元素附伤|法力回复/.test(k)) statSc += v * 1.4;
                  else if (/生命上限/.test(k)) statSc += v * 0.12;
                  else if (/防御|减伤/.test(k)) statSc += v * 0.45;
                } else if (role === "tank") {
                  if (/装备减伤/.test(k)) statSc += v * 4.0;
                  else if (/物理防御|法术防御/.test(k)) statSc += v * 2.2;
                  else if (/生命回复|伤害吸血/.test(k)) statSc += v * 2.0;
                  else if (/物理攻击/.test(k)) statSc += v * 1.5;
                  else if (/生命上限/.test(k)) statSc += v * 0.45;
                } else {
                  if (/治疗强度/.test(k)) statSc += v * 3.8;
                  else if (/冷却缩减|法力回复/.test(k)) statSc += v * 2.8;
                  else if (/法术攻击|法术强度/.test(k)) statSc += v * 2.2;
                  else if (/生命上限/.test(k)) statSc += v * 0.25;
                  else if (/防御|减伤/.test(k)) statSc += v * 0.8;
                }
                if (/幸运值/.test(k)) statSc += v * 1.5;
              }
              return { lv, score: lv > 0 ? Math.round(lv * 6 + (RAR_W[rar] || 0) + up * 12 + statSc) : -1, head };
            };
            const map = {};
            for (const btn of Array.from(document.querySelectorAll("#character-panel button[data-bag-slot]"))) {
              const sk = btn.getAttribute("data-bag-slot");
              const rar = (btn.getAttribute("data-rarity") || "").toLowerCase();
              const fullTip = (btn.getAttribute("data-equipment-tip") || btn.getAttribute("title") || "");
              const res = scoreTip(fullTip, rar);
              const occupied = btn.classList.contains("ws-occupied-slot") && res.lv > 0;
              map[sk] = { occupied, rar, lv: res.lv, score: occupied ? res.score : -1, tip: res.head };
            }
            return map;
          }, heroRole);

          // 用左侧 #bag-hero-filter + #bag-part-filter 精准筛选该角色当前部位，等列表刷新后严格校验 #bag-equip[data-target-slot] === pm.slot 才穿戴！
          for (const pm of PART_MAP) {
            const cur = curGear[pm.slot] || { occupied: false, score: -1, lv: 0, rar: "" };
            const prevFirstTitle = await page.evaluate(() => document.querySelector("#bag-items button")?.getAttribute("title") || "");
            const filterOk = await page.evaluate(({ hid, reSrc }) => {
              const re = new RegExp(reSrc, "i");
              const hSel = document.querySelector("#bag-hero-filter");
              if (hSel && hSel.value !== hid) {
                hSel.value = hid;
                hSel.dispatchEvent(new Event("change", { bubbles: true }));
              }
              const pSel = document.querySelector("#bag-part-filter");
              if (!pSel) return false;
              const opt = Array.from(pSel.options).find(o => re.test(o.value + " " + o.textContent));
              if (!opt) return false;
              pSel.value = opt.value;
              pSel.dispatchEvent(new Event("change", { bubbles: true }));
              return true;
            }, { hid: h.id, reSrc: pm.partRe.source });
            if (!filterOk) continue;
            for (let w = 0; w < 4; w++) {
              await page.waitForTimeout(260);
              const curFirst = await page.evaluate(() => document.querySelector("#bag-items button")?.getAttribute("title") || "");
              if (curFirst && curFirst !== prevFirstTitle) break;
            }
            await page.waitForTimeout(180);

            const candIndices = await page.evaluate(({ curScore, role }) => {
              const RAR_W = { common: 0, fine: 20, rare: 45, epic: 75, legendary: 115, mythic: 150, limited: 150 };
              const scoreTip = (fullTip, rar) => {
                const lines = String(fullTip || "").split("\n");
                const head = lines[0] || "";
                const lvM = head.match(/Lv\.?\s*(\d+)/i);
                const lv = lvM ? parseInt(lvM[1], 10) : 0;
                const upM = head.match(/\+(\d+)/);
                const up = upM ? parseInt(upM[1], 10) : 0;
                let statSc = 0;
                for (let i = 1; i < lines.length; i++) {
                  const m = lines[i].match(/([^\d+\-:：]+?)\s*[+:：]?\s*([0-9]+(?:\.[0-9]+)?)/);
                  if (!m) continue;
                  const k = m[1].trim();
                  const v = parseFloat(m[2]) || 0;
                  if (role === "phys") {
                    if (/物理攻击/.test(k)) statSc += v * 3.0;
                    else if (/攻击增幅|物理暴击/.test(k)) statSc += v * 2.8;
                    else if (/暴击伤害|攻击速度|物理穿甲|伤害吸血/.test(k)) statSc += v * 2.0;
                    else if (/元素附伤|冷却缩减/.test(k)) statSc += v * 1.4;
                    else if (/生命上限/.test(k)) statSc += v * 0.12;
                    else if (/防御|减伤/.test(k)) statSc += v * 0.45;
                  } else if (role === "magic") {
                    if (/法术攻击/.test(k)) statSc += v * 3.0;
                    else if (/法术强度|法术暴击/.test(k)) statSc += v * 2.8;
                    else if (/暴击伤害|施法速度|法术穿透|冷却缩减/.test(k)) statSc += v * 2.1;
                    else if (/元素附伤|法力回复/.test(k)) statSc += v * 1.4;
                    else if (/生命上限/.test(k)) statSc += v * 0.12;
                    else if (/防御|减伤/.test(k)) statSc += v * 0.45;
                  } else if (role === "tank") {
                    if (/装备减伤/.test(k)) statSc += v * 4.0;
                    else if (/物理防御|法术防御/.test(k)) statSc += v * 2.2;
                    else if (/生命回复|伤害吸血/.test(k)) statSc += v * 2.0;
                    else if (/物理攻击/.test(k)) statSc += v * 1.5;
                    else if (/生命上限/.test(k)) statSc += v * 0.45;
                  } else {
                    if (/治疗强度/.test(k)) statSc += v * 3.8;
                    else if (/冷却缩减|法力回复/.test(k)) statSc += v * 2.8;
                    else if (/法术攻击|法术强度/.test(k)) statSc += v * 2.2;
                    else if (/生命上限/.test(k)) statSc += v * 0.25;
                    else if (/防御|减伤/.test(k)) statSc += v * 0.8;
                  }
                  if (/幸运值/.test(k)) statSc += v * 1.5;
                }
                return { lv, sc: lv > 0 ? Math.round(lv * 6 + (RAR_W[rar] || 0) + up * 12 + statSc) : -1, head };
              };
              const tiles = Array.from(document.querySelectorAll("#bag-items button"));
              const scored = [];
              const minGain = curScore > 0 ? Math.max(15, Math.round(curScore * 0.08)) : 1;
              tiles.forEach((t, idx) => {
                if (t.disabled || t.hidden || t.getBoundingClientRect().width < 20) return;
                const tip = (t.getAttribute("data-equipment-tip") || t.getAttribute("title") || "");
                if (t.querySelector(".ws-worn-badge") || /已穿戴/.test(tip)) return;
                const rar = (t.getAttribute("data-rarity") || "").toLowerCase();
                const res = scoreTip(tip, rar);
                if (res.lv <= 0) return;
                if (res.sc >= curScore + minGain) {
                  scored.push({ idx, sc: res.sc, lv: res.lv, rar, head: res.head });
                }
              });
              scored.sort((a, b) => b.sc - a.sc);
              return scored.slice(0, 4);
            }, { curScore: cur.score, role: heroRole });

            for (const c of candIndices) {
              const equippedName = await page.evaluate(async ({ idx, expectSlot, curMap, candSc }) => {
                const tiles = Array.from(document.querySelectorAll("#bag-items button"));
                const tile = tiles[idx];
                if (!tile) return "";
                tile.click();
                await new Promise(r => setTimeout(r, 380));
                const eqBtn = document.querySelector("#bag-equip");
                if (!eqBtn || eqBtn.disabled) return "";
                const btnTxt = (eqBtn.textContent || "").trim();
                if (/已装备/.test(btnTxt)) return "";
                const targetSlot = (eqBtn.getAttribute("data-target-slot") || "").toLowerCase();
                const slotMatch = targetSlot === expectSlot || (/^ring/.test(expectSlot) && /^ring/.test(targetSlot));
                if (!targetSlot || !slotMatch) return "";
                const detTxt = (document.querySelector("#bag-detail")?.textContent || "");
                if (/无法使用此武器|等级不足|不可穿戴/.test(detTxt)) return "";
                const head = (tile.getAttribute("title") || "").split("\n")[0];
                const realCur = curMap[targetSlot];
                const minGain = (realCur && realCur.score > 0) ? Math.max(15, Math.round(realCur.score * 0.08)) : 1;
                if (realCur && realCur.occupied && candSc < realCur.score + minGain) return "";
                eqBtn.click();
                await new Promise(r => setTimeout(r, 300));
                return head;
              }, { idx: c.idx, expectSlot: pm.slot, curMap: curGear, candSc: c.sc });
              if (equippedName) {
                swappedList.push(`${h.name}${pm.slot}:Lv.${cur.lv}→${equippedName}`);
                curGear[pm.slot] = { occupied: true, lv: c.lv, rar: c.rar, score: c.sc, tip: equippedName };
                await dismissConfirmPopup(true);
                await page.waitForTimeout(250);
                break;
              }
            }
          }
          // 恢复部位筛选并确保「人物」面板保持打开（绝不误点已是 aria-pressed="true" 的 toggle 按钮！）
          await page.evaluate(() => {
            const pSel = document.querySelector("#bag-part-filter");
            if (pSel && pSel.value !== "all") { pSel.value = "all"; pSel.dispatchEvent(new Event("change", { bubbles: true })); }
            const toggleGear = document.querySelector('button[data-gear-toggle="gear"]');
            if (toggleGear && !toggleGear.disabled && toggleGear.getAttribute("aria-pressed") !== "true") {
              toggleGear.click();
            } else if (!toggleGear) {
              const pTab = Array.from(document.querySelectorAll(".ws-content button, .gear-panel button"))
                .find(b => !b.disabled && /^人物$/.test((b.textContent || "").trim()) && b.getAttribute("aria-pressed") !== "true");
              if (pTab) pTab.click();
            }
          });
          await page.waitForTimeout(300);
          const sumInfo = await page.evaluate(() => {
            const getInfo = (sk) => {
              const b = document.querySelector(`#character-panel button[data-bag-slot="${sk}"]`);
              const t = b ? (b.getAttribute("data-equipment-tip") || b.getAttribute("title") || "").split("\n")[0] : "";
              const m = t.match(/Lv\.?\s*(\d+)/i);
              const r = b ? (b.getAttribute("data-rarity") || "") : "";
              const rCn = { common: "白", fine: "绿", rare: "蓝", epic: "紫", legendary: "橙" }[r] || "";
              return { txt: m ? `${rCn}Lv.${m[1]}` : "空", lv: m ? parseInt(m[1], 10) : 0 };
            };
            const w = getInfo("weapon");
            const wBtn = document.querySelector('#character-panel button[data-bag-slot="weapon"]');
            const wTip = wBtn ? (wBtn.getAttribute("data-equipment-tip") || wBtn.getAttribute("title") || "").split("\n")[0].trim() : "";
            return {
              wepLv: w.lv,
              wepTip: wTip,
              txt: `武${w.txt}/副${getInfo("offhand").txt}/甲${getInfo("armor").txt}/头${getInfo("helmet").txt}/腿${getInfo("legs").txt}/靴${getInfo("boots").txt}`,
            };
          });
          if (sumInfo.wepLv > 0) heroWepLvs.push(sumInfo.wepLv);
          if (!ctx.cfg.s1HeroWeapons || typeof ctx.cfg.s1HeroWeapons !== "object") ctx.cfg.s1HeroWeapons = {};
          ctx.cfg.s1HeroWeapons[h.name] = { lv: sumInfo.wepLv, tip: sumInfo.wepTip || "" };
          heroGearSummary.push(`${h.name}(${sumInfo.txt})`);
        }
        if (heroWepLvs.length > 0) {
          const avgW = Math.round((heroWepLvs.reduce((a, b) => a + b, 0) / heroWepLvs.length) * 10) / 10;
          ctx.cfg.s1AvgWeaponLv = avgW;
          ctx.saveConfig();
        }
        if (swappedList.length > 0) {
          log(`⚔🛡 [逐部位高阶换装] 已给全队换上 ${swappedList.length} 件更高级装备：${swappedList.join(" · ")}！`);
        }
        if (heroGearSummary.length > 0) {
          log(`📋 [4人实时装等] ${heroGearSummary.join(" | ")}${ctx.cfg.s1AvgWeaponLv ? `（武器均级 Lv.${ctx.cfg.s1AvgWeaponLv}）` : ""}`);
        }
      } catch (e) {
        log("⚠ [逐部位换装] 异常：" + String(e && e.message || e), "WARN");
      }

      // v2.48.0 全队核心装备自动安全强化（修复切人失效 + 精准区分「强化」页签 vs 执行强化按钮！）
      const curCopEnh = Number((ctx.runtime.marketData && ctx.runtime.marketData.copper) || 0);
      if (curCopEnh >= 2500 && Date.now() - (ctx.runtime._lastEnhanceAt || 0) > 600000) {
        try {
          await page.evaluate(() => {
            const gTab = document.querySelector('.ws-tabs button[data-ws-go="gear"]');
            if (gTab && !gTab.disabled) gTab.click();
          });
          await page.waitForTimeout(550);
          const enhancePlan = [
            { id: "5", name: "磐玥", slots: ["armor", "weapon", "helmet", "legs", "offhand"] },
            { id: "0", name: "烬", slots: ["weapon", "armor", "helmet", "offhand"] },
            { id: "1", name: "霜", slots: ["weapon", "armor", "helmet", "offhand"] },
            { id: "7", name: "祈禾", slots: ["weapon", "armor", "helmet"] },
          ];
          const SLOT_CN = { weapon: "武器", offhand: "副手", armor: "胸甲", helmet: "头盔", legs: "护腿", gloves: "护手", boots: "靴子" };
          let totalEnhDone = 0;
          let anyScanned = false;
          const enhSummary = [];

          for (const h of enhancePlan) {
            if (totalEnhDone >= 8) break;
            let switchedOk = false;
            for (let sw = 0; sw < 3; sw++) {
              await page.evaluate(({ id, name }) => {
                const hb = document.querySelector(`aside.ws-roster button[data-ws-hero="${id}"]`)
                  || Array.from(document.querySelectorAll('aside.ws-roster button')).find(b => ((b.getAttribute("title") || "") + (b.textContent || "")).includes(name));
                if (hb) hb.click();
                const bb = document.querySelector(`#bag-roster button[data-bag-character="${id}"]`);
                if (bb && bb.getAttribute("aria-pressed") !== "true") bb.click();
              }, h);
              await page.waitForTimeout(350);
              const curF = await page.evaluate(() => document.querySelector("#character-panel")?.getAttribute("data-folio-hero") || "");
              if (curF === h.id) { switchedOk = true; break; }
            }
            if (!switchedOk) continue;

            for (const slotKey of h.slots) {
              if (totalEnhDone >= 8) break;
              const slotMeta = await page.evaluate((sk) => {
                const btn = document.querySelector(`#character-panel button[data-bag-slot="${sk}"]`)
                  || document.querySelector(`button[data-bag-slot="${sk}"]`);
                if (!btn || !btn.classList.contains("ws-occupied-slot")) return null;
                const rar = (btn.getAttribute("data-rarity") || "").toLowerCase();
                const lvTxt = (btn.querySelector(".ws-item-level")?.textContent || btn.getAttribute("title") || "");
                const lvM = lvTxt.match(/Lv\.?\s*(\d+)/i);
                const itemLv = lvM ? parseInt(lvM[1], 10) : 1;
                const enhTxt = (btn.querySelector(".ws-enhancement")?.textContent || "");
                const enhM = enhTxt.match(/\+(\d+)/);
                const curEnh = enhM ? parseInt(enhM[1], 10) : 0;
                const rule = (rar === "epic" || rar === "legendary" || rar === "mythic" || rar === "limited")
                  ? { target: 5, maxCost: 1500, minLv: 1 }
                  : rar === "rare"
                    ? { target: itemLv >= 10 ? 3 : 2, maxCost: 650, minLv: 5 }
                    : rar === "fine"
                      ? { target: 2, maxCost: 250, minLv: 5 }
                      : { target: 0, maxCost: 0, minLv: 999 };
                if (rule.target <= 0 || itemLv < rule.minLv || curEnh >= rule.target) {
                  return { skip: true, rar, itemLv, curEnh, target: rule.target };
                }
                btn.click();
                return { skip: false, rar, itemLv, curEnh, target: rule.target, maxCost: rule.maxCost };
              }, slotKey);

              if (!slotMeta) continue;
              anyScanned = true;
              if (slotMeta.skip) continue;

              await page.waitForTimeout(450);
              // 点击详情区「强化」子页签（使用真实属性 button[data-loadout-preview="enhance"]）
              await page.evaluate(() => {
                const fTab = document.querySelector('button[data-loadout-preview="enhance"]');
                if (fTab && !fTab.disabled) fTab.click();
              });
              await page.waitForTimeout(450);

              let slotDone = 0;
              const maxSteps = Math.min(3, slotMeta.target - slotMeta.curEnh, 8 - totalEnhDone);
              for (let step = 0; step < maxSteps; step++) {
                const check = await page.evaluate(({ targetLv, maxCost }) => {
                  const box = document.querySelector('#forge-inline')
                    || Array.from(document.querySelectorAll("#bag-detail, .gear-item-detail, .rpg-bag-detail")).find(el => !el.hidden && el.getBoundingClientRect().width > 100)
                    || document.body;
                  const txt = (box.textContent || "").replace(/\s+/g, " ");
                  const costSection = (txt.match(/(?:消耗|费用|强化)[\s\S]{0,80}/) || [txt])[0];
                  if (/金币|gold/i.test(costSection) && !/铜币|铜钱/.test(costSection)) return { ok: false, reason: "gold_only" };
                  const lvM = txt.match(/强化\s*\+(\d+)\s*→\s*\+(\d+)/) || txt.match(/当前强化\s*\+(\d+)/);
                  const curLv = lvM ? parseInt(lvM[1], 10) : 0;
                  if (curLv >= targetLv) return { ok: false, reason: "reached_target", curLv };
                  const costM = costSection.match(/(\d[\d,]*)\s*(?:铜币|铜钱)/);
                  const cost = costM ? parseInt(costM[1].replace(/,/g, ""), 10) : 0;
                  if (cost > maxCost) return { ok: false, reason: "too_expensive", cost };
                  const candBtns = Array.from(box.querySelectorAll("button")).filter(b => {
                    if (b.disabled || b.hidden) return false;
                    const st = window.getComputedStyle(b);
                    if (st.display === "none" || st.visibility === "hidden") return false;
                    const r = b.getBoundingClientRect();
                    return r.width > 20 && r.height > 14;
                  });
                  // 优先点明确的「强化装备 / 立即强化 / 开始强化 / 强化 +N / 强化一次」，若只有「强化」则点最后一个非页签按钮！
                  const btn = candBtns.find(b => /^(强化装备|立即强化|开始强化|强化一次|确认强化|强化\s*\+)/.test((b.textContent || "").trim()))
                    || (() => {
                      const exacts = candBtns.filter(b => /^强化$/.test((b.textContent || "").trim()));
                      return exacts.length >= 2 ? exacts[exacts.length - 1] : null;
                    })();
                  if (!btn) return { ok: false, reason: "no_btn", curLv, btns: candBtns.map(b => (b.textContent || "").trim()).slice(0, 12) };
                  btn.click();
                  return { ok: true, curLv, cost, btnTxt: (btn.textContent || "").trim() };
                }, { targetLv: slotMeta.target, maxCost: slotMeta.maxCost });
                if (!check.ok) {
                  if (step === 0 && !ctx.runtime._enhMissLoggedV248 && check.reason === "no_btn") {
                    ctx.runtime._enhMissLoggedV248 = true;
                    await captureDebug(ctx, "enhance_tab_inspect");
                    log(`ℹ [强化探针] ${h.name}${SLOT_CN[slotKey]} 未找到执行按钮，当前按钮：${(check.btns || []).join(" / ")}`);
                  }
                  break;
                }
                await page.waitForTimeout(380);
                await dismissConfirmPopup(true);
                slotDone++;
                totalEnhDone++;
                await page.waitForTimeout(550);
              }
              if (slotDone > 0) {
                enhSummary.push(`${h.name}${SLOT_CN[slotKey] || slotKey}+${slotDone}`);
              }

              // v2.38.0 空宝石槽自动免费镶嵌
              const hasEmptyGem = await page.evaluate((sk) => {
                const btn = document.querySelector(`#character-panel button[data-bag-slot="${sk}"]`)
                  || document.querySelector(`button[data-bag-slot="${sk}"]`);
                const gm = btn && btn.querySelector('.ew-gem-marks[aria-label*="宝石槽"]');
                const m = gm && (gm.getAttribute("aria-label") || "").match(/宝石槽\s*(\d+)\s*\/\s*(\d+)/);
                return !!(m && parseInt(m[1], 10) < parseInt(m[2], 10));
              }, slotKey);
              if (hasEmptyGem) {
                await page.evaluate(() => {
                  const det = Array.from(document.querySelectorAll("#bag-detail, .gear-item-detail, .rpg-bag-detail"))
                    .find(el => !el.hidden && el.getBoundingClientRect().width > 100) || document;
                  const gTab = Array.from(det.querySelectorAll('button, [role="tab"]')).find(b => !b.disabled && /^(宝石|镶嵌|宝石镶嵌)$/.test((b.textContent || "").trim()));
                  if (gTab) gTab.click();
                });
                await page.waitForTimeout(380);
                const socketed = await page.evaluate(() => {
                  const box = document.querySelector('#forge-inline')
                    || Array.from(document.querySelectorAll("#bag-detail, .gear-item-detail, .rpg-bag-detail")).find(el => !el.hidden && el.getBoundingClientRect().width > 100)
                    || document.body;
                  const btns = Array.from(box.querySelectorAll("button")).filter(b => !b.disabled && !b.hidden && b.getBoundingClientRect().width > 20 && /^(镶嵌|一键镶嵌|装入宝石|嵌入)$/.test((b.textContent || "").trim()));
                  const btn = btns.length >= 2 ? btns[btns.length - 1] : btns.find(b => /^(一键镶嵌|装入宝石|嵌入)$/.test((b.textContent || "").trim()));
                  if (btn) { btn.click(); return true; }
                  return false;
                });
                if (socketed) {
                  await page.waitForTimeout(350);
                  await dismissConfirmPopup(true);
                  enhSummary.push(`${h.name}${SLOT_CN[slotKey] || slotKey}嵌宝石`);
                }
              }
            }
          }
          if (anyScanned) ctx.runtime._lastEnhanceAt = Date.now();
          if (totalEnhDone > 0) {
            log(`🔨 [全队核心装备强化] 本次共安全强化 ${totalEnhDone} 次（${enhSummary.join(" · ")}），攻防全面跟上！`);
          } else if (anyScanned && !ctx.runtime._enhDiagLoggedV248) {
            ctx.runtime._enhDiagLoggedV248 = true;
            log(`ℹ [装备强化检查] 本轮已扫描全队核心槽位，暂无需强化项`);
          }
        } catch (e) { }
      }
    }

    const wasForced = !!ctx.runtime._forceSalvageNow;
    if (cfg.autoSalvage || wasForced) {
      ctx.runtime._forceSalvageNow = false;
      await page.evaluate(() => {
        const el = document.querySelector('.ws-tabs button[data-ws-go="gear"], .ws-tabs button[data-ws-go="bag"]');
        if (el) el.click();
      });
      await page.waitForTimeout(550);

      let bagInfo = await page.evaluate(() => {
        const el = document.querySelector("span.ew-warehouse-count, .bag-capacity, .warehouse-count");
        if (el) {
          const m = (el.textContent || "").match(/(\d+)\s*\/\s*(\d+)/);
          if (m) return { used: parseInt(m[1], 10), max: parseInt(m[2], 10) };
        }
        return null;
      });
      // 若在「装备」页未找到批量回收按钮，尝试切到「行囊」页
      const hasMultiHere = await page.evaluate(() => !!document.querySelector("#multi-sale-toggle"));
      if (!hasMultiHere) {
        await page.evaluate(() => {
          const el = document.querySelector('.ws-tabs button[data-ws-go="bag"]');
          if (el) el.click();
        });
        await page.waitForTimeout(550);
        if (!bagInfo) {
          bagInfo = await page.evaluate(() => {
            const el = document.querySelector("span.ew-warehouse-count, .bag-capacity, .warehouse-count");
            if (el) {
              const m = (el.textContent || "").match(/(\d+)\s*\/\s*(\d+)/);
              if (m) return { used: parseInt(m[1], 10), max: parseInt(m[2], 10) };
            }
            return null;
          });
        }
      }

      // v2.58.0 降低低级淘汰装清理触发线：只要背包 ≥ 80 件（不再死等堆到 216/300！），每次整备都自动回收淘汰低级白/绿装 + 远落后于当前等级的蓝装！
      const dynThreshold = bagInfo ? Math.min(cfg.salvageThreshold || 240, 80) : 0;
      const shouldSalvage = wasForced || !bagInfo || bagInfo.used >= dynThreshold;
      const includeBlue = true;
      if (shouldSalvage) {
        // v2.58.0 一次性脱下 4 名替补英雄（岚2/胧3/曜翎4/铃铆6，绝不碰主力 4 人！）身上的淘汰旧装备，避免打着绿色 ✓ 导致无法回收占背包！
        if (!cfg.s1V2580BenchUnequipDone) {
          cfg.s1V2580BenchUnequipDone = true;
          saveConfig();
          try {
            const benchIds = ["2", "3", "4", "6"];
            let unequippedCnt = 0;
            for (const bid of benchIds) {
              const switched = await page.evaluate((id) => {
                const b = document.querySelector(`#bag-roster button[data-bag-character="${id}"]`);
                if (b && !b.disabled) { b.click(); return true; }
                return false;
              }, bid);
              if (!switched) continue;
              await page.waitForTimeout(380);
              const didStrip = await page.evaluate(() => {
                const cp = document.querySelector("#character-panel");
                if (!cp) return false;
                const btn = Array.from(cp.querySelectorAll("button")).find(b => !b.disabled && /^卸装$/.test((b.textContent || "").trim()));
                if (btn) { btn.click(); return true; }
                return false;
              });
              if (didStrip) {
                unequippedCnt++;
                await page.waitForTimeout(350);
                await dismissConfirmPopup(true);
                await page.waitForTimeout(300);
              }
            }
            if (unequippedCnt > 0) {
              log(`🧹 [替补旧装释放] 已自动脱下 ${unequippedCnt} 名未上阵替补英雄身上的淘汰低级装，立刻一并回收换铜钱！`);
            }
          } catch (e) { }
        }
        // 先统计背包内未穿戴装备的品质分布，精准看清是什么占满了格子！
        const dist = await page.evaluate(() => {
          const items = Array.from(document.querySelectorAll("button.bag-item.ws-rarity-item, button.bag-item"));
          const d = { total: items.length, eq: 0, common: 0, fine: 0, rare: 0, epic: 0, other: 0 };
          for (const it of items) {
            const rar = it.getAttribute("data-rarity") || "";
            const equipped = it.classList.contains("ws-item-equipped") || /已装备/.test(it.textContent || "");
            if (equipped) { d.eq++; continue; }
            if (rar === "common") d.common++;
            else if (rar === "fine") d.fine++;
            else if (rar === "rare") d.rare++;
            else if (rar === "epic") d.epic++;
            else d.other++;
          }
          return d;
        });
        const needEpic = wasForced && (dist.common + dist.fine + dist.rare < 10) && dist.epic > 20;
        log(`🧹 背包清理（${bagInfo ? `${bagInfo.used}/${bagInfo.max}` : "强制整理"} · 共${dist.total}格：已穿${dist.eq}/白${dist.common}/绿${dist.fine}/蓝${dist.rare}/紫${dist.epic}/他${dist.other}），回收未穿戴${needEpic ? "白/绿/蓝/多余紫" : (includeBlue ? "白/绿/蓝" : "白/绿")}装…`);
        const enteredMulti = await page.evaluate(() => {
          const b = document.querySelector("#multi-sale-toggle");
          if (b && b.getAttribute("aria-pressed") !== "true") { b.click(); return true; }
          return !!(b && b.getAttribute("aria-pressed") === "true");
        });
        if (enteredMulti) {
          await page.waitForTimeout(450);
          // 先确保「全部」分类与「全部角色」选中
          await page.evaluate(() => {
            const allBtn = Array.from(document.querySelectorAll("#bag-filters button")).find(b => /^全部$/.test((b.textContent || "").trim()));
            if (allBtn && !allBtn.disabled) allBtn.click();
            const hf = document.querySelector("#bag-hero-filter");
            if (hf && hf.value !== "all") { hf.value = "all"; hf.dispatchEvent(new Event("change", { bubbles: true })); }
          });
          await page.waitForTimeout(350);

          // v2.78.2 根治 300/300 清不掉的死锁 Bug！
          //  - 此前 v2.58.1 在 Lv.<22 时把 #bag-level-max 硬锁死为 9，导致第 2 章掉落的 200+ 件 Lv.10~18 白/绿垃圾装全被过滤掉永远清不掉！
          //  - 整备阶段已经跑完官方「一键配装」，4 人能穿的好装都已穿在身上（已穿戴装备系统自动免疫回收）；
          //  - 因此：未穿戴白装/绿装一律不设等级上限(清空 #bag-level-max)全部清干净；仅蓝装设上限(队均-3级)保留近等级蓝装备战 Lv.20 转职！
          const teamLvsS = (ctx.runtime.snap && Array.isArray(ctx.runtime.snap.heroLvs) && ctx.runtime.snap.heroLvs.length > 0) ? ctx.runtime.snap.heroLvs : [Math.round(ctx.runtime.lastKnownAvgLv || 18)];
          const maxLvS = Math.max(...teamLvsS);
          const setBagLevelMax = async (capStr) => {
            await page.evaluate((val) => {
              const inp = document.querySelector("#bag-level-max");
              if (inp && !inp.disabled && String(inp.value || "") !== String(val)) {
                const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
                if (setter) setter.call(inp, String(val));
                else inp.value = String(val);
                inp.dispatchEvent(new Event("input", { bubbles: true }));
                inp.dispatchEvent(new Event("change", { bubbles: true }));
              }
            }, capStr);
            await page.waitForTimeout(500); // native-client.mjs 对 #bag-level-max 有 250ms 防抖 + 远程渲染，等 500ms 确保生效！
          };
          await setBagLevelMax("");

          // v2.54.0 绑定 Playwright 原生 confirm 弹窗自动确认器（只放行「回收/出售/确认/批量」，严禁放行「丢弃/销毁/删除角色」！）
          // 根治此前 Playwright 默认取消 window.confirm() 导致 #multi-sale-submit「回收 · 2.27K 铜钱」静默失败、111件绿装反复假清理的致命漏钱 Bug！
          if (!page._ewDialogBound) {
            page._ewDialogBound = true;
            page.on("dialog", async (dialog) => {
              const msg = String(dialog.message() || "");
              try {
                if (/回收|出售|卖掉|批量|拆解|确认|确定|处理/.test(msg) && !/丢弃|销毁|删除角色|重置账号|解散/.test(msg)) {
                  ctx.runtime._lastNativeDialogAccepted = `${dialog.type()}:${msg.slice(0, 30)}`;
                  await dialog.accept();
                } else {
                  await dialog.dismiss();
                }
              } catch (e) { }
            });
          }

          // v2.54.0 官方按品质全页回收：精准点击品质下拉选择「普通/精良」→ 点 #multi-sale-all → 点 #multi-sale-submit 回收并确认原生/DOM 弹窗！
          const rarities = includeBlue ? ["common", "fine", "rare"] : ["common", "fine"];
          const rarLabel = { common: "白装", fine: "绿装", rare: "蓝装" };
          const rarOptText = { common: "普通", fine: "精良", rare: "稀有" };
          let totalBatches = 0;
          for (const rar of rarities) {
            await dismissConfirmPopup(false);
            // 先清空上次勾选
            await page.evaluate(() => { const cl = document.querySelector("#multi-sale-clear"); if (cl && !cl.disabled) cl.click(); });
            await page.waitForTimeout(200);
            // v2.55.0 用 Playwright 真实鼠标点击(isTrusted:true) 操作 #bag-quality-multi，彻底解决 remote-key 按钮合成 click 无效的问题！
            let setOk = false;
            try {
              const hasQDet = await page.locator("#bag-quality-multi").count();
              if (hasQDet > 0) {
                const isOpen = await page.evaluate(() => !!document.querySelector("#bag-quality-multi")?.open);
                if (!isOpen) {
                  await page.locator("#bag-quality-multi summary").first().click({ timeout: 2000 }).catch(() => {});
                  await page.waitForTimeout(200);
                }
                const allPressed = await page.evaluate(() => document.querySelector('#bag-quality-multi button[data-quality-toggle="all"]')?.getAttribute("aria-pressed") === "true");
                if (!allPressed) {
                  await page.locator('#bag-quality-multi button[data-quality-toggle="all"]').first().click({ timeout: 2000 }).catch(() => {});
                  await page.waitForTimeout(200);
                }
                await page.locator(`#bag-quality-multi button[data-quality-toggle="${rar}"]`).first().click({ timeout: 2000 });
                await page.waitForTimeout(220);
                await page.evaluate(() => { const d = document.querySelector("#bag-quality-multi"); if (d) d.open = false; });
                setOk = true;
              }
            } catch (e) { }
            if (!setOk) {
              setOk = await page.evaluate((val) => {
                const sel = document.querySelector("#bag-quality");
                if (!sel) return false;
                sel.value = val;
                sel.dispatchEvent(new Event("input", { bubbles: true }));
                sel.dispatchEvent(new Event("change", { bubbles: true }));
                return true;
              }, rar);
            }
            if (!setOk) break;
            await page.waitForTimeout(450);

            // 蓝装保护：未穿戴蓝装仅回收 ≤ (队均-3) 级的淘汰蓝装（保留近等级蓝装供 Lv.20 转职换装）；白/绿装清空上限全部清净！
            if (rar === "rare") {
              const blueCap = Math.max(8, maxLvS - 3);
              await setBagLevelMax(String(blueCap));
            } else {
              await setBagLevelMax("");
            }

            // 点击 #multi-sale-all（用真实鼠标点击全选当前品质的可回收装备）
            let allClicked = false;
            try {
              const allBtnLoc = page.locator("#multi-sale-all").first();
              if (await allBtnLoc.count() > 0 && await allBtnLoc.isEnabled()) {
                await allBtnLoc.click({ timeout: 2000 });
                allClicked = true;
              }
            } catch (e) { }
            if (!allClicked) continue;
            await page.waitForTimeout(550);

            // 确保右侧切到「装备」选中清单页签（修复首轮白装时右侧仍停在「人物」导致 #multi-sale-submit 不可见、跳过白装的 Bug！）
            const subVisNow = await page.locator("#multi-sale-submit").first().isVisible().catch(() => false);
            if (!subVisNow) {
              await page.evaluate(() => {
                const eqTab = Array.from(document.querySelectorAll(".ws-content button, #character-panel button, [role='tab']"))
                  .find(b => !b.disabled && !b.closest(".ws-tabs") && !b.closest("#bag-filters") && /^装备$/.test((b.textContent || "").trim()));
                if (eqTab) eqTab.click();
              });
              await page.waitForTimeout(380);
            }

            const afterSummary = await page.evaluate(() => (document.querySelector("#multi-sale small")?.textContent || "").trim());
            const mCnt = afterSummary.match(/已选\s*(\d+)/);
            const picked = mCnt ? parseInt(mCnt[1], 10) : 0;
            if (picked <= 0) continue;

            // 点击右下角多选操作区的 #multi-sale-submit（「回收 · N 铜钱」，优先真实鼠标点击 + 兼容二段确认按钮！）
            ctx.runtime._lastNativeDialogAccepted = "";
            let soldText = "";
            try {
              const subLoc = page.locator("#multi-sale-submit").first();
              if (await subLoc.count() > 0 && await subLoc.isVisible()) {
                soldText = ((await subLoc.textContent()) || "").trim();
                await subLoc.click({ timeout: 2500 });
              }
            } catch (e) { }
            if (!soldText) {
              soldText = await page.evaluate(() => {
                const okBtn = document.querySelector("#multi-sale-submit")
                  || Array.from(document.querySelectorAll("button")).find(b => !b.disabled && !b.hidden && b.getBoundingClientRect().width > 0 && /^回收\s*·\s*\d+/.test((b.textContent || "").trim()));
                if (okBtn) { okBtn.click(); return (okBtn.textContent || "").trim(); }
                return "";
              });
            }
            if (soldText) {
              // 轮询最多 1.8 秒等待回收二次确认框/二段按钮出现（支持原生 confirm + DOM 弹窗 + 按钮文本变「确认回收」二段点！）
              let popRes = ctx.runtime._lastNativeDialogAccepted || "";
              for (let w = 0; w < 6 && !popRes; w++) {
                await page.waitForTimeout(300);
                if (ctx.runtime._lastNativeDialogAccepted) {
                  popRes = ctx.runtime._lastNativeDialogAccepted;
                  break;
                }
                const subAfterTxt = await page.evaluate(() => (document.querySelector("#multi-sale-submit")?.textContent || "").trim());
                if (subAfterTxt && subAfterTxt !== soldText && /确认|再次|确定/.test(subAfterTxt)) {
                  await page.locator("#multi-sale-submit").first().click({ timeout: 2000 }).catch(() => {});
                  popRes = "二段按钮:" + subAfterTxt;
                  break;
                }
                popRes = await dismissConfirmPopup(true);
              }
              await page.waitForTimeout(550);
              const remSummary = await page.evaluate(() => (document.querySelector("#multi-sale small")?.textContent || "").trim());
              const remM = remSummary.match(/已选\s*(\d+)/);
              const remCnt = remM ? parseInt(remM[1], 10) : 0;
              if (!popRes && remCnt > 0) {
                const diagTxt = await page.evaluate(() => {
                  const visDlgs = Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], .modal, .toast, [class*="toast"], [class*="confirm"], [class*="notice"]'))
                    .filter(el => !el.hidden && !el.classList.contains("wallet-panel") && !el.closest(".native-gear-window") && el.getBoundingClientRect().width > 20);
                  return visDlgs.map(el => (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 100)).filter(Boolean).join(" | ");
                });
                if (!ctx.runtime._recycleDiagV255) {
                  ctx.runtime._recycleDiagV255 = true;
                  await captureDebug(ctx, "recycle_after_click");
                }
                if (diagTxt) log(`ℹ [回收排障] 点回收后浮层：${diagTxt}`);
              }
              totalBatches++;
              log(`💰 [按品质全页回收] ${rarLabel[rar] || rar} ×${picked} 件（${soldText} · 确认=${popRes || (remCnt === 0 ? "直出成功" : "待确认/剩" + remCnt)}）！`);
              await page.waitForTimeout(550);
            }
          }

          // 恢复品质筛选（#bag-quality-multi 点回「全部品质」）与等级上限为默认，并退出多选模式
          await page.evaluate(() => {
            const qDet = document.querySelector("#bag-quality-multi");
            if (qDet) {
              const allBtn = qDet.querySelector('button[data-quality-toggle="all"]');
              if (allBtn && allBtn.getAttribute("aria-pressed") !== "true") allBtn.click();
              qDet.open = false;
            }
            const sel = document.querySelector("#bag-quality");
            if (sel && sel.value !== "all") { sel.value = "all"; sel.dispatchEvent(new Event("change", { bubbles: true })); }
            const maxInp = document.querySelector("#bag-level-max");
            if (maxInp && maxInp.value) {
              const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
              if (setter) setter.call(maxInp, "");
              else maxInp.value = "";
              maxInp.dispatchEvent(new Event("input", { bubbles: true }));
              maxInp.dispatchEvent(new Event("change", { bubbles: true }));
            }
            const b = document.querySelector("#multi-sale-toggle");
            if (b && b.getAttribute("aria-pressed") === "true") b.click();
          });
          await page.waitForTimeout(350);
          if (totalBatches > 0) {
            const afterBag = await page.evaluate(() => (document.querySelector("span.ew-warehouse-count")?.textContent || "").trim());
            if (afterBag) log(`✅ 背包清理完成，当前容量：${afterBag}`);
          }
        }
      }
    }

    // v2.47.0 进图补给自动装配：检查底部 R(血瓶) / T(能量瓶) / Y(道具3) / P(道具4)，有空槽立刻从行囊装入血蓝瓶与高价值战术道具(回春香+战鼓旗/震荡雷)！
    try {
      const supplyState = await page.evaluate(() => {
        const healEmpty = !!document.querySelector("button.skill.heal.empty");
        const enEmpty = !!document.querySelector("button.skill.energy-potion.empty");
        const tac0Empty = !!document.querySelector('button.tactical-quick[data-tactical-slot="0"].empty');
        const tac1Empty = !!document.querySelector('button.tactical-quick[data-tactical-slot="1"].empty');
        return { healEmpty, enEmpty, tac0Empty, tac1Empty };
      });
      if (supplyState.healEmpty || supplyState.enEmpty || supplyState.tac0Empty || supplyState.tac1Empty) {
        await page.evaluate(() => {
          const bagTab = document.querySelector('.ws-tabs button[data-ws-go="bag"]');
          if (bagTab && !bagTab.disabled) bagTab.click();
        });
        await page.waitForTimeout(550);
        const equippedLogs = [];

        // 1) 若血瓶(R)/能量瓶(T)为空，切到「药剂」页签检查血瓶·基础 / 蓝瓶·基础是否有「装入/携带/装备」按钮
        if (supplyState.healEmpty || supplyState.enEmpty) {
          await page.evaluate(() => {
            const btn = document.querySelector('#bag-filters button[data-bag-filter="consumable"]');
            if (btn && !btn.disabled) btn.click();
          });
          await page.waitForTimeout(450);
          for (const pot of [
            { need: supplyState.healEmpty, key: "health", name: "血瓶·基础" },
            { need: supplyState.enEmpty, key: "energy", name: "蓝瓶·基础" },
          ]) {
            if (!pot.need) continue;
            const res = await page.evaluate(async (p) => {
              const tile = document.querySelector(`#bag-items button[data-bag-item="${p.key}"]`)
                || Array.from(document.querySelectorAll("#bag-items button")).find(b => ((b.getAttribute("title") || "") + (b.textContent || "")).includes(p.name));
              if (!tile) return { ok: false, reason: "no_tile" };
              tile.click();
              await new Promise(r => setTimeout(r, 320));
              const detail = document.querySelector("#bag-detail");
              if (!detail) return { ok: false, reason: "no_detail" };
              const actBtn = Array.from(detail.querySelectorAll("button")).find(b => {
                if (b.disabled || b.hidden) return false;
                const t = (b.textContent || "").trim();
                return /^(配入道具栏|配入|装入|装备|携带|带入|设为快捷|装入道具|装入药剂)/.test(t) || b.hasAttribute("data-potion-equip") || b.hasAttribute("data-consumable-equip");
              });
              if (actBtn) { actBtn.click(); return { ok: true, btn: (actBtn.textContent || "").trim() }; }
              const btns = Array.from(detail.querySelectorAll("button")).map(b => (b.textContent || "").trim()).filter(Boolean).slice(0, 8);
              return { ok: false, reason: "no_equip_btn", btns };
            }, pot);
            if (res.ok) equippedLogs.push(`${pot.name}(${res.btn})`);
            else if (!ctx.runtime._potDetailLogged && res.btns) {
              ctx.runtime._potDetailLogged = true;
              log(`ℹ [药剂装配探针] ${pot.name} 详情按钮：${res.btns.join(" / ") || "无"}`);
            }
          }
        }

        // 2) v2.60.0 战术槽防空蓝优先配置：道具3(Y)=灵泉盏(团队回蓝!)→回春香(群奶)→护灯符(护盾)，道具4(P)=回春香/战鼓旗/震荡雷！
        if (supplyState.tac0Empty || supplyState.tac1Empty) {
          await page.evaluate(() => {
            const btn = document.querySelector('#bag-filters button[data-bag-filter="tactical"]');
            if (btn && !btn.disabled) btn.click();
          });
          await page.waitForTimeout(450);
          const slotPlans = [
            { need: supplyState.tac0Empty, idx: "0", picks: [{ key: "tactical-spring", name: "灵泉盏" }, { key: "tactical-incense", name: "回春香" }, { key: "tactical-ward", name: "护灯符" }] },
            { need: supplyState.tac1Empty, idx: "1", picks: [{ key: "tactical-incense", name: "回春香" }, { key: "tactical-banner", name: "战鼓旗" }, { key: "tactical-thunder", name: "震荡雷" }, { key: "tactical-sunder", name: "裂罡钉" }] },
          ];
          for (const sp of slotPlans) {
            if (!sp.need) continue;
            for (const pk of sp.picks) {
              const ok = await page.evaluate(async ({ key, idx }) => {
                const tile = document.querySelector(`#bag-items button[data-bag-item="${key}"]`);
                if (!tile || tile.disabled) return false;
                tile.click();
                await new Promise(r => setTimeout(r, 320));
                const eqBtn = document.querySelector(`#bag-detail button[data-tactical-equip][data-tactical-index="${idx}"]`)
                  || Array.from(document.querySelectorAll("#bag-detail button")).find(b => !b.disabled && new RegExp(`装入道具${Number(idx) + 3}`).test((b.textContent || "").trim()));
                if (eqBtn && !eqBtn.disabled) { eqBtn.click(); return true; }
                return false;
              }, { key: pk.key, idx: sp.idx });
              if (ok) {
                equippedLogs.push(`道具${Number(sp.idx) + 3}:${pk.name}`);
                await page.waitForTimeout(300);
                break;
              }
            }
          }
        }
        if (equippedLogs.length > 0) {
          log(`🧪 [进图补给已装配] 已自动装入 ${equippedLogs.join(" · ")}，副本容错与输出全面提升！`);
        }
      }

      // v2.51.0 0-PASS 自给自足提战：自动转化 ≥6 片图纸残片 + 自动学习行囊内未学装备/宝石图纸，解锁工坊直接自造高阶装备与史诗宝石！
      if (Date.now() - (ctx.runtime._lastBlueprintLearnAt || 0) > 600000) {
        ctx.runtime._lastBlueprintLearnAt = Date.now();
        await page.evaluate(() => {
          const bagTab = document.querySelector('.ws-tabs button[data-ws-go="bag"]');
          if (bagTab && !bagTab.disabled) bagTab.click();
        });
        await page.waitForTimeout(450);
        let convCnt = 0;
        let learnCnt = 0;
        // 1) 碎片页签：把 ≥6 片的图纸残片自动转化为成品图纸
        await page.evaluate(() => { document.querySelector('#bag-filters button[data-bag-filter="fragments"]')?.click(); });
        await page.waitForTimeout(400);
        for (let i = 0; i < 6; i++) {
          const did = await page.evaluate(async () => {
            const tiles = Array.from(document.querySelectorAll("#bag-items button")).filter(t => !t.disabled && t.getBoundingClientRect().width > 20);
            for (const t of tiles) {
              const stackM = ((t.textContent || "") + " " + (t.getAttribute("title") || "")).match(/[xX×]\s*(\d+)/);
              if (!stackM || parseInt(stackM[1], 10) < 6) continue;
              t.click();
              await new Promise(r => setTimeout(r, 300));
              const det = document.querySelector("#bag-detail");
              if (!det) continue;
              const btn = Array.from(det.querySelectorAll("button")).find(b => !b.disabled && !b.hidden && /^(转化|合成图纸|合成|兑换图纸|使用)/.test((b.textContent || "").trim()));
              if (btn) { btn.click(); return true; }
            }
            return false;
          });
          if (!did) break;
          await page.waitForTimeout(300);
          await dismissConfirmPopup(true);
          convCnt++;
          await page.waitForTimeout(350);
        }
        // 2) 图纸页签：自动学习行囊中未学的装备/宝石图纸
        await page.evaluate(() => { document.querySelector('#bag-filters button[data-bag-filter="recipes"]')?.click(); });
        await page.waitForTimeout(400);
        for (let i = 0; i < 8; i++) {
          const did = await page.evaluate(async () => {
            const tiles = Array.from(document.querySelectorAll("#bag-items button")).filter(t => !t.disabled && t.getBoundingClientRect().width > 20);
            for (const t of tiles) {
              t.click();
              await new Promise(r => setTimeout(r, 280));
              const det = document.querySelector("#bag-detail");
              if (!det) continue;
              const btn = Array.from(det.querySelectorAll("button")).find(b => !b.disabled && !b.hidden && /^(使用|学习|学习图纸|研习|使用图纸)$/.test((b.textContent || "").trim()));
              if (btn) { btn.click(); return true; }
            }
            return false;
          });
          if (!did) break;
          await page.waitForTimeout(300);
          await dismissConfirmPopup(true);
          learnCnt++;
          await page.waitForTimeout(350);
        }
        if (convCnt > 0 || learnCnt > 0) {
          log(`📜 [图纸自给提战] 已自动转化图纸残片 ${convCnt} 次、学习新图纸/史诗宝石配方 ${learnCnt} 张（工坊可直接自造）！`);
        }
      }
    } catch (e) { }

    await closeWorkspaceModals(page);
    return true;
  } catch (e) {
    log("⚠ 自动整备/清包异常：" + String(e.message || e), "WARN");
    await closeWorkspaceModals(page);
    return false;
  }
}

async function autoCheckGuide(ctx) {
  const { page, runtime, log } = ctx;
  try {
    // 若「游戏向导」尚未打开，先点击打开
    const alreadyOpen = await page.evaluate(() => !!document.querySelector("details.ew-guide-reward-disclosure"));
    if (!alreadyOpen) {
      const opened = await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll("button"));
        const gb = btns.find(b => /游戏向导|冒险向导|新手向导/.test((b.textContent || b.getAttribute("aria-label") || b.title || "").trim()) && !b.disabled);
        if (gb) { gb.click(); return true; }
        return false;
      });
      if (!opened) return false;
      await page.waitForTimeout(800);
    }

    // 展开「启程奖励」折叠面板 (details.ew-guide-reward-disclosure)
    await page.evaluate(() => {
      const d = document.querySelector("details.ew-guide-reward-disclosure");
      if (d && !d.open) {
        const sum = d.querySelector("summary");
        if (sum) sum.click();
        d.open = true;
      }
    });
    await page.waitForTimeout(500);

    // v2.56.1 全面巡检「游戏向导」全部阶段（启程奖励 + 入门/进阶/高手/成长目标）：凡有可领取奖励一律自动领，并一次性汇报全部剩余任务清单！
    const guideScan = await page.evaluate(() => {
      const dlg = document.querySelector("details.ew-guide-reward-disclosure")?.closest('[role="dialog"], .modal, section, div.rpg-window')
        || Array.from(document.querySelectorAll('[role="dialog"], .modal, section')).find(el => /游戏向导|冒险向导|启程奖励|成长目标/.test(el.textContent || ""))
        || document;
      const rows = Array.from(dlg.querySelectorAll(".ew-guide-reward-row"));
      const claimable = [];
      let hasMailed = false;
      const allRowSummary = [];
      for (const r of rows) {
        const btn = r.querySelector("button");
        const bt = (btn && btn.textContent || "").trim();
        const nm = (r.querySelector("strong")?.textContent || r.textContent || "").replace(/\s+/g, " ").trim().slice(0, 36);
        const amt = (r.querySelector("b")?.textContent || "").trim();
        allRowSummary.push(`${nm}${amt ? "(" + amt + ")" : ""}[${bt || (btn?.disabled ? "不可点" : "无按钮")}]`);
        if (btn && !btn.disabled && /^(领取奖励|领取|一键领取|立即领取)$/.test(bt)) {
          claimable.push(nm + (amt ? "(" + amt + ")" : ""));
        } else if (btn && /去邮箱领取/.test(bt)) {
          hasMailed = true;
        }
      }
      // 顺手扫描向导内除 .ew-guide-reward-row 之外的其他可领取奖励按钮（例如阶段宝箱/成长目标）
      const extraBtns = Array.from(dlg.querySelectorAll("button")).filter(b =>
        !b.disabled && !b.closest(".ew-guide-reward-row") && /^(领取奖励|领取|一键领取|立即领取)$/.test((b.textContent || "").trim())
      );
      for (const eb of extraBtns) {
        const pTxt = (eb.parentElement?.textContent || eb.textContent || "").replace(/\s+/g, " ").trim().slice(0, 28);
        claimable.push(pTxt);
      }
      // 收集向导阶段页签（入门/进阶/高手等）进度摘要
      const stageTabs = Array.from(dlg.querySelectorAll("button, [role='tab'], h2, h3, summary"))
        .map(el => (el.textContent || "").replace(/\s+/g, " ").trim())
        .filter(t => /(入门|进阶|高手|启程|成长目标|阶段).*\d+\s*\/\s*\d+/.test(t) || /^(入门|进阶|高手|启程奖励|成长目标)$/.test(t))
        .slice(0, 10);
      return { claimable, hasMailed, allRowSummary, stageTabs, extraCount: extraBtns.length };
    });

    for (let i = 0; i < guideScan.claimable.length; i++) {
      await page.evaluate(() => {
        const dlg = document.querySelector("details.ew-guide-reward-disclosure")?.closest('[role="dialog"], .modal, section, div.rpg-window')
          || Array.from(document.querySelectorAll('[role="dialog"], .modal, section')).find(el => /游戏向导|冒险向导|启程奖励|成长目标/.test(el.textContent || ""))
          || document;
        const btn = Array.from(dlg.querySelectorAll("button"))
          .find(b => !b.disabled && /^(领取奖励|领取|一键领取|立即领取)$/.test((b.textContent || "").trim()));
        if (btn) btn.click();
      });
      await page.waitForTimeout(1000);
    }

    if (guideScan.claimable.length > 0 || guideScan.hasMailed) {
      if (guideScan.claimable.length > 0) {
        log(`🎁 「游戏向导」自动领完 ${guideScan.claimable.length} 项：${guideScan.claimable.join("、")}！（马上自动去邮箱收奖励）`);
      }
      runtime.lastMailCheckAt = 0; // 立刻触发邮箱收取
      runtime._forceMailOnce = true;
    } else if (!runtime._guideFullReportLoggedV256) {
      runtime._guideFullReportLoggedV256 = true;
      log(`📘 [游戏向导全检] 阶段：${guideScan.stageTabs.join(" | ") || "无"} || 奖励项(${guideScan.allRowSummary.length})：${guideScan.allRowSummary.join(" · ") || "空"}`);
    } else {
      const left = await page.evaluate(() =>
        Array.from(document.querySelectorAll(".ew-guide-reward-row"))
          .filter(r => r.querySelector("button")?.disabled && /未完成/.test(r.querySelector("button")?.textContent || ""))
          .map(r => (r.querySelector("strong")?.textContent || "").trim())
      );
      if (left.length) log(`📘 「启程奖励」剩余未完成：${left.join("、")}`);
    }

    await closeWorkspaceModals(page);
    return true;
  } catch (e) {
    await closeWorkspaceModals(page);
    return false;
  }
}

function getMinsUntil22Reset() {
  const bj = new Date(Date.now() + 8 * 3600 * 1000);
  const curMin = bj.getUTCHours() * 60 + bj.getUTCMinutes();
  const resetMin = 22 * 60; // 北京时间 22:00 每日免费重置 600 体力
  return curMin < resetMin ? (resetMin - curMin) : (24 * 60 - curMin + resetMin);
}

async function autoBuyAndUseFatigueCard(ctx) {
  const { page, runtime, log } = ctx;
  const minsToReset = getMinsUntil22Reset();
  // 距离 22:00 免费重置 ≤ 120 分钟(20:00~21:59)：连免费库存卡也别浪费，直接切经商等 22:00 白嫖 600 体力！
  if (minsToReset <= 120) {
    log(`⏰ 距离 22:00 免费重置体力仅剩 ${minsToReset} 分钟（≤2小时），暂不购用体力重置卡避免打不完白亏，先切经商模式等 22:00 自动满体！`);
    return false;
  }
  runtime.tradingLock = true;
  try {
    // v2.19.6: 精确操作「出征」(#mobile-depart) 面板内 [data-supply-row="fatigue"]：
    //  1) 有库存卡 (×N > 0) → 直接点 button[data-fatigue-control="fatigue.reset"]「使用」免费恢复 600 体力！
    //  2) 无库存卡且金币 ≥ 0.29 (留 ≥0.10 金压舱) → 点 button[data-v357-special-purchase="reset"]「购买」(0.20 金) → 再点「使用」恢复 600 体力！
    const alreadyOpen = await page.evaluate(() => !!document.querySelector('[data-supply-row="fatigue"]'));
    if (!alreadyOpen) {
      const openedDepart = await page.evaluate(() => {
        const b = document.querySelector("#mobile-depart");
        if (b && !b.disabled) { b.click(); return true; }
        return false;
      });
      if (!openedDepart) return false;
      await page.waitForTimeout(1000);
      // 若点出征后落在了山河舆图 (world-atlas-dialog)，自动点「查看区域地图」进入副本详情面板再操作体力卡！
      const enteredFromAtlas = await page.evaluate(() => {
        if (document.querySelector('[data-supply-row="fatigue"]')) return false;
        const atlas = document.querySelector("section.world-atlas-dialog, #world-atlas-modal:not([hidden])");
        const enterBtn = atlas && atlas.querySelector("#atlas-chapter");
        if (enterBtn && !enterBtn.disabled) { enterBtn.click(); return true; }
        return false;
      });
      if (enteredFromAtlas) await page.waitForTimeout(900);
    }

    const closeDepartModal = async () => {
      await page.evaluate(() => {
        const cb = document.querySelector(".regional-map-modal button.close-modal");
        if (cb && !cb.disabled) cb.click();
      });
      await closeWorkspaceModals(page);
    };

    let info = null;
    for (let fw = 0; fw < 6 && !info; fw++) {
      info = await page.evaluate(() => {
        const row = document.querySelector('[data-supply-row="fatigue"]');
        if (!row) return null;
        const modal = row.closest('#map-modal, .regional-map-modal, [role="dialog"]');
        if (modal && modal.hidden) return null;
        const cntTxt = (row.querySelector('.v457-supply-count')?.textContent || "").trim();
        const m = cntTxt.match(/(\d+)/);
        const count = m ? Number(m[1]) : 0;
        const useBtn = row.querySelector('button[data-fatigue-control="fatigue.reset"]');
        const buyBtn = row.querySelector('button[data-v357-special-purchase="reset"]');
        const alreadyFull = !!(useBtn && useBtn.disabled && /已满|full/i.test(useBtn.getAttribute("title") || ""));
        return {
          count,
          alreadyFull,
          hasUse: !!(useBtn && !useBtn.disabled),
          hasBuy: !!(buyBtn && !buyBtn.disabled),
        };
      });
      if (!info) await page.waitForTimeout(300);
    }

    if (!info) {
      if (runtime._fatRowMissVer !== VER) {
        runtime._fatRowMissVer = VER;
        await captureDebug(ctx, "dungeon_fatigue_row_missing");
      }
      await closeDepartModal();
      return false;
    }

    if (info.alreadyFull) {
      // 小镇右上角 HUD 缓存未刷新，但服务端已确认「体力已满」(600/600)！给 35 秒放行窗口让状态机直接进本触发 HUD 同步
      runtime._fatigueOverrideUntil = Date.now() + 35000;
      await closeDepartModal();
      log(`⚡ 服务端确认体力已满 600/600（库存剩余重置卡 ×${info.count}），绕过小镇旧缓存立刻出征推图！`);
      return true;
    }

    const clickConfirm = async () => {
      await page.waitForTimeout(650);
      return await page.evaluate(() => {
        const ok = Array.from(document.querySelectorAll("button")).find(b => {
          if (b.disabled || b.hidden) return false;
          const r = b.getBoundingClientRect();
          if (r.width <= 0) return false;
          const t = (b.textContent || "").trim();
          return /^(确认使用|确认购买|确认支付|确认交易|确认操作|确认|确定)$/.test(t);
        });
        if (ok) { ok.click(); return (ok.textContent || "").trim(); }
        return "";
      });
    };

    let curGoldBal = Number((runtime.marketData && runtime.marketData.goldBalance) || 0);
    let boughtNow = false;

    if (info.count <= 0) {
      // v2.59.0 距离 22:00 免费重置体力 ≤ 210 分钟（18:30~21:59，3.5 小时内打不完 600 体力=30 局）：绝不花 0.20 金币买卡！
      if (minsToReset <= 210) {
        log(`⏰ 距离 22:00 免费重置体力仅剩 ${minsToReset} 分钟（≤3.5小时，600 体力打不完），跳过 0.20 金买卡防浪费，先切经商赚钱等 22:00 白嫖满体！`);
        await closeDepartModal();
        return false;
      }
      // v2.65.0 半价市场买体力重置卡：若市场「体力重置卡」池价含滑点仍显著低于系统 0.20 金（如现价 16.2K 铜 ≈ 0.10 金，比系统 0.20 金省一半！），且铜钱够用，直接市场抄底省 0.10 金！
      const fatPool = runtime.marketData && runtime.marketData.poolsById && runtime.marketData.poolsById["fatigue-reset"];
      const gpChk = Number((runtime.marketData && runtime.marketData.goldPool && runtime.marketData.goldPool.price) || 0);
      const copChk = Number((runtime.marketData && runtime.marketData.copper) || 0);
      if (fatPool && fatPool.hasLiquidity && fatPool.price > 0 && gpChk > 0 && fatPool.price * 1.12 < gpChk * 0.19 && copChk >= fatPool.price * 1.15 + 400) {
        log(`💎 [半价买体力卡] 市场体力卡仅 ${Math.round(fatPool.price)} 铜（≈${(fatPool.price / gpChk).toFixed(2)} 金），远低于系统 0.20 金！直接用铜钱从市场省一半买入 ×1！`);
        await closeDepartModal();
        const okMktCard = await executeResourceTradeDOM(ctx, "fatigue-reset", "体力重置卡", "buy", 1, { fromFsm: true });
        if (okMktCard) {
          boughtNow = true;
          runtime.lastMarketPollAt = 0;
          await page.waitForTimeout(800);
          const reopened = await page.evaluate(() => {
            const b = document.querySelector("#mobile-depart");
            if (b && !b.disabled) { b.click(); return true; }
            return false;
          });
          if (reopened) await page.waitForTimeout(1000);
        }
      }
      if (!boughtNow) {
      // v2.23.0 左脚踩右脚飞轮：金币不留底压舱（≥0.20金立刻买体力卡冲级！）；若金币 < 0.20 但经商铜钱够补齐差额（留 ≥1,500 铜继续滚雪球），立刻自动买金→买体力卡无缝续冲！
      if (curGoldBal < 0.20) {
        const curCopNow = Number((runtime.marketData && runtime.marketData.copper) || 0);
        const gpNow = Number((runtime.marketData && runtime.marketData.goldPool && runtime.marketData.goldPool.price) || 0);
        const needGold = Math.max(0.02, Math.ceil((0.205 - curGoldBal) * 100) / 100);
        if (gpNow > 0 && curCopNow >= needGold * gpNow * 1.15 + 1500) {
          log(`🔄 [左脚踩右脚] 金币 (${curGoldBal.toFixed(2)} < 0.20) 不够买体力卡，但经商铜钱充足 (${Math.round(curCopNow)} 铜)，自动换购 ${needGold} 金币续买体力卡冲级！`);
          await closeDepartModal();
          const boughtGold = await executeResourceTradeDOM(ctx, "gold", "金币", "buy", needGold, { fromFsm: true });
          if (boughtGold) {
            curGoldBal += needGold;
            runtime.lastMarketPollAt = 0;
            await page.waitForTimeout(800);
            const reopened = await page.evaluate(() => {
              const b = document.querySelector("#mobile-depart");
              if (b && !b.disabled) { b.click(); return true; }
              return false;
            });
            if (reopened) await page.waitForTimeout(1000);
          }
        }
      }
      if (curGoldBal < 0.20 || !info.hasBuy) {
        log(`⏸ 体力重置卡库存为 0 且金币 (${curGoldBal.toFixed(2)} < 0.20) 暂不够买卡，切入经商模式先赚铜换金！`);
        await closeDepartModal();
        return false;
      }
      await page.evaluate(() => {
        const btn = document.querySelector('[data-supply-row="fatigue"] button[data-v357-special-purchase="reset"]');
        if (btn && !btn.disabled) btn.click();
      });
      await clickConfirm();
      await page.waitForTimeout(1200);
      boughtNow = true;
      log("🎫 [左脚踩右脚] 已自动花费 0.20 金币购入 1 张「体力重置卡」！准备立即使用恢复 600 体力冲级…");
      }
    }

    // 点「使用」恢复至 600/600 体力
    const useClicked = await page.evaluate(() => {
      const btn = document.querySelector('[data-supply-row="fatigue"] button[data-fatigue-control="fatigue.reset"]');
      if (btn && !btn.disabled) { btn.click(); return true; }
      return false;
    });
    if (!useClicked) {
      await captureDebug(ctx, "dungeon_fatigue_use_miss");
      await closeWorkspaceModals(page);
      return false;
    }
    await clickConfirm();
    await page.waitForTimeout(1300);

    const afterInfo = await page.evaluate(() => {
      const row = document.querySelector('[data-supply-row="fatigue"]');
      const useBtn = row && row.querySelector('button[data-fatigue-control="fatigue.reset"]');
      const fullByBtn = !!(useBtn && useBtn.disabled && /已满|full/i.test(useBtn.getAttribute("title") || ""));
      const el = document.querySelector("#live-dungeon-fatigue") || document.body;
      const m = (el.textContent || "").match(/体力\s*(\d+)\s*\/\s*(\d+)/);
      return { fullByBtn, hudFat: m ? Number(m[1]) : null };
    });

    await closeDepartModal();

    if (afterInfo.fullByBtn || (afterInfo.hudFat !== null && afterInfo.hudFat >= 25)) {
      runtime._fatigueOverrideUntil = Date.now() + 35000;
      const src = boughtNow ? "0.20 金币新购" : `免费库存（原存 ×${info.count}，剩余 ×${Math.max(0, info.count - 1)}）`;
      log(`⚡ 已自动使用「体力重置卡」(${src})！体力已恢复至 600/600，立刻满血继续推图冲级！`);
      runtime.lastMarketPollAt = 0;
      return true;
    }

    await captureDebug(ctx, "dungeon_fatigue_after");
    return false;
  } catch (e) {
    log("⚠ 自动买/用体力重置卡异常：" + String(e.message || e), "WARN");
    await closeWorkspaceModals(page);
    return false;
  } finally {
    runtime.tradingLock = false;
  }
}

async function autoJoinGuild(ctx) {
  const { page, cfg, runtime, log, saveConfig } = ctx;
  try {
    const opened = await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll("button"));
      const gb = document.querySelector('button[data-ws-go="guild"], button[data-nav="guild"]')
        || btns.find(b => {
          if (b.disabled || b.hidden) return false;
          const t = (b.textContent || b.getAttribute("aria-label") || "").replace(/\d+/g, "").trim();
          return /^公会$/.test(t);
        });
      if (gb) { gb.click(); return true; }
      return false;
    });
    if (!opened) return false;
    await page.waitForTimeout(950);

    // 1) 判断是否已在公会中，或切换到公会列表页签
    const state = await page.evaluate(() => {
      const dlgs = Array.from(document.querySelectorAll('[role="dialog"], .modal, section.ws-panel')).filter(el => {
        if (el.hidden) return false;
        const st = window.getComputedStyle(el);
        return st.display !== "none" && st.visibility !== "hidden" && el.getBoundingClientRect().width > 100;
      });
      const dlg = dlgs.find(el => /公会/.test(el.textContent || "")) || dlgs[dlgs.length - 1];
      if (!dlg) return { status: "no_dlg" };
      const txt = dlg.textContent || "";
      if (/至少持有\s*1\s*张\s*PASS/i.test(txt) && /当前持卡\s*[:：]\s*0\b/.test(txt)) {
        return { status: "need_pass" };
      }
      const hasLeave = Array.from(dlg.querySelectorAll("button")).some(b => /退出公会|解散公会|公会捐献|公会签到/.test((b.textContent || "").trim()));
      const hasJoinBtn = Array.from(dlg.querySelectorAll("button")).some(b => !b.disabled && /^(加入|立即加入|直接加入|加入公会|申请|申请加入|提交申请)$/.test((b.textContent || "").trim()));
      if (hasLeave && !hasJoinBtn) return { status: "already_in_guild" };
      // 若当前在「创建公会」或概况页，先尝试切到「公会列表 / 加入公会 / 招募」页签
      const listTab = Array.from(dlg.querySelectorAll('button, [role="tab"]')).find(b => !b.disabled && /^(公会列表|加入公会|查找公会|招募列表|浏览公会|列表)$/.test((b.textContent || "").trim()));
      if (listTab && listTab.getAttribute("aria-pressed") !== "true") {
        listTab.click();
        return { status: "switched_tab" };
      }
      return { status: "ready", hasJoinBtn };
    });

    if (state.status === "need_pass") {
      cfg.s1GuildJoined = true;
      saveConfig();
      log("🏰 加入公会需要至少持有 1 张 PASS（当前持卡 0），已自动停止重复巡检公会面板");
      await closeWorkspaceModals(page);
      return false;
    }
    if (state.status === "already_in_guild") {
      cfg.s1GuildJoined = true;
      saveConfig();
      log("🏰 检测到当前已加入公会，无需重复申请！");
      await closeWorkspaceModals(page);
      return true;
    }
    if (state.status === "no_dlg") {
      await closeWorkspaceModals(page);
      return false;
    }
    if (state.status === "switched_tab") {
      await page.waitForTimeout(750);
    }

    // 2) 优先点「直接加入/立即加入」，其次依次申请排名前 3 的活跃公会（绝不点创建公会/花钱按钮！）
    const appliedNames = [];
    let instantJoined = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await page.evaluate(() => {
        const dlgs = Array.from(document.querySelectorAll('[role="dialog"], .modal, section.ws-panel')).filter(el => {
          if (el.hidden) return false;
          const st = window.getComputedStyle(el);
          return st.display !== "none" && st.visibility !== "hidden" && el.getBoundingClientRect().width > 100;
        });
        const dlg = dlgs.find(el => /公会/.test(el.textContent || "")) || dlgs[dlgs.length - 1];
        if (!dlg) return { ok: false, reason: "no_dlg" };
        const visBtns = Array.from(dlg.querySelectorAll("button")).filter(b => {
          if (b.disabled || b.hidden) return false;
          const st = window.getComputedStyle(b);
          if (st.display === "none" || st.visibility === "hidden") return false;
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        const safeFilter = (b) => {
          const t = (b.textContent || "").trim();
          return !/创建|建立|新建|金币|铜钱|充值|解散|退出|取消|关闭|已申请/.test(t);
        };
        const directBtn = visBtns.find(b => safeFilter(b) && /^(直接加入|立即加入|快速加入|加入公会|加入)$/.test((b.textContent || "").trim()));
        const applyBtn = visBtns.find(b => safeFilter(b) && /^(申请加入|申请|提交申请)$/.test((b.textContent || "").trim()));
        const pick = directBtn || applyBtn;
        if (!pick) return { ok: false, reason: "no_btn" };
        const row = pick.closest("tr, li, article, .guild-row, .guild-card, .guild-item, div");
        const nameGuess = ((row && (row.querySelector("h3, h4, strong, b, .name, .guild-name")?.textContent || row.textContent)) || "").replace(/\s+/g, " ").trim().slice(0, 24);
        const btnTxt = (pick.textContent || "").trim();
        pick.click();
        return { ok: true, direct: !!directBtn, btnTxt, nameGuess };
      });
      if (!res.ok) break;
      await page.waitForTimeout(500);
      // 确认无花钱的二次确认弹窗
      await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll("button")).filter(b => !b.disabled && !b.hidden && b.getBoundingClientRect().width > 0);
        const okBtn = btns.find(b => /^(确认加入|确认申请|确认操作|确认|确定)$/.test((b.textContent || "").trim()));
        if (okBtn) {
          const dlg = okBtn.closest('[role="dialog"], .modal, div');
          const txt = (dlg && dlg.textContent) || "";
          if (!/创建|金币|需要消耗|花费/.test(txt)) okBtn.click();
        }
      });
      await page.waitForTimeout(700);
      appliedNames.push(res.nameGuess || res.btnTxt);
      if (res.direct) {
        instantJoined = true;
        break;
      }
    }

    // 3) 再次检查是否已直接加入成功
    const joinedNow = await page.evaluate(() => {
      const dlgs = Array.from(document.querySelectorAll('[role="dialog"], .modal, section.ws-panel')).filter(el => !el.hidden && /公会/.test(el.textContent || ""));
      const dlg = dlgs[dlgs.length - 1];
      if (!dlg) return false;
      return Array.from(dlg.querySelectorAll("button")).some(b => /退出公会|公会捐献|公会签到/.test((b.textContent || "").trim()));
    });

    if (joinedNow || instantJoined) {
      cfg.s1GuildJoined = true;
      saveConfig();
      log(`🏰 [自动加工会成功] 已加入公会「${appliedNames[0] || "目标公会"}」，后续自动享受公会加成！`);
    } else if (appliedNames.length > 0) {
      log(`🏰 [自动申请公会] 已向 ${appliedNames.length} 个公会提交加入申请（${appliedNames.join(" / ")}），等待会长通过（30分钟后再复查）！`);
    } else if (!runtime._guildDiagCaptured) {
      runtime._guildDiagCaptured = true;
      await captureDebug(ctx, "guild_modal_inspect");
      log("ℹ [自动加工会] 公会面板暂未匹配到可点击的加入/申请按钮，已抓拍 logs/debug/guild_modal_inspect 供精准适配");
    }

    await closeWorkspaceModals(page);
    return joinedNow || appliedNames.length > 0;
  } catch (e) {
    log("⚠ 自动加入公会异常：" + String(e.message || e), "WARN");
    await closeWorkspaceModals(page);
    return false;
  }
}

async function autoClaimActivity(ctx) {
  const { page, log } = ctx;
  try {
    const opened = await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll("button"));
      const ab = btns.find(b => {
        const t = (b.textContent || b.getAttribute("aria-label") || "").replace(/\d+/g, "").trim();
        return /^活动$/.test(t) && !b.disabled;
      });
      if (ab) { ab.click(); return true; }
      return false;
    });
    if (!opened) return false;
    await page.waitForTimeout(800);

    // 逐个切换活动子页签，严格只点「免费领取 / 每日签到 / 一键领取」按钮，绝不碰抽奖/消费/花金币按钮！
    const tabCount = await page.evaluate(() => {
      const dlg = Array.from(document.querySelectorAll('[role="dialog"], .modal, .modal-backdrop:not([hidden])'))
        .find(el => !el.hidden && /活动|赛季|签到|返场/.test(el.textContent || ""));
      if (!dlg) return 0;
      const tabs = dlg.querySelectorAll('nav button, [role="tab"]');
      return tabs.length;
    });

    let claimed = 0;
    const loops = Math.max(1, Math.min(8, tabCount || 1));
    for (let i = 0; i < loops; i++) {
      if (tabCount > 1) {
        await page.evaluate((idx) => {
          const dlg = Array.from(document.querySelectorAll('[role="dialog"], .modal, .modal-backdrop:not([hidden])'))
            .find(el => !el.hidden && /活动|赛季|签到|返场/.test(el.textContent || ""));
          if (!dlg) return;
          const tabs = dlg.querySelectorAll('nav button, [role="tab"]');
          if (tabs[idx] && !tabs[idx].disabled) tabs[idx].click();
        }, i);
        await page.waitForTimeout(450);
      }
      const hits = await page.evaluate(() => {
        const dlg = Array.from(document.querySelectorAll('[role="dialog"], .modal, .modal-backdrop:not([hidden])'))
          .find(el => !el.hidden && /活动|赛季|签到|返场/.test(el.textContent || ""));
        if (!dlg) return 0;
        let c = 0;
        for (const b of dlg.querySelectorAll("button")) {
          if (b.disabled || b.hidden) continue;
          const txt = (b.textContent || "").trim();
          if (/抽|购买|消费|金币|FAB|OKB|充值|兑换|支付|buy|draw/i.test(txt)) continue;
          if (/^(领取|立即领取|免费领取|领取奖励|签到|每日签到|一键领取|确认领取)$/.test(txt)) {
            b.click();
            c++;
          }
        }
        return c;
      });
      if (hits > 0) {
        claimed += hits;
        await page.waitForTimeout(450);
      }
    }

    if (claimed > 0) log(`🎉 「活动」面板自动免费领取/签到 ${claimed} 项奖励！`);
    await closeWorkspaceModals(page);
    return true;
  } catch (e) {
    await closeWorkspaceModals(page);
    return false;
  }
}

async function autoClaimMail(ctx) {
  const { page, log } = ctx;
  try {
    const opened = await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll("button"));
      const mailBtn = btns.find(b => /邮件|邮箱/.test((b.textContent || "").trim()) && !b.disabled);
      if (mailBtn) { mailBtn.click(); return true; }
      return false;
    });
    if (!opened) return false;
    await page.waitForTimeout(900);

    // v2.9.4: 只有真正弹出 .ew-mail-result 领取结果弹窗才计为有效领取并继续翻页，避免空邮箱空转 8 次！
    let pagesClaimed = 0;
    for (let p = 0; p < 8; p++) {
      const clicked = await page.evaluate(() => {
        const btn = document.querySelector(".ew-mail [data-mail-claim-page]:not(:disabled)")
          || Array.from(document.querySelectorAll(".ew-mail button")).find(b => /一键领取/.test((b.textContent || "").trim()) && !b.disabled);
        if (btn && btn.getAttribute("aria-disabled") !== "true" && !btn.classList.contains("disabled")) {
          btn.click();
          return true;
        }
        return false;
      });
      if (!clicked) break;
      await page.waitForTimeout(1000);
      // 检查是否弹出「领取结果」弹窗 (.ew-mail-result / .ew-mail-dialog-card)，有则关闭并继续下一页，无则直接结束！
      const hadResult = await page.evaluate(() => {
        const resBtns = Array.from(document.querySelectorAll(".ew-mail-result button, .ew-mail-dialog-card button"));
        if (!resBtns.length) return false;
        const ok = resBtns.find(b => !b.disabled && /确定|确认|关闭|知道了|OK/i.test((b.textContent || "").trim())) || resBtns[0];
        if (ok && !ok.disabled) ok.click();
        return true;
      });
      if (!hadResult) break;
      pagesClaimed++;
      await page.waitForTimeout(550);
    }
    if (pagesClaimed > 0) {
      log(`📬 邮箱自动连领 ${pagesClaimed} 页未领附件（已关闭结果弹窗）！`);
    }

    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll("section.ew-mail button, .ew-mail button, button"));
      const readBtn = btns.find(b => /一键已读/.test((b.textContent || "").trim()) && !b.disabled);
      if (readBtn) readBtn.click();
    });
    await page.waitForTimeout(450);

    // v2.10.2: 领完已读后自动点「快速删除」清理已领/纯通知邮件（游戏承诺未领取附件不会被删除，最多连清 3 页）
    let delPages = 0;
    for (let d = 0; d < 3; d++) {
      const delClicked = await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll("section.ew-mail button, .ew-mail button"));
        const db = btns.find(b => /^快速删除$/.test((b.textContent || "").trim()) && !b.disabled);
        if (db && db.getAttribute("aria-disabled") !== "true") { db.click(); return true; }
        return false;
      });
      if (!delClicked) break;
      await page.waitForTimeout(550);
      // 若弹出确认删除框则点确认；若直接删完也会自动刷新
      await page.evaluate(() => {
        const cBtns = Array.from(document.querySelectorAll(".ew-mail-dialog-card button, .ew-mail-result button"));
        const ok = cBtns.find(b => !b.disabled && /^(确认删除|确认|确定|删除|知道了|关闭|OK)$/i.test((b.textContent || "").trim()));
        if (ok) ok.click();
      });
      delPages++;
      await page.waitForTimeout(550);
    }
    if (delPages > 0) log(`🗑 邮箱已自动「快速删除」清理已领/已读通知邮件（${delPages} 次）`);

    await page.evaluate(() => {
      const closeBtn = document.querySelector('button[data-mail-close], [aria-label="关闭邮箱"], [aria-label="关闭窗口"], button[data-ws-go="close"]');
      if (closeBtn) closeBtn.click();
    });
    await page.waitForTimeout(400);
    return pagesClaimed > 0;
  } catch (e) {
    return false;
  }
}

async function clickResultButton(ctx, btns, action) {
  const { page, log } = ctx;
  const pick = (patterns) => {
    for (const re of patterns) {
      const hit = btns.find(b => !b.disabled && re.test(b.text));
      if (hit) return hit;
    }
    return null;
  };
  const retryPats = [/再来一局/, /再次挑战/, /重新挑战/, /继续挑战/, /再刷/, /retry/i, /again/i];
  const nextPats = [/下一关/, /下一场/, /下一层/, /继续前进/, /next/i];
  const townPats = [/返回城镇/, /回城/, /返回归航镇/, /返回/, /return/i, /town/i, /确定/, /确认/];

  let chosen = null;
  if (action === "next") chosen = pick(nextPats) || pick(retryPats) || pick(townPats);
  else if (action === "town") chosen = pick(townPats) || pick(retryPats);
  else chosen = pick(retryPats) || pick(townPats) || pick(nextPats);

  if (!chosen) return false;
  const ok = await page.evaluate((text) => {
    const root = document.querySelector("#result-modal:not([hidden])");
    if (!root) return false;
    const btn = Array.from(root.querySelectorAll("button")).find(b => !b.disabled && (b.textContent || "").trim() === text);
    if (btn) { btn.click(); return true; }
    return false;
  }, chosen.text);
  if (ok) log(`🔁 结算点击「${chosen.text}」`);
  return ok;
}

async function doRecover(ctx, reason) {
  const { page, cfg, runtime, log, triggerBeep } = ctx;
  if (!cfg.autoRecover) {
    runtime.fsm = "PAUSED";
    runtime.status = `⚠ ${reason}（未开启自动恢复，已暂停）`;
    runtime.alertLevel = "warn";
    triggerBeep(reason);
    return;
  }
  const now = Date.now();
  const backoffMs = Math.min(60000, 15000 * Math.pow(2, Math.min(2, runtime.recoverTries)));
  if (now - runtime.lastRecoverAt < backoffMs) {
    const left = Math.ceil((backoffMs - (now - runtime.lastRecoverAt)) / 1000);
    runtime.fsm = "RECOVER";
    runtime.status = `🔄 ${reason}，${left}s 后自动刷新恢复…`;
    runtime.alertLevel = "warn";
    return;
  }
  runtime.recoverTries++;
  runtime.lastRecoverAt = now;
  runtime.fsm = "RECOVER";
  runtime.status = `🔄 ${reason}，正在刷新重连（第 ${runtime.recoverTries} 次）…`;
  log(`🔄 触发掉线/卡死自愈：${reason}，执行刷新重连`, "WARN");
  await captureDebug(ctx, "recover");
  try {
    await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
  } catch (e) {
    runtime.lastErr = String(e.message || e);
  }
}

async function stepFSM(ctx) {
  const { page, cfg, runtime, log, saveConfig, triggerBeep, writeStateFile } = ctx;
  if (runtime._tickBusy || runtime.tradingLock) return;
  runtime._tickBusy = true;
  runtime.ver = VER;
  try {
    // v2.37.0 一次性装备全面跟上迁移：缩短整备频率至每 2 局 + 重置强化冷却，立刻强化全队核心武器/防具！
    if (!cfg.s1V237FullGearBoostDone) {
      cfg.s1V237FullGearBoostDone = true;
      cfg.prepareEveryRuns = 2;
      saveConfig();
      runtime.wantManualPrepare = true;
      runtime._lastEnhanceAt = 0;
      runtime._lastGearBuyAt = 0;
      log("🛡⚔ [v2.37.0 全队装备提战] 已开启：全队核心武器+防具自动分级强化 + 市场多页定向淘当级蓝/紫/橙装 + 每2局自动换装！");
    }
    // v2.40.0 启动一次性清理旧排障文件（保留最近 30 组）
    if (!runtime._v240PrunedOnce) {
      runtime._v240PrunedOnce = true;
      const pruned = pruneDebugDir(ctx.DEBUG_DIR, 60);
      if (pruned > 0) log(`🧹 [v2.40.0] 已自动清理 ${pruned} 个旧排障文件（保留最新 30 组）`);
    }
    const s = await readPageSnapshot(page);
    runtime.snap = s;

    if (s.closed) {
      runtime.fsm = "CLOSED";
      runtime.status = "⚠ 游戏窗口已关闭，请重启本助手";
      runtime.alertLevel = "danger";
      runtime.running = false;
      return;
    }

    if (s.inDungeon && runtime.lastRoom === "0") {
      runtime.dungeonStartAt = Date.now();
      runtime.runCount++;
      runtime.recoverTries = 0;
      const rNum = parseInt(String(s.room || "0"), 10);
      const rCh = (Number.isFinite(rNum) && rNum >= 1) ? (rNum <= 8 ? 1 : (rNum <= 40 ? Math.floor((rNum - 9) / 4) + 2 : 10)) : 0;
      const invBefore = {};
      if (runtime.marketData && Array.isArray(runtime.marketData.inventory)) {
        for (const it of runtime.marketData.inventory) {
          if (it && it.id) invBefore[it.id] = Number(it.qty || 0);
        }
      }
      runtime._runDropTrack = { run: runtime.runCount, room: rNum, ch: rCh, diff: cfg.difficulty || "normal", invBefore, tradedDelta: {}, won: false, settled: false, at: Date.now() };
      log(`⚔ 成功进入副本房间 #${s.room}（第 ${runtime.runCount} 局 · ${runtime.activeStageName || "当前关"}）`);
    } else if (s.inTown && runtime.lastRoom && runtime.lastRoom !== "0") {
      runtime.dungeonStartAt = 0;
      runtime.recoverTries = 0;
      if (Object.keys(runtime.levelGatedStages).length > 0) runtime.levelGatedStages = {};
    }
    runtime.lastRoom = s.room;

    if (s.heroLvs && s.heroLvs.length > 0) {
      const avgLvNow = Math.round((s.heroLvs.reduce((a, b) => a + b, 0) / s.heroLvs.length) * 10) / 10;
      runtime.lastKnownAvgLv = avgLvNow;
      const maxLv = Math.max(...s.heroLvs);
      // v2.38.0 升级零延迟吃战力：只要队伍有人升级，立刻预约回城自动点元素被动/技能/天赋/换装强化！
      if (runtime._lastSeenMaxLv && maxLv > runtime._lastSeenMaxLv) {
        runtime.wantManualPrepare = true;
        runtime._lastEnhanceAt = 0;
        log(`🎉 英雄升至 Lv.${maxLv}！已预约本局结束回城立刻拉满新解锁的「元素/技能/天赋/装备」！`);
      }
      runtime._lastSeenMaxLv = Math.max(runtime._lastSeenMaxLv || 0, maxLv);
      for (const mLv of [4, 8, 20, 30]) {
        if (maxLv >= mLv && !runtime.milestoneNotified["lv" + mLv]) {
          runtime.milestoneNotified["lv" + mLv] = true;
          const tip = mLv === 20 ? "★ 英雄已达 Lv.20！立刻去城镇【转职 + 工坊合成初醒灯契(本命觉醒)】战力质变翻倍！"
            : mLv === 30 ? "★ 英雄已达 Lv.30！立刻去城镇解锁【转职专属奥义】！"
              : `★ 英雄已达 Lv.${mLv}！已自动预约点亮核心技能/元素被动！`;
          log(tip);
          if (mLv >= 20) {
            triggerBeep(`达到 Lv.${mLv}`);
            sendWinDesktopAlert(`🌟 重大战力质变 · 全队已达 Lv.${mLv}！`, tip, { sound: cfg.beep !== false, durationMs: 25000 });
          }
        }
      }
    }

    if (!runtime.running) {
      runtime.captchaAlerted = false;
      runtime.alertLevel = "normal";
      runtime.fsm = s.playing ? (s.inDungeon ? "IDLE_DUNGEON" : "IDLE_TOWN") : "WAIT_LOGIN";
      runtime.status = s.playing
        ? (s.inDungeon ? `已暂停（当前在副本房间 #${s.room}）` : "已就绪（点击上方「启动自动挂机」开始）")
        : "请在左侧游戏窗口中扫码登录（登录后自动保存登录态）";
      return;
    }

    if (!s.playing) {
      // v2.81.1 刷新重连后若已保持登录态（右上角非「连接钱包」且无登录/人机弹窗），自动点击 #start-button「开始冒险」恢复挂机！
      const nowIntro = Date.now();
      if (nowIntro - (runtime._lastIntroResumeAt || 0) > 12000 && (runtime._introResumeTries || 0) < 4) {
        const resumed = await page.evaluate(() => {
          const intro = document.getElementById("intro");
          const btn = document.getElementById("start-button");
          if (!intro || intro.hidden || !btn || btn.disabled) return { ok: false, reason: "no_btn" };
          const r = btn.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) return { ok: false, reason: "hidden" };
          const loginBtn = document.getElementById("site-layout-open");
          const loginTxt = loginBtn ? (loginBtn.textContent || "").trim() : "";
          const isLoggedIn = !!(loginTxt && !/连接钱包|Connect/i.test(loginTxt));
          const hasWalletModal = !!document.querySelector('[role="dialog"]:not([hidden]), .wallet-modal:not([hidden]), .ew-human-check:not([hidden])');
          if (!isLoggedIn || hasWalletModal) return { ok: false, reason: isLoggedIn ? "modal_open" : "not_logged_in", loginTxt };
          btn.click();
          return { ok: true, loginTxt };
        });
        if (resumed && resumed.ok) {
          runtime._lastIntroResumeAt = nowIntro;
          runtime._introResumeTries = (runtime._introResumeTries || 0) + 1;
          runtime.fsm = "RECOVER";
          runtime.status = "🔄 刷新后检测到已登录，自动点击「开始冒险」重进游戏…";
          log(`🔄 [断线重连自愈] 检测到已登录（${resumed.loginTxt}），自动点击「开始冒险」重回游戏！`);
          return;
        }
      }
      runtime.fsm = "WAIT_LOGIN";
      runtime.alertLevel = "normal";
      runtime.status = "⏳ 等待在游戏窗口完成扫码登录…";
      return;
    } else {
      runtime._introResumeTries = 0;
    }

    if (s.autoReconnecting) {
      if (!runtime.reconnectingSince) runtime.reconnectingSince = Date.now();
      const waitSec = Math.floor((Date.now() - runtime.reconnectingSince) / 1000);
      if (waitSec < 25) {
        runtime.fsm = "RECOVER";
        runtime.status = `⏳ 游戏自带断线重连中（${waitSec}s / 25s，等待自动恢复）…`;
        return;
      }
      runtime.reconnectingSince = 0;
      await doRecover(ctx, "游戏自带重连超时 25s，执行刷新重连");
      return;
    } else {
      runtime.reconnectingSince = 0;
    }

    if (s.disconnected) {
      await doRecover(ctx, "检测到断线或服务器维护");
      return;
    }

    const now = Date.now();

    // ① 最高优先级护栏：人机验证弹窗（绝不触碰、立刻全局禁点+响铃+Windows桌面置顶强提醒+前置游戏窗口；每3分钟补提醒最多3次，夜间23:30~07:30自动静音）
    if (s.captchaOpen) {
      runtime.fsm = "CAPTCHA_WAIT";
      runtime.alertLevel = "danger";
      if (!runtime.captchaSince) runtime.captchaSince = now;
      const waitMin = Math.floor((now - runtime.captchaSince) / 60000);
      if (!runtime.captchaAlerted) {
        runtime.captchaAlerted = true;
        runtime.captchaAlertCount = 1;
        runtime.lastCaptchaAlertAt = now;
        triggerBeep("人机验证");
        page.bringToFront().catch(() => { });
        sendWinDesktopAlert(
          "⚠ 余烬助手 · 请手动通过人机验证",
          `检测到出征前人机验证 (${s.captchaStage || "tencent"})，已自动前置游戏窗口并停手等待。\n滑完验证即可无缝恢复全自动冲级！`,
          { sound: cfg.beep !== false, durationMs: 18000 }
        );
        log(`⚠ 检测到出征前人机验证 (${s.captchaStage})，已发送 Windows 桌面强提醒并全面停手等待人工通过`, "WARN");
      } else if ((runtime.captchaAlertCount || 1) < 3 && now - (runtime.lastCaptchaAlertAt || 0) >= 180000) {
        runtime.captchaAlertCount = (runtime.captchaAlertCount || 1) + 1;
        runtime.lastCaptchaAlertAt = now;
        triggerBeep("人机验证待处理");
        sendWinDesktopAlert(
          `⚠ 人机验证已等待 ${waitMin} 分钟（第 ${runtime.captchaAlertCount}/3 次提醒）`,
          "挂机已暂停等待手动滑完验证码，顺手处理一下即可继续自动刷本升级！",
          { sound: cfg.beep !== false, durationMs: 18000 }
        );
        log(`🔔 人机验证已等待 ${waitMin} 分钟，已补发第 ${runtime.captchaAlertCount}/3 次 Windows 桌面强提醒`);
      }
      if (waitMin >= 5 && !runtime.afkMerchantMode) {
        runtime.afkMerchantMode = true;
        log("🌙 人机验证超 5 分钟无人操作：已切入「无人值守经商模式」，验证自然超时关闭后将暂停出征、通宵全自动经商赚钱（回来点停止→启动即恢复刷本）！");
      }
      runtime.status = runtime.afkMerchantMode
        ? `🌙 验证已等 ${waitMin} 分钟（已挂起无人值守经商，验证自然关闭后自动转经商赚钱）`
        : `⚠ 弹出人机验证 (${s.captchaStage} · 已等 ${waitMin}m)！手动滑一下自动继续，超 5 分钟无人操作将转经商`;
      return;
    } else if (runtime.captchaAlerted) {
      runtime.captchaAlerted = false;
      runtime.captchaAlertCount = 0;
      runtime.lastCaptchaAlertAt = 0;
      runtime.captchaSince = 0;
      runtime.captchaClosedAt = now;
      runtime.alertLevel = "normal";
      if (s.inDungeon) {
        runtime.afkMerchantMode = false;
        log("✅ 人机验证已人工通过并进入副本，恢复全自动刷本！");
      } else if (runtime.afkMerchantMode) {
        log("🌙 验证已超时退出且无人值守：已自动转入全天候「经商模式」赚钱，不再重复点出征！");
      } else {
        log("✅ 人机验证已通过，1.5 秒后恢复自动流程");
      }
      return;
    } else {
      runtime.captchaSince = 0;
    }
    if (now - runtime.captchaClosedAt < 1500) return;

    // ② 结算弹窗处理
    if (s.resultOpen) {
      runtime.fsm = "RESULT_SETTLE";
      runtime.alertLevel = "normal";
      if (!runtime.resultSeenAt) runtime.resultSeenAt = now;
      if (!runtime.resultCapturedOnce) {
        runtime.resultCapturedOnce = true;
        await captureDebug(ctx, "first_result_modal", "#result-modal");
      }

      // v2.40.0 修复战败误判为胜利：弹窗含「原地复活 / 撤回城镇」按钮即必定为战败！
      const hasDefeatBtn = Array.isArray(s.resultButtons) && s.resultButtons.some(b => /原地复活|复活币|撤回城镇/.test(b.text || ""));
      const isDefeat = hasDefeatBtn || /挑战失败|战败|失败|全灭|defeat|failed/i.test(s.resultText);
      runtime.status = isDefeat ? "💥 本局挑战失败，正在自动降级防翻车…" : "🏁 副本通关结算中，准备续下一局…";

      if (now - runtime.resultSeenAt >= 1500 && now - runtime.lastClickAt >= 3000) {
        if (isDefeat) {
          const alreadySettledRes = (runtime._settledRun === runtime.runCount);
          if (!alreadySettledRes) {
            runtime._settledRun = runtime.runCount;
            runtime.failCount++;
            if (runtime.activeFarmTask) {
              runtime.activeFarmTask.runsLeft = 0; // 动态打宝/偷榜翻车则立刻收手，回主线章继续冲级
              log(`⚠ [动态打宝] 本局挑战未通关，已结束本轮打宝任务并准备切回主线章`, "WARN");
            }
          }
          if (cfg.difficulty === "hard") {
            cfg.difficulty = "normal";
            runtime._hardFailAt = now;
            saveConfig();
            log("⚠ 困难本翻车！已自动降级为【普通难度】防烧整备包", "WARN");
          } else if (cfg.difficulty === "normal" && runtime.activeDungeonId && runtime._easyGearStageId !== runtime.activeDungeonId && !alreadySettledRes) {
            // v2.69.0 补齐 #result-modal 翻车分支：本关普通打不过时，先在本关降到「简单」刷 2 局拿本关新武器/防具，换装后自动升回普通！
            cfg.difficulty = "easy";
            runtime._easyGearStageId = runtime.activeDungeonId;
            runtime._easyGearWinsLeft = 2;
            saveConfig();
            log(`🎯 [打破卡关死循环] 「${runtime.activeStageName || runtime.activeDungeonId}」普通挑战失败，自动降到本关「简单模式」先刷 2 局拿新等级装备，换装后自动升回普通！`);
          } else if (runtime.activeDungeonId && !alreadySettledRes) {
            const wasEasy = cfg.difficulty === "easy";
            if (wasEasy) {
              cfg.difficulty = "normal";
              runtime._easyGearWinsLeft = 0;
            }
            const avgLv = s.heroLvs.length ? (Math.round((s.heroLvs.reduce((a, b) => a + b, 0) / s.heroLvs.length) * 10) / 10) : (runtime.lastKnownAvgLv || 0);
            runtime.failedStages[runtime.activeDungeonId] = { at: nowStr(), failAtMs: now, winCountAtFail: runtime.winCount, failAvgLv: avgLv, name: runtime.activeStageName };
            cfg.s1FailedStages = Object.assign({}, runtime.failedStages);
            saveConfig();
            log(`⚠ 关卡「${runtime.activeStageName || runtime.activeDungeonId}」${wasEasy ? "连简单也失败" : "换装后普通仍失败"}（均级 Lv.${avgLv || "?"}）！锁定待升级后再冲，先退回上一关普通稳刷`, "WARN");
          }
          const clicked = await clickResultButton(ctx, s.resultButtons, "town");
          if (clicked) {
            runtime.lastClickAt = now;
            runtime.resultSeenAt = 0;
            runtime.resultUnknownDumped = false;
            return;
          }
        } else {
          const alreadySettledWin = (runtime._settledRun === runtime.runCount);
          if (!alreadySettledWin) {
            runtime._settledRun = runtime.runCount;
            runtime.winCount++;
            if (runtime._runDropTrack && runtime._runDropTrack.run === runtime.runCount && !runtime._runDropTrack.settled) {
              runtime._runDropTrack.won = true;
              runtime.lastMarketPollAt = 0;
            }
            if (runtime.activeFarmTask) {
              if (runtime.activeFarmTask.kind === "hotmat") {
                runtime.activeFarmTask.farmedCount = (runtime.activeFarmTask.farmedCount || 0) + 1;
                log(`💎 [爆款打宝连续收割] 第 ${runtime.activeFarmTask.farmedCount} 局通关！只要市场保持火热就继续连刷变现，转凉自动切回主线冲级`);
              } else {
                runtime.activeFarmTask.runsLeft = Math.max(0, (runtime.activeFarmTask.runsLeft || 1) - 1);
                if (runtime.activeFarmTask.kind === "bounty" && runtime.activeFarmTask.targetDungeonId) {
                  const dk = new Date().toISOString().slice(0, 10);
                  if (cfg.s1BountySnipedDate !== dk) { cfg.s1BountySnipedDate = dk; cfg.s1BountySnipedRooms = []; }
                  if (!cfg.s1BountySnipedRooms.includes(String(runtime.activeFarmTask.targetDungeonId))) {
                    cfg.s1BountySnipedRooms.push(String(runtime.activeFarmTask.targetDungeonId));
                    saveConfig();
                  }
                }
                log(`🎯 [动态偷榜进度] 通关完成！（剩余 ${runtime.activeFarmTask.runsLeft} 局后自动切回主线冲级）`);
              }
            }
            if (cfg.difficulty === "easy") {
              runtime._easyGearWinsLeft = Math.max(0, Number(runtime._easyGearWinsLeft || 1) - 1);
              runtime.wantManualPrepare = true;
              if (runtime._easyGearWinsLeft <= 0) {
                cfg.difficulty = "normal";
                saveConfig();
                log(`🚀 [简单拿装完成→升回普通] 已刷完本关简单本拿新装备，回镇按属性换装并自动升回「普通模式」全速冲级！`);
              } else {
                log(`🎁 [简单拿装进度] 简单本通关 +1（还剩 ${runtime._easyGearWinsLeft} 局后自动换装升回普通）`);
              }
            }
          }
          const needFat = cfg.difficulty === "hard" ? 25 : cfg.minFatigue;
          const duePrep = runtime.wantManualPrepare || !!(runtime.activeFarmTask && runtime.activeFarmTask.runsLeft <= 0) || ((cfg.autoPrepare || cfg.autoSalvage) && (runtime.runCount - (runtime.lastPrepareRun || 0) >= Math.max(1, cfg.prepareEveryRuns || 3)));
          const targetAction = ((s.fatigue !== null && s.fatigue < needFat) || duePrep)
            ? "town"
            : (cfg.mode === "push" ? "next" : "retry");
          const clicked = await clickResultButton(ctx, s.resultButtons, targetAction);
          if (clicked) {
            runtime.lastClickAt = now;
            runtime.enteringUntil = targetAction === "town" ? 0 : (now + 6000);
            runtime.resultSeenAt = 0;
            runtime.resultUnknownDumped = false;
            return;
          }
        }

        if (now - runtime.resultSeenAt >= 5000 && !runtime.resultUnknownDumped) {
          runtime.resultUnknownDumped = true;
          runtime.alertLevel = "warn";
          runtime.status = "⚠ 结算弹窗未识别到按钮！已自动抓拍到 logs/debug/ 供排查";
          log(`⚠ 未识别到结算按钮，当前可见按钮：${JSON.stringify(s.resultButtons)}`, "WARN");
          await captureDebug(ctx, "unknown_result_modal", "#result-modal");
          triggerBeep("未知结算按钮");
        }
      }
      return;
    } else {
      runtime.resultSeenAt = 0;
      runtime.resultUnknownDumped = false;
    }

    // ②-B 回城汇总弹窗 (.br-return-overlay：「胜利/失败/已返回 本次出征汇总」) → 严格区分胜利与撤退/失败，绝不把「已返回」误判成胜利！
    if (s.returnSummaryOpen) {
      const sumTitle = String(s.returnSummaryTitle || "").trim();
      const isWin = /胜利|通关|成功|victory|cleared/i.test(sumTitle);
      const isFail = !isWin || /失败|战败|全灭|已返回|撤退|中止|defeat|failed/i.test(sumTitle);
      if (now - runtime.lastClickAt >= 1200) {
        const closed = await page.evaluate(() => {
          const btn = document.querySelector(".br-return-overlay button.br-return-done, .br-return-overlay button.br-return-close");
          if (btn && !btn.disabled) { btn.click(); return true; }
          return false;
        });
        if (closed) {
          runtime.lastClickAt = now;
          const alreadySettled = (runtime._settledRun === runtime.runCount && runtime.runCount > 0);
          runtime._settledRun = runtime.runCount;
          if (isFail) {
            if (!alreadySettled) {
              runtime.failCount++;
              if (runtime.activeFarmTask) {
                runtime.activeFarmTask.runsLeft = 0;
                log(`⚠ [动态打宝] 回城汇总未通关，已结束本轮打宝并准备切回主线章`, "WARN");
              }
            }
            runtime._normalWinStreak = 0;
            if (cfg.difficulty === "hard") {
              cfg.difficulty = "normal";
              runtime._hardFailAt = now;
              saveConfig();
              log("⚠ 困难本汇总判定未通关，自动降级为普通难度（30分钟后再试升困难）", "WARN");
            } else if (cfg.difficulty === "normal" && runtime.activeDungeonId && runtime._easyGearStageId !== runtime.activeDungeonId && !alreadySettled) {
              // v2.68.0 打破「没新装备打不过普通→退旧图永远掉不出新装备」死循环！
              // 本关普通打不过时，先在本关自动降到「简单 (easy)」刷 2 局拿本关新等级武器/防具，换装后再自动升回「普通」！
              cfg.difficulty = "easy";
              runtime._easyGearStageId = runtime.activeDungeonId;
              runtime._easyGearWinsLeft = 2;
              saveConfig();
              log(`🎯 [打破卡关死循环] 「${runtime.activeStageName || runtime.activeDungeonId}」普通暂未通关，自动降到本关「简单模式」先刷 2 局拿新等级装备，换装后自动升回普通！`);
            } else if (runtime.activeDungeonId && !alreadySettled) {
              if (cfg.difficulty === "easy") {
                cfg.difficulty = "normal";
                runtime._easyGearWinsLeft = 0;
              }
              const avgLv = runtime.lastKnownAvgLv || 0;
              runtime.failedStages[runtime.activeDungeonId] = { at: nowStr(), failAtMs: now, winCountAtFail: runtime.winCount, failAvgLv: avgLv, name: runtime.activeStageName };
              cfg.s1FailedStages = Object.assign({}, runtime.failedStages);
              saveConfig();
              log(`⚠ 「${runtime.activeStageName || runtime.activeDungeonId}」连简单也未通关（${sumTitle || "失败"} · 均级 Lv.${avgLv || "?"}）！已锁定，先退回低一关普通稳刷升级再冲！`, "WARN");
            }
          } else {
            if (!alreadySettled) {
              runtime.winCount++;
              if (runtime._runDropTrack && runtime._runDropTrack.run === runtime.runCount && !runtime._runDropTrack.settled) {
                runtime._runDropTrack.won = true;
                runtime.lastMarketPollAt = 0;
              }
              if (runtime.activeFarmTask) {
                if (runtime.activeFarmTask.kind === "hotmat") {
                  runtime.activeFarmTask.farmedCount = (runtime.activeFarmTask.farmedCount || 0) + 1;
                  log(`💎 [爆款打宝连续收割] 第 ${runtime.activeFarmTask.farmedCount} 局通关！只要市场保持火热就继续连刷变现，转凉自动切回主线冲级`);
                } else {
                  runtime.activeFarmTask.runsLeft = Math.max(0, (runtime.activeFarmTask.runsLeft || 1) - 1);
                  if (runtime.activeFarmTask.kind === "bounty" && runtime.activeFarmTask.targetDungeonId) {
                    const dk = new Date().toISOString().slice(0, 10);
                    if (cfg.s1BountySnipedDate !== dk) { cfg.s1BountySnipedDate = dk; cfg.s1BountySnipedRooms = []; }
                    if (!cfg.s1BountySnipedRooms.includes(String(runtime.activeFarmTask.targetDungeonId))) {
                      cfg.s1BountySnipedRooms.push(String(runtime.activeFarmTask.targetDungeonId));
                      saveConfig();
                    }
                  }
                  log(`🎯 [动态偷榜进度] 通关完成！（剩余 ${runtime.activeFarmTask.runsLeft} 局后自动切回主线冲级）`);
                }
              }
            }
            // v2.68.0 简单模式拿新装备完成（赢满 2 局）：立刻预约全队按属性换装并自动升回「普通模式」吃 2.15× 经验！
            if (cfg.difficulty === "easy" && !alreadySettled) {
              runtime._easyGearWinsLeft = Math.max(0, Number(runtime._easyGearWinsLeft || 1) - 1);
              runtime.wantManualPrepare = true;
              if (runtime._easyGearWinsLeft <= 0) {
                cfg.difficulty = "normal";
                saveConfig();
                log(`🚀 [简单拿装完成→升回普通] 已刷完本关简单本拿新等级装备，预约换装并自动升回「普通模式」全速冲级！`);
              } else {
                log(`🎁 [简单拿装进度] 简单本通关 +1（还剩 ${runtime._easyGearWinsLeft} 局后自动换装升回普通）`);
              }
            }
            // v2.32.0 开荒升级期(均级 <40)全程锁定「普通模式」稳刷冲级（单位体力经验最优且零整备包消耗/防翻车）；仅 Lv.40+ 成型期才自动升「困难」打金刷红装！
            if (cfg.difficulty === "normal") {
              runtime._normalWinStreak = (runtime._normalWinStreak || 0) + 1;
              const hasBlockedNext = Object.keys(runtime.failedStages || {}).length > 0;
              const curAvgLvHard = runtime.lastKnownAvgLv || 0;
              if (curAvgLvHard >= 40 && hasBlockedNext && runtime._normalWinStreak >= 2 && now - (runtime._hardFailAt || 0) > 1800000) {
                cfg.difficulty = "hard";
                runtime._normalWinStreak = 0;
                saveConfig();
                log("🔥 [智能升困难] 均级已达 Lv.40+ 且当前关普通连胜，自动升档试打「困难模式」吃高倍铜钱与红装！");
              }
            }
          }
          log(`✅ 自动关闭「${s.returnSummaryTitle || "出征汇总"}」弹窗（累计 ${runtime.winCount}胜/${runtime.failCount}败）`);
        }
      }
      return;
    }

    // ②-C 「背包容量不足」警告弹窗 → 优先点「先整理背包」立刻自动回收；若 90 秒内已清理仍满，则点「了解风险，继续出征」绝不卡死！
    if (s.bagFullOpen) {
      if (now - (runtime._lastBagFullSalvageAt || 0) > 90000) {
        runtime._lastBagFullSalvageAt = now;
        runtime._forceSalvageNow = true;
        runtime.wantManualPrepare = true;
        log("🧹 检测到「背包容量不足」弹窗，先点「先整理背包」自动清理白/绿/蓝垃圾装！");
        await page.evaluate(() => {
          const btn = Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^先整理背包$/.test((b.textContent || "").trim()));
          if (btn) btn.click();
        });
        await page.waitForTimeout(700);
        await autoPrepareAndSalvage(ctx);
      } else {
        log("⚠ 背包清理后仍有满格提示，自动点击「了解风险，继续出征」（溢出品暂存邮箱 100 格）");
        await page.evaluate(() => {
          const btn = Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^了解风险，继续出征$/.test((b.textContent || "").trim()));
          if (btn) btn.click();
        });
        runtime.enteringUntil = now + 6000;
      }
      runtime.lastClickAt = now;
      return;
    }

    // ②-E 困难副本「整备包不足」弹窗 → 自动识别当前章节整备包，优先市场低价买 / 工坊自动合成 ×5；若材料不够合成则安全降回普通难度刷材料，绝不卡死！
    if (s.kitLowOpen) {
      if (now - (runtime._lastKitFixAt || 0) >= 8000) {
        runtime._lastKitFixAt = now;
        runtime.lastClickAt = now;
        const hint = `${s.mapTitle || ""} ${s.selectedStageName || ""} ${runtime.activeStageName || ""}`;
        const CHAPTER_KITS = [
          { re: /归航|雾川|竹溪|镜湖|灯塔/, id: "expedition-kit-ch1", name: "雾川整备包" },
          { re: /熔岩|赤脉|硫火|炎炉|烬/, id: "expedition-kit-ch2", name: "熔岩城整备包" },
          { re: /冰霜|雪|霜|冻/, id: "expedition-kit-ch3", name: "冰霜城整备包" },
          { re: /风之城|疾风|风/, id: "expedition-kit-ch4", name: "风之城整备包" },
          { re: /胧月|月/, id: "expedition-kit-ch5", name: "胧月城整备包" },
          { re: /观星|星/, id: "expedition-kit-ch6", name: "观星台地整备包" },
          { re: /白鹿|圣庭/, id: "expedition-kit-ch7", name: "白鹿圣庭整备包" },
          { re: /磐誓|王庭/, id: "expedition-kit-ch8", name: "磐誓王庭整备包" },
          { re: /铜铃|机城/, id: "expedition-kit-ch9", name: "铜铃机城整备包" },
          { re: /旧都|终/, id: "expedition-kit-ch10", name: "旧都整备包" },
        ];
        const kit = CHAPTER_KITS.find(k => k.re.test(hint)) || CHAPTER_KITS[0];
        log(`🎒 检测到困难本「整备包不足」，自动尝试为当前章节补充「${kit.name}」…`);

        // 先关闭「整备包不足」与出征面板
        await page.evaluate(() => {
          const closeBtns = Array.from(document.querySelectorAll("button")).filter(b => !b.disabled && !b.hidden && /^(取消|关闭|知道了|确定)$/.test((b.textContent || "").trim()));
          for (const b of closeBtns) { try { b.click(); } catch (e) { } }
          const cb = document.querySelector(".regional-map-modal button.close-modal");
          if (cb && !cb.disabled) cb.click();
        });
        await page.waitForTimeout(500);

        let kitGot = false;
        // 方案 A：若市场有挂单/流动性且单价 ≤ 400 铜，直接买 5 个
        const kp = runtime.marketData && runtime.marketData.poolsById && runtime.marketData.poolsById[kit.id];
        if (kp && (kp.hasLiquidity || kp.bestAsk > 0)) {
          const unitP = kp.bestAsk > 0 ? Math.min(kp.price || Infinity, kp.bestAsk) : kp.price;
          if (unitP > 0 && unitP <= 400 && Number(runtime.marketData.copper || 0) >= unitP * 1.2) {
            const buyN = Math.max(1, Math.min(5, Math.floor((Number(runtime.marketData.copper || 0) - 200) / (unitP * 1.15))));
            if (buyN >= 1) {
              kitGot = await executeResourceTradeDOM(ctx, kit.id, kit.name, "buy", buyN, { fromFsm: true });
              if (kitGot) log(`✅ [整备包补充] 已从市场购入「${kit.name}」×${buyN}，立刻继续冲困难本！`);
            }
          }
        }
        // 方案 B：市场没货时，去「工坊」直接搜索并自动合成 5 个（材料不够则尝试合成 1 个）！
        if (!kitGot) {
          let craftedKit = await executeCraftArbDOM(ctx, kit.name, 5, { fromFsm: true });
          if (!(craftedKit > 0)) craftedKit = await executeCraftArbDOM(ctx, kit.name, 1, { fromFsm: true });
          kitGot = craftedKit > 0;
          if (kitGot) log(`✅ [整备包合成] 已在工坊自动合成「${kit.name}」×${craftedKit}，立刻继续冲困难本！`);
        }
        // 方案 C：买不到且材料不够合成时，安全降回普通难度先刷材料，20 分钟后再自动升困难！
        if (!kitGot) {
          cfg.difficulty = "normal";
          runtime._hardFailAt = now - 600000; // 20 分钟后再尝试升困难
          saveConfig();
          log(`⚠ 市场无货且库存材料暂不够合成「${kit.name}」，先自动切回「普通」难度刷本攒材料，20 分钟后再试升困难！`, "WARN");
        }
      }
      return;
    }

    // ②-D 「电路能量不足」弹窗 → 先检查是否已有「确认交易」弹窗在最上层（防止点到背后「直接购买」死循环！），再按需最多买 10 点并轮询 3 秒点确认！
    if (s.energyLowOpen) {
      if (now - (runtime._lastEnergyBuyAt || 0) >= 5000 && now - runtime.lastClickAt >= 1500) {
        runtime.lastClickAt = now;
        runtime._lastEnergyBuyAt = now;
        // 1) 若「确认交易 / 确认购买」弹窗已经在最上层，直接先点确认！
        const confirmedFirst = await page.evaluate(() => {
          const c = Array.from(document.querySelectorAll("button")).find(b => {
            if (b.disabled || b.hidden) return false;
            const st = window.getComputedStyle(b);
            if (st.display === "none" || st.visibility === "hidden") return false;
            const r = b.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && /^(确认交易|确认购买|确认操作)$/.test((b.textContent || "").trim());
          });
          if (c) { c.click(); return (c.textContent || "").trim(); }
          return "";
        });
        if (confirmedFirst) {
          runtime._energyBuyFailStreak = 0;
          await page.waitForTimeout(1200);
          log(`✅ 自动点击「${confirmedFirst}」完成电路能量购买！`);
          return;
        }

        const curCopEnergy = Number(runtime.marketData.copper || 0);
        const curGoldEnergy = Number(runtime.marketData.goldBalance || 0);
        const enPoolP = Number(((runtime.marketData.poolsById || {})["circuit-energy"] || {}).price || 750);
        const enOneCost = Math.max(400, Math.round(enPoolP * 1.12));
        const cantAffordOne = curCopEnergy < enOneCost;

        const res = await page.evaluate((forceCancel) => {
          const btns = Array.from(document.querySelectorAll("button")).filter(b => !b.hidden && window.getComputedStyle(b).display !== "none");
          const buyBtn = btns.find(b => /^直接购买$/.test((b.textContent || "").trim()));
          const dlg = buyBtn ? (buyBtn.closest('[role="dialog"], .modal, section, form, div') || document.body) : document.body;
          const dlgTxt = ((dlg && dlg.innerText) || "") + "\n" + ((document.body && document.body.innerText) || "");
          const qtyInp = (dlg && dlg.querySelector('input[type="number"], input')) || document.querySelector('input[type="number"]');
          const qtyVal = qtyInp ? parseInt(qtyInp.value || "0", 10) : 0;
          const canBuy = !forceCancel && !!(buyBtn && !buyBtn.disabled && buyBtn.getAttribute("aria-disabled") !== "true" && !/铜钱不足|无法购买/.test(dlgTxt) && qtyVal >= 1);
          if (canBuy) {
            // v2.82.1 弹窗严禁一次梭哈 10 点能量（会一把吃光 7,000+ 铜利润！），最多按需买 2 点，利润留着锁金币！
            if (qtyInp && qtyVal > 2) {
              const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
              if (setter) setter.call(qtyInp, "2");
              else qtyInp.value = "2";
              qtyInp.dispatchEvent(new Event("input", { bubbles: true }));
              qtyInp.dispatchEvent(new Event("change", { bubbles: true }));
            }
            buyBtn.click();
            return "buy";
          }
          // v2.81.3 绝不在 0 能量时点「手动 + 队友 AI 继续出征」，直接关窗走卖金续电！
          const closeBtn = (dlg ? Array.from(dlg.querySelectorAll("button")) : btns).find(b => !b.disabled && /^(取消|关闭|返回|暂不|×|✕|x)$/i.test((b.textContent || "").trim()))
            || btns.find(b => !b.disabled && /^(取消|关闭|返回|暂不|×|✕)$/.test((b.textContent || "").trim()));
          if (closeBtn) closeBtn.click();
          return "cancel";
        }, cantAffordOne || (runtime._energyBuyFailStreak || 0) >= 2);

        if (res === "buy") {
          // 轮询最多 3 秒等待「确认交易」弹窗出现并点击确认（防止服务器报价慢 600ms 漏点导致死循环！）
          let confirmed = false;
          for (let w = 0; w < 6; w++) {
            await page.waitForTimeout(500);
            const hit = await page.evaluate(() => {
              const c = Array.from(document.querySelectorAll("button")).find(b => {
                if (b.disabled || b.hidden) return false;
                const st = window.getComputedStyle(b);
                if (st.display === "none" || st.visibility === "hidden") return false;
                const r = b.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && /^(确认购买|确认交易|确认操作|确认)$/.test((b.textContent || "").trim());
              });
              if (c) { c.click(); return true; }
              return false;
            });
            if (hit) { confirmed = true; break; }
          }
          if (confirmed) {
            runtime._energyBuyFailStreak = 0;
            await page.waitForTimeout(1000);
            log("⚡ 检测到「电路能量不足」弹窗，已自动点击「直接购买 → 确认交易」补满电路能量！");
          } else {
            runtime._energyBuyFailStreak = (runtime._energyBuyFailStreak || 0) + 1;
            log(`⚠ 点击「直接购买」后 3s 未出现确认框（连续第 ${runtime._energyBuyFailStreak} 次），稍后重试或卖金续电`, "WARN");
          }
        } else if (res === "cancel") {
          runtime._energyBuyFailStreak = 0;
          // v2.81.4 必须先彻底关闭「电路能量不足弹窗」+「出征地图面板(.regional-map-modal)」，否则市场按钮被地图遮挡无法卖金币！
          await page.evaluate(() => {
            const closeTargets = Array.from(document.querySelectorAll('#map-close, .regional-map-modal button, [role="dialog"] button, .modal button'));
            for (const b of closeTargets) {
              if (b.disabled || b.hidden || b.closest(".wallet-panel") || b.closest(".ew-human-check")) continue;
              const r = b.getBoundingClientRect();
              if (r.width <= 0 || r.height <= 0) continue;
              const t = (b.textContent || "").trim();
              const aria = (b.getAttribute("aria-label") || "").trim();
              if (b.id === "map-close" || /^(取消|关闭|返回|暂不|×|✕|x)$/i.test(t) || /关闭|返回|close/i.test(aria)) {
                try { b.click(); } catch {}
              }
            }
          });
          await page.waitForTimeout(350);
          try { await page.keyboard.press("Escape"); } catch {}
          await page.waitForTimeout(350);
          await closeWorkspaceModals(page);
          await page.waitForTimeout(350);
          if (curGoldEnergy >= 0.02 && now - Math.max(runtime._lastEmergencyGoldSellAt || 0, cfg.s1LastAutoGoldSellAt || 0) > 1800000) {
            runtime._lastEmergencyGoldSellAt = now;
            runtime.fsm = "PREFLIGHT";
            runtime.status = "💰 能量与铜钱不足，立刻卖 0.02 金币换约 +2,400+ 铜续电刷图…";
            log(`💰 [弹窗直连卖金续电] 当前铜钱 ${curCopEnergy} < 1点能量价(${enOneCost}) 且持有 ${curGoldEnergy} 金币，已关闭出征面板，立刻卖出 0.02 金币换铜买电路能量继续冲级！`);
            const soldGold = await executeResourceTradeDOM(ctx, "gold", "金币", "sell", 0.02, { fromFsm: true });
            if (soldGold) {
              cfg.s1LastAutoGoldSellAt = now;
              runtime._lastEmergencyGoldSellAt = now;
              saveConfig();
              log("✅ [卖金续电到账] 0.02 金币已换成铜钱（全系统卖金冷却已统一锁定 30 分钟）！立刻补购电路能量 ×2 恢复满速刷图！");
              await page.waitForTimeout(900);
              const boughtEn = await executeResourceTradeDOM(ctx, "circuit-energy", "电路能量", "buy", 2, { fromFsm: true });
              if (boughtEn) log("✅ [能量已续满] 电路能量 +2 到账，马上继续刷本清体力！");
              runtime.lastMarketPollAt = 0;
              runtime.enteringUntil = now + 2000;
            } else {
              runtime._lastEmergencyGoldSellAt = now - 1775000;
              log("⚠ [卖金续电] 卖出 0.02 金币未确认，25 秒后自动重试", "WARN");
            }
          } else {
            runtime.status = "⚡ 电路能量不足且铜钱/金币均暂不足，先回城等经商回笼铜钱…";
            log("⚡ 检测到「电路能量不足」且铜钱/金币暂不足，已关窗回城等经商凑铜！");
          }
        }
      }
      return;
    } else {
      runtime._energyBuyFailStreak = 0;
    }

    // ③ 副本战斗中（先自动顺手关掉可能挡屏的「操作完成 → 知道了」残余提示弹窗，绝不挡视线！）
    if (s.inDungeon) {
      await page.evaluate(() => {
        const b = Array.from(document.querySelectorAll("button")).find(x => {
          if (x.disabled || x.hidden || x.closest(".wallet-panel") || x.closest(".ew-human-check")) return false;
          const r = x.getBoundingClientRect();
          return r.width > 24 && r.height > 14 && /^知道了$/.test((x.textContent || "").trim());
        });
        if (b) b.click();
      }).catch(() => {});
      runtime.fsm = "IN_DUNGEON";
      runtime.alertLevel = "normal";
      const elapsedSec = runtime.dungeonStartAt ? Math.floor((now - runtime.dungeonStartAt) / 1000) : 0;
      const mm = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
      const ss = String(elapsedSec % 60).padStart(2, "0");
      runtime.status = `⚔ 副本自动战斗中（房间 #${s.room} · ${runtime.activeStageName || ""} · ${mm}:${ss}）`;
      // v2.61.0 副本战斗中「防空蓝/防暴毙主动补药」：
      // 实时监控全队蓝量(heroMpPcts)与血量(heroHpPcts)，一旦有人蓝量 ≤ 35% 或全队均蓝 ≤ 45% 主动喝 T(蓝瓶) + 放灵泉盏，血 ≤ 50% 主动喝 R(血瓶)！
      if (elapsedSec >= 6 && s.heroMpPcts && s.heroMpPcts.length >= 1) {
        const minMp = Math.min(...s.heroMpPcts);
        const avgMp = Math.round(s.heroMpPcts.reduce((a, b) => a + b, 0) / s.heroMpPcts.length);
        if ((minMp <= 35 || avgMp <= 45) && s.hudEnPotReady && now - (runtime._lastAutoDrinkMpAt || 0) >= 10000) {
          runtime._lastAutoDrinkMpAt = now;
          const drank = await page.evaluate(() => {
            const b = document.querySelector("button.skill.energy-potion:not(.empty):not(:disabled)");
            if (b) { b.click(); return true; }
            return false;
          }).catch(() => false);
          if (drank) {
            log(`💧 [战斗自动喝蓝] 检测到队友蓝量告急（最低 ${minMp}% / 均蓝 ${avgMp}%），已自动使用 T(蓝瓶) 保障技能不断档！`);
          }
        }
        if (avgMp <= 48 && now - (runtime._lastAutoSpringAt || 0) >= 15000) {
          const usedSpring = await page.evaluate(() => {
            const btns = Array.from(document.querySelectorAll("button.tactical-quick:not(.empty):not(:disabled)"));
            const sp = btns.find(b => /灵泉盏/.test((b.getAttribute("title") || "") + (b.getAttribute("aria-label") || "") + (b.textContent || "")));
            if (sp && !sp.classList.contains("cooling") && !sp.classList.contains("cooldown")) { sp.click(); return true; }
            return false;
          }).catch(() => false);
          if (usedSpring) {
            runtime._lastAutoSpringAt = now;
            log(`⛲ [团队回蓝] 全队均蓝降至 ${avgMp}%，自动激活「灵泉盏」全队回蓝！`);
          }
        }
      }
      if (elapsedSec >= 6 && s.heroHpPcts && s.heroHpPcts.length >= 1) {
        const minHpNow = Math.min(...s.heroHpPcts);
        if (minHpNow > 0 && minHpNow <= 50 && s.hudHpPotReady && now - (runtime._lastAutoDrinkHpAt || 0) >= 10000) {
          runtime._lastAutoDrinkHpAt = now;
          await page.evaluate(() => {
            const b = document.querySelector("button.skill.heal:not(.empty):not(:disabled)");
            if (b) b.click();
          }).catch(() => {});
        }
      }

      // v2.9.0 15 秒零损耗防送头探测：进本 3~12 秒内若有人暴毙(HP=0)或主控血量<45%且全队均血<60%，立刻撤退全额退还 20 体力 + 2 电路能量！
      if (elapsedSec >= 3 && elapsedSec <= 12 && s.heroHpPcts && s.heroHpPcts.length >= 2 && now - (runtime._lastBailoutAt || 0) > 20000) {
        const hasDead = s.heroHpPcts.some(p => p <= 0);
        const minHp = Math.min(...s.heroHpPcts);
        const avgHp = Math.round(s.heroHpPcts.reduce((a, b) => a + b, 0) / s.heroHpPcts.length);
        if (hasDead || (minHp < 45 && avgHp < 60)) {
          runtime._lastBailoutAt = now;
          const avgLv = runtime.lastKnownAvgLv || 0;
          if (runtime.activeDungeonId) {
            runtime.failedStages[runtime.activeDungeonId] = { at: nowStr(), failAtMs: now, winCountAtFail: runtime.winCount, failAvgLv: avgLv, name: runtime.activeStageName };
          }
          log(`🛡 [15秒零损耗撤退] 进本 ${elapsedSec}s 血线暴跌(最低 ${minHp}% / 均血 ${avgHp}%)，判定打不过！立刻撤回小镇全额退体力，待升 1 级再冲！`, "WARN");
          await page.evaluate(async () => {
            const retBtn = Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^返回小镇$|^撤回城镇$/.test((b.textContent || "").trim()));
            if (retBtn) {
              retBtn.click();
              await new Promise(r => setTimeout(r, 350));
              const okBtn = Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^确认回镇$|^确认返回$|^确认$/.test((b.textContent || "").trim()));
              if (okBtn) okBtn.click();
            }
          });
          return;
        }
      }
      // v2.10.7 若因没能量被迫进了「手动+队友AI」导致卡在副本原地不动，且有金币可应急换铜钱买能量 → 自动撤回小镇换 0.05 金买能量再全自动进本！
      const isManualBtnVisible = await page.evaluate(() => {
        const b = Array.from(document.querySelectorAll("button")).find(x => !x.hidden && window.getComputedStyle(x).display !== "none" && /^切换自动$|^开启电路$/.test((x.textContent || "").trim()));
        return !!b;
      });
      if ((isManualBtnVisible || (runtime._enteredManualAt && now - runtime._enteredManualAt < 180000)) && elapsedSec >= 10 && Number(runtime.marketData.goldBalance || 0) >= 0.1 && !runtime._exitedManualOnce) {
        runtime._exitedManualOnce = true;
        runtime._enteredManualAt = 0;
        log("🔄 检测到当前为手动模式原地不动，且账号有金币可低价买电路能量(现价 ~73铜/个)！先撤回小镇换 0.05 金买能量再全自动开刷！");
        await page.evaluate(async () => {
          const retBtn = Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^返回小镇$|^撤回城镇$/.test((b.textContent || "").trim()));
          if (retBtn) {
            retBtn.click();
            await new Promise(r => setTimeout(r, 400));
            const okBtn = Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^确认回镇$|^确认返回$|^确认$/.test((b.textContent || "").trim()));
            if (okBtn) okBtn.click();
          }
        });
        return;
      }

      if (elapsedSec > cfg.maxRunMinutes * 60) {
        await doRecover(ctx, `单局副本超时 ${cfg.maxRunMinutes} 分钟疑似卡死`);
      }
      return;
    }

    // ④ 城镇流程
    if (s.inTown) {
      // v2.76.2 全局城镇防卡屏守卫：若工坊延迟弹出「合成完成 / 操作完成 → 知道了」提示窗（绝不碰验证/钱包/地图框），立刻真实鼠标点击关闭！
      if (!s.captchaOpen && !s.resultOpen && !s.returnSummaryOpen && !runtime.tradingLock) {
        const strayGotIt = await page.evaluate(() => {
          const btn = Array.from(document.querySelectorAll("button")).find(b => {
            if (b.disabled || b.hidden || b.closest(".regional-map-modal") || b.closest(".wallet-panel") || b.closest(".ew-human-check")) return false;
            const st = window.getComputedStyle(b);
            if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity || "1") < 0.1) return false;
            const r = b.getBoundingClientRect();
            return r.width > 24 && r.height > 14 && /^知道了$/.test((b.textContent || "").trim());
          });
          if (!btn) return null;
          const dlg = btn.closest('[role="dialog"], .modal, section, div');
          const title = (dlg && (dlg.textContent || "").slice(0, 30).replace(/\s+/g, " ")) || "提示弹窗";
          const r = btn.getBoundingClientRect();
          try { btn.click(); } catch (e) { }
          return { x: r.left + r.width / 2, y: r.top + r.height / 2, title };
        });
        if (strayGotIt) {
          try { await page.mouse.click(strayGotIt.x, strayGotIt.y); } catch (e) { }
          await page.waitForTimeout(300);
          log(`🧹 [城镇弹窗自清] 自动点击「知道了」关掉残留弹窗（${strayGotIt.title}），防止卡屏！`);
          return;
        }
      }

      if (now < runtime.enteringUntil) {
        runtime.fsm = "ENTERING";
        runtime.alertLevel = "normal";
        runtime.status = "⏳ 已点击出征，等待进入副本…";
        return;
      }

      // v2.82.0 城镇应急加油站（统一共享 cfg.s1LastAutoGoldSellAt 30 分钟冷却，绝不重复连卖金币！仅在非通宵经商且能量 < 2 时才触发）
      if (!runtime.afkMerchantMode && !s.mapOpen && !s.resultOpen && s.energy !== null && s.energy < 2 && Number(runtime.marketData.copper || 0) < 900 && Number(runtime.marketData.goldBalance || 0) >= 0.02 && now - Math.max(runtime._lastEmergencyGoldSellAt || 0, cfg.s1LastAutoGoldSellAt || 0) > 1800000) {
        runtime._lastEmergencyGoldSellAt = now;
        runtime.fsm = "PREFLIGHT";
        runtime.status = "💰 电路能量与铜钱不足，自动卖 0.02 金币换铜钱续电冲级…";
        log("💰 [应急续电] 当前电路能量不足且铜钱 < 900，自动小额卖出 0.02 金币换铜买电路能量继续全自动刷图！");
        const ok = await executeResourceTradeDOM(ctx, "gold", "金币", "sell", 0.02, { fromFsm: true });
        if (ok) {
          cfg.s1LastAutoGoldSellAt = now;
          saveConfig();
          log("✅ [应急续电] 0.02 金币已换成铜钱（30分钟内绝不重复卖金）！立刻补能量全自动刷图！");
          runtime.lastMarketPollAt = 0;
        } else {
          runtime._lastEmergencyGoldSellAt = now - 1760000;
          log("⚠ [应急启动] 卖出 0.05 金币未确认，稍后重试", "WARN");
        }
        return;
      }

      const mailPeriodicDue = !runtime._mailV284Done || (now - (runtime.lastMailCheckAt || 0) > 600000);
      if (cfg.autoMail && !s.mapOpen && ((s.mailUnread || runtime._forceMailOnce) && now - runtime.lastMailCheckAt > 60000 || mailPeriodicDue)) {
        runtime.fsm = "PREFLIGHT";
        runtime.status = "📬 正在巡检邮箱并连领全部未领附件…";
        runtime.lastMailCheckAt = now;
        runtime._forceMailOnce = false;
        runtime._mailV284Done = true;
        await autoClaimMail(ctx);
        return;
      }

      // 进城自动巡检「游戏向导 → 启程奖励与成长目标」（每 5 分钟一次，v2.56.1 热更后立即全检一次！）
      if (!s.mapOpen && !s.resultOpen && (!runtime._guideV2561Done || now - (runtime._lastGuideCheckAt || 0) > 300000)) {
        runtime.fsm = "PREFLIGHT";
        runtime.status = "📘 巡检「游戏向导」全阶段进度与奖励…";
        runtime._guideV2561Done = true;
        runtime._lastGuideCheckAt = now;
        await autoCheckGuide(ctx);
        return;
      }

      // v2.39.0 进城自动申请/加入公会（未加入时每 30 分钟巡检一次，加入后永久停止）
      if (!cfg.s1GuildJoined && !s.mapOpen && !s.resultOpen && now - (runtime._lastGuildCheckAt || 0) > 1800000) {
        runtime.fsm = "PREFLIGHT";
        runtime.status = "🏰 检查并自动申请加入活跃公会…";
        runtime._lastGuildCheckAt = now;
        await autoJoinGuild(ctx);
        return;
      }

      // 进城自动巡检「活动」面板免费签到/领奖（每 30 分钟一次，绝不碰抽奖/消费按钮！）
      if (!s.mapOpen && !s.resultOpen && (!runtime._activityV281Done || now - (runtime._lastActivityCheckAt || 0) > 1800000)) {
        runtime.fsm = "PREFLIGHT";
        runtime.status = "🎉 巡检「活动」面板免费签到与领奖…";
        runtime._activityV281Done = true;
        runtime._lastActivityCheckAt = now;
        await autoClaimActivity(ctx);
        return;
      }

      // v2.78.7 一次性迁移：肉盾磐玥死顶前排不乱跑且 0 留蓝(reserve=0 · riskHp=50 · reach=28 · keepDistance=false)，有没有蓝都贴脸拉怪保双C！
      if (!cfg.s1V2787TankZeroReserve) {
        cfg.s1V2787TankZeroReserve = true;
        cfg.s1TacticsApplied = false;
        saveConfig();
      }
      if (cfg.autoParty4 && (!runtime.partyCheckedOnce || !cfg.s1LineupLongApplied || !cfg.s1TacticsApplied) && !s.mapOpen) {
        runtime.fsm = "PREFLIGHT";
        runtime.status = "👥 自动编队（磐玥+胧+祈禾+曜翎）与电路自动控制…";
        runtime.partyCheckedOnce = true;
        await autoSetupPartyAndCircuit(ctx);
        return;
      }

      if (!s.mapOpen) runtime._v457PrepCheckedThisOpen = false;
      // v2.61.2 防死循环修复：每局回城最多触发一次空瓶自动装槽（按 runCount 去重 + 10 分钟冷却），彻底杜绝整备耗时 >60s 导致无限循环换装不进图！
      const invArrNow = (runtime.marketData && Array.isArray(runtime.marketData.inventory)) ? runtime.marketData.inventory : [];
      const bagEnPotQty = (invArrNow.find(x => x.id === "potion-energy") || {}).qty || 0;
      const bagHpPotQty = (invArrNow.find(x => x.id === "potion-health") || {}).qty || 0;
      const needEquipPotNow =
        runtime._potEquipAttemptedRun !== runtime.runCount &&
        ((s.hudEnPotEmpty && bagEnPotQty > 0) || (s.hudHpPotEmpty && bagHpPotQty > 0)) &&
        now - (runtime._lastPotAutoEquipAt || 0) > 600000;
      if (needEquipPotNow) {
        runtime._potEquipAttemptedRun = runtime.runCount;
        runtime._lastPotAutoEquipAt = now;
      }
      const needLv20ClassNow = (Math.max(Number(runtime._lastSeenMaxLv || 0), Number(runtime.lastKnownAvgLv || 0)) >= 20)
        && ["5", "0", "1", "7"].some(id => !(cfg.s1ClassChosen && cfg.s1ClassChosen[id]))
        && (now - (runtime._lastLv20ClassTryAt || 0) > 60000);
      if (needLv20ClassNow) runtime._lastLv20ClassTryAt = now;
      const needPrep = runtime.wantManualPrepare ||
        needLv20ClassNow ||
        needEquipPotNow ||
        !runtime._v2470SupplyChecked ||
        ((cfg.autoPrepare || cfg.autoSalvage) && (runtime.runCount - runtime.lastPrepareRun >= Math.max(1, cfg.prepareEveryRuns || 3)));
      if (needPrep && !s.mapOpen) {
        runtime._v2470SupplyChecked = true;
        runtime.fsm = "PREPARE";
        runtime.status = "🛠 正在全队一键配装/加点/检查清包…";
        runtime.wantManualPrepare = false;
        runtime.lastPrepareRun = runtime.runCount;
        await autoPrepareAndSalvage(ctx);
        return;
      }

      // v2.61.0 回城最高优先级(P0)：优先执行预约的自用低成本血/蓝瓶合成（第2章便宜配方 / 免费绑定库存），合成完直接留作刷本自用绝不卖出！
      if (runtime.pendingSelfPotionCraft && !s.mapOpen && !s.resultOpen && !s.captchaOpen && now - (runtime.pendingSelfPotionCraft.at || 0) < 600000) {
        const pjob = runtime.pendingSelfPotionCraft;
        runtime.pendingSelfPotionCraft = null;
        runtime.fsm = "PREFLIGHT";
        runtime.status = `🧪 回城自造省钱药水：${pjob.outName} ×${pjob.qty}…`;
        log(`🧪 [P0自用造药] 回城使用「${pjob.useBound ? "免费绑定库存" : (pjob.recipeLabel || "低价配方")}」合成自用 ${pjob.outName} ×${pjob.qty}（${pjob.note || "充实药库"}）！`);
        const madeQty = await executeCraftArbDOM(ctx, pjob.outName, pjob.qty, {
          fromFsm: true,
          recipeValue: pjob.recipeValue || "",
          useBound: !!pjob.useBound,
        });
        if (madeQty > 0) {
          runtime.lastMarketPollAt = 0;
          if (s.hudEnPotEmpty || s.hudHpPotEmpty) runtime.wantManualPrepare = true;
          log(`✅ [P0自用造药成功] 已自造 ${pjob.outName} +${madeQty} 瓶入库（零中间商差价，满药冲高级图）！`);
        } else if (madeQty === 0) {
          log(`ℹ [P0自用造药] ${pjob.outName}（${pjob.useBound ? "绑定库存" : (pjob.recipeLabel || "配方")}）当前可合成为 0，转由市场/其他通道补给`);
        }
        return;
      }

      // v2.42.0 回城顺手秒印工坊暴利单（TTL 放宽到 10 分钟适配第2章+长副本，绝不过期；且区分布局未打开 vs 真的可合成为 0！）
      if (runtime.pendingCraftArb && !s.mapOpen && !s.resultOpen && !s.captchaOpen && now - (runtime.pendingCraftArb.at || 0) < 600000) {
        const job = runtime.pendingCraftArb;
        runtime.pendingCraftArb = null;
        runtime.fsm = "PREFLIGHT";
        runtime.status = `⚗ 回城顺手工坊印钞：${job.outName} ×${job.qty}…`;
        log(`⚗ [回城顺手印钞] 执行预约工坊单 ${job.outName}（+${job.spreadPct}%，卖价 ${job.sellPrice} 铜），自动合成 ×${job.qty} → 秒卖池子！`);
        const craftedQty = await executeCraftArbDOM(ctx, job.outName, job.qty, { fromFsm: true, recipeValue: job.recipeValue || "" });
        if (craftedQty > 0) {
          // v2.61.0 卖前强制留足 15 瓶自用血/蓝瓶底仓，绝不为了套利把自用蓝瓶卖穿！
          const invNowC = (runtime.marketData && Array.isArray(runtime.marketData.inventory)) ? runtime.marketData.inventory : [];
          const heldOutNow = (invNowC.find(x => x.id === job.outId) || {}).qty || 0;
          const hudSlotCnt = job.outId === "potion-energy" ? (s.hudEnPotCount || 0) : (job.outId === "potion-health" ? (s.hudHpPotCount || 0) : 0);
          const isSelfPot = (job.outId === "potion-energy" || job.outId === "potion-health");
          const sellableQty = isSelfPot ? Math.max(0, Math.min(craftedQty, (heldOutNow + hudSlotCnt + craftedQty) - 15)) : craftedQty;
          if (sellableQty <= 0) {
            log(`🛡 [P0药库保护] 合成 ${job.outName} ×${craftedQty} 全部留作自用补足 15 瓶底仓，暂不外售！`);
            runtime.lastMarketPollAt = 0;
            return;
          }
          await page.waitForTimeout(700);
          const sold = await executeResourceTradeDOM(ctx, job.outId, job.outName, "sell", sellableQty, { fromFsm: true });
          if (sold) {
            runtime.marketData.tradeCount++;
            const gross = Math.round(job.sellPrice * sellableQty * 0.90);
            const estNet = Math.round(gross - (job.buyPrice || 0) * sellableQty);
            if (runtime.marketData.ledger) {
              runtime.marketData.ledger.sellCopper = (runtime.marketData.ledger.sellCopper || 0) + gross;
              runtime.marketData.ledger.arbProfit = (runtime.marketData.ledger.arbProfit || 0) + estNet;
            }
            runtime.lastMarketPollAt = 0;
            triggerBeep("工坊套利落袋");
            log(`✅ [回城印钞落袋] 合成 ${job.outName} ×${craftedQty}、卖出 ×${sellableQty}，到账 ~${gross} 铜（净赚约 +${estNet} 铜）！`);
          } else {
            log(`⚠ [回城印钞] 已合成 ${job.outName} ×${craftedQty}，卖出未确认（留待市场轮询继续卖）`, "WARN");
          }
        } else if (craftedQty === 0) {
          if (!runtime._arbCooldowns) runtime._arbCooldowns = {};
          runtime._arbCooldowns["craft:" + job.outId] = now;
          log(`ℹ [回城印钞] ${job.outName} 当前非绑定材料可合成为 0，冷却 1 分钟`);
        } else {
          if (!runtime._arbCooldowns) runtime._arbCooldowns = {};
          runtime._arbCooldowns["craft:" + job.outId] = now - 40000;
          log(`⚠ [回城印钞] ${job.outName} 工坊面板未就绪，20 秒后重试`, "WARN");
        }
        return;
      }

      // v2.83.2 全自动短板武器锻造：无已学图纸时自动退避 2 小时避免刷屏，有图纸后每 20 分钟检查一次
      const forgeCooldownMs = runtime._forgeCatalogEmpty ? (120 * 60 * 1000) : (20 * 60 * 1000);
      if (!s.mapOpen && !s.resultOpen && !s.captchaOpen && !runtime.afkMerchantMode && now - (runtime._lastAutoForgeWeaponAt || 0) > forgeCooldownMs) {
        const curAvgLvForge = s.heroLvs && s.heroLvs.length ? (s.heroLvs.reduce((a, b) => a + b, 0) / s.heroLvs.length) : (runtime.lastKnownAvgLv || 0);
        if (curAvgLvForge >= 14) {
          const hw = (cfg.s1HeroWeapons && typeof cfg.s1HeroWeapons === "object") ? cfg.s1HeroWeapons : {};
          const heroList = ["霜", "祈禾", "烬", "磐玥"];
          const weakCands = heroList
            .map(name => ({ name, lv: Number((hw[name] && hw[name].lv) || 0), tip: (hw[name] && hw[name].tip) || "" }))
            .filter(h => h.lv > 0 && h.lv <= curAvgLvForge - 6)
            .sort((a, b) => a.lv - b.lv);
          // 首次尚未采集过 s1HeroWeapons 且还未扫过工坊装备目录时，先强制排一次整备采集精准武器等级
          if (Object.keys(hw).length === 0 && !runtime._forgeEquipInitPrep) {
            runtime._forgeEquipInitPrep = true;
            runtime.wantManualPrepare = true;
          } else if (weakCands.length > 0) {
            runtime._lastAutoForgeWeaponAt = now;
            runtime.fsm = "PREFLIGHT";
            runtime.status = `🔨 检测到「${weakCands[0].name}」武器(Lv.${weakCands[0].lv})落后均级 Lv.${Math.round(curAvgLvForge)}，自动进工坊检查锻造升级…`;
            const forged = await autoForgeWeakWeapons(ctx, weakCands[0], Math.floor(curAvgLvForge));
            if (forged && forged.crafted) {
              runtime.wantManualPrepare = true;
              log(`⚔ [短板武器锻造完成] 已用闲置材料为「${weakCands[0].name}」锻造「${forged.recipeName}」(Lv.${forged.level} · 工费 ${forged.fee} 铜)，立刻触发一键配装穿上！`);
            }
            return;
          }
        }
      }

      // v2.18.0 无人值守经商模式（半夜验证超 5 分钟无人处理 → 暂停出征、关掉地图面板，全力通宵经商赚钱！）
      if (runtime.afkMerchantMode) {
        if (s.mapOpen) {
          await page.evaluate(() => {
            const cb = document.querySelector(".regional-map-modal button.close-modal");
            if (cb && !cb.disabled) cb.click();
          });
          await page.waitForTimeout(300);
        }
        runtime.fsm = "MERCHANT_MODE";
        runtime.alertLevel = "normal";
        const arbCnt = (runtime.marketData && Array.isArray(runtime.marketData.arbList)) ? runtime.marketData.arbList.length : 0;
        runtime.status = `🌙 无人值守通宵经商中（发现 ${arbCnt} 个机会 · 回来点停止→启动即可恢复刷本）`;
        return;
      }

      const needFat = cfg.difficulty === "hard" ? Math.max(25, cfg.minFatigue) : cfg.minFatigue;
      const fatOverrideActive = now < (runtime._fatigueOverrideUntil || 0);
      if (s.fatigue !== null && s.fatigue < needFat && !fatOverrideActive) {
        // v2.59.0 永动机自动续体力卡 + 22:00 重置前防浪费保护（≤2小时不连免费卡也不用、≤3.5小时绝不花0.20金买卡，直接切经商等 22:00 免费 600 体力！）
        if (runtime._fatCardVer !== VER) { runtime._fatCardVer = VER; runtime._lastFatigueCardAt = 0; }
        const minsTo22 = getMinsUntil22Reset();
        if (cfg.autoBuyFatigueCard && minsTo22 > 120 && now - (runtime._lastFatigueCardAt || 0) > 180000) {
          runtime._lastFatigueCardAt = now;
          runtime.fsm = "PREFLIGHT";
          runtime.status = "🎫 体力已空，自动检查/购用「体力重置卡」恢复 600 体力…";
          const ok = await autoBuyAndUseFatigueCard(ctx);
          if (ok) return;
        }
        // 即使在没体力的经商空档，只要手动点了「立即一键整备」也立刻执行（方便随时补点天赋/换装！）
        if (runtime.wantManualPrepare && !s.mapOpen) {
          runtime.fsm = "PREPARE";
          runtime.status = "🛠 正在全队一键配装/加点/检查清包…";
          runtime.wantManualPrepare = false;
          runtime.lastPrepareRun = runtime.runCount;
          await autoPrepareAndSalvage(ctx);
          return;
        }
        if (cfg.autoMerchantOnNoFatigue !== false) {
          runtime.fsm = "MERCHANT_MODE";
          runtime.alertLevel = "normal";
          const arbCnt = (runtime.marketData && Array.isArray(runtime.marketData.arbList)) ? runtime.marketData.arbList.length : 0;
          runtime.status = `🏪 体力已空 (${s.fatigue}/${s.fatigueMax})，已自动切入经商模式（发现 ${arbCnt} 个机会 · 22:00 自动恢复刷本）`;
        } else {
          runtime.fsm = "PAUSED_FATIGUE";
          runtime.alertLevel = "warn";
          runtime.status = `⏸ 体力不足 (${s.fatigue}/${s.fatigueMax} < ${needFat})，已安全暂停（22:00 自动重置）`;
        }
        return;
      }

      runtime.fsm = "IN_TOWN";
      runtime.alertLevel = "normal";

      if (!s.mapOpen) {
        // v2.82.1 严禁 0~1 能量且买不起能量时每 6 秒反复点「出征」锁死市场！安静留在城镇让经商/变现先凑铜买能量！
        const enNowTown = s.energy;
        const enPoolTown = Number(((runtime.marketData.poolsById || {})["circuit-energy"] || {}).price || 680);
        const enOneTown = Math.max(400, Math.round(enPoolTown * 1.12));
        const copNowTown = Number(runtime.marketData.copper || 0);
        const goldNowTown = Number(runtime.marketData.goldBalance || 0);
        if (enNowTown !== null && enNowTown < 2 && copNowTown < enOneTown && goldNowTown < 0.02) {
          runtime.fsm = "IN_TOWN";
          runtime.status = `⚡ 能量不足(${enNowTown})且铜钱 ${copNowTown} < 1点能量价(${enOneTown})，静候市场卖货凑铜续电…`;
          return;
        }
        if (s.atlasOpen) {
          runtime.status = "🗺 已在山河舆图，点击「查看区域地图」进入副本面板…";
          if (now - runtime.lastClickAt >= 1500) {
            const entered = await page.evaluate(() => {
              const atlas = document.querySelector("section.world-atlas-dialog, #world-atlas-modal:not([hidden])");
              if (!atlas) return false;
              const btn = atlas.querySelector("#atlas-chapter");
              if (btn && !btn.disabled) { btn.click(); return true; }
              const cb = atlas.querySelector("#world-atlas-close, button[data-ws-go='close']");
              if (cb) cb.click();
              return false;
            });
            runtime.lastClickAt = now;
            if (entered) log("🗺 从山河舆图点击「查看区域地图」进入副本面板");
          }
          return;
        }
        runtime.status = "🗺 打开「出征」副本详情面板…";
        if (now - runtime.lastClickAt >= 1500) {
          const ok = await page.evaluate(() => {
            const b = document.querySelector("#mobile-depart");
            if (b && !b.disabled) { b.click(); return true; }
            return false;
          });
          if (ok) {
            runtime.lastClickAt = now;
            log("🗺 点击「出征」打开副本面板");
          }
        }
        return;
      }

      const CHAPTER_ORDER = ["wuchuan", "flame", "frost", "wind", "moon", "star", "holy", "paladin", "forge", "capital"];
      const detectChapterIdx = (title) => {
        const t = String(title || "");
        if (/雾川|归航/.test(t)) return 0;
        if (/熔岩|炉灯|灰烬|赤炼|熔脉|赤獠/.test(t)) return 1;
        if (/冰霜|雪炉|雪岭|镜雪|霜刃|寒月/.test(t)) return 2;
        if (/风之城|听岚|青燕|听风|青岚|云上/.test(t)) return 3;
        if (/月泊|胧月/.test(t)) return 4;
        if (/星栖|观星/.test(t)) return 5;
        if (/鹿荫|白鹿/.test(t)) return 6;
        if (/誓垒|磐誓/.test(t)) return 7;
        if (/机轮|铜铃/.test(t)) return 8;
        if (/旧都/.test(t)) return 9;
        return 0;
      };
      const switchChapterViaAtlas = async (targetIdx) => {
        const targetId = CHAPTER_ORDER[targetIdx];
        if (!targetId) return { switched: false, reason: "bad_idx" };
        // v2.73.1 改用 Playwright 真实点击 + 等待服务器刷新目标区域 aria-pressed="true"（彻底修复旧版 500ms 盲点导致点到旧章按钮的 Bug！）
        const curTitle = await page.evaluate(() => (document.querySelector("#map-title")?.textContent || "").trim());
        // 1) 打开山河舆图（v2.79.0 源码级修复 no_atlas：native-layout.mjs 把 #dungeon-return-town 改名为「前往其他章节小镇」，它才是 #map-modal 里真正可见的切舆图按钮！）
        let atlasOpenNow = await page.evaluate(() => !!document.querySelector("section.world-atlas-dialog, #world-atlas-modal:not([hidden])"));
        if (!atlasOpenNow) {
          for (const sel of ['#dungeon-return-town', '#chapter-world-back', 'button[data-ws-go="map"][aria-pressed="false"]', '.ws-tabs button[data-ws-go="map"]', '#map-button']) {
            try {
              const loc = page.locator(sel).first();
              if (await loc.count() > 0 && await loc.isVisible() && await loc.isEnabled()) {
                await loc.click({ timeout: 2500 });
                for (let w = 0; w < 6; w++) {
                  await page.waitForTimeout(300);
                  atlasOpenNow = await page.evaluate(() => !!document.querySelector("section.world-atlas-dialog, #world-atlas-modal:not([hidden])"));
                  if (atlasOpenNow) break;
                }
                if (atlasOpenNow) break;
              }
            } catch (e) { }
          }
        }
        if (!atlasOpenNow) return { switched: false, reason: "no_atlas", curTitle };

        // 2) 用 Playwright 真实点击底部区域栏对应章节按钮，并轮询等待服务端把该按钮设为 aria-pressed="true"！
        const regSel = `section.world-atlas-dialog button[data-region="${targetId}"], #world-atlas-modal button[data-region="${targetId}"]`;
        try {
          const regLoc = page.locator(regSel).first();
          if (await regLoc.count() === 0 || !(await regLoc.isEnabled())) {
            return { switched: false, reason: "region_locked", curTitle };
          }
          await regLoc.click({ timeout: 2500 });
        } catch (e) {
          return { switched: false, reason: "region_click_err", curTitle };
        }
        let selectedOk = false;
        for (let w = 0; w < 10; w++) {
          await page.waitForTimeout(250);
          selectedOk = await page.evaluate((tid) => {
            const b = document.querySelector(`section.world-atlas-dialog button[data-region="${tid}"], #world-atlas-modal button[data-region="${tid}"]`);
            return !!(b && b.getAttribute("aria-pressed") === "true");
          }, targetId);
          if (selectedOk) break;
        }
        if (!selectedOk) return { switched: false, reason: "region_not_pressed", curTitle };
        await page.waitForTimeout(350);

        // 3) 优先点「前往XX镇」(#atlas-town) 真正传送到目标章节小镇（只有身在目标章节才能出征打本！），若已在目标小镇则直接点「查看区域地图」(#atlas-chapter)
        const btnMeta = await page.evaluate(() => {
          const atlas = document.querySelector("section.world-atlas-dialog, #world-atlas-modal:not([hidden])") || document;
          const tb = atlas.querySelector("#atlas-town");
          const eb = atlas.querySelector("#atlas-chapter");
          return {
            hasTown: !!(tb && !tb.disabled && tb.getBoundingClientRect().width > 0),
            tt: (tb && tb.textContent || "").trim(),
            hasEnter: !!(eb && !eb.disabled && eb.getBoundingClientRect().width > 0),
            bt: (eb && eb.textContent || "").trim(),
          };
        });
        if (btnMeta.hasTown && /^前往/.test(btnMeta.tt) && !/未解锁|锁定|lock/i.test(btnMeta.tt)) {
          try {
            await page.locator("#atlas-town").first().click({ timeout: 2500 });
            await page.waitForTimeout(1800);
            // 传送到目标城镇后，关闭可能残留的舆图窗口，下一拍点「出征」直接就是目标章节的副本面板！
            await page.evaluate(() => {
              const cb = document.querySelector('#world-atlas-close, section.world-atlas-dialog button[data-ws-go="close"], .ws-tabs button[data-ws-go="close"]');
              if (cb && !cb.disabled) cb.click();
            });
            await page.waitForTimeout(400);
            return { switched: true, traveled: true, region: targetId, title: btnMeta.tt, bt: btnMeta.bt, tt: btnMeta.tt };
          } catch (e) { }
        }
        if (btnMeta.hasEnter && !/未解锁|锁定|lock/i.test(btnMeta.bt)) {
          try {
            await page.locator("#atlas-chapter").first().click({ timeout: 2500 });
            for (let w = 0; w < 10; w++) {
              await page.waitForTimeout(300);
              const newTitle = await page.evaluate(() => (document.querySelector("#map-title")?.textContent || "").trim());
              if (newTitle && detectChapterIdx(newTitle) === targetIdx) {
                return { switched: true, region: targetId, title: newTitle, bt: btnMeta.bt, tt: btnMeta.tt };
              }
            }
          } catch (e) { }
        }
        if (!runtime._chapDiagShot) {
          runtime._chapDiagShot = true;
          await captureDebug(ctx, "chapter_switch_diag");
        }
        return { switched: false, reason: "enter_no_change", curTitle, bt: btnMeta.bt, tt: btnMeta.tt };
      };

      if (cfg.mode === "push" && s.unlockedStages.length > 0) {
        if (!runtime.chapterLevelGates) runtime.chapterLevelGates = {};
        const curAvgLv = runtime.lastKnownAvgLv || 0;
        const curChapIdx = detectChapterIdx(s.mapTitle);

        // v2.75.1 0-PASS 单局真实全成本动态计算（含 10% 买入费的电路能量 + 按更便宜渠道折算的体力卡消耗）
        const calcRunFullCost = (diff) => {
          const pb = (runtime.marketData && runtime.marketData.poolsById) || {};
          const enP = Number((pb["circuit-energy"] && pb["circuit-energy"].price) || 500);
          const enBuy = enP * (diff === "hard" ? 3 : 2) * 1.10;
          const goldP = Number((pb["gold"] && pb["gold"].price) || 170000);
          const fatP = Number((pb["fatigue-reset"] && pb["fatigue-reset"].hasLiquidity && pb["fatigue-reset"].price) || 0);
          const cardCost = (fatP > 0) ? Math.min(fatP * 1.10, goldP * 0.20) : (goldP * 0.20);
          const fatCost = cardCost * ((diff === "hard" ? 25 : 20) / 600);
          return Math.max(300, Math.round(enBuy + fatCost));
        };

        // v2.75.1 纯行情驱动连续打宝执行器：
        //  - 市场火热就一直连刷连卖；2 局手黑亏本只短冷却 30 分钟（绝不锁死 4 小时），若期间价格再暴涨 +35% 立刻提前解禁！
        if (runtime.activeFarmTask) {
          const ft = runtime.activeFarmTask;
          if (ft.kind === "hotmat") {
            const curTopQty = (runtime.marketData && Array.isArray(runtime.marketData.inventory))
              ? (runtime.marketData.inventory.find(x => x.id === ft.topMatId)?.qty || 0)
              : 0;
            const runFullCostNow = calcRunFullCost(ft.targetDiff || "normal");
            const spentFull = (ft.farmedCount || 0) * runFullCostNow;
            const realLootWithCopper = Number(ft.realLootCopper || 0) + (ft.farmedCount || 0) * 200;
            const gotTop = ((ft.topDropped || 0) > 0) || (curTopQty > (ft.startTopQty || 0));
            const fRadarNow = (runtime.marketData && Array.isArray(runtime.marketData.farmRadar)) ? runtime.marketData.farmRadar : [];
            const targetFr = fRadarNow.find(fr => fr.chapter === (ft.targetChapIdx + 1));
            const mainFr = fRadarNow.find(fr => fr.chapter === (ft.returnChapIdx + 1));
            if (gotTop && runtime._farmStopInfo && runtime._farmStopInfo[ft.targetChapIdx]) {
              delete runtime._farmStopInfo[ft.targetChapIdx];
            }
            if ((ft.farmedCount || 0) >= 2 && !gotTop && realLootWithCopper < spentFull * 0.85) {
              ft.runsLeft = 0;
              runtime._farmStopInfo = runtime._farmStopInfo || {};
              const prevStop = runtime._farmStopInfo[ft.targetChapIdx];
              const streak = (prevStop && (now - (prevStop.at || 0) < 4 * 3600 * 1000)) ? ((prevStop.streak || 1) + 1) : 1;
              const cdMin = Math.min(90, streak * 30); // 首轮手黑仅冷 30 分钟，连亏才阶梯到 60/90 分钟（封顶 90 分钟）
              const stopPrice = (targetFr && targetFr.topPrice) || ft.startTopPrice || 0;
              runtime._farmStopInfo[ft.targetChapIdx] = { until: now + cdMin * 60 * 1000, streak, stopPrice, at: now };
              log(`🛑 [2局实测亏本短止损] 第 ${ft.targetChapIdx + 1} 章试打 ${ft.farmedCount} 局实掉含铜 ~${realLootWithCopper} 铜 < 全成本 ${spentFull} 铜×85% 且未出「${ft.topMatName || "目标料"}」，先回主线冲级（短冷 ${cdMin} 分钟，若暴涨 +35% 自动提前解禁）！`, "WARN");
            }
            const stillHot = !!(cfg.autoDynFarm !== false && targetFr && targetFr.topTurnover >= 15000 && (targetFr.estNetCopper + 200) >= Math.max(runFullCostNow * 1.00, ((mainFr ? mainFr.estNetCopper : 0) + 200) * 1.8));
            if (!stillHot) {
              ft.runsLeft = 0;
              log(`📉 [行情转凉→回主线升级] 第 ${ft.targetChapIdx + 1} 章爆款热度已回落（估算 ${targetFr ? targetFr.estNetCopper : 0} 铜/局 vs 全成本 ${runFullCostNow} 铜），自动收手切回主线章继续冲级！`);
            }
          } else if (cfg.autoDynFarm === false) {
            ft.runsLeft = 0;
          }
          if ((ft.runsLeft || 0) <= 0) {
            if (curChapIdx !== ft.returnChapIdx && ft.returnChapIdx >= 0) {
              const back = await switchChapterViaAtlas(ft.returnChapIdx);
              if (back && back.switched) {
                runtime.lastClickAt = now;
                if (ft.prevDiff && cfg.difficulty !== ft.prevDiff) { cfg.difficulty = ft.prevDiff; saveConfig(); }
                runtime.activeFarmTask = null;
                log(`✅ [动态打宝收工] 已自动切回原主线章节「${back.title || ("第" + (ft.returnChapIdx + 1) + "章")}」（难度恢复 ${cfg.difficulty}）继续全速冲级！`);
                return;
              }
            } else {
              if (ft.prevDiff && cfg.difficulty !== ft.prevDiff) { cfg.difficulty = ft.prevDiff; saveConfig(); }
              runtime.activeFarmTask = null;
              log(`✅ [动态打宝收工] 已恢复主线冲级模式（难度 ${cfg.difficulty}）！`);
            }
          } else {
            if (curChapIdx !== ft.targetChapIdx) {
              const moved = await switchChapterViaAtlas(ft.targetChapIdx);
              if (moved && moved.switched) {
                runtime.lastClickAt = now;
                log(`🎯 [动态打宝切图] 已切入「${moved.title || ("第" + (ft.targetChapIdx + 1) + "章")}」执行高收益打宝（${ft.reason}，剩余 ${ft.runsLeft} 局）！`);
                return;
              } else {
                // 切图失败打印明确诊断原因并短冷却 1 分钟重试防卡死
                log(`⚠ [动态打宝切图未完成] 目标第 ${ft.targetChapIdx + 1} 章失败（原因:${moved?.reason || "?"} · 镇:${moved?.tt || "-"} · 图:${moved?.bt || "-"}），1 分钟后重试`, "WARN");
                runtime._lastHotMatSwitchFailAt = now;
                runtime.activeFarmTask = null;
              }
            } else {
              if (ft.targetDiff && cfg.difficulty !== ft.targetDiff) {
                cfg.difficulty = ft.targetDiff;
                saveConfig();
              }
              const wantStage = (ft.targetDungeonId && s.unlockedStages.find(st => st.id === String(ft.targetDungeonId)))
                || [...s.unlockedStages].reverse().find(st => st.cleared)
                || s.unlockedStages[s.unlockedStages.length - 1];
              if (wantStage && !wantStage.selected && now - runtime.lastClickAt >= 1200) {
                const clicked = await page.evaluate((id) => {
                  const btn = document.querySelector(`#map-cards button.regional-node[data-dungeon="${id}"]`);
                  if (btn && !btn.disabled) { btn.click(); return true; }
                  return false;
                }, wantStage.id);
                if (clicked) {
                  runtime.lastClickAt = now;
                  runtime.activeDungeonId = wantStage.id;
                  runtime.activeStageName = wantStage.name;
                  log(`🎯 [动态打宝选关] 选中高爆率/赏金关「${wantStage.name}」(#${wantStage.id} · ${ft.reason})`);
                  return;
                }
              }
            }
          }
        } else if (cfg.autoDynFarm !== false && curChapIdx >= 1 && !runtime._easyGearWinsLeft) {
          // 判定 1（v2.77.1 源码级赏金资格门禁）：每晚 20:30~21:45 偷「<3人空榜赏金」(≥800铜)
          //  严格读取官方 #regional-boss[data-bounty-destinations] 服务端实时资格（过滤 overlevel 超等级上限 / underlevel / locked），绝不白打无排名资格的赏金！
          const dB = new Date();
          const hhmm = dB.getHours() * 100 + dB.getMinutes();
          const dayKey = dB.toISOString().slice(0, 10);
          const sniped = (cfg.s1BountySnipedDate === dayKey && Array.isArray(cfg.s1BountySnipedRooms)) ? cfg.s1BountySnipedRooms : [];
          const bGems = (runtime.marketData && Array.isArray(runtime.marketData.bountyGems)) ? runtime.marketData.bountyGems : [];
          const roomToChap = (rm) => rm <= 8 ? 1 : (rm <= 40 ? Math.floor((rm - 9) / 4) + 2 : 10);
          const bountyDestMeta = await page.evaluate(() => {
            const boss = document.getElementById("regional-boss");
            if (!boss || !boss.dataset || !boss.dataset.bountyDestinations) return null;
            try {
              const list = JSON.parse(boss.dataset.bountyDestinations || "[]");
              return { level: Number(boss.dataset.bountyLevel || 0), list };
            } catch (e) { return null; }
          });
          if (bountyDestMeta && Array.isArray(bountyDestMeta.list) && bountyDestMeta.list.length > 0) {
            runtime._bountyDestMap = Object.fromEntries(bountyDestMeta.list.map(d => [String(d.id), d]));
            if (bountyDestMeta.level > 0) runtime._bountySquadLv = bountyDestMeta.level;
          }
          if (hhmm >= 2030 && hhmm <= 2145) {
            const destMap = runtime._bountyDestMap || {};
            const squadLvForBounty = runtime._bountySquadLv || curAvgLv || 0;
            const openB = bGems.find(g => {
              const ch = roomToChap(Number(g.room));
              if (g.count >= 3 || g.estShare < 800 || ch > (curChapIdx + 1) || sniped.includes(String(g.room))) return false;
              const dest = destMap[String(g.room)];
              if (dest && dest.reason) return false; // 服务端明确判定 overlevel/underlevel/locked → 绝不白打！
              if (g.maxLv && squadLvForBounty > 0 && squadLvForBounty > Number(g.maxLv)) return false;
              if (!dest && ch === (curChapIdx + 1)) return false; // 未核实资格时仅限已通关低章
              if ((g.mode || "normal") === "hard" && curAvgLv < ch * 10 + 10) return false;
              return true;
            });
            if (openB) {
              const ch = roomToChap(Number(openB.room));
              runtime.activeFarmTask = {
                kind: "bounty",
                targetChapIdx: ch - 1,
                targetDungeonId: String(openB.room),
                targetDiff: openB.mode || "normal",
                runsLeft: 1,
                returnChapIdx: curChapIdx,
                prevDiff: cfg.difficulty,
                reason: `22:00合资格空榜赏金 ${openB.mapName}[${openB.mode}] ${openB.count}/3人 ≈+${openB.estShare}铜`,
              };
              log(`🏆 [自动偷空榜启动] 服务端核验合资格且稳过：${runtime.activeFarmTask.reason}！打完 1 把立刻回主线章！`);
              return;
            }
          }
          // 判定 2（v2.75.1 真实全成本 + 弹性短冷 + 暴涨提前解禁）：
          //  ① 市场真火热：该章头号材料 24h 成交 ≥ 20,000 铜（全服抢手，打出秒卖）；
          //  ② 扣除「电路含税 + 体力卡折旧」全成本后仍净赚 ≥ 10%，且领先当前冲级章 ≥ 2.2 倍；
          //  ③ 手黑止损后仅冷 30 分钟，且若冷却期内价格再涨 ≥ +35% 立刻提前解禁抓二波！
          const fRadar = (runtime.marketData && Array.isArray(runtime.marketData.farmRadar)) ? runtime.marketData.farmRadar : [];
          const curChapObj = fRadar.find(fr => fr.chapter === (curChapIdx + 1));
          const curChapYield = curChapObj ? curChapObj.estNetCopper : 0;
          const runFullCost = calcRunFullCost("normal");
          const hotChap = fRadar.find(fr => {
            if (fr.chapter > curChapIdx || fr.topTurnover < 20000) return false;
            const stopInfo = runtime._farmStopInfo && runtime._farmStopInfo[fr.chapter - 1];
            if (stopInfo && now < stopInfo.until) {
              const breakout = stopInfo.stopPrice > 0 && fr.topPrice >= stopInfo.stopPrice * 1.35;
              if (!breakout) return false;
              log(`🚀 [暴涨提前解禁] 第 ${fr.chapter} 章「${fr.topMat}」已从 ${stopInfo.stopPrice} 铜暴涨至 ${fr.topPrice} 铜（≥+35%），提前解除冷却立刻出击！`);
              delete runtime._farmStopInfo[fr.chapter - 1];
            }
            return (fr.estNetCopper + 200) >= Math.max(runFullCost * 1.10, (curChapYield + 200) * 2.2);
          });
          if (hotChap && now - (runtime._lastHotMatSwitchFailAt || 0) >= 60000) {
            const kitInv = (runtime.marketData && Array.isArray(runtime.marketData.inventory))
              ? (runtime.marketData.inventory.find(x => x.id === `expedition-kit-ch${hotChap.chapter}`)?.qty || 0)
              : 0;
            const startTopQty = (runtime.marketData && Array.isArray(runtime.marketData.inventory))
              ? (runtime.marketData.inventory.find(x => x.id === hotChap.topId)?.qty || 0)
              : 0;
            const useHard = (curAvgLv >= hotChap.chapter * 10 + 12) && kitInv >= 2;
            const farmDiff = useHard ? "hard" : "normal";
            const multStr = curChapYield > 0 ? `${((hotChap.estNetCopper + 200) / (curChapYield + 200)).toFixed(1)}×本主线章` : `超全成本${Math.round(((hotChap.estNetCopper + 200) / runFullCost) * 100)}%`;
            runtime.activeFarmTask = {
              kind: "hotmat",
              targetChapIdx: hotChap.chapter - 1,
              targetDungeonId: "",
              targetDiff: farmDiff,
              runsLeft: 999, // 纯行情驱动：热就一直连刷连卖，行情一凉或2局实测亏本短冷30分钟！
              farmedCount: 0,
              realLootCopper: 0,
              topDropped: 0,
              topMatId: hotChap.topId || "",
              topMatName: hotChap.topMat || "",
              startTopQty,
              startTopPrice: hotChap.topPrice || 0,
              returnChapIdx: curChapIdx,
              prevDiff: cfg.difficulty,
              reason: `第${hotChap.chapter}章火热「${hotChap.topMat} ${hotChap.topPrice}铜 · 成交${Math.round(hotChap.topTurnover / 1000)}K」(${multStr} · 全成本${runFullCost}铜) [${farmDiff}]`,
            };
            log(`🔥 [纯行情驱动连续打宝] ${runtime.activeFarmTask.reason}！切过去持续连刷变现，行情转凉再自动回主线升级！`);
            return;
          }
        }

        const nextChapIdx = curChapIdx + 1;
        const nextGate = runtime.chapterLevelGates[nextChapIdx];
        const ranSinceGate = nextGate ? (runtime.winCount > (nextGate.winsAtGate || 0)) : true;
        if (nextGate && ranSinceGate && curAvgLv > 0 && curAvgLv >= nextGate.needLv) {
          delete runtime.chapterLevelGates[nextChapIdx];
          runtime._lastChapterCheckAt = 0;
          log(`📈 全队均级已达 Lv.${curAvgLv} ≥ 第 ${nextChapIdx + 1} 章门槛 Lv.${nextGate.needLv}，立刻尝试跨入下一章！`);
        }
        const blockedByNextGate = !!(runtime.chapterLevelGates[nextChapIdx] && (!ranSinceGate || curAvgLv === 0 || curAvgLv < runtime.chapterLevelGates[nextChapIdx].needLv));

        // v2.37.0 跨章自动推进：适配真实弹窗 section.world-atlas-dialog + 轮询等待服务端响应 + 失败输出诊断！
        if (s.lastNodeCleared && !blockedByNextGate && nextChapIdx < CHAPTER_ORDER.length && now - (runtime._lastChapterCheckAt || 0) > 30000) {
          runtime._lastChapterCheckAt = now;
          const moved = await switchChapterViaAtlas(nextChapIdx);
          if (moved && moved.switched) {
            runtime.lastClickAt = now;
            runtime.failedStages = {};
            runtime.levelGatedStages = {};
            log(`🗺 当前章节已全部通关！成功跨入新章节「${moved.title || moved.region}」继续开荒冲级！`);
            return;
          } else {
            log(`ℹ [跨章检测] 暂未切入第 ${nextChapIdx + 1} 章（原因:${moved?.reason || "?"} · 按钮:${moved?.bt || "-"} · 小镇:${moved?.tt || "-"}）`);
          }
        }
        // v2.53.0 持久化失败锁恢复 + 补录刚才 15:46 因「已返回」漏锁的 2-2 赤炼工坊(#10)，防止重启/停挂后立刻又冲 2-2！
        if (!runtime._failedStagesRestored) {
          runtime._failedStagesRestored = true;
          if (cfg.s1FailedStages && typeof cfg.s1FailedStages === "object") {
            runtime.failedStages = Object.assign({}, cfg.s1FailedStages, runtime.failedStages || {});
          }
          if (!cfg.s1V2530Lock10Seeded) {
            cfg.s1V2530Lock10Seeded = true;
            if (!cfg.s1AvgWeaponLv) cfg.s1AvgWeaponLv = 7.5;
            if (!runtime.failedStages["10"]) {
              runtime.failedStages["10"] = { at: nowStr(), failAtMs: now, winCountAtFail: runtime.winCount || 0, failAvgLv: curAvgLv || 15, name: "赤炼工坊" };
            }
            cfg.s1FailedStages = Object.assign({}, runtime.failedStages);
            saveConfig();
          }
        }
        // v2.67.0 解除死锁：删掉用 avgWepLv 卡死推图的硬门禁（蓝武 Lv.5 评分高于绿武 Lv.10 导致均武级永远 <10.5，把 Lv.15 队伍永久锁死在 2-1 灰烬城道！）；
        // 统一交由真实实战胜负 failedStages 动态调控：升 1 级或稳刷 4 局满 25 分钟即重新冲最高未通关卡！
        let failMapDirty = false;
        for (const [fid, info] of Object.entries(runtime.failedStages || {})) {
          const failLv = Number(info && (info.failAvgLv ?? info.avgLv) || 0);
          const needLvDelta = 1.0;
          const needWins = 4;
          const needWaitMs = 25 * 60 * 1000;
          const leveledUp = curAvgLv > 0 && failLv > 0 && curAvgLv >= failLv + needLvDelta;
          const elapsed = info && info.failAtMs ? (now - info.failAtMs) : Infinity;
          const winsSince = info && Number.isFinite(info.winCountAtFail) ? (runtime.winCount - info.winCountAtFail) : 99;
          if (leveledUp || (winsSince >= needWins && elapsed >= needWaitMs)) {
            delete runtime.failedStages[fid];
            failMapDirty = true;
            log(`🔄 ${leveledUp ? `全队已从 Lv.${failLv} 升至 Lv.${curAvgLv}` : `稳刷 ${needWins} 局换装提战完成`}，重新解禁冲关「${(info && info.name) || ("#" + fid)}」(#${fid})！`);
          }
        }
        if (failMapDirty) {
          cfg.s1FailedStages = Object.assign({}, runtime.failedStages);
          saveConfig();
        }
        let target = null;
        for (let i = s.unlockedStages.length - 1; i >= 0; i--) {
          const st = s.unlockedStages[i];
          if (!runtime.failedStages[st.id] && !runtime.levelGatedStages[st.id]) { target = st; break; }
        }
        // v2.82.1 修复新章节首关连简单也失败时（如第3章雪岭古道）6连败自杀循环：本章全关受阻时自动退回上一章稳刷练级！
        if (!target) {
          const curChapForBack = detectChapterIdx(s.mapTitle);
          if (curChapForBack > 0 && now - (runtime._lastChapterBackAt || 0) > 20000) {
            runtime._lastChapterBackAt = now;
            if (!runtime.chapterLevelGates) runtime.chapterLevelGates = {};
            const nextWantLv = (curAvgLv || 21) + 1;
            runtime.chapterLevelGates[curChapForBack] = { needLv: nextWantLv, at: now, winsAtGate: runtime.winCount };
            log(`📉 本章「${s.mapTitle || ("第" + (curChapForBack + 1) + "章")}」所有已解锁关卡均受阻（均级 Lv.${curAvgLv || "?"}），自动退回上一章稳刷冲 Lv.${nextWantLv} 再来！`, "WARN");
            const backMoved = await switchChapterViaAtlas(curChapForBack - 1);
            if (backMoved && backMoved.switched) {
              runtime.lastClickAt = now;
              runtime.status = `📉 退回「${backMoved.title || "上一章"}」稳刷练级冲 Lv.${nextWantLv}…`;
              return;
            }
          }
          target = s.unlockedStages[0];
        }
        if (target && !target.selected && now - runtime.lastClickAt >= 1200) {
          const clicked = await page.evaluate((id) => {
            const btn = document.querySelector(`#map-cards button.regional-node[data-dungeon="${id}"]`);
            if (btn && !btn.disabled) { btn.click(); return true; }
            return false;
          }, target.id);
          if (clicked) {
            runtime.lastClickAt = now;
            runtime.activeDungeonId = target.id;
            runtime.activeStageName = target.name;
            log(`🎯 开荒推图模式：自动选中最高可打关卡「${target.name}」(#${target.id})`);
            return;
          }
        }
      }

      if (s.selectedDungeonId) {
        runtime.activeDungeonId = s.selectedDungeonId;
        runtime.activeStageName = s.selectedStageName;
      }

      if (cfg.difficulty !== "keep" && s.currentDiff && s.currentDiff !== cfg.difficulty) {
        if (now - runtime.lastClickAt >= 1200) {
          const changed = await page.evaluate((want) => {
            const sel = document.querySelector('#v457-preparation select[data-v457-difficulty="true"]');
            if (!sel) return false;
            const opt = sel.querySelector(`option[value="${want}"]`);
            if (!opt || opt.disabled) return false;
            sel.value = want;
            sel.dispatchEvent(new Event("change", { bubbles: true }));
            return true;
          }, cfg.difficulty);
          if (changed) {
            runtime.lastClickAt = now;
            log(`⚙ 锁定难度为「${cfg.difficulty === "normal" ? "普通(2.15×经验)" : cfg.difficulty === "easy" ? "简单(低门槛·仅0.46×经验)" : cfg.difficulty === "hard" ? "困难" : cfg.difficulty}」`);
            return;
          }
        }
      }

      // v2.47.0 出征面板(#v457-preparation)自动勾选/填满血瓶与蓝瓶携带量（避免背包有药水但出征没勾携带导致进图 0 瓶！）
      if (!runtime._v457PrepCheckedThisOpen) {
        runtime._v457PrepCheckedThisOpen = true;
        const prepRes = await page.evaluate(() => {
          const prep = document.querySelector("#v457-preparation") || document.querySelector(".regional-map-modal");
          if (!prep) return { found: false };
          const actions = [];
          const cbs = Array.from(prep.querySelectorAll('input[type="checkbox"]'));
          for (const cb of cbs) {
            if (cb.disabled) continue;
            const lbl = ((cb.closest("label")?.textContent || cb.parentElement?.textContent || "") + " " + (cb.getAttribute("aria-label") || "")).trim();
            if (/血瓶|蓝瓶|能量瓶|药水|补给/.test(lbl) && !cb.checked) {
              cb.click();
              actions.push(`勾选:${lbl.slice(0, 20)}`);
            }
          }
          const inps = Array.from(prep.querySelectorAll('input[type="number"], input[inputmode="numeric"]'));
          for (const inp of inps) {
            if (inp.disabled || inp.hidden) continue;
            const lbl = ((inp.closest("label")?.textContent || inp.parentElement?.textContent || "") + " " + (inp.getAttribute("aria-label") || "") + " " + (inp.name || "")).trim();
            if (/血瓶|蓝瓶|能量瓶|potion|health|energy/i.test(lbl)) {
              const cur = Number(inp.value || 0);
              const maxV = Number(inp.max || 5) || 5;
              const want = Math.min(5, maxV);
              if (cur === 0 && want > 0) {
                const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
                if (setter) setter.call(inp, String(want));
                else inp.value = String(want);
                inp.dispatchEvent(new Event("input", { bubbles: true }));
                inp.dispatchEvent(new Event("change", { bubbles: true }));
                actions.push(`${lbl.slice(0, 12)}→${want}`);
              }
            }
          }
          const fillBtn = Array.from(prep.querySelectorAll("button")).find(b => !b.disabled && /补满药|装满药|携带药|一键补给/.test((b.textContent || "").trim()));
          if (fillBtn) { fillBtn.click(); actions.push((fillBtn.textContent || "").trim()); }
          return { found: true, actions, htmlSample: prep.outerHTML.slice(0, 2500) };
        });
        if (prepRes && prepRes.found) {
          runtime.marketData._v457PrepHtml = prepRes.htmlSample;
          if (prepRes.actions && prepRes.actions.length > 0) {
            log(`🧪 [出征自动带药] 已在出征备战栏配置：${prepRes.actions.join(" · ")}！`);
            await page.waitForTimeout(350);
          }
        }
      }

      if (s.startBtnInfo) {
        if (s.startBtnInfo.disabled) {
          const lvMatch = (s.startBtnInfo.text || "").match(/平均等级需达到\s*Lv\.?(\d+)|需达到\s*Lv\.?(\d+)|等级不足/i);
          if (lvMatch && cfg.mode === "push" && s.selectedDungeonId) {
            const needLv = parseInt(lvMatch[1] || lvMatch[2] || "0", 10) || 99;
            if (s.unlockedStages.length > 1) {
              runtime.levelGatedStages[s.selectedDungeonId] = { needLv, at: now };
              log(`📈 「${s.selectedStageName || s.selectedDungeonId}」需要队均 Lv.${needLv}，自动退回上一关刷普通本升级！`);
              runtime.status = `📈 新关需 Lv.${needLv}，自动切回上一关刷级…`;
              runtime.alertLevel = "normal";
              return;
            }
            // 若新章节第 1 关就提示等级不足（例如刚换上 Lv.1 胧/曜翎），自动记录门槛并退回上一章稳刷，升够级再自动跨回！
            const curChapIdx = detectChapterIdx(s.mapTitle);
            if (curChapIdx > 0) {
              if (!runtime.chapterLevelGates) runtime.chapterLevelGates = {};
              runtime.chapterLevelGates[curChapIdx] = { needLv, at: now, winsAtGate: runtime.winCount };
              log(`📈 新章节「${s.mapTitle || ("第" + (curChapIdx + 1) + "章")}」首关需队均 Lv.${needLv}，自动退回上一章稳刷练级（达标后自动重进）！`);
              const backMoved = await switchChapterViaAtlas(curChapIdx - 1);
              if (backMoved && backMoved.switched) {
                runtime.lastClickAt = now;
                runtime.status = `📈 退回「${backMoved.title || "上一章"}」练级冲 Lv.${needLv}…`;
                runtime.alertLevel = "normal";
                return;
              }
            }
          }
          runtime.status = `⚠ 「${s.startBtnInfo.text}」按钮不可用（可能缺体力/整备包/未解锁）`;
          runtime.alertLevel = "warn";
        } else if (now - runtime.lastClickAt >= 1500) {
          const ok = await page.evaluate(() => {
            const b = document.querySelector("#dungeon-side, #dungeon-enter");
            if (b && !b.disabled) { b.click(); return true; }
            return false;
          });
          if (ok) {
            runtime.lastClickAt = now;
            runtime.enteringUntil = now + 6000;
            runtime.fsm = "ENTERING";
            runtime.status = `🚀 点击「${s.startBtnInfo.text}」(${runtime.activeStageName || "当前关"})…`;
            log(`🚀 点击「${s.startBtnInfo.text}」→ ${runtime.activeStageName || "当前关"} [${s.currentDiff || cfg.difficulty}]`);
          }
        }
      } else {
        runtime.status = "⚠ 副本面板已开但未找到出征按钮，请检查页面";
        runtime.alertLevel = "warn";
      }
    }
  } catch (e) {
    runtime.lastErr = String(e && e.message || e);
    log(`⚠ 状态机异常：${runtime.lastErr}`, "ERROR");
  } finally {
    writeStateFile();
    runtime._tickBusy = false;
  }
}

async function executeResourceTradeDOM(ctx, assetId, assetName, side, amount, opts = {}) {
  const { page, runtime } = ctx;
  // v2.41.0 交易前实时锁校验：外部后台轮询遇到主状态机正忙立刻让路；主状态机内部显式调用(fromFsm)允许执行，遇验证弹窗永远停手！
  if ((!opts.fromFsm && runtime._tickBusy) || runtime.tradingLock || (runtime.snap && runtime.snap.captchaOpen)) return false;
  runtime.tradingLock = true;
  try {
    // 1) 若「交易」窗口尚未打开，先清理挡路的「出征地图面板 / 能量不足弹窗」（绝不碰人机/钱包框），再点击城镇「市场」按钮
    const alreadyOpen = await page.evaluate(() => !!document.querySelector('[role="dialog"][aria-label="交易"]:not([hidden])'));
    if (!alreadyOpen) {
      const hadBlocker = await page.evaluate(() => {
        let hit = false;
        const blockers = Array.from(document.querySelectorAll('#map-close, .regional-map-modal button, [role="dialog"]:not([aria-label="交易"]) button, .modal:not(.wallet-panel) button'));
        for (const b of blockers) {
          if (b.disabled || b.hidden || b.closest(".wallet-panel") || b.closest(".ew-human-check")) continue;
          const r = b.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) continue;
          const t = (b.textContent || "").trim();
          const aria = (b.getAttribute("aria-label") || "").trim();
          if (b.id === "map-close" || /^(取消|关闭|返回|暂不|知道了|×|✕|x)$/i.test(t) || /关闭|返回|close/i.test(aria)) {
            try { b.click(); hit = true; } catch {}
          }
        }
        return hit;
      });
      if (hadBlocker) await page.waitForTimeout(350);
      const opened = await page.evaluate(() => {
        const mb = document.querySelector('button[data-ember-trade]:not(:disabled)')
          || Array.from(document.querySelectorAll("button")).find(b => /^市场$|交易市场/.test((b.textContent || "").trim()) && !b.disabled);
        if (mb) { mb.click(); return true; }
        return false;
      });
      if (!opened) return false;
      await page.waitForTimeout(850);
    }

    // 2) 切到「资源」顶栏（严格定位 #ew-trade-equipment-modal，绝不误匹配 DOM 靠前的隐藏 .modal wallet-panel！）
    await page.evaluate(() => {
      const dlg = document.querySelector('#ew-trade-equipment-modal, section.ew-exchange[role="dialog"][aria-label="交易"]');
      if (!dlg) return;
      const t = dlg.querySelector('nav.ex-main-tabs button[data-main="resource"]')
        || Array.from(dlg.querySelectorAll("button")).find(b => /^资源$/.test((b.textContent || "").trim()));
      if (t) t.click();
    });
    await page.waitForTimeout(650);

    // 3) v2.42.1 精准选中目标资源池：先直找 → 若未在默认页则自动点「全部」分类/在市场搜索框输入商品名定位，彻底解决非热门材料(如河滩麻纤/芦露草/蓝瓶)搜不到的问题！
    const findAndClickPool = async () => {
      return await page.evaluate(({ id, name }) => {
        const exact = id ? document.querySelector(`button[data-cm="pool"][data-pool="${id}"]`) : null;
        if (exact && !exact.disabled && exact.getBoundingClientRect().width > 0) { exact.click(); return true; }
        const all = Array.from(document.querySelectorAll('button[data-cm="pool"]')).filter(b => !b.disabled && b.getBoundingClientRect().width > 0);
        const hit = all.find(b => (b.getAttribute("title") === name) || (b.getAttribute("aria-label") === name) || (b.textContent || "").includes(name));
        if (hit) { hit.click(); return true; }
        return false;
      }, { id: assetId, name: assetName });
    };
    let picked = await findAndClickPool();
    if (!picked) {
      await page.waitForTimeout(500);
      picked = await findAndClickPool();
    }
    if (!picked) {
      await page.evaluate((name) => {
        const dlg = document.querySelector('#ew-trade-equipment-modal, section.ew-exchange[role="dialog"][aria-label="交易"]') || document;
        const pickerBtn = dlg.querySelector('button[data-cm="asset-picker"]');
        if (pickerBtn && !pickerBtn.disabled && pickerBtn.getAttribute("aria-expanded") !== "true") pickerBtn.click();
        const allTab = Array.from(dlg.querySelectorAll("button")).find(b => !b.disabled && b.getBoundingClientRect().width > 12 && /^全部$/.test((b.textContent || "").trim()));
        if (allTab) allTab.click();
        const searchInp = Array.from(dlg.querySelectorAll('input[type="search"], input[type="text"], input[placeholder*="搜索"], input[data-cm*="search"]')).find(el => {
          const r = el.getBoundingClientRect();
          return !el.disabled && !el.hidden && el.id !== "cm-amount" && r.width > 40 && r.height > 12;
        });
        if (searchInp && name) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
          if (setter) setter.call(searchInp, name);
          else searchInp.value = name;
          searchInp.dispatchEvent(new Event("input", { bubbles: true }));
          searchInp.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }, assetName);
      await page.waitForTimeout(600);
      picked = await findAndClickPool();
    }
    if (!picked) {
      if (ctx.log) ctx.log(`⚠ [资源交易] 市场池未定位到「${assetName}」(${assetId})`, "WARN");
      await closeMarketModalOnly(page);
      return false;
    }
    await page.waitForTimeout(550);

    // 4) 切到「兑换」子页，等渲染完再精准点击 button[data-cm="mode"][data-mode="buy|sell"]！
    await page.evaluate(() => {
      const dlg = document.querySelector('#ew-trade-equipment-modal, section.ew-exchange[role="dialog"][aria-label="交易"]');
      if (!dlg) return;
      const swapTab = Array.from(dlg.querySelectorAll("button")).find(b => /^兑换$/.test((b.textContent || "").trim()));
      if (swapTab) swapTab.click();
    });
    await page.waitForTimeout(350);
    await page.evaluate((s) => {
      const modeBtn = document.querySelector(`button[data-cm="mode"][data-mode="${s}"]`);
      if (modeBtn && modeBtn.getAttribute("aria-pressed") !== "true") modeBtn.click();
    }, side);
    await page.waitForTimeout(450);

    // 5) 将「计价方式」(#cm-amount-asset) 设为按资源数量("resource")，在 #cm-amount 填入精确数量，点击「确认报价」(button[data-cm="quote"])
    const submitted = await page.evaluate(async (amt) => {
      const unitSel = document.querySelector("#cm-amount-asset");
      if (unitSel && unitSel.value !== "resource") {
        const resOpt = unitSel.querySelector('option[value="resource"]');
        if (resOpt) {
          unitSel.value = "resource";
          unitSel.dispatchEvent(new Event("change", { bubbles: true }));
          await new Promise(r => setTimeout(r, 120));
        }
      }
      const inp = document.querySelector("#cm-amount");
      if (!inp) return false;
      inp.focus();
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      if (setter) setter.call(inp, String(amt));
      else inp.value = String(amt);
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      inp.dispatchEvent(new Event("change", { bubbles: true }));
      await new Promise(r => setTimeout(r, 180));
      const quoteBtn = document.querySelector('button[data-cm="quote"], button[data-quick-confirm="true"]');
      if (quoteBtn && !quoteBtn.disabled) { quoteBtn.click(); return true; }
      return false;
    }, amount);
    if (!submitted) {
      if (ctx.log) ctx.log(`⚠ [资源交易] 「${assetName}」(${side} ×${amount}) 报价按钮不可用`, "WARN");
      await closeMarketModalOnly(page);
      return false;
    }
    await page.waitForTimeout(900);

    // 6) 在二次确认弹窗 (.cm-final-review) 点击「确认交易」(button[data-market-review-confirm="true"])
    const confirmRes = await page.evaluate(() => {
      const ok = document.querySelector('button[data-market-review-confirm="true"]')
        || Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^确认交易$|^确认购买$|^确认卖出$/.test((b.textContent || "").trim()));
      if (ok && !ok.disabled) { ok.click(); return { ok: true }; }
      const ticket = document.querySelector("aside.cm-ticket");
      const errEl = document.querySelector('.cm-error, .cm-status, .toast, .notice, [role="alert"]');
      const txt = ((errEl && errEl.innerText) || (ticket && ticket.innerText) || "").replace(/\s+/g, " ").trim().slice(0, 180);
      return { ok: false, msg: txt };
    });
    const confirmed = !!(confirmRes && confirmRes.ok);
    if (!confirmed && confirmRes && confirmRes.msg && ctx.log) {
      ctx.log(`ℹ [资源交易确认失败详情] ${assetName}(${side} ×${amount})：${confirmRes.msg}`);
    }
    await page.waitForTimeout(800);
    await closeMarketModalOnly(page);
    if (confirmed && runtime._runDropTrack && !runtime._runDropTrack.settled && assetId) {
      const sign = side === "buy" ? 1 : -1;
      runtime._runDropTrack.tradedDelta[assetId] = (runtime._runDropTrack.tradedDelta[assetId] || 0) + sign * Number(amount || 0);
    }
    return confirmed;
  } catch (e) {
    await closeMarketModalOnly(page);
    return false;
  } finally {
    runtime.tradingLock = false;
  }
}

async function executeExchangeSnipeDOM(ctx, kind, itemName, maxPrice, listingId = "") {
  const { page, runtime } = ctx;
  if (runtime._tickBusy || runtime.tradingLock || (runtime.snap && runtime.snap.captchaOpen)) return false;
  runtime.tradingLock = true;
  const mainKey = { equipment: "equipment", blueprint: "blueprints", gem: "gem", skin: "skin" }[kind] || "gem";
  const tabLabel = { equipment: "装备", gem: "宝石", blueprint: "图纸", skin: "皮肤" }[kind] || "宝石";
  try {
    const alreadyOpen = await page.evaluate(() => {
      const el = document.querySelector('#ew-trade-equipment-modal, section.ew-exchange[role="dialog"][aria-label="交易"]');
      if (!el || el.hidden) return false;
      const st = window.getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return st.display !== "none" && st.visibility !== "hidden" && r.width > 100 && r.height > 100;
    });
    if (!alreadyOpen) {
      const opened = await page.evaluate(() => {
        const mb = document.querySelector('button[data-ember-trade]:not(:disabled)')
          || Array.from(document.querySelectorAll("button")).find(b => /^市场$|交易市场/.test((b.textContent || "").trim()) && !b.disabled && b.getBoundingClientRect().width > 12);
        if (mb) { mb.click(); return true; }
        return false;
      });
      if (!opened) return false;
      await page.waitForTimeout(800);
    }

    // v2.44.1 根治 querySelector(', .modal') 误中隐藏登录框 wallet-panel 的致命 Bug：严格定位 #ew-trade-equipment-modal + nav.ex-main-tabs button[data-main="..."]！
    await page.evaluate(({ mk, lbl }) => {
      const dlg = document.querySelector('#ew-trade-equipment-modal, section.ew-exchange[role="dialog"][aria-label="交易"]');
      if (!dlg) return;
      const mainBtn = dlg.querySelector(`nav.ex-main-tabs button[data-main="${mk}"]`)
        || Array.from(dlg.querySelectorAll("nav.ex-main-tabs button")).find(b => (b.textContent || "").trim() === lbl);
      if (mainBtn && !mainBtn.classList.contains("active")) mainBtn.click();
    }, { mk: mainKey, lbl: tabLabel });
    await page.waitForTimeout(750);

    // 确保处于「购买」子页签，并用 #ew-trade-bag-search 精准搜索目标物品名！
    await page.evaluate((nm) => {
      const dlg = document.querySelector('#ew-trade-equipment-modal, section.ew-exchange[role="dialog"][aria-label="交易"]');
      if (!dlg) return;
      const buyTab = Array.from(dlg.querySelectorAll("button")).find(b => !b.disabled && b.getBoundingClientRect().width > 12 && /^购买$/.test((b.textContent || "").trim()));
      if (buyTab && !buyTab.classList.contains("active")) buyTab.click();
      if (nm) {
        const inp = dlg.querySelector('#ew-trade-bag-search')
          || Array.from(dlg.querySelectorAll('input[name="search"], input[type="search"], input[placeholder*="搜索"]')).find(el => !el.disabled && el.getBoundingClientRect().width > 40);
        if (inp) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
          if (setter) setter.call(inp, nm);
          else inp.value = nm;
          inp.dispatchEvent(new Event("input", { bubbles: true }));
          inp.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }
    }, itemName);
    await page.waitForTimeout(800);

    // v2.44.2 精确匹配 .ex-priced-tile（真实结构：button.ex-tile[data-item-key] + b.ex-price[title="铜钱 N"]）！
    const clickedItem = await page.evaluate(({ name, cap, lid }) => {
      const dlg = document.querySelector('#ew-trade-equipment-modal, section.ew-exchange[role="dialog"][aria-label="交易"]');
      if (!dlg) return "";
      const parseCopperPriceStr = (raw) => {
        if (!raw) return null;
        if (/金币|gold/i.test(raw) && !/铜|copper/i.test(raw)) return null;
        const kUnit = raw.match(/(\d+(?:\.\d+)?)\s*[kK]/);
        if (kUnit) return Math.round(parseFloat(kUnit[1]) * 1000);
        const cUnit = raw.match(/(\d[\d,]*)/);
        return cUnit ? parseInt(cUnit[1].replace(/,/g, ""), 10) : null;
      };
      const tiles = Array.from(dlg.querySelectorAll("#ew-trade-bag-items .ex-priced-tile, .ex-priced-tile")).filter(el => el.getBoundingClientRect().width > 20);
      let hitBtn = null;
      // 1) 优先按精确挂单 ID (data-item-key) 匹配，并校核价格 ≤ cap 且为铜钱
      if (lid) {
        const exactTile = tiles.find(t => {
          const b = t.querySelector(`button.ex-tile[data-item-key="${lid}"]`);
          if (!b) return false;
          const pEl = t.querySelector("b.ex-price");
          const pStr = (pEl && (pEl.getAttribute("title") || pEl.textContent)) || b.getAttribute("aria-label") || "";
          const p = parseCopperPriceStr(pStr);
          return p !== null && p > 0 && p <= cap;
        });
        if (exactTile) hitBtn = exactTile.querySelector("button.ex-tile");
      }
      // 2) 其次按商品名 + 铜钱价格 ≤ cap 匹配最便宜的一个！
      if (!hitBtn) {
        let bestP = Infinity;
        for (const t of tiles) {
          const b = t.querySelector("button.ex-tile");
          if (!b || b.disabled) continue;
          const meta = (b.getAttribute("aria-label") || "") + " " + (b.getAttribute("title") || "") + " " + (b.textContent || "");
          if (name && !meta.includes(name)) continue;
          const pEl = t.querySelector("b.ex-price");
          const pStr = (pEl && (pEl.getAttribute("title") || pEl.textContent)) || b.getAttribute("aria-label") || "";
          if (/金币|gold/i.test(pStr) && !/铜|copper/i.test(pStr)) continue;
          const p = parseCopperPriceStr(pStr);
          if (p !== null && p > 0 && p <= cap && p < bestP) {
            bestP = p;
            hitBtn = b;
          }
        }
      }
      if (hitBtn) {
        hitBtn.click();
        return "clicked";
      }
      return "";
    }, { name: itemName, cap: maxPrice, lid: listingId });
    if (!clickedItem) {
      if (runtime._exBuyMissShotVer !== VER) { runtime._exBuyMissShotVer = VER; await captureDebug(ctx, "exchange_buy_miss"); }
      await closeMarketModalOnly(page);
      return false;
    }
    await page.waitForTimeout(500);

    // 读取下单前真实铜钱余额，杜绝任何假阳性成功！
    const copBefore = await page.evaluate(async () => {
      try {
        const r = await fetch("/api/resource-market?market=resource&asset=scrap", { credentials: "same-origin", cache: "no-store" });
        if (!r.ok) return -1;
        const j = await r.json();
        return Number(j && j.balance && j.balance.copper != null ? j.balance.copper : -1);
      } catch (e) { return -1; }
    });

    // 校验右侧详情栏价格为铜钱且 ≤ cap，然后精准点击 .ex-detail-actions button（「购买」）！
    const bought = await page.evaluate((cap) => {
      const dlg = document.querySelector('#ew-trade-equipment-modal, section.ew-exchange[role="dialog"][aria-label="交易"]');
      if (!dlg) return false;
      const buyBtn = dlg.querySelector(".ex-detail-actions button:not(:disabled)")
        || Array.from(dlg.querySelectorAll("footer button")).find(x => !x.disabled && x.getBoundingClientRect().width > 20 && /^(购买|立即购买|确认购买)$/.test((x.textContent || "").trim()));
      if (!buyBtn) return false;
      const foot = buyBtn.closest("footer") || dlg;
      const pEl = foot.querySelector("b.ex-price");
      if (pEl) {
        const pStr = (pEl.getAttribute("title") || pEl.textContent || "");
        if (/金币|gold/i.test(pStr) && !/铜|copper/i.test(pStr)) return false;
        const km = pStr.match(/(\d+(?:\.\d+)?)\s*[kK]/);
        const cm = pStr.match(/(\d[\d,]*)/);
        const realP = km ? Math.round(parseFloat(km[1]) * 1000) : (cm ? parseInt(cm[1].replace(/,/g, ""), 10) : 0);
        if (realP > 0 && realP > cap * 1.12) return false;
      }
      buyBtn.click();
      return true;
    }, maxPrice);
    if (!bought) {
      if (runtime._exBuyBtnMissShotVer !== VER) { runtime._exBuyBtnMissShotVer = VER; await captureDebug(ctx, "exchange_buy_btn_miss"); }
      await closeMarketModalOnly(page);
      return false;
    }
    await page.waitForTimeout(700);

    // v2.44.5 严格只点屏幕可见的「确认购买」按钮，并在点击后抓拍结果弹窗/拦截响应文本，看清服务端真实返回！
    const confirmClicked = await page.evaluate((cap) => {
      const isVis = (b) => {
        if (!b || b.disabled || b.hidden || b.closest("nav") || b.closest(".wallet-panel")) return false;
        const st = window.getComputedStyle(b);
        if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity || "1") <= 0.05) return false;
        const r = b.getBoundingClientRect();
        return r.width > 20 && r.height > 14;
      };
      const visBtns = Array.from(document.querySelectorAll("button")).filter(isVis);
      const ok = visBtns.find(b => /^确认购买$/.test((b.textContent || "").trim()))
        || visBtns.find(b => b.matches('button[data-market-review-confirm="true"], button[data-ex-confirm], button[data-confirm]'))
        || visBtns.find(b => /^(确认交易|确认支付|确认下单|确认|确定)$/.test((b.textContent || "").trim()));
      if (!ok) return "no_popup";
      const box = ok.closest('[role="dialog"], .modal, .cm-final-review, section, div') || document.body;
      const txt = (box.textContent || "").replace(/\s+/g, " ");
      const payPart = (txt.match(/(?:总价|合计支付)[\s\S]{0,60}/) || [""])[0];
      if (/金币|gold/i.test(payPart) && !/铜|copper/i.test(payPart)) {
        const cancel = Array.from(box.querySelectorAll("button")).find(b => isVis(b) && /^取消$/.test((b.textContent || "").trim()));
        if (cancel) cancel.click();
        return "gold_abort";
      }
      const payM = payPart.match(/合计支付[^\d]*(\d+(?:\.\d+)?)\s*([kK]?)/);
      const realCost = payM ? Math.round(parseFloat(payM[1]) * (payM[2] ? 1000 : 1)) : 0;
      if (realCost > 0 && realCost > cap * 1.15) {
        const cancel = Array.from(box.querySelectorAll("button")).find(b => isVis(b) && /^取消$/.test((b.textContent || "").trim()));
        if (cancel) cancel.click();
        return "over_cap_" + realCost;
      }
      ok.click();
      return "clicked_confirm:" + (ok.textContent || "").trim();
    }, maxPrice);
    await page.waitForTimeout(1100);
    if (runtime._exAfterBuyShotVer !== VER) {
      runtime._exAfterBuyShotVer = VER;
      await captureDebug(ctx, "exchange_post_confirm");
    }

    // 终极真相校验：必须真实扣减了铜钱余额（或出现明确成功状态）才算成交，绝不报假成功！
    const verifyRes = await page.evaluate(async () => {
      const exStatus = (document.querySelector('#ew-trade-equipment-modal .ex-status, #ew-trade-equipment-modal .ex-error, .ex-confirm-error, .ex-modal-error')?.textContent || "").trim();
      const bodyAlerts = Array.from(document.querySelectorAll('#ew-trade-equipment-modal p, #ew-trade-equipment-modal [role="alert"], .toast, #toast'))
        .map(el => (el.textContent || "").trim())
        .filter(t => t && t.length <= 80 && !/白昼|归来入夜/.test(t))
        .slice(0, 3)
        .join(" | ");
      let copAfter = -1;
      try {
        const r = await fetch("/api/resource-market?market=resource&asset=scrap", { credentials: "same-origin", cache: "no-store" });
        if (r.ok) {
          const j = await r.json();
          copAfter = Number(j && j.balance && j.balance.copper != null ? j.balance.copper : -1);
        }
      } catch (e) { }
      return { copAfter, statusTxt: exStatus || bodyAlerts };
    });
    await closeMarketModalOnly(page);
    const reallyPaid = (copBefore >= 0 && verifyRes.copAfter >= 0)
      ? (verifyRes.copAfter < copBefore)
      : (String(confirmClicked).startsWith("clicked_confirm") && /成功|已购|到账|成交/.test(verifyRes.statusTxt || ""));
    if (!reallyPaid && ctx.log) {
      ctx.log(`ℹ [交易行核验] 「${itemName}」未真实扣款(${copBefore}→${verifyRes.copAfter}，确认=${confirmClicked}，提示=${verifyRes.statusTxt || "无"})`, "WARN");
    }
    if (!reallyPaid && /至少\s*1\s*张\s*PASS|持有.*PASS/i.test(verifyRes.statusTxt || "")) {
      if (ctx.cfg && !ctx.cfg.s1NoPassP2pLocked) {
        ctx.cfg.s1NoPassP2pLocked = true;
        if (ctx.saveConfig) ctx.saveConfig();
        if (ctx.log) ctx.log("🔒 [交易行权限识别] 玩家间交易行(装备/宝石/图纸/皮肤)需持有至少 1 张 PASS，已自动停止交易行抢购，专注资源池 AMM 经商 + 副本刷装 + 全队强化！");
      }
    }
    return reallyPaid;
  } catch (e) {
    await closeMarketModalOnly(page);
    return false;
  } finally {
    runtime.tradingLock = false;
  }
}

// v2.31.0 全自动抢头矿建池（市场 → 资源 → 选中空池 → 做市 [data-tab="lp"] → 填入整备包数量+对应铜钱 → 确认建池，吃全服 10% 手续费！）
async function executeLimitOrderDOM(ctx, assetId, assetName, side, limitPrice, qty, opts = {}) {
  const { page, runtime, log } = ctx;
  if ((!opts.fromFsm && runtime._tickBusy) || runtime.tradingLock || (runtime.snap && runtime.snap.captchaOpen)) return false;
  runtime.tradingLock = true;
  try {
    const alreadyOpen = await page.evaluate(() => !!document.querySelector('#ew-trade-equipment-modal:not([hidden]), section.ew-exchange[role="dialog"][aria-label="交易"]:not([hidden])'));
    if (!alreadyOpen) {
      const opened = await page.evaluate(() => {
        const mb = document.querySelector('button[data-ember-trade]:not(:disabled)')
          || Array.from(document.querySelectorAll("button")).find(b => /^市场$|交易市场/.test((b.textContent || "").trim()) && !b.disabled);
        if (mb) { mb.click(); return true; }
        return false;
      });
      if (!opened) return false;
      await page.waitForTimeout(800);
    }

    await page.evaluate(() => {
      const dlg = document.querySelector('#ew-trade-equipment-modal, section.ew-exchange[role="dialog"][aria-label="交易"]');
      if (!dlg) return;
      const t = dlg.querySelector('nav.ex-main-tabs button[data-main="resource"]')
        || Array.from(dlg.querySelectorAll("button")).find(b => /^资源$/.test((b.textContent || "").trim()));
      if (t) t.click();
    });
    await page.waitForTimeout(650);

    const findAndClickPool = async () => {
      return await page.evaluate(({ id, name }) => {
        const exact = id ? document.querySelector(`button[data-cm="pool"][data-pool="${id}"]`) : null;
        if (exact && !exact.disabled && exact.getBoundingClientRect().width > 0) { exact.click(); return true; }
        const all = Array.from(document.querySelectorAll('button[data-cm="pool"]')).filter(b => !b.disabled && b.getBoundingClientRect().width > 0);
        const hit = all.find(b => (b.getAttribute("title") === name) || (b.getAttribute("aria-label") === name) || (b.textContent || "").includes(name));
        if (hit) { hit.click(); return true; }
        return false;
      }, { id: assetId, name: assetName });
    };
    let picked = await findAndClickPool();
    if (!picked) {
      await page.waitForTimeout(500);
      picked = await findAndClickPool();
    }
    if (!picked) {
      await page.evaluate((name) => {
        const dlg = document.querySelector('#ew-trade-equipment-modal, section.ew-exchange[role="dialog"][aria-label="交易"]') || document;
        const pickerBtn = dlg.querySelector('button[data-cm="asset-picker"]');
        if (pickerBtn && !pickerBtn.disabled && pickerBtn.getAttribute("aria-expanded") !== "true") pickerBtn.click();
        const allTab = Array.from(dlg.querySelectorAll("button")).find(b => !b.disabled && b.getBoundingClientRect().width > 12 && /^全部$/.test((b.textContent || "").trim()));
        if (allTab) allTab.click();
        const searchInp = Array.from(dlg.querySelectorAll('input[type="search"], input[type="text"], input[placeholder*="搜索"], input[data-cm*="search"]')).find(el => {
          const r = el.getBoundingClientRect();
          return !el.disabled && !el.hidden && el.id !== "cm-amount" && r.width > 40 && r.height > 12;
        });
        if (searchInp && name) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
          if (setter) setter.call(searchInp, name);
          else searchInp.value = name;
          searchInp.dispatchEvent(new Event("input", { bubbles: true }));
          searchInp.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }, assetName);
      await page.waitForTimeout(600);
      picked = await findAndClickPool();
    }
    if (!picked) {
      await closeMarketModalOnly(page);
      return false;
    }
    await page.waitForTimeout(550);

    // v2.64.1: 先检查右侧 aside.cm-ticket 是否存在「挂单」页签（当前游戏版本/无 PASS 账号仅展示「兑换 / 做市」，无「挂单」按钮）
    const hasOrdersTab = await page.evaluate(() => !!document.querySelector('aside.cm-ticket button[data-cm="ticket-tab"][data-tab="orders"]'));
    if (!hasOrdersTab) {
      runtime._orderbookTabUnavailableUntil = Date.now() + 3600000; // 休眠 1 小时，不空转抢占工坊套利/高抛窗口！
      await closeMarketModalOnly(page);
      return false;
    }

    // 切到右侧 aside.cm-ticket 的「挂单」页签（优先 Playwright 真实鼠标点击）
    let tabOk = false;
    for (let t = 0; t < 2 && !tabOk; t++) {
      try {
        const loc = page.locator('aside.cm-ticket button[data-cm="ticket-tab"][data-tab="orders"]').first();
        if (await loc.count() > 0) await loc.click({ timeout: 2500 });
      } catch (e) { }
      await page.waitForTimeout(500);
      tabOk = await page.evaluate(() => {
        const b = document.querySelector('aside.cm-ticket button[data-cm="ticket-tab"][data-tab="orders"]');
        return !!(b && b.getAttribute("aria-pressed") === "true");
      });
    }
    if (!tabOk) {
      if (!runtime._obMissShotV264) { runtime._obMissShotV264 = true; await captureDebug(ctx, "orderbook_tab_miss"); }
      await closeMarketModalOnly(page);
      return false;
    }

    // 选择买入/卖出方向
    await page.evaluate((s) => {
      const ticket = document.querySelector("aside.cm-ticket") || document;
      const modeBtn = ticket.querySelector(`button[data-cm="mode"][data-mode="${s}"]`)
        || Array.from(ticket.querySelectorAll("button")).find(b => !b.disabled && (s === "buy" ? /^买单$|^挂买$|^买入$/ : /^卖单$|^挂卖$|^卖出$/).test((b.textContent || "").trim()));
      if (modeBtn && modeBtn.getAttribute("aria-pressed") !== "true") modeBtn.click();
    }, side);
    await page.waitForTimeout(400);

    // 校验提交前真实铜钱余额，杜绝假阳性成交
    const copBefore = await page.evaluate(async () => {
      try {
        const r = await fetch("/api/resource-market?market=resource&asset=scrap", { credentials: "same-origin", cache: "no-store" });
        if (!r.ok) return -1;
        const j = await r.json();
        return Number(j && j.balance && j.balance.copper != null ? j.balance.copper : -1);
      } catch (e) { return -1; }
    });

    // 填入单价与数量
    const filled = await page.evaluate(({ pr, q }) => {
      const ticket = document.querySelector("aside.cm-ticket");
      if (!ticket) return { ok: false, reason: "no_ticket" };
      const inputs = Array.from(ticket.querySelectorAll('input[type="text"], input[type="number"], input[inputmode="decimal"], input[inputmode="numeric"]')).filter(el => {
        if (el.disabled || el.hidden || el.type === "range" || el.type === "checkbox") return false;
        const r = el.getBoundingClientRect();
        const aria = (el.getAttribute("aria-label") || "");
        return r.width > 30 && r.height > 12 && !/比例/.test(aria);
      });
      if (inputs.length < 2) return { ok: false, reason: "few_inputs_" + inputs.length };
      const setVal = (el, val) => {
        el.focus();
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        if (setter) setter.call(el, String(val));
        else el.value = String(val);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      };
      const metaOf = (el) => ((el.id || "") + " " + (el.name || "") + " " + (el.placeholder || "") + " " + (el.getAttribute("aria-label") || "") + " " + (el.closest("label")?.textContent || "")).trim();
      let priceInp = inputs.find(i => /单价|价格|限价|price/i.test(metaOf(i)));
      let qtyInp = inputs.find(i => i !== priceInp && /数量|份数|amount|qty/i.test(metaOf(i)));
      if (!priceInp || !qtyInp) {
        priceInp = inputs[0];
        qtyInp = inputs[1];
      }
      setVal(priceInp, pr);
      setVal(qtyInp, q);
      return { ok: true, count: inputs.length };
    }, { pr: limitPrice, q: qty });

    if (!filled.ok) {
      if (!runtime._obInputShotV264) { runtime._obInputShotV264 = true; await captureDebug(ctx, "orderbook_inputs_miss"); }
      await closeMarketModalOnly(page);
      return false;
    }
    await page.waitForTimeout(450);

    // 提交挂单 + 二次确认
    const clickedSub = await page.evaluate(() => {
      const ticket = document.querySelector("aside.cm-ticket") || document;
      const btn = ticket.querySelector('button[data-cm="quote"], button[data-cm="order-submit"], button[data-cm="place-order"], button[data-cm="submit"]')
        || Array.from(ticket.querySelectorAll("button")).find(b => !b.disabled && !b.hidden && /^(确认报价|确认挂单|提交挂单|发布挂单|挂单买入|挂单卖出|下单)$/.test((b.textContent || "").trim()));
      if (btn && !btn.disabled) { btn.click(); return (btn.textContent || "").trim(); }
      return "";
    });
    if (!clickedSub) {
      if (!runtime._obSubShotV264) { runtime._obSubShotV264 = true; await captureDebug(ctx, "orderbook_submit_miss"); }
      await closeMarketModalOnly(page);
      return false;
    }
    await page.waitForTimeout(650);

    // 确认最终审查弹窗
    await page.evaluate(() => {
      const ok = document.querySelector('button[data-market-confirm="true"], button[data-cm="confirm"]')
        || Array.from(document.querySelectorAll(".cm-final-review button, [role='dialog'] button, button")).find(b => !b.disabled && !b.hidden && b.getBoundingClientRect().width > 20 && /^(确认挂单|确认下单|确认交易|确认委托|确认|确定)$/.test((b.textContent || "").trim()));
      if (ok && !ok.disabled) ok.click();
    });
    await page.waitForTimeout(950);

    const checkRes = await page.evaluate(async () => {
      const bodyTxt = (document.body && document.body.innerText) || "";
      const passBlocked = /至少持有\s*1\s*张\s*PASS|需要持有.*PASS/i.test(bodyTxt);
      let copAfter = -1;
      try {
        const r = await fetch("/api/resource-market?market=resource&asset=scrap", { credentials: "same-origin", cache: "no-store" });
        if (r.ok) {
          const j = await r.json();
          copAfter = Number(j && j.balance && j.balance.copper != null ? j.balance.copper : -1);
        }
      } catch (e) { }
      return { passBlocked, copAfter };
    });
    if (checkRes.passBlocked) {
      ctx.cfg.s1OrderbookPassLocked = true;
      ctx.saveConfig();
      if (log) log("🔒 [订单簿适配] 服务端提示资源限价挂单需要 PASS，已自动关闭挂单做市避免空转", "WARN");
      await closeMarketModalOnly(page);
      return false;
    }
    await closeMarketModalOnly(page);
    if (side === "buy" && copBefore >= 0 && checkRes.copAfter >= 0) {
      return checkRes.copAfter < copBefore;
    }
    return true;
  } catch (e) {
    await closeMarketModalOnly(page);
    return false;
  } finally {
    runtime.tradingLock = false;
  }
}

async function executeSeedEmptyPoolDOM(ctx, assetId, assetName, assetQty, copperAmt) {
  const { page, runtime } = ctx;
  runtime.tradingLock = true;
  try {
    const alreadyOpen = await page.evaluate(() => !!document.querySelector('[role="dialog"][aria-label="交易"]:not([hidden])'));
    if (!alreadyOpen) {
      const opened = await page.evaluate(() => {
        const mb = document.querySelector('button[data-ember-trade]:not(:disabled)')
          || Array.from(document.querySelectorAll("button")).find(b => /^市场$|交易市场/.test((b.textContent || "").trim()) && !b.disabled);
        if (mb) { mb.click(); return true; }
        return false;
      });
      if (!opened) return false;
      await page.waitForTimeout(800);
    }

    await page.evaluate(() => {
      const dlg = document.querySelector('#ew-trade-equipment-modal, section.ew-exchange[role="dialog"][aria-label="交易"]');
      if (!dlg) return;
      const t = dlg.querySelector('nav.ex-main-tabs button[data-main="resource"]')
        || Array.from(dlg.querySelectorAll("button")).find(b => /^资源$/.test((b.textContent || "").trim()));
      if (t) t.click();
    });
    await page.waitForTimeout(650);

    const picked = await page.evaluate(({ id, name }) => {
      const exact = id ? document.querySelector(`button[data-cm="pool"][data-pool="${id}"]`) : null;
      if (exact) { exact.click(); return true; }
      const all = Array.from(document.querySelectorAll('button[data-cm="pool"]'));
      const hit = all.find(b => (b.getAttribute("title") === name) || (b.getAttribute("aria-label") === name) || (b.textContent || "").includes(name));
      if (hit) { hit.click(); return true; }
      return false;
    }, { id: assetId, name: assetName });
    if (!picked) { await closeWorkspaceModals(page); return false; }
    await page.waitForTimeout(550);

    // 切到「做市」([data-cm="ticket-tab"][data-tab="lp"])
    const lpOpened = await page.evaluate(() => {
      const btn = document.querySelector('button[data-cm="ticket-tab"][data-tab="lp"], button[data-cm="mobile-ticket-tab"][data-tab="lp"]')
        || Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^做市$|^流动性$/.test((b.textContent || "").trim()));
      if (btn) { btn.click(); return true; }
      return false;
    });
    if (!lpOpened) { await captureDebug(ctx, "seed_lp_tab_miss"); await closeWorkspaceModals(page); return false; }
    await page.waitForTimeout(650);

    // 填入资源数量与铜钱数量（根据标签/placeholder智能识别哪个是铜钱框、哪个是资源框）
    const filled = await page.evaluate(({ qty, cop, name }) => {
      const dlg = document.querySelector('[role="dialog"][aria-label="交易"], .modal') || document;
      const inputs = Array.from(dlg.querySelectorAll('input[type="text"], input[type="number"], input[inputmode="decimal"]')).filter(el => {
        const r = el.getBoundingClientRect();
        return !el.disabled && !el.hidden && r.width > 30 && r.height > 14 && !/搜索|search/i.test((el.placeholder || "") + (el.getAttribute("aria-label") || ""));
      });
      if (inputs.length < 2) return { ok: false, count: inputs.length };
      const setVal = (el, val) => {
        el.focus();
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        if (setter) setter.call(el, String(val));
        else el.value = String(val);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      };
      let copInp = inputs.find(i => /铜|copper/i.test((i.id || "") + (i.name || "") + (i.placeholder || "") + (i.closest("label")?.textContent || "") + (i.parentElement?.textContent || "")));
      let resInp = inputs.find(i => i !== copInp && (new RegExp(name || "资源").test((i.placeholder || "") + (i.closest("label")?.textContent || "") + (i.parentElement?.textContent || "")) || true));
      if (!copInp) { resInp = inputs[0]; copInp = inputs[1]; }
      setVal(resInp, qty);
      setVal(copInp, cop);
      return { ok: true, count: inputs.length };
    }, { qty: assetQty, cop: copperAmt, name: assetName });

    if (!filled.ok) {
      await captureDebug(ctx, "seed_lp_inputs");
      await closeWorkspaceModals(page);
      return false;
    }
    await page.waitForTimeout(450);

    // 点「确认报价 / 添加流动性 / 建池」
    const submitted = await page.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"][aria-label="交易"], .modal') || document;
      const btn = dlg.querySelector('button[data-cm="quote"], button[data-cm="lp-add"], button[data-quick-confirm="true"]')
        || Array.from(dlg.querySelectorAll("button")).find(b => !b.disabled && !b.hidden && /^(确认报价|添加流动性|注入流动性|创建底池|建池|确认添加)$/.test((b.textContent || "").trim()));
      if (btn && !btn.disabled) { btn.click(); return true; }
      return false;
    });
    if (!submitted) {
      await captureDebug(ctx, "seed_lp_submit");
      await closeWorkspaceModals(page);
      return false;
    }
    await page.waitForTimeout(650);

    // 二次确认
    const confirmed = await page.evaluate(() => {
      const ok = document.querySelector('button[data-market-review-confirm="true"], button[data-cm="confirm"]')
        || Array.from(document.querySelectorAll("button")).find(b => !b.disabled && !b.hidden && /^(确认交易|确认添加|确认注入|确认建池|确认操作|确认|确定)$/.test((b.textContent || "").trim()));
      if (ok) { ok.click(); return true; }
      return false;
    });
    await page.waitForTimeout(1000);
    await closeWorkspaceModals(page);
    return confirmed;
  } catch (e) {
    await closeWorkspaceModals(page);
    return false;
  } finally {
    runtime.tradingLock = false;
  }
}

// v2.81.0 统一 AMM 做市引擎（添加/撤回流动性 · 实机核验 0-PASS 完全开放 + 5% LP 双向手续费分红）
async function executeLpManageDOM(ctx, assetId, assetName, mode, amount) {
  const { page, runtime, log } = ctx;
  if (runtime._tickBusy || runtime.tradingLock || (runtime.snap && runtime.snap.captchaOpen)) return { ok: false, reason: "busy" };
  runtime.tradingLock = true;
  try {
    const readPoolShares = async () => {
      return await page.evaluate(async (id) => {
        try {
          const r = await fetch("/api/resource-market?market=resource&asset=" + encodeURIComponent(id), { credentials: "same-origin", cache: "no-store" });
          if (!r.ok) return null;
          const j = await r.json();
          const p = j.pool || (Array.isArray(j.pools) ? j.pools.find(x => x.id === id) : null);
          const u = Math.max(1, Number((p && p.unit) || 10000));
          return {
            myShares: Number((p && p.myShares) || 0),
            totalShares: Number((p && p.shares) || 0),
            resCopper: Number((p && p.copper) || 0) / u,
            resQty: Number((p && p.resource) || 0) / u,
            price: Number((p && p.price) || 0),
            copper: Number((j.balance && j.balance.copper) || 0),
          };
        } catch { return null; }
      }, assetId);
    };

    const before = await readPoolShares();
    const alreadyOpen = await page.evaluate(() => !!document.querySelector('[role="dialog"][aria-label="交易"]:not([hidden])'));
    if (!alreadyOpen) {
      const opened = await page.evaluate(() => {
        const mb = document.querySelector('button[data-ember-trade]:not(:disabled)')
          || Array.from(document.querySelectorAll("button")).find(b => /^市场$|交易市场/.test((b.textContent || "").trim()) && !b.disabled);
        if (mb) { mb.click(); return true; }
        return false;
      });
      if (!opened) return { ok: false, reason: "no_market_btn" };
      await page.waitForTimeout(800);
    }

    await page.evaluate(() => {
      const dlg = document.querySelector('#ew-trade-equipment-modal, section.ew-exchange[role="dialog"][aria-label="交易"]');
      const t = dlg && (dlg.querySelector('nav.ex-main-tabs button[data-main="resource"]') || Array.from(dlg.querySelectorAll("button")).find(b => /^资源$/.test((b.textContent || "").trim())));
      if (t) t.click();
    });
    await page.waitForTimeout(650);

    const picked = await page.evaluate(({ id, name }) => {
      const exact = id ? document.querySelector(`button[data-cm="pool"][data-pool="${id}"]`) : null;
      if (exact) { exact.click(); return true; }
      const hit = Array.from(document.querySelectorAll('button[data-cm="pool"]')).find(b => (b.textContent || "").includes(name));
      if (hit) { hit.click(); return true; }
      return false;
    }, { id: assetId, name: assetName });
    if (!picked) { await closeWorkspaceModals(page); return { ok: false, reason: "pool_not_found" }; }
    await page.waitForTimeout(450);

    const lpTabOk = await page.evaluate(() => {
      const btn = document.querySelector('button[data-cm="ticket-tab"][data-tab="lp"], button[data-cm="mobile-ticket-tab"][data-tab="lp"]')
        || Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^做市$|^流动性$/.test((b.textContent || "").trim()));
      if (btn && !btn.disabled) { btn.click(); return true; }
      return false;
    });
    if (!lpTabOk) { await closeWorkspaceModals(page); return { ok: false, reason: "lp_tab_miss" }; }
    await page.waitForTimeout(450);

    const modeOk = await page.evaluate((m) => {
      const targetTxt = m === "remove" ? /^撤回$|^移除$|^退出$/ : /^添加$|^加池$/;
      const ticket = document.querySelector("aside.cm-ticket") || document;
      const btn = ticket.querySelector(`button[data-cm="mode"][data-mode="${m}"]`)
        || Array.from(ticket.querySelectorAll('button[data-cm="mode"], button')).find(b => !b.disabled && targetTxt.test((b.textContent || "").trim()));
      if (btn) { btn.click(); return true; }
      return false;
    }, mode);
    if (!modeOk) { await closeWorkspaceModals(page); return { ok: false, reason: "mode_miss" }; }
    await page.waitForTimeout(450);

    const fillRes = await page.evaluate(({ m, amt }) => {
      const ticket = document.querySelector("aside.cm-ticket") || document;
      const setVal = (el, val) => {
        el.focus();
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        if (setter) setter.call(el, String(val)); else el.value = String(val);
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      };
      if (m === "add") {
        const resInp = ticket.querySelector("#cm-resource-amount")
          || Array.from(ticket.querySelectorAll('input[type="text"], input[type="number"], input[inputmode="decimal"]')).find(el => !el.disabled && !el.hidden && el.id !== "cm-copper" && el.getBoundingClientRect().width > 20);
        if (!resInp) return { ok: false, reason: "no_res_input" };
        setVal(resInp, String(amt));
        const copInp = ticket.querySelector("#cm-copper");
        return { ok: true, copVal: copInp ? copInp.value : "" };
      } else {
        const pctInp = ticket.querySelector('#cm-lp-percent, input[data-input="percent"]')
          || Array.from(ticket.querySelectorAll('input[type="text"], input[type="number"], input[inputmode="decimal"]')).find(el => !el.disabled && !el.hidden && el.getBoundingClientRect().width > 20);
        if (!pctInp) return { ok: false, reason: "no_pct_input" };
        setVal(pctInp, String(amt || 100));
        return { ok: true, pctVal: pctInp.value };
      }
    }, { m: mode, amt: amount });
    if (!fillRes.ok) { await closeWorkspaceModals(page); return fillRes; }
    await page.waitForTimeout(550);

    const quoted = await page.evaluate(() => {
      const ticket = document.querySelector("aside.cm-ticket") || document;
      const btn = ticket.querySelector('button[data-cm="quote"]')
        || Array.from(ticket.querySelectorAll("button")).find(b => !b.disabled && !b.hidden && /^(确认报价|添加流动性|撤回流动性|确认加池|确认撤回)$/.test((b.textContent || "").trim()));
      if (btn && !btn.disabled) { btn.click(); return true; }
      return false;
    });
    if (!quoted) { await closeWorkspaceModals(page); return { ok: false, reason: "quote_btn_disabled" }; }
    await page.waitForTimeout(850);

    const confirmed = await page.evaluate(() => {
      const ok = document.querySelector('button[data-market-review-confirm="true"], button[data-cm="confirm"]')
        || Array.from(document.querySelectorAll("button")).find(b => !b.disabled && !b.hidden && b.getBoundingClientRect().width > 20 && /^(确认交易|确认加池|确认撤回|确认添加|确认移除|确认操作|确认|确定)$/.test((b.textContent || "").trim()));
      if (ok && !ok.disabled) { ok.click(); return true; }
      return false;
    });
    if (!confirmed) { await captureDebug(ctx, "lp_" + mode + "_confirm_miss"); await closeWorkspaceModals(page); return { ok: false, reason: "confirm_miss" }; }
    await page.waitForTimeout(1500);
    await closeWorkspaceModals(page);

    const after = await readPoolShares();
    const ok = before && after
      ? (mode === "add" ? after.myShares > before.myShares : after.myShares < before.myShares)
      : confirmed;
    return {
      ok,
      beforeShares: before ? before.myShares : 0,
      afterShares: after ? after.myShares : 0,
      copperDelta: (before && after) ? Math.round(after.copper - before.copper) : 0,
      price: (after && after.price) || (before && before.price) || 0,
    };
  } catch (e) {
    if (log) log(`⚠ [做市操作异常] ${assetName}(${mode}): ${e.message}`);
    await closeWorkspaceModals(page).catch(() => {});
    return { ok: false, reason: String(e.message || e) };
  } finally {
    runtime.tradingLock = false;
  }
}

async function executeCraftArbDOM(ctx, recipeName, qty, opts = {}) {
  const { page, runtime, log } = ctx;
  if ((!opts.fromFsm && runtime._tickBusy) || runtime.tradingLock || (runtime.snap && runtime.snap.captchaOpen)) return -1;
  runtime.tradingLock = true;
  try {
    // 0) v2.54.0 打开工坊前单点关闭可能残留的「备战/行囊」窗口，杜绝多按钮连点抖动导致备战盖住工坊！
    for (let cTry = 0; cTry < 4; cTry++) {
      const closedOne = await page.evaluate(() => {
        const el = document.querySelector('.native-gear-window.ws-panel[aria-label="备战"], #inventory-panel');
        if (!el || el.hidden) return "none";
        const st = window.getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (st.display === "none" || st.visibility === "hidden" || r.width <= 50 || r.height <= 50) return "none";
        const xBtn = document.querySelector('.native-gear-window.ws-panel button[data-ws-go="close"]')
          || document.querySelector('.native-gear-window.ws-panel button[data-close-all]');
        if (xBtn && !xBtn.disabled) { xBtn.click(); return "clicked"; }
        return "stuck";
      });
      if (closedOne === "none") break;
      if (closedOne === "stuck") await page.keyboard.press("Escape").catch(() => {});
      await page.waitForTimeout(380);
    }

    // 1) v2.54.0 打开「工坊」面板：严格以 section.forge-window[data-ws-route="forge"] 为唯一真实根节点，绝不与「备战」混淆！
    const clickVisibleForge = async () => {
      return await page.evaluate(() => {
        const isVis = (el) => {
          if (!el || el.disabled || el.hidden) return false;
          const st = window.getComputedStyle(el);
          if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity || "1") <= 0.05) return false;
          const r = el.getBoundingClientRect();
          return r.width > 12 && r.height > 12;
        };
        const goBtns = Array.from(document.querySelectorAll('button[data-ws-go="forge"]')).filter(isVis);
        const textBtns = Array.from(document.querySelectorAll("button")).filter(b => isVis(b) && /^工坊$/.test((b.textContent || "").trim()));
        const fb = goBtns[0] || textBtns[0] || null;
        if (fb) { fb.click(); return true; }
        return false;
      });
    };
    const isForgeOpen = async () => {
      return await page.evaluate(() => {
        const isVis = (el) => {
          if (!el || el.hidden) return false;
          const st = window.getComputedStyle(el);
          if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity || "1") <= 0.05) return false;
          const r = el.getBoundingClientRect();
          return r.width > 120 && r.height > 120;
        };
        const fw = document.querySelector('section.forge-window[data-ws-route="forge"], section.forge-window, [role="dialog"][aria-label="工坊"]');
        if (!fw || !isVis(fw)) return false;
        const bagWin = document.querySelector('.native-gear-window.ws-panel[aria-label="备战"]');
        if (bagWin && isVis(bagWin)) return false;
        return !!fw.querySelector("#workshop-search, .workshop-catalog, button[data-forge-tab]");
      });
    };

    if (!(await isForgeOpen())) {
      let openedOk = false;
      for (let openTry = 0; openTry < 3 && !openedOk; openTry++) {
        const clicked = await clickVisibleForge();
        if (!clicked) break;
        for (let i = 0; i < 6; i++) {
          await page.waitForTimeout(240);
          if (await isForgeOpen()) { openedOk = true; break; }
        }
        if (!openedOk) await page.waitForTimeout(750); // 容忍出本刚回城时的「界面切换未完成，请重试」短暂过渡
      }
      if (!openedOk) {
        await closeWorkspaceModals(page);
        return -1;
      }
    }

    // 2) v2.64.0 支持「药剂 / 道具(整备包与战术) / 炼丹(丹药)」三类工坊页签，真实鼠标点击并最多重试 3 次核验 aria-pressed="true"！
    const isPillRecipe = /丹$/.test(recipeName || "");
    const wantForgeTab = /整备包|回春香|灵泉盏|战鼓旗|震荡雷|护灯符|裂罡钉/.test(recipeName || "") ? "supplies" : "potions";
    const tabSel = isPillRecipe
      ? 'section.forge-window button[data-pill-op="craft"]'
      : `section.forge-window button[data-forge-tab="${wantForgeTab}"]`;
    for (let tTry = 0; tTry < 3; tTry++) {
      try {
        const tabLoc = page.locator(tabSel).first();
        if (await tabLoc.count() > 0) {
          await tabLoc.click({ timeout: 2500 });
        }
      } catch (e) { }
      await page.waitForTimeout(420);
      const isPressed = await page.evaluate((sel) => {
        const b = document.querySelector(sel);
        return !!(b && b.getAttribute("aria-pressed") === "true");
      }, tabSel);
      if (isPressed) break;
      await page.evaluate((sel) => {
        const b = document.querySelector(sel);
        if (b && !b.disabled) b.click();
      }, tabSel);
      await page.waitForTimeout(420);
    }

    const pickedRecipe = await page.evaluate(async (target) => {
      const fw = document.querySelector('section.forge-window[data-ws-route="forge"], section.forge-window, [role="dialog"][aria-label="工坊"]');
      if (!fw) return false;
      const isDetailReady = () => {
        const h3s = Array.from(fw.querySelectorAll("h3, h2, .workshop-item-name"));
        return h3s.some(h => (h.textContent || "").includes(target)) && !!fw.querySelector("#v357-craft, .workshop-craftable");
      };
      // v2.76.4 若右侧详情页已经展示目标配方（如连续合成同一药水），直接命中免重搜空转！
      if (isDetailReady()) return true;
      const searchInp = fw.querySelector("#workshop-search")
        || fw.querySelector('input[placeholder*="搜索"], input[type="search"], input[type="text"]');
      if (searchInp && (searchInp.value || "").trim() !== target) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        if (setter) setter.call(searchInp, target);
        else searchInp.value = target;
        searchInp.dispatchEvent(new Event("input", { bubbles: true }));
        searchInp.dispatchEvent(new Event("change", { bubbles: true }));
      }
      // v2.76.4 放宽远程工坊目录等待至 3.6 秒（12×300ms），兼容服务器响应延迟与非 button 节点，杜绝 forge_craft_miss 空转！
      let pick = null;
      let exact = null;
      for (let w = 0; w < 12; w++) {
        await new Promise(r => setTimeout(r, 300));
        if (isDetailReady()) return true;
        const tiles = Array.from(fw.querySelectorAll(".workshop-catalog [data-workshop-item], .workshop-catalog .workshop-tile, .workshop-catalog button"))
          .filter(el => !el.disabled && !el.hidden && el.getBoundingClientRect().width >= 24);
        exact = tiles.find(t => ((t.getAttribute("title") || "") + (t.getAttribute("aria-label") || "") + (t.textContent || "")).includes(target));
        pick = exact || tiles[0] || null;
        if (pick) break;
      }
      if (!pick) return isDetailReady();
      if (pick.getAttribute("aria-pressed") !== "true" || !isDetailReady()) {
        pick.click();
        for (let d = 0; d < 4; d++) {
          await new Promise(r => setTimeout(r, 300));
          if (isDetailReady()) return true;
        }
      }
      const h3s = Array.from(fw.querySelectorAll("h3, h2, .workshop-item-name"));
      return h3s.some(h => (h.textContent || "").includes(target)) || !!exact || (fw.textContent || "").includes("可合成");
    }, recipeName);

    if (!pickedRecipe) {
      await captureDebug(ctx, "forge_craft_miss");
      await closeWorkspaceModals(page);
      return -1;
    }
    await page.waitForTimeout(350);
    if (!runtime._forgePotionDetailShot) {
      runtime._forgePotionDetailShot = true;
      await captureDebug(ctx, "forge_potion_detail");
    }

    // 3) v2.61.0 支持切换「第1章 / 第2章材料配方」(opts.recipeValue) 与「绑定库存自用勾选」(opts.useBound)！
    if (opts.recipeValue) {
      await page.evaluate((rv) => {
        const fw = document.querySelector('section.forge-window[data-ws-route="forge"], section.forge-window, [role="dialog"][aria-label="工坊"]') || document;
        const sel = fw.querySelector('select[aria-label="材料配方"]');
        if (sel && sel.querySelector(`option[value="${rv}"]`) && sel.value !== rv) {
          sel.value = rv;
          sel.dispatchEvent(new Event("input", { bubbles: true }));
          sel.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }, opts.recipeValue);
      await page.waitForTimeout(420);
    }
    const prepInfo = await page.evaluate(({ wantQty, wantBound }) => {
      // 按需勾选/取消勾选「使用绑定库存（自用铜币 300）」：自用造药勾选白嫖绑定库存，套利外售务必取消勾选！
      const cbs = Array.from(document.querySelectorAll('input[data-ew-bind-choice], input[type="checkbox"]'));
      for (const cb of cbs) {
        const lbl = (cb.closest("label")?.textContent || cb.parentElement?.textContent || "");
        if (cb.hasAttribute("data-ew-bind-choice") || /绑定/.test(lbl)) {
          if (wantBound && !cb.checked) cb.click();
          else if (!wantBound && cb.checked) cb.click();
        }
      }
      const craftableTxt = (document.querySelector(".workshop-craftable")?.textContent || "").trim();
      const cm = craftableTxt.match(/可合成\s*(\d+)\s*份/);
      const maxCraftable = cm ? parseInt(cm[1], 10) : wantQty;
      const actualQty = Math.min(Math.max(1, wantQty), maxCraftable);
      if (maxCraftable <= 0) return { ok: false, maxCraftable: 0, actualQty: 0, craftableTxt };

      const qtyInp = document.querySelector('input[aria-label="制作数量"]')
        || Array.from(document.querySelectorAll('input[type="number"], input')).find(el => {
          if (el.disabled || el.hidden || el.type === "checkbox" || el.type === "range" || /搜索/.test(el.placeholder || "")) return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.width < 140 && r.height > 0 && /^\d+$/.test((el.value || "").trim());
        });
      if (qtyInp) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        if (setter) setter.call(qtyInp, String(actualQty));
        else qtyInp.value = String(actualQty);
        qtyInp.dispatchEvent(new Event("input", { bubbles: true }));
        qtyInp.dispatchEvent(new Event("change", { bubbles: true }));
      } else {
        const plusBtn = document.querySelector('button[data-quantity-step="1"]')
          || Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^\+$/.test((b.textContent || "").trim()) && b.getBoundingClientRect().width > 0);
        if (plusBtn && actualQty > 1) {
          for (let i = 1; i < actualQty; i++) plusBtn.click();
        }
      }
      return { ok: true, maxCraftable, actualQty, craftableTxt };
    }, { wantQty: qty, wantBound: !!opts.useBound });
    if (!prepInfo || !prepInfo.ok || prepInfo.actualQty <= 0) {
      await closeWorkspaceModals(page);
      return 0;
    }
    const finalQty = prepInfo.actualQty;
    await page.waitForTimeout(350);

    // 4) 点击「合成 / 制作」(#v357-craft，绝不误点「购买材料并合成」或「系统购买」)并确认弹窗
    const craftClicked = await page.evaluate(() => {
      const mainBtn = document.querySelector("#v357-craft");
      if (mainBtn && !mainBtn.disabled && !mainBtn.hidden) {
        const mt = (mainBtn.textContent || "").trim();
        if (/^(制作|合成|炼制|开始制作|确认制作|打造)$/.test(mt)) {
          mainBtn.click();
          return mt;
        }
      }
      const btns = Array.from(document.querySelectorAll("button")).filter(b => {
        if (b.disabled || b.hidden) return false;
        const st = window.getComputedStyle(b);
        if (st.display === "none" || st.visibility === "hidden") return false;
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      const cb = btns.find(b => /^(制作|合成|炼制|开始制作|确认制作|打造|合成\s*·)/.test((b.textContent || "").trim()));
      if (cb) { cb.click(); return (cb.textContent || "").trim(); }
      return "";
    });
    if (!craftClicked) {
      await captureDebug(ctx, "forge_craft_btn_miss");
      await closeWorkspaceModals(page);
      return 0;
    }
    await page.waitForTimeout(700);
    // v2.17.0: 已经显式取消勾选「使用绑定库存」，直接点击合成确认框的确认按钮（不再因背景存在「使用绑定库存」标签文字而误点取消！）
    const craftResult = await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll("button")).filter(b => !b.disabled && !b.hidden && b.getBoundingClientRect().width > 0);
      const confirmBtn = btns.find(b => /^(确认制作|确认合成|确认操作|确认|确定)$/.test((b.textContent || "").trim()));
      if (confirmBtn) {
        confirmBtn.click();
        return "confirmed";
      }
      const toast = (document.querySelector("#toast, .toast, [role='status']")?.textContent || "").trim();
      return toast || "direct_ok";
    });
    // v2.76.2 合成确认后主动轮询等待「合成完成 → 知道了」弹窗（最长 3.6 秒），出现即真实点击关闭，彻底根治工坊合成完卡在「合成完成」界面！
    const dismissCraftDone = async () => {
      const hit = await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll("button")).find(b => {
          if (b.disabled || b.hidden || b.closest(".regional-map-modal") || b.closest(".wallet-panel") || b.closest(".ew-human-check")) return false;
          const st = window.getComputedStyle(b);
          if (st.display === "none" || st.visibility === "hidden") return false;
          const r = b.getBoundingClientRect();
          return r.width > 24 && r.height > 14 && /^知道了$/.test((b.textContent || "").trim());
        });
        if (!btn) return null;
        const r = btn.getBoundingClientRect();
        try { btn.click(); } catch (e) { }
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });
      if (hit) {
        try { await page.mouse.click(hit.x, hit.y); } catch (e) { }
        await page.waitForTimeout(250);
        return true;
      }
      return false;
    };
    for (let wi = 0; wi < 12; wi++) {
      await page.waitForTimeout(300);
      if (await dismissCraftDone()) break;
    }
    await closeWorkspaceModals(page);
    await page.waitForTimeout(350);
    await dismissCraftDone();
    return craftResult !== "bound_cancel" ? finalQty : 0;
  } catch (e) {
    log("⚠ 工坊自动合成异常：" + String(e.message || e), "WARN");
    await closeWorkspaceModals(page);
    return 0;
  } finally {
    runtime.tradingLock = false;
  }
}

// v2.83.0 全自动短板武器锻造引擎（严格用自有锻造材料 + 绑定库存优先 + 0金币 + 工费≤300铜 + 绝不花钱买市场料！）
async function autoForgeWeakWeapons(ctx, weakHero, squadLv) {
  const { page, runtime, log } = ctx;
  if (runtime.tradingLock || (runtime.snap && runtime.snap.captchaOpen)) return { crafted: false, reason: "busy" };
  runtime.tradingLock = true;
  try {
    // 0) 清理可能挡路的备战/行囊/地图面板
    await closeWorkspaceModals(page);
    await page.waitForTimeout(300);

    // 1) 打开「工坊」面板
    const isForgeOpen = async () => await page.evaluate(() => {
      const fw = document.querySelector('section.forge-window[data-ws-route="forge"], section.forge-window, [role="dialog"][aria-label="工坊"]');
      if (!fw || fw.hidden) return false;
      const r = fw.getBoundingClientRect();
      return r.width > 120 && r.height > 120 && !!fw.querySelector("button[data-forge-tab]");
    });
    if (!(await isForgeOpen())) {
      for (let t = 0; t < 3; t++) {
        await page.evaluate(() => {
          const b = document.querySelector('button[data-ws-go="forge"]')
            || Array.from(document.querySelectorAll("button")).find(x => !x.disabled && !x.hidden && /^工坊$/.test((x.textContent || "").trim()) && x.getBoundingClientRect().width > 12);
          if (b) b.click();
        });
        await page.waitForTimeout(550);
        if (await isForgeOpen()) break;
      }
    }
    if (!(await isForgeOpen())) {
      await closeWorkspaceModals(page);
      return { crafted: false, reason: "forge_not_open" };
    }

    // 2) 切到「装备」锻造页签 button[data-forge-tab="craft"]
    const tabSel = 'section.forge-window button[data-forge-tab="craft"]';
    for (let t = 0; t < 3; t++) {
      try {
        const loc = page.locator(tabSel).first();
        if (await loc.count() > 0) await loc.click({ timeout: 2000 });
      } catch {}
      await page.waitForTimeout(450);
      const okTab = await page.evaluate((sel) => {
        const b = document.querySelector(sel);
        return !!(b && b.getAttribute("aria-pressed") === "true");
      }, tabSel);
      if (okTab) break;
    }
    // 清空搜索框
    await page.evaluate(() => {
      const clr = document.querySelector('section.forge-window .workshop-filter-clear');
      if (clr && !clr.disabled) clr.click();
      const inp = document.querySelector('section.forge-window #workshop-search');
      if (inp && inp.value) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        if (setter) setter.call(inp, ""); else inp.value = "";
        inp.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
    await page.waitForTimeout(700);

    // 3) 翻页扫描全部已解锁装备锻造配方（最多 6 页，记录供排障/日志）
    const allItems = [];
    const seenIds = new Set();
    for (let pg = 0; pg < 6; pg++) {
      const pageTiles = await page.evaluate(() => {
        const fw = document.querySelector('section.forge-window[data-ws-route="forge"], section.forge-window') || document;
        const tiles = Array.from(fw.querySelectorAll('.workshop-catalog [data-workshop-item], .workshop-catalog .workshop-tile'));
        const rows = [];
        for (const el of tiles) {
          if (el.hidden) continue;
          const id = el.getAttribute("data-workshop-item") || "";
          const name = (el.getAttribute("title") || el.getAttribute("aria-label") || el.textContent || "").trim();
          const lvTxt = (el.querySelector(".ws-item-level")?.textContent || "").trim();
          const lms = lvTxt.match(/(\d+)/g);
          const lv = lms ? parseInt(lms[lms.length - 1], 10) : 0;
          const minLv = lms ? parseInt(lms[0], 10) : 0;
          const rarity = el.getAttribute("data-rarity") || "common";
          rows.push({ id, name, lv, minLv, lvTxt, rarity });
        }
        const pager = fw.querySelector(".forge-pager");
        const pBtns = pager ? Array.from(pager.querySelectorAll("button")) : [];
        const nextBtn = pBtns.length >= 2 ? pBtns[pBtns.length - 1] : null;
        const hasNext = !!(nextBtn && !nextBtn.disabled);
        return { rows, hasNext };
      });
      for (const r of pageTiles.rows) {
        const key = r.id || (r.name + ":" + r.lv);
        if (!seenIds.has(key)) { seenIds.add(key); allItems.push(r); }
      }
      if (!pageTiles.hasNext) break;
      await page.evaluate(() => {
        const pager = document.querySelector("section.forge-window .forge-pager");
        const pBtns = pager ? Array.from(pager.querySelectorAll("button")) : [];
        const nextBtn = pBtns.length >= 2 ? pBtns[pBtns.length - 1] : null;
        if (nextBtn && !nextBtn.disabled) nextBtn.click();
      });
      await page.waitForTimeout(450);
    }

    runtime.marketData._forgeCraftScan = { at: shortTs(), hero: weakHero.name, heroWepLv: weakHero.lv, squadLv, count: allItems.length, items: allItems.slice(0, 40) };
    if (!runtime._forgeCraftCatalogLogged) {
      runtime._forgeCraftCatalogLogged = true;
      log(`🔨 [工坊锻造目录] 共扫描到 ${allItems.length} 个已学装备配方：${allItems.slice(0, 12).map(x => `${x.name}(${x.lvTxt || ("Lv." + x.lv)})`).join("、") || "无"}`);
    }
    if (allItems.length === 0) {
      runtime._forgeCatalogEmpty = true;
      // 同时核验背包里有没有未使用的图纸或图纸碎片
      const bpCheck = await page.evaluate(async () => {
        try {
          const r = await fetch("/api/exchange?tab=my-inventory&kind=blueprints", { credentials: "same-origin" });
          if (r.ok) return await r.json();
        } catch {}
        return null;
      });
      runtime.marketData._myBlueprints = bpCheck;
      log(`ℹ [短板武器锻造] 实机已核验「工坊 → 装备」当前为 0 个已学配方（游戏提示：没有已学图纸时，请先在行囊使用图纸），2 小时后再查`);
      await closeWorkspaceModals(page);
      return { crafted: false, reason: "empty_catalog" };
    }
    runtime._forgeCatalogEmpty = false;

    // 4) 按英雄职业武器关键词筛选升级候选（等级高于现武器 ≥4 级 且 ≤ 队均等级）
    const HERO_WEP_RX = {
      "霜": /法杖|冰杖|魔杖|寒杖|星杖|灵杖|霜|杖|法典|魔导/,
      "祈禾": /祷杖|牧杖|圣杖|权杖|灵杖|法杖|鹿|杖/,
      "磐玥": /长剑|圣剑|重剑|骑士剑|剑|枪|戟|盾|锤/,
      "烬": /拳套|臂铠|手甲|指虎|炎拳|拳|爪|刃|刀|剑/,
    };
    const ANY_WEP_RX = /杖|剑|拳|刀|刃|枪|戟|弓|斧|锤|法典|爪|武器|weapon/i;
    const NOT_WEP_RX = /头盔|胸甲|护甲|铠甲|法衣|长袍|手套|护手|腿甲|护腿|长裤|靴|鞋|披风|斗篷|护符|吊坠|戒指|指环|腰带|整备包|血瓶|蓝瓶/;
    const heroRx = HERO_WEP_RX[weakHero.name] || ANY_WEP_RX;
    const rarRank = { legendary: 5, epic: 4, rare: 3, fine: 2, common: 1 };

    const cands = allItems.filter(it => {
      if (NOT_WEP_RX.test(it.name)) return false;
      const isHeroMatch = heroRx.test(it.name);
      const isAnyWep = ANY_WEP_RX.test(it.name) || /weapon|staff|wand|sword|fist|blade/i.test(it.id);
      if (!isHeroMatch && !isAnyWep) return false;
      const effLv = it.lv || it.minLv || 0;
      if (effLv < weakHero.lv + 4) return false;
      if (it.minLv > squadLv) return false;
      return true;
    }).sort((a, b) => {
      const ma = heroRx.test(a.name) ? 1 : 0;
      const mb = heroRx.test(b.name) ? 1 : 0;
      return (mb - ma) || ((b.lv || 0) - (a.lv || 0)) || ((rarRank[b.rarity] || 0) - (rarRank[a.rarity] || 0));
    });

    if (cands.length === 0) {
      log(`ℹ [短板武器锻造] 已学配方中暂未匹配到适合「${weakHero.name}」的 Lv.${weakHero.lv + 4}~${squadLv} 升级武器（已有 ${allItems.length} 个配方）`);
      await closeWorkspaceModals(page);
      return { crafted: false, reason: "no_matching_weapon" };
    }

    // 5) 依次试选前 3 个最优候选：核验「可合成 ≥1 份 + 0 金币 + 铜钱工费 ≤300 铜 + 勾选绑定库存 + 绝不买市场料」
    const curCopNow = Number((runtime.marketData && runtime.marketData.copper) || 0);
    for (const cand of cands.slice(0, 3)) {
      // 通过搜索框精准定位并点击该配方
      await page.evaluate((target) => {
        const fw = document.querySelector('section.forge-window[data-ws-route="forge"], section.forge-window') || document;
        const inp = fw.querySelector("#workshop-search");
        if (inp) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
          if (setter) setter.call(inp, target); else inp.value = target;
          inp.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }, cand.name);
      await page.waitForTimeout(550);

      const clickedTile = await page.evaluate(({ id, name }) => {
        const fw = document.querySelector('section.forge-window[data-ws-route="forge"], section.forge-window') || document;
        const tile = (id && fw.querySelector(`.workshop-catalog [data-workshop-item="${id}"]`))
          || Array.from(fw.querySelectorAll('.workshop-catalog [data-workshop-item], .workshop-catalog .workshop-tile')).find(el => ((el.getAttribute("title") || "") + (el.textContent || "")).includes(name));
        if (tile) { tile.click(); return true; }
        return false;
      }, { id: cand.id, name: cand.name });
      if (!clickedTile) continue;
      await page.waitForTimeout(550);

      const detail = await page.evaluate(() => {
        const fw = document.querySelector('section.forge-window[data-ws-route="forge"], section.forge-window') || document;
        // 勾选使用绑定库存自用
        for (const cb of fw.querySelectorAll('input[data-ew-bind-choice], input[type="checkbox"]')) {
          const lbl = (cb.closest("label")?.textContent || cb.parentElement?.textContent || "");
          if ((cb.hasAttribute("data-ew-bind-choice") || /绑定/.test(lbl)) && !cb.checked && !cb.disabled) cb.click();
        }
        const craftableTxt = (fw.querySelector(".workshop-craftable")?.textContent || "").trim();
        const cm = craftableTxt.match(/可合成\s*(\d+)\s*份/);
        const maxCraft = cm ? parseInt(cm[1], 10) : 0;
        const detailTxt = (fw.innerText || "").replace(/\s+/g, " ");
        const goldM = detailTxt.match(/(?:工费|费用|消耗)[^0-9]{0,12}(\d+(?:\.\d+)?)\s*金币/);
        const copM = detailTxt.match(/(?:工费|费用|铜钱|铜币)[^0-9]{0,12}(\d+)\s*(?:铜钱|铜币|铜)/);
        const goldFee = goldM ? parseFloat(goldM[1]) : 0;
        const copFee = copM ? parseInt(copM[1], 10) : 0;
        const mainBtn = fw.querySelector("#v357-craft");
        const mainTxt = mainBtn ? (mainBtn.textContent || "").trim() : "";
        const canDirectCraft = !!(mainBtn && !mainBtn.disabled && !/购买材料|补齐材料|系统购买/.test(mainTxt));
        return { maxCraft, craftableTxt, goldFee, copFee, canDirectCraft, mainTxt };
      });

      if (detail.goldFee > 0) {
        log(`ℹ [短板武器锻造] 跳过「${cand.name}」：需要 ${detail.goldFee} 金币工费`);
        continue;
      }
      if (detail.copFee > 300 || (detail.copFee > 0 && curCopNow - detail.copFee < 350)) {
        log(`ℹ [短板武器锻造] 跳过「${cand.name}」：工费 ${detail.copFee} 铜（当前余额 ${curCopNow} 铜，先保能量）`);
        continue;
      }
      if (detail.maxCraft < 1 || !detail.canDirectCraft) {
        log(`ℹ [短板武器锻造] 「${cand.name}」(Lv.${cand.lv}) 材料暂缺（${detail.craftableTxt || detail.mainTxt || "不可合成"}），绝不花钱买料`);
        continue;
      }

      // 设为 1 件并点击 #v357-craft 打造！
      await page.evaluate(() => {
        const qtyInp = document.querySelector('section.forge-window input[aria-label="制作数量"]');
        if (qtyInp && qtyInp.value !== "1") {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
          if (setter) setter.call(qtyInp, "1"); else qtyInp.value = "1";
          qtyInp.dispatchEvent(new Event("input", { bubbles: true }));
          qtyInp.dispatchEvent(new Event("change", { bubbles: true }));
        }
        const btn = document.querySelector("section.forge-window #v357-craft");
        if (btn && !btn.disabled) btn.click();
      });
      await page.waitForTimeout(800);
      // 二次确认（若有）
      await page.evaluate(() => {
        const ok = Array.from(document.querySelectorAll("button")).find(b => !b.disabled && !b.hidden && b.getBoundingClientRect().width > 20 && /^(确认打造|确认锻造|确认合成|确认制作|确认|确定)$/.test((b.textContent || "").trim()));
        if (ok) ok.click();
      });
      // 等待「合成完成 → 知道了」并关闭
      for (let w = 0; w < 8; w++) {
        await page.waitForTimeout(450);
        const gotIt = await page.evaluate(() => {
          const b = Array.from(document.querySelectorAll("button")).find(x => !x.disabled && !x.hidden && x.getBoundingClientRect().width > 20 && /^知道了$/.test((x.textContent || "").trim()));
          if (b) { b.click(); return true; }
          return false;
        });
        if (gotIt) break;
      }
      await closeWorkspaceModals(page);
      return { crafted: true, recipeName: cand.name, level: cand.lv || cand.minLv, fee: detail.copFee };
    }

    await closeWorkspaceModals(page);
    return { crafted: false, reason: "materials_not_enough" };
  } catch (e) {
    log(`⚠ [短板武器锻造异常] ${e.message}`, "WARN");
    await closeWorkspaceModals(page).catch(() => {});
    return { crafted: false, reason: String(e.message || e) };
  } finally {
    runtime.tradingLock = false;
  }
}

async function pollMarketData(ctx) {
  const { page, cfg, runtime, log, saveConfig, triggerBeep } = ctx;
  if (!page || page.isClosed() || runtime.marketBusy) return;
  if (!runtime.snap || !runtime.snap.playing) return;
  const now = Date.now();
  const intervalMs = Math.max(8, Number(cfg.marketPollSec) || 15) * 1000;
  if (now - runtime.lastMarketPollAt < intervalMs) return;

  runtime.marketBusy = true;
  runtime.lastMarketPollAt = now;
  try {
    const resData = await page.evaluate(async () => {
      try {
        const r = await fetch("/api/resource-market?market=resource&asset=scrap", { credentials: "same-origin" });
        if (!r.ok) return { err: "HTTP " + r.status };
        return await r.json();
      } catch (e) { return { err: String(e.message || e) }; }
    });

    if (resData && !resData.err) {
      const pools = Array.isArray(resData.pools) ? resData.pools : [];
      const bal = resData.balance || {};
      runtime.marketData.updatedAt = shortTs();
      runtime.marketData.copper = bal.copper != null ? Number(bal.copper) : runtime.marketData.copper;
      runtime.marketData.goldBalance = bal.gold != null ? Number(bal.gold) : runtime.marketData.goldBalance;
      runtime.marketData.poolCount = pools.length;

      const byId = {};
      for (const p of pools) {
        const id = String(p.id || "");
        if (!id) continue;
        const unitDiv = Math.max(1, Number(p.unit) || 10000);
        const resCopVal = Number(p.copper || 0) / unitDiv;
        const resQtyVal = Number(p.resource || 0) / unitDiv;
        const mySh = Number(p.myShares || 0);
        const totSh = Number(p.shares || 0);
        const lpRatio = (totSh > 0 && mySh > 0) ? (mySh / totSh) : 0;
        byId[id] = {
          id,
          name: p.name || p.label || id,
          price: Number(p.price) || 0,
          bestBid: Number(p.bestBid) || 0,
          bestAsk: Number(p.bestAsk) || 0,
          change24h: Number(p.change24h) || 0,
          hasLiquidity: !!p.hasLiquidity,
          hasOrderLiquidity: !!p.hasOrderLiquidity,
          resCopper: resCopVal,
          resQty: resQtyVal,
          turnover: Number(p.turnover || 0),
          liquidity: Number(p.liquidity || 0),
          myShares: mySh,
          totalShares: totSh,
          lpSharePct: Math.round(lpRatio * 10000) / 100,
          myLpCopper: Math.round(resCopVal * lpRatio * 10) / 10,
          myLpQty: Math.round(resQtyVal * lpRatio * 10) / 10,
          myLpVal: Math.round(resCopVal * lpRatio * 2),
        };
      }
      if (runtime.marketData._poolDiag) delete runtime.marketData._poolDiag;
      if (runtime.marketData._gearDiag) delete runtime.marketData._gearDiag;
      if (runtime.marketData._potionHudDiag) delete runtime.marketData._potionHudDiag;
      // v2.58.0 预约本局回城立刻执行一次「替补卸旧装 + 白/绿/低级蓝全清回收」，把背包里所有低级装一次性收干净变现！
      if (!runtime._v2580SalvageQueued) {
        runtime._v2580SalvageQueued = true;
        runtime._forceSalvageNow = true;
        runtime.wantManualPrepare = true;
      }
      runtime.marketData.poolsById = byId;
      const gp = matchPool(pools, "gold");
      runtime.marketData.goldPool = gp ? {
        id: gp.id, name: gp.name || "金币",
        price: Number(gp.price) || 0, bestBid: Number(gp.bestBid) || 0, bestAsk: Number(gp.bestAsk) || 0, change24h: Number(gp.change24h) || 0,
      } : null;

      const watchKeys = ["gold", "energy", "circuit", "fatigue", "prep"];
      const top = [];
      for (const p of pools) {
        const keyStr = (String(p.id || "") + " " + String(p.name || "")).toLowerCase();
        if (watchKeys.some(k => keyStr.includes(k)) || /金币|能量|体力|整备/.test(String(p.name || ""))) {
          top.push(byId[String(p.id)]);
        }
        if (top.length >= 12) break;
      }
      runtime.marketData.topPools = top;

      // v2.2 仓库/背包资产全量提取（所有持有数量 > 0 的材料、消耗品、能量等 + 实时市场估值！）
      const rawHoldings = bal.assets || bal.materials || bal.items || resData.holdings || {};
      const invList = [];
      let totalEstCopper = Number(bal.copper) || 0;
      const addItem = (id, qty, fallbackName) => {
        const q = Number(qty) || 0;
        if (q <= 0) return;
        const p = byId[String(id)];
        const unitPrice = p ? (p.price || p.bestBid || 0) : 0;
        const estVal = Math.round(q * unitPrice);
        totalEstCopper += estVal;
        invList.push({
          id: String(id),
          name: (p && p.name) || fallbackName || String(id),
          qty: q,
          unitPrice: Math.round(unitPrice),
          estVal,
        });
      };
      if (Array.isArray(rawHoldings)) {
        for (const h of rawHoldings) addItem(h.id || h.asset || h.key, h.qty ?? h.amount ?? h.count ?? h.balance, h.name);
      } else if (rawHoldings && typeof rawHoldings === "object") {
        for (const [k, v] of Object.entries(rawHoldings)) {
          if (v && typeof v === "object") addItem(k, v.qty ?? v.amount ?? v.count ?? v.balance, v.name);
          else addItem(k, v, k);
        }
      }
      // 同步拉取 /api/town/profile 补充背包装备数、铜钱、金币、药水/图纸等
      const prof = await page.evaluate(async () => {
        try {
          const r = await fetch("/api/town/profile", { credentials: "same-origin" });
          if (!r.ok) return null;
          return await r.json();
        } catch (e) { return null; }
      });
      let bagSummary = null;
      if (prof && typeof prof === "object") {
        const pRoot = prof.profile || prof;
        const equips = Array.isArray(pRoot.equipment) ? pRoot.equipment : (Array.isArray(pRoot.equipments) ? pRoot.equipments : (Array.isArray(pRoot.bag) ? pRoot.bag : []));
        const byRar = { common: 0, fine: 0, rare: 0, epic: 0, legendary: 0, limited: 0 };
        for (const eq of equips) {
          const r = String(eq.rarity || "common").toLowerCase();
          if (byRar[r] != null) byRar[r]++;
        }
        // 若 balance.assets 为空，尝试从 profile.materials / profile.inventory 补齐材料清单
        if (invList.length === 0) {
          const matSrc = pRoot.materials || pRoot.resources || pRoot.items || pRoot.inventory || {};
          if (Array.isArray(matSrc)) {
            for (const m of matSrc) addItem(m.id || m.key || m.asset, m.qty ?? m.count ?? m.amount, m.name);
          } else if (matSrc && typeof matSrc === "object") {
            for (const [k, v] of Object.entries(matSrc)) {
              if (v && typeof v === "object") addItem(k, v.qty ?? v.count ?? v.amount, v.name);
              else addItem(k, v, k);
            }
          }
        }
        bagSummary = {
          equipTotal: equips.length,
          byRar,
          copper: pRoot.copper != null ? Number(pRoot.copper) : runtime.marketData.copper,
          gold: pRoot.gold != null ? Number(pRoot.gold) : runtime.marketData.goldBalance,
        };
      }
      invList.sort((a, b) => (b.estVal - a.estVal) || (b.qty - a.qty));
      runtime.marketData.inventory = invList;
      runtime.marketData.totalEstCopper = Math.round(totalEstCopper);
      if (bagSummary) runtime.marketData.bagSummary = bagSummary;

      // v2.3 S1 可继承资产实时比价（金币 vs 电路能量 vs 自由市场最便宜宝石）
      const enPool = byId["circuit-energy"] || matchPool(pools, "电路能量");
      const enPrice = enPool ? (enPool.bestAsk > 0 ? Math.min(enPool.price || Infinity, enPool.bestAsk) : enPool.price) : 0;
      const goldPrice = runtime.marketData.goldPool ? runtime.marketData.goldPool.price : 0;
      // 正常汇率约 150 能量 ≈ 1 金币，算出买电路能量相对直接买金币的性价比倍数
      const enVsGoldRatio = (enPrice > 0 && goldPrice > 0) ? (goldPrice / (enPrice * 150)) : 0;

      // 顺手查一下自由市场最低价宝石（仅每 45s 查一次省请求）
      if (now - (runtime._lastGemCheckAt || 0) > 45000) {
        runtime._lastGemCheckAt = now;
        const gemRes = await page.evaluate(async () => {
          try {
            const r = await fetch("/api/exchange?tab=market&page=1&kind=gem&currency=COPPER&sort=price-up", { credentials: "same-origin" });
            if (!r.ok) return null;
            return await r.json();
          } catch (e) { return null; }
        });
        const gItems = (gemRes && (gemRes.items || gemRes.listings || gemRes.rows || gemRes.data)) || [];
        if (Array.isArray(gItems) && gItems.length > 0) {
          const g0 = gItems[0];
          runtime._cheapestGem = {
            name: String(g0.name || g0.itemName || (g0.item && g0.item.name) || "宝石"),
            price: Number(g0.unit || g0.price || g0.unitPrice || g0.copperPrice || 0),
          };
        }
      }

      // 初始化经商盈亏账本（进入 S1 正式服后自动清零旧测试服 133 笔账本，仅一次！）
      if (!runtime.marketData.ledger || (now >= S1_LAUNCH_MS && !cfg.s1LedgerResetDone)) {
        runtime.marketData.ledger = { sellCopper: 0, buyCopper: 0, arbProfit: 0, boughtEnergy: 0 };
        runtime.marketData.tradeCount = 0;
        if (now >= S1_LAUNCH_MS && !cfg.s1LedgerResetDone) {
          cfg.s1LedgerResetDone = true;
          saveConfig();
          log("📒 已自动归零测试服旧账本，开始独立统计 S1 正式服真实经商盈亏！");
        }
      }
      const ledger = runtime.marketData.ledger;

      // 实时刷新面板比价与 S1 波段仓状态（彻底消除测试服过时 2.36M 显示）
      const ewSnap = cfg.s1EnergyWave || { qty: 0, totalCost: 0 };
      runtime.marketData.s1Compare = {
        enPrice: Math.round(enPrice),
        goldPrice: Math.round(goldPrice),
        cheapestGem: runtime._cheapestGem || null,
        isS1Official: now >= S1_LAUNCH_MS,
        splitDone: !!cfg.s1CapitalSplit03Done,
        waveQty: ewSnap.qty || 0,
        waveAvg: ewSnap.qty > 0 ? Math.round(ewSnap.totalCost / ewSnap.qty) : 0,
        lockedGold: Math.round(((ledger.lockedGold || 0) + (cfg.s1LockedGold || 0)) * 1000) / 1000,
        recommend: now >= S1_LAUNCH_MS
          ? (enPrice > 0 && enPrice <= 160
            ? `电路能量 ${Math.round(enPrice)} 铜（≤160 黄金坑，自动分批低吸吃翻倍主升浪！）`
            : `电路能量 ${Math.round(enPrice)} 铜 · 金币 ${Math.round(goldPrice)} 铜（24h 扫盘套利中）`)
          : `测试服清档保值：电路能量 ${Math.round(enPrice)} 铜`,
      };

      // v2.12.0 全市场 300 池 + 波段插针抄底(DIP_BUY) + 空池头矿(LP_EMPTY) + 工坊合成 + 订单簿做市 + 自由市场错价捡漏 6 合一经商雷达
      if (!runtime._priceHist) runtime._priceHist = {};
      const arbList = [];
      for (const p of Object.values(byId)) {
        if (p.price < 1) continue;
        // 维护每个活跃池近 ~10 分钟滚动均价（每 15s 采 1 点，最多保留 40 点），用于捕捉闪崩插针！
        const hist = runtime._priceHist[p.id] || (runtime._priceHist[p.id] = []);
        hist.push(p.price);
        if (hist.length > 40) hist.shift();
        if (hist.length >= 6 && p.hasLiquidity && p.change24h <= 30) {
          const avgRecent = hist.slice(0, -1).reduce((a, b) => a + b, 0) / (hist.length - 1);
          if (avgRecent > 0 && p.price <= avgRecent * 0.82) {
            const dipPct = Math.round(((avgRecent - p.price) / avgRecent) * 100);
            arbList.push({
              kind: "DIP_BUY",
              id: p.id,
              name: p.name,
              buyPrice: Math.round(p.price),
              sellPrice: Math.round(avgRecent),
              spreadPct: dipPct,
              note: `短时插针 -${dipPct}%：现价 ${Math.round(p.price)} 铜 < 10分钟均价 ${Math.round(avgRecent)} 铜！`,
            });
          }
        }
        // ① 跨盘口价差套利（卖一显著低于 AMM 池价 ≥18%，或买一 > 卖一 × 1.14）
        if (p.bestAsk > 0 && p.price > p.bestAsk * 1.18 && p.hasLiquidity) {
          const pct = Math.round(((p.price - p.bestAsk) / p.bestAsk) * 100);
          arbList.push({
            kind: "ARB",
            id: p.id,
            name: p.name,
            buyPrice: Math.round(p.bestAsk),
            sellPrice: Math.round(p.price),
            spreadPct: pct,
            note: `卖一 ${Math.round(p.bestAsk)} < 池价 ${Math.round(p.price)} (+${pct}%)`,
          });
        } else if (p.bestBid > 0 && p.bestAsk > 0 && p.bestBid > p.bestAsk * 1.14) {
          const pct = Math.round(((p.bestBid - p.bestAsk) / p.bestAsk) * 100);
          arbList.push({
            kind: "BOOK",
            id: p.id,
            name: p.name,
            buyPrice: Math.round(p.bestAsk),
            sellPrice: Math.round(p.bestBid),
            spreadPct: pct,
            note: `盘口倒挂：卖一 ${Math.round(p.bestAsk)} → 买一 ${Math.round(p.bestBid)} (+${pct}%)`,
          });
        }
        // ② 订单簿宽价差做市机会（S1 正式服适配低物价：买一 ≥ 3 铜即可上榜！）
        if (p.bestBid >= 3 && p.bestAsk > p.bestBid * 1.35 && p.bestAsk <= 500000) {
          const mmPct = Math.round(((p.bestAsk - p.bestBid) / p.bestBid) * 100) - 10;
          if (mmPct >= 25) {
            arbList.push({
              kind: "BOOK_MM",
              id: p.id,
              name: p.name,
              buyPrice: Math.round(p.bestBid + 1),
              sellPrice: Math.round(p.bestAsk - 1),
              spreadPct: mmPct,
              note: `做市挂买 ${Math.round(p.bestBid + 1)} → 挂卖 ${Math.round(p.bestAsk - 1)} (扣费净利 ~${mmPct}%)`,
            });
          }
        }
      }

      // ③ 工坊全品类合成套利扫描（v2.64.0 支持第1/2章基础血蓝瓶 + Lv.20 精制血蓝瓶 + 第2~4章整备包 + 高需求丹药/战术道具自动探测！）
      const CRAFT_RECIPES = [
        { outId: "potion-health", outName: "血瓶·基础", recipeValue: "brew-1-health", fee: 15, mats: [{ id: "mat-ch1-river-fibre", qty: 2 }, { id: "mat-ch1-reed-herb", qty: 1 }] },
        { outId: "potion-health", outName: "血瓶·基础", recipeValue: "brew-2-health", fee: 15, mats: [{ id: "mat-ch2-furnace-slag", qty: 2 }, { id: "mat-ch2-ash-flower", qty: 1 }, { id: "mat-ch1-river-fibre", qty: 1 }] },
        { outId: "potion-energy", outName: "蓝瓶·基础", recipeValue: "brew-1-energy", fee: 15, mats: [{ id: "mat-ch1-river-fibre", qty: 2 }, { id: "mat-ch1-reed-herb", qty: 1 }] },
        { outId: "potion-energy", outName: "蓝瓶·基础", recipeValue: "brew-2-energy", fee: 15, mats: [{ id: "mat-ch2-furnace-slag", qty: 2 }, { id: "mat-ch2-ash-flower", qty: 1 }, { id: "mat-ch1-river-fibre", qty: 1 }] },
        // Lv.20 精制药水（开池且有成交即自动纳入扫描，具体材料由工坊真实可合成数兜底）
        { outId: "potion-health-20", outName: "血瓶·精制", recipeValue: "", fee: 35, mats: [{ id: "mat-ch2-furnace-slag", qty: 2 }, { id: "mat-ch2-ash-flower", qty: 2 }] },
        { outId: "potion-energy-20", outName: "蓝瓶·精制", recipeValue: "", fee: 35, mats: [{ id: "mat-ch2-furnace-slag", qty: 2 }, { id: "mat-ch2-ash-flower", qty: 2 }] },
      ];
      const evalCraftDemand = (rec) => {
        const outP = byId[rec.outId];
        if (!outP || outP.price <= 0 || !outP.hasLiquidity) return null;
        let spotMatCost = rec.fee;
        for (const m of rec.mats) {
          const mp = byId[m.id];
          if (!mp || mp.price <= 0) return null;
          spotMatCost += mp.price * m.qty;
        }
        const X = outP.resQty || 0;
        const Y = outP.resCopper || 0;
        const turnover = outP.turnover || 0;
        // 市场需求门槛：无真实流动性/24h成交极低(<1500铜)的僵尸池直接跳过
        if (X < 5 || Y < 1200 || turnover < 1500) return null;
        // 单批卖单最多只吃池子 15% 深度（防一脚把浅池砸穿亏滑点；池子越大/需求越旺自动放量到最高 25 瓶）
        const slippageCap = Math.max(1, Math.min(25, Math.floor(X * 0.15)));
        // 恒定乘积精确边际净收入 MR(q) = 0.90 * Y * X / ((X + q) * (X + q - 1))
        const margSellNet = (q) => 0.90 * (Y * X) / ((X + q) * (X + q - 1));
        let optInvQty = 0;
        let optBuyQty = 0;
        for (let q = 1; q <= slippageCap; q++) {
          const mr = margSellNet(q);
          if (mr >= spotMatCost * 1.15) optInvQty = q;
          // 额外进料扩产需同时扣除「买料端 AMM 滑点 + 10% 买入手续费」，且需求够旺(turnover≥5000 & 池铜≥3500)才扩产！
          if (turnover >= 5000 && Y >= 3500) {
            let buyMargCost = rec.fee;
            let matOk = true;
            for (const m of rec.mats) {
              const mp = byId[m.id];
              const xm = mp ? (mp.resQty || 0) : 0;
              const ym = mp ? (mp.resCopper || 0) : 0;
              const cumBuy = q * m.qty;
              if (xm > cumBuy + 5 && ym > 0) {
                // 买第 q 瓶所需 m.qty 份原料的精确 AMM 含费边际成本
                const prev = (q - 1) * m.qty;
                const cNow = (ym * cumBuy) / (xm - cumBuy);
                const cPrev = prev > 0 ? (ym * prev) / (xm - prev) : 0;
                buyMargCost += (cNow - cPrev) / 0.90;
              } else {
                buyMargCost += (mp.price * m.qty) / 0.90;
                if (xm <= cumBuy + 5) matOk = false;
              }
            }
            if (matOk && mr >= buyMargCost * 1.25) optBuyQty = q;
          }
        }
        if (optInvQty <= 0) return null;
        // 计算按最优批量 optInvQty 卖出后的真实平均单价与真实净利率（含 AMM 滑点 + 10% 费！）
        const realTotalNet = 0.90 * (Y * optInvQty) / (X + optInvQty);
        const realAvgNet = realTotalNet / optInvQty;
        const realSpreadPct = Math.round(((realAvgNet - spotMatCost) / spotMatCost) * 100);
        const spotSpreadPct = Math.round(((outP.price * 0.90 - spotMatCost) / spotMatCost) * 100);
        return {
          outP,
          spotMatCost,
          X,
          Y,
          turnover,
          slippageCap,
          optInvQty,
          optBuyQty,
          realAvgNet,
          realSpreadPct,
          spotSpreadPct,
        };
      };
      const bestCraftByOut = {};
      for (const rec of CRAFT_RECIPES) {
        const dm = evalCraftDemand(rec);
        if (!dm || dm.realSpreadPct < 15) continue;
        if (!bestCraftByOut[rec.outId] || dm.realSpreadPct > bestCraftByOut[rec.outId].dm.realSpreadPct) {
          bestCraftByOut[rec.outId] = { rec, dm };
        }
      }
      for (const { rec, dm } of Object.values(bestCraftByOut)) {
        const turnStr = dm.turnover >= 1000 ? `${(dm.turnover / 1000).toFixed(1)}K` : `${Math.round(dm.turnover)}`;
        const chTag = /brew-2/.test(rec.recipeValue || "") ? "2章配方" : "1章配方";
        arbList.push({
          kind: "CRAFT",
          id: rec.outId,
          name: rec.outName,
          recipeValue: rec.recipeValue || "",
          buyPrice: Math.round(dm.spotMatCost),
          sellPrice: Math.round(dm.outP.price),
          realSellNet: Math.round(dm.realAvgNet),
          spreadPct: dm.realSpreadPct,
          spotSpreadPct: dm.spotSpreadPct,
          optInvQty: dm.optInvQty,
          optBuyQty: dm.optBuyQty,
          turnover: Math.round(dm.turnover),
          poolQty: Math.round(dm.X),
          note: `${chTag}原料≈${Math.round(dm.spotMatCost)} → 池价 ${Math.round(dm.outP.price)}（24h成交 ${turnStr} · 池深 ${Math.round(dm.X)}瓶 · 最优批 ×${dm.optInvQty} · 滑点后实净 +${dm.realSpreadPct}%）`,
        });
      }

      // ③-B v2.30.0 整备包全自动工坊印钞扫描（Ch.1~Ch.10 任意章节整备包一旦开池或有高价买单 ≥100 铜，立刻入榜并触发工坊合成→秒卖池子！）
      const KIT_DEFS = [
        { id: "expedition-kit-ch1", name: "雾川整备包", minSell: 90 },
        { id: "expedition-kit-ch2", name: "熔岩城整备包", minSell: 130 },
        { id: "expedition-kit-ch3", name: "冰霜城整备包", minSell: 180 },
        { id: "expedition-kit-ch4", name: "风之城整备包", minSell: 220 },
        { id: "expedition-kit-ch5", name: "胧月城整备包", minSell: 260 },
        { id: "expedition-kit-ch6", name: "观星台地整备包", minSell: 300 },
      ];
      for (const kd of KIT_DEFS) {
        const kp = byId[kd.id];
        if (!kp) continue;
        const sellP = Math.max(kp.hasLiquidity ? kp.price : 0, kp.bestBid || 0);
        if (sellP >= kd.minSell) {
          const estCost = Math.round(kd.minSell * 0.45);
          const pct = Math.round(((sellP * 0.90 - estCost) / estCost) * 100);
          arbList.push({
            kind: "CRAFT_KIT",
            id: kd.id,
            name: kd.name,
            buyPrice: estCost,
            sellPrice: Math.round(sellP),
            spreadPct: Math.max(50, pct),
            note: `整备包暴利开池！卖价 ${Math.round(sellP)} 铜（预估净利 +${Math.max(50, pct)}%），自动工坊合成→秒卖！`,
          });
        }
      }

      // ③-C v2.64.0 高需求丹药/战术道具工坊扫描（一旦全服开池有成交 turnover≥3000 且池价≥80，自动纳入工坊印钞候选！）
      const EXTRA_FORGE_OUTS = [
        { id: "tactical-incense", name: "回春香" },
        { id: "tactical-spring", name: "灵泉盏" },
        { id: "tactical-banner", name: "战鼓旗" },
        { id: "tactical-thunder", name: "震荡雷" },
        { id: "elixir-healing", name: "回春丹" },
        { id: "elixir-vitality", name: "固元丹" },
        { id: "elixir-edge", name: "淬锋丹" },
        { id: "elixir-spirit", name: "蕴灵丹" },
      ];
      for (const eo of EXTRA_FORGE_OUTS) {
        const ep = byId[eo.id];
        if (!ep || !ep.hasLiquidity || ep.price < 80 || (ep.turnover || 0) < 3000) continue;
        arbList.push({
          kind: "CRAFT_KIT",
          id: eo.id,
          name: eo.name,
          buyPrice: Math.round(ep.price * 0.45),
          sellPrice: Math.round(ep.price),
          spreadPct: 75,
          note: `热门丹药/战术开池高价 ${Math.round(ep.price)} 铜（24h成交 ${Math.round(ep.turnover)}），工坊可顺手合卖！`,
        });
      }

      // ④ 自由市场「均价偏离 ≥38%」错价捡漏扫描（宝石 + 皮肤 + 装备[含遗珍/刷宝戒] + 图纸，每 12 秒高频扫一次）
      if (now - (runtime._lastDevScanAt || 0) > 12000) {
        runtime._lastDevScanAt = now;
        const devHits = [];
        for (const kind of ["gem", "skin", "equipment", "blueprint"]) {
          const ex = await page.evaluate(async (k) => {
            try {
              const r = await fetch(`/api/exchange?tab=market&page=1&kind=${k}&currency=COPPER&sort=price-up`, { credentials: "same-origin" });
              if (!r.ok) return null;
              return await r.json();
            } catch (e) { return null; }
          }, kind);
          const list = (ex && (ex.items || ex.listings || ex.rows || ex.data)) || [];
          // v2.12.0 适配 S1 早期挂单稀少：最低仅需 3 笔同类挂单（1 笔错价 + 2 笔参考价）即可触发捡漏！
          if (Array.isArray(list) && list.length >= 3) {
            const prices = list.slice(0, 6).map(x => Number(x.unit || x.price || x.unitPrice || x.copperPrice || 0)).filter(v => v > 0);
            if (prices.length >= 3) {
              const p0 = prices[0];
              const refAvg = prices.slice(1, 5).reduce((a, b) => a + b, 0) / Math.min(4, prices.length - 1);
              if (refAvg > 0 && p0 <= refAvg * 0.62) {
                const it0 = list[0];
                const nm = String(it0.name || it0.itemName || (it0.item && it0.item.name) || kind);
                const isRelicOrRing = kind === "equipment" && (
                  it0.edition === "limited" || !!it0.relic ||
                  !!(it0.item && (it0.item.edition === "limited" || it0.item.relic)) ||
                  /遗珍|泳池|刷宝|幸运戒|relic|lucky/i.test(nm)
                );
                const s1Inheritable = (kind === "gem" || kind === "skin" || isRelicOrRing);
                const disc = Math.round((1 - p0 / refAvg) * 100);
                devHits.push({
                  kind: "SNIPE_DEV",
                  exKind: kind,
                  s1Inheritable,
                  id: String(it0.id || it0.listingId || nm),
                  name: nm,
                  buyPrice: Math.round(p0),
                  sellPrice: Math.round(refAvg),
                  spreadPct: disc,
                  note: `${s1Inheritable ? "[S1继承] " : ""}自由市场错价：仅 ${Math.round(p0)} 铜（低于均价 ${Math.round(refAvg)} 铜 -${disc}%！）`,
                });
              }
            }
          }
        }
        runtime._cachedDevHits = devHits;
      }
      if (Array.isArray(runtime._cachedDevHits)) {
        for (const dh of runtime._cachedDevHits) arbList.push(dh);
      }

      // ⑤-A 碎片×6 vs 成品图纸套利扫描（每 15s 高频读一次 /api/exchange?tab=inventory-markets）
      if (now - (runtime._lastFragScanAt || 0) > 15000) {
        runtime._lastFragScanAt = now;
        const im = await page.evaluate(async () => {
          try {
            const r = await fetch("/api/exchange?tab=inventory-markets", { credentials: "same-origin" });
            if (!r.ok) return null;
            return await r.json();
          } catch (e) { return null; }
        });
        const rows = (im && Array.isArray(im.rows)) ? im.rows : [];
        const bpMap = {}, fragMap = {}, bpNameMap = {};
        for (const row of rows) {
          const k = String(row.key || "");
          const pr = Number(row.price) || 0;
          if (pr <= 0) continue;
          const lbl = String(row.name || row.label || row.title || "").trim();
          if (k.startsWith("blueprint:")) {
            const id = k.slice(10);
            bpMap[id] = pr;
            if (lbl) bpNameMap[id] = lbl;
          } else if (k.startsWith("blueprintFragment:")) {
            const id = k.slice(18);
            fragMap[id] = pr;
            if (lbl && !bpNameMap[id]) bpNameMap[id] = lbl.replace(/碎片$/, "");
          }
        }
        const fHits = [];
        for (const [id, fp] of Object.entries(fragMap)) {
          const bp = bpMap[id];
          const cost6 = fp * 6;
          if (bp && bp * 0.85 > cost6 * 1.12) {
            const pct = Math.round(((bp * 0.85 - cost6) / cost6) * 100);
            fHits.push({
              kind: "FRAG_ARB",
              id: "blueprintFragment:" + id,
              name: (bpNameMap[id] || ("图纸#" + id)) + " (6碎片合图)",
              buyPrice: Math.round(cost6),
              sellPrice: Math.round(bp),
              spreadPct: pct,
              note: `6碎片 ${Math.round(cost6)} 铜 → 成品图纸 ${Math.round(bp)} 铜 (净利 +${pct}%)`,
            });
          }
        }
        runtime._cachedFragHits = fHits;
      }
      if (Array.isArray(runtime._cachedFragHits)) {
        for (const fh of runtime._cachedFragHits) arbList.push(fh);
      }

      // ⑤-B 每日 22:00「疾行赏金」偷空榜雷达（每 90s 扫一次 /api/dungeon-bounty）
      if (!runtime._bountyV261 || now - (runtime._lastBountyScanAt || 0) > 90000) {
        runtime._bountyV261 = true;
        runtime._lastBountyScanAt = now;
        const bData = await page.evaluate(async () => {
          try {
            const r = await fetch("/api/dungeon-bounty?room=1&mode=normal", { credentials: "same-origin", cache: "no-store" });
            if (!r.ok) return null;
            return await r.json();
          } catch (e) { return null; }
        });
        const bPools = (bData && Array.isArray(bData.pools)) ? bData.pools : [];
        const gems = [];
        for (const bp of bPools) {
          const poolAmt = Number(bp.pool ?? bp.copper ?? bp.prizePool ?? bp.amount ?? 0);
          const entries = Array.isArray(bp.entries) ? bp.entries : (Array.isArray(bp.leaders) ? bp.leaders : (Array.isArray(bp.board) ? bp.board : []));
          const cnt = Number.isFinite(bp.qualified) ? bp.qualified
            : (Number.isFinite(bp.count) ? bp.count
            : (Number.isFinite(bp.entryCount) ? bp.entryCount : entries.length));
          const rid = bp.dungeon ?? bp.room ?? bp.roomId ?? bp.dungeonId ?? bp.mapId ?? "?";
          const ridNum = Number(rid);
          const chNum = (Number.isFinite(ridNum) && ridNum >= 1) ? (ridNum <= 8 ? 1 : Math.floor((ridNum - 9) / 4) + 2) : 0;
          const chLabel = chNum >= 1 ? `第${chNum}章 #${rid}` : `关卡#${rid}`;
          const mName = String(bp.mapName || bp.stageName || bp.dungeonName || bp.title || bp.name || chLabel);
          if (poolAmt >= 300) {
            const estShare = Math.round(poolAmt / Math.max(1, Math.min(3, cnt + 1)));
            gems.push({
              room: rid,
              mapName: mName,
              mode: String(bp.mode || bp.difficulty || "normal"),
              pool: Math.round(poolAmt),
              count: cnt,
              estShare,
              maxLv: bp.maxLevel || bp.levelCap || "",
            });
          }
        }
        // 优先排「不满 3 人且人均分红最高」的空榜肥肉！
        gems.sort((a, b) => ((a.count < 3 ? 0 : 1) - (b.count < 3 ? 0 : 1)) || (b.estShare - a.estShare));
        runtime.marketData.bountyGems = gems.slice(0, 8);
        delete runtime.marketData._bountySample;
        // 每日 21:00~21:55 自动桌面强提醒 + 蜂鸣提醒偷空榜（每天只提醒一次，不吵人）
        const dNow = new Date();
        const dayKey = `${dNow.getFullYear()}-${dNow.getMonth() + 1}-${dNow.getDate()}`;
        if (dNow.getHours() === 21 && runtime._lastBountyAlertDay !== dayKey) {
          const fat = gems.find(g => g.count < 3 && g.estShare >= 1500);
          if (fat) {
            runtime._lastBountyAlertDay = dayKey;
            const msg = `「${fat.mapName}」(${fat.mode}) 奖池 ${fat.pool} 铜仅 ${fat.count}/3 人，花 20 体力顺手打 1 局预计独分 ~${fat.estShare} 铜！`;
            log(`🏆 [21:00 疾行赏金偷榜提醒] ${msg}`);
            triggerBeep("21点疾行赏金空榜提醒");
            sendWinDesktopAlert("🏆 21:00 疾行赏金肥肉空榜提醒", msg, { sound: cfg.beep !== false, durationMs: 22000 });
          }
        }
      }

      // ④-Z v2.75.0 零成本被动 EWMA 实测掉率自学习（正常冲级顺手记录每局背包净增量，剔除交易变动；满 2 局即自动用实测掉率替换经验值，不花 1 铜额外试错！）
      const chapStats = {};
      const parseMatDropInfo = (id) => {
        let m;
        if ((m = id.match(/^mat-ch(\d+)-/))) return { ch: parseInt(m[1], 10), expDrop: 1.2, tag: "基础/草药" };
        if ((m = id.match(/^alk-common-(\d+)$/))) return { ch: parseInt(m[1], 10), expDrop: 1.0, tag: "炼金粉" };
        if ((m = id.match(/^alk-fine-(\d+)$/))) return { ch: parseInt(m[1], 10), expDrop: 0.12, tag: "精良辅剂" };
        if ((m = id.match(/^alk-essence-(\d+)$/))) return { ch: parseInt(m[1], 10), expDrop: 0.10, tag: "炼金精粹" };
        if ((m = id.match(/^forge-ch(\d+)-(?:part|temper)$/))) return { ch: parseInt(m[1], 10), expDrop: 0.12, tag: "精英锻材" };
        if ((m = id.match(/^alk-epic-(\d+)$/))) return { ch: parseInt(m[1], 10), expDrop: 0.04, tag: "史诗炼金" };
        return null;
      };
      if (runtime._runDropTrack && runtime._runDropTrack.won && !runtime._runDropTrack.settled && runtime._runDropTrack.ch >= 1 && invList.length > 0) {
        const tr = runtime._runDropTrack;
        tr.settled = true;
        if (tr.invBefore && Object.keys(tr.invBefore).length > 0) {
          const invAfter = {};
          for (const it of invList) {
            if (it && it.id) invAfter[it.id] = Number(it.qty || 0);
          }
          if (!cfg.s1DropStats || typeof cfg.s1DropStats !== "object") cfg.s1DropStats = {};
          const chKey = `ch${tr.ch}`;
          const st = cfg.s1DropStats[chKey] || (cfg.s1DropStats[chKey] = { runs: 0, ewma: {}, updatedAt: 0 });
          if (!st.ewma || typeof st.ewma !== "object") st.ewma = {};
          let runLootCopper = 0;
          const droppedNames = [];
          for (const p of pools) {
            if (!p || !p.id) continue;
            const di = parseMatDropInfo(p.id);
            if (!di || di.ch !== tr.ch) continue;
            const beforeQ = Number(tr.invBefore[p.id] || 0);
            const afterQ = Number(invAfter[p.id] || 0);
            const tradeQ = Number((tr.tradedDelta && tr.tradedDelta[p.id]) || 0);
            const rawDrop = Math.max(0, afterQ - beforeQ - tradeQ);
            const normDrop = tr.diff === "hard" ? (rawDrop / 1.5) : rawDrop;
            if (st.runs === 0 || typeof st.ewma[p.id] !== "number") {
              st.ewma[p.id] = Math.round(normDrop * 1000) / 1000;
            } else {
              st.ewma[p.id] = Math.round((st.ewma[p.id] * 0.65 + normDrop * 0.35) * 1000) / 1000;
            }
            if (rawDrop > 0) {
              runLootCopper += rawDrop * (p.price || 0) * 0.90;
              droppedNames.push(`${p.name}×${rawDrop}`);
              if (runtime.activeFarmTask && runtime.activeFarmTask.kind === "hotmat" && runtime.activeFarmTask.topMatId === p.id) {
                runtime.activeFarmTask.topDropped = (runtime.activeFarmTask.topDropped || 0) + rawDrop;
              }
            }
          }
          st.runs = (st.runs || 0) + 1;
          st.updatedAt = now;
          saveConfig();
          if (runtime.activeFarmTask && runtime.activeFarmTask.kind === "hotmat" && (runtime.activeFarmTask.targetChapIdx + 1) === tr.ch) {
            runtime.activeFarmTask.realLootCopper = (runtime.activeFarmTask.realLootCopper || 0) + Math.round(runLootCopper);
          }
          const dropPreview = droppedNames.length > 0 ? droppedNames.slice(0, 4).join("·") : "无材料掉落";
          log(`📊 [实测掉率自学习] 第${tr.ch}章本局实掉 ~${Math.round(runLootCopper)}铜（${dropPreview} · 累计${st.runs}局EWMA样本）`);
        }
      }
      for (const p of pools) {
        if (!p || !p.hasLiquidity || p.price <= 0 || (p.turnover || 0) < 3000) continue;
        const di = parseMatDropInfo(p.id);
        if (!di || di.ch < 1 || di.ch > 10) continue;
        const chStat = cfg.s1DropStats && cfg.s1DropStats[`ch${di.ch}`];
        const useMeasured = !!(chStat && (chStat.runs || 0) >= 2 && chStat.ewma && typeof chStat.ewma[p.id] === "number");
        const expRate = useMeasured ? chStat.ewma[p.id] : di.expDrop;
        const liqRel = Math.min(1, (p.turnover || 0) / 15000);
        const yieldCop = p.price * 0.90 * expRate * liqRel;
        if (!chapStats[di.ch]) chapStats[di.ch] = { chapter: di.ch, estMatCopper: 0, drops: [], measuredRuns: useMeasured ? chStat.runs : 0 };
        chapStats[di.ch].estMatCopper += yieldCop;
        chapStats[di.ch].drops.push({ id: p.id, name: p.name, price: Math.round(p.price), turnover: Math.round(p.turnover || 0), yieldCop: Math.round(yieldCop) });
      }
      const roomToCh = (rm) => rm <= 8 ? 1 : (rm <= 40 ? Math.floor((rm - 9) / 4) + 2 : 10);
      const curBounties = Array.isArray(runtime.marketData.bountyGems) ? runtime.marketData.bountyGems : [];
      const farmRadar = Object.values(chapStats).map(cs => {
        cs.drops.sort((a, b) => b.yieldCop - a.yieldCop);
        const top = cs.drops[0] || { id: "", name: "-", price: 0, turnover: 0 };
        const openB = curBounties.find(g => g.count < 3 && roomToCh(Number(g.room)) === cs.chapter);
        const estNetCopper = Math.round(cs.estMatCopper);
        return {
          chapter: cs.chapter,
          estNetCopper,
          measuredRuns: cs.measuredRuns || 0,
          topId: top.id || "",
          topMat: top.name,
          topPrice: top.price,
          topTurnover: top.turnover,
          top3: cs.drops.slice(0, 3).map(d => `${d.name}(${d.price}铜)`).join(" · "),
          openBounty: openB ? `${openB.mapName}[${openB.mode}] ${openB.count}/3人 +${openB.estShare}铜` : "",
        };
      }).sort((a, b) => b.estNetCopper - a.estNetCopper);
      runtime.marketData.farmRadar = farmRadar.slice(0, 6);

      // ⑤ 我仓库里已持有且 24h 暴涨 ≥ 20% 或单价 ≥ 400 铜的爆款稀缺材料（即使 24h 涨幅回落，只要单价依然 ≥400 铜也立刻入高抛榜秒变现！）
      const minHoldVal = (now < S1_LAUNCH_MS) ? 150 : 40;
      for (const it of invList) {
        const p = byId[it.id];
        const isHighValDrop = !!(p && p.hasLiquidity && it.unitPrice >= 400 && (p.turnover || 0) >= 10000);
        if (p && (p.change24h >= 20 || isHighValDrop) && it.estVal >= minHoldVal) {
          arbList.push({
            kind: "SELL_HOLD",
            id: it.id,
            name: it.name,
            buyPrice: 0,
            sellPrice: Math.round(it.unitPrice),
            spreadPct: Math.max(Math.round(p.change24h), isHighValDrop ? 200 : 0),
            qty: it.qty,
            note: `持仓暴涨 +${Math.round(p.change24h)}% · 现价 ${Math.round(it.unitPrice)} 铜 ×${it.qty}`,
          });
        }
      }
      // ⑤-C S1 空池头矿雷达（仓库里已持有 ≥5 个，但全服市场尚未建池 price=0 的材料，可抢先建池吃 10% AMM 手续费！）
      if (now >= S1_LAUNCH_MS) {
        let lpAdded = 0;
        for (const it of invList) {
          if (lpAdded >= 4) break;
          const p = byId[it.id];
          if (p && (!p.hasLiquidity || p.price <= 0) && it.qty >= 5) {
            arbList.push({
              kind: "LP_EMPTY",
              id: it.id,
              name: it.name,
              buyPrice: 0,
              sellPrice: 0,
              spreadPct: 10,
              qty: it.qty,
              note: `全服空池（已有 ×${it.qty}），可抢先加流动性(LP)吃全服 10% 兑换手续费！`,
            });
            lpAdded++;
          }
        }
      }
      const orderRank = { SNIPE_DEV: 0, DIP_BUY: 1, FRAG_ARB: 2, ARB: 3, BOOK: 3, CRAFT: 4, BOOK_MM: 5, SELL_HOLD: 6, LP_EMPTY: 7 };
      arbList.sort((a, b) => ((orderRank[a.kind] ?? 9) - (orderRank[b.kind] ?? 9)) || (b.spreadPct - a.spreadPct));
      runtime.marketData.arbList = arbList.slice(0, 20);

      const merchantActive = cfg.marketOn || (runtime.fsm === "MERCHANT_MODE" && cfg.autoMerchantOnNoFatigue !== false);

      // v2.5.1 S1 清档时间窗口判断：
      // - isPreLaunch: 测试服期间(now < 2026-12-17 20:00) → 错价捡漏只允许实盘买「100%继承到S1」的宝石(gem)，绝不买带不走的图纸/普通装！
      // - isFinal5h: 开服前最后 5 小时(12/17 15:00 ~ 20:00) → 彻底停止一切非继承品新开仓/套利低买，只清仓变现并把所有铜钱全囤成「电路能量」防砸手！
      const isPreLaunch = now < S1_LAUNCH_MS;
      const isFinal5h = now >= S1_LIQUIDATE_MS && now < S1_LAUNCH_MS;
      runtime.marketData.s1Phase = isFinal5h
        ? "⏳ [测试服最后5h] 已停新开仓，仅清仓变现囤「电路能量」防砸手！"
        : (isPreLaunch
          ? "🛡 [测试服保值期] 自动卖带不走材料→囤电路能量；错价仅买S1继承品；12/17 20:00开服自动切正式服模式"
          : "🚀 [S1 正式服模式] 已自动关闭清档卖材料/强换能量（保留材料打造觉醒），全品类经商与错价捡漏已开放");

      // v2.20.0 边打副本边经商（双通道安全门禁）：
      //  - canTownTrade：城镇空闲/整备间隙 → 可做「工坊合成套利 + 全品类市场买卖」；
      //  - canDungeonMarketTrade：副本战斗满 18 秒后且无结算/验证弹窗 → 可同步做「市场低买/高抛/波段/补原料」，4人AI照常打怪零耽误！
      const needFatNow = cfg.difficulty === "hard" ? Math.max(25, cfg.minFatigue) : cfg.minFatigue;
      const inDungeonPush = runtime.running && runtime.snap && (runtime.snap.fatigue === null || runtime.snap.fatigue >= needFatNow);
      const canTownTrade = !!(runtime.snap && runtime.snap.inTown && !runtime.snap.mapOpen && !runtime.snap.captchaOpen && !runtime.snap.resultOpen && !runtime._tickBusy && !runtime.pendingCraftArb && (now - (runtime.lastClickAt || 0) >= 2500) && now >= (runtime.enteringUntil || 0) && runtime.fsm !== "ENTERING" && runtime.fsm !== "PREPARE" && runtime.fsm !== "PREFLIGHT");
      const canDungeonMarketTrade = !!(runtime.snap && runtime.snap.inDungeon && !runtime.snap.resultOpen && !runtime.snap.returnSummaryOpen && !runtime.snap.captchaOpen && !runtime._tickBusy && runtime.dungeonStartAt > 0 && (now - runtime.dungeonStartAt) >= 18000);
      const canDomTrade = canTownTrade || canDungeonMarketTrade;

      // v2.13.0 一次性安全拆 0.3 金币做 S1 经商启动本金（持久化写入 cfg.s1CapitalSplit03Done，绝不重复卖金币！）
      if (!isPreLaunch && !cfg.s1CapitalSplit03Done && canDomTrade && Number(runtime.marketData.goldBalance || 0) >= 0.35 && now - (runtime._lastSplitTryAt || 0) > 30000) {
        runtime._lastSplitTryAt = now;
        log("💰 [S1经商启动] 按指令一次性卖出 0.3 金币换取 ~15,000+ 铜钱经商滚雪球本金（保留 0.25 金压舱）…");
        const ok = await executeResourceTradeDOM(ctx, "gold", "金币", "sell", 0.3);
        if (ok) {
          cfg.s1CapitalSplit03Done = true;
          saveConfig();
          runtime.lastMarketPollAt = 0;
          triggerBeep("0.3金币本金已到账");
          log("✅ [S1经商启动] 0.3 金币已成功换成铜钱本金！自动开启「低吸电路能量主升浪 + 错价秒拍 + 盘口套利」滚雪球！");
        } else {
          log("⚠ [S1经商启动] 卖出 0.3 金币未确认，30 秒后自动重试", "WARN");
        }
        return;
      }

      // v2.69.2 冲级供血优先：有金币绝不让电路能量卡在 0~1 点断档！
      //  - 仅当确实缺冲级刚需（能量 < 6 或血/蓝瓶 < 5）且现金不够补 3 局电路+药水（< 1,800 铜）时，才小额卖 0.04 金（约 +6,200 铜）保满速冲级；
      //  - 能量与血蓝药都充裕时绝不乱卖金币！
      const curCopCheck = Number(runtime.marketData.copper || 0);
      const curGoldCheck = Number(runtime.marketData.goldBalance || 0);
      const quickEnPotTot = ((invList.find(x => x.id === "potion-energy") || {}).qty || 0) + Number((runtime.snap && runtime.snap.hudEnPotCount) || 0);
      const quickHpPotTot = ((invList.find(x => x.id === "potion-health") || {}).qty || 0) + Number((runtime.snap && runtime.snap.hudHpPotCount) || 0);
      const quickEnergyCnt = Math.min(
        Number((invList.find(x => x.id === "circuit-energy") || {}).qty || 0),
        (runtime.snap && runtime.snap.energy != null) ? Number(runtime.snap.energy) : 9999
      );
      const wantMpPot = cfg.autoBuyMpPotion !== false;
      const wantHpPot = cfg.autoBuyHpPotion !== false;
      const energyCritical = !runtime.afkMerchantMode && quickEnergyCnt < 2;
      const trulyStarved = energyCritical || (wantMpPot && quickEnPotTot < 4) || (wantHpPot && quickHpPotTot < 4);
      const copTopupLine = energyCritical ? 950 : 750;
      const minGoldToSell = energyCritical ? 0.02 : 0.08;
      if (
        !isPreLaunch &&
        canDomTrade &&
        trulyStarved &&
        curCopCheck < copTopupLine &&
        curGoldCheck >= minGoldToSell &&
        goldPrice >= 50000 &&
        now - Math.max(cfg.s1LastAutoGoldSellAt || 0, runtime._lastEmergencyGoldSellAt || 0) >= 30 * 60 * 1000 &&
        now - (runtime._lastAutoGoldSellTryAt || 0) >= 45000
      ) {
        runtime._lastAutoGoldSellTryAt = now;
        const keepGoldFloor = energyCritical ? (curGoldCheck >= 0.06 ? 0.03 : 0) : 0.05;
        const maxSellable = Math.floor((curGoldCheck - keepGoldFloor) * 100) / 100;
        const sellGoldAmt = Math.min(maxSellable, 0.02);
        if (sellGoldAmt >= 0.02) {
          const estCopper = Math.round(goldPrice * sellGoldAmt * 0.90);
          log(`💰 [P1周转补铜] 当前铜钱 ${curCopCheck} < ${copTopupLine}（能量 ${quickEnergyCnt} · 金价 ${Math.round(goldPrice)}），自动小额卖金 ×${sellGoldAmt} 换取约 +${estCopper} 铜续电冲级（保留 ${(curGoldCheck - sellGoldAmt).toFixed(2)} 金）…`);
          const ok = await executeResourceTradeDOM(ctx, "gold", "金币", "sell", sellGoldAmt);
          if (ok) {
            cfg.s1LastAutoGoldSellAt = now;
            runtime._lastGoldLockAt = now + 1800000; // 30 分钟内禁止反向买金防来回亏手续费
            runtime._lastEnergyPlanAt = now + 600000; // 10 分钟内暂停溢价囤能量，保住刚卖金换来的买药与周转铜钱！
            runtime.marketData.tradeCount++;
            if (runtime.marketData.ledger) runtime.marketData.ledger.sellCopper = (runtime.marketData.ledger.sellCopper || 0) + estCopper;
            saveConfig();
            runtime.lastMarketPollAt = 0;
            triggerBeep("缺铜卖金补血到账");
            log(`✅ [P1补铜成功] 已卖出金币 ×${sellGoldAmt} 到账约 +${estCopper} 铜！立刻优先补足血瓶/蓝瓶至 20 瓶全速冲级！`);
          } else {
            log(`⚠ [P1补铜] 卖出金币 ×${sellGoldAmt} 未确认，35 秒后重试`, "WARN");
          }
          return;
        }
      }

      // v2.64.0 清理旧探针字段，正式启用实盘订单簿低挂做市引擎(BOOK_MM) + 全品类工坊扩展
      if (runtime.marketData._obProbe) delete runtime.marketData._obProbe;
      if (runtime.marketData._obProbe2) delete runtime.marketData._obProbe2;
      if (runtime.marketData._obProbe3) delete runtime.marketData._obProbe3;

      // v2.57.0 城镇空闲时立刻自动巡检一次「游戏向导」（即使当前暂停刷本也会马上查清并自动领取所有可领奖励！）
      if (canTownTrade && !runtime._guideAutoRunV257) {
        runtime._guideAutoRunV257 = true;
        await autoCheckGuide(ctx);
      }

      // v2.56.0 实盘自动套利/高抛/囤能常驻开启且取消手动单笔上限，完全按可用资金动态出单（不再因误取消勾选停摆！）
      if (!cfg.autoArbLive) {
        cfg.autoArbLive = true;
        saveConfig();
      }
      let didArb = false;
      if (merchantActive && canDomTrade && now - (runtime._lastArbAt || 0) > 8000) {
        if (!runtime._arbCooldowns) runtime._arbCooldowns = {};
        if (!runtime._arbPositions) runtime._arbPositions = {};
        const curCop = Number(runtime.marketData.copper || 0);
        const totalEst = Math.max(curCop, Number(runtime.marketData.totalEstCopper || curCop));
        // v2.56.0 钱生钱动态资金引擎：取消手动单笔封顶，留足动态周转底仓后按可用资金 40% 自动滚雪球！
        const dynReserve = isPreLaunch
          ? Math.max(0, Number(cfg.convertKeepCopper ?? 1000))
          : Math.max(400, Math.min(3000, Math.round(curCop * 0.20)));
        const availCop = Math.max(0, curCop - dynReserve);
        const dynOrderBudget = Math.max(300, Math.round(availCop * 0.40));
        const maxBudget = Math.max(1500, availCop);
        const keepCop = dynReserve;
        const minSurplus = isPreLaunch ? 300 : 120;

        // 策略 0-GEAR（v2.45.0 识别 0-PASS 账号玩家间交易行受限，自动静默跳过防空转；有 PASS 时恢复自动淘装；同时触发一次 Lv.5+ 过渡装安全强化提速推图掉装！）
        if (!cfg.s1V2450PassAndEnhanceDone) {
          cfg.s1V2450PassAndEnhanceDone = true;
          cfg.s1NoPassP2pLocked = true;
          cfg.s1GearBoughtLog = [];
          runtime._lastEnhanceAt = 0;
          runtime.wantManualPrepare = true;
          saveConfig();
          log("🔒 [0-PASS 适配] 玩家间交易行(装备/宝石/图纸/皮肤)需持有 ≥1 张 PASS，已自动关闭交易行抢购避免空转；已预约本局回城立即给全队 4 人现有 Lv.5+ 绿/蓝装安全强化至 +2/+3，提速通关第 2 章直接刷出 Lv.10~15 掉落装！");
        }
        if (runtime._gearBuyVer !== VER) { runtime._gearBuyVer = VER; runtime._lastGearBuyAt = 0; }
        if (!didArb && !isPreLaunch && !cfg.s1NoPassP2pLocked && curCop >= 450 && now - (runtime._lastGearBuyAt || 0) > 35000) {
          runtime._lastGearBuyAt = now;
          const heroLvs = (runtime.snap && Array.isArray(runtime.snap.heroLvs) && runtime.snap.heroLvs.length > 0) ? runtime.snap.heroLvs : [];
          const maxHeroLv = heroLvs.length > 0 ? Math.max(...heroLvs) : 15;
          const minTargetLv = Math.max(9, maxHeroLv - 6);
          const ACTIVE_TEAM_IDS = new Set([0, 1, 5, 7]); // 烬(0) + 霜(1) + 磐玥(5) + 祈禾(7)
          const eqPages = await page.evaluate(async () => {
            const out = [];
            const seen = new Set();
            const urls = [
              "/api/exchange?tab=market&page=1&kind=equipment&rarity=epic&currency=COPPER&sort=price-up",
              "/api/exchange?tab=market&page=1&kind=equipment&rarity=rare&currency=COPPER&sort=price-up",
              "/api/exchange?tab=market&page=2&kind=equipment&rarity=rare&currency=COPPER&sort=price-up",
              "/api/exchange?tab=market&page=1&kind=equipment&currency=COPPER&sort=level-down",
              "/api/exchange?tab=market&page=2&kind=equipment&currency=COPPER&sort=level-down",
              "/api/exchange?tab=market&page=1&kind=equipment&currency=COPPER&sort=newest",
            ];
            for (const u of urls) {
              try {
                const r = await fetch(u, { credentials: "same-origin" });
                if (!r.ok) continue;
                const j = await r.json();
                const list = j.items || j.listings || j.rows || j.data || [];
                if (Array.isArray(list)) {
                  for (const row of list) {
                    const key = String(row.id || row.listingId || (row.item && row.item.id) || Math.random());
                    if (!seen.has(key)) { seen.add(key); out.push(row); }
                  }
                }
              } catch (e) { }
            }
            return out;
          });
          if (Array.isArray(eqPages) && eqPages.length > 0) {
            if (!cfg.s1GearBoughtLog) cfg.s1GearBoughtLog = [];
            const recentBoughtRows = cfg.s1GearBoughtLog.filter(x => now - (x.at || 0) < 3600000);
            const recentBought = new Set(recentBoughtRows.map(x => x.id));
            const recentSlotCounts = {};
            for (const rb of recentBoughtRows) {
              if (rb.slot) recentSlotCounts[rb.slot] = (recentSlotCounts[rb.slot] || 0) + 1;
            }
            // Lv.10~20 追装期 1 小时最多淘 8 件（同一部位最多 2 件），快速把 4 人全身 Lv.4~7 装换代至 Lv.10~15！
            if (recentBoughtRows.length < 8) {
              const RAR_SCORE = { legendary: 4, mythic: 5, limited: 5, epic: 3, rare: 2, fine: 1, common: 0 };
              const candidates = [];
              for (const row of eqPages) {
                if (row.mine) continue;
                if (row.currency && String(row.currency).toUpperCase() !== "COPPER") continue;
                const it = row.item || row;
                const lid = String(row.id || row.listingId || it.id || "");
                const nm = String(row.name || row.itemName || it.name || "");
                // v2.44.0 关键修复：/api/exchange 实际价格字段是 row.unit（字符串），此前漏写导致 100% 商品 price=0 被跳过！
                const price = Number(row.unit || row.price || row.unitPrice || row.copperPrice || 0);
                const rar = String(it.rarity || row.rarity || "").toLowerCase();
                const reqLv = Number(it.level ?? it.itemLevel ?? it.requiredLevel ?? it.reqLevel ?? it.minLevel ?? row.level ?? row.itemLevel ?? row.reqLevel ?? 1);
                const slot = String(it.slot || it.type || it.category || row.slot || "").toLowerCase();
                // 校验职业适配：只买主力 4 人（0烬/1霜/5磐玥/7祈禾）或全职业可穿的装备，绝不花钱买闲置角色专属装！
                const rawCls = it.classes ?? row.classes;
                let clsList = [];
                if (Array.isArray(rawCls)) clsList = rawCls.map(x => Number(x)).filter(Number.isFinite);
                else if (typeof rawCls === "string" && rawCls.trim()) clsList = rawCls.trim().split(/[\s,]+/).map(x => Number(x)).filter(Number.isFinite);
                if (clsList.length > 0 && !clsList.some(cid => ACTIVE_TEAM_IDS.has(cid))) continue;
                if (slot && (recentSlotCounts[slot] || 0) >= 2) continue;

                const isWeapon = /weapon|offhand|sword|blade|dagger|bow|staff|spear|axe|wand|hammer|武器|副手|剑|刀|刃|弓|杖|枪|斧|锤|法典|盾/.test(slot + " " + nm);
                // 排除主力4人（磐玥/烬/霜/祈禾）无人能用的武器类型（如机铳/火枪/弓/弩/镰刀/刺客短刃/匕首），避免买全职业标但实际「无法使用此武器类型」！
                const isUnusableWeapon = isWeapon && /机铳|火枪|手枪|火铳|步枪|弩|长弓|短弓|弓|镰刀|镰|短刃|匕首|双刃/.test(nm) && (clsList.length === 0 || clsList.length > 2);
                if (isUnusableWeapon) continue;
                const isCoreArmor = /armor|chest|helmet|head|legs|gloves|boots|胸甲|头盔|兜帽|护甲|护腿|护手|鞋|靴/.test(slot + " " + nm);
                const rScore = RAR_SCORE[rar] || 0;
                if (!nm || price <= 0 || price > curCop - 250 || recentBought.has(lid)) continue;
                if (now - (runtime._arbCooldowns["gear:" + lid] || 0) < 300000) continue;
                if (reqLv < minTargetLv || reqLv > maxHeroLv) continue; // 只淘当级立即可穿的 Lv.9~15 装备！
                // 贴合 S1 真实物价（实测 Lv.10 精良武器仅 ~69 铜、戒指仅 ~28 铜！）：
                //  - 武器/副手：橙≤3000 / 紫≤1800 / 蓝(Lv≥9)≤650 / 绿(Lv≥10)≤200
                //  - 核心防具(胸/头/腿/手/鞋)：橙≤2200 / 紫≤1400 / 蓝(Lv≥9)≤450 / 绿(Lv≥10)≤150
                //  - 饰品(戒/符/披风)：橙≤2000 / 紫≤1200 / 蓝(Lv≥10)≤350 / 绿(Lv≥10)≤90
                const cap = isWeapon
                  ? (rScore >= 4 ? 3000 : rScore === 3 ? 1800 : (rScore === 2 && reqLv >= 9 ? 650 : (rScore === 1 && reqLv >= 10 ? 200 : 0)))
                  : isCoreArmor
                    ? (rScore >= 4 ? 2200 : rScore === 3 ? 1400 : (rScore === 2 && reqLv >= 9 ? 450 : (rScore === 1 && reqLv >= 10 ? 150 : 0)))
                    : (rScore >= 4 ? 2000 : rScore === 3 ? 1200 : (rScore === 2 && reqLv >= 10 ? 350 : (rScore === 1 && reqLv >= 10 ? 90 : 0)));
                if (cap <= 0 || price > cap) continue;
                candidates.push({ lid, nm, price, rar, reqLv, slot, isWeapon, score: rScore * 120 + (isWeapon ? 60 : (isCoreArmor ? 35 : 10)) + reqLv * 12 - price / 18 });
              }
              candidates.sort((a, b) => b.score - a.score);
              const best = candidates[0];
              if (best) {
                runtime._lastArbAt = now;
                log(`⚔🛡 [市场淘当级装] 发现主力可穿高性价比${best.isWeapon ? "武器/副手" : "防具/饰品"}：${best.nm}（${best.rar} · Lv.${best.reqLv} · ${best.slot || "-"} · 仅 ${best.price} 铜），立刻买入武装全队！`);
                const ok = await executeExchangeSnipeDOM(ctx, "equipment", best.nm, Math.ceil(best.price * 1.05), best.lid);
                if (ok) {
                  runtime.marketData.tradeCount++;
                  ledger.buyCopper += best.price;
                  cfg.s1GearBoughtLog.push({ id: best.lid, nm: best.nm, slot: best.slot, lv: best.reqLv, price: best.price, at: now });
                  if (cfg.s1GearBoughtLog.length > 40) cfg.s1GearBoughtLog = cfg.s1GearBoughtLog.slice(-40);
                  runtime.wantManualPrepare = true;
                  runtime._lastEnhanceAt = 0;
                  runtime.failedStages = {};
                  saveConfig();
                  triggerBeep("已淘到高阶新装备");
                  log(`✅ [淘装成功] 已花 ${best.price} 铜买下「${best.nm}」(Lv.${best.reqLv})！回镇立刻一键穿戴并强化！`);
                } else {
                  runtime._arbCooldowns["gear:" + best.lid] = now;
                  log(`⚠ [市场淘装] 「${best.nm}」下单未确认（可能已被抢或界面未匹配），5 分钟后再扫`, "WARN");
                }
                didArb = true;
              }
            }
          }
        }

        // 策略 0（v2.33.0 存量杂货波段只卖不买清仓）：不再把铜钱压进低效杂货/药水，已有存量仓位涨 ≥1.20× 自动分批变现回笼资金→转投电路能量与金币！
        if (!isPreLaunch) {
          if (!cfg.s1WaveBasket) cfg.s1WaveBasket = {};
          const WAVE_TARGETS = [
            { id: "mat-ch1-ferry-heart", name: "渡灯心", maxBuy: 0, maxBudget: 600, batchMax: 15, tpMult: 1.08, keepMin: 0, reserveCop: dynReserve },
            { id: "mat-ch2-ember-ore", name: "赤脉矿", maxBuy: 0, maxBudget: 600, batchMax: 25, tpMult: 1.08, keepMin: 0, reserveCop: dynReserve },
            { id: "alk-common-2", name: "硫火砂", maxBuy: 0, maxBudget: 600, batchMax: 25, tpMult: 1.08, keepMin: 0, reserveCop: dynReserve },
            { id: "alk-essence-2", name: "赤硫精", maxBuy: 0, maxBudget: 600, batchMax: 20, tpMult: 1.08, keepMin: 0, reserveCop: dynReserve },
            { id: "awakening-dust", name: "凝辉砂", maxBuy: 0, maxBudget: 800, batchMax: 30, tpMult: 1.08, keepMin: 10, reserveCop: dynReserve },
            { id: "potion-energy", name: "蓝瓶·基础", maxBuy: 0, maxBudget: 800, batchMax: 15, tpMult: 1.08, keepMin: 15, reserveCop: dynReserve },
            { id: "potion-energy-40", name: "蓝瓶·高阶", maxBuy: 0, maxBudget: 1500, batchMax: 12, tpMult: 1.08, keepMin: 2, reserveCop: dynReserve },
          ];
          if (now - (runtime._lastWaveTradeAt || 0) > 20000) {
            for (const wt of WAVE_TARGETS) {
              const p = byId[wt.id];
              const pos = cfg.s1WaveBasket[wt.id];
              if (!p || !p.hasLiquidity || p.price <= 0 || !pos || pos.qty <= 0) continue;
              const avgCost = pos.totalCost / pos.qty;
              const heldItem = invList.find(x => x.id === wt.id);
              const heldQty = heldItem ? heldItem.qty : 0;
              if (heldQty > wt.keepMin && avgCost > 0 && p.price >= avgCost * wt.tpMult) {
                const sellQty = Math.min(wt.batchMax, heldQty - wt.keepMin, pos.qty);
                if (sellQty >= 1) {
                  runtime._lastArbAt = now;
                  runtime._lastWaveTradeAt = now;
                  log(`🚀 [存量波段变现] ${wt.name} 涨至 ${Math.round(p.price)} 铜（≥${wt.tpMult}×成本 ${Math.round(avgCost)} 铜），分批止盈 ×${sellQty} 回笼换能/换金！`);
                  const ok = await executeResourceTradeDOM(ctx, wt.id, wt.name, "sell", sellQty);
                  if (ok) {
                    runtime.marketData.tradeCount++;
                    const gross = Math.round(p.price * sellQty * 0.90);
                    ledger.sellCopper += gross;
                    ledger.arbProfit += Math.round(gross - avgCost * sellQty);
                    pos.totalCost = Math.max(0, pos.totalCost - avgCost * sellQty);
                    pos.qty = Math.max(0, pos.qty - sellQty);
                    saveConfig();
                    log(`✅ [存量波段变现成功] ${wt.name} ×${sellQty} 落袋约 +${gross} 铜！`);
                  }
                  didArb = true;
                  break;
                }
              }
            }
          }
        }

        // 策略 0-POTION（v2.61.0 P0 最高优先级：血瓶 15~25 瓶 + 蓝瓶 15~25 瓶三路比价最省钱补给！）
        //  ① 免费绑定库存白嫖：定期预约用「自用铜币+绑定材料」合免费自用蓝/血瓶；
        //  ② 动态三路比价（市场直买 vs 第2章低价配方 brew-2 vs 第1章配方 brew-1，封顶 210 铜防贵过系统商店 216 铜）：
        //     - 若第2章配方（炉底焦渣×2+烬绒花×1+河滩麻纤×1+15铜）比市场便宜 ≥20%，优先补足缺口麻纤并预约回城低价自造！
        //     - 否则（如血瓶市场 91 铜远低于合成 164 铜，或库存 < 5 急需救场），直接从市场补至 20 瓶！
        //  ③ 血蓝瓶均 ≥ 10 瓶后，自动把此前切去「简单 (easy)」的难度恢复为「普通 (2.15×经验)」全速冲 Lv.20！
        const hudEnPotCnt = Number((runtime.snap && runtime.snap.hudEnPotCount) || 0);
        const hudHpPotCnt = Number((runtime.snap && runtime.snap.hudHpPotCount) || 0);
        const heldEnPot = invList.find(x => x.id === "potion-energy");
        const heldHpPot = invList.find(x => x.id === "potion-health");
        const curEnPotQty = heldEnPot ? heldEnPot.qty : 0;
        const curHpPotQty = heldHpPot ? heldHpPot.qty : 0;
        const totalEnPot = curEnPotQty + hudEnPotCnt;
        const totalHpPot = curHpPotQty + hudHpPotCnt;

        // 满药自动从「简单」恢复「普通 (2.15×经验)」一次，提速冲 Lv.20 转职！
        if (!cfg.s1V2610AutoNormalDone && cfg.difficulty === "easy" && totalEnPot >= 10 && totalHpPot >= 10) {
          cfg.s1V2610AutoNormalDone = true;
          cfg.difficulty = "normal";
          saveConfig();
          log(`🚀 [P3满药提速] 血瓶(${totalHpPot}) 与 蓝瓶(${totalEnPot}) 均已充裕！自动从「简单」切回「普通难度 (2.15×经验)」加速冲 Lv.20 转职！`);
        }

        // ① 免费绑定库存造自用蓝瓶（受「自动补蓝瓶」开关控制）
        if (cfg.autoBuyMpPotion !== false && !runtime.pendingSelfPotionCraft && totalEnPot < 18 && now - (runtime._lastBoundPotCraftAt || 0) > 1800000) {
          runtime._lastBoundPotCraftAt = now;
          runtime.pendingSelfPotionCraft = {
            outName: "蓝瓶·基础",
            qty: 10,
            recipeValue: "brew-2-energy",
            recipeLabel: "第2章配方(绑定)",
            useBound: true,
            note: "零可交易铜钱成本，白嫖自用铜币与绑定材料",
            at: now,
          };
        }

        // ② 蓝瓶·基础补给（v2.70.0 受面板「自动补蓝瓶」开关控制；低于 5 瓶补至 9 瓶，每次最多买 5 瓶）
        if (cfg.autoBuyMpPotion !== false && !didArb && !isPreLaunch && totalEnPot < 5 && curCop >= 300 && now - (runtime._lastEnPotBuyAt || 0) > 90000) {
          const enPotP = byId["potion-energy"];
          const mktEnPrice = (enPotP && enPotP.hasLiquidity && enPotP.price > 0) ? enPotP.price : 999;
          const fibreP = byId["mat-ch1-river-fibre"];
          const slagQty = (invList.find(x => x.id === "mat-ch2-furnace-slag") || {}).qty || 0;
          const ashQty = (invList.find(x => x.id === "mat-ch2-ash-flower") || {}).qty || 0;
          const fibreQty = (invList.find(x => x.id === "mat-ch1-river-fibre") || {}).qty || 0;
          const ch2MaxByLocalMats = Math.min(Math.floor(slagQty / 2), ashQty);
          const fibrePrice = (fibreP && fibreP.hasLiquidity && fibreP.price > 0) ? fibreP.price : 999;
          const ch2CraftUnit = ((byId["mat-ch2-furnace-slag"]?.price || 0.5) * 2) + (byId["mat-ch2-ash-flower"]?.price || 15) + fibrePrice + 15;
          const needEn = Math.min(5, 9 - totalEnPot);

          // 当第2章配方比市场便宜 ≥ 20% 且我们已有充足焦渣+烬绒花、且库存 ≥ 3 瓶不急着秒进图时：走「第2章低价配方」省 40%！
          if (ch2MaxByLocalMats >= 4 && ch2CraftUnit < mktEnPrice * 0.80 && totalEnPot >= 3 && !runtime.pendingSelfPotionCraft) {
            const wantMake = Math.min(needEn, ch2MaxByLocalMats, 10);
            if (fibreQty >= Math.min(4, wantMake)) {
              const canNow = Math.min(wantMake, fibreQty);
              runtime._lastEnPotBuyAt = now;
              runtime.pendingSelfPotionCraft = {
                outName: "蓝瓶·基础",
                qty: canNow,
                recipeValue: "brew-2-energy",
                recipeLabel: "第2章配方",
                useBound: false,
                note: `单瓶成本仅 ~${Math.round(ch2CraftUnit)} 铜，比市场 ${Math.round(mktEnPrice)} 铜省 ${Math.round(mktEnPrice - ch2CraftUnit)} 铜`,
                at: now,
              };
              log(`🧪 [P0比价→第2章自造蓝瓶] 已有焦渣/烬绒花/麻纤，预约回城用第2章配方合 蓝瓶·基础 ×${canNow}（~${Math.round(ch2CraftUnit)} 铜/瓶 vs 市场 ${Math.round(mktEnPrice)} 铜）！`);
            } else if (fibreP && fibreP.hasLiquidity && fibrePrice <= 110) {
              const buyFibre = Math.min(wantMake - fibreQty, Math.floor((curCop - 300) / (fibrePrice * 1.15)));
              if (buyFibre >= 2) {
                const estF = Math.round(fibrePrice * buyFibre * 1.15);
                runtime._lastArbAt = now;
                runtime._lastEnPotBuyAt = now;
                log(`🛒 [P0省钱造蓝瓶·买麻纤] 第2章配方合蓝瓶仅 ~${Math.round(ch2CraftUnit)} 铜（比市场 ${Math.round(mktEnPrice)} 铜便宜 40%），先买 河滩麻纤 ×${buyFibre}（现价 ${Math.round(fibrePrice)} 铜）回城自造！`);
                const okF = await executeResourceTradeDOM(ctx, "mat-ch1-river-fibre", "河滩麻纤", "buy", buyFibre);
                if (okF) {
                  runtime.marketData.tradeCount++;
                  ledger.buyCopper += estF;
                  runtime.pendingSelfPotionCraft = {
                    outName: "蓝瓶·基础",
                    qty: Math.min(ch2MaxByLocalMats, fibreQty + buyFibre),
                    recipeValue: "brew-2-energy",
                    recipeLabel: "第2章配方",
                    useBound: false,
                    note: `第2章配方低价自造`,
                    at: now,
                  };
                  log(`✅ [麻纤到账] 已预约回城用第2章配方合成 蓝瓶·基础 ×${Math.min(ch2MaxByLocalMats, fibreQty + buyFibre)}！`);
                }
                didArb = true;
              }
            }
          }

          // v2.66.1 核实工坊真实 HTML 后：brew-1-energy 需 河滩麻纤×2 + 芦露草×1 + 15铜 (~195铜)，当前市场 182 铜更便宜，按需补购封顶 210 铜（低于系统 216 铜）
          if (!didArb && !runtime.pendingSelfPotionCraft && enPotP && enPotP.hasLiquidity && enPotP.price > 0 && enPotP.price <= 210) {
            const maxAfford = Math.floor((curCop - 250) / (enPotP.price * 1.15));
            const buyEn = Math.min(needEn, maxAfford);
            if (buyEn >= 1) {
              const estCost = Math.round(enPotP.price * buyEn * 1.15);
              runtime._lastArbAt = now;
              runtime._lastEnPotBuyAt = now;
              log(`💧 [P0补蓝瓶] 当前蓝瓶总余量 ${totalEnPot} < 12（包${curEnPotQty}+栏${hudEnPotCnt} · 现价 ${Math.round(enPotP.price)} 铜），自动补购 ×${buyEn} 朝 20 瓶底仓补齐！`);
              const ok = await executeResourceTradeDOM(ctx, "potion-energy", "蓝瓶·基础", "buy", buyEn);
              if (ok) {
                runtime.marketData.tradeCount++;
                ledger.buyCopper += estCost;
                log(`✅ [蓝瓶补给到账] 蓝瓶·基础 +${buyEn}（总余量 ~${totalEnPot + buyEn} 瓶）！`);
              }
              didArb = true;
            }
          }
        }

        // ③ 血瓶·基础补给（v2.70.0 受面板「自动补红瓶」开关控制；低于 5 瓶补至 9 瓶，每次最多买 5 瓶）
        if (cfg.autoBuyHpPotion !== false && !didArb && !isPreLaunch && totalHpPot < 5 && curCop >= 250 && now - (runtime._lastHpPotBuyAt || 0) > 90000) {
          const hpPotP = byId["potion-health"];
          if (hpPotP && hpPotP.hasLiquidity && hpPotP.price > 0 && hpPotP.price <= 165) {
            const needHp = Math.min(5, 9 - totalHpPot);
            const maxAfford = Math.floor((curCop - 250) / (hpPotP.price * 1.15));
            const buyHp = Math.min(needHp, maxAfford);
            if (buyHp >= 1) {
              const estCost = Math.round(hpPotP.price * buyHp * 1.15);
              runtime._lastArbAt = now;
              runtime._lastHpPotBuyAt = now;
              log(`🧪 [P0补血瓶] 当前血瓶总余量 ${totalHpPot} < 12（包${curHpPotQty}+栏${hudHpPotCnt} · 现价 ${Math.round(hpPotP.price)} 铜），自动补购 ×${buyHp} 朝 20 瓶底仓补齐！`);
              const ok = await executeResourceTradeDOM(ctx, "potion-health", "血瓶·基础", "buy", buyHp);
              if (ok) {
                runtime.marketData.tradeCount++;
                ledger.buyCopper += estCost;
                log(`✅ [血瓶补给到账] 血瓶·基础 +${buyHp}（总余量 ~${totalHpPot + buyHp} 瓶）！`);
              }
              didArb = true;
            }
          }
        }

        // 策略 0-A2（v2.82.0 极简无枷锁策略 · 真地板低吸潜伏 + ≥3×真实成本25秒快卖落袋90% + 65%直冲锁金币/35%滚投真地板）：
        const AMBUSH_CATALOG = [
          // 赛道 A：跨章顶级战术炼金卡脖子料（只收真地板 maxBuyPrice；涨到 ≥3×真实均成本且池铜≥3000 立刻快卖落袋90%，绝不死扛坐过山车！）
          { id: "alk-fine-3", name: "雪蚕凝胶", maxBuyPrice: 6, lpMaxPrice: 28, budgetCop: 2000, minSellPrice: 10, defaultCost: 3, tag: "Ch3灯芯×2/封印×2" },
          { id: "alk-fine-2", name: "赤蜥脂", maxBuyPrice: 3.5, lpMaxPrice: 12, budgetCop: 1600, minSellPrice: 10, defaultCost: 2, tag: "Ch2灰烬护炉" },
          { id: "alk-common-4", name: "风絮粉", maxBuyPrice: 2.5, lpMaxPrice: 6, budgetCop: 1500, minSellPrice: 8, defaultCost: 1.5, tag: "Ch4灯芯×3/封印×3" },
          { id: "alk-fine-5", name: "幽蛛黏液", maxBuyPrice: 4.5, lpMaxPrice: 10, budgetCop: 1500, minSellPrice: 12, defaultCost: 3, tag: "Ch5灯芯/封印" },
          { id: "alk-essence-5", name: "月影汞", maxBuyPrice: 8, lpMaxPrice: 0, budgetCop: 1200, minSellPrice: 18, defaultCost: 10, tag: "Ch5灯芯/封印" },
          { id: "alk-fine-4", name: "轻羽树胶", maxBuyPrice: 3, lpMaxPrice: 6, budgetCop: 1000, minSellPrice: 10, defaultCost: 2.5, tag: "Ch4战术辅剂" },
          { id: "alk-common-5", name: "夜莲屑", maxBuyPrice: 3, lpMaxPrice: 5, budgetCop: 1000, minSellPrice: 9, defaultCost: 2.5, tag: "Ch5灯芯/封印" },
          { id: "alk-essence-3", name: "霜盐晶", maxBuyPrice: 4, lpMaxPrice: 8, budgetCop: 1000, minSellPrice: 12, defaultCost: 3.5, tag: "Ch3炼金精粹" },
          { id: "alk-essence-4", name: "岚息萃", maxBuyPrice: 3, lpMaxPrice: 6, budgetCop: 900, minSellPrice: 9, defaultCost: 2, tag: "Ch4炼金精粹" },
          { id: "alk-common-3", name: "霜蕨屑", maxBuyPrice: 2, lpMaxPrice: 0, budgetCop: 700, minSellPrice: 6, defaultCost: 1, tag: "Ch3炼金基础" },
          // 赛道 B：高阶药水草药（紧跟 烬绒花 / 雪绒苔 的第4~5章下一棒）
          { id: "mat-ch4-wind-leaf", name: "回风叶", maxBuyPrice: 3, lpMaxPrice: 8, budgetCop: 1000, minSellPrice: 12, defaultCost: 3.5, tag: "Ch4高阶药草" },
          { id: "mat-ch5-moon-mushroom", name: "月魄蕈", maxBuyPrice: 4, lpMaxPrice: 10, budgetCop: 1000, minSellPrice: 12, defaultCost: 4.5, tag: "Ch5高阶药草" },
        ];
        const AMBUSH_BY_ID = Object.fromEntries(AMBUSH_CATALOG.map(x => [x.id, x]));
        // 跨3神器精粹（赤硫精）：自产零成本，涨到 ≥35 铜且池铜≥3000 同样快卖落袋90%！
        const AMBUSH_HOLD_ONLY = {
          "alk-essence-2": { id: "alk-essence-2", name: "赤硫精", minSellPrice: 35, defaultCost: 10, tag: "Ch2跨3神器精粹" },
        };

        // 0-A2-0 v2.82.3 订单簿高价买单直吃引擎（专吃「无AMM池但有高价买一」如 炉心残核 bid=2000，或「买一远高于池价」如 潮汐露 bid=100 vs 池价57！聚合路由自动吃挂单零滑点！）
        if (!didArb && !isPreLaunch && now - (runtime._lastOrderBidSellAt || 0) > 20000) {
          const BID_SKIP = new Set(["gold", "circuit-energy", "fatigue-reset", "potion-health", "potion-energy", "potion-health-40", "potion-energy-40"]);
          const bidCands = [];
          for (const it of invList) {
            if (!it || it.qty <= 0 || BID_SKIP.has(it.id)) continue;
            const p = byId[it.id];
            if (!p || !p.hasOrderLiquidity || Number(p.bestBid || 0) < 80) continue;
            if (now - (runtime._arbCooldowns["bidsell:" + it.id] || 0) < 600000) continue;
            const isAmb = !!(AMBUSH_BY_ID[it.id] || AMBUSH_HOLD_ONLY[it.id]);
            if (isAmb) {
              const sp = Number((cfg.s1AmbushSpent && cfg.s1AmbushSpent[it.id]) || 0);
              const dr = (cfg.s1AmbushDrip && cfg.s1AmbushDrip[it.id]) || null;
              const avgC = sp > 0 ? (sp / Math.max(1, it.qty + Number((dr && dr.totalSold) || 0))) : 5;
              if (p.bestBid < Math.max(15, avgC * 3.0)) continue;
            }
            const noPoolHighBid = !p.hasLiquidity && p.bestBid >= 150;
            const premiumBid = p.hasLiquidity && p.price > 0 && p.bestBid >= p.price * 1.35 && p.bestBid >= 80;
            if (!noPoolHighBid && !premiumBid) continue;
            // 高价孤品每次先卖 1 个避免超过买一挂单量导致失败，成交后 20s 顺势吃第 2 个！
            const sellQty = p.bestBid >= 500 ? 1 : Math.min(it.qty, 4);
            const estGross = Math.round(p.bestBid * sellQty * 0.95);
            if (estGross >= 200) {
              bidCands.push({ id: it.id, name: p.name || it.name, qty: it.qty, sellQty, bid: p.bestBid, poolPrice: p.price, estGross, noPoolHighBid });
            }
          }
          bidCands.sort((a, b) => b.estGross - a.estGross);
          const bc = bidCands[0];
          if (bc) {
            runtime._lastArbAt = now;
            runtime._lastOrderBidSellAt = now;
            log(`💎 [吃高价买单] ${bc.name} 订单簿买一 ${bc.bid} 铜（${bc.noPoolHighBid ? "无AMM池·有真实高价买单" : `高于池价 ${Math.round(bc.poolPrice)} 铜`}），通过聚合路由卖出 ×${bc.sellQty}/${bc.qty}（预计实得 +${bc.estGross} 铜）！`);
            const ok = await executeResourceTradeDOM(ctx, bc.id, bc.name, "sell", bc.sellQty);
            if (ok) {
              runtime.marketData.tradeCount++;
              ledger.sellCopper += bc.estGross;
              ledger.arbProfit += bc.estGross;
              triggerBeep("高价买单落袋");
              log(`✅ [高价买单落袋] ${bc.name} ×${bc.sellQty} 已吃买单变现约 +${bc.estGross} 铜！`);
            } else {
              runtime._arbCooldowns["bidsell:" + bc.id] = now;
              log(`ℹ [高价买单未成交] ${bc.name}（可能买单量不足或需PASS），10 分钟后再试`);
            }
            didArb = true;
          }
        }

        // 0-A2-1 v2.82.0 无枷锁动态成本倍数快卖引擎（取消虚高死线/取消15分钟傻等/取消50%死扛陪葬！）：
        //  - 自动按真实已投入成本算出均价 avgCost = spent / (持仓 + 已卖)；
        //  - 只要 现价 ≥ max(minSellPrice, avgCost × 3.0) 且池铜 ≥ 3,000，立刻每 25 秒快卖 ≤15% 池量，连卖把 90% 筹码全落袋（≥6× 清到 0），最多留 10% 零成本彩票！
        //  - 利润分配：65% 留现钞火速换真「金币」，35% 注入 cfg.s1AmbushProfitPool 继续低吸真地板潜伏料！
        if (!cfg.s1AmbushDrip || typeof cfg.s1AmbushDrip !== "object") cfg.s1AmbushDrip = {};
        if (!cfg.s1AmbushSpent || typeof cfg.s1AmbushSpent !== "object") cfg.s1AmbushSpent = {};
        if (typeof cfg.s1AmbushProfitPool !== "number" || !Number.isFinite(cfg.s1AmbushProfitPool)) cfg.s1AmbushProfitPool = 0;
        if (typeof cfg.s1AmbushReinvested !== "number" || !Number.isFinite(cfg.s1AmbushReinvested)) cfg.s1AmbushReinvested = 0;

        const allTrackedAmbush = [...AMBUSH_CATALOG, ...Object.values(AMBUSH_HOLD_ONLY)];
        if (!didArb && !isPreLaunch && now - (runtime._lastSellHoldAt || 0) > 10000) {
          for (const meta of allTrackedAmbush) {
            const held = invList.find(x => x.id === meta.id);
            const p = byId[meta.id];
            if (!held || held.qty <= 0 || !p || !p.hasLiquidity) continue;
            const resCop = Number(p.resCopper || 0);
            const resQ = Number(p.resQty || 0);
            if (resQ <= 0 || resCop < 1500) continue;

            const dripRec = cfg.s1AmbushDrip[meta.id] || { peakQty: held.qty, lastSellAt: 0, lastSellPrice: 0, totalSold: 0, totalCopper: 0 };
            if (held.qty > (dripRec.peakQty || 0)) dripRec.peakQty = held.qty;
            const lastAt = Math.max(dripRec.lastSellAt || 0, runtime._arbCooldowns["ambush_tp:" + meta.id] || 0);
            if (now - lastAt < 25000) continue; // 25秒极速短冷却，不再傻等15分钟被别人砸穿！

            const spent = Number(cfg.s1AmbushSpent[meta.id] || 0);
            const totKnownQty = held.qty + Number(dripRec.totalSold || 0);
            const avgCost = (spent > 0 && totKnownQty > 0) ? (spent / totKnownQty) : Number(meta.defaultCost || 4);
            const triggerPrice = Math.max(Number(meta.minSellPrice || 10), avgCost * 3.0);
            if (p.price < triggerPrice) continue;

            const multNow = p.price / Math.max(0.1, avgCost);
            // 只留 10% 零成本彩票（涨到 ≥6× 直接 100% 清完落袋！绝不硬留 50% 陪葬！）
            const moonKeep = multNow >= 6.0 ? 0 : Math.floor((dripRec.peakQty || held.qty) * 0.10);
            const sellable = Math.max(0, held.qty - moonKeep);
            if (sellable <= 0) continue;

            // 单笔 ≤15% 池量防过度滑点，25秒一笔连续快清！
            const batchCap = Math.max(1, Math.floor(resQ * 0.15));
            const sellQty = Math.min(sellable, batchCap);
            const poolOutGross = (resCop * sellQty) / (resQ + sellQty);
            const estGross = Math.round(0.90 * poolOutGross);
            if (sellQty < 1 || estGross < 150) continue;

            runtime._lastArbAt = now;
            runtime._lastSellHoldAt = now;
            log(`🚀 [≥3×快卖落袋] ${meta.name}(均本 ${avgCost.toFixed(1)} → 现价 ${p.price.toFixed(1)} 铜 = ${multNow.toFixed(1)}×！池铜 ${Math.round(resCop)})，防滑点快卖 ×${sellQty}/${held.qty}（预计实得 +${estGross} 铜）！`);
            const ok = await executeResourceTradeDOM(ctx, meta.id, meta.name, "sell", sellQty);
            if (ok) {
              runtime.marketData.tradeCount++;
              ledger.sellCopper += estGross;
              ledger.arbProfit += estGross;
              const reinvestAdd = Math.round(estGross * 0.35);
              cfg.s1AmbushProfitPool = Math.round((cfg.s1AmbushProfitPool || 0) + reinvestAdd);
              dripRec.lastSellAt = now;
              dripRec.lastSellPrice = Math.round(p.price * 10) / 10;
              dripRec.totalSold = (dripRec.totalSold || 0) + sellQty;
              dripRec.totalCopper = (dripRec.totalCopper || 0) + estGross;
              cfg.s1AmbushDrip[meta.id] = dripRec;
              saveConfig();
              triggerBeep("潜伏3倍快卖落袋");
              log(`✅ [快卖落袋→锁金币] ${meta.name} ×${sellQty} 实得 +${estGross} 铜（65%直奔换金币 · 35%=+${reinvestAdd}铜入地板复投池；该标累计收回 +${dripRec.totalCopper} 铜，剩 ${held.qty - sellQty} 个）！`);
            } else {
              runtime._arbCooldowns["ambush_tp:" + meta.id] = now;
            }
            didArb = true;
            break;
          }
        }

        // 0-A2-2 常规暴涨持仓高抛（严格跳过全部埋伏/锁仓名单，绝不把未来十倍料在 20 铜提前贱卖！）
        if (!didArb && !isPreLaunch && now - (runtime._lastSellHoldAt || 0) > 15000) {
          const PROTECTED_IDS = new Set(["gold", "circuit-energy", "fatigue-reset", "potion-health", "potion-energy", "potion-health-40", "potion-energy-40"]);
          for (const id of Object.keys(AMBUSH_BY_ID)) PROTECTED_IDS.add(id);
          for (const id of Object.keys(AMBUSH_HOLD_ONLY)) PROTECTED_IDS.add(id);
          const hasHotPotionCraft = arbList.some(a => a.kind === "CRAFT" && a.spreadPct >= 35);
          if (hasHotPotionCraft) {
            PROTECTED_IDS.add("mat-ch1-river-fibre");
            PROTECTED_IDS.add("mat-ch1-reed-herb");
          }
          const calcSellHoldQty = (a) => {
            const held = invList.find(x => x.id === a.id);
            const qty = held ? held.qty : 0;
            // v2.82.1 低单价大批量暴涨品（如澄明溶媒 +363% ×205）不再卡 20 件上限，按池深防滑点直接变现！
            const keepQty = (a.sellPrice >= 300 && a.spreadPct >= 150) ? 0 : (a.sellPrice >= 200 ? 1 : ((a.sellPrice >= 60 || (a.sellPrice >= 35 && a.spreadPct >= 200)) ? 2 : (a.sellPrice >= 10 ? 5 : 15)));
            const surplus = Math.max(0, qty - keepQty);
            if (surplus <= 0) return { qty, sellQty: 0 };
            const p = byId[a.id];
            const resQ = (p && p.resQty) ? Number(p.resQty) : 0;
            const batchCap = a.sellPrice >= 150 ? 6 : (a.sellPrice < 10 ? Math.max(40, Math.floor(resQ * 0.12)) : 20);
            const ratio = a.sellPrice >= 150 ? 0.65 : (a.sellPrice < 10 ? 0.85 : 0.60);
            const sellQty = Math.min(batchCap, surplus, Math.max(1, Math.ceil(surplus * ratio)));
            return { qty, sellQty };
          };
          const sellHoldCand = arbList.find(a => {
            if (a.kind !== "SELL_HOLD" || PROTECTED_IDS.has(a.id)) return false;
            const p = byId[a.id];
            if (!p || !p.hasLiquidity || Number(p.resCopper || 0) < 1200) return false;
            const minSpread = a.sellPrice >= 50 ? 50 : (a.sellPrice < 10 ? 150 : 80);
            if (a.spreadPct < minSpread || a.sellPrice < 1.5) return false;
            if (now - (runtime._arbCooldowns["sh:" + a.id] || 0) < 45000) return false;
            const { sellQty } = calcSellHoldQty(a);
            const minQty = (a.sellPrice >= 35 && a.spreadPct >= 200) || a.sellPrice >= 60 ? 1 : 2;
            const minGross = a.spreadPct >= 200 ? 140 : 180;
            return sellQty >= minQty && (sellQty * a.sellPrice * 0.90) >= minGross;
          });
          if (sellHoldCand) {
            const { qty: heldQty, sellQty } = calcSellHoldQty(sellHoldCand);
            runtime._lastArbAt = now;
            runtime._lastSellHoldAt = now;
            log(`💰 [暴涨高抛变现] ${sellHoldCand.name} 24h暴涨 +${sellHoldCand.spreadPct}%（现价 ${Math.round(sellHoldCand.sellPrice)} 铜，库存 ${heldQty}），自动高抛 ×${sellQty} 落袋换钱！`);
            const ok = await executeResourceTradeDOM(ctx, sellHoldCand.id, sellHoldCand.name, "sell", sellQty);
            if (ok) {
              runtime.marketData.tradeCount++;
              const gross = Math.round(sellHoldCand.sellPrice * sellQty * 0.90);
              ledger.sellCopper += gross;
              ledger.arbProfit += gross;
              log(`✅ [暴涨高抛成功] ${sellHoldCand.name} ×${sellQty} 已高价变现约 +${gross} 铜！`);
            } else {
              runtime._arbCooldowns["sh:" + sellHoldCand.id] = now;
            }
            didArb = true;
          }
        }

        // 0-A2-3 v2.82.4 缺铜断电变现救场（仅在连 1 点能量都买不起时触发！严禁亏本割肉潜伏仓，只卖非潜伏副本掉落/已盈利仓！）
        const curGoldRescue = Number(runtime.marketData.goldBalance || 0);
        const enRescueNeed = Math.max(450, Math.round(enPrice * 1.15) + 120);
        const realEnQuick = Number(((invList.find(x => x.id === "circuit-energy") || {}).qty) ?? ((runtime.snap && runtime.snap.energy) || 0));
        if (!didArb && !isPreLaunch && realEnQuick < 2 && curCop < enRescueNeed && curGoldRescue < 0.02 && now - (runtime._lastRescueSellAt || 0) > 35000) {
          const RESCUE_SKIP = new Set(["gold", "circuit-energy", "fatigue-reset", "potion-health", "potion-energy", "potion-health-40", "potion-energy-40"]);
          const rescueCands = [];
          for (const it of invList) {
            if (!it || it.qty <= 0 || RESCUE_SKIP.has(it.id)) continue;
            const p = byId[it.id];
            if (!p || !p.hasLiquidity || p.price <= 0 || Number(p.resCopper || 0) < 1500 || Number(p.resQty || 0) <= 0) continue;
            if (now - (runtime._arbCooldowns["rescue:" + it.id] || 0) < 120000) continue;
            const isAmb = !!(AMBUSH_BY_ID[it.id] || AMBUSH_HOLD_ONLY[it.id]);
            const spent = Number((cfg.s1AmbushSpent && cfg.s1AmbushSpent[it.id]) || 0);
            const dr = (cfg.s1AmbushDrip && cfg.s1AmbushDrip[it.id]) || null;
            const avgC = (isAmb && spent > 0) ? (spent / Math.max(1, it.qty + Number((dr && dr.totalSold) || 0))) : 0;
            const inProfit = !isAmb || (avgC > 0 && p.price >= avgC * 1.5);
            // 严禁亏本割肉还没涨起来的潜伏仓！
            if (isAmb && !inProfit) continue;
            const prio = !isAmb ? 0 : 1;
            const needCop = Math.max(300, enRescueNeed - curCop + 150);
            const maxByPool = Math.max(1, Math.floor(p.resQty * 0.15));
            const wantQty = Math.ceil(needCop / Math.max(0.5, p.price * 0.85));
            const sellQty = Math.min(it.qty, maxByPool, wantQty);
            const estGross = Math.round(0.90 * p.resCopper * sellQty / (p.resQty + sellQty));
            const minGrossRescue = prio === 0 ? 65 : 150;
            if (sellQty >= 1 && estGross >= minGrossRescue) {
              rescueCands.push({ id: it.id, name: p.name || it.name, prio, estGross, sellQty, qty: it.qty, price: p.price });
            }
          }
          rescueCands.sort((a, b) => (a.prio - b.prio) || (b.estGross - a.estGross));
          const rc = rescueCands[0];
          if (rc) {
            runtime._lastArbAt = now;
            runtime._lastRescueSellAt = now;
            runtime._arbCooldowns["rescue:" + rc.id] = now;
            log(`🆘 [缺铜断电变现救场] 能量 ${realEnQuick}、铜钱 ${curCop} < 续电所需 ${enRescueNeed}，自动卖出高流动库存「${rc.name}」×${rc.sellQty}/${rc.qty}（现价 ${rc.price.toFixed(2)} 铜，实得约 +${rc.estGross} 铜）续电恢复运转！`);
            const ok = await executeResourceTradeDOM(ctx, rc.id, rc.name, "sell", rc.sellQty);
            if (ok) {
              runtime.marketData.tradeCount++;
              ledger.sellCopper += rc.estGross;
              log(`✅ [变现救场成功] ${rc.name} ×${rc.sellQty} 已换回约 +${rc.estGross} 铜，马上自动补电路能量！`);
            }
            didArb = true;
          }
        }

        // 策略 0-EN & 0-B（v2.63.0 防能量宏观调控强制砸盘 · 轻仓刚需 + 逢高减仓 + 全力锁金币！）：
        //  - 2 天后系统将开启能量宏观调控砸盘：立即停止囤能量(600/72/120)与接飞刀抄底！
        //  - 刷本刚需极简底仓：只保 12 → 20 点（够连刷 6~10 局不断电），跌破 12 才补到 20；
        //  - 抢跑避险减仓：持仓 > 22 且能量反抽 ≥ 290 铜（或 ≥ 350 铜加速），分批把超出 20 点的多余能量高抛变现；
        //  - 全部超额铜钱利润（含减仓款、工坊蓝瓶套利、高抛材料款）在留足 1,800 铜周转与血蓝瓶底仓后，100% 优先锁硬通货「金币」！
        const enInvItem = invList.find(x => x.id === "circuit-energy");
        const realEnergy = (enInvItem && Number.isFinite(enInvItem.qty))
          ? enInvItem.qty
          : (runtime.snap && runtime.snap.energy != null ? Number(runtime.snap.energy) : 0);
        const enMacroDumpGuard = true; // 系统即将宏观调控砸盘：全局锁死轻仓模式，绝不囤能量接飞刀！
        const enFloor = enMacroDumpGuard ? 20 : Math.max(40, Number(cfg.energyFloor || 60));
        const in7dNoCap = now < S1_ENERGY_NOCAP_END_MS;
        const enTarget = enMacroDumpGuard ? 20 : (in7dNoCap ? Math.max(enFloor, Number(cfg.energyHoardTarget || 600)) : Math.max(enFloor, 200));
        if (!cfg.s1AmbushSpent || typeof cfg.s1AmbushSpent !== "object") cfg.s1AmbushSpent = {};
        const totalAmbushSpent = Object.values(cfg.s1AmbushSpent).reduce((a, b) => a + Number(b || 0), 0);
        const totalAmbushCap = AMBUSH_CATALOG.reduce((a, x) => a + x.budgetCop, 0);
        const profitPoolNow = Math.max(0, Number(cfg.s1AmbushProfitPool || 0));
        // v2.82.0 彻底砍掉虚高 6,200 铜锁金枷锁：只留 1,200 铜周转（+最多600铜复投弹药），多出来的钱一够 0.02 金立刻秒换真金币！
        const lockKeepCop = 1200 + Math.min(600, profitPoolNow);
        const minGoldUnitCost = goldPrice > 0 ? Math.ceil(goldPrice * 0.02 * 1.13) : Infinity;

        // 维护金/能比价滚动中枢（每 60 秒采样 1 次，最多保留 120 个点 ≈ 近 2 小时）
        const enPerGold = (goldPrice > 0 && enPrice > 0) ? (goldPrice / enPrice) : 360;
        if (!Array.isArray(cfg.s1EnGoldRatioHist)) cfg.s1EnGoldRatioHist = [];
        if (goldPrice > 0 && enPrice > 0 && now - (runtime._lastRatioSampleAt || 0) >= 60000) {
          runtime._lastRatioSampleAt = now;
          cfg.s1EnGoldRatioHist.push(Math.round(enPerGold));
          if (cfg.s1EnGoldRatioHist.length > 120) cfg.s1EnGoldRatioHist = cfg.s1EnGoldRatioHist.slice(-120);
          saveConfig();
        }
        const ratioHist = cfg.s1EnGoldRatioHist;
        const avgRatio = ratioHist.length >= 3
          ? Math.round(ratioHist.reduce((a, b) => a + b, 0) / ratioHist.length)
          : 360;
        const gChg = Number((byId["gold"] && byId["gold"].change24h) || 0);
        const eChg = Number((byId["circuit-energy"] && byId["circuit-energy"].change24h) || 0);
        const scoreHist = Math.max(-35, Math.min(35, ((enPerGold - avgRatio) / Math.max(1, avgRatio)) * 120));
        const scoreAnchor = Math.max(-30, Math.min(30, ((enPerGold - 360) / 360) * 100));
        const score24h = Math.max(-20, Math.min(20, (gChg - eChg) * 0.25));
        const scoreWindow = (in7dNoCap && realEnergy < enTarget) ? 8 : 0;
        const energyValueScore = Math.round(scoreHist + scoreAnchor + score24h + scoreWindow);
        const effEnTarget = enTarget;
        const preferEnergy = false; // v2.63.0 宏观调控防砸盘期：所有超额利润一律锁「金币」，绝不囤电路能量！

        // 记录比价状态供控制台/排障查看
        runtime.marketData.goldVsEnergy = {
          enPerGold: Math.round(enPerGold),
          avgRatio,
          score: energyValueScore,
          pick: realEnergy < 12 ? "energy_floor" : "gold",
          realEnergy,
          enTarget: effEnTarget,
        };

        const enFloorMax = goldPrice > 0 ? Math.max(350, Math.min(800, Math.round(goldPrice * 0.006))) : 450;
        // v2.82.0 彻底停止囤能量！通宵经商模式 0 买能量；正常刷本只有 <2 点才现买 2 点，绝不再吸干现金！
        const enFloorTrigger = 2;
        const enFloorTopUp = 4;
        const enFloorKeepCop = 300;
        const isActivelyGrinding = !!(runtime.running && !runtime.afkMerchantMode);
        const canBuyEnFloor = !!(isActivelyGrinding && enPrice > 0 && enPrice <= enFloorMax && realEnergy < enFloorTrigger && curCop >= enFloorKeepCop + enPrice * 1.15 && now - (runtime._lastEnergyPlanAt || 0) > 25000);
        const canHoardEnNow = false;
        const potReadyForGold = (cfg.autoBuyMpPotion === false || totalEnPot >= 8) && (cfg.autoBuyHpPotion === false || totalHpPot >= 8);
        // 拆掉 realEnergy >= 12 死枷锁：只要能量够刷(≥2)或通宵经商模式，钱一够 0.02 金立刻换真金币！
        const canLockGoldNow = !!(goldPrice > 0 && (realEnergy >= 2 || runtime.afkMerchantMode) && potReadyForGold && curCop >= lockKeepCop + minGoldUnitCost && now >= (runtime._lastGoldLockAt || 0) && now - (runtime._lastGoldLockAt || 0) > 35000);

        // ① 绝对按需买能量（仅刷本且跌破 2 点才现买 2 点，绝不囤货！）
        if (!didArb && !isPreLaunch && canBuyEnFloor) {
          const needFloor = enFloorTopUp - realEnergy;
          const buyQty = Math.min(2, needFloor, Math.floor((curCop - enFloorKeepCop) / (enPrice * 1.15)));
          if (buyQty >= 1) {
            runtime._lastArbAt = now;
            runtime._lastEnergyPlanAt = now;
            log(`⚡ [按需现买能量] 当前能量 ${realEnergy} < ${enFloorTrigger}，现价 ${Math.round(enPrice)} 铜，仅按需现买 ×${buyQty}（绝不囤货，利润留换金币）！`);
            const ok = await executeResourceTradeDOM(ctx, "circuit-energy", "电路能量", "buy", buyQty);
            if (ok) {
              runtime.marketData.tradeCount++;
              ledger.buyCopper += Math.round(enPrice * buyQty * 1.10);
              ledger.boughtEnergy += buyQty;
              log(`✅ [按需能量到账] 电路能量 +${buyQty}（余额 ~${realEnergy + buyQty}）！`);
            }
            didArb = true;
          }
        }

        // ② 抢跑避险减仓：砸盘前趁能量反抽 ≥ 290 铜，把超出 20 点刚需底仓的多余能量分批变现转锁「金币」！
        const enSafeKeep = 20;
        if (!didArb && !isPreLaunch && realEnergy > enSafeKeep + 2 && enPrice >= 290 && now - (runtime._lastEnergySwingSellAt || 0) > 90000) {
          const maxBatch = enPrice >= 350 ? 12 : 8;
          const sellQty = Math.min(maxBatch, realEnergy - enSafeKeep);
          if (sellQty >= 1) {
            runtime._lastArbAt = now;
            runtime._lastEnergySwingSellAt = now;
            runtime._lastEnergyPlanAt = now + 180000;
            log(`🛡🚀 [防能量砸盘·逢高减仓] 能量现价 ${Math.round(enPrice)} 铜（≥290），抢在系统调控砸盘前卖出超额 ×${sellQty}（硬留 ${enSafeKeep} 点刷本不断电），变现回笼转锁金币！`);
            const ok = await executeResourceTradeDOM(ctx, "circuit-energy", "电路能量", "sell", sellQty);
            if (ok) {
              runtime.marketData.tradeCount++;
              const gross = Math.round(enPrice * sellQty * 0.90);
              ledger.sellCopper += gross;
              triggerBeep("能量避险减仓落袋");
              log(`✅ [避险减仓落袋] 电路能量 ×${sellQty} 变现约 +${gross} 铜（剩余 ~${realEnergy - sellQty} 点），准备转锁硬通货金币！`);
            }
            didArb = true;
          }
        }

        // ③ 利润全力锁硬通货「金币」（留 1,800 铜买药/周转，其余超额铜钱全部锁金币避险！）
        if (!didArb && !isPreLaunch && canLockGoldNow) {
          const excess = curCop - lockKeepCop;
          const buyGoldAmt = Math.min(0.30, Math.floor((excess / (goldPrice * 1.15)) * 100) / 100);
          if (buyGoldAmt >= 0.02) {
            runtime._lastArbAt = now;
            runtime._lastGoldLockAt = now;
            log(`🏆 [防砸盘·全力锁金币] 血蓝瓶与能量底仓已稳，金价 ${Math.round(goldPrice)} 铜，立即将超额铜钱换购「金币」×${buyGoldAmt} 锁定利润！`);
            const ok = await executeResourceTradeDOM(ctx, "gold", "金币", "buy", buyGoldAmt);
            if (ok) {
              runtime.marketData.tradeCount++;
              ledger.buyCopper += Math.round(goldPrice * buyGoldAmt * 1.10);
              cfg.s1LockedGold = Math.round(((cfg.s1LockedGold || 0) + buyGoldAmt) * 1000) / 1000;
              saveConfig();
              triggerBeep("利润锁金成功");
              log(`✅ [S1利润锁金成功] 已把利润换回「金币」×${buyGoldAmt}（累计锁金 ${cfg.s1LockedGold} 金）！`);
            }
            didArb = true;
          }
        }

        // 策略 0-AMBUSH（v2.80.0 双电源滚动潜伏引擎：本金通道 + 卖高利润复投通道「以涨养潜」）：
        //  - 电源 A（本金通道）：流动金币 ≥ 0.08 或铜钱 ≥ 3,500 且未达初始总配额；
        //  - 电源 B（卖高复投通道）：从已暴涨标的卖出的 60% 利润进入 cfg.s1AmbushProfitPool，不受低金限制，专款滚投其余地板潜伏货（单标上限弹性放宽至 2.5×）！
        //  - 严守双底线：永远留足 ≥ 850 铜保底能量，单笔 ≤ 12% 池量防滑点、同标 5 分钟冷却、绝不追高超 maxBuyPrice！
        const goldBalForAmbush = Number(runtime.marketData.goldBalance ?? 0);
        const ambushHarvestTotal = Object.values(cfg.s1AmbushDrip || {}).reduce((a, r) => a + Number((r && r.totalCopper) || 0), 0);
        const useProfitPool = profitPoolNow >= 30 && curCop >= 980;
        const useBaseBudget = ((goldBalForAmbush >= 0.08) || (curCop >= 3500)) && totalAmbushSpent < totalAmbushCap && curCop >= 900;
        const ambushCashReady = useProfitPool || useBaseBudget;
        runtime.marketData.ambushSummary = {
          spent: Math.round(totalAmbushSpent),
          cap: totalAmbushCap,
          targets: AMBUSH_CATALOG.length,
          pausedLowGold: !ambushCashReady,
          harvestTotal: Math.round(ambushHarvestTotal),
          profitPool: Math.round(profitPoolNow),
          reinvested: Math.round(cfg.s1AmbushReinvested || 0),
        };
        if (!didArb && !isPreLaunch && !isFinal5h && ambushCashReady && (realEnergy >= 2 || runtime.afkMerchantMode || curCop >= 1800) && now - (runtime._lastAmbushBuyAt || 0) > 15000) {
          // 优先买已投入占比最低、单价最便宜的真地板潜伏标的（均衡滚雪球吸筹）
          const ambushCands = [];
          const keepFloor = 1000;
          const spendableCop = useProfitPool ? Math.min(profitPoolNow, Math.max(0, curCop - keepFloor)) : Math.max(0, curCop - keepFloor);
          for (const item of AMBUSH_CATALOG) {
            const p = byId[item.id];
            if (!p || !p.hasLiquidity || p.price <= 0 || p.price > item.maxBuyPrice) continue;
            const spent = Number(cfg.s1AmbushSpent[item.id] || 0);
            const effBudget = useProfitPool ? Math.round(item.budgetCop * 2.5) : item.budgetCop;
            const remain = effBudget - spent;
            if (remain < 8) continue;
            if (now - (runtime._arbCooldowns["amb:" + item.id] || 0) < 300000) continue;
            const resCapQty = p.resQty > 0 ? Math.floor(p.resQty * 0.12) : 60;
            const batchCop = Math.min(100, remain, spendableCop);
            const qty = Math.min(resCapQty, Math.floor(batchCop / (p.price * 1.12)));
            const estCost = Math.round(qty * p.price * 1.12);
            if (qty >= 1 && estCost >= 5) {
              ambushCands.push({ item, p, spent, effBudget, pct: spent / Math.max(1, item.budgetCop), qty, estCost });
            }
          }
          ambushCands.sort((a, b) => (a.pct - b.pct) || (a.p.price - b.p.price));
          const pick = ambushCands[0];
          if (pick) {
            runtime._lastArbAt = now;
            runtime._lastAmbushBuyAt = now;
            runtime._arbCooldowns["amb:" + pick.item.id] = now;
            const srcTag = useProfitPool ? `卖高利润滚动复投[弹药 ${Math.round(profitPoolNow)} 铜]` : `初始潜伏配额`;
            log(`🎯 [地板潜伏慢吸·${srcTag}] ${pick.item.name}(${pick.item.tag}) 现价 ${pick.p.price.toFixed(2)} 铜（≤${pick.item.maxBuyPrice}铜地板），防滑点(≤12%池深)吸筹 ×${pick.qty}（约 ${pick.estCost} 铜 · 已投 ${Math.round(pick.spent)}/${pick.effBudget} 铜）！`);
            const ok = await executeResourceTradeDOM(ctx, pick.item.id, pick.item.name, "buy", pick.qty);
            if (ok) {
              runtime.marketData.tradeCount++;
              ledger.buyCopper += pick.estCost;
              cfg.s1AmbushSpent[pick.item.id] = Math.round((pick.spent + pick.estCost) * 10) / 10;
              if (useProfitPool) {
                cfg.s1AmbushProfitPool = Math.max(0, Math.round((cfg.s1AmbushProfitPool || 0) - pick.estCost));
                cfg.s1AmbushReinvested = Math.round((cfg.s1AmbushReinvested || 0) + pick.estCost);
              }
              saveConfig();
              log(`✅ [地板潜伏成交] ${pick.item.name} ×${pick.qty} 入库锁仓（目标 ≥3×均本自动快卖落袋${useProfitPool ? ` · 剩余复投弹药 ${cfg.s1AmbushProfitPool} 铜` : ""}）！`);
            } else {
              log(`ℹ [地板潜伏未确认] ${pick.item.name} 本轮跳过，5 分钟后再试`);
            }
            didArb = true;
          }
        }

        // 策略 0-LP-FARM（v2.81.0 机制 3 · 低位高换手池自动小仓加 LP 吃 5% 双向手续费 + 高位 2.8× 自动撤池止盈）：
        //  - 护栏 1（防接盘）：只在低价位 (price <= lpMaxPrice) 且高换手 (turnover/resCopper >= 1.5, turnover >= 2200) 的自有潜伏大仓池小比例加 LP；
        //  - 护栏 2（保本金与大仓）：最多同时做市 2 个池、总 LP 铜钱上限 900 铜、单池最多只动用 ≤20% 现货筹码，且加池后硬留 ≥950 铜保底能量；
        //  - 护栏 3（高位自动撤池落袋）：一旦池价涨到加池均价 ≥2.8×（或触及 0.9×tpPrice 尖峰），立刻 100% 撤池锁定无痛变现的铜钱 + 5% 过路费，60% 净利回流复投池！
        if (!cfg.s1LpLedger || typeof cfg.s1LpLedger !== "object") cfg.s1LpLedger = {};
        const activeLpPools = Object.values(byId).filter(p => p && p.myShares > 0);
        const totalLpCopper = activeLpPools.reduce((a, p) => a + Number(p.myLpCopper || 0), 0);
        const totalLpVal = activeLpPools.reduce((a, p) => a + Number(p.myLpVal || 0), 0);
        runtime.marketData.lpPositions = activeLpPools.map(p => ({
          id: p.id, name: p.name, price: Math.round(p.price * 100) / 100,
          sharePct: p.lpSharePct, copper: p.myLpCopper, qty: p.myLpQty, val: p.myLpVal,
          entryPrice: Number((cfg.s1LpLedger[p.id] && cfg.s1LpLedger[p.id].entryPrice) || 0),
        }));
        if (runtime.marketData.ambushSummary) {
          runtime.marketData.ambushSummary.lpCount = activeLpPools.length;
          runtime.marketData.ambushSummary.lpVal = Math.round(totalLpVal);
        }

        // 3A. 优先检查已有 LP 是否到达高位止盈线（≥2.8×入场价 或 ≥0.9×tpPrice）或现金急救线 → 一键 100% 撤池落袋！
        if (!didArb && !isPreLaunch && activeLpPools.length > 0 && now - (runtime._lastLpActionAt || 0) > 25000) {
          for (const lp of activeLpPools) {
            if (now - (runtime._arbCooldowns["lp_out:" + lp.id] || 0) < 180000) continue;
            const rec = cfg.s1LpLedger[lp.id] || { entryPrice: lp.price, entryCopper: lp.myLpCopper, entryQty: lp.myLpQty, entryAt: now };
            if (!cfg.s1LpLedger[lp.id]) { cfg.s1LpLedger[lp.id] = rec; saveConfig(); }
            const meta = AMBUSH_BY_ID[lp.id] || AMBUSH_HOLD_ONLY[lp.id] || null;
            const entryP = Number(rec.entryPrice || 0);
            const hitTpMult = entryP > 0 && lp.price >= entryP * 2.2 && lp.myLpCopper >= 80;
            const hitPeakGuard = meta && lp.price >= Math.max(Number(meta.minSellPrice || 15), Number(meta.defaultCost || 4) * 3) * 0.90 && lp.myLpCopper >= 80;
            const hitEmergencyCash = curCop < 450 && realEnergy < 4 && lp.myLpCopper >= 220;
            if (!hitTpMult && !hitPeakGuard && !hitEmergencyCash) continue;

            const reason = hitEmergencyCash ? "能量缺铜应急撤池" : (hitPeakGuard ? `高位防砸撤池(≥90%止盈线)` : `涨至${(lp.price / Math.max(0.01, entryP)).toFixed(1)}×高位自动撤池止盈`);
            runtime._lastArbAt = now;
            runtime._lastLpActionAt = now;
            runtime._arbCooldowns["lp_out:" + lp.id] = now;
            log(`🏦 [LP自动撤池·${reason}] ${lp.name} 现价 ${lp.price.toFixed(1)} 铜（入场 ${entryP.toFixed(1)} 铜 · 池占比 ${lp.lpSharePct}% · 池内约 ${Math.round(lp.myLpCopper)} 铜 + ${lp.myLpQty} 个），立即 100% 撤池锁定真铜与 5% 手续费收益！`);
            const res = await executeLpManageDOM(ctx, lp.id, lp.name, "remove", 100);
            if (res && res.ok) {
              runtime.marketData.tradeCount++;
              const copGain = Math.max(0, Number(res.copperDelta || 0) || Math.round(lp.myLpCopper));
              const netProfit = Math.max(0, copGain - Number(rec.entryCopper || 0));
              if (netProfit > 0) {
                const addReinv = Math.round(netProfit * 0.35);
                cfg.s1AmbushProfitPool = Math.round((cfg.s1AmbushProfitPool || 0) + addReinv);
                ledger.arbProfit += netProfit;
              }
              delete cfg.s1LpLedger[lp.id];
              saveConfig();
              triggerBeep("LP高位撤池落袋");
              log(`✅ [LP撤池落袋] ${lp.name} 已 100% 撤池，回笼约 +${copGain} 铜（净利约 +${netProfit} 铜，65%直奔锁金币 · 35%入地板复投池）！`);
            } else {
              log(`ℹ [LP撤池未确认] ${lp.name}（${(res && res.reason) || "unknown"}），3 分钟后重试`);
            }
            didArb = true;
            break;
          }
        }

        // 3B. 低位高换手池自动小仓加 LP 吃 5% 双向手续费（仅当现金充足 ≥1,200 铜 且已有 6+ 能量 且同时做市池 < 2）
        const lpCashSourceOk = (profitPoolNow >= 220 && curCop >= 1200) || curCop >= 2200;
        if (!didArb && !isPreLaunch && !isFinal5h && lpCashSourceOk && (realEnergy >= 6 || curCop >= 2000) && activeLpPools.length < 2 && totalLpCopper < 850 && now - (runtime._lastLpActionAt || 0) > 60000) {
          const lpCands = [];
          for (const item of AMBUSH_CATALOG) {
            if (!item.lpMaxPrice || item.lpMaxPrice <= 0) continue;
            const p = byId[item.id];
            if (!p || !p.hasLiquidity || p.myShares > 0 || p.price <= 0 || p.price > item.lpMaxPrice) continue;
            if (p.resCopper < 800 || p.resCopper > 25000 || p.turnover < 2200) continue;
            const turnRatio = p.turnover / Math.max(1, p.resCopper);
            if (turnRatio < 1.5) continue; // 必须高换手高年化（日换手 ≥1.5×池铜 → 年化 > 1,000%！）
            const held = invList.find(x => x.id === item.id);
            if (!held || held.qty < 20) continue;
            if (now - (runtime._arbCooldowns["lp_in:" + item.id] || 0) < 900000) continue;
            const maxCop = Math.min(450, Math.round(900 - totalLpCopper), Math.max(0, curCop - 950), Math.round(p.resCopper * 0.15));
            const maxQtyBySpot = Math.floor(held.qty * 0.20);
            const qty = Math.min(maxQtyBySpot, Math.floor(maxCop / Math.max(0.5, p.price)));
            const estCop = Math.round(qty * p.price);
            if (qty >= 2 && estCop >= 150) {
              lpCands.push({ item, p, qty, estCop, turnRatio });
            }
          }
          lpCands.sort((a, b) => b.turnRatio - a.turnRatio);
          const lpPick = lpCands[0];
          if (lpPick) {
            runtime._lastArbAt = now;
            runtime._lastLpActionAt = now;
            runtime._arbCooldowns["lp_in:" + lpPick.item.id] = now;
            log(`🏦 [低位LP自动加池] ${lpPick.item.name} 现价 ${lpPick.p.price.toFixed(1)} 铜（≤${lpPick.item.lpMaxPrice}低位 · 日换手 ${lpPick.turnRatio.toFixed(1)}×池铜高年化！），小仓注入 ×${lpPick.qty} + ~${lpPick.estCop} 铜吃 5% 双向手续费（涨至 ${(lpPick.p.price * 2.2).toFixed(0)} 铜自动撤池止盈）！`);
            const res = await executeLpManageDOM(ctx, lpPick.item.id, lpPick.item.name, "add", lpPick.qty);
            if (res && res.ok) {
              runtime.marketData.tradeCount++;
              const spentCop = Math.max(lpPick.estCop, Math.abs(Number(res.copperDelta || 0)));
              cfg.s1LpLedger[lpPick.item.id] = {
                entryPrice: lpPick.p.price,
                entryCopper: spentCop,
                entryQty: lpPick.qty,
                entryAt: now,
              };
              if (profitPoolNow >= 150) {
                cfg.s1AmbushProfitPool = Math.max(0, Math.round(profitPoolNow - Math.min(profitPoolNow, spentCop)));
              }
              saveConfig();
              triggerBeep("低位LP加池成功");
              log(`✅ [LP做市已生效] ${lpPick.item.name} 加池成功（投入 ~${spentCop} 铜 + ×${lpPick.qty} · 躺赚全服 5% 双向手续费，触及 ≥${Math.round(lpPick.p.price * 2.2)} 铜自动撤池锁利）！`);
            } else {
              log(`ℹ [LP加池未确认] ${lpPick.item.name}（${(res && res.reason) || "unknown"}），15 分钟后再试`);
            }
            didArb = true;
          }
        }

        // 策略 0-LP（默认关闭，需 cfg.enableForgeArb=true 才启用，避免材料不足/按钮变化时反复抓拍报错空转）
        if (cfg.enableForgeArb === true && !didArb && !isPreLaunch && canTownTrade && now - (runtime._lastSeedLpAt || 0) > 120000) {
          if (!cfg.s1SeededPools) cfg.s1SeededPools = {};
          const LP_KIT_TARGETS = [
            { id: "expedition-kit-ch1", name: "雾川整备包", seedQty: 8, initPrice: 150 },
            { id: "expedition-kit-ch2", name: "熔岩城整备包", seedQty: 6, initPrice: 250 },
            { id: "expedition-kit-ch3", name: "冰霜城整备包", seedQty: 5, initPrice: 350 },
          ];
          for (const kt of LP_KIT_TARGETS) {
            if (cfg.s1SeededPools[kt.id]) continue;
            const kp = byId[kt.id];
            if (!kp || kp.hasLiquidity) continue; // 必须还是空池才抢头矿！
            const seedCopper = kt.seedQty * kt.initPrice;
            if (curCop < seedCopper + 600) continue; // 建完池后至少保留 600 铜周转
            if (now - (runtime._arbCooldowns["seedlp:" + kt.id] || 0) < 300000) continue;
            runtime._lastSeedLpAt = now;
            runtime._lastArbAt = now;
            const heldK = invList.find(x => x.id === kt.id);
            const haveQty = heldK ? heldK.qty : 0;
            if (haveQty < kt.seedQty) {
              const needMake = kt.seedQty - haveQty;
              log(`🏗 [全自动抢头矿] 「${kt.name}」目前全服空池！先去工坊自动合成 ×${needMake}（准备按 ${kt.initPrice} 铜/个建头矿池吃 10% 手续费）…`);
              const okMake = await executeCraftArbDOM(ctx, kt.name, needMake);
              if (!(okMake > 0)) {
                runtime._arbCooldowns["seedlp:" + kt.id] = now;
                log(`⚠ [抢头矿] 当前材料暂不够合成「${kt.name}」×${needMake}，5 分钟后再试`, "WARN");
              } else {
                log(`✅ [抢头矿备料完成] 已合成「${kt.name}」×${needMake}，下一轮立刻自动进「做市」建头矿池！`);
                runtime.lastMarketPollAt = 0;
              }
              didArb = true;
              break;
            }
            log(`🏆 [全自动抢头矿建池] 投入「${kt.name}」×${kt.seedQty} + ${seedCopper} 铜（初始定价 ${kt.initPrice} 铜/个），全自动建立头矿 LP 池！`);
            const seeded = await executeSeedEmptyPoolDOM(ctx, kt.id, kt.name, kt.seedQty, seedCopper);
            if (seeded) {
              cfg.s1SeededPools[kt.id] = { at: nowStr(), qty: kt.seedQty, copper: seedCopper, initPrice: kt.initPrice };
              saveConfig();
              runtime.lastMarketPollAt = 0;
              triggerBeep("整备包头矿建池成功");
              log(`🎉 [头矿建池成功] 已自动抢建「${kt.name}」全服头矿池（初价 ${kt.initPrice} 铜），开始躺赚全服困难本 10% 兑换手续费！`);
            } else {
              runtime._arbCooldowns["seedlp:" + kt.id] = now;
              log(`⚠ [抢头矿建池] 「${kt.name}」建池未确认（已抓拍 logs/debug/ 供核对），5 分钟后自动重试`, "WARN");
            }
            didArb = true;
            break;
          }
        }

        // 策略 0-BOOKMM（v2.64.2：当前账号/版本资源市场无「挂单」页签，默认关闭不再空跑浪费冷却；仅当显式开启 cfg.enableOrderbookMM 时启用）
        if (cfg.enableOrderbookMM === true && !didArb && !isPreLaunch && !cfg.s1OrderbookPassLocked && now >= (runtime._orderbookTabUnavailableUntil || 0) && totalEnPot >= 10 && totalHpPot >= 10 && curCop >= 2200 && now - (runtime._lastBookMmAt || 0) > 180000) {
          const MM_WHITELIST = ["alk-fine-1", "mat-ch1-river-fibre", "potion-energy", "potion-health", "mat-ch2-ash-flower", "mat-ch1-ferry-heart"];
          for (const mid of MM_WHITELIST) {
            if (now - (runtime._arbCooldowns["mm:" + mid] || 0) < 1800000) continue; // 同品种 30 分钟最多挂 1 笔防重复锁资金
            const mp = byId[mid];
            if (!mp || !mp.hasLiquidity || mp.price < 15 || (mp.turnover || 0) < 12000) continue;
            // 安全做市买价：严控在 AMM 现价的 62%~72%（扣 5% 挂单买费 + 10% AMM 卖费后仍稳赚 +18%~+35%！）
            const rawBid = Math.max(Math.round((mp.bestBid || 0) + 1), Math.floor(mp.price * 0.64));
            const maxSafeBid = Math.floor(mp.price * 0.72);
            const bidPrice = Math.min(maxSafeBid, rawBid);
            if (bidPrice < 8 || bidPrice >= mp.price * 0.75) continue;
            const mmBudget = Math.min(650, curCop - 1800);
            const qty = Math.min(12, Math.floor(mmBudget / (bidPrice * 1.06)));
            if (qty < 1 || qty * bidPrice < 120) continue;
            runtime._lastArbAt = now;
            runtime._lastBookMmAt = now;
            runtime._arbCooldowns["mm:" + mid] = now;
            const estEdge = Math.round(((mp.price * 0.90) / (bidPrice * 1.05) - 1) * 100);
            log(`📋 [订单簿做市挂买] ${mp.name} AMM=${Math.round(mp.price)}铜(买一 ${Math.round(mp.bestBid || 0)})，在 ${bidPrice} 铜挂限价买单 ×${qty}（仅5%费，接到即赚 ~+${estEdge}%）！`);
            const ok = await executeLimitOrderDOM(ctx, mp.id, mp.name, "buy", bidPrice, qty);
            if (ok) {
              runtime.marketData.tradeCount++;
              ledger.buyCopper += Math.round(bidPrice * qty * 1.05);
              if (mp.id !== "potion-energy" && mp.id !== "potion-health") {
                runtime._arbPositions[mp.id] = { buyPrice: Math.round(bidPrice * 1.05), qty, at: now };
              }
              log(`✅ [限价挂单已上簿] ${mp.name} 买单 ${bidPrice} 铜 ×${qty} 挂单成功！成交后自动进工坊或按 AMM 高价变现！`);
            } else if (now < (runtime._orderbookTabUnavailableUntil || 0)) {
              log(`ℹ [订单簿做市] 当前资源市场仅开放「兑换 / 做市」（无「挂单」页签），已自动休眠订单簿做市 1 小时，零阻塞全力跑工坊套利与高抛！`);
              break; // 不设 didArb，立刻放行后续工坊套利与 AMM 套利！
            } else {
              log(`ℹ [订单簿挂买] ${mp.name} 本轮未确认上簿（已自动抓拍供核对，30 分钟后再试）`);
            }
            didArb = true;
            break;
          }
        }

        // 策略 0-C2（v2.64.0 已开池整备包 + 热门丹药/战术道具暴利合成→秒卖，按真实可合成份数封顶，零锁仓不建池！）
        if (!didArb && !isPreLaunch && canTownTrade && now - (runtime._lastCraftArbAt || 0) > 20000) {
          const kitCand = arbList.find(a => a.kind === "CRAFT_KIT" && now - (runtime._arbCooldowns["kitcraft:" + a.id] || 0) > 120000);
          if (kitCand) {
            runtime._lastArbAt = now;
            runtime._lastCraftArbAt = now;
            log(`🎒 [整备包印钞] 发现「${kitCand.name}」开池高价（${kitCand.sellPrice} 铜），自动按库存可合成数制作 → 秒卖池子！`);
            const craftedQty = await executeCraftArbDOM(ctx, kitCand.name, 5);
            if (craftedQty > 0) {
              await page.waitForTimeout(800);
              const sold = await executeResourceTradeDOM(ctx, kitCand.id, kitCand.name, "sell", craftedQty);
              if (sold) {
                runtime.marketData.tradeCount++;
                const gross = Math.round(kitCand.sellPrice * craftedQty * 0.90);
                ledger.sellCopper += gross;
                ledger.arbProfit += Math.round(gross * 0.55);
                triggerBeep("整备包套利落袋");
                log(`✅ [整备包印钞落袋] 合成并卖出「${kitCand.name}」×${craftedQty}，到账约 +${gross} 铜！`);
              } else {
                log(`⚠ [整备包印钞] 已合成「${kitCand.name}」×${craftedQty}，卖出未确认（留作自用或下轮卖出）`, "WARN");
              }
            } else {
              runtime._arbCooldowns["kitcraft:" + kitCand.id] = now;
            }
            didArb = true;
          }
        }

        // 策略 0-C（v2.43.0 需求驱动型工坊套利：严格按市场 24h 成交需求 + AMM 池深 + 精确滑点边际收益决定单批数量 optInvQty / 进料上限 optBuyQty，浅池不多合、大需求才放量！）
        if (runtime._craftVer !== VER) { runtime._craftVer = VER; runtime._lastCraftArbAt = 0; if (runtime._arbCooldowns) { delete runtime._arbCooldowns["craft:potion-health"]; delete runtime._arbCooldowns["craft:potion-energy"]; delete runtime._arbCooldowns["craftbuy:potion-health"]; delete runtime._arbCooldowns["craftbuy:potion-energy"]; } }
        const craftCd = arbList.some(a => a.kind === "CRAFT" && a.spreadPct >= 60) ? 15000 : 30000;
        if (!didArb && !isPreLaunch && now - (runtime._lastCraftArbAt || 0) > craftCd) {
          const craftCand = arbList.find(a => a.kind === "CRAFT" && a.spreadPct >= 20 && (a.optInvQty || 0) >= 1 && now - (runtime._arbCooldowns["craft:" + a.id] || 0) > 60000);
          if (craftCand) {
            const rec = CRAFT_RECIPES.find(r => r.outId === craftCand.id && (!craftCand.recipeValue || r.recipeValue === craftCand.recipeValue))
              || CRAFT_RECIPES.find(r => r.outId === craftCand.id);
            if (rec) {
              // 1) 按市场需求与 AMM 滑点反推的精确最优批量 optInvQty 封顶（不再拍脑袋固定 5 或 15！）
              const demandCap = Math.max(1, Number(craftCand.optInvQty || 5));
              const feeCap = Math.floor(Math.max(0, curCop - 150) / Math.max(10, rec.fee || 15));
              const invCraftCap = Math.min(demandCap, feeCap);
              let invCanMake = feeCap;
              let bottleneck = null;
              for (const m of rec.mats) {
                const heldM = invList.find(x => x.id === m.id);
                const avail = heldM ? heldM.qty : 0;
                const canByThis = Math.floor(avail / m.qty);
                if (canByThis < invCanMake) invCanMake = canByThis;
                if (!bottleneck || canByThis < bottleneck.canByThis) {
                  bottleneck = { id: m.id, perBottle: m.qty, avail, canByThis };
                }
              }
              const maxMake = Math.min(invCraftCap, invCanMake);

              // 2) 仅当市场需求强 + 扣除买卖双端滑点后边际仍赚 ≥22%（optBuyQty > invCanMake）才主动进料扩产！
              const targetBuyBatch = Math.min(demandCap, Math.max(0, Number(craftCand.optBuyQty || 0)));
              const craftBuyReserve = 350;
              let didRestock = false;
              let addedBottles = 0;
              if (
                bottleneck &&
                invCanMake < targetBuyBatch &&
                realEnergy >= 4 &&
                now - (runtime._arbCooldowns["craftbuy:" + rec.outId] || 0) > 60000
              ) {
                const mp = byId[bottleneck.id];
                if (mp && (mp.hasLiquidity || mp.bestAsk > 0)) {
                  const buyP = (mp.bestAsk > 0 && mp.price > 0) ? Math.min(mp.price, mp.bestAsk) : (mp.price || mp.bestAsk);
                  const gapBottles = targetBuyBatch - bottleneck.canByThis;
                  const maxBuyCop = Math.min(2200, Math.round(availCop * 0.55), Math.max(0, curCop - craftBuyReserve - Math.min(targetBuyBatch, feeCap) * (rec.fee || 15)));
                  const affordBottles = buyP > 0 ? Math.floor(maxBuyCop / (buyP * bottleneck.perBottle * 1.18)) : 0;
                  const buyBottles = Math.min(gapBottles, affordBottles);
                  if (buyBottles >= 2) {
                    const buyQty = buyBottles * bottleneck.perBottle;
                    runtime._lastArbAt = now;
                    runtime._lastCraftArbAt = now;
                    runtime._arbCooldowns["craftbuy:" + rec.outId] = now;
                    log(`🛒 [需求驱动进料] ${rec.outName} 滑点后实净 +${craftCand.spreadPct}%（24h成交 ${craftCand.turnover} 铜 · 池深 ${craftCand.poolQty} 瓶 · 需求最优批 ×${targetBuyBatch}），补购缺口 ${mp.name} ×${buyQty}！`);
                    const bought = await executeResourceTradeDOM(ctx, mp.id, mp.name, "buy", buyQty);
                    if (bought) {
                      didRestock = true;
                      addedBottles = buyBottles;
                      runtime.marketData.tradeCount++;
                      ledger.buyCopper += Math.round(buyP * buyQty * 1.12);
                      log(`✅ [需求进料成功] ${mp.name} ×${buyQty} 已入库，回城将按市场需求最优批合成卖出！`);
                    }
                    didArb = true;
                  }
                }
              }

              // 3) 副本中预约/动态修正回城印钞单：严格按最新市场需求最优批 demandCap 动态调整（市场需求回落则自动缩量，绝不死扛！）
              const projectedMake = Math.min(demandCap, invCanMake + addedBottles);
              if (!canTownTrade && projectedMake >= 1 && craftCand.spreadPct >= 20 && curCop >= (rec.fee || 15) * projectedMake + 100) {
                const prev = runtime.pendingCraftArb;
                const shouldLog = !prev || prev.outId !== rec.outId || prev.qty !== projectedMake;
                runtime.pendingCraftArb = {
                  outId: rec.outId,
                  outName: rec.outName,
                  recipeValue: rec.recipeValue || "",
                  qty: projectedMake,
                  sellPrice: craftCand.sellPrice,
                  buyPrice: craftCand.buyPrice,
                  spreadPct: craftCand.spreadPct,
                  at: now,
                };
                if (shouldLog) {
                  log(`📌 [需求预约回城印钞] ${rec.outName}（池深 ${craftCand.poolQty} 瓶 · 24h成交 ${craftCand.turnover} 铜 · 滑点后实净 +${craftCand.spreadPct}%），回城精准合成 ×${projectedMake} 秒卖！`);
                }
              } else if (!didArb && canTownTrade && maxMake >= 1 && curCop >= (rec.fee || 15) * maxMake + 100) {
                runtime._lastArbAt = now;
                runtime._lastCraftArbAt = now;
                log(`⚗ [需求工坊套利] ${rec.outName}（池深 ${craftCand.poolQty} 瓶 · 24h成交 ${craftCand.turnover} 铜 · 滑点后实净 +${craftCand.spreadPct}%），精准合成 ×${maxMake} 秒卖！`);
                const craftedQty = await executeCraftArbDOM(ctx, rec.outName, maxMake, { recipeValue: rec.recipeValue || "" });
                if (craftedQty > 0) {
                  await page.waitForTimeout(900);
                  const sold = await executeResourceTradeDOM(ctx, rec.outId, rec.outName, "sell", craftedQty);
                  if (sold) {
                    runtime.marketData.tradeCount++;
                    const gross = Math.round((craftCand.realSellNet || craftCand.sellPrice * 0.90) * craftedQty);
                    const estNet = Math.round(gross - craftCand.buyPrice * craftedQty);
                    ledger.sellCopper += gross;
                    ledger.arbProfit += estNet;
                    triggerBeep("工坊套利落袋");
                    log(`✅ [工坊套利落袋] 合成并卖出 ${rec.outName} ×${craftedQty}，扣滑点与费用后估算净赚 +${estNet} 铜！`);
                  } else {
                    log(`⚠ [工坊套利] 已合成 ${rec.outName} ×${craftedQty}，但卖出未确认（留在仓库待后续止盈）`, "WARN");
                  }
                } else if (craftedQty === 0) {
                  runtime._arbCooldowns["craft:" + rec.outId] = now;
                  log(`⚠ [工坊套利] ${rec.outName} 当前非绑定材料可合成为 0，冷却 1 分钟`, "WARN");
                } else {
                  runtime._arbCooldowns["craft:" + rec.outId] = now - 40000;
                  log(`⚠ [工坊套利] ${rec.outName} 工坊窗口未就绪，20 秒后重试`, "WARN");
                }
                didArb = true;
              }
            }
          }
        }

        // 策略 0-SWING（v2.76.0 极简防送税：砍掉所有平庸小波动，只在 24h 成交 ≥30,000 & 池铜 ≥8,000 的主力大池发生 ≥-35% 极端插针时才出手接针，目标 ≥1.40× 真净赚止盈！）
        if (!didArb && !isPreLaunch && !isFinal5h && availCop >= 500 && now - (runtime._lastSwingBuyAt || 0) > 45000) {
          const SWING_SKIP = new Set(["gold", "circuit-energy", "fatigue-reset", ...Object.keys(AMBUSH_BY_ID)]);
          const swingCands = [];
          for (const p of pools) {
            if (!p || !p.hasLiquidity || SWING_SKIP.has(p.id)) continue;
            if (p.price < 20 || (p.turnover || 0) < 30000 || (p.resCopper || 0) < 8000) continue;
            if (runtime._arbPositions[p.id]) continue; // 已有持仓不重复加仓
            if (now - (runtime._arbCooldowns["swing:" + p.id] || 0) < 180000) continue;
            const hist = runtime._priceHist && runtime._priceHist[p.id];
            if (!Array.isArray(hist) || hist.length < 6) continue;
            const ma10 = hist.slice(0, -1).reduce((s, x) => s + Number(x || 0), 0) / (hist.length - 1);
            if (ma10 > 0 && p.price <= ma10 * 0.65 && p.price <= Math.min(1800, availCop * 0.40)) {
              const dropPct = Math.round((1 - p.price / ma10) * 100);
              swingCands.push({ p, ma10, dropPct, score: dropPct * 2 + Math.log10(Math.max(1000, p.turnover)) * 8 });
            }
          }
          swingCands.sort((a, b) => b.score - a.score);
          const sc = swingCands[0];
          if (sc) {
            const swingBudget = Math.min(1800, Math.round(availCop * 0.40));
            const qty = Math.max(1, Math.min(20, Math.floor(swingBudget / (sc.p.price * 1.12))));
            if (qty >= 1 && qty * sc.p.price >= 150) {
              runtime._lastArbAt = now;
              runtime._lastSwingBuyAt = now;
              log(`🌊 [极端插针抄底] ${sc.p.name}（24h成交 ${Math.round(sc.p.turnover)} 铜）暴跌 -${sc.dropPct}%（现价 ${Math.round(sc.p.price)} < 均价 ${Math.round(sc.ma10)}），低吸 ×${qty}，目标 ≥${Math.round(sc.p.price * 1.40)} 铜扣双税真盈利止盈！`);
              const ok = await executeResourceTradeDOM(ctx, sc.p.id, sc.p.name, "buy", qty);
              if (ok) {
                runtime.marketData.tradeCount++;
                ledger.buyCopper += Math.round(sc.p.price * qty * 1.10);
                runtime._arbPositions[sc.p.id] = { buyPrice: Math.round(sc.p.price), qty, at: now };
                log(`✅ [极端插针建仓] ${sc.p.name} ×${qty} 成交！目标 ≥${Math.round(sc.p.price * 1.40)} 铜（扣双边 10% 税后真净赚 ≥+14%）！`);
              } else {
                runtime._arbCooldowns["swing:" + sc.p.id] = now;
              }
              didArb = true;
            }
          }
        }

        // v2.65.0 修复双边 10% 手续费致命亏钱 Bug（真实保本线 = 1.10 / 0.90 = 1.222×！）：
        //  - 硬止盈：≥ 1.38×（扣双边 10% 税后真实净赚 +12.9%！）
        //  - 移动止盈：曾涨 ≥ 1.35× 且回撤 4% 时，保底 ≥ 1.28× 锁利（真实净赚 ≥ +4.7%！）
        //  - 超时释放资金：仅当真正达到保本线 ≥ 1.24×（原 0.96× 是主动割肉 -21%！）才平本离场！
        if (!didArb) for (const [aid, pos] of Object.entries(runtime._arbPositions)) {
          const p = byId[aid];
          const held = invList.find(x => x.id === aid);
          if (!held || held.qty <= 0) { delete runtime._arbPositions[aid]; continue; }
          if (p && p.price > (pos.peakPrice || pos.buyPrice)) pos.peakPrice = p.price;
          const hitTP = p && p.price >= pos.buyPrice * 1.38;
          const hitTrail = p && (pos.peakPrice || 0) >= pos.buyPrice * 1.35 && p.price <= pos.peakPrice * 0.96 && p.price >= pos.buyPrice * 1.28;
          const hitTimeout = p && pos.at && (now - pos.at > 14400000) && p.price >= pos.buyPrice * 1.24;
          const canSell = isFinal5h || hitTP || hitTrail || hitTimeout;
          if (p && canSell) {
            runtime._lastArbAt = now;
            const sq = Math.min(held.qty, pos.qty);
            const reason = isFinal5h ? "开服前清仓" : (hitTP ? "真盈利止盈" : (hitTrail ? "移动止盈锁利" : "超4h真保本释放"));
            const trueCost = Math.round(pos.buyPrice * sq * 1.10);
            log(`🏪 [${reason}] 卖出套利仓位 ${p.name} ×${sq}（买价 ${pos.buyPrice} → 现价 ${Math.round(p.price)}）`);
            const ok = await executeResourceTradeDOM(ctx, aid, p.name, "sell", sq);
            if (ok) {
              runtime.marketData.tradeCount++;
              const gross = Math.round(p.price * sq * 0.90);
              const realNet = Math.round(gross - trueCost);
              ledger.sellCopper += gross;
              ledger.arbProfit += realNet;
              delete runtime._arbPositions[aid];
              log(`✅ [卖出成功] ${p.name} ×${sq} 变现落袋（扣双边 10% 税后真实净赚 ${realNet >= 0 ? "+" : ""}${realNet} 铜）！`);
            } else {
              runtime._arbCooldowns[aid] = now;
            }
            didArb = true;
            break;
          }
        }
        // v2.40.0 + v2.45.0 错价捡漏严格限定硬通货且需拥有 PASS 权限（0-PASS 跳过防空转）
        if (!didArb && !isFinal5h && !cfg.s1NoPassP2pLocked && curCop - keepCop >= minSurplus) {
          const devCand = arbList.find(a =>
            a.kind === "SNIPE_DEV" &&
            a.s1Inheritable &&
            a.buyPrice > 0 &&
            a.buyPrice <= Math.min(maxBudget, curCop - keepCop) &&
            now - (runtime._arbCooldowns["dev:" + a.id] || 0) > 60000
          );
          if (devCand) {
            runtime._lastArbAt = now;
            log(`🎯 [错价秒拍] ${devCand.name} ${devCand.note}`);
            const ok = await executeExchangeSnipeDOM(ctx, devCand.exKind, devCand.name, devCand.buyPrice);
            if (ok) {
              runtime.marketData.tradeCount++;
              ledger.buyCopper += devCand.buyPrice;
              triggerBeep("错价捡漏成功");
              log(`✅ [错价秒拍成功] ${devCand.name} 仅花 ${devCand.buyPrice} 铜！`);
            } else {
              runtime._arbCooldowns["dev:" + devCand.id] = now;
            }
            didArb = true;
          }
        }
        // 极端 AMM 池插针抄底（v2.76.3 彻底剔除 ARB/BOOK 假套利 Bug：0-PASS 无挂单簿只能走 AMM 池兑换，绝不再拿「订单簿卖一 100 < 池价 159」去 AMM 高价接盘！仅限真实 AMM 瞬砸 ≥40% 的 DIP_BUY！）
        const arbKeepFloor = 2000;
        if (!didArb && !isFinal5h && realEnergy >= enFloorTrigger && curCop - arbKeepFloor >= 350) {
          const cand = arbList.find(a =>
            a.kind === "DIP_BUY" &&
            a.id !== "circuit-energy" &&
            !AMBUSH_BY_ID[a.id] &&
            ((byId[a.id] && byId[a.id].turnover) || 0) >= 30000 &&
            ((byId[a.id] && byId[a.id].resCopper) || 0) >= 8000 &&
            a.buyPrice >= 25 &&
            a.buyPrice <= Math.min(maxBudget, curCop - arbKeepFloor) &&
            a.spreadPct >= 40 &&
            now - (runtime._arbCooldowns[a.id] || 0) > 60000
          );
          if (cand) {
            const liveP = Math.round((byId[cand.id] && byId[cand.id].price) || cand.buyPrice);
            const maxCap = 15;
            const qty = Math.max(1, Math.min(maxCap, Math.floor(Math.min(dynOrderBudget, curCop - arbKeepFloor) / (liveP * 1.12))));
            if (qty * liveP >= 300) {
              runtime._lastArbAt = now;
              log(`🏪 [极端插针抄底] ${cand.name} ${cand.note}（实盘池价 ${liveP} 铜），尝试低买 ×${qty}`);
              const ok = await executeResourceTradeDOM(ctx, cand.id, cand.name, "buy", qty);
              if (ok) {
                runtime.marketData.tradeCount++;
                ledger.buyCopper += Math.round(liveP * qty * 1.10);
                runtime._arbPositions[cand.id] = { buyPrice: liveP, qty, at: now };
                log(`✅ [极端插针成交] ${cand.name} ×${qty}（成本 ${liveP} 铜），等待高于 ${Math.round(liveP * 1.40)} 铜（扣双边10%税真盈利）自动止盈！`);
              } else {
                runtime._arbCooldowns[cand.id] = now;
                log(`⚠ [极端插针未确认] ${cand.name} 冷却 1 分钟`, "WARN");
              }
              didArb = true;
            }
          }
        }
      }

      // v2.9.5 严格区分测试服与正式服：仅在「测试服期间 (isPreLaunch: 12/17 20:00 前)」执行清档卖普通材料 & 强换电路能量！
      // 一到 12/17 20:00 S1 正式服开服，立刻自动锁死停用，绝不把正式服冲级/打造/觉醒材料误卖掉！
      if (isPreLaunch && !didArb && merchantActive && (cfg.autoConvertEnergy || isFinal5h) && canDomTrade && (!inDungeonPush || isFinal5h) && now - (runtime._lastConvertAt || 0) > 25000) {
        const keepCopper = isFinal5h ? 0 : Math.max(0, Number(cfg.convertKeepCopper ?? 1000));
        const maxEnPrice = Math.max(100, Number(cfg.convertMaxEnPrice ?? 2500));
        const curCopper = Number(runtime.marketData.copper || 0);
        if (!runtime._matCooldowns || runtime._matCdVer !== VER) { runtime._matCooldowns = {}; runtime._matCdVer = VER; }

        let didAction = false;
        if (enPrice > 0 && enPrice <= maxEnPrice) {
          const spendable = curCopper - keepCopper;
          const buyQty = Math.floor(spendable / (enPrice * 1.15));
          if (buyQty >= 1) {
            runtime._lastConvertAt = now;
            const cappedQty = Math.min(buyQty, 15);
            log(`⚡ [S1保值] 铜钱 ${Math.round(curCopper)} 充足，自动买入「电路能量」×${cappedQty}（单价 ${Math.round(enPrice)} 铜，带进 S1！）`);
            const ok = await executeResourceTradeDOM(ctx, "circuit-energy", "电路能量", "buy", cappedQty);
            if (ok) {
              runtime.marketData.tradeCount++;
              ledger.buyCopper += Math.round(enPrice * cappedQty);
              ledger.boughtEnergy += cappedQty;
              triggerBeep("已自动囤入电路能量");
              log(`✅ [S1保值] 成功囤入「电路能量」×${cappedQty}（累计已囤 ${ledger.boughtEnergy} 个）！`);
            } else {
              log(`⚠ [S1保值] 买入电路能量未确认，已抓拍 logs/debug/ 供核对`, "WARN");
              await captureDebug(ctx, "s1_buy_energy_fail");
            }
            didAction = true;
          }
        }

        if (!didAction && cfg.autoSellMats) {
          // 严格保护：全部 S1 继承资产（金币/电路能量/体力卡/复活币/广播喇叭/宝石/皮肤/遗珍/刷宝戒指）+ 套利持仓 + 血蓝瓶 绝不误卖！
          const protectRe = /gold|fab|okb|circuit-energy|fatigue|stamina|rescue|revive|speaker|horn|broadcast|megaphone|skin|gem|jewel|relic|ring|potion-health|potion-energy|金币|电路能量|体力|疲劳|复活|喇叭|皮肤|宝石|遗珍|戒指/i;
          const arbHeld = runtime._arbPositions || {};
          const sellCand = invList.find(it =>
            !protectRe.test(it.id) &&
            !protectRe.test(it.name || "") &&
            !arbHeld[it.id] &&
            it.unitPrice >= 1 &&
            it.estVal >= 80 &&
            now - (runtime._matCooldowns[it.id] || 0) > 600000
          );
          if (sellCand) {
            runtime._lastConvertAt = now;
            const sellQty = Math.min(sellCand.qty, 50);
            log(`💎 [S1保值] 自动卖出带不走的材料：${sellCand.name} ×${sellQty}/${sellCand.qty}（单价 ${sellCand.unitPrice} 铜）`);
            const ok = await executeResourceTradeDOM(ctx, sellCand.id, sellCand.name, "sell", sellQty);
            if (ok) {
              runtime.marketData.tradeCount++;
              ledger.sellCopper += Math.round(sellCand.unitPrice * sellQty * 0.90);
              log(`✅ [S1保值] 已卖出 ${sellCand.name} ×${sellQty}，铜钱到账准备换电路能量`);
            } else {
              runtime._matCooldowns[sellCand.id] = now;
              log(`⚠ [S1保值] 卖出 ${sellCand.name} 未确认（可能池子深度不足），冷却 10 分钟换下一个`, "WARN");
              await captureDebug(ctx, "s1_sell_mat_fail");
            }
          }
        }
      }

      runtime.marketData.lastStatus = `监控中（${pools.length} 种资源 · 仓库 ${invList.length} 项 · ${shortTs()}）`;

      if (cfg.marketOn && Array.isArray(cfg.tradeRules)) {
        for (const rule of cfg.tradeRules) {
          if (!rule.enabled || rule.type !== "resource") continue;
          if ((rule.done || 0) >= (rule.maxTimes || 1)) continue;
          if (now - (runtime.ruleCooldowns[rule.id] || 0) < 60000) continue;

          const p = matchPool(pools, rule.asset);
          if (!p) continue;
          const refPrice = rule.side === "buy"
            ? (Number(p.bestAsk) > 0 ? Math.min(Number(p.price) || Infinity, Number(p.bestAsk)) : Number(p.price))
            : (Number(p.bestBid) > 0 ? Math.max(Number(p.price) || 0, Number(p.bestBid)) : Number(p.price));
          if (!refPrice || !Number.isFinite(refPrice)) continue;

          const hit = (rule.side === "buy" && refPrice <= Number(rule.triggerPrice))
            || (rule.side === "sell" && refPrice >= Number(rule.triggerPrice));
          if (!hit) continue;

          runtime.ruleCooldowns[rule.id] = now;
          const label = `${p.name || p.id} 当前价 ${Math.round(refPrice)}（触发 ${rule.side === "buy" ? "≤" : "≥"} ${rule.triggerPrice}）`;
          if (!rule.live) {
            log(`📈 [模拟提醒] 资源${rule.side === "buy" ? "低吸" : "止盈"}命中：${label}`);
            triggerBeep("市场价格命中");
          } else if (canDomTrade && (!inDungeonPush || isFinal5h)) {
            // v2.10.6 余额门禁 + 防抢推图窗口：铜钱不足以买最小份时直接跳过，绝不空弹市场打断刷本！
            let execAmt = Number(rule.amount) || 1;
            const curCopNow = Number(runtime.marketData.copper || 0);
            if (rule.side === "buy") {
              const minNeed = p.id === "gold" ? (refPrice * 0.01 * 1.25) : (refPrice * 1.15);
              if (curCopNow < minNeed) continue;
              if (p.id === "gold" && curCopNow < refPrice * execAmt * 1.18) {
                const scaled = Math.floor((curCopNow / (refPrice * 1.20)) * 100) / 100;
                if (scaled >= 0.01) execAmt = scaled;
                else continue;
              }
            }
            log(`💹 [实盘触发] 准备自动${rule.side === "buy" ? "买入" : "卖出"} ${p.name || p.id} ×${execAmt}（${label}）`);
            const ok = await executeResourceTradeDOM(ctx, p.id, p.name || p.id, rule.side, execAmt);
            if (ok) {
              rule.done = (rule.done || 0) + 1;
              runtime.marketData.tradeCount++;
              saveConfig();
              triggerBeep("自动成交");
              log(`✅ [实盘成交] ${rule.side === "buy" ? "买入" : "卖出"} ${p.name || p.id} ×${execAmt}（已执行 ${rule.done}/${rule.maxTimes}）`);
            } else {
              log(`⚠ [实盘未完成] ${p.name || p.id} 下单未确认，已抓拍 logs/debug/ 供核对`, "WARN");
              await captureDebug(ctx, "trade_resource_fail");
            }
          } else {
            runtime.ruleCooldowns[rule.id] = 0;
          }
        }
      }
    }

    const snipeRules = (cfg.marketOn && Array.isArray(cfg.tradeRules))
      ? cfg.tradeRules.filter(r => r.enabled && r.type === "snipe" && (r.done || 0) < (r.maxTimes || 1))
      : [];
    const kindsNeeded = [...new Set(snipeRules.map(r => r.kind || "gem"))];

    for (const kind of kindsNeeded) {
      const exData = await page.evaluate(async (k) => {
        try {
          const r = await fetch(`/api/exchange?tab=market&page=1&kind=${encodeURIComponent(k)}&currency=COPPER&sort=price-up`, { credentials: "same-origin" });
          if (!r.ok) return { err: "HTTP " + r.status };
          return await r.json();
        } catch (e) { return { err: String(e.message || e) }; }
      }, kind);

      const items = (exData && (exData.items || exData.listings || exData.rows || exData.data)) || [];
      if (!Array.isArray(items)) continue;

      for (const rule of snipeRules.filter(r => (r.kind || "gem") === kind)) {
        if ((rule.done || 0) >= (rule.maxTimes || 1)) continue;
        for (const it of items) {
          const lid = String(it.id || it.listingId || it.orderId || "");
          const name = String(it.name || it.itemName || (it.item && it.item.name) || "");
          const rar = String(it.rarity || (it.item && it.item.rarity) || "").toLowerCase();
          const price = Number(it.unit || it.price || it.unitPrice || it.copperPrice || 0);
          if (!price || price > Number(rule.maxPrice)) continue;
          if (rule.rarity && rule.rarity !== "any" && rar && rar !== rule.rarity) continue;
          if (rule.keyword && !name.toLowerCase().includes(String(rule.keyword).trim().toLowerCase())) continue;
          if (lid && runtime.seenSnipeIds[rule.id + ":" + lid]) continue;

          if (lid) runtime.seenSnipeIds[rule.id + ":" + lid] = now;
          const hitTxt = `[${kind}] ${name || "商品"} (${rar || "-"}) 仅 ${price} 铜钱 ≤ ${rule.maxPrice}`;
          runtime.marketData.snipeHits.unshift({ at: shortTs(), text: hitTxt, live: !!rule.live });
          if (runtime.marketData.snipeHits.length > 20) runtime.marketData.snipeHits.pop();

          if (!rule.live) {
            log(`🎯 [捡漏报警] ${hitTxt}`);
            triggerBeep("发现低价捡漏");
          } else if (runtime.snap && runtime.snap.inTown && !runtime.snap.captchaOpen) {
            log(`⚡ [实盘秒拍] 发现低价：${hitTxt}，正在自动购买…`);
            const ok = await executeExchangeSnipeDOM(ctx, kind, name, price);
            if (ok) {
              rule.done = (rule.done || 0) + 1;
              runtime.marketData.tradeCount++;
              saveConfig();
              triggerBeep("捡漏秒拍成功");
              log(`✅ [秒拍成功] ${hitTxt}（已买 ${rule.done}/${rule.maxTimes}）`);
              break;
            } else {
              log(`⚠ [秒拍未完成] ${hitTxt}，已抓拍 logs/debug/ 供核对`, "WARN");
              await captureDebug(ctx, "trade_snipe_fail");
            }
          }
        }
      }
    }
  } catch (e) {
    runtime.marketData.lastStatus = "⚠ 市场扫描异常：" + String(e.message || e);
  } finally {
    runtime.marketBusy = false;
  }
}

async function handleApi(ctx, pathname, body) {
  const { cfg, runtime, log, saveConfig, DEFAULT_CFG, LOGS_DIR } = ctx;
  if (pathname === "/api/toggle") {
    runtime.running = !runtime.running;
    runtime.afkMerchantMode = false;
    runtime.captchaAlerted = false;
    log(runtime.running ? "▶ 手动启动自动挂机" : "■ 手动停止自动挂机");
  } else if (pathname === "/api/config") {
    const allowed = Object.keys(DEFAULT_CFG).concat([
      "autoConvertEnergy", "autoSellMats", "convertKeepCopper", "convertMaxEnPrice",
      "autoMerchantOnNoFatigue", "autoBuyFatigueCard", "autoBuyMpPotion", "autoBuyHpPotion", "autoDynFarm", "autoArbLive", "arbMaxCopper",
    ]);
    for (const k of allowed) {
      if (body[k] !== undefined) cfg[k] = body[k];
    }
    saveConfig();
    log(`⚙ 更新配置：模式=${cfg.mode} 难度=${cfg.difficulty} 体力停线=${cfg.minFatigue}`);
  } else if (pathname === "/api/clear-fails") {
    runtime.failedStages = {};
    runtime.levelGatedStages = {};
    cfg.s1FailedStages = {};
    saveConfig();
    log("🔓 已清除失败/等级锁定关卡，重新允许推图尝试");
  } else if (pathname === "/api/prepare-now") {
    runtime.wantManualPrepare = true;
    log("🛠 已预约回城/下轮立即执行全队一键整备（配装+加点+清包）");
  } else if (pathname === "/api/market/toggle") {
    cfg.marketOn = !cfg.marketOn;
    saveConfig();
    runtime.lastMarketPollAt = 0;
    log(cfg.marketOn ? "📈 已启动 24h 市场监控与自动交易引擎（零验证码）" : "■ 已停止市场监控与自动交易");
  } else if (pathname === "/api/market/add-rule") {
    if (!Array.isArray(cfg.tradeRules)) cfg.tradeRules = [];
    const rule = Object.assign({ id: "r_" + Date.now(), enabled: true, done: 0, maxTimes: 1, live: false }, body);
    cfg.tradeRules.push(rule);
    saveConfig();
    log(`➕ 新增市场规则：${rule.type === "snipe" ? `捡漏[${rule.kind}] ≤${rule.maxPrice}铜` : `资源[${rule.asset}] ${rule.side === "buy" ? "≤" : "≥"}${rule.triggerPrice}铜 ×${rule.amount}`} (${rule.live ? "实盘" : "模拟报警"})`);
  } else if (pathname === "/api/market/del-rule") {
    cfg.tradeRules = (cfg.tradeRules || []).filter(r => r.id !== body.id);
    saveConfig();
    log("🗑 已删除市场规则");
  } else if (pathname === "/api/market/toggle-rule") {
    const r = (cfg.tradeRules || []).find(x => x.id === body.id);
    if (r) {
      if (body.field === "live") r.live = !r.live;
      else r.enabled = !r.enabled;
      saveConfig();
    }
  } else if (pathname === "/api/debug-shot") {
    await captureDebug(ctx, "manual");
  } else if (pathname === "/api/open-logs") {
    spawn("explorer.exe", [LOGS_DIR], { detached: true, stdio: "ignore" }).unref();
  }
}

module.exports = { VER, stepFSM, pollMarketData, handleApi };
