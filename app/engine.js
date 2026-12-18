"use strict";

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const VER = "2.31.0";
// S1 正式服开服时间：2026-12-17 20:00:00 (+08:00)；开服前 5 小时(15:00)进入「只卖不买防砸手清仓期」
const S1_LAUNCH_MS = Date.parse("2026-12-17T20:00:00+08:00");
const S1_LIQUIDATE_MS = S1_LAUNCH_MS - 5 * 3600 * 1000;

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
    const hudNodes = document.querySelectorAll(".player-card, #party-vitals .party-health");
    for (const h of hudNodes) {
      if (!isVis(h)) continue;
      const lvEl = h.querySelector(".level, .lv, .hero-lv, [class*='level'], [class*='lv']");
      const src = lvEl ? (lvEl.textContent || "") : (h.innerText || "");
      const m = src.match(/Lv\.?\s*(\d{1,2})(?!\d)/i);
      if (m) {
        const v = parseInt(m[1], 10);
        if (v >= 1 && v <= 99) heroLvs.push(v);
      }
      const hm = (h.innerText || "").match(/生命\s*(\d+)\s*\/\s*(\d+)|HP\s*(\d+)\s*\/\s*(\d+)/i);
      if (hm) {
        const curH = parseInt(hm[1] || hm[3] || "0", 10);
        const maxH = parseInt(hm[2] || hm[4] || "0", 10);
        if (maxH > 0) heroHpPcts.push(Math.round((curH / maxH) * 100));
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
      mapOpen, unlockedStages, lastNodeCleared, selectedDungeonId, selectedStageName, currentDiff, startBtnInfo,
      fatigue, fatigueMax, energy, heroLvs, heroHpPcts, disconnected, autoReconnecting,
    };
  });
}

async function closeWorkspaceModals(page) {
  try {
    await page.evaluate(() => {
      const btns = document.querySelectorAll('button[data-ws-go="close"][aria-label="关闭窗口"], button[data-mail-close], button.close-modal, [aria-label="关闭邮箱"], [aria-label="关闭窗口"], [aria-label*="关闭"], [role="dialog"][aria-label="交易"] button[aria-label*="关闭"], [role="dialog"][aria-label="交易"] .ex-close, [role="dialog"][aria-label="交易"] header button');
      for (const b of btns) {
        if (b.closest(".regional-map-modal")) continue;
        const t = (b.textContent || "").trim();
        if (b.matches('[aria-label*="关闭"], [data-ws-go="close"], [data-mail-close], .ex-close, .close-modal') || t === "×" || t === "✕") {
          try { b.click(); } catch (e) { }
        }
      }
      const txtBtns = Array.from(document.querySelectorAll('footer button, .modal button'));
      for (const b of txtBtns) {
        if (/^关闭窗口$|^关闭$/.test((b.textContent || "").trim()) && !b.disabled) {
          try { b.click(); } catch (e) { }
        }
      }
    });
    await page.waitForTimeout(350);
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

    const deployedCount = await page.evaluate(() =>
      document.querySelectorAll('aside.ws-roster button[data-ws-hero][data-member-role]:not([data-member-role="none"])').length
    );

    const wantSwapLineup = !ctx.cfg.s1LineupLongApplied;
    if (deployedCount < 4 || wantSwapLineup) {
      log(`👥 自动编满 S1 版本真神 3 保 1 阵容（磐玥主控+胧主C+祈禾+曜翎）…`);
      const editOk = await page.evaluate(() => {
        const b = document.querySelector('button[data-ws-party="edit"]');
        if (b && !b.disabled) { b.click(); return true; }
        return false;
      });
      if (editOk) {
        await page.waitForTimeout(500);
        const plan = [
          { id: "5", role: "lead" },      // 磐玥（主控前排坦+盾奶）
          { id: "3", role: "companion" }, // 胧（版本单核94%伤害主C）
          { id: "7", role: "companion" }, // 祈禾（治疗回能辅助）
          { id: "4", role: "companion" }, // 曜翎（辅助+治疗）
        ];
        const keepIds = plan.map(x => x.id);
        // 先把不在目标阵容里的旧队友下阵，腾出 4 人位置
        await page.evaluate((keep) => {
          const cards = Array.from(document.querySelectorAll('#party-grid article.hero-card[data-hero]'));
          for (const c of cards) {
            const hid = c.getAttribute("data-hero") || "";
            const sel = c.getAttribute("data-selected") || "none";
            if (!keep.includes(hid) && sel !== "none") {
              const rm = c.querySelector(".hero-card-actions button.hero-remove, .hero-card-actions button[data-action='remove'], .hero-card-actions button.hero-companion, .hero-card-actions button");
              if (rm && !rm.disabled && /下阵|移除|取消|已上阵|队友/.test((rm.textContent || "").trim())) rm.click();
            }
          }
        }, keepIds);
        await page.waitForTimeout(350);
        for (const p of plan) {
          await page.evaluate((item) => {
            const rb = document.querySelector(`aside.ws-roster button[data-ws-hero="${item.id}"]`);
            if (rb) rb.click();
          }, p);
          await page.waitForTimeout(250);
          await page.evaluate((item) => {
            const card = document.querySelector(`#party-grid article.hero-card[data-hero="${item.id}"]`);
            if (!card) return;
            const cur = card.getAttribute("data-selected");
            if (item.role === "lead" && cur !== "leader") {
              const btn = card.querySelector(".hero-card-actions button.hero-lead");
              if (btn && !btn.disabled) btn.click();
            } else if (item.role === "companion" && cur === "none") {
              const btn = card.querySelector(".hero-card-actions button.hero-companion");
              if (btn && !btn.disabled) btn.click();
            }
          }, p);
          await page.waitForTimeout(250);
        }
        await page.evaluate(() => {
          const save = document.querySelector('button#party-confirm[data-ws-party="save"]');
          if (save && !save.disabled) save.click();
        });
        await page.waitForTimeout(600);
        ctx.cfg.s1LineupLongApplied = true;
        ctx.saveConfig();
        ctx.runtime.wantManualPrepare = true;
        log("✅ 已自动换阵并保存「磐玥主控 + 胧 + 祈禾 + 曜翎」（马上自动全队整备配装加点！）");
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

    // v2.28.0 一次性自动配置 S1 3保1最优「电路战术」：
    //  - 胧(3) & 磐玥(5) → 先点「恢复当前角色推荐」再切「贴身压制」（贴脸聚怪+吸血爆发/前排嘲讽抗伤）
    //  - 祈禾(7) & 曜翎(4) → 先点「恢复当前角色推荐」再切「守护协作」（贴身保人治疗+全程增益）
    if (!ctx.cfg.s1TacticsApplied) {
      const openedTac = await page.evaluate(() => {
        const tb = document.querySelector('.ws-tabs button[data-ws-go="tactics"]');
        if (tb && !tb.disabled) { tb.click(); return true; }
        return false;
      });
      if (openedTac) {
        await page.waitForTimeout(650);
        const plan = [
          { id: "3", name: "胧", tactic: "贴身压制" },
          { id: "5", name: "磐玥", tactic: "贴身压制" },
          { id: "7", name: "祈禾", tactic: "守护协作" },
          { id: "4", name: "曜翎", tactic: "守护协作" },
        ];
        let appliedCnt = 0;
        for (const h of plan) {
          const pickedHero = await page.evaluate((hid) => {
            const hb = document.querySelector(`aside.ws-roster button[data-ws-hero="${hid}"]`);
            if (hb) { hb.click(); return true; }
            return false;
          }, h.id);
          if (!pickedHero) continue;
          await page.waitForTimeout(350);
          await page.evaluate((wantTac) => {
            // 1) 先点「恢复当前角色推荐」重置出最优技能释放/回蓝/回血优先级
            const resetBtn = Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /恢复当前角色推荐/.test((b.textContent || "").trim()));
            if (resetBtn) resetBtn.click();
            // 2) 尝试切到目标战术倾向（支持 button / label / select）
            const tacBtn = Array.from(document.querySelectorAll("button, label")).find(el => !el.disabled && new RegExp("^" + wantTac + "$").test((el.textContent || "").trim()));
            if (tacBtn) tacBtn.click();
            const sels = Array.from(document.querySelectorAll("select"));
            for (const sel of sels) {
              const opt = Array.from(sel.options).find(o => (o.textContent || "").includes(wantTac));
              if (opt && sel.value !== opt.value) {
                sel.value = opt.value;
                sel.dispatchEvent(new Event("change", { bubbles: true }));
              }
            }
          }, h.tactic);
          await page.waitForTimeout(300);
          const saved = await page.evaluate(() => {
            const sb = Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /保存战术/.test((b.textContent || "").trim()));
            if (sb) { sb.click(); return true; }
            return false;
          });
          if (saved) appliedCnt++;
          await page.waitForTimeout(400);
        }
        if (appliedCnt > 0) {
          ctx.cfg.s1TacticsApplied = true;
          ctx.saveConfig();
          log(`🧠 [最优电路战术] 已为全队 ${appliedCnt} 人自动配好最优战术（胧/磐玥：贴身压制 · 祈禾/曜翎：守护协作）！`);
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
  const { page, cfg, log } = ctx;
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
        const confirmBtn = btns.find(b => /^(确认操作|确认回收|确认出售|确认交易|确认购买|确认应用|确认批量回收|确认|确定)$/.test((b.textContent || "").trim()));
        const cancelBtn = btns.find(b => /^取消$/.test((b.textContent || "").trim()));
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
        return "";
      }, allowConfirm);
    };

    const counts = { 元素: 0, 配装: 0, 技能: 0, 天赋: 0 };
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

        for (const hid of heroIds) {
          await page.evaluate((id) => {
            const hb = document.querySelector(`aside.ws-roster button[data-ws-hero="${id}"]`);
            if (hb) hb.click();
          }, hid);
          await page.waitForTimeout(350);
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

          // v2.26.1 技能点兜底：点了「一键技能」(#quick-prepare-skills) 后，若该英雄仍有未分配技能点/可升级技能按钮，循环自动点「学习/升级/+1」！
          if (t.go === "skills") {
            for (let k = 0; k < 8; k++) {
              const up = await page.evaluate(() => {
                const root = document.querySelector("#skills-modal, .skills-panel, [data-ws-panel='skills']") || document;
                const cand = Array.from(root.querySelectorAll("button")).find(b => {
                  if (b.disabled || b.hidden) return false;
                  const st = window.getComputedStyle(b);
                  if (st.display === "none" || st.visibility === "hidden") return false;
                  const r = b.getBoundingClientRect();
                  if (r.width <= 0 || r.height <= 0) return false;
                  const txt = (b.textContent || "").trim();
                  if (/重置|遗忘|返还|卸下|取消|关闭|reset|一键/i.test(txt)) return false;
                  if (b.hasAttribute("data-skill-upgrade") || b.hasAttribute("data-skill-learn")) return true;
                  return /^(学习|升级|习得|点亮|提升|\+1)/.test(txt);
                });
                if (cand) { cand.click(); return (cand.textContent || "").trim() || "skill"; }
                return "";
              });
              if (!up) break;
              await page.waitForTimeout(300);
              await dismissConfirmPopup(true);
              counts.技能++;
              await page.waitForTimeout(350);
            }
          }

          // 天赋兜底：若点了「一键天赋」后仍有未分配天赋点，循环点亮 #career-talents 内所有可学节点（顺手完成「修习天赋 0.1金」！）
          if (t.go === "career") {
            for (let k = 0; k < 6; k++) {
              const learned = await page.evaluate(() => {
                const root = document.querySelector("#career-talents") || document.querySelector("#career-modal") || document;
                const cand = Array.from(root.querySelectorAll("button")).find(b => {
                  if (b.disabled || b.hidden) return false;
                  const st = window.getComputedStyle(b);
                  if (st.display === "none" || st.visibility === "hidden") return false;
                  const r = b.getBoundingClientRect();
                  if (r.width <= 0 || r.height <= 0) return false;
                  const txt = (b.textContent || "").trim();
                  if (/重置|遗忘|返还|reset|关闭|取消|选择职业|转职/i.test(txt)) return false;
                  if (b.hasAttribute("data-career-learn") || b.hasAttribute("data-talent-learn") || b.hasAttribute("data-learn")) return true;
                  return /^(学习|修习|点亮|升级|激活|\+1|习得)/.test(txt);
                });
                if (cand) { cand.click(); return (cand.textContent || "").trim() || "node"; }
                return "";
              });
              if (!learned) break;
              await page.waitForTimeout(300);
              await dismissConfirmPopup(true);
              counts.天赋++;
              await page.waitForTimeout(350);
            }
          }
        }
      }
      log(`🛠 全队 ${heroIds.length} 人自动整备完成（元素:${counts.元素} · 配装:${counts.配装} · 技能:${counts.技能} · 天赋:${counts.天赋}）`);

      // v2.27.0 自动给主 C「胧」(heroId=3) 强化武器至 +5（严格仅花铜币 ≤1500、不碰金币遗珍、不超 +5 防掉级！）
      const curCopEnh = Number((ctx.runtime.marketData && ctx.runtime.marketData.copper) || 0);
      if (curCopEnh >= 800 && Date.now() - (ctx.runtime._lastEnhanceAt || 0) > 600000) {
        ctx.runtime._lastEnhanceAt = Date.now();
        try {
          await page.evaluate(() => {
            const gTab = document.querySelector('.ws-tabs button[data-ws-go="gear"]');
            if (gTab && !gTab.disabled) gTab.click();
          });
          await page.waitForTimeout(550);
          const selLong = await page.evaluate(() => {
            const hb = document.querySelector('aside.ws-roster button[data-ws-hero="3"]')
              || Array.from(document.querySelectorAll('aside.ws-roster button')).find(b => /胧/.test((b.getAttribute("title") || "") + (b.textContent || "")));
            if (hb) { hb.click(); return true; }
            return false;
          });
          if (selLong) {
            await page.waitForTimeout(450);
            const clickedWep = await page.evaluate(() => {
              const slot = document.querySelector('[data-slot="weapon"], [data-equip-slot="weapon"], button[aria-label*="武器"], button[title*="武器"]')
                || Array.from(document.querySelectorAll('.equipped-slot, .gear-slot, .ws-slot, button')).find(el => {
                  const r = el.getBoundingClientRect();
                  if (r.width < 24 || r.height < 24 || r.width > 220) return false;
                  return /武器|主手/.test((el.getAttribute("aria-label") || "") + (el.getAttribute("title") || "") + (el.textContent || ""));
                });
              if (slot) { slot.click(); return true; }
              return false;
            });
            if (clickedWep) {
              await page.waitForTimeout(500);
              await page.evaluate(() => {
                const fTab = Array.from(document.querySelectorAll('button, [role="tab"]')).find(b => !b.disabled && /^强化$/.test((b.textContent || "").trim()));
                if (fTab) fTab.click();
              });
              await page.waitForTimeout(450);
              let enhDone = 0;
              for (let step = 0; step < 3; step++) {
                const check = await page.evaluate(() => {
                  const box = document.querySelector('#forge-inline') || document.querySelector('.item-detail, .gear-detail, .ws-detail') || document.body;
                  const txt = (box.textContent || "").replace(/\s+/g, " ");
                  // 绝不碰金币强化（遗珍装备），且已有强化 ≥ +5 即停手防掉级！
                  if (/金币|gold/i.test(txt) && !/铜币|铜钱/.test(txt)) return { ok: false, reason: "gold_only" };
                  const lvM = txt.match(/强化\s*\+(\d+)\s*→\s*\+(\d+)/) || txt.match(/\+(\d+)/);
                  const curLv = lvM ? parseInt(lvM[1], 10) : 0;
                  if (curLv >= 5) return { ok: false, reason: "max_safe_lv", curLv };
                  const costM = txt.match(/(\d[\d,]*)\s*(?:铜币|铜钱)/);
                  const cost = costM ? parseInt(costM[1].replace(/,/g, ""), 10) : 0;
                  if (cost > 1500) return { ok: false, reason: "too_expensive", cost };
                  const btn = Array.from(box.querySelectorAll("button")).find(b => !b.disabled && !b.hidden && b.getBoundingClientRect().width > 20 && /^(强化|强化装备|立即强化|开始强化)$/.test((b.textContent || "").trim()));
                  if (!btn) return { ok: false, reason: "no_btn", curLv };
                  btn.click();
                  return { ok: true, curLv, cost };
                });
                if (!check.ok) break;
                await page.waitForTimeout(400);
                await dismissConfirmPopup(true);
                enhDone++;
                await page.waitForTimeout(600);
              }
              if (enhDone > 0) {
                log(`🔨 [主C武器强化] 已自动为主 C「胧」强化武器 ${enhDone} 次（安全铜币档 ≤+5），推图输出再提一截！`);
              }
            }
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

      const dynThreshold = bagInfo ? Math.min(cfg.salvageThreshold || 240, Math.max(15, Math.floor(bagInfo.max * 0.72))) : 0;
      const shouldSalvage = wasForced || !bagInfo || bagInfo.used >= dynThreshold;
      const includeBlue = wasForced || !bagInfo || (bagInfo.max > 0 && bagInfo.used >= Math.floor(bagInfo.max * 0.80));
      if (shouldSalvage) {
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

          // v2.9.9 终极官方流程：按品质筛选 #bag-quality (普通/精良/稀有) → 点 #multi-sale-all (跨全部页一键全选可回收装，自动跳过已装备/锁定/绑定！) → 点右侧「回收 · N 铜钱」→ 点二次确认！
          const rarities = includeBlue ? ["common", "fine", "rare"] : ["common", "fine"];
          const rarLabel = { common: "白装", fine: "绿装", rare: "蓝装" };
          let totalBatches = 0;
          for (const rar of rarities) {
            await dismissConfirmPopup(false);
            // 先清空上次勾选
            await page.evaluate(() => { const cl = document.querySelector("#multi-sale-clear"); if (cl && !cl.disabled) cl.click(); });
            await page.waitForTimeout(200);
            // 优先通过可见的「品质」选择器按钮切品质（兼容 select-picker.mjs），兜底直接改 #bag-quality
            const setOk = await page.evaluate(async (val) => {
              const qBtn = Array.from(document.querySelectorAll("#inventory-panel button, button"))
                .find(b => !b.disabled && !b.hidden && /^(品质|全部品质|普通|精良|稀有|史诗|传说)/.test((b.textContent || "").trim()) && b.getBoundingClientRect().width > 0);
              if (qBtn) {
                qBtn.click();
                await new Promise(r => setTimeout(r, 250));
                const opt = document.querySelector(`.ew-select-picker button[role="option"][data-value="${val}"]`);
                if (opt && !opt.disabled) { opt.click(); return true; }
                const xBtn = document.querySelector('.ew-select-picker button[aria-label="取消"], .ew-select-picker header button');
                if (xBtn) xBtn.click();
              }
              const sel = document.querySelector("#bag-quality");
              if (!sel) return false;
              sel.value = val;
              sel.dispatchEvent(new Event("input", { bubbles: true }));
              sel.dispatchEvent(new Event("change", { bubbles: true }));
              return true;
            }, rar);
            if (!setOk) break;
            await page.waitForTimeout(450);

            // 点击 #multi-sale-all（选择当前筛选全部页的可回收装备）
            const selInfo = await page.evaluate(() => {
              const btn = document.querySelector("#multi-sale-all");
              if (!btn || btn.disabled) return { clicked: false, summary: "" };
              btn.click();
              return { clicked: true, summary: (document.querySelector("#multi-sale small")?.textContent || "").trim() };
            });
            if (!selInfo.clicked) continue;
            await page.waitForTimeout(450);

            const afterSummary = await page.evaluate(() => (document.querySelector("#multi-sale small")?.textContent || "").trim());
            const mCnt = afterSummary.match(/已选\s*(\d+)/);
            const picked = mCnt ? parseInt(mCnt[1], 10) : 0;
            if (picked <= 0) continue;

            // 点击右下角多选操作区的「回收 · N 铜钱」按钮
            const soldText = await page.evaluate(() => {
              const btns = Array.from(document.querySelectorAll("button")).filter(b => {
                if (b.disabled || b.hidden) return false;
                const st = window.getComputedStyle(b);
                if (st.display === "none" || st.visibility === "hidden") return false;
                const r = b.getBoundingClientRect();
                return r.width > 0 && r.height > 0;
              });
              const okBtn = btns.find(b => /^回收\s*·\s*\d+/.test((b.textContent || "").trim()));
              if (okBtn) { okBtn.click(); return (okBtn.textContent || "").trim(); }
              return "";
            });
            if (soldText) {
              await page.waitForTimeout(550);
              const popRes = await dismissConfirmPopup(true);
              if (!popRes && !ctx.runtime._recycleConfirmDiag) {
                ctx.runtime._recycleConfirmDiag = true;
                await captureDebug(ctx, "recycle_confirm_miss");
              }
              totalBatches++;
              log(`💰 [按品质全页回收] ${rarLabel[rar] || rar} ×${picked} 件（${soldText} · 确认=${popRes || "无弹窗"}）！`);
              await page.waitForTimeout(900);
            }
          }

          // 恢复品质筛选为「全部品质」并退出多选模式
          await page.evaluate(() => {
            const sel = document.querySelector("#bag-quality");
            if (sel && sel.value !== "all") { sel.value = "all"; sel.dispatchEvent(new Event("change", { bubbles: true })); }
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

    // v2.8.2: 严格只点「领取奖励」(绝不点「去邮箱领取」，否则会提前关闭向导窗口漏领后面的项！)
    const guideScan = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll(".ew-guide-reward-row"));
      const claimable = [];
      let hasMailed = false;
      for (const r of rows) {
        const btn = r.querySelector("button");
        const bt = (btn && btn.textContent || "").trim();
        if (btn && !btn.disabled && /^领取奖励$/.test(bt)) {
          const nm = (r.querySelector("strong")?.textContent || "").trim();
          const amt = (r.querySelector("b")?.textContent || "").trim();
          claimable.push(nm + "(" + amt + ")");
        } else if (btn && /去邮箱领取/.test(bt)) {
          hasMailed = true;
        }
      }
      return { claimable, hasMailed };
    });

    for (let i = 0; i < guideScan.claimable.length; i++) {
      await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll(".ew-guide-reward-row button"))
          .find(b => !b.disabled && /^领取奖励$/.test((b.textContent || "").trim()));
        if (btn) btn.click();
      });
      await page.waitForTimeout(1000);
    }

    if (guideScan.claimable.length > 0 || guideScan.hasMailed) {
      if (guideScan.claimable.length > 0) {
        log(`🎁 「启程奖励」自动领完 ${guideScan.claimable.length} 项：${guideScan.claimable.join("、")}！（马上自动去邮箱收奖励）`);
      }
      runtime.lastMailCheckAt = 0; // 立刻触发邮箱收取
      runtime._forceMailOnce = true;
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

async function autoBuyAndUseFatigueCard(ctx) {
  const { page, runtime, log } = ctx;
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
    }

    const closeDepartModal = async () => {
      await page.evaluate(() => {
        const cb = document.querySelector(".regional-map-modal button.close-modal");
        if (cb && !cb.disabled) cb.click();
      });
      await closeWorkspaceModals(page);
    };

    const info = await page.evaluate(() => {
      const row = document.querySelector('[data-supply-row="fatigue"]');
      if (!row) return null;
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

    if (!info) {
      await captureDebug(ctx, "dungeon_fatigue_row_missing");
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
      // v2.23.0 左脚踩右脚飞轮：金币不留底压舱（≥0.20金立刻买体力卡冲级！）；若金币 < 0.20 但经商铜钱够补齐差额（留 ≥1,500 铜继续滚雪球），立刻自动买金→买体力卡无缝续冲！
      if (curGoldBal < 0.20) {
        const curCopNow = Number((runtime.marketData && runtime.marketData.copper) || 0);
        const gpNow = Number((runtime.marketData && runtime.marketData.goldPool && runtime.marketData.goldPool.price) || 0);
        const needGold = Math.max(0.02, Math.ceil((0.205 - curGoldBal) * 100) / 100);
        if (gpNow > 0 && curCopNow >= needGold * gpNow * 1.15 + 1500) {
          log(`🔄 [左脚踩右脚] 金币 (${curGoldBal.toFixed(2)} < 0.20) 不够买体力卡，但经商铜钱充足 (${Math.round(curCopNow)} 铜)，自动换购 ${needGold} 金币续买体力卡冲级！`);
          await closeDepartModal();
          const boughtGold = await executeResourceTradeDOM(ctx, "gold", "金币", "buy", needGold);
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
      for (const mLv of [4, 8, 20, 30]) {
        if (maxLv >= mLv && !runtime.milestoneNotified["lv" + mLv]) {
          runtime.milestoneNotified["lv" + mLv] = true;
          const tip = mLv === 20 ? "★ 英雄已达 Lv.20！记得去城镇【转职 + 本命觉醒】战力大涨！"
            : mLv === 30 ? "★ 英雄已达 Lv.30！记得解锁转职【奥义】！"
              : `★ 英雄已达 Lv.${mLv}！记得点核心技能/元素被动！`;
          log(tip);
          if (mLv >= 20) triggerBeep(`达到 Lv.${mLv}`);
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
      runtime.fsm = "WAIT_LOGIN";
      runtime.alertLevel = "normal";
      runtime.status = "⏳ 等待在游戏窗口完成扫码登录…";
      return;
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

    // ① 最高优先级护栏：人机验证弹窗（绝不触碰、立刻全局禁点+响铃；超 5 分钟无人操作自动切「无人值守经商模式」，验证自然超时后不再反复出征，通宵经商赚钱！）
    if (s.captchaOpen) {
      runtime.fsm = "CAPTCHA_WAIT";
      runtime.alertLevel = "danger";
      if (!runtime.captchaSince) runtime.captchaSince = now;
      const waitMin = Math.floor((now - runtime.captchaSince) / 60000);
      if (!runtime.captchaAlerted) {
        runtime.captchaAlerted = true;
        triggerBeep("人机验证");
        log(`⚠ 检测到出征前人机验证 (${s.captchaStage})，程序已全面停手等待人工通过`, "WARN");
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

      const isDefeat = /挑战失败|战败|失败|全灭|defeat|failed/i.test(s.resultText);
      runtime.status = isDefeat ? "💥 本局挑战失败，正在自动降级防翻车…" : "🏁 副本通关结算中，准备续下一局…";

      if (now - runtime.resultSeenAt >= 1500 && now - runtime.lastClickAt >= 3000) {
        if (isDefeat) {
          runtime.failCount++;
          if (cfg.difficulty === "hard") {
            cfg.difficulty = "normal";
            saveConfig();
            log("⚠ 困难本翻车！已自动降级为【普通难度】防烧整备包", "WARN");
          } else if (runtime.activeDungeonId) {
            const avgLv = s.heroLvs.length ? (Math.round((s.heroLvs.reduce((a, b) => a + b, 0) / s.heroLvs.length) * 10) / 10) : (runtime.lastKnownAvgLv || 0);
            runtime.failedStages[runtime.activeDungeonId] = { at: nowStr(), failAtMs: now, winCountAtFail: runtime.winCount, failAvgLv: avgLv, name: runtime.activeStageName };
            log(`⚠ 关卡「${runtime.activeStageName || runtime.activeDungeonId}」在均级 Lv.${avgLv || "?"} 挑战失败！锁定待升级后再冲，先退回上一关稳刷`, "WARN");
          }
          const clicked = await clickResultButton(ctx, s.resultButtons, "town");
          if (clicked) {
            runtime.lastClickAt = now;
            runtime.resultSeenAt = 0;
            runtime.resultUnknownDumped = false;
            return;
          }
        } else {
          runtime.winCount++;
          const needFat = cfg.difficulty === "hard" ? 25 : cfg.minFatigue;
          const duePrep = (cfg.autoPrepare || cfg.autoSalvage) && (runtime.runCount - (runtime.lastPrepareRun || 0) >= Math.max(1, cfg.prepareEveryRuns || 3));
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

    // ②-B 回城汇总弹窗 (.br-return-overlay：「胜利/失败 本次出征汇总」) → 统计胜负并自动点「确认」关闭！
    if (s.returnSummaryOpen) {
      const isFail = /失败|战败|全灭|defeat|failed/i.test(s.returnSummaryTitle || "");
      if (now - runtime.lastClickAt >= 1200) {
        const closed = await page.evaluate(() => {
          const btn = document.querySelector(".br-return-overlay button.br-return-done, .br-return-overlay button.br-return-close");
          if (btn && !btn.disabled) { btn.click(); return true; }
          return false;
        });
        if (closed) {
          runtime.lastClickAt = now;
          if (isFail) {
            runtime.failCount++;
            runtime._normalWinStreak = 0;
            if (cfg.difficulty === "hard") {
              cfg.difficulty = "normal";
              runtime._hardFailAt = now;
              saveConfig();
              log("⚠ 困难本汇总判定失败，自动降级为普通难度（30分钟后再试升困难）", "WARN");
            } else if (runtime.activeDungeonId) {
              const avgLv = runtime.lastKnownAvgLv || 0;
              runtime.failedStages[runtime.activeDungeonId] = { at: nowStr(), failAtMs: now, winCountAtFail: runtime.winCount, failAvgLv: avgLv, name: runtime.activeStageName };
              log(`⚠ 「${runtime.activeStageName || runtime.activeDungeonId}」在均级 Lv.${avgLv || "?"} 挑战失败！锁定待全队升级后再冲，先退回上一关稳刷`, "WARN");
            }
          } else {
            runtime.winCount++;
            // v2.26.0 智能自动升「困难」吃双倍经验/铜钱：当下一关暂时打不过、在当前稳刷关普通模式已连胜 ≥2 局且距上次困难翻车超 30 分钟，自动升「困难」试打！
            if (cfg.difficulty === "normal") {
              runtime._normalWinStreak = (runtime._normalWinStreak || 0) + 1;
              const hasBlockedNext = Object.keys(runtime.failedStages || {}).length > 0;
              if (hasBlockedNext && runtime._normalWinStreak >= 2 && now - (runtime._hardFailAt || 0) > 1800000) {
                cfg.difficulty = "hard";
                runtime._normalWinStreak = 0;
                saveConfig();
                log("🔥 [智能升困难] 当前稳刷关普通模式已连胜，自动升档试打「困难模式」吃高倍经验与铜钱！（打不过会自动降回普通）");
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
              kitGot = await executeResourceTradeDOM(ctx, kit.id, kit.name, "buy", buyN);
              if (kitGot) log(`✅ [整备包补充] 已从市场购入「${kit.name}」×${buyN}，立刻继续冲困难本！`);
            }
          }
        }
        // 方案 B：市场没货时，去「工坊」直接搜索并自动合成 5 个（材料不够则尝试合成 1 个）！
        if (!kitGot) {
          kitGot = await executeCraftArbDOM(ctx, kit.name, 5);
          if (!kitGot) kitGot = await executeCraftArbDOM(ctx, kit.name, 1);
          if (kitGot) log(`✅ [整备包合成] 已在工坊自动合成「${kit.name}」，立刻继续冲困难本！`);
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

        const res = await page.evaluate((forceAi) => {
          const btns = Array.from(document.querySelectorAll("button")).filter(b => !b.hidden && window.getComputedStyle(b).display !== "none");
          const buyBtn = btns.find(b => /^直接购买$/.test((b.textContent || "").trim()));
          const dlg = buyBtn ? (buyBtn.closest('[role="dialog"], .modal, section, form') || document.body) : document.body;
          const dlgTxt = ((dlg && dlg.innerText) || "") + "\n" + ((document.body && document.body.innerText) || "");
          const qtyInp = (dlg && dlg.querySelector('input[type="number"], input')) || document.querySelector('input[type="number"]');
          const qtyVal = qtyInp ? parseInt(qtyInp.value || "0", 10) : 0;
          const canBuy = !forceAi && !!(buyBtn && !buyBtn.disabled && buyBtn.getAttribute("aria-disabled") !== "true" && !/铜钱不足|无法购买/.test(dlgTxt) && qtyVal >= 1);
          if (canBuy) {
            // 每次按需最多买 10 点电路能量（够打 5 局，绝不梭哈铜钱！）
            if (qtyInp && qtyVal > 10) {
              const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
              if (setter) setter.call(qtyInp, "10");
              else qtyInp.value = "10";
              qtyInp.dispatchEvent(new Event("input", { bubbles: true }));
              qtyInp.dispatchEvent(new Event("change", { bubbles: true }));
            }
            buyBtn.click();
            return "buy";
          }
          const aiBtn = btns.find(b => !b.disabled && /手动.*队友.*AI.*继续出征|继续出征/.test((b.textContent || "").trim()));
          if (aiBtn) {
            aiBtn.click();
            return "ai";
          }
          return "";
        }, (runtime._energyBuyFailStreak || 0) >= 3);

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
            log(`⚠ 点击「直接购买」后 3s 未出现确认框（连续第 ${runtime._energyBuyFailStreak} 次），稍后重试或兜底`, "WARN");
          }
        } else if (res === "ai") {
          runtime._energyBuyFailStreak = 0;
          runtime.enteringUntil = now + 6000;
          runtime._enteredManualAt = now;
          log("⚡ 检测到「电路能量不足」且无法购买，自动点击「手动 + 队友 AI 继续出征」不卡死！");
        }
      }
      return;
    } else {
      runtime._energyBuyFailStreak = 0;
    }

    // ③ 副本战斗中
    if (s.inDungeon) {
      runtime.fsm = "IN_DUNGEON";
      runtime.alertLevel = "normal";
      const elapsedSec = runtime.dungeonStartAt ? Math.floor((now - runtime.dungeonStartAt) / 1000) : 0;
      const mm = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
      const ss = String(elapsedSec % 60).padStart(2, "0");
      runtime.status = `⚔ 副本自动战斗中（房间 #${s.room} · ${runtime.activeStageName || ""} · ${mm}:${ss}）`;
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
      if (now < runtime.enteringUntil) {
        runtime.fsm = "ENTERING";
        runtime.alertLevel = "normal";
        runtime.status = "⏳ 已点击出征，等待进入副本…";
        return;
      }

      // v2.10.7 S1 启动应急加油站：当电路能量 < 2 且铜钱 < 300 且金币 >= 0.1 时，自动卖出 0.05 金币换铜钱（30分钟最多1次），保证永远不断电路全自动冲级！
      if (!s.mapOpen && !s.resultOpen && s.energy !== null && s.energy < 2 && Number(runtime.marketData.copper || 0) < 300 && Number(runtime.marketData.goldBalance || 0) >= 0.1 && now - (runtime._lastEmergencyGoldSellAt || 0) > 1800000) {
        runtime._lastEmergencyGoldSellAt = now;
        runtime.fsm = "PREFLIGHT";
        runtime.status = "💰 能量与铜钱不足，自动卖 0.05 金币换启动铜钱买电路能量…";
        log("💰 [应急启动] 当前电路能量不足且铜钱为 0，自动卖出 0.05 金币换铜钱买电路能量（开服能量仅 ~73 铜/个）！");
        const ok = await executeResourceTradeDOM(ctx, "gold", "金币", "sell", 0.05);
        if (ok) {
          log("✅ [应急启动] 0.05 金币已换成铜钱！立刻买电路能量全自动开荒！");
          runtime.lastMarketPollAt = 0;
        } else {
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

      // 进城自动巡检「游戏向导 → 启程奖励」（每 5 分钟一次，或在 v2.8.2 首次热更后立即执行一次！）
      if (!s.mapOpen && !s.resultOpen && (!runtime._guideV282Done || now - (runtime._lastGuideCheckAt || 0) > 300000)) {
        runtime.fsm = "PREFLIGHT";
        runtime.status = "📘 巡检「游戏向导 → 启程奖励」领奖励…";
        runtime._guideV282Done = true;
        runtime._lastGuideCheckAt = now;
        await autoCheckGuide(ctx);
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

      if (cfg.autoParty4 && (!runtime.partyCheckedOnce || !cfg.s1LineupLongApplied || !cfg.s1TacticsApplied) && !s.mapOpen) {
        runtime.fsm = "PREFLIGHT";
        runtime.status = "👥 自动编队（磐玥+胧+祈禾+曜翎）与电路自动控制…";
        runtime.partyCheckedOnce = true;
        await autoSetupPartyAndCircuit(ctx);
        return;
      }

      const needPrep = runtime.wantManualPrepare ||
        ((cfg.autoPrepare || cfg.autoSalvage) && (runtime.runCount - runtime.lastPrepareRun >= Math.max(1, cfg.prepareEveryRuns || 3)));
      if (needPrep && !s.mapOpen) {
        runtime.fsm = "PREPARE";
        runtime.status = "🛠 正在全队一键配装/加点/检查清包…";
        runtime.wantManualPrepare = false;
        runtime.lastPrepareRun = runtime.runCount;
        await autoPrepareAndSalvage(ctx);
        return;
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
        // v2.19.8 永动机自动续体力卡：开启开关且距上次检查 ≥15 分钟，先免费用库存重置卡；无库存且金币 ≥ 0.29（留 ≥0.10 金压舱）再自动花 0.20 金买卡并使用！
        if (runtime._fatCardVer !== VER) { runtime._fatCardVer = VER; runtime._lastFatigueCardAt = 0; }
        if (cfg.autoBuyFatigueCard && now - (runtime._lastFatigueCardAt || 0) > 900000) {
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

      if (cfg.mode === "push" && s.unlockedStages.length > 0) {
        // v2.10.4 跨章自动推进：按真实章节顺序 town(1)→flame(2)→frost(3)→wind(4)→moon(5)→star(6)→holy(7)→paladin(8)→forge(9) 精确切入下一章，避免误点未解锁的 forge！
        if (s.lastNodeCleared && now - (runtime._lastChapterCheckAt || 0) > 120000) {
          runtime._lastChapterCheckAt = now;
          const moved = await page.evaluate(async () => {
            const curTitle = (document.querySelector("#map-title")?.textContent || "").trim();
            const backBtn = document.querySelector("#chapter-world-back");
            if (!backBtn || backBtn.disabled) return null;
            backBtn.click();
            await new Promise(r => setTimeout(r, 600));
            const atlas = document.querySelector("#world-atlas-modal:not([hidden])");
            if (!atlas) return null;
            const ORDER = ["town", "flame", "frost", "wind", "moon", "star", "holy", "paladin", "forge", "lastlight"];
            const curIdx = /雾川|归航/.test(curTitle) ? 0
              : /熔岩|炉灯|灰烬/.test(curTitle) ? 1
              : /冰霜|雪炉|雪岭/.test(curTitle) ? 2
              : /风之城|听岚|青燕/.test(curTitle) ? 3
              : /月泊/.test(curTitle) ? 4
              : /星栖/.test(curTitle) ? 5
              : /鹿荫/.test(curTitle) ? 6
              : /誓垒/.test(curTitle) ? 7
              : /机轮/.test(curTitle) ? 8 : 0;
            // 从下一章开始往后尝试（优先进入 curIdx + 1，确认点击 #atlas-chapter 后 #map-title 真的变化了！）
            for (let idx = curIdx + 1; idx < ORDER.length; idx++) {
              const targetId = ORDER[idx];
              const reg = atlas.querySelector(`[data-region="${targetId}"]`);
              if (!reg || reg.disabled) continue;
              reg.click();
              await new Promise(r => setTimeout(r, 300));
              const enterBtn = atlas.querySelector("#atlas-chapter");
              const bt = (enterBtn && enterBtn.textContent || "").trim();
              if (enterBtn && !enterBtn.disabled && !/未解锁|锁定|lock/i.test(bt)) {
                enterBtn.click();
                await new Promise(r => setTimeout(r, 700));
                const newTitle = (document.querySelector("#map-title")?.textContent || "").trim();
                if (newTitle && newTitle !== curTitle) {
                  return { switched: true, region: targetId, title: newTitle };
                }
                // 若没切过去说明该章实际未解锁，重新打开或停止继续往高章试
                break;
              }
            }
            const closeBtn = atlas.querySelector("button.close-modal, [aria-label*='关闭']");
            if (closeBtn) closeBtn.click();
            return { switched: false };
          });
          if (moved && moved.switched) {
            runtime.lastClickAt = now;
            log(`🗺 当前章节已全部通关！成功跨入新章节「${moved.title || moved.region}」继续开荒！`);
            return;
          }
        }
        // v2.9.0 智能战力解禁：翻车过的关卡必须等「全队均级真正提升 ≥0.8 级」或「稳刷赢满 5 局且满 60 分钟(换装提战)」才再冲，彻底杜绝同级反复送 20 体力！
        const curAvgLv = runtime.lastKnownAvgLv || 0;
        for (const [fid, info] of Object.entries(runtime.failedStages || {})) {
          const failLv = Number(info && (info.failAvgLv ?? info.avgLv) || 0);
          const leveledUp = curAvgLv > 0 && failLv > 0 && curAvgLv >= failLv + 0.8;
          const elapsed = info && info.failAtMs ? (now - info.failAtMs) : Infinity;
          const winsSince = info && Number.isFinite(info.winCountAtFail) ? (runtime.winCount - info.winCountAtFail) : 99;
          if (leveledUp || (winsSince >= 5 && elapsed >= 60 * 60 * 1000)) {
            delete runtime.failedStages[fid];
            log(`🔄 ${leveledUp ? `全队已从 Lv.${failLv} 升至 Lv.${curAvgLv}` : "稳刷 5 局换装提战完成"}，重新解禁冲关「${(info && info.name) || ("#" + fid)}」(#${fid})！`);
          }
        }
        let target = null;
        for (let i = s.unlockedStages.length - 1; i >= 0; i--) {
          const st = s.unlockedStages[i];
          if (!runtime.failedStages[st.id] && !runtime.levelGatedStages[st.id]) { target = st; break; }
        }
        if (!target) target = s.unlockedStages[0];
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
            log(`⚙ 锁定难度为「${cfg.difficulty === "normal" ? "普通(2.15×经验)" : cfg.difficulty === "hard" ? "困难" : cfg.difficulty}」`);
            return;
          }
        }
      }

      if (s.startBtnInfo) {
        if (s.startBtnInfo.disabled) {
          const lvMatch = (s.startBtnInfo.text || "").match(/平均等级需达到\s*Lv\.?(\d+)|需达到\s*Lv\.?(\d+)|等级不足/i);
          if (lvMatch && cfg.mode === "push" && s.selectedDungeonId && s.unlockedStages.length > 1) {
            const needLv = lvMatch[1] || lvMatch[2] || "?";
            runtime.levelGatedStages[s.selectedDungeonId] = { needLv, at: now };
            log(`📈 「${s.selectedStageName || s.selectedDungeonId}」需要队均 Lv.${needLv}，自动退回上一关刷普通本升级！`);
            runtime.status = `📈 新关需 Lv.${needLv}，自动切回上一关刷级…`;
            runtime.alertLevel = "normal";
            return;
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

async function executeResourceTradeDOM(ctx, assetId, assetName, side, amount) {
  const { page, runtime } = ctx;
  runtime.tradingLock = true;
  try {
    // 1) 若「交易」窗口尚未打开，点击城镇「市场」按钮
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

    // 2) 切到「资源」顶栏
    await page.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"][aria-label="交易"], .modal');
      if (!dlg) return;
      const t = Array.from(dlg.querySelectorAll("button")).find(b => /^资源$/.test((b.textContent || "").trim()));
      if (t) t.click();
    });
    await page.waitForTimeout(650);

    // 3) 精准选中目标资源池 (data-cm="pool"[data-pool="<assetId>"])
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

    // 4) 切到「兑换」子页，等渲染完再精准点击 button[data-cm="mode"][data-mode="buy|sell"]！
    await page.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"][aria-label="交易"], .modal');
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
    const submitted = await page.evaluate((amt) => {
      const unitSel = document.querySelector("#cm-amount-asset");
      if (unitSel && unitSel.value !== "resource") {
        const resOpt = unitSel.querySelector('option[value="resource"]');
        if (resOpt) {
          unitSel.value = "resource";
          unitSel.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }
      const inp = document.querySelector("#cm-amount");
      if (!inp) return false;
      inp.focus();
      inp.value = String(amt);
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      inp.dispatchEvent(new Event("change", { bubbles: true }));
      const quoteBtn = document.querySelector('button[data-cm="quote"], button[data-quick-confirm="true"]');
      if (quoteBtn && !quoteBtn.disabled) { quoteBtn.click(); return true; }
      return false;
    }, amount);
    if (!submitted) { await closeWorkspaceModals(page); return false; }
    await page.waitForTimeout(900);

    // 6) 在二次确认弹窗 (.cm-final-review) 点击「确认交易」(button[data-market-review-confirm="true"])
    const confirmed = await page.evaluate(() => {
      const ok = document.querySelector('button[data-market-review-confirm="true"]')
        || Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^确认交易$|^确认购买$|^确认卖出$/.test((b.textContent || "").trim()));
      if (ok && !ok.disabled) { ok.click(); return true; }
      return false;
    });
    await page.waitForTimeout(800);
    await closeWorkspaceModals(page);
    return confirmed;
  } catch (e) {
    await closeWorkspaceModals(page);
    return false;
  } finally {
    runtime.tradingLock = false;
  }
}

async function executeExchangeSnipeDOM(ctx, kind, itemName, maxPrice) {
  const { page, runtime } = ctx;
  runtime.tradingLock = true;
  const tabLabel = { equipment: "装备", gem: "宝石", blueprint: "图纸", skin: "皮肤" }[kind] || "宝石";
  try {
    const opened = await page.evaluate(() => {
      const mb = document.querySelector('button[data-ember-trade]:not(:disabled)')
        || Array.from(document.querySelectorAll("button")).find(b => /^市场$|交易市场/.test((b.textContent || "").trim()) && !b.disabled);
      if (mb) { mb.click(); return true; }
      return false;
    });
    if (!opened) return false;
    await page.waitForTimeout(800);

    await page.evaluate((lbl) => {
      const dlg = document.querySelector('[role="dialog"][aria-label="交易"], .modal');
      if (!dlg) return;
      const t = Array.from(dlg.querySelectorAll("button")).find(b => (b.textContent || "").trim() === lbl);
      if (t) t.click();
    }, tabLabel);
    await page.waitForTimeout(800);

    // 若市场内有搜索框，优先输入目标物品名过滤，精准秒找挂单！
    if (itemName) {
      await page.evaluate((nm) => {
        const dlg = document.querySelector('[role="dialog"][aria-label="交易"], .modal');
        if (!dlg) return;
        const inp = Array.from(dlg.querySelectorAll('input[type="search"], input[type="text"], input[placeholder*="搜索"]')).find(el => !el.disabled && el.getBoundingClientRect().width > 40);
        if (inp) {
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
          if (setter) setter.call(inp, nm);
          else inp.value = nm;
          inp.dispatchEvent(new Event("input", { bubbles: true }));
          inp.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }, itemName);
      await page.waitForTimeout(550);
    }

    const clickedItem = await page.evaluate(({ name, cap }) => {
      const dlg = document.querySelector('[role="dialog"][aria-label="交易"], .modal');
      if (!dlg) return false;
      const cards = Array.from(dlg.querySelectorAll("button, .market-card, .exchange-item, li"));
      const hit = cards.find(c => {
        const txt = (c.textContent || "");
        if (name && !txt.includes(name)) return false;
        const nums = txt.match(/(\d[\d,]*)/g);
        if (!nums) return false;
        return nums.some(n => {
          const v = parseInt(n.replace(/,/g, ""), 10);
          return v > 0 && v <= cap;
        });
      });
      if (hit) { hit.click(); return true; }
      return false;
    }, { name: itemName, cap: maxPrice });
    if (!clickedItem) { await closeWorkspaceModals(page); return false; }
    await page.waitForTimeout(450);

    const bought = await page.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"][aria-label="交易"], .modal');
      if (!dlg) return false;
      const b = Array.from(dlg.querySelectorAll("button")).find(x => !x.disabled && /^(购买|立即购买|确认购买)$/.test((x.textContent || "").trim()));
      if (b) { b.click(); return true; }
      return false;
    });
    if (!bought) { await closeWorkspaceModals(page); return false; }
    await page.waitForTimeout(550);

    const confirmed = await page.evaluate(() => {
      const ok = document.querySelector('button[data-market-review-confirm="true"]')
        || Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^确认购买$|^确认交易$|^确认$/.test((b.textContent || "").trim()));
      if (ok) { ok.click(); return true; }
      return false;
    });
    await page.waitForTimeout(550);
    await closeWorkspaceModals(page);
    return confirmed;
  } catch (e) {
    await closeWorkspaceModals(page);
    return false;
  } finally {
    runtime.tradingLock = false;
  }
}

// v2.31.0 全自动抢头矿建池（市场 → 资源 → 选中空池 → 做市 [data-tab="lp"] → 填入整备包数量+对应铜钱 → 确认建池，吃全服 10% 手续费！）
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
      const dlg = document.querySelector('[role="dialog"][aria-label="交易"], .modal');
      if (!dlg) return;
      const t = Array.from(dlg.querySelectorAll("button")).find(b => /^资源$/.test((b.textContent || "").trim()));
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

async function executeCraftArbDOM(ctx, recipeName, qty) {
  const { page, runtime, log } = ctx;
  runtime.tradingLock = true;
  try {
    // 1) 打开「工坊」面板
    const opened = await page.evaluate(() => {
      const fb = Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^工坊$/.test((b.textContent || "").trim()))
        || document.querySelector('nav.ws-main-nav button[data-ws-go="forge"]');
      if (fb) { fb.click(); return true; }
      return false;
    });
    if (!opened) return false;
    await page.waitForTimeout(850);

    // 2) v2.29.0: 药剂点「药剂」页签；整备包点「补给/道具/材料/全部」页签 → 在「搜索物品」框输入配方名 → 点匹配格子！
    await page.evaluate((rn) => {
      const isKit = /整备包/.test(rn || "");
      const tab = isKit
        ? Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^(补给|道具|消耗|材料|全部)$/.test((b.textContent || "").trim()))
        : Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^药剂$/.test((b.textContent || "").trim()));
      if (tab) tab.click();
    }, recipeName);
    await page.waitForTimeout(550);

    const pickedRecipe = await page.evaluate(async (target) => {
      const searchInp = Array.from(document.querySelectorAll('input[placeholder*="搜索"], input[type="search"], input[type="text"]')).find(el => {
        const r = el.getBoundingClientRect();
        return !el.disabled && !el.hidden && r.width > 40 && r.height > 0;
      });
      if (searchInp) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        if (setter) setter.call(searchInp, target);
        else searchInp.value = target;
        searchInp.dispatchEvent(new Event("input", { bubbles: true }));
        searchInp.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise(r => setTimeout(r, 350));
      }
      // 优先按 title / aria-label 匹配，否则点筛选出的第一个格子
      const tiles = Array.from(document.querySelectorAll("button.bag-item, button.ws-rarity-item, .forge-grid button, button[data-recipe], button[data-item]")).filter(el => {
        const r = el.getBoundingClientRect();
        return !el.disabled && !el.hidden && r.width >= 30 && r.height >= 30;
      });
      const exact = tiles.find(t => ((t.getAttribute("title") || "") + (t.getAttribute("aria-label") || "") + (t.textContent || "")).includes(target));
      const pick = exact || tiles[0];
      if (!pick) return false;
      pick.click();
      await new Promise(r => setTimeout(r, 350));
      // 校验右侧详情标题确实包含目标名（绝不合错东西！）
      const h3s = Array.from(document.querySelectorAll("h3, h2, .workshop-item-name"));
      return h3s.some(h => (h.textContent || "").includes(target));
    }, recipeName);

    if (!pickedRecipe) {
      await captureDebug(ctx, "forge_craft_miss");
      await closeWorkspaceModals(page);
      return false;
    }
    await page.waitForTimeout(350);
    if (!runtime._forgePotionDetailShot) {
      runtime._forgePotionDetailShot = true;
      await captureDebug(ctx, "forge_potion_detail");
    }

    // 3) 填入合成数量（点 + 按钮或直接设输入框；严格确保「使用绑定库存」未勾选！）
    await page.evaluate((wantQty) => {
      // 确保「使用绑定库存」未勾选
      const cbs = Array.from(document.querySelectorAll('input[type="checkbox"]'));
      for (const cb of cbs) {
        const lbl = (cb.closest("label")?.textContent || cb.parentElement?.textContent || "");
        if (/绑定/.test(lbl) && cb.checked) cb.click();
      }
      const plusBtn = Array.from(document.querySelectorAll("button")).find(b => !b.disabled && /^\+$/.test((b.textContent || "").trim()) && b.getBoundingClientRect().width > 0);
      const inps = Array.from(document.querySelectorAll('input[type="number"], input')).filter(el => {
        if (el.disabled || el.hidden || el.type === "checkbox" || el.type === "range" || /搜索/.test(el.placeholder || "")) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.width < 140 && r.height > 0 && /^\d+$/.test((el.value || "").trim());
      });
      if (plusBtn && wantQty > 1) {
        for (let i = 1; i < wantQty; i++) plusBtn.click();
      } else if (inps[0]) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
        if (setter) setter.call(inps[0], String(wantQty));
        else inps[0].value = String(wantQty);
        inps[0].dispatchEvent(new Event("input", { bubbles: true }));
        inps[0].dispatchEvent(new Event("change", { bubbles: true }));
      }
    }, qty);
    await page.waitForTimeout(350);

    // 4) 点击「制作 / 合成 / 炼制 / 开始制作」并确认弹窗
    const craftClicked = await page.evaluate(() => {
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
      return false;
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
    await page.waitForTimeout(1000);
    await closeWorkspaceModals(page);
    return craftResult !== "bound_cancel";
  } catch (e) {
    log("⚠ 工坊自动合成异常：" + String(e.message || e), "WARN");
    await closeWorkspaceModals(page);
    return false;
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
        byId[id] = {
          id,
          name: p.name || p.label || id,
          price: Number(p.price) || 0,
          bestBid: Number(p.bestBid) || 0,
          bestAsk: Number(p.bestAsk) || 0,
          change24h: Number(p.change24h) || 0,
          hasLiquidity: !!p.hasLiquidity,
          hasOrderLiquidity: !!p.hasOrderLiquidity,
        };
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
            price: Number(g0.price || g0.unitPrice || g0.copperPrice || 0),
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

      // ③ 工坊合成套利扫描（原料市价总成本 < 成品卖价 × 0.88）
      const CRAFT_RECIPES = [
        { outId: "potion-health", outName: "血瓶·基础", fee: 15, mats: [{ id: "mat-ch1-river-fibre", qty: 2 }, { id: "mat-ch1-reed-herb", qty: 1 }] },
        { outId: "potion-energy", outName: "蓝瓶·基础", fee: 20, mats: [{ id: "mat-ch1-reed-herb", qty: 2 }, { id: "alk-common-1", qty: 2 }] },
      ];
      for (const rec of CRAFT_RECIPES) {
        const outP = byId[rec.outId];
        if (!outP || outP.price <= 0) continue;
        let matCost = rec.fee;
        let ok = true;
        for (const m of rec.mats) {
          const mp = byId[m.id];
          if (!mp || mp.price <= 0) { ok = false; break; }
          matCost += mp.price * m.qty;
        }
        const netOut = outP.price * 0.90;
        if (ok && netOut > matCost * 1.15) {
          const pct = Math.round(((netOut - matCost) / matCost) * 100);
          arbList.push({
            kind: "CRAFT",
            id: rec.outId,
            name: rec.outName,
            buyPrice: Math.round(matCost),
            sellPrice: Math.round(outP.price),
            spreadPct: pct,
            note: `工坊原料约 ${Math.round(matCost)} 铜 → 成品 ${Math.round(outP.price)} 铜 (净利 +${pct}%)`,
          });
        }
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
            const prices = list.slice(0, 6).map(x => Number(x.price || x.unitPrice || x.copperPrice || 0)).filter(v => v > 0);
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
        // 每日 21:00~21:55 自动蜂鸣提醒偷空榜（每天只响一次，不吵人）
        const dNow = new Date();
        const dayKey = `${dNow.getFullYear()}-${dNow.getMonth() + 1}-${dNow.getDate()}`;
        if (dNow.getHours() === 21 && runtime._lastBountyAlertDay !== dayKey) {
          const fat = gems.find(g => g.count < 3 && g.estShare >= 5000);
          if (fat) {
            runtime._lastBountyAlertDay = dayKey;
            log(`🏆 [21:00 疾行赏金偷榜提醒] 「${fat.mapName}」(${fat.mode}) 奖池 ${fat.pool} 铜仅 ${fat.count}/3 人，上榜预计独分 ~${fat.estShare} 铜！`);
            triggerBeep("21点疾行赏金空榜提醒");
          }
        }
      }

      // ⑤ 我仓库里已持有且 24h 暴涨 ≥ 20% 的高价材料（S1 正式服门槛降为 ≥40 铜）
      const minHoldVal = (now < S1_LAUNCH_MS) ? 150 : 40;
      for (const it of invList) {
        const p = byId[it.id];
        if (p && p.change24h >= 20 && it.estVal >= minHoldVal) {
          arbList.push({
            kind: "SELL_HOLD",
            id: it.id,
            name: it.name,
            buyPrice: 0,
            sellPrice: Math.round(it.unitPrice),
            spreadPct: Math.round(p.change24h),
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
      const canTownTrade = !!(runtime.snap && runtime.snap.inTown && !runtime.snap.mapOpen && !runtime.snap.captchaOpen && !runtime.snap.resultOpen && !runtime._tickBusy && now >= (runtime.enteringUntil || 0) && runtime.fsm !== "ENTERING" && runtime.fsm !== "PREPARE" && runtime.fsm !== "PREFLIGHT");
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

      // v2.15.4 补足经商周转本金：把刚在 48K 误买且已涨至 ~57K 的 0.15 金币高位变现为 ~7,700 铜活钱（保留 0.30 金，持久化仅执行 1 次！）
      if (!isPreLaunch && !cfg.s1Refill015Done && canDomTrade && Number(runtime.marketData.copper || 0) < 2000 && Number(runtime.marketData.goldBalance || 0) >= 0.40 && now - (runtime._lastRefillTryAt || 0) > 30000) {
        runtime._lastRefillTryAt = now;
        log("💰 [补足周转本金] 高位止盈卖出 0.15 金币（现价 ~56.9K，高于刚买价 48.1K！）换回 ~7,700 铜经商活钱，保留 0.30 金压舱…");
        const ok = await executeResourceTradeDOM(ctx, "gold", "金币", "sell", 0.15);
        if (ok) {
          cfg.s1Refill015Done = true;
          saveConfig();
          runtime.lastMarketPollAt = 0;
          log("✅ [补足周转本金成功] 0.15 金币已高位换成 ~7,700 铜活钱，经商引擎恢复满血运转！");
        }
        return;
      }

      // v2.25.0 极速高频套利：全局交易冷却从 45s 压到 8s，抓住每一个瞬时套利窗口绝不白等！
      let didArb = false;
      if (merchantActive && cfg.autoArbLive && canDomTrade && now - (runtime._lastArbAt || 0) > 8000) {
        if (!runtime._arbCooldowns) runtime._arbCooldowns = {};
        if (!runtime._arbPositions) runtime._arbPositions = {};
        const maxBudget = Math.max(100, Number(cfg.arbMaxCopper ?? (isPreLaunch ? 1500 : 5000)));
        const curCop = Number(runtime.marketData.copper || 0);
        const totalEst = Math.max(curCop, Number(runtime.marketData.totalEstCopper || curCop));
        // v2.22.0 钱生钱动态资金引擎：取消死板固定门槛（不再因为 curCop<3500 把自己困死，也不再单笔只买 5 个赚 4 铜！）
        //  - dynReserve：始终留 20% 现金（下限 400、上限 3000 铜）保底，其余 80% 全自动滚雪球；
        //  - dynOrderBudget：单笔仓位随可用资金动态放大（可用资金的 40%，下限 300 铜、上限面板单笔上限），越赚买得越多！
        const dynReserve = isPreLaunch
          ? Math.max(0, Number(cfg.convertKeepCopper ?? 1000))
          : Math.max(400, Math.min(3000, Math.round(curCop * 0.20)));
        const availCop = Math.max(0, curCop - dynReserve);
        const dynOrderBudget = Math.max(300, Math.min(maxBudget, Math.round(availCop * 0.40)));
        const keepCop = dynReserve;
        const minSurplus = isPreLaunch ? 300 : 120;

        // 策略 0-GEAR（v2.24.0 冲级武装优先！自动扫装备市场买高性价比紫/橙武器与装备给全队提战，买完立刻触发一键配装+解禁冲关！）
        if (runtime._gearBuyVer !== VER) { runtime._gearBuyVer = VER; runtime._lastGearBuyAt = 0; }
        if (!didArb && !isPreLaunch && curCop >= 500 && now - (runtime._lastGearBuyAt || 0) > 30000) {
          runtime._lastGearBuyAt = now;
          const heroLvs = (runtime.snap && Array.isArray(runtime.snap.heroLvs) && runtime.snap.heroLvs.length > 0) ? runtime.snap.heroLvs : [];
          const maxHeroLv = heroLvs.length > 0 ? Math.max(...heroLvs) : 12;
          const eqPages = await page.evaluate(async () => {
            const out = [];
            for (const pg of [1, 2]) {
              try {
                const r = await fetch(`/api/exchange?tab=market&page=${pg}&kind=equipment&currency=COPPER&sort=price-up`, { credentials: "same-origin" });
                if (!r.ok) continue;
                const j = await r.json();
                const list = j.items || j.listings || j.rows || j.data || [];
                if (Array.isArray(list)) out.push(...list);
              } catch (e) { }
            }
            return out;
          });
          if (Array.isArray(eqPages) && eqPages.length > 0) {
            if (!cfg.s1GearBoughtLog) cfg.s1GearBoughtLog = [];
            const recentBought = new Set(cfg.s1GearBoughtLog.filter(x => now - (x.at || 0) < 7200000).map(x => x.id));
            const RAR_SCORE = { legendary: 4, mythic: 5, limited: 5, epic: 3, rare: 2, fine: 1, common: 0 };
            const candidates = [];
            for (const row of eqPages) {
              const it = row.item || row;
              const lid = String(row.id || row.listingId || it.id || "");
              const nm = String(row.name || row.itemName || it.name || "");
              const price = Number(row.price || row.unitPrice || row.copperPrice || 0);
              const rar = String(it.rarity || row.rarity || "").toLowerCase();
              const reqLv = Number(it.level || it.requiredLevel || it.reqLevel || row.level || 1);
              const slot = String(it.slot || it.type || it.category || row.slot || "").toLowerCase();
              const isWeapon = /weapon|sword|blade|dagger|bow|staff|spear|axe|wand|武器|剑|刀|刃|弓|杖|枪|斧/.test(slot + " " + nm);
              const rScore = RAR_SCORE[rar] || 0;
              if (!nm || price <= 0 || price > curCop - 300 || recentBought.has(lid)) continue;
              if (reqLv > maxHeroLv + 1) continue; // 必须现在就能穿（或差1级）
              // 性价比门槛：紫/橙武器 ≤1500/3000 铜，紫/橙防具 ≤900/2000 铜；高性价比蓝武器 (Lv≥6) ≤350 铜！
              const cap = isWeapon
                ? (rScore >= 4 ? 3000 : rScore === 3 ? 1500 : (rScore === 2 && reqLv >= 6 ? 350 : 0))
                : (rScore >= 4 ? 2000 : rScore === 3 ? 900 : 0);
              if (cap <= 0 || price > cap) continue;
              candidates.push({ lid, nm, price, rar, reqLv, isWeapon, score: rScore * 100 + (isWeapon ? 60 : 0) + reqLv * 4 - price / 40 });
            }
            candidates.sort((a, b) => b.score - a.score);
            const best = candidates[0];
            if (best) {
              runtime._lastArbAt = now;
              log(`⚔ [冲级买装] 发现高性价比${best.isWeapon ? "武器" : "装备"}：${best.nm}（${best.rar} · Lv.${best.reqLv} · 仅 ${best.price} 铜），立刻买入提战追等级！`);
              const ok = await executeExchangeSnipeDOM(ctx, "equipment", best.nm, Math.ceil(best.price * 1.05));
              if (ok) {
                runtime.marketData.tradeCount++;
                ledger.buyCopper += best.price;
                cfg.s1GearBoughtLog.push({ id: best.lid, nm: best.nm, price: best.price, at: now });
                if (cfg.s1GearBoughtLog.length > 30) cfg.s1GearBoughtLog = cfg.s1GearBoughtLog.slice(-30);
                // 买完装备立刻预约一键配装 + 清空卡关黑名单，回镇直接换装冲最高图！
                runtime.wantManualPrepare = true;
                cfg.failedStages = {};
                saveConfig();
                triggerBeep("已买新装备冲级");
                log(`✅ [冲级买装成功] 已花 ${best.price} 铜买下「${best.nm}」！已预约回镇自动一键配装并解禁冲关！`);
              } else {
                runtime._arbCooldowns["gear:" + best.lid] = now;
                log(`⚠ [冲级买装] 「${best.nm}」下单未确认（可能已被抢），下轮继续扫描`, "WARN");
              }
              didArb = true;
            }
          }
        }

        // 策略 0（S1 多标的刚需波段篮子）：电路能量(主仓) + 第2章刚需(赤脉矿/硫火砂/赤硫精) + Lv.20觉醒三件套 + 渡灯心，低位分批潜伏、涨到目标倍数自动分批止盈！
        if (!isPreLaunch) {
          if (!cfg.s1WaveBasket) cfg.s1WaveBasket = {};
          // 兼容迁移旧版 s1EnergyWave 数据
          if (cfg.s1EnergyWave && cfg.s1EnergyWave.qty > 0 && !cfg.s1WaveBasket["circuit-energy"]) {
            cfg.s1WaveBasket["circuit-energy"] = { qty: cfg.s1EnergyWave.qty, totalCost: cfg.s1EnergyWave.totalCost };
          }
          // v2.14.2 药水紧跟大部队节奏（防过气砸手里！）：
          // - 只要「蓝瓶·高阶 (potion-energy-40)」尚未建池且开服未满 72 小时 → 波段做「蓝瓶·基础」；
          // - 一旦「蓝瓶·高阶」建池起量（或开服满 72 小时）→ 立刻停止新买「蓝瓶·基础」（只卖不买防接盘），自动切换潜伏「蓝瓶·高阶」！
          const highPotPool = byId["potion-energy-40"];
          const highPotActive = !!(highPotPool && highPotPool.hasLiquidity && highPotPool.price >= 50);
          const pastBasicWindow = (now - S1_LAUNCH_MS) > 72 * 3600 * 1000;
          // v2.22.0 动态波段仓位：reserveCop 与 maxBudget 随总资产(totalEst)自动伸缩，有钱就放大仓位钱生钱，绝不锁死自己！
          const WAVE_TARGETS = [
            { id: "circuit-energy", name: "电路能量", maxBuy: 165, maxBudget: Math.max(6000, Math.round(totalEst * 0.45)), batchMax: 12, tpMult: 1.65, keepMin: 6, reserveCop: dynReserve },
            { id: "mat-ch1-ferry-heart", name: "渡灯心", maxBuy: 0, maxBudget: 600, batchMax: 15, tpMult: 1.35, keepMin: 0, reserveCop: dynReserve },
            { id: "mat-ch2-ember-ore", name: "赤脉矿", maxBuy: 0, maxBudget: 600, batchMax: 25, tpMult: 1.35, keepMin: 0, reserveCop: dynReserve },
            { id: "alk-common-2", name: "硫火砂", maxBuy: 0, maxBudget: 600, batchMax: 25, tpMult: 1.35, keepMin: 0, reserveCop: dynReserve },
            { id: "alk-essence-2", name: "赤硫精", maxBuy: 0, maxBudget: 600, batchMax: 20, tpMult: 1.35, keepMin: 0, reserveCop: dynReserve },
            { id: "awakening-dust", name: "凝辉砂", maxBuy: 0, maxBudget: 800, batchMax: 30, tpMult: 1.35, keepMin: 10, reserveCop: dynReserve },
            { id: "potion-energy", name: "蓝瓶·基础", maxBuy: (highPotActive || pastBasicWindow) ? 0 : 45, maxBudget: Math.max(800, Math.round(totalEst * 0.15)), batchMax: 15, tpMult: (highPotActive || pastBasicWindow) ? 1.15 : 1.50, keepMin: 2, reserveCop: dynReserve },
            { id: "potion-energy-40", name: "蓝瓶·高阶", maxBuy: highPotActive ? 160 : 0, maxBudget: Math.max(1500, Math.round(totalEst * 0.20)), batchMax: 12, tpMult: 1.50, keepMin: 2, reserveCop: dynReserve },
          ];
          if (now - (runtime._lastWaveTradeAt || 0) > 20000) {
            // 先扫描所有波段仓是否到达翻倍/高倍止盈线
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
                  log(`🚀 [S1波段止盈] ${wt.name} 涨至 ${Math.round(p.price)} 铜（≥${wt.tpMult}×成本 ${Math.round(avgCost)} 铜），分批止盈 ×${sellQty}！`);
                  const ok = await executeResourceTradeDOM(ctx, wt.id, wt.name, "sell", sellQty);
                  if (ok) {
                    runtime.marketData.tradeCount++;
                    const gross = Math.round(p.price * sellQty * 0.90);
                    ledger.sellCopper += gross;
                    ledger.arbProfit += Math.round(gross - avgCost * sellQty);
                    pos.totalCost = Math.max(0, pos.totalCost - avgCost * sellQty);
                    pos.qty = Math.max(0, pos.qty - sellQty);
                    if (wt.id === "circuit-energy") cfg.s1EnergyWave = { qty: pos.qty, totalCost: pos.totalCost };
                    saveConfig();
                    triggerBeep("S1波段止盈");
                    log(`✅ [S1波段止盈成功] ${wt.name} ×${sellQty} 落袋，净赚约 ${Math.round(gross - avgCost * sellQty)} 铜！`);
                  }
                  didArb = true;
                  break;
                }
              }
            }
            // v2.15.2 轮询均匀建仓：按「当前已投比例 totalCost/maxBudget 最低」排序，避免一直死买电路能量而错过药水/2章材料起飞前的低位潜伏！
            if (!didArb) {
              const sortedCands = WAVE_TARGETS
                .filter(wt => {
                  const p = byId[wt.id];
                  if (!p || !p.hasLiquidity || p.price <= 0 || p.price > wt.maxBuy) return false;
                  if (now - (runtime._arbCooldowns["wave:" + wt.id] || 0) < 45000) return false;
                  const pos = cfg.s1WaveBasket[wt.id] || { qty: 0, totalCost: 0 };
                  return (wt.maxBudget - pos.totalCost) >= p.price * 1.2 && curCop >= wt.reserveCop + p.price * 1.2;
                })
                .sort((a, b) => {
                  const pa = (cfg.s1WaveBasket[a.id]?.totalCost || 0) / a.maxBudget;
                  const pb = (cfg.s1WaveBasket[b.id]?.totalCost || 0) / b.maxBudget;
                  return pa - pb;
                });
              for (const wt of sortedCands) {
                const p = byId[wt.id];
                const pos = cfg.s1WaveBasket[wt.id] || (cfg.s1WaveBasket[wt.id] = { qty: 0, totalCost: 0 });
                const remainBudget = wt.maxBudget - pos.totalCost;
                const buyQty = Math.min(wt.batchMax, Math.floor(Math.min(remainBudget, curCop - wt.reserveCop) / (p.price * 1.15)));
                if (buyQty >= 1) {
                  runtime._lastArbAt = now;
                  runtime._lastWaveTradeAt = now;
                  log(`📈 [S1轮询潜伏] ${wt.name} 现价 ${Math.round(p.price)} 铜（≤${wt.maxBuy} 铜低位），分批低吸 ×${buyQty}（已投 ${Math.round(pos.totalCost)}/${wt.maxBudget} 铜）…`);
                  const ok = await executeResourceTradeDOM(ctx, wt.id, wt.name, "buy", buyQty);
                  if (ok) {
                    runtime.marketData.tradeCount++;
                    const spent = Math.round(p.price * buyQty * 1.10);
                    ledger.buyCopper += spent;
                    if (wt.id === "circuit-energy") ledger.boughtEnergy += buyQty;
                    pos.qty += buyQty;
                    pos.totalCost += spent;
                    if (wt.id === "circuit-energy") cfg.s1EnergyWave = { qty: pos.qty, totalCost: pos.totalCost };
                    saveConfig();
                    log(`✅ [S1轮询建仓成功] ${wt.name} ×${buyQty}（累计 ${pos.qty} 个，均价 ${Math.round(pos.totalCost / pos.qty)} 铜，目标 ${Math.round((pos.totalCost / pos.qty) * wt.tpMult)} 铜止盈）！`);
                  } else {
                    runtime._arbCooldowns["wave:" + wt.id] = now;
                  }
                  didArb = true;
                  break;
                }
              }
            }
          }
        }

        // 策略 0-A2（v2.21.0 暴涨持仓自动高抛变现 SELL_HOLD）：
        // 之前 SELL_HOLD 只上雷达榜不自动卖，导致 潮贝胶(+173% · 2365铜) 等暴涨副本掉落烂在包里！
        // 现在自动识别非核心暴涨材料（24h涨幅 ≥ +80%、单价 ≥ 10铜、保留至少10个自用后可卖市值 ≥ 200铜），分批高抛 50% 落袋换铜→锁金！
        if (!didArb && !isPreLaunch && now - (runtime._lastSellHoldAt || 0) > 15000) {
          const PROTECTED_IDS = new Set(["gold", "circuit-energy", "potion-health", "potion-energy", "potion-health-40", "potion-energy-40"]);
          const sellHoldCand = arbList.find(a => {
            if (a.kind !== "SELL_HOLD" || PROTECTED_IDS.has(a.id)) return false;
            if (a.spreadPct < 80 || a.sellPrice < 10) return false;
            if (now - (runtime._arbCooldowns["sh:" + a.id] || 0) < 60000) return false;
            const held = invList.find(x => x.id === a.id);
            const surplus = held ? (held.qty - 10) : 0;
            return surplus >= 2 && (surplus * a.sellPrice) >= 200;
          });
          if (sellHoldCand) {
            const held = invList.find(x => x.id === sellHoldCand.id);
            const surplus = Math.max(0, (held ? held.qty : 0) - 10);
            const sellQty = Math.min(20, Math.max(1, Math.ceil(surplus * 0.5)));
            runtime._lastArbAt = now;
            runtime._lastSellHoldAt = now;
            log(`💰 [暴涨高抛变现] ${sellHoldCand.name} 24h暴涨 +${sellHoldCand.spreadPct}%（现价 ${Math.round(sellHoldCand.sellPrice)} 铜，库存 ${held.qty}），自动高抛多余 ×${sellQty} 落袋换钱！`);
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

        // 策略 0-B（v2.23.0 左脚踩右脚加速换金）：经商赚到铜钱后，留足 2,500 铜（或总资产 20%）继续钱生钱，超出部分尽快自动换成金币，随时供给 0.20 金体力卡冲级！
        const lockKeepCop = Math.max(2500, Math.min(10000, Math.round(totalEst * 0.20)));
        const minLockTrigger = Math.max(lockKeepCop + 2000, Math.round(goldPrice * 0.05));
        if (!didArb && !isPreLaunch && goldPrice > 0 && curCop >= minLockTrigger && now - (runtime._lastGoldLockAt || 0) > 60000) {
          const excess = curCop - lockKeepCop;
          const buyGoldAmt = Math.min(0.30, Math.floor((excess / (goldPrice * 1.15)) * 100) / 100);
          if (buyGoldAmt >= 0.02) {
            runtime._lastArbAt = now;
            runtime._lastGoldLockAt = now;
            log(`🏆 [S1动态锁金] 可用铜钱 ${Math.round(curCop)} 铜（≥动态线 ${minLockTrigger}），留足 ${lockKeepCop} 铜滚雪球，自动把超额利润买入「金币」×${buyGoldAmt}（单价 ${Math.round(goldPrice)} 铜）！`);
            const ok = await executeResourceTradeDOM(ctx, "gold", "金币", "buy", buyGoldAmt);
            if (ok) {
              runtime.marketData.tradeCount++;
              ledger.buyCopper += Math.round(goldPrice * buyGoldAmt * 1.10);
              cfg.s1LockedGold = Math.round(((cfg.s1LockedGold || 0) + buyGoldAmt) * 1000) / 1000;
              saveConfig();
              triggerBeep("经商利润已自动锁回金币");
              log(`✅ [S1利润锁金成功] 已把利润换回「金币」×${buyGoldAmt}（累计锁金 ${cfg.s1LockedGold} 金）！`);
            }
            didArb = true;
          }
        }

        // 策略 0-LP（v2.31.0 全自动整备包抢头矿建池！趁 Ch.1~Ch.3 整备包全服空池，自动工坊合成→做市建头矿池，躺吃全服困难本玩家 10% 兑换手续费！）
        if (!didArb && !isPreLaunch && canTownTrade && now - (runtime._lastSeedLpAt || 0) > 120000) {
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
              if (!okMake) {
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

        // 策略 0-C2（v2.30.0 整备包工坊印钞机）：一旦某章整备包开池/有高价买单（卖价 ≥ 目标门槛），回镇自动工坊合成 ×5 → 秒卖池子落袋！
        if (!didArb && !isPreLaunch && canTownTrade && now - (runtime._lastCraftArbAt || 0) > 15000) {
          const kitCand = arbList.find(a => a.kind === "CRAFT_KIT" && now - (runtime._arbCooldowns["kitcraft:" + a.id] || 0) > 60000);
          if (kitCand) {
            runtime._lastArbAt = now;
            runtime._lastCraftArbAt = now;
            const makeN = 5;
            log(`🎒 [整备包印钞] 发现「${kitCand.name}」开池高价（${kitCand.sellPrice} 铜），自动工坊合成 ×${makeN} → 秒卖池子！`);
            let craftedQty = makeN;
            let crafted = await executeCraftArbDOM(ctx, kitCand.name, makeN);
            if (!crafted) {
              craftedQty = 2;
              crafted = await executeCraftArbDOM(ctx, kitCand.name, 2);
            }
            if (crafted) {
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
              log(`⚠ [整备包印钞] 「${kitCand.name}」暂无法合成（可能缺材料），冷却 1 分钟`, "WARN");
            }
            didArb = true;
          }
        }

        // 策略 0-C（v2.17.0 S1 工坊套利全自动印钞机）：
        // 1) 暴利药水(净利≥+35%)优先用库存原料合成并立刻卖出（净利≥+100%时冷却缩至 45s 狂印！）；
        // 2) 若库存原料不够且净利≥+60%、市场上对应原料有卖单/流动性且单批补货≤500铜，自动采购原料→下轮立刻合成卖！
        if (runtime._craftVer !== VER) { runtime._craftVer = VER; runtime._lastCraftArbAt = 0; if (runtime._arbCooldowns) { delete runtime._arbCooldowns["craft:potion-health"]; delete runtime._arbCooldowns["craft:potion-energy"]; } }
        const craftCd = arbList.some(a => a.kind === "CRAFT" && a.spreadPct >= 100) ? 12000 : 30000;
        if (!didArb && !isPreLaunch && now - (runtime._lastCraftArbAt || 0) > craftCd) {
          const craftCand = arbList.find(a => a.kind === "CRAFT" && a.spreadPct >= 35 && now - (runtime._arbCooldowns["craft:" + a.id] || 0) > 60000);
          if (craftCand) {
            const rec = CRAFT_RECIPES.find(r => r.outId === craftCand.id);
            if (rec) {
              const craftCap = Math.min(20, Math.max(5, Math.floor(dynOrderBudget / Math.max(15, craftCand.buyPrice || 30))));
              let maxMake = craftCap;
              let missingMat = null;
              for (const m of rec.mats) {
                const heldM = invList.find(x => x.id === m.id);
                const avail = heldM ? heldM.qty : 0;
                const canByThis = Math.floor(avail / m.qty);
                if (canByThis < maxMake) {
                  maxMake = canByThis;
                  if (canByThis === 0 && !missingMat) missingMat = { id: m.id, need: m.qty * Math.min(10, craftCap) };
                }
              }
              if (canTownTrade && maxMake >= 1 && curCop >= rec.fee * maxMake + 100) {
                runtime._lastArbAt = now;
                runtime._lastCraftArbAt = now;
                log(`⚗ [工坊套利实盘] 发现暴利 ${rec.outName}（+${craftCand.spreadPct}%，现价 ${craftCand.sellPrice} 铜），用库存原料自动合成 ×${maxMake}！`);
                const crafted = await executeCraftArbDOM(ctx, rec.outName, maxMake);
                if (crafted) {
                  await page.waitForTimeout(900);
                  const sold = await executeResourceTradeDOM(ctx, rec.outId, rec.outName, "sell", maxMake);
                  if (sold) {
                    runtime.marketData.tradeCount++;
                    const gross = Math.round(craftCand.sellPrice * maxMake * 0.90);
                    const estNet = Math.round(gross - craftCand.buyPrice * maxMake);
                    ledger.sellCopper += gross;
                    ledger.arbProfit += estNet;
                    triggerBeep("工坊套利落袋");
                    log(`✅ [工坊套利落袋] 合成并卖出 ${rec.outName} ×${maxMake}，估算净赚 +${estNet} 铜！`);
                  } else {
                    log(`⚠ [工坊套利] 已合成 ${rec.outName} ×${maxMake}，但卖出未确认（留在仓库待后续止盈）`, "WARN");
                  }
                } else {
                  runtime._arbCooldowns["craft:" + rec.outId] = now;
                  log(`⚠ [工坊套利] 合成 ${rec.outName} 未确认，冷却 1 分钟`, "WARN");
                }
                didArb = true;
              } else if (missingMat && craftCand.spreadPct >= 60) {
                const mp = byId[missingMat.id];
                if (mp && (mp.hasLiquidity || mp.bestAsk > 0)) {
                  const buyP = mp.bestAsk > 0 ? Math.min(mp.price || Infinity, mp.bestAsk) : mp.price;
                  const cost = buyP * missingMat.need * 1.15;
                  if (buyP > 0 && cost <= dynOrderBudget && curCop >= cost + dynReserve) {
                    runtime._lastArbAt = now;
                    runtime._lastCraftArbAt = now;
                    log(`🛒 [工坊自动进货] 为暴利 ${rec.outName} (+${craftCand.spreadPct}%) 采购缺口原料 ${mp.name} ×${missingMat.need}（单价 ${Math.round(buyP)} 铜）…`);
                    const bought = await executeResourceTradeDOM(ctx, mp.id, mp.name, "buy", missingMat.need);
                    if (bought) log(`✅ [工坊进货成功] ${mp.name} ×${missingMat.need} 已入库，下轮立刻合成卖出！`);
                    else runtime._arbCooldowns["craft:" + rec.outId] = now;
                    didArb = true;
                  }
                }
              }
            }
          }
        }

        // v2.12.0 智能仓位管理：+15% 止盈 / 曾涨 ≥12% 回撤 4% 移动止盈锁利 / 超 2 小时平本释放资金防套牢！
        for (const [aid, pos] of Object.entries(runtime._arbPositions)) {
          const p = byId[aid];
          const held = invList.find(x => x.id === aid);
          if (!held || held.qty <= 0) { delete runtime._arbPositions[aid]; continue; }
          if (p && p.price > (pos.peakPrice || pos.buyPrice)) pos.peakPrice = p.price;
          const hitTP = p && p.price >= pos.buyPrice * 1.15;
          const hitTrail = p && (pos.peakPrice || 0) >= pos.buyPrice * 1.12 && p.price <= pos.peakPrice * 0.96 && p.price >= pos.buyPrice * 1.07;
          const hitTimeout = p && pos.at && (now - pos.at > 7200000) && p.price >= pos.buyPrice * 0.96;
          const canSell = isFinal5h || hitTP || hitTrail || hitTimeout;
          if (p && canSell) {
            runtime._lastArbAt = now;
            const sq = Math.min(held.qty, pos.qty);
            const reason = isFinal5h ? "开服前清仓" : (hitTP ? "经商止盈" : (hitTrail ? "移动止盈锁利" : "超2h释放资金"));
            log(`🏪 [${reason}] 卖出套利仓位 ${p.name} ×${sq}（买价 ${pos.buyPrice} → 现价 ${Math.round(p.price)}）`);
            const ok = await executeResourceTradeDOM(ctx, aid, p.name, "sell", sq);
            if (ok) {
              runtime.marketData.tradeCount++;
              const gross = Math.round(p.price * sq * 0.90);
              ledger.sellCopper += gross;
              ledger.arbProfit += Math.round(gross - pos.buyPrice * sq);
              delete runtime._arbPositions[aid];
              log(`✅ [卖出成功] ${p.name} ×${sq} 变现落袋（估算净赚 ${Math.round(gross - pos.buyPrice * sq)} 铜）！`);
            } else {
              runtime._arbCooldowns[aid] = now;
            }
            didArb = true;
            break;
          }
        }
        // 开服前最后 5 小时严禁新开仓（防止材料砸手里！）
        if (!didArb && !isFinal5h && curCop - keepCop >= minSurplus) {
          // 寻找新错价捡漏单：测试服期间只允许实盘买「100%继承到 S1 的宝石/皮肤/遗珍装备/刷宝戒指」，绝不买带不走的图纸/普通装！
          const devCand = arbList.find(a =>
            a.kind === "SNIPE_DEV" &&
            (!isPreLaunch || a.s1Inheritable) &&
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
        // 寻找新盘口套利 / 短时插针低买单（严格扣除双边手续费后仍有 ≥10% 净预期才下单！）
        if (!didArb && !isFinal5h && curCop - keepCop >= minSurplus) {
          const cand = arbList.find(a =>
            (a.kind === "ARB" || a.kind === "BOOK" || a.kind === "DIP_BUY") &&
            a.buyPrice > 0 &&
            a.buyPrice <= Math.min(maxBudget, curCop - keepCop) &&
            a.spreadPct >= (a.kind === "DIP_BUY" ? 20 : 22) &&
            now - (runtime._arbCooldowns[a.id] || 0) > 60000
          );
          if (cand) {
            runtime._lastArbAt = now;
            // v2.26.0 防小池子滑点拒单：低价小池子(≤10铜)单笔上限 10 个、高价池上限 15 个（之前 ×50 超过 AMM 池滑点上限导致连续未确认！）
            const maxCap = cand.buyPrice <= 10 ? 10 : 15;
            const qty = Math.max(1, Math.min(maxCap, Math.floor(dynOrderBudget / (cand.buyPrice * 1.1))));
            log(`🏪 [经商抄底] 发现套利：${cand.name} ${cand.note}，尝试低买 ×${qty}`);
            const ok = await executeResourceTradeDOM(ctx, cand.id, cand.name, "buy", qty);
            if (ok) {
              runtime.marketData.tradeCount++;
              ledger.buyCopper += Math.round(cand.buyPrice * qty);
              runtime._arbPositions[cand.id] = { buyPrice: cand.buyPrice, qty, at: now };
              log(`✅ [经商低买成功] ${cand.name} ×${qty}，等待高于 ${Math.round(cand.buyPrice * 1.15)} 铜自动止盈！`);
            } else {
              runtime._arbCooldowns[cand.id] = now;
              log(`⚠ [经商低买未确认] ${cand.name} 冷却 1 分钟`, "WARN");
            }
            didArb = true;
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
          const price = Number(it.price || it.unitPrice || it.copperPrice || 0);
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
      "autoMerchantOnNoFatigue", "autoBuyFatigueCard", "autoArbLive", "arbMaxCopper",
    ]);
    for (const k of allowed) {
      if (body[k] !== undefined) cfg[k] = body[k];
    }
    saveConfig();
    log(`⚙ 更新配置：模式=${cfg.mode} 难度=${cfg.difficulty} 体力停线=${cfg.minFatigue}`);
  } else if (pathname === "/api/clear-fails") {
    runtime.failedStages = {};
    runtime.levelGatedStages = {};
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
