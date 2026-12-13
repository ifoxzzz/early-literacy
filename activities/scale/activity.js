// 趣味小课堂：认识天平
//
// 交互约定：
//   - 左边盘子随机放 2~3 样食物（emoji），右边由小朋友从砝码盒里挑砝码放上去；
//   - 砝码有 1 / 2 / 5 / 10 斤四种规格，同一规格可能出现多枚，砝码越大越重；
//   - 天平两边的重量相等时自动判定平衡，随后弹出数字框，让小朋友填写砝码总重量；
//   - 平衡前点「帮帮我」：自动补放 / 调整砝码，一枚一枚飞上右盘直到平衡；
//   - 填重量时点「帮帮我」：把右盘砝码上的数字逐个高亮并累加，演示总重量怎么算；
//   - 放砝码、取砝码、平衡、答对、答错都有音效；进入活动播欢迎语，答对播夸奖语。
(function () {
  "use strict";

  // 左盘食物：weight 单位斤，取整数方便小朋友数砝码；
  // size 是显示大小系数（小果 0.8、标准 1、大果 1.25、特大 1.55），新增水果时按需填写；
  // audio 是点击水果时「这是XX」的语音键（assets/audio/scale/），缺文件自动回退系统语音
  const ITEM_POOL = [
    { icon: "🍎", name: "苹果", weight: 2, size: 1, audio: "itemApple" },
    { icon: "🍐", name: "梨", weight: 2, size: 1, audio: "itemPear" },
    { icon: "🍊", name: "橘子", weight: 1, size: 0.8, audio: "itemOrange" },
    { icon: "🍌", name: "香蕉", weight: 1, size: 0.8, audio: "itemBanana" },
    { icon: "🍍", name: "菠萝", weight: 3, size: 1.25, audio: "itemPineapple" },
    { icon: "🍉", name: "西瓜", weight: 5, size: 1.55, audio: "itemWatermelon" },
    { icon: "🍇", name: "葡萄", weight: 1, size: 0.8, audio: "itemGrape" },
    { icon: "🥭", name: "芒果", weight: 3, size: 1.25, audio: "itemMango" },
    { icon: "🍑", name: "桃子", weight: 2, size: 1, audio: "itemPeach" },
    { icon: "🍋", name: "柠檬", weight: 1, size: 0.8, audio: "itemLemon" },
  ];

  // 砝码盒：1 / 2 / 5 / 10 斤，2 和 5 各两枚，保证任意整数目标都能拼出来
  const WEIGHT_VALUES = [10, 5, 5, 2, 2, 1];
  const MAX_TILT = 9; // 最大倾斜角度
  const UNIT = "斤";
  const HELP_TEXT = "💡 帮帮我";
  const AGAIN_TEXT = "我还想玩";
  // 各难度左盘总重：入门只出一枚砝码就能平衡，进阶 1~2 枚且总重不超过 10，高手不限
  const MODE_TOTALS = {
    basic: [2, 5, 10],
    advanced: [2, 3, 4, 5, 6, 7, 10],
    expert: null,
  };
  // 受控难度用 2~3 个水果拼出目标重量（weight 与 ITEM_POOL 一致）
  const WEIGHT_SETS = {
    2: [[1, 1]],
    3: [[1, 2], [1, 1, 1]],
    4: [[2, 2], [1, 1, 2], [1, 3]],
    5: [[3, 2], [2, 2, 1], [1, 1, 3]],
    6: [[5, 1], [3, 3], [2, 2, 2]],
    7: [[5, 2], [3, 2, 2], [3, 3, 1]],
    10: [[5, 5], [5, 3, 2]],
  };

  let host = null;
  let root = null;
  let frame = null;
  let hintEl = null;
  let helpBtn = null;
  let trayEl = null;
  let trayWeightsEl = null;
  let trayTipEl = null;
  let askEl = null;
  let optionsEl = null;
  let sumEl = null;
  let loads = { left: null, right: null };
  let pans = { left: null, right: null };
  let flyLayerEl = null;
  let badgeEl = null;
  let dialNeedle = null;
  let resizeObserver = null;
  let rewardsEl = null;
  let giftBtnEl = null;
  let giftFlight = null; // 神秘礼物飞向橱窗缩略图的浮层

  // 运行期状态：每一轮重置；audioSet 来自 assets/audio/scale/index.js
  const state = {
    phase: "balance", // intro / balance / ask / done / paused
    mode: "basic", // 入门 basic / 进阶 advanced / 高手 expert
    items: [],
    leftTotal: 0,
    targetTotal: 0,
    tray: [],
    placed: [], // 已放到右盘的砝码 id，按放置顺序
    tilt: -MAX_TILT,
    streak: 0,
    helpUsed: false, // 本轮是否用过「帮帮我」
    wrongPicked: false, // 本轮是否选错过重量
    helpBusy: false,
    flyBusy: false, // 有砝码正在飞行时锁住点击，避免插队
    audioSet: new Set(),
    audioPrimed: false,
    entryActivated: false,
  };

  // 奖励：没求助且一次答对得 1 颗钻石，集满 5 颗换一件神秘礼物
  let diamondCount = 0;
  let rewardTimer = 0; // 第 5 颗钻石收拢动画的延时，不随换轮清掉
  let fxGen = 0; // 卸载后作废进行中的收拢与礼物动画

  // 异步动画（帮助演示）用一个递增的 runId 作废：换一轮 / 卸载后旧循环自动退出
  let runId = 0;
  const timers = new Set();
  let tipTimer = 0; // 提示气泡自动收起的定时器
  let trayTipTimer = 0; // 砝码盒引导气泡自动收起的定时器
  let askCloseTimer = 0; // 选项卡收起动画结束后再隐藏的定时器
  let trayGuideShown = false; // 本次页面使用中只自动展示一次

  // 当前提示音的播放等待：求助演示会等这句播完再动下一步，避免语音互相打断
  let tipAudioWait = null;

  function later(fn, ms) {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
    return id;
  }

  function wait(ms) {
    return new Promise((resolve) => {
      const id = setTimeout(() => {
        timers.delete(id);
        resolve();
      }, ms);
      timers.add(id);
    });
  }

  function clearTimers() {
    timers.forEach((id) => clearTimeout(id));
    timers.clear();
  }

  function trayById(id) {
    return state.tray.find((w) => w.id === id) || null;
  }

  function rightTotal() {
    return state.placed.reduce((sum, id) => {
      const w = trayById(id);
      return sum + (w ? w.value : 0);
    }, 0);
  }

  // 砝码语音：文件存在才播，缺失时交给调用方用系统语音兜底
  function clipUrl(key) {
    if (!state.audioSet.has(key)) return "";
    return Speaker.audioUrl(`scale/${key}.mp3`);
  }

  function playClip(key, fallbackText, onDone) {
    const url = clipUrl(key);
    if (url) {
      Speaker.play([url], onDone);
      return true;
    }
    if (fallbackText) {
      Speaker.speak(fallbackText, { onDone });
      return true;
    }
    return false;
  }

  // 播放并等待播完：求助演示据此放慢节奏；最长等 maxMs，语音缺失或被打断也不会卡死
  function playClipAndWait(key, fallbackText, maxMs) {
    return new Promise((resolve) => {
      const guard = later(resolve, maxMs || 5000);
      const done = () => {
        clearTimeout(guard);
        timers.delete(guard);
        resolve();
      };
      if (!playClip(key, fallbackText, done)) done();
    });
  }

  // ---------- 一轮题目 ----------
  // 按 weight 随机挑一个水果，保证同一重量能出现不同水果
  function fruitByWeight(weight) {
    const pool = ITEM_POOL.filter((item) => item.weight === weight);
    return pool[Math.floor(Math.random() * pool.length)] || ITEM_POOL[0];
  }

  function makeRound() {
    const totals = MODE_TOTALS[state.mode];
    if (totals) {
      const total = totals[Math.floor(Math.random() * totals.length)];
      const sets = WEIGHT_SETS[total];
      const set = sets[Math.floor(Math.random() * sets.length)];
      return { items: set.map(fruitByWeight), total };
    }
    // 高手：不限制枚数与总重，仍保持在 4~13 斤，避免选项过大
    for (let tries = 0; tries < 60; tries++) {
      const count = Math.random() < 0.55 ? 2 : 3;
      const items = [];
      for (let i = 0; i < count; i++) {
        items.push(ITEM_POOL[Math.floor(Math.random() * ITEM_POOL.length)]);
      }
      const total = items.reduce((sum, item) => sum + item.weight, 0);
      if (total >= 4 && total <= 13) return { items, total };
    }
    const fallback = [ITEM_POOL[0], ITEM_POOL[4]];
    return {
      items: fallback,
      total: fallback.reduce((sum, item) => sum + item.weight, 0),
    };
  }

  // ---------- 难度 ----------
  function syncModeButtons() {
    if (!root) return;
    root.querySelectorAll(".scale-mode button").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === state.mode);
    });
  }

  function setMode(mode) {
    if (mode !== "basic" && mode !== "advanced" && mode !== "expert") return;
    if (state.mode === mode) return;
    state.mode = mode;
    if (typeof Storage !== "undefined" && typeof Storage.setScaleMode === "function") {
      Storage.setScaleMode(mode);
    }
    syncModeButtons();
    // 换难度会重开一轮，停掉正在播的语音
    Speaker.stop();
    // 正在出题/摆砝码/填重量时换难度：立刻按新难度重开一轮，已得钻石保留
    if (state.phase === "intro" || state.phase === "balance" || state.phase === "ask") {
      startRound();
    }
  }

  function startRound() {
    const my = ++runId;
    clearTimers();
    tipTimer = 0;
    hideTrayTip();
    state.phase = "intro";
    state.helpBusy = false;
    state.flyBusy = false;
    state.helpUsed = false;
    state.wrongPicked = false;
    if (flyLayerEl) flyLayerEl.innerHTML = ""; // 清掉上一轮还没飞完的砝码
    state.items = [];
    state.leftTotal = 0;
    state.targetTotal = 0;
    state.placed = [];
    state.tray = WEIGHT_VALUES.map((value, index) => ({
      id: "wt" + index,
      value,
      used: false,
    }));
    const round = makeRound();
    state.targetTotal = round.total;

    frame.classList.remove("is-balanced", "is-celebrate", "is-asking", "is-clearing");
    if (badgeEl) badgeEl.classList.remove("is-visible", "is-light", "is-heavy");
    closeAsk(true); // 新一轮直接收起，不播收起动画
    sumEl.classList.add("hidden");
    sumEl.innerHTML = "";
    if (optionsEl) optionsEl.innerHTML = "";
    hideHelp();
    trayEl.classList.add("is-locked");
    hideTray();
    hintEl.textContent = "看好啦，水果要掉到左盘里了…";

    loads.left.innerHTML = "";
    renderTray();
    renderPlaced();
    updateBalance();
    // 新一轮开场让耳朵/眼睛都有准备：食物逐颗落下、天平慢慢倾斜
    later(() => {
      if (root) frame.classList.add("is-ready");
    }, 30);
    runIntro(round.items, my);
  }

  // 开场：左盘先空着，水果一颗一颗从上方掉下来，落盘后托盘晃两下、天平逐级失衡
  async function runIntro(items, my) {
    await wait(480);
    if (my !== runId || !root) return;
    for (let i = 0; i < items.length; i++) {
      if (my !== runId || !root) return;
      const item = items[i];
      state.items.push(item);
      appendLeftItem(item, i);
      await wait(380);
      if (my !== runId || !root) return;
      state.leftTotal += item.weight;
      shakePan(pans.left);
      Sound.play("fruitDrop");
      updateBalance();
      await wait(460);
    }
    if (my !== runId || !root) return;
    // 落完后进入无动画的稳定状态，避免庆祝动画结束时重新播放掉落
    loads.left
      .querySelectorAll(".is-dropping")
      .forEach((el) => el.classList.remove("is-dropping"));
    state.phase = "balance";
    state.helpBusy = false;
    showHelp(HELP_TEXT);
    trayEl.classList.remove("is-locked");
    renderTray(); // 水果落完，重新启用砝码按钮
    showTray(); // 能用砝码了才把盒子亮出来
    if (!trayGuideShown) {
      trayGuideShown = true;
      showTrayTip();
    }
    hintEl.textContent = "左边盘子里有好吃的，右边放砝码，让天平平衡吧";
    updateBalance();
  }

  // ---------- 渲染 ----------
  // 水果大小由 ITEM_POOL 里每项的 size 决定，缺省为标准大小 1
  function appendLeftItem(item, index) {
    if (!loads.left) return;
    const span = document.createElement("span");
    span.className = "scale-item is-dropping";
    span.title = item.name;
    span.textContent = item.icon;
    span.dataset.name = item.name;
    span.dataset.audio = item.audio || "";
    const rot = (index % 2 ? 1 : -1) * (5 + index * 3);
    span.style.setProperty("--r", rot + "deg");
    span.style.setProperty("--m", item.size || 1);
    loads.left.appendChild(span);
  }

  // 点击水果：摇晃几下 + 头顶气泡显示名称 + 播「这是XX」（童声，缺文件回退系统语音）
  function introduceFruit(el) {
    el.classList.remove("is-wobbling");
    void el.offsetWidth; // 强制重排，连续点击也能重新摇晃
    el.classList.add("is-wobbling");
    const body = pans.left && pans.left.querySelector(".scale-pan-body");
    if (!body) return;
    // 左盘同时只留一个名称气泡，避免连续点不同水果时气泡重叠
    body.querySelectorAll(".scale-item-pop").forEach((p) => p.remove());
    // 气泡挂在不旋转的托盘层上（水果自身有 --r 倾角和摇晃动画），保证框始终水平
    const pop = document.createElement("i");
    pop.className = "scale-item-pop";
    pop.textContent = el.dataset.name || "";
    // .scale-load 有 translateX(-50%)，offsetLeft 不含这部分位移，需要补回半个宽度
    pop.style.left =
      loads.left.offsetLeft -
      loads.left.offsetWidth / 2 +
      el.offsetLeft +
      el.offsetWidth / 2 +
      "px";
    pop.style.top = loads.left.offsetTop + el.offsetTop - 10 + "px";
    pop.addEventListener("animationend", () => pop.remove());
    body.appendChild(pop);
    playClip(el.dataset.audio, "这是" + (el.dataset.name || ""));
  }

  function shakePan(pan) {    if (!pan) return;
    const body = pan.querySelector(".scale-pan-body");
    if (!body) return;
    body.classList.remove("is-shaking");
    void body.offsetWidth;
    body.classList.add("is-shaking");
  }

  function weightBtn(value, attrs, extraClass) {
    return `<button type="button" class="scale-weight w${value}${
      extraClass ? " " + extraClass : ""
    }" data-sound="off" ${attrs} aria-label="重 ${value} ${UNIT}的砝码">${value}</button>`;
  }

  // 只渲染还没放上天平的砝码：被拿走的砝码不再占位，剩下的自动向中间靠拢重排
  function renderTray() {
    const locked = state.phase === "intro";
    trayWeightsEl.innerHTML = state.tray
      .filter((w) => !w.used)
      .map((w) =>
        weightBtn(
          w.value,
          `data-id="${w.id}"${locked ? " disabled" : ""} title="${
            locked ? "等水果落完再放砝码" : "点一下放到右盘"
          }"`,
          ""
        )
      )
      .join("");
  }

  // ---------- 砝码盒操作引导：首次自动展示，之后点盒内空白处重看 ----------
  function hideTrayTip() {
    if (trayTipTimer) {
      clearTimeout(trayTipTimer);
      timers.delete(trayTipTimer);
      trayTipTimer = 0;
    }
    if (!trayTipEl) return;
    trayTipEl.classList.remove("is-visible");
    trayTipEl.setAttribute("aria-hidden", "true");
  }

  // 砝码盒只在「能放砝码」的平衡环节出现，其余环节淡出（保留占位，避免天平随显隐跳动）
  function showTray() {
    if (trayEl) trayEl.classList.remove("is-hidden");
  }

  function hideTray() {
    if (!trayEl) return;
    hideTrayTip();
    trayEl.classList.add("is-hidden");
  }

  function showTrayTip() {
    if (!trayTipEl) return;
    hideTrayTip();
    void trayTipEl.offsetWidth; // 连续点击空白处也能重新播放弹出动画
    trayTipEl.classList.add("is-visible");
    trayTipEl.setAttribute("aria-hidden", "false");
    trayTipTimer = later(() => {
      trayTipTimer = 0;
      hideTrayTip();
    }, 3600);
  }

  function renderPlaced() {
    loads.right.innerHTML = state.placed
      .map((id) => {
        const w = trayById(id);
        if (!w) return "";
        return weightBtn(
          w.value,
          `data-id="${id}" title="点一下取回砝码盒"`,
          "is-placed"
        );
      })
      .join("");
  }

  // ---------- 中心提示气泡：每次重量变化都弹一次，配提示音 ----------
  const TIPS = {
    light: { text: "砝码放少了", cls: "is-light", clip: "tooLittle" },
    heavy: { text: "砝码放多了", cls: "is-heavy", clip: "tooMuch" },
    balanced: { text: "砝码刚刚好", cls: "", clip: "" }, // 平衡语音由 onBalanced 顺序播放
  };

  function showTip(kind) {
    if (!badgeEl) return;
    const tip = TIPS[kind];
    badgeEl.textContent = tip.text;
    badgeEl.classList.remove("is-light", "is-heavy");
    if (tip.cls) badgeEl.classList.add(tip.cls);
    // 重新触发放大弹出的入场动画
    badgeEl.classList.remove("is-visible");
    void badgeEl.offsetWidth;
    badgeEl.classList.add("is-visible");
    if (tip.clip) {
      // 记录这句提示音的播放进度：求助演示会等它播完再放/取下一枚砝码
      tipAudioWait = playClipAndWait(tip.clip, tip.text + "。", 3000);
    }
    if (tipTimer) {
      clearTimeout(tipTimer);
      timers.delete(tipTimer);
      tipTimer = 0;
    }
    // 「平衡啦」一直留到数字框出现，偏重/偏轻提示 2 秒后自动收起
    if (kind !== "balanced") {
      tipTimer = later(() => {
        tipTimer = 0;
        if (badgeEl) badgeEl.classList.remove("is-visible");
      }, 2000);
    }
  }

  function hideTip() {
    if (tipTimer) {
      clearTimeout(tipTimer);
      timers.delete(tipTimer);
      tipTimer = 0;
    }
    if (badgeEl) badgeEl.classList.remove("is-visible");
  }

  // 等当前提示音播完（没有在播时立即返回）
  function waitTipAudio() {
    return tipAudioWait || Promise.resolve();
  }

  // ---------- 天平倾斜与砝码位置 ----------
  function updateBalance() {
    if (!frame) return;
    const right = rightTotal();
    const diff = right - state.leftTotal;
    let tilt = 0;
    if (state.phase === "intro") {
      // 开场水果逐颗落下时，按已落下的重量比例慢慢把左盘压下去
      const ratio = state.targetTotal
        ? Math.min(1, state.leftTotal / state.targetTotal)
        : 0;
      tilt = -MAX_TILT * ratio;
    } else if (diff !== 0) {
      // 一枚砝码都没放时让左盘完全沉下去，放上砝码后按差距逐渐回正
      if (!state.placed.length) {
        tilt = -MAX_TILT;
      } else {
        const sign = diff > 0 ? 1 : -1;
        const mag = Math.min(1, Math.abs(diff) / 10);
        tilt = sign * (2.2 + (MAX_TILT - 2.2) * mag);
      }
    }
    state.tilt = tilt;
    frame.style.setProperty("--tilt", tilt + "deg");
    layoutPans();

    const balanced = diff === 0 && state.placed.length > 0;
    frame.classList.toggle("is-balanced", balanced);
    if (hintEl) hintEl.classList.toggle("is-ok", balanced);
    if (state.phase === "balance") {
      if (state.placed.length) {
        showTip(balanced ? "balanced" : diff > 0 ? "heavy" : "light");
      } else {
        // 右盘没有砝码时不提示（水果刚落完也保持安静）；若刚取光砝码，收起气泡并停下提示音
        const hadTip = badgeEl && badgeEl.classList.contains("is-visible");
        hideTip();
        if (hadTip && !state.helpBusy) Speaker.stop();
      }
    }
    if (balanced && state.phase === "balance") onBalanced();
  }

  function layoutPans() {
    if (!frame) return;
    const w = frame.clientWidth;
    const h = frame.clientHeight;
    if (!w || !h) return;
    const pivotY = h * 0.58; // 与 CSS 的 --pivot-y 对应：短支柱造型支点靠下
    const half = Math.min(w * 0.33, h * 0.44);
    const rad = (state.tilt * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const panW = Math.min(w * 0.25, 160);
    const plateH = panW * 0.22; // 扁托盘，不再是深碗

    frame.style.setProperty("--beam-len", half * 2 + "px");
    frame.style.setProperty("--pan-w", panW + "px");
    frame.style.setProperty("--plate-h", plateH + "px");

    // 底座表盘指针随倾斜摆动（160° 表盘，±9° → ±72°），平衡时指向中央绿区
    if (dialNeedle) dialNeedle.style.transform = "rotate(" + state.tilt * 8 + "deg)";

    // 平衡杆中心线过支点轴心，杆端 (±half, 0) 与 SVG 的 (±100,0) 对应；
    // 托盘盘底中心对准旋转后的杆端，--pan-y 是元素 top，再减去盘高
    if (pans.left) {
      pans.left.style.setProperty("--pan-x", w / 2 - half * cos + "px");
      pans.left.style.setProperty("--pan-y", pivotY - half * sin - plateH + "px");
    }
    if (pans.right) {
      pans.right.style.setProperty("--pan-x", w / 2 + half * cos + "px");
      pans.right.style.setProperty("--pan-y", pivotY + half * sin - plateH + "px");
    }
  }

  // ---------- 放 / 取砝码（飞行动画） ----------
  function reduceMotion() {
    return (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  // 记录砝码盒里每枚砝码的位置，供重排前后的 FLIP 动画使用
  function snapshotTrayRects() {
    const map = new Map();
    if (!trayWeightsEl) return map;
    trayWeightsEl.querySelectorAll(".scale-weight").forEach((btn) => {
      map.set(btn.dataset.id, btn.getBoundingClientRect());
    });
    return map;
  }

  // 剩余砝码从旧位置平滑滑到新位置（FLIP）
  function flipTrayRects(before) {
    if (!trayWeightsEl || reduceMotion()) return;
    trayWeightsEl.querySelectorAll(".scale-weight").forEach((btn) => {
      const prev = before.get(btn.dataset.id);
      if (!prev) return; // 新出现的砝码由飞行动画负责
      const now = btn.getBoundingClientRect();
      const dx = prev.left - now.left;
      const dy = prev.top - now.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      btn.animate(
        [
          { transform: `translate(${dx}px, ${dy}px)` },
          { transform: "translate(0px, 0px)" },
        ],
        { duration: 300, easing: "cubic-bezier(.3,.7,.3,1)" }
      );
    });
  }

  // 飞行轨迹采样：t∈[0,1]，dx/dy 为源中心到目标中心的位移，lift 为跳起/悬停高度。
  // 三段式：原地向上弹起 → 在高处平移到目标正上方 → 竖直加速落下；
  // 去托盘、回砝码盒共用同一条轨迹，两边都有「弹起再落下」的节奏。
  function sampleFlight(t, dx, dy, lift) {
    const lerp = (a, b, k) => a + (b - a) * k;
    const ease = (k) => k * k * (3 - 2 * k);
    if (t < 0.24) {
      // 原地弹起：水平不前进，先快后慢跳到高点，同时变大
      const q = t / 0.24;
      const k = 1 - (1 - q) * (1 - q);
      return { x: 0, y: -lift * k, s: lerp(1, 1.4, k) };
    }
    if (t < 0.68) {
      // 在高处平移到目标正上方，带一点上拱
      const k = ease((t - 0.24) / 0.44);
      return {
        x: lerp(0, dx, k),
        y: lerp(-lift, dy - lift, k) - Math.sin(Math.PI * k) * lift * 0.18,
        s: lerp(1.4, 1.3, k),
      };
    }
    if (t < 0.9) {
      // 到达目标上方后竖直加速落下
      const k = (t - 0.68) / 0.22;
      return { x: dx, y: lerp(dy - lift, dy, k * k), s: lerp(1.3, 1.05, k) };
    }
    const k = (t - 0.9) / 0.1;
    return { x: dx, y: dy, s: lerp(1.05, 1, k) };
  }

  // 克隆一枚砝码放进飞行层：先变大抬起，沿弧线飞到目标上方，再落下恢复正常。
  // 用 rAF 逐帧读取真身位置：天平在飞行途中就开始倾斜，克隆始终对准移动中的托盘。
  function flyWeight(sourceEl, fromRect, targetEl) {
    return new Promise((resolve) => {
      const stageRect = root.getBoundingClientRect();
      const ghost = sourceEl.cloneNode(true);
      ghost.classList.add("scale-weight-fly");
      ghost.classList.remove("is-landing", "is-counted");
      ghost.removeAttribute("data-id");
      ghost.disabled = true;
      ghost.style.left = fromRect.left - stageRect.left + "px";
      ghost.style.top = fromRect.top - stageRect.top + "px";
      flyLayerEl.appendChild(ghost);

      const fromCx = fromRect.left + fromRect.width / 2;
      const fromCy = fromRect.top + fromRect.height / 2;
      const start = performance.now();
      const DURATION = 640;
      function frame(now) {
        if (!root || !ghost.isConnected) {
          resolve(); // 换轮/卸载时克隆已被清理，直接结束
          return;
        }
        const t = Math.min(1, (now - start) / DURATION);
        const toRect = targetEl.getBoundingClientRect();
        const dx = toRect.left + toRect.width / 2 - fromCx;
        const dy = toRect.top + toRect.height / 2 - fromCy;
        const lift = Math.max(36, Math.min(70, Math.abs(dy) * 0.3 + 30));
        const p = sampleFlight(t, dx, dy, lift);
        ghost.style.transform = `translate(${p.x}px, ${p.y}px) scale(${p.s})`;
        if (t >= 1) {
          ghost.remove();
          resolve();
          return;
        }
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
  }

  // 放砝码：砝码盒 → 右盘。飞行途中天平不动，砝码真正落盘重量才生效：
  // 天平开始倾斜、右盘轻轻一沉、砝码晃两下
  async function placeWeight(id) {
    if (state.phase !== "balance" || state.flyBusy) return;
    const w = trayById(id);
    if (!w || w.used) return;
    const my = runId;
    const sourceBtn = trayWeightsEl.querySelector(`[data-id="${id}"]`);
    const fromRect = sourceBtn ? sourceBtn.getBoundingClientRect() : null;

    state.flyBusy = true;
    w.used = true;
    state.placed.push(id);
    const before = snapshotTrayRects();
    renderTray();
    flipTrayRects(before);
    renderPlaced();
    const targetBtn = loads.right.querySelector(`[data-id="${id}"]`);

    try {
      if (fromRect && sourceBtn && targetBtn && !reduceMotion()) {
        targetBtn.style.visibility = "hidden"; // 真身先隐身，等克隆落盘再现身
        await flyWeight(sourceBtn, fromRect, targetBtn);
        if (my !== runId || !root) return;
        targetBtn.style.visibility = "";
      } else if (my !== runId || !root) {
        return;
      }
      if (targetBtn) targetBtn.classList.add("is-landing");
      Sound.play("weightIn");
      shakePan(pans.right);
      updateBalance(); // 砝码落到盘上，重量才作用到天平
    } finally {
      state.flyBusy = false; // 被求助或换轮作废时也要松开飞行锁
    }
  }

  // 取砝码：右盘 → 砝码盒。一取下天平立刻回倾，砝码变大飞回、落盒晃两下，其余砝码平滑重排
  async function removeWeight(id) {
    if (state.phase !== "balance" || state.flyBusy) return;
    const index = state.placed.indexOf(id);
    if (index < 0) return;
    const my = runId;
    const sourceBtn = loads.right.querySelector(`[data-id="${id}"]`);
    const fromRect = sourceBtn ? sourceBtn.getBoundingClientRect() : null;

    state.flyBusy = true;
    state.placed.splice(index, 1);
    const w = trayById(id);
    if (w) w.used = false;
    renderPlaced();
    const before = snapshotTrayRects();
    renderTray();
    flipTrayRects(before);
    updateBalance(); // 同样立即响应，不等到砝码落盒
    const targetBtn = trayWeightsEl.querySelector(`[data-id="${id}"]`);

    try {
      if (fromRect && sourceBtn && targetBtn && !reduceMotion()) {
        targetBtn.style.visibility = "hidden";
        await flyWeight(sourceBtn, fromRect, targetBtn);
        if (my !== runId || !root) return;
        targetBtn.style.visibility = "";
      } else if (my !== runId || !root) {
        return;
      }
      if (targetBtn) targetBtn.classList.add("is-landing");
      Sound.play("weightOut");
    } finally {
      state.flyBusy = false; // 被求助或换轮作废时也要松开飞行锁
    }
  }

  // ---------- 平衡：进入填重量阶段 ----------
  function onBalanced() {
    state.phase = "ask";
    hideTray(); // 填重量时用不到砝码盒
    hintEl.textContent = "砝码刚刚好！";
    Sound.play("balance");
    // 先说「砝码刚刚好」，说完再引导小朋友数一数砝码总重量
    playClip("justRight", "砝码刚刚好！", () => {
      playClip("balance", "天平平衡啦！数一数，砝码总共的重量是多少呢？");
    });
    later(() => {
      if (!root || state.phase !== "ask") return;
      frame.classList.add("is-asking");
      renderOptions();
      openAsk();
    }, 900);
  }

  // ---------- 帮助：平衡阶段自动补砝码 ----------
  function findSubset(list, target) {
    if (target <= 0) return [];
    let best = null;
    const n = list.length;
    for (let mask = 1; mask < 1 << n; mask++) {
      let sum = 0;
      const picked = [];
      for (let i = 0; i < n; i++) {
        if (!(mask & (1 << i))) continue;
        sum += list[i].value;
        picked.push(list[i]);
        if (sum > target) break;
      }
      if (sum !== target) continue;
      picked.sort((a, b) => b.value - a.value);
      if (!best || picked.length < best.length) best = picked;
    }
    return best || [];
  }

  async function helpBalance() {
    const my = ++runId;
    state.helpBusy = true;
    state.helpUsed = true;
    helpBtn.disabled = true;
    Sound.play("help");
    try {
      // 先把求助讲解说完，再开始一枚一枚放砝码
      await playClipAndWait("helpBalance", "看仔细啦，我来帮你放砝码。", 5000);
      // 先按整盒砝码算出一套能刚好平衡的组合，再把多放/少放的调整到位
      const desired = findSubset(state.tray, state.leftTotal);
      const desiredIds = new Set(desired.map((w) => w.id));
      const extras = state.placed.filter((id) => !desiredIds.has(id));

      for (const id of extras) {
        // 移除途中可能已经平衡并进入填重量：停止调整，但保留已摆好的砝码
        if (my !== runId || !root || state.phase !== "balance") break;
        tipAudioWait = null; // 只等本次操作新产生的提示音
        await removeWeight(id); // 等飞回砝码盒再取下一枚
        await waitTipAudio(); // 提示音播完再动下一枚，避免互相打断
        await wait(140);
      }
      for (const w of desired) {
        if (my !== runId || !root || state.phase !== "balance") break;
        if (!state.placed.includes(w.id)) {
          tipAudioWait = null;
          await placeWeight(w.id); // 一枚落盘再飞下一枚
          await waitTipAudio();
        }
        await wait(180);
      }
    } finally {
      // 被新一轮或新的求助接管时状态归后者管理，只清理本次求助的锁
      if (my === runId && root) {
        state.helpBusy = false;
        if (state.phase !== "done") helpBtn.disabled = false;
      }
    }
  }

  // ---------- 帮助：填重量阶段逐个累加 ----------
  // 按钮通过 transform 上移，需按视觉位置让算式面板居中盖住按钮
  function positionSum() {
    if (!root || !helpBtn || !sumEl || sumEl.classList.contains("hidden")) return;
    const rootRect = root.getBoundingClientRect();
    const helpRect = helpBtn.getBoundingClientRect();
    sumEl.style.left = helpRect.left - rootRect.left + helpRect.width / 2 + "px";
    sumEl.style.top = helpRect.top - rootRect.top + helpRect.height / 2 + "px";
  }

  function closeSum() {
    if (!sumEl || sumEl.classList.contains("hidden")) return;
    if (state.helpBusy && state.phase === "ask") runId += 1; // 作废尚未完成的累加循环
    state.helpBusy = false;
    sumEl.classList.add("hidden");
    sumEl.classList.remove("is-fading");
    loads.right
      .querySelectorAll(".is-counted")
      .forEach((el) => el.classList.remove("is-counted"));
    if (helpBtn && state.phase !== "done") helpBtn.disabled = false;
    Speaker.stop();
  }

  // 捕获阶段关掉面板并阻止穿透，避免同一次点击又触发答案、砝码或返回
  function onRootClick(e) {
    if (!sumEl || sumEl.classList.contains("hidden")) return;
    e.preventDefault();
    e.stopPropagation();
    closeSum();
  }

  function onResize() {
    layoutPans();
    positionSum();
  }

  async function helpCount() {
    const my = ++runId;
    state.helpBusy = true;
    state.helpUsed = true;
    helpBtn.disabled = true;
    openAsk();
    Sound.play("help");
    playClip("helpCount", "我们一起来数一数砝码的重量吧。");

    sumEl.innerHTML = `
      <p class="scale-sum-title">算一算</p>
      <div class="scale-sum-line"></div>
      <p class="scale-sum-total">一共 <b>0</b> ${UNIT}</p>`;
    sumEl.classList.remove("hidden", "is-fading");
    positionSum();
    loads.right
      .querySelectorAll(".is-counted")
      .forEach((el) => el.classList.remove("is-counted"));
    const line = sumEl.querySelector(".scale-sum-line");
    const totalEl = sumEl.querySelector(".scale-sum-total b");
    const tokens = Array.from(loads.right.querySelectorAll(".scale-weight"));
    let total = 0;

    for (let i = 0; i < state.placed.length; i++) {
      if (my !== runId || !root) return;
      const w = trayById(state.placed[i]);
      const token = tokens[i];
      if (token) token.classList.add("is-counted");
      if (w) {
        total += w.value;
        const chip = document.createElement("span");
        chip.className = "scale-sum-chip is-add";
        chip.textContent = (line.childElementCount === 0 ? "" : "+") + w.value;
        line.appendChild(chip);
        totalEl.textContent = total;
        totalEl.classList.remove("is-pop");
        void totalEl.offsetWidth;
        totalEl.classList.add("is-pop");
      }
      Sound.play("pick");
      await wait(720);
    }

    if (my !== runId || !root) return;
    // 算完保留结果面板，方便小朋友照着数字选答案；答对或换一轮时再收起
    state.helpBusy = false;
    if (state.phase !== "done") helpBtn.disabled = false;
  }

  // 「帮帮我」只在可操作的环节出现：开场掉落、答对后和暂停时按需隐藏或变身为「我还想玩」
  function showHelp(text, isAgain) {
    if (!helpBtn) return;
    helpBtn.textContent = text;
    helpBtn.disabled = false;
    helpBtn.classList.toggle("is-again", !!isAgain);
    helpBtn.classList.remove("hidden");
  }

  function hideHelp() {
    if (helpBtn) helpBtn.classList.add("hidden");
  }

  function onHelp() {
    // 与砝码飞行互斥：飞行途中求助会作废当前取放，等它落定再点
    if (!root || state.helpBusy || state.flyBusy) return;
    if (state.phase === "paused") {
      startRound(); // 「我还想玩」：开始新一轮
      return;
    }
    if (state.phase === "balance") helpBalance();
    else if (state.phase === "ask") helpCount();
  }

  // ---------- 填重量 ----------
  function shakeAsk() {
    askEl.classList.remove("is-shake");
    void askEl.offsetWidth;
    askEl.classList.add("is-shake");
    // 抖动只是一次性效果，结束后必须摘掉：它的 animation 会盖住收起动画，
    // 留在选项卡上会让答对后的「缩小变淡」失效、变成瞬间消失
    later(() => {
      if (askEl) askEl.classList.remove("is-shake");
    }, 420);
  }

  // 平衡后给 4 个候选答案：正确值 ±1/±2 等相近整数，打乱顺序，小孩点选即可
  function makeOptions(answer) {
    const set = new Set([answer]);
    const deltas = [-2, -1, 1, 2, 3, -3, 4, -4, 5, -5, 10].sort(
      () => Math.random() - 0.5
    );
    for (const d of deltas) {
      if (set.size >= 4) break;
      const v = answer + d;
      if (v > 0 && v <= 30) set.add(v);
    }
    let extra = 1;
    while (set.size < 4) {
      if (!set.has(extra)) set.add(extra);
      extra++;
    }
    return [...set].sort(() => Math.random() - 0.5);
  }

  // 选项卡的进出场：出现时舒展放大变清晰，收起时缩放变淡，动画结束后才真正 display:none
  function openAsk() {
    if (!askEl) return;
    if (askCloseTimer) {
      clearTimeout(askCloseTimer);
      timers.delete(askCloseTimer);
      askCloseTimer = 0;
    }
    // 只有从隐藏 / 收起中重新打开时才播入场动画；已经在台上时不重播
    const needsIn =
      askEl.classList.contains("hidden") || askEl.classList.contains("is-closing");
    askEl.classList.remove("hidden", "is-closing", "is-shake");
    if (needsIn) {
      askEl.classList.add("is-in");
      // 播完就摘掉，避免之后抖动结束移除 is-shake 时入场动画被重新触发（选项卡再弹一次）
      later(() => {
        if (askEl) askEl.classList.remove("is-in");
      }, 340);
    }
    askEl.setAttribute("aria-hidden", "false");
  }

  function closeAsk(immediate) {
    if (!askEl) return;
    if (askCloseTimer) {
      clearTimeout(askCloseTimer);
      timers.delete(askCloseTimer);
      askCloseTimer = 0;
    }
    askEl.classList.remove("is-closing", "is-shake", "is-in");
    if (immediate) {
      askEl.classList.add("hidden");
      askEl.setAttribute("aria-hidden", "true");
      return;
    }
    if (askEl.classList.contains("hidden")) return;
    askEl.classList.add("is-closing");
    askEl.setAttribute("aria-hidden", "true");
    askCloseTimer = later(() => {
      askCloseTimer = 0;
      if (!askEl) return;
      askEl.classList.add("hidden");
      askEl.classList.remove("is-closing");
    }, 240);
  }

  function renderOptions() {
    if (!optionsEl) return;
    optionsEl.classList.remove("has-right"); // 新一轮清掉上一轮的「已选中」淡化状态
    optionsEl.innerHTML = makeOptions(state.leftTotal)
      .map(
        (v) =>
          `<button type="button" class="scale-option" data-value="${v}" aria-label="${v} ${UNIT}">${v}<span class="scale-option-unit">${UNIT}</span></button>`
      )
      .join("");
  }

  function chooseOption(btn) {
    if (!root || state.phase !== "ask" || state.helpBusy || btn.disabled) return;
    const value = Number(btn.dataset.value);
    if (value === state.leftTotal && rightTotal() === state.leftTotal) {
      btn.classList.add("is-right");
      if (optionsEl) optionsEl.classList.add("has-right"); // 正确项高亮，其余选项变淡
      onSuccess(btn);
      return;
    }
    // 选错：该项变灰锁定，鼓励孩子再数一数继续选，不一次性判输
    state.streak = 0;
    state.wrongPicked = true;
    btn.disabled = true;
    btn.classList.add("is-wrong");
    Sound.play("wrong");
    playClip("again", "再数一数，砝码总共的重量是多少呢？");
    shakeAsk();
    hintEl.textContent = "再数一数吧";
  }

  function onSuccess(btn) {
    if (state.phase === "done") return;
    state.phase = "done";
    runId += 1; // 让还在进行的求助累加动画立刻停下
    state.helpBusy = false;
    hideHelp();
    sumEl.classList.add("hidden");
    Sound.play("correct");
    state.streak += 1;
    if (typeof Speaker !== "undefined" && typeof Speaker.correct === "function") {
      Speaker.correct(null, (host && host.name) || "", state.streak);
    }
    hintEl.textContent = "太棒啦！天平平衡，重量也算对啦！";
    frame.classList.add("is-celebrate");
    later(() => {
      if (frame) frame.classList.remove("is-celebrate");
    }, 1700);
    // 选项卡先留在原地：钻石从被点的选项处飞出，飞到位后再收起
    const rect = btn ? btn.getBoundingClientRect() : null;
    const origin = rect
      ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      : null;
    // 奖励：本轮没用过「帮帮我」且一次答对，才从选项处飞出一颗钻石
    if (!state.helpUsed && !state.wrongPicked) {
      flyRewardDiamond(origin, () => {
        closeAsk();
        clearPansWithAnimation();
        addRewardDiamond();
      });
    } else {
      closeAsk();
      // 先让水果跳完庆祝，再缩小消失；多留一点时间给消失动画播完
      later(clearPansWithAnimation, 820);
      later(startRound, 1400); // 没得钻石也自动进入下一轮
    }
  }

  // 答对收尾：两个托盘上的水果与砝码从盘面依次缩小消失，
  // 由 startRound() 在重新渲染前移除 is-clearing
  function clearPansWithAnimation() {
    if (!frame || reduceMotion()) return;
    frame.classList.add("is-clearing");
  }

  // ---------- 奖励：钻石计数与神秘礼物 ----------
  function renderRewards() {
    if (!rewardsEl) return;
    rewardsEl.innerHTML = "";
    rewardsEl.setAttribute("aria-label", `获得的钻石：${diamondCount} / 5`);
    for (let i = 0; i < diamondCount; i++) {
      const s = document.createElement("span");
      s.className = "scale-reward";
      s.textContent = "💎";
      rewardsEl.appendChild(s);
    }
  }

  // 已得钻石写回存储，退出/下次进入可以接着计数
  function persistRewards() {
    if (typeof Storage !== "undefined" && typeof Storage.setScaleStars === "function") {
      Storage.setScaleStars(diamondCount);
    }
  }

  function refreshGiftShelf() {
    if (!giftBtnEl) return;
    if (window.GiftMiniShelf) window.GiftMiniShelf.render(giftBtnEl);
  }

  // 点击缩略图：交给宿主打开礼物展柜（返回时保留天平进度）
  function openGiftShelf() {
    // 打开展柜会停掉语音：正在进行中的求助演示也一并中止，
    // 避免在展柜后面继续放砝码，或回来时还留着半截「算一算」面板
    if (state.helpBusy) {
      if (sumEl && !sumEl.classList.contains("hidden")) {
        closeSum(); // 累加进行中：收起半截面板
      } else {
        runId += 1;
        state.helpBusy = false;
        if (helpBtn) helpBtn.disabled = false;
      }
    }
    if (typeof Speaker !== "undefined") Speaker.stop();
    if (host && typeof host.openGifts === "function") host.openGifts();
  }

  // 从答对选项处飞出一颗钻石到左上角，抵达后才计数（与认识时钟的星级动画一致）
  // origin 是点击位置的中心点；抵达后执行 onArrive（收起选项卡并结算奖励）
  function flyRewardDiamond(origin, onArrive) {
    if (!rewardsEl || !origin || reduceMotion()) {
      if (onArrive) onArrive();
      return;
    }
    const rect = rewardsEl.getBoundingClientRect();
    const toX = rect.left + rect.width / 2;
    const toY = rect.top + rect.height / 2;
    const fromX = origin.x;
    const fromY = origin.y;
    const star = document.createElement("div");
    star.className = "star-pop star-fly scale-reward-fly";
    star.textContent = "💎";
    star.style.left = `${fromX - 32}px`;
    star.style.top = `${fromY - 32}px`;
    star.style.setProperty("--dx", `${toX - fromX}px`);
    star.style.setProperty("--dy", `${toY - fromY}px`);
    document.body.appendChild(star);
    const gen = fxGen;
    let done = false;
    const arrive = () => {
      if (done) return;
      done = true;
      star.remove();
      if (gen === fxGen && root && state.phase === "done" && onArrive) onArrive();
    };
    star.addEventListener("animationend", arrive);
    setTimeout(arrive, 1600); // 兜底：动画事件未触发时也能计数
  }

  function addRewardDiamond() {
    diamondCount = Math.min(5, diamondCount + 1);
    persistRewards();
    renderRewards();
    const last = rewardsEl && rewardsEl.lastElementChild;
    if (last) last.classList.add("is-new");
    if (diamondCount >= 5) {
      // 集满 5 颗：停在「我还想玩」，等用户主动开始下一轮，同时播放收拢与礼物动画
      state.phase = "paused";
      showHelp(AGAIN_TEXT, true);
      hintEl.textContent = "集满 5 颗钻石，送你一件神秘礼物！";
      clearTimeout(rewardTimer);
      rewardTimer = setTimeout(collectRewardDiamonds, 420);
    } else {
      later(startRound, 800); // 钻石飞到位后自动进入下一轮
    }
  }

  // 5 颗钻石聚拢到计数区中心缩小消失，然后从消失处放飞礼物
  async function collectRewardDiamonds() {
    rewardTimer = 0;
    if (!root || !rewardsEl || diamondCount < 5) return;
    const gen = fxGen;
    const rect = rewardsEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const animations = Array.from(rewardsEl.children).map((el) => {
      const r = el.getBoundingClientRect();
      const dx = cx - (r.left + r.width / 2);
      const dy = cy - (r.top + r.height / 2);
      return el.animate(
        [
          { transform: "translate(0,0) scale(1)", opacity: 1 },
          { transform: `translate(${dx}px, ${dy}px) scale(0.2)`, opacity: 0 },
        ],
        { duration: 380, easing: "cubic-bezier(0.4, 0, 0.6, 1)", fill: "forwards" }
      );
    });
    await Promise.all(animations.map((a) => a.finished.catch(() => {})));
    if (gen !== fxGen || !root) return;
    diamondCount = 0;
    persistRewards();
    renderRewards();
    playGiftFlight(cx, cy);
  }

  // 🎁 从钻石消失处冒出 -> 落到屏幕中间 -> 🎈 接住 -> 一起飞向右上角礼物缩略图
  async function playGiftFlight(startX, startY) {
    if (!root) return;
    if (giftFlight || !giftBtnEl) {
      receiveGift(); // 已有动画在跑时直接发放，避免礼物丢失
      return;
    }
    const el = document.createElement("div");
    el.className = "scale-gift-flight";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML =
      '<span class="scale-gift-balloon">🎈</span><span class="scale-gift-emoji">🎁</span>';
    document.body.appendChild(el);
    const balloon = el.querySelector(".scale-gift-balloon");
    const flight = { el, animations: [] };
    giftFlight = flight;
    const gen = fxGen;
    const pose = (p, s = 1, r = 0) =>
      `translate(${p.x}px, ${p.y}px) scale(${s}) rotate(${r}deg)`;
    const animate = (target, keyframes, options) => {
      const a = target.animate(keyframes, { fill: "forwards", ...options });
      flight.animations.push(a);
      return a.finished;
    };
    const start = { x: startX, y: startY };
    // 落到屏幕中段再接住，避免整个动画挤在顶部一条窄带里
    const caught = {
      x: Math.min(window.innerWidth - 40, startX + Math.min(120, window.innerWidth * 0.26)),
      y: window.innerHeight * 0.52,
    };
    const active = () => gen === fxGen && giftFlight === flight;
    try {
      // 1) 冒出并自由下落
      await animate(
        el,
        [
          { transform: pose(start, 0.4, 0), opacity: 0 },
          {
            transform: pose({ x: start.x, y: start.y + 10 }, 1, -6),
            opacity: 1,
            offset: 0.18,
          },
          { transform: pose(caught, 1, 5), opacity: 1 },
        ],
        { duration: 760, easing: "cubic-bezier(0.45, 0.05, 0.8, 0.5)" }
      );
      if (!active()) return;
      // 2) 气球打开，礼物先向下顿一下再被接住
      await Promise.all([
        animate(
          el,
          [
            { transform: pose(caught, 1, 5), opacity: 1 },
            { transform: pose({ x: caught.x, y: caught.y + 12 }, 1.04, 2), opacity: 1, offset: 0.5 },
            { transform: pose(caught, 1, 0), opacity: 1 },
          ],
          { duration: 300, easing: "ease-out" }
        ),
        animate(
          balloon,
          [
            { transform: "translate(-50%, -50%) scale(0)", opacity: 0 },
            { transform: "translate(-50%, -50%) scale(1.15)", opacity: 1, offset: 0.7 },
            { transform: "translate(-50%, -50%) scale(1)", opacity: 1 },
          ],
          { duration: 300, easing: "ease-out" }
        ),
      ]);
      if (!active()) return;
      // 3) 顺着气球上飘一下，再飞向右上角缩略图并缩小消失
      const tr = giftBtnEl.getBoundingClientRect();
      const target = { x: tr.left + tr.width / 2, y: tr.top + tr.height / 2 };
      const drift = { x: Math.min(window.innerWidth - 40, caught.x + 18), y: caught.y - 42 };
      const middle = { x: (drift.x + target.x) / 2, y: (drift.y + target.y) / 2 - 16 };
      await animate(
        el,
        [
          { transform: pose(caught, 1, 0), opacity: 1 },
          { transform: pose(drift, 1.02, 4), opacity: 1, offset: 0.28 },
          { transform: pose(middle, 0.7, -2), opacity: 1, offset: 0.68 },
          { transform: pose(target, 0.3, 0), opacity: 0 },
        ],
        { duration: 1150, easing: "cubic-bezier(0.4, 0, 0.2, 1)" }
      );
      if (!active()) return;
      receiveGift();
    } catch (e) {
      /* 取消时 finished Promise 会 reject，由 finally 清理 */
    } finally {
      el.remove();
      if (giftFlight === flight) giftFlight = null;
    }
  }

  // 礼物飞入橱窗：登记一件神秘礼物、刷新缩略图并播报
  function receiveGift() {
    try {
      const giftName = (host && host.mysteryGiftName) || "神秘礼物";
      if (typeof Storage !== "undefined" && Storage.addGifts) Storage.addGifts([giftName]);
    } catch (e) {
      /* 忽略存储异常，动画照常结束 */
    }
    refreshGiftShelf();
    if (giftBtnEl) {
      giftBtnEl.classList.remove("is-receiving");
      void giftBtnEl.offsetWidth;
      giftBtnEl.classList.add("is-receiving");
      setTimeout(() => giftBtnEl && giftBtnEl.classList.remove("is-receiving"), 520);
    }
    if (typeof Speaker !== "undefined" && Speaker.playMysteryGiftFly) {
      Speaker.playMysteryGiftFly();
    }
  }

  // ---------- 欢迎语与资源预载 ----------
  function preloadResources() {
    if (state.audioPrimed) return Promise.resolve();
    state.audioPrimed = true;
    const h = host; // 预载期间用户可能返回，闭包里保留本次挂载的宿主接口
    const urls = [...state.audioSet].map(clipUrl).filter(Boolean);
    if (typeof Speaker !== "undefined") {
      if (typeof Speaker.scaleWelcomeFile === "function") {
        const welcome = Speaker.scaleWelcomeFile((h && h.name) || "");
        if (welcome) urls.push(welcome);
      }
      if (typeof Speaker.welcomeBackFile === "function") {
        urls.push(Speaker.welcomeBackFile((h && h.name) || ""));
      }
    }
    if (!urls.length || typeof Resource === "undefined") return Promise.resolve();

    const hasLoading =
      h &&
      typeof h.showLoading === "function" &&
      typeof h.hideLoading === "function" &&
      typeof h.updateLoading === "function";
    if (hasLoading) h.showLoading("准备天平…");
    const done = () => {
      if (h && typeof h.hideLoading === "function") h.hideLoading();
    };
    return Resource.preload(urls, hasLoading ? h.updateLoading : undefined).then(
      done,
      done
    );
  }

  function playEntry() {
    if (state.entryActivated || !root || !host) return;
    state.entryActivated = true;
    if (
      host.deferAudio &&
      typeof Speaker !== "undefined" &&
      typeof Speaker.playWelcomeBack === "function"
    ) {
      Speaker.playWelcomeBack(host.name || "");
      return;
    }
    const played =
      typeof Speaker !== "undefined" &&
      typeof Speaker.playScaleWelcome === "function" &&
      Speaker.playScaleWelcome(host.name || "");
    if (!played) {
      const who = host.name ? host.name + "，" : "小朋友，";
      Speaker.speak(who + "我们来认识天平吧！");
    }
  }

  // ---------- 挂载 / 卸载 ----------
  function mount(container, hostApi) {
    host = hostApi || {};
    state.phase = "intro";
    state.items = [];
    state.leftTotal = 0;
    state.targetTotal = 0;
    state.tray = [];
    state.placed = [];
    state.tilt = -MAX_TILT;
    state.streak = 0;
    state.helpUsed = false;
    state.wrongPicked = false;
    state.helpBusy = false;
    state.flyBusy = false;
    state.audioSet = new Set(window.SCALE_AUDIO || []);
    state.audioPrimed = false;
    state.entryActivated = false;
    runId = 0;
    clearTimers();
    giftFlight = null;
    fxGen += 1;
    clearTimeout(rewardTimer);
    rewardTimer = 0;
    diamondCount =
      typeof Storage !== "undefined" && typeof Storage.scaleStars === "function"
        ? Storage.scaleStars()
        : 0;
    // 上次恰好在集满 5 颗、礼物还没入账时退出：先退回 4 颗，
    // 下次清楚答对点亮第 5 颗时照常触发礼物，避免 5/5 一直挂着不发
    if (diamondCount >= 5) {
      diamondCount = 4;
      persistRewards();
    }
    state.mode =
      typeof Storage !== "undefined" && typeof Storage.scaleMode === "function"
        ? Storage.scaleMode()
        : "basic";

    container.innerHTML = `
      <div class="scale-stage">
        <header class="scale-topbar">
          <div class="scale-topbar-row">
            <button type="button" class="scale-back">返回</button>
            <div class="scale-mode" role="group" aria-label="选择难度">
              <button type="button" data-mode="basic" class="active">入门</button>
              <button type="button" data-mode="advanced">进阶</button>
              <button type="button" data-mode="expert">高手</button>
            </div>
          </div>
          <div class="scale-topbar-row">
            <span class="scale-rewards" role="status" aria-label="获得的钻石"></span>
            <button type="button" class="scale-gift" aria-label="打开礼物橱窗"></button>
          </div>
        </header>
        <main class="scale-main">
          <div class="scale-tray is-hidden">
            <div class="scale-weights-wrap">
              <div class="scale-weights"></div>
              <div class="scale-tray-tip" role="status" aria-hidden="true">点一下盒子里的砝码，把它放到天平右边的托盘里吧！</div>
            </div>
            <div class="scale-ask hidden" role="group" aria-label="选择砝码总重量" aria-hidden="true">
              <p class="scale-ask-title">砝码总共的重量是？</p>
              <div class="scale-options"></div>
            </div>
          </div>
          <div class="scale-board">
            <div class="scale-frame">
              <div class="scale-stand" aria-hidden="true">
                <svg viewBox="0 0 200 120">
                  <defs>
                    <linearGradient id="scale-pillar-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stop-color="#d6b2e0" />
                      <stop offset="1" stop-color="#b488c4" />
                    </linearGradient>
                    <linearGradient id="scale-base-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stop-color="#8a6398" />
                      <stop offset="1" stop-color="#6b4879" />
                    </linearGradient>
                  </defs>
                  <ellipse cx="100" cy="110" rx="72" ry="6" fill="#6b4879" opacity="0.18" style="filter:blur(1.5px)" />
                  <path d="M100 12 C110 12 118 20 118 30 C118 38 114 42 112 46 C110 52 112 56 118 60 C124 64 128 70 128 78 L72 78 C72 70 76 64 82 60 C88 56 90 52 88 46 C86 42 82 38 82 30 C82 20 90 12 100 12 Z" fill="url(#scale-pillar-grad)" />
                  <path d="M45 108 C45 84 68 62 100 62 C132 62 155 84 155 108 Z" fill="url(#scale-base-grad)" />
                  <!-- 扇形底座上的小表盘：160° 刻度弧，指针随天平倾斜摆动，平衡时指向中央绿区 -->
                  <g>
                    <path d="M100 104 L72.43 99.14 A28 28 0 0 1 127.57 99.14 Z" fill="#fff6e8" />
                    <path d="M72.43 99.14 A28 28 0 0 1 127.57 99.14" fill="none" stroke="#d9c8ec" stroke-width="4" stroke-linecap="round" />
                    <path d="M95.14 76.43 A28 28 0 0 1 104.86 76.43" fill="none" stroke="#7fc8a9" stroke-width="4" />
                    <g stroke="#a58bc0" stroke-width="1.6" stroke-linecap="round">
                      <path d="M76.37 99.83 L72.43 99.14" />
                      <path d="M79.22 92 L75.75 90" />
                      <path d="M84.57 85.62 L82 82.55" />
                      <path d="M91.79 81.45 L90.42 77.69" />
                      <path d="M108.21 81.45 L109.58 77.69" />
                      <path d="M115.43 85.62 L118 82.55" />
                      <path d="M120.78 92 L124.25 90" />
                      <path d="M123.63 99.83 L127.57 99.14" />
                    </g>
                    <path d="M100 83 L100 76" stroke="#5e3a87" stroke-width="2" stroke-linecap="round" />
                    <g id="scale-dial-needle">
                      <path d="M100 104 L100 81" stroke="#f0824b" stroke-width="3" stroke-linecap="round" />
                    </g>
                    <circle cx="100" cy="104" r="3.4" fill="#5e3a87" />
                    <circle cx="99" cy="103" r="1.1" fill="#cbb0e2" />
                  </g>
                </svg>
              </div>
              <div class="scale-pivot"></div>
              <div class="scale-beam" aria-hidden="true">
                <svg viewBox="-100 -60 200 120">
                  <defs>
                    <linearGradient id="scale-beam-grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stop-color="#a47bb8" />
                      <stop offset="0.5" stop-color="#825b95" />
                      <stop offset="1" stop-color="#6b4879" />
                    </linearGradient>
                  </defs>
                  <rect x="-100" y="-7" width="200" height="14" rx="7" fill="url(#scale-beam-grad)" />
                  <circle cx="-100" cy="0" r="9" fill="#8a6398" />
                  <circle cx="100" cy="0" r="9" fill="#8a6398" />
                  <circle cx="-100" cy="-2" r="4" fill="#c9a2d8" opacity="0.9" />
                  <circle cx="100" cy="-2" r="4" fill="#c9a2d8" opacity="0.9" />
                </svg>
              </div>
              <div class="scale-badge">平衡啦</div>
              <div class="scale-pan scale-pan-left">
                <div class="scale-pan-body">
                  <div class="scale-load"></div>
                  <div class="scale-plate"></div>
                </div>
              </div>
              <div class="scale-pan scale-pan-right">
                <div class="scale-pan-body">
                  <div class="scale-load"></div>
                  <div class="scale-plate"></div>
                </div>
              </div>
            </div>
            <div class="scale-help-bar">
              <button type="button" class="scale-help hidden">💡 帮帮我</button>
            </div>
          </div>
        </main>
        <p class="scale-hint" aria-live="polite">左边盘子里有好吃的，右边放砝码，让天平平衡吧</p>
        <div class="scale-fly-layer" aria-hidden="true"></div>
        <div class="scale-sum hidden" role="status" aria-live="polite"></div>
      </div>`;

    root = container.firstElementChild;
    frame = root.querySelector(".scale-frame");
    hintEl = root.querySelector(".scale-hint");
    helpBtn = root.querySelector(".scale-help");
    trayEl = root.querySelector(".scale-tray");
    trayWeightsEl = root.querySelector(".scale-weights");
    trayTipEl = root.querySelector(".scale-tray-tip");
    askEl = root.querySelector(".scale-ask");
    optionsEl = root.querySelector(".scale-options");
    sumEl = root.querySelector(".scale-sum");
    loads.left = root.querySelector(".scale-pan-left .scale-load");
    loads.right = root.querySelector(".scale-pan-right .scale-load");
    pans.left = root.querySelector(".scale-pan-left");
    pans.right = root.querySelector(".scale-pan-right");
    flyLayerEl = root.querySelector(".scale-fly-layer");
    badgeEl = root.querySelector(".scale-badge");
    dialNeedle = root.querySelector("#scale-dial-needle");
    rewardsEl = root.querySelector(".scale-rewards");
    giftBtnEl = root.querySelector(".scale-gift");
    renderRewards();
    refreshGiftShelf();
    syncModeButtons();

    root.querySelector(".scale-back").addEventListener("click", () => {
      if (host && typeof host.back === "function") host.back();
    });
    giftBtnEl.addEventListener("click", openGiftShelf);
    root.querySelectorAll(".scale-mode button").forEach((btn) => {
      btn.addEventListener("click", () => setMode(btn.dataset.mode));
    });
    root.addEventListener("click", onRootClick, true);
    helpBtn.addEventListener("click", onHelp);
    trayWeightsEl.addEventListener("click", (e) => {
      if (e.target.closest(".scale-weight")) return; // 只有盒内空白处重新展示引导
      showTrayTip();
    });
    trayEl.addEventListener("click", (e) => {
      if (state.helpBusy || state.phase !== "balance") return; // 开场/求助演示期间不接受插队
      const btn = e.target.closest(".scale-weight");
      if (!btn || btn.disabled) return;
      placeWeight(btn.dataset.id);
    });
    loads.right.addEventListener("click", (e) => {
      if (state.helpBusy || state.phase !== "balance") return;
      const btn = e.target.closest(".scale-weight");
      if (!btn) return;
      removeWeight(btn.dataset.id);
    });
    // 左盘水果：点击摇晃 + 气泡 +「这是XX」语音（右盘砝码保持点击取回，不做介绍）
    loads.left.addEventListener("click", (e) => {
      const el = e.target.closest(".scale-item");
      if (el && loads.left.contains(el)) introduceFruit(el);
    });
    optionsEl.addEventListener("click", (e) => {
      const btn = e.target.closest(".scale-option");
      if (btn) chooseOption(btn);
    });

    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(onResize);
      resizeObserver.observe(frame);
      resizeObserver.observe(helpBtn);
    } else {
      window.addEventListener("resize", onResize);
    }

    // 先复用全局进度框预载音频，加载完成后才进入活动开场
    preloadResources().then(() => {
      if (!root || !host) return; // 加载期间已经返回大厅
      startRound();
      requestAnimationFrame(() => {
        layoutPans();
        if (frame) frame.classList.add("is-ready");
      });
      if (!host.deferAudio) playEntry();
    });
  }

  function unmount() {
    runId += 1;
    clearTimers();
    fxGen += 1; // 作废进行中的钻石收拢与礼物动画
    clearTimeout(rewardTimer);
    rewardTimer = 0;
    if (giftFlight) {
      giftFlight.animations.forEach((a) => a.cancel());
      giftFlight.el.remove();
      giftFlight = null;
    }
    document.querySelectorAll(".scale-gift-flight").forEach((el) => el.remove());
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    } else {
      window.removeEventListener("resize", onResize);
    }
    if (host && typeof host.hideLoading === "function") host.hideLoading();
    if (typeof Speaker !== "undefined") Speaker.stop();

    root = null;
    frame = null;
    hintEl = null;
    helpBtn = null;
    trayEl = null;
    trayWeightsEl = null;
    trayTipEl = null;
    askEl = null;
    optionsEl = null;
    sumEl = null;
    loads = { left: null, right: null };
    pans = { left: null, right: null };
    flyLayerEl = null;
    badgeEl = null;
    dialNeedle = null;
    rewardsEl = null;
    giftBtnEl = null;
    state.audioSet = new Set();
    state.audioPrimed = false;
    state.entryActivated = false;
    state.helpBusy = false;
    state.flyBusy = false;
    host = null;
  }

  (window.ActivityModules = window.ActivityModules || {}).scale = {
    mount,
    unmount,
    // 从礼物展柜回到活动时由宿主调用，重新读取礼物并刷新缩略图
    refresh: refreshGiftShelf,
    // 恢复预览后由「欢迎回来」的点击触发，播放进入问候语
    activate: playEntry,
  };
})();
