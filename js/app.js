(function () {
  "use strict";

  const STORAGE_KEY = "ncut_maogai_state_v1";
  const DATA = window.MAOGAI_DATA;
  const COMPARE = window.MAOGAI_COMPARE;
  const QUESTIONS = window.MAOGAI_QUESTIONS;

  const chapterMap = {};
  DATA.chapters.forEach((c) => { chapterMap[c.id] = c; });

  function defaultState() {
    return {
      theme: "light",
      masteredCards: {},
      masteredFlashcards: {},
      answered: {},
      wrongIds: {},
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

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      // Ignore storage quota / privacy errors
    }
    updateWrongBadge();
  }

  let state = loadState();

  // Ephemeral UI state
  const ui = {
    view: "dashboard",
    notesChapter: "ch2",
    notesFilter: "all", // all | ppt | unmastered
    clozeMode: false,

    fcChapter: "all",
    fcOnlyWeak: false,
    fcList: [...COMPARE.flashcards],
    fcIndex: 0,
    fcFlipped: false,

    quizTab: "single", // single | multiple | judge | essay | mock | wrong
    quizChapter: "all",
    multiDraft: {}, // qId -> array of indices
    judgeDraft: {}, // qId -> string
    essayChecks: {}, // eId -> { [idx]: bool }
    essayOpen: {},   // eId -> bool

    mockExam: null, // { single, multiple, judge, essay, answers, submitted, secLeft, timerId, paused, subjScores }

    compareTab: "matrix", // matrix | mnemonics | leaders | timeline
    matrixCloze: false,
    matchGame: null,

    galleryChapter: "all",
    galleryQuery: "",
    lightboxNum: 1
  };

  /* ---------------- Helpers ---------------- */
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function renderClozeText(raw) {
    const safe = esc(raw);
    return safe.replace(/\{\{([^}]+)\}\}/g, function (_, inner) {
      return '<span class="cloze-span" data-cloze="1" title="遮罩模式下点击揭晓">' + inner + "</span>";
    });
  }

  function slidePillsHtml(refs) {
    if (!refs || !refs.length) return "";
    return refs.map((n) => (
      '<button class="slide-ref-btn" data-open-slide="' + n + '">📷 PPT P' + pad2(n) + "</button>"
    )).join("");
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
  }

  function allCards() {
    const arr = [];
    DATA.chapters.forEach((ch) => ch.cards.forEach((c) => arr.push({ ...c, chapterId: ch.id, chapterCode: ch.code })));
    return arr;
  }

  function getWrongCount() {
    return Object.keys(state.wrongIds).length;
  }

  function updateWrongBadge() {
    const badge = document.getElementById("wrongBadge");
    const count = getWrongCount();
    if (count > 0) {
      badge.textContent = String(count);
      badge.hidden = false;
    } else {
      badge.hidden = true;
    }
  }

  /* ---------------- Theme & Navigation ---------------- */
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    const ico = document.getElementById("themeIcon");
    if (ico) ico.textContent = state.theme === "dark" ? "☀️" : "🌙";
  }

  function switchView(viewName) {
    ui.view = viewName;
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    const target = document.getElementById("view-" + viewName);
    if (target) target.classList.add("active");
    document.querySelectorAll(".nav-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === viewName);
    });
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderCurrentView() {
    if (ui.view === "dashboard") renderDashboard();
    else if (ui.view === "notes") renderNotes();
    else if (ui.view === "flashcards") renderFlashcards();
    else if (ui.view === "quiz") renderQuiz();
    else if (ui.view === "compare") renderCompare();
    else if (ui.view === "gallery") renderGallery();
  }

  /* ---------------- View 1: Dashboard ---------------- */
  function renderDashboard() {
    const meta = DATA.courseMeta;
    const cards = allCards();
    const masteredCount = cards.filter((c) => state.masteredCards[c.id]).length;
    const cardPct = Math.round((masteredCount / cards.length) * 100);

    const totalObjQ = QUESTIONS.single.length + QUESTIONS.multiple.length + QUESTIONS.judge.length;
    const answeredCount = Object.keys(state.answered).length;
    const correctCount = Object.values(state.answered).filter((a) => a.correct).length;
    const accPct = answeredCount ? Math.round((correctCount / answeredCount) * 100) : 0;
    const wrongCount = getWrongCount();

    const chHtml = DATA.chapters.map((ch) => {
      const m = ch.cards.filter((c) => state.masteredCards[c.id]).length;
      const pct = Math.round((m / ch.cards.length) * 100);
      const qCount =
        QUESTIONS.single.filter((q) => q.chapterId === ch.id).length +
        QUESTIONS.multiple.filter((q) => q.chapterId === ch.id).length +
        QUESTIONS.judge.filter((q) => q.chapterId === ch.id).length +
        QUESTIONS.essay.filter((q) => q.chapterId === ch.id).length;

      return `
        <article class="ch-tile">
          <div class="ch-tile-head">
            <div>
              <div class="ch-tile-code">${esc(ch.code)} · ${esc(ch.slideRange)}</div>
              <h3 class="ch-tile-title">${esc(ch.title)}</h3>
            </div>
            <span class="pill ${ch.sourceTag.includes("补全") ? "pill-blue" : "pill-red"}">${esc(ch.sourceTag)}</span>
          </div>
          <p class="ch-tile-desc">${esc(ch.overview)}</p>
          <div>
            <div class="stat-label"><span>考点掌握 ${m}/${ch.cards.length}</span><span>${pct}%</span></div>
            <div class="progress-track"><div class="progress-fill ${pct === 100 ? "green" : ""}" style="width:${pct}%"></div></div>
          </div>
          <div class="ch-tile-foot">
            <span class="pill pill-neutral">配套题目 ${qCount} 道</span>
            <div class="toolbar-group">
              <button class="btn btn-sm btn-ghost" data-jump-notes="${ch.id}">📖 精读考点</button>
              <button class="btn btn-sm btn-primary" data-jump-quiz="${ch.id}">⚡ 刷本章题</button>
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
            <div class="hero-kicker">🏫 ${esc(meta.university)} · ${esc(meta.college)} · 课程码 ${esc(meta.courseCode)}</div>
            <h1>《毛概》期末高分冲刺复习站</h1>
            <p class="hero-desc">${esc(meta.textbookNote)}</p>
            <div class="hero-actions">
              <button class="hero-btn-main" id="dashStartCloze">🫣 开启课堂考点遮罩背诵</button>
              <button class="hero-btn-sub" id="dashStartMock">🎯 开始北工大 100 分全真模拟考</button>
              <button class="hero-btn-sub" id="dashOpenGallery">🖼️ 浏览 53 页课堂原图</button>
            </div>
          </div>

          <div class="ncut-badge-box">
            <div class="ncut-badge-title">📋 北工大马院官方教学大纲考核标准</div>
            <div style="font-size:12.5px; opacity:.9;">${esc(meta.credits)} · 公共必修理论课</div>
            <div class="ncut-ratio-bar" title="期末考核 70% + 平时成绩 30%">
              <div class="ncut-ratio-final"></div>
              <div class="ncut-ratio-reg"></div>
            </div>
            <div class="ncut-ratio-legend">
              <span><strong>期末考核 70%</strong></span>
              <span>平时成绩 30%</span>
            </div>
            <div style="font-size:11.5px; opacity:.78; margin-top:4px;">平时：${esc(meta.grading.regularDetail)}</div>
            <div class="ncut-types-list">
              ${meta.examTypes.map((t) => `<span class="ncut-type-chip">${esc(t)}</span>`).join("")}
            </div>
            <div style="margin-top:10px; font-size:12px;">
              <a href="${esc(meta.syllabusUrl)}" target="_blank" rel="noopener" style="color:#ffe3a3;">🔗 查看马院官网课程教学大纲 ↗</a>
            </div>
          </div>
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-label"><span>核心考点卡片</span><span>${cardPct}%</span></div>
          <div class="stat-value">${masteredCount} <span>/ ${cards.length} 组</span></div>
          <div class="progress-track"><div class="progress-fill green" style="width:${cardPct}%"></div></div>
        </div>
        <div class="stat-card">
          <div class="stat-label"><span>客观+辨析已刷</span><span>正确率 ${accPct}%</span></div>
          <div class="stat-value">${answeredCount} <span>/ ${totalObjQ} 题</span></div>
          <div class="progress-track"><div class="progress-fill" style="width:${Math.round((answeredCount / totalObjQ) * 100)}%"></div></div>
        </div>
        <div class="stat-card">
          <div class="stat-label"><span>错题本待攻克</span><span>${wrongCount === 0 ? "清零达成" : "重点消灭"}</span></div>
          <div class="stat-value" style="color:${wrongCount ? "var(--crimson)" : "var(--green)"}">${wrongCount} <span>题</span></div>
          <div style="margin-top:8px;">
            <button class="btn btn-sm btn-ghost" id="dashGoWrong">${wrongCount ? "📕 立即消灭错题" : "✨ 去题库刷题"}</button>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-label"><span>全真模拟最佳成绩</span><span>已考 ${state.mockCount} 次</span></div>
          <div class="stat-value">${state.mockBestScore == null ? "--" : state.mockBestScore} <span>/ 100 分</span></div>
          <div style="margin-top:8px;">
            <button class="btn btn-sm btn-gold" id="dashGoMock2">🎯 立即组卷模考</button>
          </div>
        </div>
      </div>

      <div class="section-header">
        <div>
          <h2 class="section-title">🚀 考前高效三步冲刺法</h2>
          <p class="section-sub">针对北工大毛概“期末占 70% + 含辨析/材料论述”特点定制</p>
        </div>
      </div>

      <div class="plan-grid">
        <div class="plan-card" data-plan-action="cloze">
          <div>
            <div class="plan-step">STEP 01 · 吃透课堂 53 页原件</div>
            <h3>遮罩挖空背诵 + 原图核对</h3>
            <p>把老师 PPT 中红字强调的“两没收一保护、四马分肥 34.5%、论十大关系 3+2+5、转变发展方式五要素”全部挖空自测，点卡片随时核对 PPT 原片。</p>
          </div>
          <div><span class="pill pill-red">建议耗时 40 分钟 →</span></div>
        </div>
        <div class="plan-card" data-plan-action="compare">
          <div>
            <div class="plan-step">STEP 02 · 攻克单选/辨析失分重灾区</div>
            <h3>易混定位矩阵 + 领导人思想连连看</h3>
            <p>死磕最容易张冠李戴的定位词（第一要义/核心立场/根本方法、动力/目的/前提、根本政治制度 vs 基本政治制度）与 Slide 26–27 六位领导人观点配对。</p>
          </div>
          <div><span class="pill pill-gold">建议耗时 25 分钟 →</span></div>
        </div>
        <div class="plan-card" data-plan-action="mock">
          <div>
            <div class="plan-step">STEP 03 · 实战检验与大题踩分</div>
            <h3>100 分北工大全真模考 + 论述踩分清单</h3>
            <p>按马院大纲题型（单选 30 + 多选 20 + 辨析 18 + 论述/材料 32）限时实战，背熟 12 道高频大题踩分关键词，考场直接稳稳下笔！</p>
          </div>
          <div><span class="pill pill-green">建议耗时 60 分钟 →</span></div>
        </div>
      </div>

      <div class="section-header">
        <div>
          <h2 class="section-title">📚 全书章节考点地图（共 8 大模块 · 53 页 PPT 全映射）</h2>
          <p class="section-sub">已明确区分「课堂 PPT 原件重点」与「北工大教学大纲必考补全」</p>
        </div>
      </div>

      <div class="chapters-grid">${chHtml}</div>
    `;

    el.querySelector("#dashStartCloze").onclick = () => {
      ui.clozeMode = true;
      switchView("notes");
      showToast("已开启遮罩背诵模式，点击红色遮罩块可逐个揭晓答案");
    };
    el.querySelector("#dashStartMock").onclick = () => {
      ui.quizTab = "mock";
      switchView("quiz");
    };
    el.querySelector("#dashGoMock2").onclick = () => {
      ui.quizTab = "mock";
      switchView("quiz");
    };
    el.querySelector("#dashOpenGallery").onclick = () => switchView("gallery");
    el.querySelector("#dashGoWrong").onclick = () => {
      ui.quizTab = wrongCount ? "wrong" : "single";
      switchView("quiz");
    };

    el.querySelectorAll("[data-plan-action]").forEach((card) => {
      card.onclick = () => {
        const act = card.dataset.planAction;
        if (act === "cloze") { ui.clozeMode = true; switchView("notes"); }
        else if (act === "compare") { ui.compareTab = "matrix"; switchView("compare"); }
        else if (act === "mock") { ui.quizTab = "mock"; switchView("quiz"); }
      };
    });

    el.querySelectorAll("[data-jump-notes]").forEach((btn) => {
      btn.onclick = () => {
        ui.notesChapter = btn.dataset.jumpNotes;
        switchView("notes");
      };
    });
    el.querySelectorAll("[data-jump-quiz]").forEach((btn) => {
      btn.onclick = () => {
        ui.quizTab = "single";
        ui.quizChapter = btn.dataset.jumpQuiz;
        switchView("quiz");
      };
    });
  }

  /* ---------------- View 2: Study Notes ---------------- */
  function renderDiagram(d) {
    if (!d) return "";
    if (d.type === "triad") {
      return `
        <div class="diagram-box">
          <div class="diagram-title">📐 ${esc(d.title)}</div>
          <div class="diagram-triad">
            ${d.items.map((it) => `
              <div class="diagram-triad-item">
                <div class="d-label">${esc(it.label)}</div>
                <div class="d-role">${esc(it.role)}</div>
                <div class="d-desc">${esc(it.desc)}</div>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    }
    if (d.type === "steps") {
      return `
        <div class="diagram-box">
          <div class="diagram-title">📈 ${esc(d.title)}</div>
          <div class="diagram-steps">
            ${d.items.map((it) => `
              <div class="diagram-step-item">
                <div style="font-weight:700; font-size:14px;">${esc(it.step)}</div>
                <div style="margin:5px 0;"><span class="pill pill-red">${esc(it.badge)}</span></div>
                <div style="font-size:12.5px; color:var(--ink-secondary);">${esc(it.desc)}</div>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    }
    if (d.type === "bars") {
      return `
        <div class="diagram-box">
          <div class="diagram-title">📊 ${esc(d.title)}</div>
          <div class="diagram-bars">
            ${d.items.map((it) => `
              <div class="bar-row">
                <strong>${esc(it.label)}</strong>
                <div class="bar-track"><div class="bar-inner" style="width:${it.value * 2.4}%; background:${it.color};"></div></div>
                <strong style="text-align:right; color:${it.color};">${it.value}%</strong>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    }
    if (d.type === "groups") {
      return `
        <div class="diagram-box">
          <div class="diagram-title">🗂️ ${esc(d.title)}</div>
          <div class="diagram-steps">
            ${d.items.map((g) => `
              <div class="diagram-step-item">
                <div style="font-weight:700; color:var(--crimson); margin-bottom:6px; font-size:13.5px;">${esc(g.title)}</div>
                <div style="font-size:12.5px; color:var(--ink-secondary); line-height:1.7;">
                  ${g.items.map((x) => `<div>${esc(x)}</div>`).join("")}
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    }
    if (d.type === "grid4") {
      return `
        <div class="diagram-box">
          <div class="diagram-title">💠 ${esc(d.title)}</div>
          <div class="diagram-grid4">
            ${d.items.map((it) => `
              <div class="diagram-grid4-cell">
                <div class="k">${esc(it.k)}</div>
                <div class="v">${esc(it.v)}</div>
              </div>
            `).join("")}
          </div>
        </div>
      `;
    }
    if (d.type === "table") {
      return `
        <div class="diagram-box">
          <div class="diagram-title">📋 ${esc(d.title)}</div>
          <div class="diagram-table-wrap">
            <table class="diagram-table">
              <thead><tr>${d.headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
              <tbody>${d.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody>
            </table>
          </div>
        </div>
      `;
    }
    return "";
  }

  function renderNotes() {
    const ch = chapterMap[ui.notesChapter] || DATA.chapters[0];
    let cards = ch.cards.slice();
    if (ui.notesFilter === "ppt") cards = cards.filter((c) => c.slideRefs && c.slideRefs.length > 0);
    else if (ui.notesFilter === "unmastered") cards = cards.filter((c) => !state.masteredCards[c.id]);

    const sidebarHtml = DATA.chapters.map((item) => {
      const done = item.cards.filter((c) => state.masteredCards[c.id]).length;
      return `
        <button class="ch-nav-item ${item.id === ch.id ? "active" : ""}" data-select-ch="${item.id}">
          <div class="ch-nav-top">
            <span>${esc(item.code)}</span>
            <span>${done}/${item.cards.length}</span>
          </div>
          <div style="font-size:13px; font-weight:600; color:inherit;">${esc(item.title)}</div>
          <div class="ch-nav-sub">${esc(item.slideRange)}</div>
        </button>
      `;
    }).join("");

    const cardsHtml = cards.length ? cards.map((card) => {
      const isDone = !!state.masteredCards[card.id];
      return `
        <article class="knowledge-card ${isDone ? "mastered" : ""} ${ui.clozeMode ? "cloze-active" : ""}" id="card-${card.id}">
          <div class="kc-head">
            <div>
              <h3 class="kc-title">${esc(card.title)}</h3>
              <div class="kc-meta">
                <span class="pill ${card.tag.includes("补全") ? "pill-blue" : "pill-red"}">${esc(card.tag)}</span>
                ${card.examTypes.map((t) => `<span class="pill pill-neutral">${esc(t)}</span>`).join("")}
                ${slidePillsHtml(card.slideRefs)}
              </div>
            </div>
            <button class="btn btn-sm btn-green ${isDone ? "active" : ""}" data-toggle-master="${card.id}">
              ${isDone ? "✓ 已掌握" : "○ 标为已掌握"}
            </button>
          </div>
          <div class="kc-summary">${esc(card.summary)}</div>
          <ul class="kc-points">
            ${card.points.map((pt) => `<li>${renderClozeText(pt)}</li>`).join("")}
          </ul>
          ${renderDiagram(card.diagram)}
          <div class="kc-box-row">
            <div class="mnemonic-box"><strong>💡 速记口诀</strong>${esc(card.mnemonic)}</div>
            <div class="trap-box"><strong>⚠️ 考场避坑警示</strong>${esc(card.trapAlert)}</div>
          </div>
        </article>
      `;
    }).join("") : `
      <div class="card" style="text-align:center; padding:36px;">
        <p style="margin:0 0 12px; color:var(--ink-secondary);">当前筛选条件下没有考点卡片啦！</p>
        <button class="btn btn-primary" id="clearNotesFilter">显示本章全部考点</button>
      </div>
    `;

    const el = document.getElementById("view-notes");
    el.innerHTML = `
      <div class="notes-layout">
        <aside class="notes-sidebar">
          <div class="sidebar-title">章节目录（点击切换）</div>
          ${sidebarHtml}
        </aside>
        <div>
          <div class="notes-toolbar">
            <div class="toolbar-group">
              <button class="cloze-toggle-btn ${ui.clozeMode ? "active" : ""}" id="toggleClozeBtn">
                ${ui.clozeMode ? "👁️ 退出遮罩背诵" : "🫣 开启遮罩背诵（挖空关键词）"}
              </button>
              ${ui.clozeMode ? `
                <button class="btn btn-sm btn-ghost" id="revealAllCloze">全部揭晓</button>
                <button class="btn btn-sm btn-ghost" id="hideAllCloze">全部重新遮罩</button>
              ` : ""}
            </div>
            <div class="toolbar-group">
              <button class="btn btn-sm ${ui.notesFilter === "all" ? "btn-primary" : "btn-ghost"}" data-nfilter="all">全部</button>
              <button class="btn btn-sm ${ui.notesFilter === "ppt" ? "btn-primary" : "btn-ghost"}" data-nfilter="ppt">仅课堂PPT</button>
              <button class="btn btn-sm ${ui.notesFilter === "unmastered" ? "btn-primary" : "btn-ghost"}" data-nfilter="unmastered">待掌握</button>
              <button class="btn btn-sm btn-gold" id="notesJumpQuiz">⚡ 刷本章题</button>
            </div>
          </div>

          <div class="chapter-banner">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
              <h2>${esc(ch.code)} · ${esc(ch.title)}</h2>
              <span class="pill pill-red">${esc(ch.slideRange)}</span>
            </div>
            <p>${esc(ch.overview)}</p>
          </div>

          ${cardsHtml}
        </div>
      </div>
    `;

    el.querySelectorAll("[data-select-ch]").forEach((b) => {
      b.onclick = () => { ui.notesChapter = b.dataset.selectCh; renderNotes(); };
    });
    el.querySelector("#toggleClozeBtn").onclick = () => {
      ui.clozeMode = !ui.clozeMode;
      renderNotes();
      if (ui.clozeMode) showToast("遮罩背诵已开启：点击单个红色遮罩块揭晓答案");
    };
    const revBtn = el.querySelector("#revealAllCloze");
    if (revBtn) revBtn.onclick = () => el.querySelectorAll(".cloze-span").forEach((s) => s.classList.add("revealed"));
    const hidBtn = el.querySelector("#hideAllCloze");
    if (hidBtn) hidBtn.onclick = () => el.querySelectorAll(".cloze-span").forEach((s) => s.classList.remove("revealed"));

    el.querySelectorAll("[data-nfilter]").forEach((b) => {
      b.onclick = () => { ui.notesFilter = b.dataset.nfilter; renderNotes(); };
    });
    const clr = el.querySelector("#clearNotesFilter");
    if (clr) clr.onclick = () => { ui.notesFilter = "all"; renderNotes(); };

    el.querySelector("#notesJumpQuiz").onclick = () => {
      ui.quizTab = "single";
      ui.quizChapter = ch.id;
      switchView("quiz");
    };

    el.querySelectorAll("[data-toggle-master]").forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.toggleMaster;
        if (state.masteredCards[id]) delete state.masteredCards[id];
        else state.masteredCards[id] = true;
        saveState();
        renderNotes();
      };
    });

    el.querySelectorAll('[data-cloze="1"]').forEach((span) => {
      span.onclick = () => {
        if (ui.clozeMode) span.classList.toggle("revealed");
      };
    });

    bindSlideButtons(el);
  }

  /* ---------------- View 3: Flashcards ---------------- */
  function rebuildFlashcards() {
    let list = COMPARE.flashcards.slice();
    if (ui.fcChapter !== "all") list = list.filter((f) => f.chapterId === ui.fcChapter);
    if (ui.fcOnlyWeak) list = list.filter((f) => !state.masteredFlashcards[f.id]);
    ui.fcList = list;
    ui.fcIndex = 0;
    ui.fcFlipped = false;
  }

  function renderFlashcards() {
    const list = ui.fcList;
    const total = list.length;
    const fc = total ? list[Math.min(ui.fcIndex, total - 1)] : null;
    const masteredTotal = COMPARE.flashcards.filter((f) => state.masteredFlashcards[f.id]).length;

    const el = document.getElementById("view-flashcards");
    el.innerHTML = `
      <div class="fc-wrap">
        <div class="section-header">
          <div>
            <h2 class="section-title">🃏 高频考点互动闪卡抽背</h2>
            <p class="section-sub">已牢记 ${masteredTotal} / ${COMPARE.flashcards.length} 张 · 快捷键：空格翻转 / ← → 切换 / 1 需加强 / 2 已牢记</p>
          </div>
        </div>

        <div class="fc-controls-top">
          <div class="toolbar-group">
            <select class="select-input" id="fcChapterSelect">
              <option value="all" ${ui.fcChapter === "all" ? "selected" : ""}>全部章节 (${COMPARE.flashcards.length})</option>
              ${DATA.chapters.map((c) => `<option value="${c.id}" ${ui.fcChapter === c.id ? "selected" : ""}>${esc(c.code)} ${esc(c.title)}</option>`).join("")}
            </select>
            <button class="btn btn-sm ${ui.fcOnlyWeak ? "btn-primary" : "btn-ghost"}" id="fcWeakToggle">
              ${ui.fcOnlyWeak ? "✓ 仅看未牢记" : "仅看未牢记"}
            </button>
          </div>
          <div class="toolbar-group">
            <button class="btn btn-sm btn-ghost" id="fcShuffleBtn">🔀 打乱顺序</button>
            <span class="pill pill-neutral">${total ? `${ui.fcIndex + 1} / ${total}` : "0 / 0"}</span>
          </div>
        </div>

        ${fc ? `
          <div class="fc-stage">
            <div class="fc-card ${ui.fcFlipped ? "flipped" : ""}" id="fcCardEl">
              <div class="fc-face fc-front">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <span class="pill pill-red">${esc(chapterMap[fc.chapterId]?.code || "")} · 问题面</span>
                  <span class="pill ${state.masteredFlashcards[fc.id] ? "pill-green" : "pill-neutral"}">
                    ${state.masteredFlashcards[fc.id] ? "✓ 已牢记" : "待抽背"}
                  </span>
                </div>
                <div class="fc-q">${esc(fc.q)}</div>
                <div class="fc-hint">👆 点击卡片或按 Space 键查看标准答案</div>
              </div>
              <div class="fc-face fc-back">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                  <span class="pill pill-green">标准答案面</span>
                  ${fc.slide ? `<button class="slide-ref-btn" data-open-slide="${fc.slide}">📷 核对 PPT P${pad2(fc.slide)}</button>` : ""}
                </div>
                <div class="fc-a">${esc(fc.a)}</div>
                <div class="fc-hint">评估记忆程度，点击下方按钮进入下一张</div>
              </div>
            </div>
          </div>

          <div class="fc-actions">
            <button class="btn btn-ghost" id="fcPrevBtn">← 上一张</button>
            <button class="btn btn-gold" id="fcMarkWeakBtn">🔁 需加强 (1)</button>
            <button class="btn btn-green ${state.masteredFlashcards[fc.id] ? "active" : ""}" id="fcMarkOkBtn">✓ 已牢记 (2)</button>
            <button class="btn btn-ghost" id="fcNextBtn">下一张 →</button>
          </div>
        ` : `
          <div class="card" style="text-align:center; padding:42px;">
            <h3 style="margin:0 0 8px;">🎉 太棒了！当前范围闪卡已全部牢记！</h3>
            <p style="color:var(--ink-secondary); margin:0 0 16px;">可以切换其他章节，或关闭“仅看未牢记”再过一遍巩固记忆。</p>
            <button class="btn btn-primary" id="fcResetView">查看全部闪卡</button>
          </div>
        `}
      </div>
    `;

    el.querySelector("#fcChapterSelect").onchange = (e) => {
      ui.fcChapter = e.target.value;
      rebuildFlashcards();
      renderFlashcards();
    };
    el.querySelector("#fcWeakToggle").onclick = () => {
      ui.fcOnlyWeak = !ui.fcOnlyWeak;
      rebuildFlashcards();
      renderFlashcards();
    };
    el.querySelector("#fcShuffleBtn").onclick = () => {
      for (let i = ui.fcList.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ui.fcList[i], ui.fcList[j]] = [ui.fcList[j], ui.fcList[i]];
      }
      ui.fcIndex = 0;
      ui.fcFlipped = false;
      renderFlashcards();
      showToast("已打乱闪卡顺序");
    };

    if (fc) {
      el.querySelector("#fcCardEl").onclick = (e) => {
        if (e.target.closest("[data-open-slide]")) return;
        ui.fcFlipped = !ui.fcFlipped;
        el.querySelector("#fcCardEl").classList.toggle("flipped", ui.fcFlipped);
      };
      el.querySelector("#fcPrevBtn").onclick = () => {
        ui.fcIndex = (ui.fcIndex - 1 + total) % total;
        ui.fcFlipped = false;
        renderFlashcards();
      };
      el.querySelector("#fcNextBtn").onclick = () => {
        ui.fcIndex = (ui.fcIndex + 1) % total;
        ui.fcFlipped = false;
        renderFlashcards();
      };
      el.querySelector("#fcMarkWeakBtn").onclick = () => {
        delete state.masteredFlashcards[fc.id];
        saveState();
        ui.fcIndex = (ui.fcIndex + 1) % total;
        ui.fcFlipped = false;
        renderFlashcards();
        showToast("已标记为需加强，稍后再抽背");
      };
      el.querySelector("#fcMarkOkBtn").onclick = () => {
        state.masteredFlashcards[fc.id] = true;
        saveState();
        if (ui.fcOnlyWeak) rebuildFlashcards();
        else ui.fcIndex = (ui.fcIndex + 1) % total;
        ui.fcFlipped = false;
        renderFlashcards();
        showToast("太棒啦，已标记为牢记！");
      };
      bindSlideButtons(el);
    } else {
      el.querySelector("#fcResetView").onclick = () => {
        ui.fcChapter = "all";
        ui.fcOnlyWeak = false;
        rebuildFlashcards();
        renderFlashcards();
      };
    }
  }

  /* ---------------- View 4: Quiz & Mock Exam ---------------- */
  function renderQuiz() {
    const el = document.getElementById("view-quiz");
    const wrongCount = getWrongCount();

    const subtabsHtml = `
      <div class="subtabs">
        <button class="subtab-btn ${ui.quizTab === "single" ? "active" : ""}" data-qtab="single">单选题 (${QUESTIONS.single.length})</button>
        <button class="subtab-btn ${ui.quizTab === "multiple" ? "active" : ""}" data-qtab="multiple">多选题 (${QUESTIONS.multiple.length})</button>
        <button class="subtab-btn ${ui.quizTab === "judge" ? "active" : ""}" data-qtab="judge">⚖️ 辨析题 (${QUESTIONS.judge.length})</button>
        <button class="subtab-btn ${ui.quizTab === "essay" ? "active" : ""}" data-qtab="essay">✍️ 论述与材料 (${QUESTIONS.essay.length})</button>
        <button class="subtab-btn ${ui.quizTab === "mock" ? "active" : ""}" data-qtab="mock">🎯 北工大 100 分全真模拟</button>
        <button class="subtab-btn ${ui.quizTab === "wrong" ? "active" : ""}" data-qtab="wrong">📕 错题本 (${wrongCount})</button>
      </div>
    `;

    let bodyHtml = "";
    if (ui.quizTab === "single") bodyHtml = buildSingleHtml();
    else if (ui.quizTab === "multiple") bodyHtml = buildMultipleHtml();
    else if (ui.quizTab === "judge") bodyHtml = buildJudgeHtml();
    else if (ui.quizTab === "essay") bodyHtml = buildEssayHtml();
    else if (ui.quizTab === "mock") bodyHtml = buildMockHtml();
    else if (ui.quizTab === "wrong") bodyHtml = buildWrongHtml();

    el.innerHTML = `
      <div class="section-header">
        <div>
          <h2 class="section-title">📝 毛概刷题练兵场（北工大马院全题型）</h2>
          <p class="section-sub">覆盖单选题、多选题、辨析题、论述/材料分析题，全部关联课堂 53 页原图溯源</p>
        </div>
      </div>
      ${subtabsHtml}
      <div id="quizBody">${bodyHtml}</div>
    `;

    el.querySelectorAll("[data-qtab]").forEach((b) => {
      b.onclick = () => {
        ui.quizTab = b.dataset.qtab;
        renderQuiz();
      };
    });

    bindQuizEvents(el);
    bindSlideButtons(el);
  }

  function chapterFilterHtml(count) {
    return `
      <div class="quiz-filter-bar">
        <div class="toolbar-group">
          <select class="select-input" id="quizChSelect">
            <option value="all" ${ui.quizChapter === "all" ? "selected" : ""}>全部章节</option>
            ${DATA.chapters.map((c) => `<option value="${c.id}" ${ui.quizChapter === c.id ? "selected" : ""}>${esc(c.code)} ${esc(c.title)}</option>`).join("")}
          </select>
          <span class="pill pill-neutral">当前共 ${count} 题</span>
        </div>
        <button class="btn btn-sm btn-ghost" id="clearTabAnswers">清空本类作答记录</button>
      </div>
    `;
  }

  function buildSingleHtml(customList) {
    const list = customList || (ui.quizChapter === "all" ? QUESTIONS.single : QUESTIONS.single.filter((q) => q.chapterId === ui.quizChapter));
    const cards = list.map((q, idx) => {
      const rec = state.answered[q.id];
      return `
        <article class="q-card" data-qid="${q.id}">
          <div class="q-head">
            <div class="toolbar-group">
              <span class="pill pill-red">单选 #${idx + 1}</span>
              <span class="pill pill-neutral">${esc(chapterMap[q.chapterId]?.code || "")}</span>
              ${q.difficulty ? `<span class="pill pill-gold">${esc(q.difficulty)}</span>` : ""}
              ${slidePillsHtml(q.slideRefs)}
            </div>
            ${rec ? `<span class="pill ${rec.correct ? "pill-green" : "pill-red"}">${rec.correct ? "✓ 回答正确" : "✕ 回答错误（已入错题本）"}</span>` : ""}
          </div>
          <p class="q-stem">${esc(q.q)}</p>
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
          ${rec ? `<div class="q-explain ${rec.correct ? "ok" : ""}"><strong>解析：</strong>${esc(q.explain)}</div>` : ""}
        </article>
      `;
    }).join("");
    return (customList ? "" : chapterFilterHtml(list.length)) + (cards || '<div class="card">本章暂无单选题。</div>');
  }

  function buildMultipleHtml(customList) {
    const list = customList || (ui.quizChapter === "all" ? QUESTIONS.multiple : QUESTIONS.multiple.filter((q) => q.chapterId === ui.quizChapter));
    const cards = list.map((q, idx) => {
      const rec = state.answered[q.id];
      const draft = ui.multiDraft[q.id] || [];
      return `
        <article class="q-card" data-qid="${q.id}">
          <div class="q-head">
            <div class="toolbar-group">
              <span class="pill pill-red">多选 #${idx + 1}</span>
              <span class="pill pill-neutral">${esc(chapterMap[q.chapterId]?.code || "")}</span>
              <span class="pill pill-gold">少选/错选均不得分</span>
              ${slidePillsHtml(q.slideRefs)}
            </div>
            ${rec ? `<span class="pill ${rec.correct ? "pill-green" : "pill-red"}">${rec.correct ? "✓ 完全正确" : "✕ 答案有误（已入错题本）"}</span>` : ""}
          </div>
          <p class="q-stem">${esc(q.q)}</p>
          <div class="q-options">
            ${q.options.map((opt, oi) => {
              let cls = "";
              if (rec) {
                const isAns = q.answer.includes(oi);
                const isPicked = rec.chosen.includes(oi);
                if (isAns) cls = "correct";
                else if (isPicked && !isAns) cls = "wrong";
              } else if (draft.includes(oi)) {
                cls = "selected";
              }
              return `<button class="opt-btn ${cls}" data-multi-opt="${q.id}:${oi}" ${rec ? "disabled" : ""}>${esc(opt)}</button>`;
            }).join("")}
          </div>
          ${!rec ? `<div style="margin-top:12px;"><button class="btn btn-primary btn-sm" data-multi-submit="${q.id}">提交多选答案</button></div>` : ""}
          ${rec ? `<div class="q-explain ${rec.correct ? "ok" : ""}"><strong>正确答案：${q.answer.map((i) => "ABCD"[i]).join("")}</strong><br/>${esc(q.explain)}</div>` : ""}
        </article>
      `;
    }).join("");
    return (customList ? "" : chapterFilterHtml(list.length)) + (cards || '<div class="card">本章暂无多选题。</div>');
  }

  function buildJudgeHtml(customList) {
    const list = customList || (ui.quizChapter === "all" ? QUESTIONS.judge : QUESTIONS.judge.filter((q) => q.chapterId === ui.quizChapter));
    const cards = list.map((q, idx) => {
      const rec = state.answered[q.id];
      return `
        <article class="q-card" data-qid="${q.id}">
          <div class="q-head">
            <div class="toolbar-group">
              <span class="pill pill-red">⚖️ 辨析题 #${idx + 1}</span>
              <span class="pill pill-neutral">${esc(chapterMap[q.chapterId]?.code || "")}</span>
              <span class="pill pill-gold">北工大大纲必考题型</span>
              ${slidePillsHtml(q.slideRefs)}
            </div>
            ${rec ? `<span class="pill ${rec.correct ? "pill-green" : "pill-red"}">${rec.correct ? "✓ 判断正确" : "✕ 判断错误（已入错题本）"}</span>` : ""}
          </div>
          <p class="q-stem">“${esc(q.statement)}”</p>
          <textarea class="scratchpad" data-judge-draft="${q.id}" placeholder="（选填）先在这里简要写出你的判断与理由：正误判断 + 理论依据 + 纠正结论...">${esc(ui.judgeDraft[q.id] || "")}</textarea>
          <div class="toolbar-group">
            <button class="btn btn-sm ${rec && rec.chosen === true ? (q.isTrue ? "btn-green active" : "btn-primary") : "btn-ghost"}" data-judge-pick="${q.id}:true">✓ 该命题正确</button>
            <button class="btn btn-sm ${rec && rec.chosen === false ? (!q.isTrue ? "btn-green active" : "btn-primary") : "btn-ghost"}" data-judge-pick="${q.id}:false">✕ 该命题错误</button>
          </div>
          ${rec ? `
            <div class="q-explain ${rec.correct ? "ok" : ""}">
              <strong>官方标准定性：【${esc(q.verdict)}】</strong>
              <ul style="margin:6px 0 8px 18px; padding:0;">
                ${q.points.map((p) => `<li>${esc(p)}</li>`).join("")}
              </ul>
              <div><strong>标准辨析范文：</strong>${esc(q.analysis)}</div>
            </div>
          ` : ""}
        </article>
      `;
    }).join("");
    return (customList ? "" : chapterFilterHtml(list.length)) + (cards || '<div class="card">本章暂无辨析题。</div>');
  }

  function buildEssayHtml() {
    const list = ui.quizChapter === "all" ? QUESTIONS.essay : QUESTIONS.essay.filter((q) => q.chapterId === ui.quizChapter);
    const cards = list.map((e, idx) => {
      const checks = ui.essayChecks[e.id] || {};
      const checkedCount = e.keywords.filter((_, i) => checks[i]).length;
      const open = !!ui.essayOpen[e.id];
      return `
        <article class="q-card">
          <div class="q-head">
            <div class="toolbar-group">
              <span class="pill pill-red">${esc(e.type)} #${idx + 1}</span>
              <span class="pill pill-neutral">${esc(chapterMap[e.chapterId]?.code || "")}</span>
              ${slidePillsHtml(e.slideRefs)}
            </div>
            <span class="pill ${checkedCount === e.keywords.length ? "pill-green" : "pill-gold"}">
              踩分关键词自检：${checkedCount} / ${e.keywords.length}
            </span>
          </div>
          <h3 style="margin:4px 0 10px; font-family:var(--font-serif); font-size:18px;">${esc(e.title)}</h3>
          ${e.material ? `<div class="material-quote">${esc(e.material)}</div>` : ""}
          <p class="q-stem">${esc(e.question)}</p>

          <div style="font-size:13px; font-weight:700; color:var(--crimson); margin-bottom:6px;">
            📌 答题踩分点自检（先口头或脑内回忆，背出一条勾选一条）：
          </div>
          <div class="rubric-list">
            ${e.keywords.map((kw, ki) => `
              <label class="rubric-item">
                <input type="checkbox" data-essay-kw="${e.id}:${ki}" ${checks[ki] ? "checked" : ""} />
                <span>${esc(kw)}</span>
              </label>
            `).join("")}
          </div>

          <div class="toolbar-group">
            <button class="btn btn-sm btn-primary" data-essay-toggle="${e.id}">
              ${open ? "🙈 收起高分范文与框架" : "📖 展开答题框架与完整高分范文"}
            </button>
          </div>
          ${open ? `
            <div class="q-explain ok" style="margin-top:12px;">
              <strong>🧭 答题结构模板：</strong>${esc(e.framework)}
              <div class="model-answer-box">${esc(e.modelAnswer)}</div>
            </div>
          ` : ""}
        </article>
      `;
    }).join("");
    return `
      <div class="quiz-filter-bar">
        <div class="toolbar-group">
          <select class="select-input" id="quizChSelect">
            <option value="all" ${ui.quizChapter === "all" ? "selected" : ""}>全部章节</option>
            ${DATA.chapters.map((c) => `<option value="${c.id}" ${ui.quizChapter === c.id ? "selected" : ""}>${esc(c.code)} ${esc(c.title)}</option>`).join("")}
          </select>
          <span class="pill pill-neutral">共 ${list.length} 道高分大题</span>
        </div>
        <span style="font-size:13px; color:var(--ink-muted);">💡 提示：主观题阅卷按“踩点给分”，序号标清 ①②③！</span>
      </div>
      ${cards || '<div class="card">本章暂无大题，请切换全部章节查看。</div>'}
    `;
  }

  /* ---- NCUT 100-Point Mock Exam ---- */
  function sampleN(arr, n) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, Math.min(n, copy.length));
  }

  function startMockExam() {
    stopMockTimer();
    const single = sampleN(QUESTIONS.single, 20);   // 20 * 1.5 = 30
    const multiple = sampleN(QUESTIONS.multiple, 10); // 10 * 2 = 20
    const judge = sampleN(QUESTIONS.judge, 3);      // 3 * 6 = 18
    const essay = sampleN(QUESTIONS.essay, 2);      // 2 * 16 = 32
    ui.mockExam = {
      single,
      multiple,
      judge,
      essay,
      singleAns: {},
      multiAns: {},
      judgePick: {},
      judgeDraft: {},
      essayDraft: {},
      judgeScore: { 0: 0, 1: 0, 2: 0 },
      essayScore: { 0: 0, 1: 0 },
      submitted: false,
      secLeft: 90 * 60,
      paused: false
    };
    startMockTimer();
    renderQuiz();
  }

  function startMockTimer() {
    stopMockTimer();
    ui.mockTimerId = setInterval(() => {
      if (!ui.mockExam || ui.mockExam.submitted || ui.mockExam.paused) return;
      ui.mockExam.secLeft = Math.max(0, ui.mockExam.secLeft - 1);
      const tEl = document.getElementById("mockTimerVal");
      if (tEl) tEl.textContent = formatSec(ui.mockExam.secLeft);
      if (ui.mockExam.secLeft === 0) {
        submitMockExam();
      }
    }, 1000);
  }

  function stopMockTimer() {
    if (ui.mockTimerId) {
      clearInterval(ui.mockTimerId);
      ui.mockTimerId = null;
    }
  }

  function formatSec(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return pad2(m) + ":" + pad2(s);
  }

  function calcMockScores() {
    const ex = ui.mockExam;
    let sScore = 0, sRight = 0;
    ex.single.forEach((q, i) => {
      if (ex.singleAns[i] === q.answer) { sScore += 1.5; sRight++; }
    });
    let mScore = 0, mRight = 0;
    ex.multiple.forEach((q, i) => {
      const picked = (ex.multiAns[i] || []).slice().sort().join(",");
      const ans = q.answer.slice().sort().join(",");
      if (picked && picked === ans) { mScore += 2; mRight++; }
    });
    let jScore = 0;
    ex.judge.forEach((_, i) => { jScore += Number(ex.judgeScore[i] || 0); });
    let eScore = 0;
    ex.essay.forEach((_, i) => { eScore += Number(ex.essayScore[i] || 0); });
    const total = Math.round((sScore + mScore + jScore + eScore) * 10) / 10;
    return { sScore, sRight, mScore, mRight, jScore, eScore, total };
  }

  function submitMockExam() {
    const ex = ui.mockExam;
    if (!ex || ex.submitted) return;
    ex.submitted = true;
    stopMockTimer();

    // Auto-record mistakes from objective questions + pre-fill judge scores for correct T/F pick
    ex.single.forEach((q, i) => {
      const ok = ex.singleAns[i] === q.answer;
      if (!ok) state.wrongIds[q.id] = true;
    });
    ex.multiple.forEach((q, i) => {
      const picked = (ex.multiAns[i] || []).slice().sort().join(",");
      const ans = q.answer.slice().sort().join(",");
      if (picked !== ans) state.wrongIds[q.id] = true;
    });
    ex.judge.forEach((q, i) => {
      if (ex.judgePick[i] === q.isTrue) ex.judgeScore[i] = 4; // default 4/6 if judgment right, user adjusts for reasoning
      else {
        ex.judgeScore[i] = 0;
        state.wrongIds[q.id] = true;
      }
    });
    ex.essay.forEach((_, i) => { ex.essayScore[i] = 10; }); // default baseline 10/16 for user to refine

    state.mockCount = (state.mockCount || 0) + 1;
    const sc = calcMockScores();
    if (state.mockBestScore == null || sc.total > state.mockBestScore) state.mockBestScore = sc.total;
    saveState();
    renderQuiz();
    window.scrollTo({ top: 0, behavior: "smooth" });
    showToast("客观题已自动判分！请根据下方踩分标准调整辨析/论述自评分数");
  }

  function buildMockHtml() {
    if (!ui.mockExam) {
      return `
        <div class="card" style="text-align:center; padding:38px 24px;">
          <div style="font-size:36px; margin-bottom:8px;">🎯</div>
          <h2 style="font-family:var(--font-serif); margin:0 0 10px;">北方工业大学《毛概》100 分全真模拟试卷</h2>
          <p style="max-width:620px; margin:0 auto 18px; color:var(--ink-secondary); font-size:14.5px;">
            严格参照北工大马克思主义学院教学大纲题型随机组卷：<strong>单选题 20 道（30 分）+ 多选题 10 道（20 分）+ 辨析题 3 道（18 分）+ 论述/材料分析题 2 道（32 分）= 满分 100 分</strong>，建议作答时间 90 分钟。
          </p>
          <div class="toolbar-group" style="justify-content:center; margin-bottom:20px;">
            <span class="pill pill-red">单选 20×1.5=30分</span>
            <span class="pill pill-gold">多选 10×2=20分</span>
            <span class="pill pill-blue">辨析 3×6=18分</span>
            <span class="pill pill-green">论述/材料 2×16=32分</span>
          </div>
          <button class="btn btn-primary" id="startMockBtn" style="padding:12px 26px; font-size:15px;">🚀 立即随机组卷开考</button>
        </div>
      `;
    }

    const ex = ui.mockExam;
    const sc = ex.submitted ? calcMockScores() : null;

    const reportHtml = ex.submitted ? `
      <div class="score-report">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:14px;">
          <div>
            <span class="pill pill-gold">📊 北工大毛概模拟成绩诊断单</span>
            <h2 style="font-family:var(--font-serif); margin:8px 0 4px;">
              综合总分：<span style="color:var(--crimson); font-size:34px;">${sc.total}</span> / 100 分
            </h2>
            <p style="margin:0; font-size:13.5px; color:var(--ink-secondary);">
              单选 ${sc.sScore}/30（对 ${sc.sRight}/20） · 多选 ${sc.mScore}/20（对 ${sc.mRight}/10） · 辨析自评 ${sc.jScore}/18 · 论述自评 ${sc.eScore}/32
            </p>
            <p style="margin:6px 0 0; font-size:13px; color:var(--ink-muted);">
              按北工大总评（期末 70% + 假设平时 90×30%=27）折算总评预计：<strong>${Math.round((sc.total * 0.7 + 27) * 10) / 10} 分</strong>（客观错题已自动收录至错题本）
            </p>
          </div>
          <div class="toolbar-group">
            <button class="btn btn-primary" id="restartMockBtn">🔄 重新随机组卷</button>
          </div>
        </div>
      </div>
    ` : "";

    return `
      ${reportHtml}
      <div class="mock-banner">
        <div>
          <strong>北方工业大学《毛概》全真模拟卷（满分 100 分）</strong>
          <div style="font-size:13px; color:var(--ink-secondary);">一、单选(30分) · 二、多选(20分) · 三、辨析(18分) · 四、论述材料(32分)</div>
        </div>
        <div class="toolbar-group">
          <span class="mock-timer" id="mockTimerVal">${formatSec(ex.secLeft)}</span>
          ${!ex.submitted ? `
            <button class="btn btn-sm btn-ghost" id="pauseMockBtn">${ex.paused ? "▶ 继续计时" : "⏸ 暂停"}</button>
            <button class="btn btn-primary" id="submitMockBtn">✅ 交卷并自动判分</button>
          ` : `<button class="btn btn-sm btn-ghost" id="restartMockBtn2">🔄 重抽一套新卷</button>`}
        </div>
      </div>

      <h3 style="font-family:var(--font-serif); margin:20px 0 12px;">一、单项选择题（共 20 题，每题 1.5 分，共 30 分）</h3>
      ${ex.single.map((q, i) => `
        <article class="q-card">
          <div class="q-head">
            <span class="pill pill-red">单选 ${i + 1}</span>
            ${ex.submitted ? `<span class="pill ${ex.singleAns[i] === q.answer ? "pill-green" : "pill-red"}">${ex.singleAns[i] === q.answer ? "+1.5 分" : "0 分"}</span>` : ""}
          </div>
          <p class="q-stem">${esc(q.q)}</p>
          <div class="q-options">
            ${q.options.map((opt, oi) => {
              let cls = "";
              if (ex.submitted) {
                if (oi === q.answer) cls = "correct";
                else if (oi === ex.singleAns[i]) cls = "wrong";
              } else if (ex.singleAns[i] === oi) cls = "selected";
              return `<button class="opt-btn ${cls}" data-mock-single="${i}:${oi}" ${ex.submitted ? "disabled" : ""}>${esc(opt)}</button>`;
            }).join("")}
          </div>
          ${ex.submitted ? `<div class="q-explain ${ex.singleAns[i] === q.answer ? "ok" : ""}"><strong>解析：</strong>${esc(q.explain)}</div>` : ""}
        </article>
      `).join("")}

      <h3 style="font-family:var(--font-serif); margin:24px 0 12px;">二、多项选择题（共 10 题，每题 2 分，共 20 分）</h3>
      ${ex.multiple.map((q, i) => {
        const picked = ex.multiAns[i] || [];
        const isOk = picked.slice().sort().join(",") === q.answer.slice().sort().join(",");
        return `
          <article class="q-card">
            <div class="q-head">
              <span class="pill pill-gold">多选 ${i + 1}</span>
              ${ex.submitted ? `<span class="pill ${isOk ? "pill-green" : "pill-red"}">${isOk ? "+2 分" : "0 分"}</span>` : ""}
            </div>
            <p class="q-stem">${esc(q.q)}</p>
            <div class="q-options">
              ${q.options.map((opt, oi) => {
                let cls = "";
                if (ex.submitted) {
                  if (q.answer.includes(oi)) cls = "correct";
                  else if (picked.includes(oi)) cls = "wrong";
                } else if (picked.includes(oi)) cls = "selected";
                return `<button class="opt-btn ${cls}" data-mock-multi="${i}:${oi}" ${ex.submitted ? "disabled" : ""}>${esc(opt)}</button>`;
              }).join("")}
            </div>
            ${ex.submitted ? `<div class="q-explain ${isOk ? "ok" : ""}"><strong>正确答案：${q.answer.map((x) => "ABCD"[x]).join("")}</strong><br/>${esc(q.explain)}</div>` : ""}
          </article>
        `;
      }).join("")}

      <h3 style="font-family:var(--font-serif); margin:24px 0 12px;">三、辨析题（共 3 题，每题 6 分，共 18 分）</h3>
      ${ex.judge.map((q, i) => `
        <article class="q-card">
          <div class="q-head">
            <span class="pill pill-blue">辨析 ${i + 1}（6 分）</span>
            ${ex.submitted ? `<span class="pill pill-gold">自评得分：${ex.judgeScore[i]} / 6 分</span>` : ""}
          </div>
          <p class="q-stem">“${esc(q.statement)}”</p>
          <div class="toolbar-group" style="margin-bottom:10px;">
            <button class="btn btn-sm ${ex.judgePick[i] === true ? "btn-primary" : "btn-ghost"}" data-mock-judge="${i}:true" ${ex.submitted ? "disabled" : ""}>✓ 正确</button>
            <button class="btn btn-sm ${ex.judgePick[i] === false ? "btn-primary" : "btn-ghost"}" data-mock-judge="${i}:false" ${ex.submitted ? "disabled" : ""}>✕ 错误</button>
          </div>
          <textarea class="scratchpad" data-mock-jdraft="${i}" placeholder="简要写出辨析理由..." ${ex.submitted ? "readonly" : ""}>${esc(ex.judgeDraft[i] || "")}</textarea>
          ${ex.submitted ? `
            <div class="q-explain">
              <strong>标准答案：【${esc(q.verdict)}】</strong> ${esc(q.analysis)}
              <div style="margin-top:10px; display:flex; align-items:center; gap:10px;">
                <label><strong>对照采分点自评（0–6分）：</strong></label>
                <input type="range" min="0" max="6" step="1" value="${ex.judgeScore[i]}" data-mock-jscore="${i}" />
                <strong id="mockJScoreLabel-${i}">${ex.judgeScore[i]} 分</strong>
              </div>
            </div>
          ` : ""}
        </article>
      `).join("")}

      <h3 style="font-family:var(--font-serif); margin:24px 0 12px;">四、论述与材料分析题（共 2 题，每题 16 分，共 32 分）</h3>
      ${ex.essay.map((e, i) => `
        <article class="q-card">
          <div class="q-head">
            <span class="pill pill-green">${esc(e.type)} ${i + 1}（16 分）</span>
            ${ex.submitted ? `<span class="pill pill-gold" id="mockEScorePill-${i}">自评得分：${ex.essayScore[i]} / 16 分</span>` : ""}
          </div>
          ${e.material ? `<div class="material-quote">${esc(e.material)}</div>` : ""}
          <p class="q-stem">${esc(e.question)}</p>
          <textarea class="scratchpad" data-mock-edraft="${i}" style="min-height:110px;" placeholder="列出你的答题要点 ① ② ③ ..." ${ex.submitted ? "readonly" : ""}>${esc(ex.essayDraft[i] || "")}</textarea>
          ${ex.submitted ? `
            <div class="q-explain ok">
              <strong>核心踩分点：</strong>
              <ul style="margin:6px 0 8px 18px; padding:0;">${e.keywords.map((k) => `<li>${esc(k)}</li>`).join("")}</ul>
              <div class="model-answer-box">${esc(e.modelAnswer)}</div>
              <div style="margin-top:10px; display:flex; align-items:center; gap:10px;">
                <label><strong>对照踩分点自评（0–16分）：</strong></label>
                <input type="range" min="0" max="16" step="1" value="${ex.essayScore[i]}" data-mock-escore="${i}" />
                <strong id="mockEScoreLabel-${i}">${ex.essayScore[i]} 分</strong>
              </div>
            </div>
          ` : ""}
        </article>
      `).join("")}
    `;
  }

  function buildWrongHtml() {
    const ids = Object.keys(state.wrongIds);
    if (!ids.length) {
      return `
        <div class="card" style="text-align:center; padding:42px;">
          <div style="font-size:36px; margin-bottom:8px;">✨</div>
          <h3 style="margin:0 0 8px;">错题本目前干干净净！</h3>
          <p style="color:var(--ink-secondary); margin:0;">在单选、多选、辨析或模拟考中做错的题目都会自动收录到这里，方便考前集中消灭。</p>
        </div>
      `;
    }

    const items = [];
    ids.forEach((id) => {
      const s = QUESTIONS.single.find((x) => x.id === id);
      if (s) items.push({ kind: "单选", q: s });
      const m = QUESTIONS.multiple.find((x) => x.id === id);
      if (m) items.push({ kind: "多选", q: m });
      const j = QUESTIONS.judge.find((x) => x.id === id);
      if (j) items.push({ kind: "辨析", q: j });
    });

    return `
      <div class="quiz-filter-bar">
        <span class="pill pill-red">当前错题共 ${items.length} 道（重做正确或点击“移出错题本”即可消除）</span>
        <button class="btn btn-sm btn-ghost" id="clearAllWrongBtn">清空错题本</button>
      </div>
      ${items.map(({ kind, q }) => {
        if (kind === "辨析") {
          return `
            <article class="q-card">
              <div class="q-head">
                <div class="toolbar-group">
                  <span class="pill pill-red">错题 · 辨析</span>
                  <span class="pill pill-neutral">${esc(chapterMap[q.chapterId]?.code || "")}</span>
                  ${slidePillsHtml(q.slideRefs)}
                </div>
                <button class="btn btn-sm btn-green" data-remove-wrong="${q.id}">✓ 已搞懂，移出错题本</button>
              </div>
              <p class="q-stem">“${esc(q.statement)}”</p>
              <div class="q-explain"><strong>【${esc(q.verdict)}】</strong>${esc(q.analysis)}</div>
            </article>
          `;
        }
        const ansText = kind === "单选" ? "ABCD"[q.answer] : q.answer.map((x) => "ABCD"[x]).join("");
        return `
          <article class="q-card">
            <div class="q-head">
              <div class="toolbar-group">
                <span class="pill pill-red">错题 · ${kind}</span>
                <span class="pill pill-neutral">${esc(chapterMap[q.chapterId]?.code || "")}</span>
                ${slidePillsHtml(q.slideRefs)}
              </div>
              <button class="btn btn-sm btn-green" data-remove-wrong="${q.id}">✓ 已搞懂，移出错题本</button>
            </div>
            <p class="q-stem">${esc(q.q)}</p>
            <div style="font-size:13.5px; color:var(--ink-secondary); margin-bottom:8px;">
              ${q.options.map((o) => `<div>${esc(o)}</div>`).join("")}
            </div>
            <div class="q-explain"><strong>正确答案：${ansText}</strong><br/>${esc(q.explain)}</div>
          </article>
        `;
      }).join("")}
    `;
  }

  function bindQuizEvents(el) {
    const chSel = el.querySelector("#quizChSelect");
    if (chSel) {
      chSel.onchange = (e) => { ui.quizChapter = e.target.value; renderQuiz(); };
    }
    const clrTab = el.querySelector("#clearTabAnswers");
    if (clrTab) {
      clrTab.onclick = () => {
        const src = ui.quizTab === "single" ? QUESTIONS.single : ui.quizTab === "multiple" ? QUESTIONS.multiple : QUESTIONS.judge;
        src.forEach((q) => {
          if (ui.quizChapter === "all" || q.chapterId === ui.quizChapter) {
            delete state.answered[q.id];
            delete ui.multiDraft[q.id];
          }
        });
        saveState();
        renderQuiz();
        showToast("已清空当前题型作答记录，可以重新刷一遍啦");
      };
    }

    // Single choice click
    el.querySelectorAll("[data-single-opt]").forEach((btn) => {
      btn.onclick = () => {
        const [qid, oiStr] = btn.dataset.singleOpt.split(":");
        const oi = parseInt(oiStr, 10);
        const q = QUESTIONS.single.find((x) => x.id === qid);
        if (!q) return;
        const ok = oi === q.answer;
        state.answered[qid] = { correct: ok, chosen: oi };
        if (!ok) state.wrongIds[qid] = true;
        else delete state.wrongIds[qid];
        saveState();
        renderQuiz();
      };
    });

    // Multiple choice toggle + submit
    el.querySelectorAll("[data-multi-opt]").forEach((btn) => {
      btn.onclick = () => {
        const [qid, oiStr] = btn.dataset.multiOpt.split(":");
        const oi = parseInt(oiStr, 10);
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
        if (!picked.length) { showToast("请至少选择一个选项再提交"); return; }
        const q = QUESTIONS.multiple.find((x) => x.id === qid);
        const ok = picked.join(",") === q.answer.slice().sort((a, b) => a - b).join(",");
        state.answered[qid] = { correct: ok, chosen: picked };
        if (!ok) state.wrongIds[qid] = true;
        else delete state.wrongIds[qid];
        saveState();
        renderQuiz();
      };
    });

    // Judge draft & pick
    el.querySelectorAll("[data-judge-draft]").forEach((ta) => {
      ta.oninput = () => { ui.judgeDraft[ta.dataset.judgeDraft] = ta.value; };
    });
    el.querySelectorAll("[data-judge-pick]").forEach((btn) => {
      btn.onclick = () => {
        const [qid, val] = btn.dataset.judgePick.split(":");
        const chosen = val === "true";
        const q = QUESTIONS.judge.find((x) => x.id === qid);
        const ok = chosen === q.isTrue;
        state.answered[qid] = { correct: ok, chosen };
        if (!ok) state.wrongIds[qid] = true;
        else delete state.wrongIds[qid];
        saveState();
        renderQuiz();
      };
    });

    // Essay checks & reveal
    el.querySelectorAll("[data-essay-kw]").forEach((cb) => {
      cb.onchange = () => {
        const [eid, ki] = cb.dataset.essayKw.split(":");
        ui.essayChecks[eid] = ui.essayChecks[eid] || {};
        ui.essayChecks[eid][ki] = cb.checked;
        renderQuiz();
      };
    });
    el.querySelectorAll("[data-essay-toggle]").forEach((btn) => {
      btn.onclick = () => {
        const eid = btn.dataset.essayToggle;
        ui.essayOpen[eid] = !ui.essayOpen[eid];
        renderQuiz();
      };
    });

    // Wrong notebook remove
    el.querySelectorAll("[data-remove-wrong]").forEach((btn) => {
      btn.onclick = () => {
        delete state.wrongIds[btn.dataset.removeWrong];
        saveState();
        renderQuiz();
        showToast("已移出错题本！");
      };
    });
    const clrWrong = el.querySelector("#clearAllWrongBtn");
    if (clrWrong) {
      clrWrong.onclick = () => {
        state.wrongIds = {};
        saveState();
        renderQuiz();
        showToast("错题本已清空");
      };
    }

    // Mock exam events
    const startBtn = el.querySelector("#startMockBtn");
    if (startBtn) startBtn.onclick = startMockExam;
    const re1 = el.querySelector("#restartMockBtn");
    if (re1) re1.onclick = startMockExam;
    const re2 = el.querySelector("#restartMockBtn2");
    if (re2) re2.onclick = startMockExam;
    const pauseBtn = el.querySelector("#pauseMockBtn");
    if (pauseBtn) {
      pauseBtn.onclick = () => {
        ui.mockExam.paused = !ui.mockExam.paused;
        renderQuiz();
      };
    }
    const subBtn = el.querySelector("#submitMockBtn");
    if (subBtn) subBtn.onclick = submitMockExam;

    el.querySelectorAll("[data-mock-single]").forEach((b) => {
      b.onclick = () => {
        const [i, oi] = b.dataset.mockSingle.split(":").map(Number);
        ui.mockExam.singleAns[i] = oi;
        b.parentElement.querySelectorAll(".opt-btn").forEach((x, idx) => x.classList.toggle("selected", idx === oi));
      };
    });
    el.querySelectorAll("[data-mock-multi]").forEach((b) => {
      b.onclick = () => {
        const [i, oi] = b.dataset.mockMulti.split(":").map(Number);
        const arr = ui.mockExam.multiAns[i] || [];
        const pos = arr.indexOf(oi);
        if (pos >= 0) arr.splice(pos, 1);
        else arr.push(oi);
        ui.mockExam.multiAns[i] = arr;
        b.classList.toggle("selected", pos < 0);
      };
    });
    el.querySelectorAll("[data-mock-judge]").forEach((b) => {
      b.onclick = () => {
        const [iStr, val] = b.dataset.mockJudge.split(":");
        ui.mockExam.judgePick[Number(iStr)] = val === "true";
        renderQuiz();
      };
    });
    el.querySelectorAll("[data-mock-jdraft]").forEach((ta) => {
      ta.oninput = () => { ui.mockExam.judgeDraft[Number(ta.dataset.mockJdraft)] = ta.value; };
    });
    el.querySelectorAll("[data-mock-edraft]").forEach((ta) => {
      ta.oninput = () => { ui.mockExam.essayDraft[Number(ta.dataset.mockEdraft)] = ta.value; };
    });
    el.querySelectorAll("[data-mock-jscore]").forEach((r) => {
      r.oninput = () => {
        const idx = Number(r.dataset.mockJscore);
        ui.mockExam.judgeScore[idx] = Number(r.value);
        const lbl = document.getElementById("mockJScoreLabel-" + idx);
        if (lbl) lbl.textContent = r.value + " 分";
      };
      r.onchange = () => {
        const sc = calcMockScores();
        if (state.mockBestScore == null || sc.total > state.mockBestScore) {
          state.mockBestScore = sc.total;
          saveState();
        }
        renderQuiz();
      };
    });
    el.querySelectorAll("[data-mock-escore]").forEach((r) => {
      r.oninput = () => {
        const idx = Number(r.dataset.mockEscore);
        ui.mockExam.essayScore[idx] = Number(r.value);
        const lbl = document.getElementById("mockEScoreLabel-" + idx);
        if (lbl) lbl.textContent = r.value + " 分";
      };
      r.onchange = () => {
        const sc = calcMockScores();
        if (state.mockBestScore == null || sc.total > state.mockBestScore) {
          state.mockBestScore = sc.total;
          saveState();
        }
        renderQuiz();
      };
    });
  }

  /* ---------------- View 5: Compare / Cheat Sheets ---------------- */
  function initMatchGame() {
    const pairs = [
      { id: "p1", leader: "陈云（Slide 26）", idea: "提出“三个主体，三个补充”设想与建立社会主义市场" },
      { id: "p2", leader: "朱德（Slide 26）", idea: "提出要注意发展手工业和农业多种经营的思想" },
      { id: "p3", leader: "毛泽东（Slide 27）", idea: "提出发展商品生产、利用价值规律，主张“两参一改三结合”" },
      { id: "p4", leader: "刘少奇（Slide 27）", idea: "提出使社会主义经济既有计划性又有多样性灵活性，按经济办法管理经济" },
      { id: "p5", leader: "邓小平（Slide 27）", idea: "提出整顿工业企业、改善加强企业管理、实行职工代表大会制" },
      { id: "p6", leader: "毛、刘、周（Slide 26）", idea: "共同提出把资本主义经济作为社会主义经济的补充" }
    ];
    const shuffledIdeas = pairs.slice().sort(() => Math.random() - 0.5);
    ui.matchGame = {
      pairs,
      shuffledIdeas,
      pickedLeader: null,
      matched: {},
      mistakes: 0
    };
  }

  function renderCompare() {
    if (!ui.matchGame) initMatchGame();
    const el = document.getElementById("view-compare");

    let content = "";
    if (ui.compareTab === "matrix") {
      content = `
        <div class="quiz-filter-bar">
          <span style="font-size:14px; color:var(--ink-secondary);">专治毛概选择题最易扣分的“定语—内容”精准对应！</span>
          <button class="cloze-toggle-btn ${ui.matrixCloze ? "active" : ""}" id="toggleMatrixCloze">
            ${ui.matrixCloze ? "👁️ 显示全部右列答案" : "🫣 遮罩右列自测"}
          </button>
        </div>
        <div class="${ui.matrixCloze ? "cloze-active" : ""}">
          ${COMPARE.positionMatrix.map((m) => `
            <div class="matrix-card">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
                <h3 style="margin:0; font-family:var(--font-serif); font-size:17.5px;">${esc(m.category)}</h3>
                <span class="pill pill-red">${esc(m.badge)}</span>
              </div>
              <div class="diagram-table-wrap">
                <table class="matrix-table">
                  <thead><tr><th style="width:28%;">考查定语 / 定位</th><th style="width:42%;">精准对应内容</th><th>速记提示</th></tr></thead>
                  <tbody>
                    ${m.rows.map((r) => `
                      <tr>
                        <td class="matrix-role">${esc(r.role)}</td>
                        <td><span class="cloze-span" data-cloze="1">${esc(r.content)}</span></td>
                        <td style="color:var(--ink-secondary); font-size:13px;">${esc(r.note)}</td>
                      </tr>
                    `).join("")}
                  </tbody>
                </table>
              </div>
            </div>
          `).join("")}
        </div>
      `;
    } else if (ui.compareTab === "mnemonics") {
      content = `
        <div class="mnemonic-grid">
          ${COMPARE.mnemonics.map((m) => `
            <article class="mn-card">
              <div style="display:flex; justify-content:space-between; align-items:center;">
                <span class="mn-num">${esc(m.num)}</span>
                <button class="slide-ref-btn" data-open-slide="${parseInt(m.slide.slice(1), 10)}">📷 ${esc(m.slide)}</button>
              </div>
              <h3 style="margin:2px 0; font-family:var(--font-serif); font-size:16.5px;">${esc(m.title)}</h3>
              <p style="margin:0; font-size:13.8px; color:var(--ink-secondary);">${esc(m.body)}</p>
            </article>
          `).join("")}
        </div>
      `;
    } else if (ui.compareTab === "leaders") {
      const mg = ui.matchGame;
      const doneAll = Object.keys(mg.matched).length === mg.pairs.length;
      content = `
        <div class="match-game-box">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
            <div>
              <h3 style="margin:0; font-family:var(--font-serif); font-size:18px;">🎮 互动连连看：Slide 26–27 领导人经济思想精准配对</h3>
              <p style="margin:4px 0 0; font-size:13.5px; color:var(--ink-secondary);">先点击左侧一位领导人，再点击右侧对应的经济思想。已完成 ${Object.keys(mg.matched).length}/${mg.pairs.length} · 失误 ${mg.mistakes} 次</p>
            </div>
            <button class="btn btn-sm btn-ghost" id="resetMatchBtn">🔄 重新打乱挑战</button>
          </div>
          ${doneAll ? `<div class="q-explain ok" style="margin-top:12px;">🎉 满分通关！Slide 26–27 这 6 组最容易考混的人名配对已经被你彻底拿下啦！（失误 ${mg.mistakes} 次）</div>` : ""}
          <div class="match-cols">
            <div>
              ${mg.pairs.map((p) => `
                <button class="match-btn ${mg.matched[p.id] ? "matched" : mg.pickedLeader === p.id ? "active" : ""}" data-mg-leader="${p.id}" ${mg.matched[p.id] ? "disabled" : ""}>
                  ${mg.matched[p.id] ? "✓ " : ""}${esc(p.leader)}
                </button>
              `).join("")}
            </div>
            <div>
              ${mg.shuffledIdeas.map((p) => `
                <button class="match-btn ${mg.matched[p.id] ? "matched" : ""}" data-mg-idea="${p.id}" ${mg.matched[p.id] ? "disabled" : ""}>
                  ${mg.matched[p.id] ? "✓ " : ""}${esc(p.idea)}
                </button>
              `).join("")}
            </div>
          </div>
        </div>

        <div class="matrix-card">
          <h3 style="margin:0 0 8px; font-family:var(--font-serif);">👥 全书主要领导人核心理论速查总表</h3>
          <div class="diagram-table-wrap">
            <table class="matrix-table">
              <thead><tr><th style="width:18%;">领导人</th><th style="width:16%;">时期</th><th>核心思想与考场关键词</th><th style="width:110px;">原图</th></tr></thead>
              <tbody>
                ${COMPARE.leadersMatch.map((l) => `
                  <tr>
                    <td class="matrix-role">${esc(l.leader)}</td>
                    <td><span class="pill pill-neutral">${esc(l.era)}</span></td>
                    <td>${esc(l.idea)}</td>
                    <td><button class="slide-ref-btn" data-open-slide="${l.slideRef}">📷 P${pad2(l.slideRef)}</button></td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>
      `;
    } else if (ui.compareTab === "timeline") {
      content = `
        <div class="timeline">
          ${COMPARE.timeline.map((t) => `
            <article class="tl-item">
              <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:4px;">
                <div>
                  <span class="tl-year">${esc(t.year)}</span>
                  <strong>${esc(t.event)}</strong>
                </div>
                <div class="toolbar-group">
                  <span class="pill pill-neutral">${esc(chapterMap[t.chapterId]?.code || "")}</span>
                  ${slidePillsHtml(t.slideRefs)}
                </div>
              </div>
              <p style="margin:0; font-size:14px; color:var(--ink-secondary);">${esc(t.detail)}</p>
            </article>
          `).join("")}
        </div>
      `;
    }

    el.innerHTML = `
      <div class="section-header">
        <div>
          <h2 class="section-title">🧭 考前速记矩阵、口诀与历史时间轴</h2>
          <p class="section-sub">把零散的 53 页考点浓缩为一眼可辨的对照表、口诀墙与时间坐标</p>
        </div>
      </div>
      <div class="subtabs">
        <button class="subtab-btn ${ui.compareTab === "matrix" ? "active" : ""}" data-ctab="matrix">⚖️ 易混定位矩阵</button>
        <button class="subtab-btn ${ui.compareTab === "mnemonics" ? "active" : ""}" data-ctab="mnemonics">🔢 数字口诀墙 (14)</button>
        <button class="subtab-btn ${ui.compareTab === "leaders" ? "active" : ""}" data-ctab="leaders">👥 领导人思想连连看</button>
        <button class="subtab-btn ${ui.compareTab === "timeline" ? "active" : ""}" data-ctab="timeline">⏳ 重大历史时间轴 (20)</button>
      </div>
      ${content}
    `;

    el.querySelectorAll("[data-ctab]").forEach((b) => {
      b.onclick = () => { ui.compareTab = b.dataset.ctab; renderCompare(); };
    });

    const mCloze = el.querySelector("#toggleMatrixCloze");
    if (mCloze) {
      mCloze.onclick = () => { ui.matrixCloze = !ui.matrixCloze; renderCompare(); };
    }
    el.querySelectorAll('[data-cloze="1"]').forEach((s) => {
      s.onclick = () => { if (ui.matrixCloze) s.classList.toggle("revealed"); };
    });

    const resetMg = el.querySelector("#resetMatchBtn");
    if (resetMg) {
      resetMg.onclick = () => { initMatchGame(); renderCompare(); };
    }
    el.querySelectorAll("[data-mg-leader]").forEach((b) => {
      b.onclick = () => {
        ui.matchGame.pickedLeader = b.dataset.mgLeader;
        renderCompare();
      };
    });
    el.querySelectorAll("[data-mg-idea]").forEach((b) => {
      b.onclick = () => {
        const mg = ui.matchGame;
        if (!mg.pickedLeader) { showToast("请先点击左侧一位领导人"); return; }
        const targetId = b.dataset.mgIdea;
        if (mg.pickedLeader === targetId) {
          mg.matched[targetId] = true;
          mg.pickedLeader = null;
          showToast("✓ 配对正确！");
        } else {
          mg.mistakes++;
          showToast("✕ 不对哦，再回忆一下 Slide 26–27！");
        }
        renderCompare();
      };
    });

    bindSlideButtons(el);
  }

  /* ---------------- View 6: 53-Slide Gallery ---------------- */
  function renderGallery() {
    const q = ui.galleryQuery.trim().toLowerCase();
    const list = DATA.slidesCatalog.filter((s) => {
      if (ui.galleryChapter !== "all" && s.chapterId !== ui.galleryChapter) return false;
      if (q && !(s.title.toLowerCase().includes(q) || s.summary.toLowerCase().includes(q) || ("p" + pad2(s.num)).includes(q))) {
        return false;
      }
      return true;
    });

    const el = document.getElementById("view-gallery");
    el.innerHTML = `
      <div class="section-header">
        <div>
          <h2 class="section-title">🖼️ 本学期课堂考点 PPT 原图全览（共 53 页）</h2>
          <p class="section-sub">从《毛概.pdf》无损提取并优化压缩，点击任意一页支持高清放大、键盘左右翻页与考点摘要核对</p>
        </div>
      </div>

      <div class="quiz-filter-bar">
        <div class="toolbar-group">
          <select class="select-input" id="galleryChSel">
            <option value="all" ${ui.galleryChapter === "all" ? "selected" : ""}>全部章节 (53页)</option>
            ${DATA.chapters.filter((c) => c.id !== "ch1").map((c) => `<option value="${c.id}" ${ui.galleryChapter === c.id ? "selected" : ""}>${esc(c.code)} ${esc(c.title)}</option>`).join("")}
          </select>
          <input type="text" class="select-input" id="gallerySearch" value="${esc(ui.galleryQuery)}" placeholder="筛选页码或关键词（如 四马分肥 / 863 / P19）..." style="min-width:250px;" />
        </div>
        <span class="pill pill-neutral">显示 ${list.length} / 53 页</span>
      </div>

      <div class="gallery-grid">
        ${list.map((s) => `
          <article class="slide-tile" data-open-slide="${s.num}">
            <div class="slide-thumb-wrap">
              <img src="assets/slides/slide_${pad2(s.num)}.jpg" alt="PPT 第 ${s.num} 页" loading="lazy" />
              <span class="slide-num-badge">PPT P${pad2(s.num)}</span>
            </div>
            <div class="slide-tile-body">
              <span style="font-size:11.5px; color:var(--crimson); font-weight:600;">${esc(chapterMap[s.chapterId]?.code || "")}</span>
              <div class="slide-tile-title">${esc(s.title)}</div>
              <div class="slide-tile-summary">${esc(s.summary)}</div>
            </div>
          </article>
        `).join("")}
      </div>
    `;

    el.querySelector("#galleryChSel").onchange = (e) => {
      ui.galleryChapter = e.target.value;
      renderGallery();
    };
    const inp = el.querySelector("#gallerySearch");
    inp.oninput = (e) => {
      ui.galleryQuery = e.target.value;
      const pos = inp.selectionStart;
      renderGallery();
      const newInp = document.getElementById("gallerySearch");
      if (newInp) { newInp.focus(); newInp.setSelectionRange(pos, pos); }
    };

    bindSlideButtons(el);
  }

  /* ---------------- Slide Lightbox Modal ---------------- */
  function bindSlideButtons(root) {
    root.querySelectorAll("[data-open-slide]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        openSlideModal(parseInt(btn.dataset.openSlide, 10));
      };
    });
  }

  function openSlideModal(num) {
    const clamped = Math.max(1, Math.min(DATA.slidesCatalog.length, num));
    ui.lightboxNum = clamped;
    const meta = DATA.slidesCatalog[clamped - 1];
    document.getElementById("slideModalBadge").textContent = "PPT P" + pad2(clamped) + " / 53 · " + (chapterMap[meta.chapterId]?.code || "");
    document.getElementById("slideModalTitle").textContent = meta.title;
    document.getElementById("slideModalImg").src = "assets/slides/slide_" + pad2(clamped) + ".jpg";
    document.getElementById("slideModalSummary").textContent = "核心要点：" + meta.summary;
    document.getElementById("slideModalBody").classList.remove("zoomed");
    document.getElementById("slideModal").hidden = false;
  }

  function closeSlideModal() {
    document.getElementById("slideModal").hidden = true;
  }

  /* ---------------- Global Search (Ctrl+K) ---------------- */
  function openSearchModal() {
    document.getElementById("searchModal").hidden = false;
    const inp = document.getElementById("globalSearchInput");
    inp.value = "";
    inp.focus();
    renderSearchResults("");
  }

  function closeSearchModal() {
    document.getElementById("searchModal").hidden = true;
  }

  function renderSearchResults(query) {
    const box = document.getElementById("globalSearchResults");
    const q = query.trim().toLowerCase();
    if (!q) {
      box.innerHTML = '<div class="search-empty">输入关键词即时检索全部 53 页 PPT 考点、102 道全题型题库、20 个时间轴节点与领导人思想配对</div>';
      return;
    }

    const hits = [];
    // Search cards
    allCards().forEach((c) => {
      const hay = (c.title + " " + c.summary + " " + c.points.join(" ") + " " + c.mnemonic + " " + c.trapAlert).toLowerCase();
      if (hay.includes(q)) {
        hits.push({ type: "考点", title: c.title, desc: c.summary, action: () => { ui.notesChapter = c.chapterId; switchView("notes"); setTimeout(() => { const t = document.getElementById("card-" + c.id); if (t) t.scrollIntoView({ behavior: "smooth", block: "center" }); }, 80); } });
      }
    });
    // Search slides
    DATA.slidesCatalog.forEach((s) => {
      const hay = ("p" + pad2(s.num) + " " + s.title + " " + s.summary).toLowerCase();
      if (hay.includes(q)) {
        hits.push({ type: "PPT P" + pad2(s.num), title: s.title, desc: s.summary, action: () => openSlideModal(s.num) });
      }
    });
    // Search questions
    QUESTIONS.single.forEach((item) => {
      if ((item.q + " " + item.explain).toLowerCase().includes(q)) {
        hits.push({ type: "单选", title: item.q, desc: item.explain, action: () => { ui.quizTab = "single"; ui.quizChapter = item.chapterId; switchView("quiz"); } });
      }
    });
    QUESTIONS.judge.forEach((item) => {
      if ((item.statement + " " + item.analysis).toLowerCase().includes(q)) {
        hits.push({ type: "辨析", title: item.statement, desc: item.analysis, action: () => { ui.quizTab = "judge"; ui.quizChapter = item.chapterId; switchView("quiz"); } });
      }
    });
    QUESTIONS.essay.forEach((item) => {
      if ((item.title + " " + item.question + " " + item.keywords.join(" ")).toLowerCase().includes(q)) {
        hits.push({ type: item.type, title: item.title, desc: item.question, action: () => { ui.quizTab = "essay"; ui.quizChapter = item.chapterId; switchView("quiz"); } });
      }
    });

    if (!hits.length) {
      box.innerHTML = `<div class="search-empty">未找到包含“${esc(query)}”的内容，可以试试更短的关键词（如：赎买、陈云、四马分肥、科学发展观）</div>`;
      return;
    }

    box.innerHTML = hits.slice(0, 24).map((h, i) => `
      <div class="search-hit" data-hit="${i}">
        <div style="display:flex; align-items:center; gap:8px; margin-bottom:2px;">
          <span class="pill pill-red">${esc(h.type)}</span>
          <strong style="font-size:14px;">${esc(h.title)}</strong>
        </div>
        <div style="font-size:12.5px; color:var(--ink-secondary); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(h.desc)}</div>
      </div>
    `).join("");

    box.querySelectorAll("[data-hit]").forEach((el) => {
      el.onclick = () => {
        closeSearchModal();
        hits[Number(el.dataset.hit)].action();
      };
    });
  }

  /* ---------------- Global Event Wiring ---------------- */
  function init() {
    applyTheme();
    updateWrongBadge();

    const brand = document.getElementById("brandHome");
    brand.onclick = () => switchView("dashboard");
    brand.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); switchView("dashboard"); }
    };
    document.querySelectorAll(".nav-btn").forEach((b) => {
      b.onclick = () => switchView(b.dataset.view);
    });

    document.getElementById("themeToggleBtn").onclick = () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      applyTheme();
      saveState();
      showToast(state.theme === "dark" ? "已切换为深夜护眼背书模式" : "已切换为书卷日间模式");
    };

    document.getElementById("openSearchBtn").onclick = openSearchModal;
    document.getElementById("closeSearchModal").onclick = closeSearchModal;
    document.getElementById("searchModal").onclick = (e) => { if (e.target.id === "searchModal") closeSearchModal(); };
    document.getElementById("globalSearchInput").oninput = (e) => renderSearchResults(e.target.value);

    document.getElementById("closeSlideModal").onclick = closeSlideModal;
    document.getElementById("slideModal").onclick = (e) => { if (e.target.id === "slideModal") closeSlideModal(); };
    document.getElementById("slidePrevBtn").onclick = () => openSlideModal(ui.lightboxNum - 1 || DATA.slidesCatalog.length);
    document.getElementById("slideNextBtn").onclick = () => openSlideModal((ui.lightboxNum % DATA.slidesCatalog.length) + 1);
    const toggleZoom = () => document.getElementById("slideModalBody").classList.toggle("zoomed");
    document.getElementById("slideZoomBtn").onclick = toggleZoom;
    document.getElementById("slideModalImg").onclick = toggleZoom;

    document.getElementById("resetProgressBtn").onclick = () => {
      if (confirm("确定要清空所有掌握进度、刷题记录、错题本与模拟考成绩吗？")) {
        state = defaultState();
        saveState();
        applyTheme();
        renderCurrentView();
        showToast("已重置全部学习记录");
      }
    };

    // Global keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openSearchModal();
        return;
      }
      if (e.key === "Escape") {
        closeSlideModal();
        closeSearchModal();
        return;
      }
      if (!document.getElementById("slideModal").hidden) {
        if (e.key === "ArrowLeft") openSlideModal(ui.lightboxNum - 1 || DATA.slidesCatalog.length);
        if (e.key === "ArrowRight") openSlideModal((ui.lightboxNum % DATA.slidesCatalog.length) + 1);
        return;
      }
      if (ui.view === "flashcards" && !e.target.closest("input, textarea, select")) {
        if (e.code === "Space") {
          e.preventDefault();
          const card = document.getElementById("fcCardEl");
          if (card) { ui.fcFlipped = !ui.fcFlipped; card.classList.toggle("flipped", ui.fcFlipped); }
        } else if (e.key === "ArrowLeft") {
          const b = document.getElementById("fcPrevBtn"); if (b) b.click();
        } else if (e.key === "ArrowRight") {
          const b = document.getElementById("fcNextBtn"); if (b) b.click();
        } else if (e.key === "1") {
          const b = document.getElementById("fcMarkWeakBtn"); if (b) b.click();
        } else if (e.key === "2") {
          const b = document.getElementById("fcMarkOkBtn"); if (b) b.click();
        }
      }
    });

    renderDashboard();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
