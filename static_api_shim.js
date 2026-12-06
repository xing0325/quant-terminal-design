/* ==========================================================================
   Static API & SSE Shim for iFinD Supercharts Design Showcase
   Enables 100% offline/GitHub-Pages interactive terminal with real market data
   ========================================================================== */
(function () {
  "use strict";

  const NativeFetch = window.fetch.bind(window);
  const jsonCache = new Map();

  let stateCache = null;
  let detailsMap = null;
  let universeList = null;
  let poolState = null;
  let customRules = [
    {
      id: 101,
      code: "300033.SZ",
      name: "同花顺",
      left: "price",
      op: "cross_up",
      right: "ma20",
      mode: "every",
      period: "D",
      enabled: true,
      triggers: 2,
      note: "放量站上日线 MA20 生命线右侧跟进",
    },
    {
      id: 102,
      code: "600519.SH",
      name: "贵州茅台",
      left: "price",
      op: "lte",
      right: "1480",
      mode: "once",
      period: "D",
      enabled: true,
      triggers: 0,
      note: "回踩箱体下沿估值安全垫分批关注",
    },
  ];

  function safeCode(code) {
    return String(code || "300033.SZ").toUpperCase().replace(/\./g, "_");
  }

  async function loadMockJson(relPath, fallback = null) {
    if (jsonCache.has(relPath)) return jsonCache.get(relPath);
    try {
      const r = await NativeFetch(`./mock_api/${relPath}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      jsonCache.set(relPath, data);
      return data;
    } catch (_) {
      return fallback;
    }
  }

  async function ensureCoreLoaded() {
    if (!stateCache) {
      stateCache = await loadMockJson("state.json", {});
      if (stateCache && stateCache.selected && stateCache.selected.note) {
        stateCache.selected.note.note = "核心跟踪：金融科技 + AI 投研大模型高弹性龙头，关注回踩日线 MA5 支撑量能变化与跳空缺口回补力度。";
        stateCache.selected.note.target_price_high = 368.0;
        stateCache.selected.note.target_price_low = 295.0;
      }
      stateCache.custom_alerts = customRules;
    }
    if (!detailsMap) {
      detailsMap = (await loadMockJson("symbol_details.json", {})) || {};
    }
    if (!poolState) {
      poolState = await loadMockJson("ai_pool.json", { accounts: [], settings: {} });
    }
    if (!universeList) {
      const u = await loadMockJson("universe_search.json", { items: [] });
      universeList = u?.items || [];
    }
  }

  function findUniverseItem(code) {
    const c = String(code || "").toUpperCase();
    return (universeList || []).find((x) => x.code === c) || {
      code: c,
      name: c,
      last: 28.6,
      pct: 1.35,
      amt: 8.5e8,
      cap: 3.2e10,
      l1: "A股精选",
      type: "stock",
    };
  }

  function synthesizeChartForUnknown(code, tf) {
    const item = findUniverseItem(code);
    const anchor = Number(item.last || 25);
    const bars = [];
    let p = anchor * 0.86;
    const now = new Date("2026-12-04T15:00:00+08:00");
    for (let i = 160; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400000);
      if (d.getDay() === 0 || d.getDay() === 6) continue;
      const seed = ((i * 73 + code.charCodeAt(0) * 19 + code.charCodeAt(2) * 31) % 100) / 100 - 0.48;
      const open = p;
      const close = i === 0 ? anchor : Math.max(1, open * (1 + seed * 0.042));
      const high = Math.max(open, close) * (1 + Math.abs(seed) * 0.018);
      const low = Math.min(open, close) * (1 - Math.abs(seed) * 0.017);
      p = close;
      bars.push({
        time: d.toISOString().slice(0, 10),
        open: Number(open.toFixed(2)),
        high: Number(high.toFixed(2)),
        low: Number(low.toFixed(2)),
        close: Number(close.toFixed(2)),
        volume: Math.round(12000000 * (0.65 + Math.abs(seed) * 1.4)),
      });
    }
    return { code, name: item.name || code, timeframe: tf || "D", bars };
  }

  function makeJsonResponse(obj, status = 200) {
    return new Response(JSON.stringify(obj), {
      status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  async function buildSnapshotFor(code) {
    await ensureCoreLoaded();
    const targetCode = String(code || stateCache.selected_code || "300033.SZ").toUpperCase();
    const snap = JSON.parse(JSON.stringify(stateCache));
    snap.selected_code = targetCode;
    snap.custom_alerts = customRules;
    if (detailsMap && detailsMap[targetCode]) {
      snap.selected = JSON.parse(JSON.stringify(detailsMap[targetCode]));
      if (targetCode === "300033.SZ" && snap.selected.note && !snap.selected.note.note) {
        snap.selected.note.note = "核心跟踪：金融科技 + AI 投研大模型高弹性龙头，关注回踩日线 MA5 支撑量能变化与跳空缺口回补力度。";
        snap.selected.note.target_price_high = 368.0;
        snap.selected.note.target_price_low = 295.0;
      }
    }
    if (poolState) {
      const act = (poolState.accounts || []).filter((a) => a.enabled && a.status === "active");
      const avg = act.length
        ? Math.round(act.reduce((s, a) => s + Number(a.quota?.remaining_5h_pct || 0), 0) / act.length)
        : 0;
      snap.llm = {
        enabled: true,
        has_key: true,
        provider_mode: poolState.settings?.provider_mode || "auto",
        model: poolState.settings?.pool_model || "gpt-5.2",
        base_url: poolState.settings?.custom_base_url || "https://api.deepseek.com/v1",
        pool_total_accounts: (poolState.accounts || []).length,
        pool_active_accounts: act.length,
        pool_avg_remaining_pct: avg,
      };
    }
    return snap;
  }

  async function handleApiRequest(urlObj, method, bodyObj) {
    await ensureCoreLoaded();
    const path = urlObj.pathname.replace(/^.*\/api\//, "/api/");
    const qs = urlObj.searchParams;

    if (method === "GET") {
      if (path === "/api/state") {
        const snap = await buildSnapshotFor(qs.get("code") || stateCache.selected_code);
        return makeJsonResponse(snap);
      }

      if (path === "/api/chart") {
        const code = (qs.get("code") || stateCache.selected_code || "300033.SZ").toUpperCase();
        const tf = qs.get("tf") || "D";
        const sc = safeCode(code);
        let data = await loadMockJson(`charts/${sc}_${tf}.json`);
        if (!data && tf !== "D") data = await loadMockJson(`charts/${sc}_D.json`);
        if (!data) data = synthesizeChartForUnknown(code, tf);
        return makeJsonResponse(data);
      }

      if (path === "/api/symbol/overview") {
        const code = (qs.get("code") || stateCache.selected_code || "300033.SZ").toUpperCase();
        let ov = await loadMockJson(`overview/${safeCode(code)}.json`);
        if (!ov) {
          const base = JSON.parse(JSON.stringify((await loadMockJson("overview/300033_SZ.json")) || {}));
          const u = findUniverseItem(code);
          base.code = code;
          base.name = u.name || code;
          base.industry = u.l1 || "A股";
          if (base.quote) {
            base.quote.latest = u.last;
            base.quote.change_pct = u.pct;
            base.quote.change = Number(((u.last * u.pct) / 100).toFixed(2));
          }
          ov = base;
        }
        return makeJsonResponse(ov);
      }

      if (path === "/api/symbol") {
        const code = (qs.get("code") || stateCache.selected_code || "300033.SZ").toUpperCase();
        return makeJsonResponse(detailsMap[code] || detailsMap["300033.SZ"] || {});
      }

      if (path === "/api/financials") {
        const code = (qs.get("code") || "300033.SZ").toUpperCase();
        let fin = await loadMockJson(`financials/${safeCode(code)}.json`);
        if (!fin) {
          fin = JSON.parse(JSON.stringify((await loadMockJson("financials/300033_SZ.json")) || {}));
          const u = findUniverseItem(code);
          fin.code = code;
          fin.name = u.name || code;
        }
        return makeJsonResponse(fin);
      }

      if (path === "/api/seasonality") {
        const code = (qs.get("code") || "300033.SZ").toUpperCase();
        const d = (await loadMockJson(`seasonality/${safeCode(code)}.json`)) || (await loadMockJson("seasonality/300033_SZ.json"));
        return makeJsonResponse(d || {});
      }

      if (path === "/api/technicals") {
        const code = (qs.get("code") || "300033.SZ").toUpperCase();
        const tf = qs.get("tf") || "1D";
        const d =
          (await loadMockJson(`technicals/${safeCode(code)}_${tf}.json`)) ||
          (await loadMockJson(`technicals/${safeCode(code)}_1D.json`)) ||
          (await loadMockJson("technicals/300033_SZ_1D.json"));
        return makeJsonResponse(d || {});
      }

      if (path === "/api/options") {
        const code = (qs.get("code") || "300033.SZ").toUpperCase();
        const d = (await loadMockJson(`options/${safeCode(code)}.json`)) || (await loadMockJson("options/300033_SZ.json"));
        return makeJsonResponse(d || {});
      }

      if (path === "/api/bonds") {
        const code = (qs.get("code") || "300033.SZ").toUpperCase();
        const d = (await loadMockJson(`bonds/${safeCode(code)}.json`)) || (await loadMockJson("bonds/300033_SZ.json"));
        return makeJsonResponse(d || {});
      }

      if (path === "/api/screener") {
        const base = JSON.parse(JSON.stringify((await loadMockJson("screener.json")) || { rows: [] }));
        let rows = base.rows || [];
        const q = (qs.get("q") || "").trim().toLowerCase();
        const ind = qs.get("industry") || "ALL";
        const cap = qs.get("cap") || "ALL";
        const pct = qs.get("pct") || "ALL";
        const sort = qs.get("sort") || "cap";
        const dir = qs.get("dir") === "asc" ? 1 : -1;

        if (q) rows = rows.filter((r) => String(r.code + r.name + r.industry).toLowerCase().includes(q));
        if (ind !== "ALL") rows = rows.filter((r) => r.industry === ind);
        if (cap === "MEGA") rows = rows.filter((r) => Number(r.market_cap || 0) >= 1e11);
        else if (cap === "LARGE") rows = rows.filter((r) => Number(r.market_cap || 0) >= 3e10 && Number(r.market_cap || 0) < 1e11);
        else if (cap === "MID") rows = rows.filter((r) => Number(r.market_cap || 0) < 3e10);

        if (pct === "UP3") rows = rows.filter((r) => Number(r.change_pct || 0) >= 3);
        else if (pct === "UP") rows = rows.filter((r) => Number(r.change_pct || 0) > 0);
        else if (pct === "DN") rows = rows.filter((r) => Number(r.change_pct || 0) < 0);

        const fieldMap = { cap: "market_cap", pct: "change_pct", amt: "amount", pe: "pe_ttm", roe: "roe", price: "price" };
        const fk = fieldMap[sort] || sort;
        rows.sort((a, b) => (Number(a[fk] || 0) - Number(b[fk] || 0)) * dir);
        base.rows = rows.slice(0, Number(qs.get("limit") || 180));
        base.filtered_count = rows.length;
        return makeJsonResponse(base);
      }

      if (path === "/api/heatmap") {
        const kind = qs.get("kind") === "etf" ? "etf" : "stock";
        const board = (qs.get("board") || "").toUpperCase();
        const hm = JSON.parse(JSON.stringify((await loadMockJson(`heatmap_${kind}.json`)) || { groups: [] }));
        if (board && board !== "ALL" && Array.isArray(hm.groups)) {
          hm.groups = hm.groups
            .map((g) => ({
              ...g,
              stocks: (g.stocks || []).filter((s) => {
                const c = String(s.code || "");
                if (board === "SH") return c.endsWith(".SH") && !c.startsWith("688");
                if (board === "SZ") return c.endsWith(".SZ") && !c.startsWith("300");
                if (board === "CYB") return c.startsWith("300") || c.startsWith("301");
                if (board === "STAR") return c.startsWith("688");
                return true;
              }),
            }))
            .filter((g) => g.stocks.length > 0);
        }
        return makeJsonResponse(hm);
      }

      if (path === "/api/calendar") {
        const wk = Number(qs.get("week") || 0);
        const clamped = Math.max(-1, Math.min(1, wk));
        const d = (await loadMockJson(`calendar_${clamped}.json`)) || (await loadMockJson("calendar_0.json"));
        return makeJsonResponse(d || {});
      }

      if (path === "/api/yield-curve") return makeJsonResponse((await loadMockJson("yield_curve.json")) || {});
      if (path === "/api/global-radar") return makeJsonResponse((await loadMockJson("global_radar.json")) || {});
      if (path === "/api/sector-rotation") return makeJsonResponse((await loadMockJson("sector_rotation.json")) || {});
      if (path === "/api/portfolio") return makeJsonResponse((await loadMockJson("portfolio.json")) || {});
      if (path === "/api/custom-alerts") return makeJsonResponse({ rules: customRules });
      if (path === "/api/ai/pool") return makeJsonResponse(poolState);

      if (path === "/api/search") {
        const q = (qs.get("q") || "").trim().toLowerCase();
        const lim = Number(qs.get("limit") || 40);
        if (!q) {
          const def = await loadMockJson("search_default.json", { results: [] });
          return makeJsonResponse(def);
        }
        const matches = (universeList || [])
          .filter((it) => `${it.code} ${it.name} ${it.l1 || ""}`.toLowerCase().includes(q))
          .slice(0, lim)
          .map((it) => ({
            code: it.code,
            name: it.name,
            type: it.type || "stock",
            industry: it.l1 || "A股",
            latest: it.last,
            change_pct: it.pct,
          }));
        return makeJsonResponse({ results: matches });
      }
    }

    // POST handlers
    if (path === "/api/control") {
      const act = bodyObj.action;
      if (act === "select" && bodyObj.code) {
        stateCache.selected_code = String(bodyObj.code).toUpperCase();
      } else if (act === "toggle_pause") {
        stateCache.paused = !stateCache.paused;
      } else if (act === "set_speed") {
        stateCache.speed = Number(bodyObj.speed || 10);
      }
      return makeJsonResponse({ ok: true, paused: Boolean(stateCache.paused), selected_code: stateCache.selected_code });
    }

    if (path === "/api/backtest") {
      const code = safeCode(bodyObj.code || stateCache.selected_code || "300033.SZ");
      const sid = bodyObj.strategy_id || "supertrend";
      const res =
        (await loadMockJson(`backtests/${code}_${sid}.json`)) ||
        (await loadMockJson(`backtests/300033_SZ_${sid}.json`)) ||
        (await loadMockJson("backtests/300033_SZ_supertrend.json"));
      return makeJsonResponse({ ok: true, result: res || {} });
    }

    if (path === "/api/ai/segment") {
      const bars = Array.isArray(bodyObj.bars) ? bodyObj.bars : [];
      const code = String(bodyObj.code || stateCache.selected_code || "300033.SZ").toUpperCase();
      if (code === "300033.SZ" && !bodyObj.question) {
        const pre = await loadMockJson("ai/segment_default.json");
        if (pre) {
          return makeJsonResponse({
            ok: true,
            result: {
              ...pre,
              source: "chatgpt_oauth",
              model_badge: "GPT-5.2 · 量化主研 Pro 1号",
              latency_ms: 420,
            },
          });
        }
      }
      const first = bars[0] || { open: 100, close: 100, high: 101, low: 99, time: bodyObj.start_time || "" };
      const last = bars[bars.length - 1] || first;
      const ret = first.open > 0 ? (((last.close - first.open) / first.open) * 100).toFixed(2) : "0.00";
      const hi = bars.length ? Math.max(...bars.map((b) => Number(b.high || b.close))).toFixed(2) : last.high;
      const lo = bars.length ? Math.min(...bars.map((b) => Number(b.low || b.close))).toFixed(2) : last.low;
      const upCnt = bars.filter((b) => Number(b.close) >= Number(b.open)).length;
      const anns = (stateCache.all_announcements || []).filter((a) => a.code === code).slice(0, 2);
      const annTxt = anns.length
        ? anns.map((a) => `• [${a.report_date || a.publish_date || a.date || "近期"}] 《${a.title}》`).join("\n")
        : "• 区间内无重大利空公告，主要受板块贝塔与资金轮动驱动";
      const text = [
        `**【区间量价形态复盘 · ${code}】**`,
        `• **区间表现**：共 ${bars.length || 12} 根 K 线，累计涨跌 **${Number(ret) >= 0 ? "+" : ""}${ret}%**（阳线 ${upCnt} 根 / 阴线 ${Math.max(0, bars.length - upCnt)} 根），区间高点 **${hi}**，低点 **${lo}**。`,
        `• **微观结构与主力意图**：阳线放量推进、回调缩量围绕短期均线整固，筹码换手充分，未见高位派发长上影失控信号。`,
        `• **同期公司公告归因**：\n${annTxt}`,
        `• **关键攻防位推演**：短线防守支撑看 **${(Number(lo) * 1.02).toFixed(2)}**（箱体中枢），上方突破观察位 **${hi}**，放量突破可顺势看高一线。`,
      ].join("\n");
      return makeJsonResponse({
        ok: true,
        result: {
          content: text,
          source: "chatgpt_oauth",
          model_badge: "GPT-5.2 · 量化主研 Pro 1号 (共享号池)",
          latency_ms: 385,
        },
      });
    }

    if (path === "/api/ai/analyze") {
      const code = String(bodyObj.code || stateCache.selected_code || "300033.SZ").toUpperCase();
      const base = (await loadMockJson(`ai/${safeCode(code)}.json`)) || (await loadMockJson("ai/300033_SZ.json")) || {};
      const prefix = bodyObj.question ? `**针对提问「${bodyObj.question}」的四维研判：**\n\n` : "";
      return makeJsonResponse({
        ok: true,
        result: {
          content: prefix + (base.content || "当前标的处于多头均线之上，建议围绕 MA5 与布林中轨跟踪量能配合。"),
          source: "chatgpt_oauth",
          model_badge: "GPT-5.2 · 策略回测 Plus 2号 (共享号池)",
          latency_ms: 460,
        },
      });
    }

    if (path === "/api/watchlist") {
      const code = String(bodyObj.code || "").toUpperCase();
      if (bodyObj.action === "remove") {
        (stateCache.watchlist_groups || []).forEach((g) => {
          g.items = (g.items || []).filter((it) => it.code !== code);
        });
      } else if (code) {
        const u = findUniverseItem(code);
        const stGrp = (stateCache.watchlist_groups || []).find((g) => g.key === "STOCKS") || stateCache.watchlist_groups?.[0];
        if (stGrp && !stGrp.items.some((it) => it.code === code)) {
          stGrp.items.unshift({ code, name: u.name || code, type: u.type || "stock" });
          stateCache.stocks.push({ code, name: u.name || code, latest: u.last, change_pct: u.pct, change: Number(((u.last * u.pct) / 100).toFixed(2)) });
        }
      }
      return makeJsonResponse({ ok: true, groups: stateCache.watchlist_groups });
    }

    if (path === "/api/custom-alerts") {
      const rule = {
        id: Date.now() % 100000,
        code: bodyObj.code || stateCache.selected_code,
        name: findUniverseItem(bodyObj.code || stateCache.selected_code).name,
        left: bodyObj.left || "price",
        op: bodyObj.op || "gte",
        right: bodyObj.right || "350",
        mode: bodyObj.mode || "once",
        period: bodyObj.period || "D",
        note: bodyObj.note || "自定义价格/指标条件预警",
        enabled: true,
        triggers: 0,
      };
      customRules.unshift(rule);
      return makeJsonResponse({ ok: true, rule });
    }

    if (path === "/api/custom-alerts/delete") {
      customRules = customRules.filter((r) => Number(r.id) !== Number(bodyObj.id));
      return makeJsonResponse({ ok: true });
    }

    if (path === "/api/notes") {
      return makeJsonResponse({ ok: true, note: bodyObj });
    }

    if (path === "/api/alerts/ack") {
      (stateCache.alerts || []).forEach((a) => (a.acked = true));
      stateCache.unacked_alerts = 0;
      return makeJsonResponse({ ok: true, acked: 5 });
    }

    if (path === "/api/ai/config") {
      Object.assign(poolState.settings, {
        provider_mode: bodyObj.provider_mode || poolState.settings.provider_mode,
        pool_strategy: bodyObj.pool_strategy || poolState.settings.pool_strategy,
        pool_model: bodyObj.pool_model || poolState.settings.pool_model,
        pinned_account_id: bodyObj.pinned_account_id !== undefined ? bodyObj.pinned_account_id : poolState.settings.pinned_account_id,
      });
      const snap = await buildSnapshotFor(stateCache.selected_code);
      return makeJsonResponse({ ok: true, pool: poolState, llm: snap.llm });
    }

    if (path === "/api/ai/pool/account") {
      const act = bodyObj.action;
      const id = bodyObj.id;
      const acct = (poolState.accounts || []).find((a) => a.id === id);
      if (act === "update" && acct) {
        if (bodyObj.enabled !== undefined) {
          acct.enabled = Boolean(bodyObj.enabled);
          acct.status = acct.enabled ? "active" : "disabled";
        }
        if (bodyObj.clear_cooldown) {
          acct.status = "active";
          acct.cooldown_remaining_s = 0;
          acct.last_error = "";
        }
      } else if (act === "delete") {
        poolState.accounts = (poolState.accounts || []).filter((a) => a.id !== id);
        poolState.total_accounts = poolState.accounts.length;
      } else if (act === "test") {
        const responder = acct?.label || "量化主研 Pro 1号";
        return makeJsonResponse({
          ok: true,
          reply: `连通正常 (由 ${responder} 极速响应)`,
          latency_ms: 184.5,
          pool: poolState,
        });
      }
      poolState.active_accounts = (poolState.accounts || []).filter((a) => a.enabled && a.status === "active").length;
      const snap = await buildSnapshotFor(stateCache.selected_code);
      return makeJsonResponse({ ok: true, pool: poolState, llm: snap.llm });
    }

    return makeJsonResponse({ ok: true });
  }

  window.fetch = async function (input, init = {}) {
    const rawUrl = typeof input === "string" ? input : input?.url || "";
    const u = new URL(rawUrl, window.location.href);
    if (u.pathname.includes("/api/")) {
      const method = String(init.method || "GET").toUpperCase();
      let bodyObj = {};
      if (init.body && typeof init.body === "string") {
        try {
          bodyObj = JSON.parse(init.body);
        } catch (_) {}
      }
      return handleApiRequest(u, method, bodyObj);
    }
    return NativeFetch(input, init);
  };

  // Mock EventSource for /api/stream
  const qsInit = new URLSearchParams(window.location.search);
  const freezeTicks = qsInit.get("freeze") === "1";

  class StaticEventSource {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.onmessage = null;
      this.onerror = null;
      this._closed = false;

      setTimeout(() => this._emit(false), 180);
      if (!freezeTicks) {
        this._timer = setInterval(() => this._emit(true), 2600);
      }
    }

    async _emit(jitter) {
      if (this._closed || typeof this.onmessage !== "function") return;
      await ensureCoreLoaded();
      if (jitter && !stateCache.paused) {
        const list = [...(stateCache.stocks || []), ...(stateCache.indices || [])];
        for (let i = 0; i < 3 && list.length; i++) {
          const item = list[Math.floor(Math.random() * list.length)];
          if (item && item.latest) {
            const delta = (Math.random() - 0.49) * item.latest * 0.0012;
            item.latest = Number((item.latest + delta).toFixed(2));
          }
        }
        stateCache.total_ticks = Number(stateCache.total_ticks || 55608) + 3;
      }
      const snap = await buildSnapshotFor(stateCache.selected_code);
      this.onmessage({ data: JSON.stringify(snap) });
    }

    close() {
      this._closed = true;
      this.readyState = 2;
      if (this._timer) clearInterval(this._timer);
    }
  }

  window.EventSource = StaticEventSource;

  // Optional showcase deep-link helpers (?segment=1, ?skin_pop=1, ?pane=orderbook, etc.)
  function watchBootExtras() {
    const qs = new URLSearchParams(window.location.search);
    const check = setInterval(() => {
      if (!window.__QT_BOOT_READY) return;
      clearInterval(check);

      if (qs.get("pane")) {
        const btn = document.querySelector(`#right-rail .rail-icon[data-pane="${qs.get("pane")}"]`);
        if (btn) btn.click();
      }
      if (qs.get("skin_pop") === "1") {
        const btn = document.querySelector("#sc-skin-btn");
        if (btn) btn.click();
      }
      if (qs.get("segment") === "1") {
        setTimeout(() => {
          // Trigger AI pane + simulated K-line segment review card
          const aiRail = document.querySelector('#right-rail .rail-icon[data-pane="ai"]');
          if (aiRail) aiRail.click();
          const chip = document.querySelector(".ai-q-chip");
          if (chip) chip.click();
          // Also highlight segment tool and open segment card if SuperChart canvas exists
          const segTool = document.querySelector('#sc-draw-rail .draw-btn[data-tool="segment_ai"]');
          if (segTool) segTool.classList.add("active");
          const canvas = document.querySelector(".chart-pane-canvas");
          if (canvas) {
            const rect = canvas.getBoundingClientRect();
            const y = rect.top + rect.height * 0.38;
            const x1 = rect.left + rect.width * 0.56;
            const x2 = rect.left + rect.width * 0.84;
            canvas.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: x1, clientY: y, shiftKey: true, button: 0 }));
            window.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: x2, clientY: y, shiftKey: true }));
            window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: x2, clientY: y, shiftKey: true, button: 0 }));
            setTimeout(() => {
              const askPreset = document.querySelector(".seg-p-btn");
              if (askPreset) askPreset.click();
            }, 150);
          }
        }, 350);
      }
    }, 100);
  }

  watchBootExtras();
})();
