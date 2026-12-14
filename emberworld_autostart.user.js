// ==UserScript==
// @name         余烬世界 · 极简一键自动开本
// @namespace    https://emberworld.net/
// @version      1.0.0
// @description  余烬世界(EmberWorld)极简自动点击开本/续本助手：城镇自动出征、结算自动再来一局/下一关、遇到人机验证自动暂停并响铃提醒（绝不触碰/绕过验证码）。
// @author       EmberWorld Helper
// @match        https://emberworld.net/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(function () {
  "use strict";

  const VER = "1.0.0";
  const STORE_KEY = "ew_autostart_cfg_v1";

  const cfg = Object.assign({
    on: false,
    afterClear: "retry",   // retry=再来一局 | next=优先下一关 | town=回城重开
    difficulty: "keep",    // keep=保持游戏当前 | easy | normal | hard
    minFatigue: 15,        // 低于此体力自动暂停等待
    beep: true,            // 验证码/异常响铃提醒
    collapsed: false,
  }, loadCfg());

  function loadCfg() {
    try { return JSON.parse(localStorage.getItem(STORE_KEY) || "{}"); } catch (e) { return {}; }
  }
  function saveCfg() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(cfg)); } catch (e) { }
  }

  // 运行态
  let runCount = 0;
  let lastClickAt = 0;
  let lastEnterAt = 0;
  let lastResultSeenAt = 0;
  let captchaAlerted = false;
  let dungeonStartAt = 0;
  let lastRoom = "0";
  let statusText = "待命（点击上方按钮启动）";
  let lastAction = "无";
  let lastErr = "";
  const logs = [];

  function ts() {
    const d = new Date();
    return [d.getHours(), d.getMinutes(), d.getSeconds()].map(n => String(n).padStart(2, "0")).join(":");
  }
  function addLog(msg) {
    logs.push("[" + ts() + "] " + msg);
    if (logs.length > 30) logs.shift();
    lastAction = msg;
    render();
  }

  // WebAudio 提示音（绝不干扰页面）
  function playBeep(times) {
    if (!cfg.beep) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const n = times || 3;
      for (let i = 0; i < n; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = i % 2 === 0 ? 880 : 1046;
        gain.gain.setValueAtTime(0.14, ctx.currentTime + i * 0.22);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.22 + 0.16);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.22);
        osc.stop(ctx.currentTime + i * 0.22 + 0.18);
      }
    } catch (e) { }
  }

  // 读取游戏实时 DOM 状态（全部基于已核实的 emberworld.net DOM 选择器）
  function isVisible(el) {
    if (!el || el.hidden) return false;
    const st = window.getComputedStyle(el);
    return st.display !== "none" && st.visibility !== "hidden" && st.opacity !== "0";
  }

  function readState() {
    const playing = document.body && document.body.classList.contains("playing");
    const room = (document.body && document.body.dataset && document.body.dataset.room != null)
      ? String(document.body.dataset.room) : "";
    const inTown = playing && room === "0";
    const inDungeon = playing && room !== "" && room !== "0";

    const humanEl = document.querySelector(".ew-human-check:not([hidden])");
    const captchaOpen = !!(humanEl && isVisible(humanEl));

    const resultEl = document.querySelector("#result-modal:not([hidden])");
    const resultOpen = !!(resultEl && isVisible(resultEl));

    const mapModal = document.querySelector(".regional-map-modal");
    const mapOpen = !!(mapModal && isVisible(mapModal));

    // 解析体力与电路能量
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

    // 当前选中的副本名
    let stageName = "";
    const selNode = document.querySelector("#map-cards button.regional-node.selected");
    if (selNode) stageName = (selNode.getAttribute("aria-label") || selNode.textContent || "").replace(/·.*$/, "").trim();

    return {
      playing, room, inTown, inDungeon,
      captchaOpen, resultOpen, resultEl, mapOpen, mapModal,
      fatigue, fatigueMax, energy, stageName,
    };
  }

  function safeClick(el, label) {
    if (!el || el.disabled) return false;
    try {
      el.click();
      lastClickAt = Date.now();
      if (label) addLog(label);
      return true;
    } catch (e) {
      lastErr = String(e && e.message || e);
      return false;
    }
  }

  // 在结算弹窗 #result-modal 中按优先级寻找按钮
  function findResultBtn(resultEl, mode) {
    const btns = Array.from(resultEl.querySelectorAll("button")).filter(b => isVisible(b) && !b.disabled);
    const pick = (patterns) => {
      for (const re of patterns) {
        const hit = btns.find(b => re.test((b.textContent || "").trim()));
        if (hit) return hit;
      }
      return null;
    };
    const retryPats = [/再来一局/, /再次挑战/, /重新挑战/, /继续挑战/, /再刷/, /retry/i, /again/i];
    const nextPats = [/下一关/, /下一场/, /下一层/, /继续前进/, /next/i];
    const townPats = [/返回城镇/, /回城/, /返回归航镇/, /返回/, /return/i, /town/i, /确定/, /确认/];

    if (mode === "next") return pick(nextPats) || pick(retryPats) || pick(townPats);
    if (mode === "town") return pick(townPats) || pick(retryPats);
    return pick(retryPats) || pick(townPats) || pick(nextPats);
  }

  // 核心 1.2s 状态机循环
  function tick() {
    try {
      const s = readState();

      // 跟踪进出副本耗时
      if (s.inDungeon && lastRoom === "0") {
        dungeonStartAt = Date.now();
        runCount++;
        addLog("⚔ 已进入副本 #" + s.room + "（第 " + runCount + " 局）");
      } else if (s.inTown && lastRoom !== "0" && lastRoom !== "") {
        dungeonStartAt = 0;
      }
      lastRoom = s.room;

      if (!cfg.on) {
        captchaAlerted = false;
        statusText = s.playing ? (s.inDungeon ? "已停止（副本中 #" + s.room + "）" : "已停止（城镇待命）") : "未进入游戏";
        render(s);
        return;
      }

      if (!s.playing) {
        statusText = "等待登录进入游戏…";
        render(s);
        return;
      }

      // ① 最高优先级护栏：检测到人机验证弹窗 → 绝对不触碰、立刻暂停并响铃叫人！
      if (s.captchaOpen) {
        statusText = "⚠ 弹出人机验证！请手动点一下，通过后自动继续";
        if (!captchaAlerted) {
          captchaAlerted = true;
          playBeep(3);
          addLog("⚠ 检测到出征前人机验证，已暂停等待手动通过");
        }
        render(s);
        return;
      } else if (captchaAlerted) {
        captchaAlerted = false;
        addLog("✅ 人机验证已关闭，恢复自动流程");
      }

      const now = Date.now();

      // ② 结算弹窗可见：等 1.5s 动画后自动点击续本 / 下一关 / 回城
      if (s.resultOpen && s.resultEl) {
        if (!lastResultSeenAt) lastResultSeenAt = now;
        statusText = "🏁 副本结算中，准备自动续下一局…";
        if (now - lastResultSeenAt >= 1500 && now - lastClickAt >= 3500) {
          // 体力检查：若体力明显不足且准备直接再来一局，先改回城或暂停
          if (s.fatigue !== null && s.fatigue < cfg.minFatigue && cfg.afterClear !== "town") {
            statusText = "⏸ 体力不足 (" + s.fatigue + " < " + cfg.minFatigue + ")，已暂停";
            playBeep(2);
            cfg.on = false;
            saveCfg();
            addLog("⏸ 体力仅剩 " + s.fatigue + "，自动停止续本");
            render(s);
            return;
          }
          const btn = findResultBtn(s.resultEl, cfg.afterClear);
          if (btn) {
            safeClick(btn, "🔁 结算点击「" + (btn.textContent || "").trim() + "」");
            lastEnterAt = now;
            lastResultSeenAt = 0;
          } else {
            statusText = "⚠ 结算弹窗未识别到按钮（点「复制诊断」发我适配）";
          }
        }
        render(s);
        return;
      } else {
        lastResultSeenAt = 0;
      }

      // ③ 正在副本战斗中：交给游戏原生「电路/AI」，脚本完全不干预！
      if (s.inDungeon) {
        const sec = dungeonStartAt ? Math.floor((now - dungeonStartAt) / 1000) : 0;
        const mm = String(Math.floor(sec / 60)).padStart(2, "0");
        const ss = String(sec % 60).padStart(2, "0");
        statusText = "⚔ 副本自动战斗中（房间 #" + s.room + " · " + mm + ":" + ss + "）";
        render(s);
        return;
      }

      // ④ 在城镇（归航镇 room === "0"）：检查体力 → 打开出征 → 点击出征挑战
      if (s.inTown) {
        if (s.fatigue !== null && s.fatigue < cfg.minFatigue) {
          statusText = "⏸ 体力不足 (" + s.fatigue + " < " + cfg.minFatigue + ")，已暂停";
          render(s);
          return;
        }

        // 防重发保护：刚点完出征 5 秒内等待服务器响应（或验证码弹出）
        if (now - lastEnterAt < 5000) {
          statusText = "⏳ 正在进入副本，等待服务器响应…";
          render(s);
          return;
        }

        if (!s.mapOpen) {
          statusText = "🗺 打开「出征」副本面板…";
          if (now - lastClickAt >= 1500) {
            const departBtn = document.querySelector("#mobile-depart");
            if (departBtn && isVisible(departBtn)) {
              safeClick(departBtn, "🗺 点击「出征」打开副本面板");
            }
          }
          render(s);
          return;
        }

        // 副本面板已打开：按需同步难度下拉框
        if (cfg.difficulty !== "keep") {
          const diffSel = document.querySelector('#v457-preparation select[data-v457-difficulty="true"]');
          if (diffSel && diffSel.value !== cfg.difficulty) {
            const opt = diffSel.querySelector('option[value="' + cfg.difficulty + '"]');
            if (opt && !opt.disabled) {
              diffSel.value = cfg.difficulty;
              diffSel.dispatchEvent(new Event("change", { bubbles: true }));
              addLog("⚙ 切换难度为「" + opt.textContent.trim() + "」");
              lastClickAt = now;
              render(s);
              return;
            }
          }
        }

        // 点击最终「出征挑战」按钮
        const startBtn = document.querySelector("#dungeon-side, #dungeon-enter");
        if (startBtn && isVisible(startBtn)) {
          if (startBtn.disabled) {
            statusText = "⚠ 「出征挑战」按钮当前不可点（可能未解锁/缺前置/缺体力）";
          } else if (now - lastClickAt >= 1500) {
            statusText = "🚀 点击「出征挑战」进入副本…";
            if (safeClick(startBtn, "🚀 点击「出征挑战」" + (s.stageName ? " (" + s.stageName + ")" : ""))) {
              lastEnterAt = now;
            }
          }
        } else {
          statusText = "⚠ 未找到「出征挑战」按钮，请确认已选中副本";
        }
      }

      render(s);
    } catch (e) {
      lastErr = String(e && e.stack || e);
      statusText = "⚠ 运行异常：" + String(e && e.message || e);
      render();
    }
  }

  // 一键复制诊断信息
  function copyDiag() {
    const s = readState();
    const resBtns = s.resultEl
      ? Array.from(s.resultEl.querySelectorAll("button")).map(b => (b.textContent || "").trim() + (b.disabled ? "(dis)" : "")).join(", ")
      : "none";
    const startBtn = document.querySelector("#dungeon-side, #dungeon-enter");
    const txt = [
      "[余烬自动开本 v" + VER + "] on=" + cfg.on + " runs=" + runCount + " after=" + cfg.afterClear + " diff=" + cfg.difficulty + " minFatigue=" + cfg.minFatigue,
      "状态: playing=" + s.playing + " room=" + s.room + " mapOpen=" + s.mapOpen + " resultOpen=" + s.resultOpen + " captcha=" + s.captchaOpen,
      "资源: fatigue=" + s.fatigue + "/" + s.fatigueMax + " energy=" + s.energy + " stage=" + (s.stageName || "none"),
      "按钮: startBtn=" + (startBtn ? ((startBtn.textContent || "").trim() + (startBtn.disabled ? "(dis)" : "(ok)")) : "none") + " | resultBtns=[" + resBtns + "]",
      "提示: " + statusText + (lastErr ? " | err=" + lastErr : ""),
      "最近日志:\n" + logs.slice(-8).join("\n"),
    ].join("\n");
    try {
      navigator.clipboard.writeText(txt);
      addLog("📋 诊断信息已复制");
    } catch (e) {
      window.prompt("复制以下诊断信息：", txt);
    }
  }

  // 构建极简悬浮面板
  function mountUI() {
    if (document.getElementById("ew-auto-box")) return;
    const style = document.createElement("style");
    style.textContent = `
      #ew-auto-box{position:fixed;right:14px;bottom:14px;z-index:2147483000;width:276px;
        background:rgba(20,17,14,.94);color:#f3e6cf;border:1px solid #6b512c;border-radius:10px;
        font:12px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.55);user-select:none}
      #ew-auto-box.collapsed{width:auto}
      #ew-auto-hd{display:flex;align-items:center;gap:6px;padding:7px 10px;border-bottom:1px solid rgba(255,215,140,.14);cursor:move}
      #ew-auto-box.collapsed #ew-auto-hd{border-bottom:none}
      #ew-auto-hd b{color:#f5c36c;font-size:12.5px}
      #ew-auto-hd .ver{font-size:10px;color:#b89e74;background:rgba(255,255,255,.07);padding:1px 5px;border-radius:4px}
      #ew-auto-hd .sp{flex:1}
      #ew-auto-hd button{background:rgba(255,255,255,.08);color:#e6d4b3;border:none;border-radius:5px;padding:2px 7px;cursor:pointer;font-size:11px}
      #ew-auto-hd button:hover{background:rgba(255,255,255,.18)}
      #ew-auto-bd{padding:9px 10px;display:flex;flex-direction:column;gap:8px}
      #ew-auto-box.collapsed #ew-auto-bd{display:none}
      #ew-auto-toggle{width:100%;padding:8px;border:none;border-radius:7px;font-weight:700;font-size:13px;cursor:pointer;color:#fff;background:#b9731d}
      #ew-auto-toggle.on{background:#2d7d46}
      #ew-auto-status{padding:6px 8px;border-radius:6px;background:rgba(255,255,255,.06);font-size:11.5px;color:#f5d597;word-break:break-all}
      #ew-auto-status.warn{background:rgba(198,60,40,.28);color:#ffb4a8;border:1px solid rgba(255,100,80,.45)}
      .ew-row{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11.5px;color:#d6c4a4}
      .ew-row select,.ew-row input[type="number"]{background:#2a2219;color:#f3e6cf;border:1px solid #594324;border-radius:5px;padding:2px 5px;font-size:11.5px}
      .ew-stats{display:flex;justify-content:space-between;font-size:11px;color:#b9a585;padding:3px 2px;border-top:1px solid rgba(255,255,255,.08)}
      #ew-auto-logs{max-height:76px;overflow:auto;font-size:10.5px;color:#a89678;background:rgba(0,0,0,.25);border-radius:5px;padding:4px 6px;line-height:1.4}
    `;
    document.head.appendChild(style);

    const box = document.createElement("div");
    box.id = "ew-auto-box";
    if (cfg.collapsed) box.classList.add("collapsed");
    box.innerHTML = `
      <div id="ew-auto-hd">
        <b>余烬自动开本</b><span class="ver">v${VER}</span><span class="sp"></span>
        <button id="ew-btn-diag" title="复制诊断日志">诊断</button>
        <button id="ew-btn-fold">${cfg.collapsed ? "展开" : "收起"}</button>
      </div>
      <div id="ew-auto-bd">
        <button id="ew-auto-toggle">▶ 启动自动开本</button>
        <div id="ew-auto-status">待命</div>
        <div class="ew-row">
          <span>结算后动作</span>
          <select id="ew-sel-after">
            <option value="retry">再来一局（同图连刷）</option>
            <option value="next">优先下一关（推图）</option>
            <option value="town">返回城镇重开</option>
          </select>
        </div>
        <div class="ew-row">
          <span>副本难度</span>
          <select id="ew-sel-diff">
            <option value="keep">保持游戏当前</option>
            <option value="easy">简单</option>
            <option value="normal">普通</option>
            <option value="hard">困难</option>
          </select>
        </div>
        <div class="ew-row">
          <span>体力低于此值暂停</span>
          <input id="ew-inp-fat" type="number" min="0" max="600" style="width:62px">
        </div>
        <div class="ew-row">
          <label style="display:flex;align-items:center;gap:5px;cursor:pointer">
            <input id="ew-chk-beep" type="checkbox"> 验证码/停止时响铃提醒
          </label>
        </div>
        <div class="ew-stats">
          <span id="ew-st-runs">已开: 0 局</span>
          <span id="ew-st-fat">体力: -</span>
          <span id="ew-st-en">能量: -</span>
        </div>
        <div id="ew-auto-logs">暂无日志</div>
      </div>
    `;
    document.body.appendChild(box);

    // 控件绑定
    const $ = id => document.getElementById(id);
    $("ew-sel-after").value = cfg.afterClear;
    $("ew-sel-diff").value = cfg.difficulty;
    $("ew-inp-fat").value = cfg.minFatigue;
    $("ew-chk-beep").checked = !!cfg.beep;

    $("ew-auto-toggle").addEventListener("click", () => {
      cfg.on = !cfg.on;
      saveCfg();
      addLog(cfg.on ? "▶ 启动自动开本" : "■ 手动停止自动开本");
      if (cfg.on) tick();
    });
    $("ew-sel-after").addEventListener("change", e => { cfg.afterClear = e.target.value; saveCfg(); });
    $("ew-sel-diff").addEventListener("change", e => { cfg.difficulty = e.target.value; saveCfg(); });
    $("ew-inp-fat").addEventListener("change", e => { cfg.minFatigue = Math.max(0, parseInt(e.target.value, 10) || 0); saveCfg(); });
    $("ew-chk-beep").addEventListener("change", e => { cfg.beep = !!e.target.checked; saveCfg(); });
    $("ew-btn-diag").addEventListener("click", copyDiag);
    $("ew-btn-fold").addEventListener("click", () => {
      cfg.collapsed = !cfg.collapsed;
      saveCfg();
      box.classList.toggle("collapsed", cfg.collapsed);
      $("ew-btn-fold").textContent = cfg.collapsed ? "展开" : "收起";
    });

    // 简易拖拽
    let drag = null;
    $("ew-auto-hd").addEventListener("pointerdown", e => {
      if (e.target.tagName === "BUTTON") return;
      const r = box.getBoundingClientRect();
      drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
      box.style.right = "auto"; box.style.bottom = "auto";
      box.style.left = r.left + "px"; box.style.top = r.top + "px";
    });
    window.addEventListener("pointermove", e => {
      if (!drag) return;
      box.style.left = Math.max(0, Math.min(window.innerWidth - 80, e.clientX - drag.dx)) + "px";
      box.style.top = Math.max(0, Math.min(window.innerHeight - 40, e.clientY - drag.dy)) + "px";
    });
    window.addEventListener("pointerup", () => { drag = null; });
  }

  function render(s) {
    const tBtn = document.getElementById("ew-auto-toggle");
    if (!tBtn) return;
    tBtn.textContent = cfg.on ? "■ 自动开本中（点击停止）" : "▶ 启动自动开本";
    tBtn.classList.toggle("on", cfg.on);
    const stEl = document.getElementById("ew-auto-status");
    stEl.textContent = statusText;
    stEl.classList.toggle("warn", statusText.startsWith("⚠"));
    document.getElementById("ew-st-runs").textContent = "已开: " + runCount + " 局";
    if (s) {
      document.getElementById("ew-st-fat").textContent = "体力: " + (s.fatigue == null ? "-" : s.fatigue + "/" + s.fatigueMax);
      document.getElementById("ew-st-en").textContent = "能量: " + (s.energy == null ? "-" : s.energy);
    }
    const logEl = document.getElementById("ew-auto-logs");
    logEl.textContent = logs.length ? logs.slice(-6).reverse().join("\n") : "暂无日志";
  }

  // 启动
  function boot() {
    mountUI();
    setInterval(tick, 1200);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
