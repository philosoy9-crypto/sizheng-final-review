(function () {
  "use strict";

  const STORAGE_KEY = "ncut_jds_quiz_state_v1";
  const DATA = window.JDS_DATA;
  const chapterMap = {};
  DATA.chapters.forEach((c) => { chapterMap[c.id] = c; });

  function defaultState() {
    return {
      theme: "light",
      answered: {},       // qId -> { correct: bool, chosen: any, blankOk?: bool[] }
      wrongIds: {},       // qId -> true
      essayMastered: {},  // essayId -> true
      essayDrafts: {},    // essayId -> string
      essayChecks: {},    // essayId -> { [idx]: bool }
      mockBestScore: null,
      mockCount: 0
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      return Object.assign(defaultState(), JSON.parse(raw));
    } catch (e) {
      return defaultState();
    }
  }

  let state = loadState();
  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
    updateWrongBadge();
  }

  const ui = {
    view: "dashboard",

    // Practice filters
    pPriority: "all", // all | red | black | todo
    pKind: "all",     // all | single | multiple | blank
    pChapter: "all",
    pMode: "focus",   // focus | list
    focusIdx: 0,
    multiDraft: {},   // qId -> number[]
    blankDraft: {},   // qId -> string[]

    // Essays
    essayIdx: 0,
    essayModelOpen: {},

    // Architecture
    archTab: "chapters", // chapters | compare
    archChapter: "all",
    archPriority: "all",
    archCloze: false,

    // Mock exam
    mock: null,
    mockTimerId: null
  };

  /* ---------------- Utilities ---------------- */
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function pad2(n) { return String(n).padStart(2, "0"); }

  function renderMdInline(str) {
    return esc(str)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
  }

  function updateWrongBadge() {
    const n = Object.keys(state.wrongIds).length;
    const badge = document.getElementById("wrongBadge");
    if (badge) {
      badge.textContent = String(n);
      badge.hidden = n === 0;
    }
  }

  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    const ico = document.getElementById("themeIcon");
    if (ico) ico.textContent = state.theme === "dark" ? "☀️" : "🌙";
  }

  /* ---------------- Smart Fill-in-the-Blank Grader ---------------- */
  function normalizeStr(s) {
    return String(s || "")
      .trim()
      .toLowerCase()
      .replace(/[\s\u3000]/g, "")
      .replace(/[“”"'《》〈〉「」『』（）()、，,。\.：:；;！!？?]/g, "");
  }

  function checkBlankAnswer(userInput, expected) {
    const u = normalizeStr(userInput);
    if (!u) return false;

    const candidates = [expected];
    // Support parenthetical alternative e.g. "前者（社会制度的腐败）"
    const paren = String(expected).match(/^(.+?)[（(](.+?)[）)]$/);
    if (paren) {
      candidates.push(paren[1], paren[2]);
    }
    // Support slash alternatives if any
    if (String(expected).includes("/")) {
      String(expected).split("/").forEach((p) => candidates.push(p));
    }

    for (const c of candidates) {
      const nc = normalizeStr(c);
      if (!nc) continue;
      if (u === nc) return true;
      // Allow optional trailing 年 / 月 / 日 / % / 运动 / 制度
      if (/^\d+$/.test(nc) && (u === nc + "年" || u === nc + "月" || u === nc + "日" || u === nc + "%")) return true;
      if (u + "的" === nc || nc + "的" === u) return true;
    }
    return false;
  }

  function buildBlankStemHtml(q, prefix, values, statusArr, disabled) {
    const parts = q.stem.split("`________`");
    let html = "";
    for (let i = 0; i < parts.length; i++) {
      html += renderMdInline(parts[i]);
      if (i < parts.length - 1) {
        const expected = q.answers[i] || "";
        const val = (values && values[i]) || "";
        const widthCh = Math.max(7, Math.min(20, expected.length * 1.9 + 2));
        let cls = "blank-input";
        let fixTag = "";
        if (statusArr && typeof statusArr[i] === "boolean") {
          cls += statusArr[i] ? " ok" : " bad";
          if (!statusArr[i]) fixTag = `<span class="blank-fix-tag">→ ${esc(expected)}</span>`;
        }
        html += `<span class="blank-wrap"><input type="text" class="${cls}" style="width:${widthCh}ch;" data-${prefix}="${q.id}:${i}" value="${esc(val)}" placeholder="填空 ${i + 1}" ${disabled ? "readonly" : ""} autocomplete="off" />${fixTag}</span>`;
      }
    }
    return html;
  }

  /* ---------------- Navigation ---------------- */
  function switchView(name) {
    ui.view = name;
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    const target = document.getElementById("view-" + name);
    if (target) target.classList.add("active");
    document.querySelectorAll(".nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === name);
    });
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderCurrentView() {
    if (ui.view === "dashboard") renderDashboard();
    else if (ui.view === "practice") renderPractice();
    else if (ui.view === "essays") renderEssays();
    else if (ui.view === "architecture") renderArchitecture();
    else if (ui.view === "mock") renderMock();
    else if (ui.view === "wrong") renderWrong();
  }

  /* ---------------- View 1: Dashboard ---------------- */
  function renderDashboard() {
    const qs = DATA.questions;
    const redQs = qs.filter((q) => q.priority === "red");
    const blkQs = qs.filter((q) => q.priority === "black");
    const doneAll = qs.filter((q) => state.answered[q.id]).length;
    const rightAll = qs.filter((q) => state.answered[q.id]?.correct).length;
    const accAll = doneAll ? Math.round((rightAll / doneAll) * 100) : 0;

    const redRight = redQs.filter((q) => state.answered[q.id]?.correct).length;
    const blkRight = blkQs.filter((q) => state.answered[q.id]?.correct).length;
    const essayDone = DATA.essays.filter((e) => state.essayMastered[e.id]).length;
    const wrongCount = Object.keys(state.wrongIds).length;

    const chHtml = DATA.chapters.map((ch) => {
      const chQs = qs.filter((q) => q.chapterId === ch.id);
      const chRed = chQs.filter((q) => q.priority === "red").length;
      const chBlk = chQs.filter((q) => q.priority === "black").length;
      const chRight = chQs.filter((q) => state.answered[q.id]?.correct).length;
      const pct = chQs.length ? Math.round((chRight / chQs.length) * 100) : 0;

      return `
        <article class="ch-tile">
          <div class="ch-tile-head">
            <div>
              <div class="ch-tile-code">${esc(ch.code)} · ${esc(ch.pages)}（批注 ${ch.annotatedPages} 页）</div>
              <h3 class="ch-tile-title">${esc(ch.title)}</h3>
            </div>
            <span class="pill ${chRed > 0 ? "pill-red" : "pill-indigo"}">🔴 ${chRed} · ⚫ ${chBlk}</span>
          </div>
          <div class="ch-skip-note">⏭️ 跳过区间：${esc(ch.skipped)}</div>
          <div>
            <div class="stat-label"><span>已做对 ${chRight} / ${chQs.length} 题</span><span>${pct}%</span></div>
            <div class="progress-track"><div class="progress-fill ${pct === 100 ? "green" : ""}" style="width:${pct}%"></div></div>
          </div>
          <div class="ch-tile-foot">
            <span style="font-size:12px; color:var(--ink-muted);">红笔热度 ${"★".repeat(ch.heat)}</span>
            <div class="toolbar-group">
              ${chRed ? `<button class="btn btn-sm btn-red" data-go-ch-red="${ch.id}">🔴 仅刷红笔</button>` : ""}
              <button class="btn btn-sm btn-primary" data-go-ch-all="${ch.id}">⚡ 刷本章 (${chQs.length})</button>
            </div>
          </div>
        </article>
      `;
    }).join("");

    const el = document.getElementById("view-dashboard");
    el.innerHTML = `
      <div class="hero">
        <div class="hero-top">
          <div>
            <div class="hero-kicker">📘 2023 年版教材专属定制 · 428 页精炼为 106 页红黑批注</div>
            <h1>《中国近现代史纲要》在线刷题站</h1>
            <p class="hero-desc">严格按你画的重点命制：<strong>38 组 🔴 红笔核心双题制（选择 + 填空 = 76 题）</strong>、<strong>61 组 ⚫ 黑笔可能考点（61 题）</strong>，外加<strong>早期探索、辛亥革命、红军长征、抗日战争 4 道压轴大题</strong>，共计 <strong>141 题</strong>！</p>
            <div class="hero-actions">
              <button class="hero-btn-red" id="dashRedSprint">🔴 考前急救：专刷红笔核心（76 题）</button>
              <button class="hero-btn-gold" id="dashGoEssays">🔥 攻克 4 大指定压轴大题</button>
              <button class="hero-btn-sub" id="dashGoMock">🎯 开始 100 分限时模拟考</button>
            </div>
          </div>

          <div class="scan-summary-box">
            <div style="font-size:12.5px; color:#f8e5b8; font-weight:600;">🔍 教材减负过滤报告</div>
            <div style="font-size:13px; margin-top:4px;">全书 428 页 → <strong>精选 106 页有批注页</strong></div>
            <div class="scan-ratio-bar"><div class="scan-ratio-kept"></div></div>
            <div style="display:flex; justify-content:space-between; font-size:12px; opacity:.9;">
              <span>必看批注 106 页 (25%)</span>
              <span>已省去 322 页空白</span>
            </div>
            <div style="margin-top:10px; display:flex; flex-wrap:wrap; gap:5px; font-size:11.5px;">
              <span style="background:rgba(236,86,94,0.28); padding:2px 8px; border-radius:6px;">单选 50</span>
              <span style="background:rgba(242,202,107,0.25); padding:2px 8px; border-radius:6px;">多选 18</span>
              <span style="background:rgba(92,146,214,0.28); padding:2px 8px; border-radius:6px;">填空 69</span>
              <span style="background:rgba(56,190,126,0.25); padding:2px 8px; border-radius:6px;">大题 4</span>
            </div>
          </div>
        </div>
      </div>

      <div class="cross-alert">
        <strong>⚠️ 跨课程防串门提醒：</strong>${esc(DATA.meta.crossCourseNote)}
      </div>

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-label"><span>客观+填空总进度</span><span>正确率 ${accAll}%</span></div>
          <div class="stat-value">${doneAll} <span>/ ${qs.length} 题</span></div>
          <div class="progress-track"><div class="progress-fill" style="width:${Math.round((doneAll / qs.length) * 100)}%"></div></div>
        </div>
        <div class="stat-card">
          <div class="stat-label"><span>🔴 红笔核心双题掌握</span><span>${Math.round((redRight / redQs.length) * 100)}%</span></div>
          <div class="stat-value" style="color:var(--red);">${redRight} <span>/ ${redQs.length} 题</span></div>
          <div class="progress-track"><div class="progress-fill red" style="width:${Math.round((redRight / redQs.length) * 100)}%"></div></div>
        </div>
        <div class="stat-card">
          <div class="stat-label"><span>⚫ 黑笔考点 & 🔥 大题</span><span>大题 ${essayDone}/4</span></div>
          <div class="stat-value">${blkRight} <span>/ ${blkQs.length} 题</span></div>
          <div class="progress-track"><div class="progress-fill green" style="width:${Math.round((blkRight / blkQs.length) * 100)}%"></div></div>
        </div>
        <div class="stat-card">
          <div class="stat-label"><span>📕 错题本 / 模考最佳</span><span>模考 ${state.mockBestScore == null ? "--" : state.mockBestScore + "分"}</span></div>
          <div class="stat-value" style="color:${wrongCount ? "var(--red)" : "var(--green)"}">${wrongCount} <span>道错题</span></div>
          <div style="margin-top:8px;">
            <button class="btn btn-sm btn-ghost" id="dashGoWrong">${wrongCount ? "📕 立即消灭错题" : "✨ 去刷题场"}</button>
          </div>
        </div>
      </div>

      <div class="section-header">
        <div>
          <h2 class="section-title">📚 11 模块章节刷题导航（导言 + 第一至十章）</h2>
          <p class="section-sub">点击「🔴 仅刷红笔」优先攻克核心双题，点击「⚡ 刷本章」刷遍该章全部红黑考点</p>
        </div>
      </div>
      <div class="chapters-grid">${chHtml}</div>
    `;

    el.querySelector("#dashRedSprint").onclick = () => {
      ui.pPriority = "red";
      ui.pKind = "all";
      ui.pChapter = "all";
      ui.focusIdx = 0;
      switchView("practice");
      showToast("已筛选全部 76 道 🔴 红笔核心双题（选择 + 填空）！");
    };
    el.querySelector("#dashGoEssays").onclick = () => switchView("essays");
    el.querySelector("#dashGoMock").onclick = () => switchView("mock");
    el.querySelector("#dashGoWrong").onclick = () => switchView(wrongCount ? "wrong" : "practice");

    el.querySelectorAll("[data-go-ch-red]").forEach((b) => {
      b.onclick = () => {
        ui.pPriority = "red";
        ui.pKind = "all";
        ui.pChapter = b.dataset.goChRed;
        ui.focusIdx = 0;
        switchView("practice");
      };
    });
    el.querySelectorAll("[data-go-ch-all]").forEach((b) => {
      b.onclick = () => {
        ui.pPriority = "all";
        ui.pKind = "all";
        ui.pChapter = b.dataset.goChAll;
        ui.focusIdx = 0;
        switchView("practice");
      };
    });
  }

  /* ---------------- View 2: Practice Arena ---------------- */
  function getFilteredQuestions() {
    return DATA.questions.filter((q) => {
      if (ui.pPriority === "red" && q.priority !== "red") return false;
      if (ui.pPriority === "black" && q.priority !== "black") return false;
      if (ui.pPriority === "todo" && state.answered[q.id]) return false;
      if (ui.pKind !== "all" && q.kind !== ui.pKind) return false;
      if (ui.pChapter !== "all" && q.chapterId !== ui.pChapter) return false;
      return true;
    });
  }

  function renderQuestionCardHtml(q, displayIndex, totalInSet) {
    const rec = state.answered[q.id];
    const kindLabel = q.kind === "single" ? "单选题" : q.kind === "multiple" ? "多选题" : "填空题";
    const prioBadge = q.priority === "red"
      ? `<span class="pill pill-red">🔴 红笔核心 · ${kindLabel}</span>`
      : `<span class="pill pill-indigo">⚫ 黑笔考点 · ${kindLabel}</span>`;

    let bodyHtml = "";
    if (q.kind === "single") {
      bodyHtml = `
        <p class="q-stem">${renderMdInline(q.stem)}</p>
        <div class="q-options">
          ${q.options.map((opt, oi) => {
            let cls = "";
            if (rec) {
              if (oi === q.answer) cls = "correct";
              else if (oi === rec.chosen) cls = "wrong";
            }
            return `<button class="opt-btn ${cls}" data-single-opt="${q.id}:${oi}" ${rec ? "disabled" : ""}>${esc(opt)}</button>`;
          }).join("")}
        </div>
      `;
    } else if (q.kind === "multiple") {
      const draft = ui.multiDraft[q.id] || [];
      bodyHtml = `
        <p class="q-stem">${renderMdInline(q.stem)} <span class="pill pill-gold" style="margin-left:6px;">多选 · 全对得分</span></p>
        <div class="q-options">
          ${q.options.map((opt, oi) => {
            let cls = "";
            if (rec) {
              if (q.answer.includes(oi)) cls = "correct";
              else if ((rec.chosen || []).includes(oi)) cls = "wrong";
            } else if (draft.includes(oi)) cls = "selected";
            return `<button class="opt-btn ${cls}" data-multi-opt="${q.id}:${oi}" ${rec ? "disabled" : ""}>${esc(opt)}</button>`;
          }).join("")}
        </div>
        ${!rec ? `<div style="margin-top:12px;"><button class="btn btn-primary btn-sm" data-multi-submit="${q.id}">提交多选答案</button></div>` : ""}
      `;
    } else {
      // Fill-in-the-blank
      const vals = rec ? (rec.chosen || []) : (ui.blankDraft[q.id] || []);
      const statuses = rec ? rec.blankOk : null;
      bodyHtml = `
        <p class="q-stem">${buildBlankStemHtml(q, "blank-inp", vals, statuses, !!rec)}</p>
        ${!rec ? `
          <div class="toolbar-group">
            <button class="btn btn-primary btn-sm" data-blank-submit="${q.id}">✅ 提交核对 (Enter)</button>
            <button class="btn btn-ghost btn-sm" data-blank-peek="${q.id}">👁️ 不会，直接看答案</button>
          </div>
        ` : !rec.correct ? `
          <div class="toolbar-group" style="margin-top:10px;">
            <button class="btn btn-green btn-sm" data-blank-override="${q.id}">✓ 我背的意思对了，手动判对</button>
            <button class="btn btn-ghost btn-sm" data-retry-q="${q.id}">🔁 清空重填一次</button>
          </div>
        ` : ""}
      `;
    }

    const ansBanner = rec ? `
      <div class="q-explain ${rec.correct ? "ok" : ""}">
        ${q.kind === "multiple" ? `<strong>正确答案：${q.answer.map((x) => "ABCD"[x]).join("")}</strong><br/>` : ""}
        <strong>解析与出处：</strong>${esc(q.explain)}
      </div>
    ` : "";

    return `
      <article class="q-card ${q.priority === "red" ? "is-red" : "is-black"}" data-card-qid="${q.id}">
        <div class="q-head">
          <div class="toolbar-group">
            ${prioBadge}
            <span class="pill pill-neutral">#${displayIndex + 1} / ${totalInSet}</span>
            <span class="pill pill-neutral">${esc(chapterMap[q.chapterId]?.code || "")} · ${esc(q.pageTag)}</span>
            <span class="pill pill-gold">${esc(q.topic)}</span>
          </div>
          <div class="toolbar-group">
            ${rec ? `<span class="pill ${rec.correct ? "pill-green" : "pill-red"}">${rec.correct ? "✓ 已做对" : "✕ 已入错题本"}</span>` : ""}
            ${rec ? `<button class="btn btn-sm btn-ghost" data-retry-q="${q.id}">重做</button>` : ""}
          </div>
        </div>
        ${bodyHtml}
        ${ansBanner}
      </article>
    `;
  }

  function renderPractice() {
    const list = getFilteredQuestions();
    if (ui.focusIdx >= list.length) ui.focusIdx = Math.max(0, list.length - 1);

    const el = document.getElementById("view-practice");
    const contentHtml = list.length === 0 ? `
      <div class="card" style="text-align:center; padding:42px;">
        <h3 style="margin:0 0 8px;">🎉 当前筛选条件下已全部刷完（或无匹配题目）！</h3>
        <button class="btn btn-primary" id="resetPracticeFilter">显示全部 137 题</button>
      </div>
    ` : ui.pMode === "focus" ? `
      ${renderQuestionCardHtml(list[ui.focusIdx], ui.focusIdx, list.length)}
      <div class="card" style="padding:14px 18px;">
        <div class="focus-nav-bar" style="margin-top:0; padding-top:0; border-top:none;">
          <div class="toolbar-group">
            <button class="btn btn-ghost" id="focusPrevBtn" ${ui.focusIdx === 0 ? "disabled" : ""}>← 上一题</button>
            <button class="btn btn-primary" id="focusNextBtn" ${ui.focusIdx >= list.length - 1 ? "disabled" : ""}>下一题 →</button>
            <button class="btn btn-gold btn-sm" id="focusJumpTodoBtn">跳至下一道未做题</button>
          </div>
          <span style="font-size:12.5px; color:var(--ink-muted);">快捷键：选择题按 1–4 选 A–D · 填空按 Enter 提交 · ← / → 切题</span>
        </div>
      </div>
    ` : list.map((q, i) => renderQuestionCardHtml(q, i, list.length)).join("");

    el.innerHTML = `
      <div class="section-header">
        <div>
          <h2 class="section-title">📝 全能刷题场（单选 50 · 多选 18 · 填空 69）</h2>
          <p class="section-sub">支持一键切换「仅刷 🔴 红笔核心双题」与「沉浸单题 / 列表连刷」模式，填空题直接在句子中作答并智能判分</p>
        </div>
      </div>

      <div class="filter-panel">
        <div class="filter-row">
          <div class="subtabs">
            <button class="subtab-btn ${ui.pPriority === "all" ? "active" : ""}" data-prio="all">全部 (137)</button>
            <button class="subtab-btn red-tab ${ui.pPriority === "red" ? "active" : ""}" data-prio="red">🔴 红笔核心 (76)</button>
            <button class="subtab-btn ${ui.pPriority === "black" ? "active" : ""}" data-prio="black">⚫ 黑笔考点 (61)</button>
            <button class="subtab-btn ${ui.pPriority === "todo" ? "active" : ""}" data-prio="todo">⏳ 仅看未做</button>
          </div>
          <div class="subtabs">
            <button class="subtab-btn ${ui.pMode === "focus" ? "active" : ""}" data-pmode="focus">🎯 沉浸单题</button>
            <button class="subtab-btn ${ui.pMode === "list" ? "active" : ""}" data-pmode="list">📋 列表连刷</button>
          </div>
        </div>
        <div class="filter-row">
          <div class="toolbar-group">
            <select class="select-input" id="practiceChSel">
              <option value="all" ${ui.pChapter === "all" ? "selected" : ""}>全部章节 (11模块)</option>
              ${DATA.chapters.map((c) => `<option value="${c.id}" ${ui.pChapter === c.id ? "selected" : ""}>${esc(c.code)} ${esc(c.title)}</option>`).join("")}
            </select>
            <select class="select-input" id="practiceKindSel">
              <option value="all" ${ui.pKind === "all" ? "selected" : ""}>全部题型</option>
              <option value="single" ${ui.pKind === "single" ? "selected" : ""}>仅单选题</option>
              <option value="multiple" ${ui.pKind === "multiple" ? "selected" : ""}>仅多选题</option>
              <option value="blank" ${ui.pKind === "blank" ? "selected" : ""}>仅填空题</option>
            </select>
            <span class="pill pill-neutral">筛选结果：${list.length} 题</span>
          </div>
          <button class="btn btn-sm btn-ghost" id="clearFilteredAnsBtn">清空当前筛选作答记录</button>
        </div>
      </div>

      ${contentHtml}
    `;

    el.querySelectorAll("[data-prio]").forEach((b) => {
      b.onclick = () => { ui.pPriority = b.dataset.prio; ui.focusIdx = 0; renderPractice(); };
    });
    el.querySelectorAll("[data-pmode]").forEach((b) => {
      b.onclick = () => { ui.pMode = b.dataset.pmode; renderPractice(); };
    });
    el.querySelector("#practiceChSel").onchange = (e) => { ui.pChapter = e.target.value; ui.focusIdx = 0; renderPractice(); };
    el.querySelector("#practiceKindSel").onchange = (e) => { ui.pKind = e.target.value; ui.focusIdx = 0; renderPractice(); };

    const clrBtn = el.querySelector("#clearFilteredAnsBtn");
    if (clrBtn) {
      clrBtn.onclick = () => {
        list.forEach((q) => {
          delete state.answered[q.id];
          delete ui.multiDraft[q.id];
          delete ui.blankDraft[q.id];
        });
        saveState();
        renderPractice();
        showToast("已清空当前筛选题目的作答记录");
      };
    }

    const rst = el.querySelector("#resetPracticeFilter");
    if (rst) {
      rst.onclick = () => { ui.pPriority = "all"; ui.pKind = "all"; ui.pChapter = "all"; ui.focusIdx = 0; renderPractice(); };
    }

    const prevB = el.querySelector("#focusPrevBtn");
    if (prevB) prevB.onclick = () => { if (ui.focusIdx > 0) { ui.focusIdx--; renderPractice(); } };
    const nextB = el.querySelector("#focusNextBtn");
    if (nextB) nextB.onclick = () => { if (ui.focusIdx < list.length - 1) { ui.focusIdx++; renderPractice(); } };
    const todoB = el.querySelector("#focusJumpTodoBtn");
    if (todoB) {
      todoB.onclick = () => {
        const nextTodo = list.findIndex((q, i) => i > ui.focusIdx && !state.answered[q.id]);
        const anyTodo = nextTodo >= 0 ? nextTodo : list.findIndex((q) => !state.answered[q.id]);
        if (anyTodo >= 0) { ui.focusIdx = anyTodo; renderPractice(); }
        else showToast("当前列表全部题目都已做完啦！");
      };
    }

    bindQuestionCardEvents(el, renderPractice);
  }

  function bindQuestionCardEvents(el, rerender) {
    // Single choice
    el.querySelectorAll("[data-single-opt]").forEach((btn) => {
      btn.onclick = () => {
        const [qid, oiStr] = btn.dataset.singleOpt.split(":");
        const oi = Number(oiStr);
        const q = DATA.questions.find((x) => x.id === qid);
        const ok = oi === q.answer;
        state.answered[qid] = { correct: ok, chosen: oi };
        if (!ok) state.wrongIds[qid] = true;
        else delete state.wrongIds[qid];
        saveState();
        rerender();
      };
    });

    // Multiple choice
    el.querySelectorAll("[data-multi-opt]").forEach((btn) => {
      btn.onclick = () => {
        const [qid, oiStr] = btn.dataset.multiOpt.split(":");
        const oi = Number(oiStr);
        const arr = ui.multiDraft[qid] || [];
        const pos = arr.indexOf(oi);
        if (pos >= 0) arr.splice(pos, 1);
        else arr.push(oi);
        ui.multiDraft[qid] = arr;
        btn.classList.toggle("selected", pos < 0);
      };
    });
    el.querySelectorAll("[data-multi-submit]").forEach((btn) => {
      btn.onclick = () => {
        const qid = btn.dataset.multiSubmit;
        const picked = (ui.multiDraft[qid] || []).slice().sort((a, b) => a - b);
        if (!picked.length) { showToast("请先至少选择一个选项"); return; }
        const q = DATA.questions.find((x) => x.id === qid);
        const ok = picked.join(",") === q.answer.slice().sort((a, b) => a - b).join(",");
        state.answered[qid] = { correct: ok, chosen: picked };
        if (!ok) state.wrongIds[qid] = true;
        else delete state.wrongIds[qid];
        saveState();
        rerender();
      };
    });

    // Inline fill-in-the-blank inputs
    el.querySelectorAll("[data-blank-inp]").forEach((inp) => {
      inp.oninput = () => {
        const [qid, idxStr] = inp.dataset.blankInp.split(":");
        ui.blankDraft[qid] = ui.blankDraft[qid] || [];
        ui.blankDraft[qid][Number(idxStr)] = inp.value;
      };
      inp.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          const [qid, idxStr] = inp.dataset.blankInp.split(":");
          const nextInp = el.querySelector(`[data-blank-inp="${qid}:${Number(idxStr) + 1}"]`);
          if (nextInp) nextInp.focus();
          else {
            const sub = el.querySelector(`[data-blank-submit="${qid}"]`);
            if (sub) sub.click();
          }
        }
      };
    });

    el.querySelectorAll("[data-blank-submit]").forEach((btn) => {
      btn.onclick = () => {
        const qid = btn.dataset.blankSubmit;
        const q = DATA.questions.find((x) => x.id === qid);
        const vals = q.answers.map((_, i) => (ui.blankDraft[qid] && ui.blankDraft[qid][i]) || "");
        const blankOk = q.answers.map((exp, i) => checkBlankAnswer(vals[i], exp));
        const allOk = blankOk.every(Boolean);
        state.answered[qid] = { correct: allOk, chosen: vals, blankOk };
        if (!allOk) state.wrongIds[qid] = true;
        else delete state.wrongIds[qid];
        saveState();
        rerender();
      };
    });

    el.querySelectorAll("[data-blank-peek]").forEach((btn) => {
      btn.onclick = () => {
        const qid = btn.dataset.blankPeek;
        const q = DATA.questions.find((x) => x.id === qid);
        const vals = q.answers.map((_, i) => (ui.blankDraft[qid] && ui.blankDraft[qid][i]) || "");
        const blankOk = q.answers.map(() => false);
        state.answered[qid] = { correct: false, chosen: vals, blankOk };
        state.wrongIds[qid] = true;
        saveState();
        rerender();
      };
    });

    el.querySelectorAll("[data-blank-override]").forEach((btn) => {
      btn.onclick = () => {
        const qid = btn.dataset.blankOverride;
        const q = DATA.questions.find((x) => x.id === qid);
        state.answered[qid] = {
          correct: true,
          chosen: (state.answered[qid]?.chosen) || q.answers.slice(),
          blankOk: q.answers.map(() => true)
        };
        delete state.wrongIds[qid];
        saveState();
        rerender();
        showToast("已手动判对并移出错题本！");
      };
    });

    el.querySelectorAll("[data-retry-q]").forEach((btn) => {
      btn.onclick = () => {
        const qid = btn.dataset.retryQ;
        delete state.answered[qid];
        delete ui.multiDraft[qid];
        delete ui.blankDraft[qid];
        saveState();
        rerender();
      };
    });
  }

  /* ---------------- View 3: Four Designated Big Essays ---------------- */
  function renderEssays() {
    const e = DATA.essays[ui.essayIdx];
    const checks = state.essayChecks[e.id] || {};
    const checkedCount = e.keywords.filter((_, i) => checks[i]).length;
    const isMastered = !!state.essayMastered[e.id];
    const open = !!ui.essayModelOpen[e.id];

    const el = document.getElementById("view-essays");
    el.innerHTML = `
      <div class="section-header">
        <div>
          <h2 class="section-title">🔥 四大指定章节压轴大题专训</h2>
          <p class="section-sub">严格针对你点名的 4 大高分章节：早期探索 · 辛亥革命 · 红军长征 · 抗日战争，支持在线草稿 + 踩分点勾选 + 范文对照</p>
        </div>
      </div>

      <div class="essay-tabs">
        ${DATA.essays.map((item, i) => `
          <button class="essay-tab-card ${i === ui.essayIdx ? "active" : ""}" data-select-essay="${i}">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:4px;">
              <span class="pill ${state.essayMastered[item.id] ? "pill-green" : "pill-red"}">
                ${state.essayMastered[item.id] ? "✓ 已背熟" : "大题 " + (i + 1)}
              </span>
            </div>
            <div style="font-weight:700; font-size:14.5px;">${esc(item.badge)}</div>
          </button>
        `).join("")}
      </div>

      <article class="card">
        <div class="q-head">
          <div class="toolbar-group">
            <span class="pill pill-red">${esc(e.badge)}</span>
            <span class="pill ${checkedCount === e.keywords.length ? "pill-green" : "pill-gold"}">
              踩分点自检：${checkedCount} / ${e.keywords.length}
            </span>
          </div>
          <button class="btn btn-sm btn-green ${isMastered ? "active" : ""}" id="toggleEssayMaster">
            ${isMastered ? "✓ 已标记背熟" : "○ 标记为已背熟"}
          </button>
        </div>

        <h3 style="margin:6px 0 8px; font-family:var(--font-serif); font-size:20px;">${esc(e.title)}</h3>
        <div class="essay-prompt-box">${renderMdInline(e.prompt)}</div>

        <div style="font-size:13.5px; font-weight:700; margin-bottom:6px;">✍️ 个人答题草稿（自动保存，建议先列 ①②③ 要点再核对踩分点）：</div>
        <textarea class="scratchpad" id="essayDraftInput" placeholder="试着默写本题核心要点，比如原因①②③、历史意义、红星精神五条...">${esc(state.essayDrafts[e.id] || "")}</textarea>

        <div style="font-size:13.5px; font-weight:700; color:var(--red); margin-bottom:6px;">📌 阅卷核心踩分点自检（背出一条勾一条）：</div>
        <div class="rubric-list">
          ${e.keywords.map((kw, ki) => `
            <label class="rubric-item">
              <input type="checkbox" data-essay-kw="${ki}" ${checks[ki] ? "checked" : ""} />
              <span>${renderMdInline(kw)}</span>
            </label>
          `).join("")}
        </div>

        <div class="toolbar-group">
          <button class="btn btn-primary" id="toggleEssayModelBtn">
            ${open ? "🙈 收起高分参考范文" : "📖 展开高分参考范文"}
          </button>
          <button class="btn btn-ghost" id="essayJumpPractice">⚡ 刷本章客观与填空题</button>
        </div>

        ${open ? `<div class="model-answer-box">${renderMdInline(e.modelAnswer)}</div>` : ""}
      </article>
    `;

    el.querySelectorAll("[data-select-essay]").forEach((b) => {
      b.onclick = () => { ui.essayIdx = Number(b.dataset.selectEssay); renderEssays(); };
    });
    el.querySelector("#essayDraftInput").oninput = (ev) => {
      state.essayDrafts[e.id] = ev.target.value;
      saveState();
    };
    el.querySelectorAll("[data-essay-kw]").forEach((cb) => {
      cb.onchange = () => {
        state.essayChecks[e.id] = state.essayChecks[e.id] || {};
        state.essayChecks[e.id][cb.dataset.essayKw] = cb.checked;
        saveState();
        renderEssays();
      };
    });
    el.querySelector("#toggleEssayMaster").onclick = () => {
      if (state.essayMastered[e.id]) delete state.essayMastered[e.id];
      else state.essayMastered[e.id] = true;
      saveState();
      renderEssays();
    };
    el.querySelector("#toggleEssayModelBtn").onclick = () => {
      ui.essayModelOpen[e.id] = !ui.essayModelOpen[e.id];
      renderEssays();
    };
    el.querySelector("#essayJumpPractice").onclick = () => {
      ui.pChapter = e.chapterId;
      ui.pPriority = "all";
      ui.pKind = "all";
      ui.focusIdx = 0;
      switchView("practice");
    };
  }

  /* ---------------- View 4: Red/Black Architecture ---------------- */
  function renderArchitecture() {
    const el = document.getElementById("view-architecture");
    let bodyHtml = "";

    if (ui.archTab === "compare") {
      bodyHtml = `
        <div class="${ui.archCloze ? "cloze-active" : ""}">
          ${DATA.compareTables.map((t) => `
            <div class="matrix-card">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                <h3 style="margin:0; font-family:var(--font-serif); font-size:18px;">${esc(t.title)}</h3>
                <span class="pill pill-red">${esc(t.badge)}</span>
              </div>
              <div class="table-wrap">
                <table class="data-table">
                  <thead><tr>${t.headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
                  <tbody>
                    ${t.rows.map((r) => `
                      <tr>
                        <td><strong>${esc(r[0])}</strong></td>
                        <td><span class="pill ${r[1].includes("🔴") ? "pill-red" : "pill-indigo"}">${esc(r[1])}</span></td>
                        <td><span class="cloze-mask" data-mask="1">${esc(r[2])}</span></td>
                        <td><strong>${esc(r[3])}</strong></td>
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              </div>
            </div>
          `).join("")}
        </div>
      `;
    } else {
      const list = DATA.pointSummaries.filter((p) => {
        if (ui.archChapter !== "all" && p.chapterId !== ui.archChapter) return false;
        if (ui.archPriority !== "all" && p.priority !== ui.archPriority) return false;
        return true;
      });
      bodyHtml = `
        <div class="filter-panel">
          <div class="filter-row">
            <div class="toolbar-group">
              <select class="select-input" id="archChSel">
                <option value="all" ${ui.archChapter === "all" ? "selected" : ""}>全部章节 (99 组知识点)</option>
                ${DATA.chapters.map((c) => `<option value="${c.id}" ${ui.archChapter === c.id ? "selected" : ""}>${esc(c.code)} ${esc(c.title)}</option>`).join("")}
              </select>
              <button class="subtab-btn ${ui.archPriority === "all" ? "active" : ""}" data-aprio="all">全部 (${DATA.pointSummaries.length})</button>
              <button class="subtab-btn red-tab ${ui.archPriority === "red" ? "active" : ""}" data-aprio="red">🔴 红笔核心 (38)</button>
              <button class="subtab-btn ${ui.archPriority === "black" ? "active" : ""}" data-aprio="black">⚫ 黑笔考点 (61)</button>
            </div>
            <span class="pill pill-neutral">当前显示 ${list.length} 组</span>
          </div>
        </div>

        <div class="${ui.archCloze ? "cloze-active" : ""}">
          ${list.map((p) => `
            <div class="arch-item ${p.priority === "red" ? "is-red" : "is-black"}">
              <div style="flex:1;">
                <div class="toolbar-group" style="margin-bottom:4px;">
                  <span class="pill ${p.priority === "red" ? "pill-red" : "pill-indigo"}">${p.priority === "red" ? "🔴 红笔核心（双题）" : "⚫ 黑笔考点"}</span>
                  <span class="pill pill-neutral">#${p.groupNum} · ${esc(chapterMap[p.chapterId]?.code || "")} · ${esc(p.pageTag)}</span>
                </div>
                <div style="font-weight:700; font-size:15px;">${esc(p.topic)}</div>
                <div class="arch-ans"><span class="cloze-mask" data-mask="1">${esc(p.ansRaw)}</span></div>
              </div>
              <button class="btn btn-sm btn-ghost" data-jump-group="${p.groupNum}">去刷这题 →</button>
            </div>
          `).join("")}
        </div>
      `;
    }

    el.innerHTML = `
      <div class="section-header">
        <div>
          <h2 class="section-title">🗺️ 全书红黑考点架构与三大专题对比</h2>
          <p class="section-sub">先过一遍架构找准逻辑，再开启「遮罩背诵」自测，点右侧按钮秒跳对应真题！</p>
        </div>
        <button class="btn ${ui.archCloze ? "btn-red" : "btn-ghost"}" id="toggleArchCloze">
          ${ui.archCloze ? "👁️ 退出遮罩模式" : "🫣 开启核心答案遮罩背诵"}
        </button>
      </div>

      <div class="subtabs" style="margin-bottom:16px;">
        <button class="subtab-btn ${ui.archTab === "chapters" ? "active" : ""}" data-atab="chapters">📑 99 组红黑考点清单</button>
        <button class="subtab-btn ${ui.archTab === "compare" ? "active" : ""}" data-atab="compare">⚖️ 三大高频横纵对比表</button>
      </div>

      ${bodyHtml}
    `;

    el.querySelector("#toggleArchCloze").onclick = () => {
      ui.archCloze = !ui.archCloze;
      renderArchitecture();
      if (ui.archCloze) showToast("已开启遮罩模式，点击红色块可单个揭晓答案");
    };
    el.querySelectorAll("[data-atab]").forEach((b) => {
      b.onclick = () => { ui.archTab = b.dataset.atab; renderArchitecture(); };
    });
    const chSel = el.querySelector("#archChSel");
    if (chSel) chSel.onchange = (e) => { ui.archChapter = e.target.value; renderArchitecture(); };
    el.querySelectorAll("[data-aprio]").forEach((b) => {
      b.onclick = () => { ui.archPriority = b.dataset.aprio; renderArchitecture(); };
    });
    el.querySelectorAll('[data-mask="1"]').forEach((m) => {
      m.onclick = () => { if (ui.archCloze) m.classList.toggle("revealed"); };
    });
    el.querySelectorAll("[data-jump-group]").forEach((b) => {
      b.onclick = () => {
        const gNum = Number(b.dataset.jumpGroup);
        ui.pPriority = "all";
        ui.pKind = "all";
        ui.pChapter = "all";
        ui.pMode = "focus";
        const idx = DATA.questions.findIndex((q) => q.groupNum === gNum);
        ui.focusIdx = idx >= 0 ? idx : 0;
        switchView("practice");
      };
    });
  }

  /* ---------------- View 5: Timed Mock Exam ---------------- */
  function sampleN(arr, n) {
    const c = arr.slice();
    for (let i = c.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [c[i], c[j]] = [c[j], c[i]];
    }
    return c.slice(0, Math.min(n, c.length));
  }

  function stopMockTimer() {
    if (ui.mockTimerId) { clearInterval(ui.mockTimerId); ui.mockTimerId = null; }
  }

  function startMockTimer() {
    stopMockTimer();
    ui.mockTimerId = setInterval(() => {
      if (!ui.mock || ui.mock.submitted || ui.mock.paused) return;
      ui.mock.secLeft = Math.max(0, ui.mock.secLeft - 1);
      const tEl = document.getElementById("mockTimerVal");
      if (tEl) tEl.textContent = pad2(Math.floor(ui.mock.secLeft / 60)) + ":" + pad2(ui.mock.secLeft % 60);
      if (ui.mock.secLeft === 0) submitMock();
    }, 1000);
  }

  function startMockPaper(preset) {
    stopMockTimer();
    let single, multiple, blank, essays, title, mins, sPt, mPt, bPt, ePt;
    if (preset === "red") {
      const redChoices = DATA.questions.filter((q) => q.priority === "red" && (q.kind === "single" || q.kind === "multiple"));
      single = sampleN(redChoices.filter((q) => q.kind === "single"), 14); // 14 * 2 = 28
      multiple = sampleN(redChoices.filter((q) => q.kind === "multiple"), 6); // 6 * 2 = 12
      blank = sampleN(DATA.questions.filter((q) => q.priority === "red" && q.kind === "blank"), 15); // 15 * 2 = 30
      essays = sampleN(DATA.essays, 2); // 2 * 15 = 30
      title = "🔴 红笔核心急救卷（45 分钟 · 100 分）";
      mins = 45; sPt = 2; mPt = 2; bPt = 2; ePt = 15;
    } else {
      single = sampleN(DATA.questions.filter((q) => q.kind === "single"), 20);   // 20 * 1.5 = 30
      multiple = sampleN(DATA.questions.filter((q) => q.kind === "multiple"), 10); // 10 * 2 = 20
      blank = sampleN(DATA.questions.filter((q) => q.kind === "blank"), 10);     // 10 * 2 = 20
      essays = sampleN(DATA.essays, 2);                                          // 2 * 15 = 30
      title = "🎓 史纲全真期末模拟卷（90 分钟 · 100 分）";
      mins = 90; sPt = 1.5; mPt = 2; bPt = 2; ePt = 15;
    }

    ui.mock = {
      preset, title, sPt, mPt, bPt, ePt,
      single, multiple, blank, essays,
      sAns: {}, mAns: {}, bAns: {}, bOk: {},
      eDraft: {}, eScore: { 0: 10, 1: 10 },
      submitted: false, paused: false, secLeft: mins * 60
    };
    startMockTimer();
    renderMock();
  }

  function calcMockScore() {
    const m = ui.mock;
    let sScore = 0, sRight = 0;
    m.single.forEach((q, i) => { if (m.sAns[i] === q.answer) { sScore += m.sPt; sRight++; } });
    let mScore = 0, mRight = 0;
    m.multiple.forEach((q, i) => {
      const p = (m.mAns[i] || []).slice().sort().join(",");
      if (p && p === q.answer.slice().sort().join(",")) { mScore += m.mPt; mRight++; }
    });
    let bScore = 0, bRight = 0;
    m.blank.forEach((q, i) => {
      const arr = m.bOk[i] || [];
      if (arr.length === q.answers.length && arr.every(Boolean)) { bScore += m.bPt; bRight++; }
      else if (arr.length) {
        // Partial credit proportional to blanks filled right
        const ratio = arr.filter(Boolean).length / q.answers.length;
        bScore += Math.round(m.bPt * ratio * 10) / 10;
      }
    });
    let eScore = 0;
    m.essays.forEach((_, i) => { eScore += Number(m.eScore[i] || 0); });
    const total = Math.round((sScore + mScore + bScore + eScore) * 10) / 10;
    return { sScore, sRight, mScore, mRight, bScore: Math.round(bScore * 10) / 10, bRight, eScore, total };
  }

  function submitMock() {
    const m = ui.mock;
    if (!m || m.submitted) return;
    m.submitted = true;
    stopMockTimer();

    m.single.forEach((q, i) => { if (m.sAns[i] !== q.answer) state.wrongIds[q.id] = true; });
    m.multiple.forEach((q, i) => {
      const p = (m.mAns[i] || []).slice().sort().join(",");
      if (p !== q.answer.slice().sort().join(",")) state.wrongIds[q.id] = true;
    });
    m.blank.forEach((q, i) => {
      const vals = m.bAns[i] || [];
      const okArr = q.answers.map((exp, bi) => checkBlankAnswer(vals[bi] || "", exp));
      m.bOk[i] = okArr;
      if (!okArr.every(Boolean)) state.wrongIds[q.id] = true;
    });

    state.mockCount = (state.mockCount || 0) + 1;
    const sc = calcMockScore();
    if (state.mockBestScore == null || sc.total > state.mockBestScore) state.mockBestScore = sc.total;
    saveState();
    renderMock();
    window.scrollTo({ top: 0, behavior: "smooth" });
    showToast("单选、多选与填空已全部自动判分！请拉动下方滑块完成大题自评");
  }

  function renderMock() {
    const el = document.getElementById("view-mock");
    if (!ui.mock) {
      el.innerHTML = `
        <div class="section-header">
          <div>
            <h2 class="section-title">🎯 史纲限时全真模拟测验</h2>
            <p class="section-sub">历史最高成绩：<strong>${state.mockBestScore == null ? "暂无记录" : state.mockBestScore + " / 100 分"}</strong>（已完成 ${state.mockCount} 次）</p>
          </div>
        </div>

        <div class="mock-cards">
          <div class="card" style="border-top:4px solid var(--red);">
            <span class="pill pill-red">考前最推荐 · 45 分钟</span>
            <h3 style="font-family:var(--font-serif); margin:10px 0 6px; font-size:20px;">🔴 红笔核心急救卷（100 分）</h3>
            <p style="font-size:14px; color:var(--ink-secondary); margin:0 0 14px;">100% 抽自你画的 <strong>🔴 红笔核心重点</strong> + 4 大压轴大题：14 单选(28分) + 6 多选(12分) + 15 填空(30分) + 2 大题(30分)。</p>
            <button class="btn btn-red" id="startRedMock">🚀 立即开考红笔急救卷</button>
          </div>
          <div class="card" style="border-top:4px solid var(--indigo);">
            <span class="pill pill-indigo">全书拉网 · 90 分钟</span>
            <h3 style="font-family:var(--font-serif); margin:10px 0 6px; font-size:20px;">🎓 史纲全真期末模拟卷（100 分）</h3>
            <p style="font-size:14px; color:var(--ink-secondary); margin:0 0 14px;">覆盖全部红黑 106 页批注考点：20 单选(30分) + 10 多选(20分) + 10 填空(20分) + 2 压轴大题(30分)，全自动判分+错题归档。</p>
            <button class="btn btn-primary" id="startFullMock">🚀 立即开考全真模拟卷</button>
          </div>
        </div>
      `;
      el.querySelector("#startRedMock").onclick = () => startMockPaper("red");
      el.querySelector("#startFullMock").onclick = () => startMockPaper("full");
      return;
    }

    const m = ui.mock;
    const sc = m.submitted ? calcMockScore() : null;
    const timeStr = pad2(Math.floor(m.secLeft / 60)) + ":" + pad2(m.secLeft % 60);

    el.innerHTML = `
      ${m.submitted ? `
        <div class="score-report">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:14px;">
            <div>
              <span class="pill pill-gold">📊 模拟成绩诊断单</span>
              <h2 style="font-family:var(--font-serif); margin:8px 0 4px;">
                总分：<span style="color:var(--red); font-size:34px;" id="mockTotalScoreVal">${sc.total}</span> / 100 分
              </h2>
              <p style="margin:0; font-size:13.8px; color:var(--ink-secondary);">
                单选 ${sc.sScore}分(${sc.sRight}/${m.single.length}) · 多选 ${sc.mScore}分(${sc.mRight}/${m.multiple.length}) · 填空 ${sc.bScore}分(全对 ${sc.bRight}/${m.blank.length}) · 大题自评 ${sc.eScore}分
              </p>
            </div>
            <div class="toolbar-group">
              <button class="btn btn-primary" id="mockNewBtn">🔄 重抽新卷</button>
              <button class="btn btn-ghost" id="mockBackMenu">返回试卷选择</button>
            </div>
          </div>
        </div>
      ` : ""}

      <div class="mock-banner">
        <div>
          <strong>${esc(m.title)}</strong>
          <div style="font-size:13px; color:var(--ink-secondary);">单选 ${m.single.length} · 多选 ${m.multiple.length} · 填空 ${m.blank.length} · 压轴大题 ${m.essays.length}</div>
        </div>
        <div class="toolbar-group">
          <span class="mock-timer" id="mockTimerVal">${timeStr}</span>
          ${!m.submitted ? `
            <button class="btn btn-sm btn-ghost" id="mockPauseBtn">${m.paused ? "▶ 继续" : "⏸ 暂停"}</button>
            <button class="btn btn-red" id="mockSubmitBtn">✅ 交卷并自动判分</button>
          ` : `<button class="btn btn-sm btn-ghost" id="mockBackMenu2">返回选择</button>`}
        </div>
      </div>

      <h3 style="font-family:var(--font-serif); margin:18px 0 10px;">一、单项选择题（共 ${m.single.length} 题，每题 ${m.sPt} 分）</h3>
      ${m.single.map((q, i) => `
        <article class="q-card ${q.priority === "red" ? "is-red" : "is-black"}">
          <div class="q-head">
            <span class="pill pill-indigo">单选 ${i + 1} · ${esc(q.pageTag)}</span>
            ${m.submitted ? `<span class="pill ${m.sAns[i] === q.answer ? "pill-green" : "pill-red"}">${m.sAns[i] === q.answer ? "+" + m.sPt + "分" : "0分"}</span>` : ""}
          </div>
          <p class="q-stem">${renderMdInline(q.stem)}</p>
          <div class="q-options">
            ${q.options.map((opt, oi) => {
              let cls = "";
              if (m.submitted) {
                if (oi === q.answer) cls = "correct";
                else if (oi === m.sAns[i]) cls = "wrong";
              } else if (m.sAns[i] === oi) cls = "selected";
              return `<button class="opt-btn ${cls}" data-ms="${i}:${oi}" ${m.submitted ? "disabled" : ""}>${esc(opt)}</button>`;
            }).join("")}
          </div>
          ${m.submitted ? `<div class="q-explain ${m.sAns[i] === q.answer ? "ok" : ""}">${esc(q.explain)}</div>` : ""}
        </article>
      `).join("")}

      <h3 style="font-family:var(--font-serif); margin:22px 0 10px;">二、多项选择题（共 ${m.multiple.length} 题，每题 ${m.mPt} 分）</h3>
      ${m.multiple.map((q, i) => {
        const picked = m.mAns[i] || [];
        const ok = picked.slice().sort().join(",") === q.answer.slice().sort().join(",");
        return `
          <article class="q-card ${q.priority === "red" ? "is-red" : "is-black"}">
            <div class="q-head">
              <span class="pill pill-gold">多选 ${i + 1} · ${esc(q.pageTag)}</span>
              ${m.submitted ? `<span class="pill ${ok ? "pill-green" : "pill-red"}">${ok ? "+" + m.mPt + "分" : "0分"}</span>` : ""}
            </div>
            <p class="q-stem">${renderMdInline(q.stem)}</p>
            <div class="q-options">
              ${q.options.map((opt, oi) => {
                let cls = "";
                if (m.submitted) {
                  if (q.answer.includes(oi)) cls = "correct";
                  else if (picked.includes(oi)) cls = "wrong";
                } else if (picked.includes(oi)) cls = "selected";
                return `<button class="opt-btn ${cls}" data-mm="${i}:${oi}" ${m.submitted ? "disabled" : ""}>${esc(opt)}</button>`;
              }).join("")}
            </div>
            ${m.submitted ? `<div class="q-explain ${ok ? "ok" : ""}"><strong>正确答案：${q.answer.map((x) => "ABCD"[x]).join("")}</strong> · ${esc(q.explain)}</div>` : ""}
          </article>
        `;
      }).join("")}

      <h3 style="font-family:var(--font-serif); margin:22px 0 10px;">三、填空题（共 ${m.blank.length} 题，每题 ${m.bPt} 分，按空给分）</h3>
      ${m.blank.map((q, i) => {
        const vals = m.bAns[i] || [];
        const okArr = m.submitted ? m.bOk[i] : null;
        return `
          <article class="q-card ${q.priority === "red" ? "is-red" : "is-black"}">
            <div class="q-head">
              <span class="pill pill-red">填空 ${i + 1} · ${esc(q.pageTag)}</span>
              ${m.submitted ? `<span class="pill ${okArr.every(Boolean) ? "pill-green" : "pill-gold"}">对 ${okArr.filter(Boolean).length} / ${q.answers.length} 空</span>` : ""}
            </div>
            <p class="q-stem">${buildBlankStemHtml(q, "mb-" + i, vals, okArr, m.submitted)}</p>
            ${m.submitted ? `<div class="q-explain ${okArr.every(Boolean) ? "ok" : ""}">${esc(q.explain)}</div>` : ""}
          </article>
        `;
      }).join("")}

      <h3 style="font-family:var(--font-serif); margin:22px 0 10px;">四、专题压轴大题（共 ${m.essays.length} 题，每题 ${m.ePt} 分）</h3>
      ${m.essays.map((e, i) => `
        <article class="q-card is-red">
          <div class="q-head">
            <span class="pill pill-red">${esc(e.badge)}（${m.ePt} 分）</span>
            ${m.submitted ? `<span class="pill pill-gold" id="mockEPill-${i}">自评：${m.eScore[i]} / ${m.ePt} 分</span>` : ""}
          </div>
          <div class="essay-prompt-box">${renderMdInline(e.prompt)}</div>
          <textarea class="scratchpad" data-me-draft="${i}" placeholder="写出你的答题要点 ①②③ ..." ${m.submitted ? "readonly" : ""}>${esc(m.eDraft[i] || "")}</textarea>
          ${m.submitted ? `
            <div class="q-explain ok">
              <strong>核心踩分点：</strong>
              <ul style="margin:6px 0 8px 18px; padding:0;">${e.keywords.map((k) => `<li>${renderMdInline(k)}</li>`).join("")}</ul>
              <div class="model-answer-box">${renderMdInline(e.modelAnswer)}</div>
              <div style="margin-top:10px; display:flex; align-items:center; gap:10px;">
                <label><strong>对照踩分点自评（0–${m.ePt}分）：</strong></label>
                <input type="range" min="0" max="${m.ePt}" step="1" value="${m.eScore[i]}" data-me-score="${i}" />
                <strong id="mockELbl-${i}">${m.eScore[i]} 分</strong>
              </div>
            </div>
          ` : ""}
        </article>
      `).join("")}
    `;

    const pBtn = el.querySelector("#mockPauseBtn");
    if (pBtn) pBtn.onclick = () => { m.paused = !m.paused; renderMock(); };
    const sBtn = el.querySelector("#mockSubmitBtn");
    if (sBtn) sBtn.onclick = submitMock;
    const nBtn = el.querySelector("#mockNewBtn");
    if (nBtn) nBtn.onclick = () => startMockPaper(m.preset);
    const bk1 = el.querySelector("#mockBackMenu");
    if (bk1) bk1.onclick = () => { stopMockTimer(); ui.mock = null; renderMock(); };
    const bk2 = el.querySelector("#mockBackMenu2");
    if (bk2) bk2.onclick = () => { stopMockTimer(); ui.mock = null; renderMock(); };

    el.querySelectorAll("[data-ms]").forEach((b) => {
      b.onclick = () => {
        const [i, oi] = b.dataset.ms.split(":").map(Number);
        m.sAns[i] = oi;
        b.parentElement.querySelectorAll(".opt-btn").forEach((x, idx) => x.classList.toggle("selected", idx === oi));
      };
    });
    el.querySelectorAll("[data-mm]").forEach((b) => {
      b.onclick = () => {
        const [i, oi] = b.dataset.mm.split(":").map(Number);
        const arr = m.mAns[i] || [];
        const pos = arr.indexOf(oi);
        if (pos >= 0) arr.splice(pos, 1); else arr.push(oi);
        m.mAns[i] = arr;
        b.classList.toggle("selected", pos < 0);
      };
    });
    m.blank.forEach((q, i) => {
      el.querySelectorAll(`[data-mb-${i}]`).forEach((inp) => {
        inp.oninput = () => {
          const bi = Number(inp.getAttribute(`data-mb-${i}`).split(":")[1]);
          m.bAns[i] = m.bAns[i] || [];
          m.bAns[i][bi] = inp.value;
        };
      });
    });
    el.querySelectorAll("[data-me-draft]").forEach((ta) => {
      ta.oninput = () => { m.eDraft[Number(ta.dataset.meDraft)] = ta.value; };
    });
    el.querySelectorAll("[data-me-score]").forEach((r) => {
      r.oninput = () => {
        const i = Number(r.dataset.meScore);
        m.eScore[i] = Number(r.value);
        const lbl = document.getElementById("mockELbl-" + i);
        if (lbl) lbl.textContent = r.value + " 分";
        const pill = document.getElementById("mockEPill-" + i);
        if (pill) pill.textContent = "自评：" + r.value + " / " + m.ePt + " 分";
        const tot = document.getElementById("mockTotalScoreVal");
        if (tot) tot.textContent = String(calcMockScore().total);
      };
      r.onchange = () => {
        const sc2 = calcMockScore();
        if (state.mockBestScore == null || sc2.total > state.mockBestScore) {
          state.mockBestScore = sc2.total;
          saveState();
        }
      };
    });
  }

  /* ---------------- View 6: Wrong Notebook ---------------- */
  function renderWrong() {
    const ids = Object.keys(state.wrongIds);
    const list = DATA.questions.filter((q) => ids.includes(q.id));
    const el = document.getElementById("view-wrong");

    if (!list.length) {
      el.innerHTML = `
        <div class="card" style="text-align:center; padding:48px 20px;">
          <div style="font-size:38px; margin-bottom:10px;">✨</div>
          <h3 style="margin:0 0 8px;">错题本已清零！</h3>
          <p style="color:var(--ink-secondary); margin:0 0 18px;">在刷题场或模拟考中答错的单选、多选、填空题会自动收录到这里，重做答对即自动消除。</p>
          <button class="btn btn-primary" id="wrongGoPractice">前往刷题场继续刷题</button>
        </div>
      `;
      el.querySelector("#wrongGoPractice").onclick = () => switchView("practice");
      return;
    }

    el.innerHTML = `
      <div class="section-header">
        <div>
          <h2 class="section-title">📕 专属错题本（共 ${list.length} 题待攻克）</h2>
          <p class="section-sub">点击每题右上角「重做」并答对，或点击「移出错题本」即可消去</p>
        </div>
        <button class="btn btn-sm btn-ghost" id="clearWrongAllBtn">清空错题本</button>
      </div>
      ${list.map((q, i) => `
        <div>
          ${renderQuestionCardHtml(q, i, list.length)}
        </div>
      `).join("")}
    `;

    el.querySelector("#clearWrongAllBtn").onclick = () => {
      state.wrongIds = {};
      saveState();
      renderWrong();
      showToast("错题本已清空");
    };

    bindQuestionCardEvents(el, renderWrong);
  }

  /* ---------------- Global Search (Ctrl+K) ---------------- */
  function openSearch() {
    document.getElementById("searchModal").hidden = false;
    const inp = document.getElementById("globalSearchInput");
    inp.value = "";
    inp.focus();
    renderSearch("");
  }
  function closeSearch() { document.getElementById("searchModal").hidden = true; }

  function renderSearch(raw) {
    const box = document.getElementById("globalSearchResults");
    const q = raw.trim().toLowerCase();
    if (!q) {
      box.innerHTML = '<div class="search-empty">输入关键词即时检索全部 141 道题、99 组红黑考点及教材页码（如：资本输出、P135、长征精神、四马分肥、红船）</div>';
      return;
    }
    const hits = [];
    DATA.questions.forEach((item, idx) => {
      const hay = (item.topic + " " + item.pageTag + " " + item.stem + " " + item.explain).toLowerCase();
      if (hay.includes(q)) {
        hits.push({
          badge: (item.priority === "red" ? "🔴 " : "⚫ ") + (item.kind === "blank" ? "填空" : item.kind === "multiple" ? "多选" : "单选"),
          title: item.topic + "（" + item.pageTag + "）",
          desc: item.stem.replace(/`________`/g, "____"),
          go: () => { ui.pPriority = "all"; ui.pKind = "all"; ui.pChapter = "all"; ui.pMode = "focus"; ui.focusIdx = idx; switchView("practice"); }
        });
      }
    });
    DATA.essays.forEach((e, idx) => {
      const hay = (e.title + " " + e.badge + " " + e.prompt + " " + e.keywords.join(" ")).toLowerCase();
      if (hay.includes(q)) {
        hits.push({
          badge: "🔥 压轴大题",
          title: e.title,
          desc: e.badge,
          go: () => { ui.essayIdx = idx; switchView("essays"); }
        });
      }
    });

    if (!hits.length) {
      box.innerHTML = `<div class="search-empty">未找到“${esc(raw)}”，换个关键词试试吧～</div>`;
      return;
    }
    box.innerHTML = hits.slice(0, 24).map((h, i) => `
      <div class="search-hit" data-shit="${i}">
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:2px;">
          <span class="pill ${h.badge.includes("🔴") || h.badge.includes("🔥") ? "pill-red" : "pill-indigo"}">${esc(h.badge)}</span>
          <strong style="font-size:14px;">${esc(h.title)}</strong>
        </div>
        <div style="font-size:12.5px; color:var(--ink-secondary); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(h.desc)}</div>
      </div>
    `).join("");

    box.querySelectorAll("[data-shit]").forEach((node) => {
      node.onclick = () => { closeSearch(); hits[Number(node.dataset.shit)].go(); };
    });
  }

  /* ---------------- Init & Keyboard Shortcuts ---------------- */
  function init() {
    applyTheme();
    updateWrongBadge();

    const brand = document.getElementById("brandHome");
    brand.onclick = () => switchView("dashboard");
    brand.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); switchView("dashboard"); } };

    document.querySelectorAll(".nav-btn").forEach((b) => {
      b.onclick = () => switchView(b.dataset.view);
    });

    document.getElementById("themeToggleBtn").onclick = () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      applyTheme();
      saveState();
      showToast(state.theme === "dark" ? "已切换为深夜护眼模式" : "已切换为青史日间模式");
    };

    document.getElementById("openSearchBtn").onclick = openSearch;
    document.getElementById("closeSearchModal").onclick = closeSearch;
    document.getElementById("searchModal").onclick = (e) => { if (e.target.id === "searchModal") closeSearch(); };
    document.getElementById("globalSearchInput").oninput = (e) => renderSearch(e.target.value);

    document.getElementById("resetProgressBtn").onclick = () => {
      if (confirm("确定要重置全部刷题进度、填空记录、大题草稿与错题本吗？")) {
        state = defaultState();
        saveState();
        applyTheme();
        renderCurrentView();
        showToast("已重置全部史纲刷题记录");
      }
    };

    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openSearch();
        return;
      }
      if (e.key === "Escape") { closeSearch(); return; }
      if (ui.view === "practice" && ui.pMode === "focus" && !e.target.closest("input, textarea, select")) {
        if (e.key === "ArrowLeft") { const b = document.getElementById("focusPrevBtn"); if (b && !b.disabled) b.click(); }
        else if (e.key === "ArrowRight") { const b = document.getElementById("focusNextBtn"); if (b && !b.disabled) b.click(); }
        else if (["1", "2", "3", "4"].includes(e.key)) {
          const idx = Number(e.key) - 1;
          const opts = document.querySelectorAll("#view-practice .opt-btn:not(:disabled)");
          if (opts[idx]) opts[idx].click();
        }
      }
    });

    renderDashboard();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
