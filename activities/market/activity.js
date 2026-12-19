// 趣味小课堂：我的小超市
//
// 玩法约定：
//   - 小朋友当售货员，顾客随机进店点单；
//   - 柜台用正方形卡片，数量只跟屏幕尺寸有关（宽度定列数、高度定行数），
//     订单商品必定在柜台上，其余是干扰项；
//   - 点对商品飞入购物袋，点错商品晃两下弹回；
//   - 订单商品全部挑齐后弹出 4 个金额选项，选对总价进入下一轮；
//   - 入门所有商品 1 元；进阶、高手使用不同单价，高手件数更多、干扰项更接近；
//   - 没求助且一次答对得 1 颗钻石，集满 5 颗换一件神秘礼物。
//
// 数据维护：顾客表 CUSTOMERS 与商品表 PRODUCTS 都放在文件顶部，
// 新增顾客/商品只需改这两张表；商品名必须能在 PRODUCTS 里找到，
// 且必须与 data/gifts.js 的礼物名一致（图标与语音都从礼物表取）。
(function () {
  "use strict";

  // ---------- 顾客信息表 ----------
  // favorites 是这位顾客的高频购物清单，出题时会按难度以不同概率优先抽取。
  const CUSTOMERS = [
    {
      id: "uncle",
      icon: "👨",
      name: "叔叔",
      audio: "askUncle",
      favorites: ["红苹果", "面包", "牛奶", "葡萄"],
    },
    {
      id: "aunt",
      icon: "👩",
      name: "阿姨",
      audio: "askAunt",
      favorites: ["生菜", "胡萝卜", "番茄", "西兰花"],
    },
    {
      id: "boy",
      icon: "👦",
      name: "小男孩",
      audio: "askBoy",
      favorites: ["棒棒糖", "拼图", "足球", "气球"],
    },
    {
      id: "girl",
      icon: "👧",
      name: "小女孩",
      audio: "askGirl",
      favorites: ["草莓", "泰迪熊", "调色盘", "气球"],
    },
    {
      id: "rabbit",
      icon: "🐰",
      name: "小白兔",
      audio: "askRabbit",
      favorites: ["胡萝卜", "生菜", "西兰花"],
    },
    {
      id: "dino",
      icon: "🦖",
      name: "小恐龙",
      audio: "askDino",
      favorites: ["西兰花", "玉米", "红苹果", "生菜"],
    },
    {
      id: "monkey",
      icon: "🐵",
      name: "小猴子",
      audio: "askMonkey",
      favorites: ["香蕉", "桃子", "葡萄", "芒果"],
    },
    {
      id: "panda",
      icon: "🐼",
      name: "大熊猫",
      audio: "askPanda",
      favorites: ["生菜", "玉米", "胡萝卜"],
    },
    {
      id: "cat",
      icon: "🐱",
      name: "小猫咪",
      audio: "askCat",
      favorites: ["小鲫鱼", "牛奶", "鸡腿"],
    },
    {
      id: "bear",
      icon: "🐻",
      name: "小熊",
      audio: "askBear",
      favorites: ["面包", "红苹果", "葡萄", "饼干"],
    },
  ];

  // ---------- 商品表 ----------
  // price 是进阶价，hardPrice 是高手价；入门统一按 1 元计算，不看这两个字段。
  // 图标与名称语音统一复用礼物表（data/gifts.js）：图标取 window.GIFTS[name]，
  // 语音取 gifts/<名称>.mp3（gen_gift_audio.py 已按礼物名生成），商品名必须与
  // 礼物表条目完全一致；新增商品先在礼物表加一行，再跑一遍「生成礼物语音」。
  const PRODUCTS = [
    // 水果
    { name: "红苹果", category: "水果", price: 2, hardPrice: 4 },
    { name: "香蕉", category: "水果", price: 1, hardPrice: 3 },
    { name: "橘子", category: "水果", price: 2, hardPrice: 3 },
    { name: "葡萄", category: "水果", price: 3, hardPrice: 6 },
    { name: "西瓜", category: "水果", price: 5, hardPrice: 8 },
    { name: "草莓", category: "水果", price: 3, hardPrice: 5 },
    { name: "鸭梨", category: "水果", price: 2, hardPrice: 4 },
    { name: "桃子", category: "水果", price: 2, hardPrice: 5 },
    { name: "芒果", category: "水果", price: 3, hardPrice: 6 },
    { name: "猕猴桃", category: "水果", price: 2, hardPrice: 4 },
    { name: "菠萝", category: "水果", price: 4, hardPrice: 7 },
    { name: "樱桃", category: "水果", price: 4, hardPrice: 7 },
    // 蔬菜
    { name: "胡萝卜", category: "蔬菜", price: 1, hardPrice: 2 },
    { name: "生菜", category: "蔬菜", price: 1, hardPrice: 2 },
    { name: "西兰花", category: "蔬菜", price: 2, hardPrice: 4 },
    { name: "玉米", category: "蔬菜", price: 2, hardPrice: 3 },
    { name: "黄瓜", category: "蔬菜", price: 1, hardPrice: 2 },
    { name: "番茄", category: "蔬菜", price: 2, hardPrice: 3 },
    { name: "土豆", category: "蔬菜", price: 1, hardPrice: 2 },
    { name: "茄子", category: "蔬菜", price: 2, hardPrice: 3 },
    { name: "蘑菇", category: "蔬菜", price: 2, hardPrice: 4 },
    { name: "灯笼椒", category: "蔬菜", price: 2, hardPrice: 3 },
    { name: "辣椒", category: "蔬菜", price: 1, hardPrice: 2 },
    { name: "花生", category: "蔬菜", price: 1, hardPrice: 2 },
    // 主食零食
    { name: "面包", category: "主食", price: 2, hardPrice: 4 },
    { name: "牛奶", category: "主食", price: 2, hardPrice: 4 },
    { name: "饼干", category: "零食", price: 1, hardPrice: 3 },
    { name: "棒棒糖", category: "零食", price: 1, hardPrice: 3 },
    { name: "巧克力", category: "零食", price: 2, hardPrice: 4 },
    { name: "纸杯蛋糕", category: "零食", price: 3, hardPrice: 5 },
    { name: "甜甜圈", category: "零食", price: 2, hardPrice: 4 },
    { name: "牛角包", category: "主食", price: 2, hardPrice: 4 },
    { name: "红薯", category: "主食", price: 1, hardPrice: 2 },
    { name: "鸡腿", category: "熟食", price: 4, hardPrice: 7 },
    { name: "排骨", category: "熟食", price: 4, hardPrice: 7 },
    { name: "小鲫鱼", category: "熟食", price: 3, hardPrice: 6 },
    // 玩具文具
    { name: "泰迪熊", category: "玩具", price: 5, hardPrice: 9 },
    { name: "气球", category: "玩具", price: 1, hardPrice: 2 },
    { name: "小汽车", category: "玩具", price: 4, hardPrice: 7 },
    { name: "拼图", category: "玩具", price: 3, hardPrice: 6 },
    { name: "风筝", category: "玩具", price: 2, hardPrice: 5 },
    { name: "足球", category: "玩具", price: 4, hardPrice: 6 },
    { name: "调色盘", category: "文具", price: 3, hardPrice: 5 },
    { name: "铅笔", category: "文具", price: 1, hardPrice: 2 },
    { name: "积木", category: "玩具", price: 3, hardPrice: 6 },
    { name: "悠悠球", category: "玩具", price: 2, hardPrice: 4 },
  ];

  // 商品图标与名称语音统一从礼物表解析：图标取 window.GIFTS[name]
  // （礼物表查不到时用兜底 emoji，避免日后改名开天窗）；
  // 语音取 Speaker.giftAudio(name)（gifts/<名称>.mp3），缺失时回退系统语音读名称
  function productIcon(name) {
    const gifts = typeof window !== "undefined" ? window.GIFTS : null;
    return (gifts && gifts[name]) || "📦";
  }

  function productAudioUrl(name) {
    if (typeof Speaker === "undefined" || typeof Speaker.giftAudio !== "function") return "";
    return Speaker.giftAudio(name) || "";
  }

  // 朗读商品名：优先礼物表同名语音，缺失时系统语音兜底
  function speakProductName(name, onDone) {
    if (typeof Speaker !== "undefined") {
      const url = productAudioUrl(name);
      if (url) {
        Speaker.play([url], onDone);
        return true;
      }
      Speaker.speak(name, { onDone });
      return true;
    }
    if (onDone) onDone();
    return false;
  }

  const PRODUCT_INDEX = new Map(PRODUCTS.map((item) => [item.name, item]));

  // 难度规则：件数、高频清单命中率、总价约束
  // 柜台格子数只跟屏幕尺寸有关（见 computeShelfLayout），与难度无关。
  const LEVELS = {
    basic: {
      min: 1,
      max: 5,
      favoriteRate: 0.85,
    },
    advanced: {
      min: 2,
      max: 3,
      favoriteRate: 0.65,
      maxTotal: 10,
    },
    expert: {
      min: 3,
      max: 4,
      favoriteRate: 0.5,
      minTotal: 8,
      maxTotal: 30,
    },
  };

  const HELP_TEXT = "💡 帮帮我";
  const UNIT = "元";
  // 顾客真正进店点单的概率：其余顾客只是从过道路过（随机方向横穿后消失），
  // 路人走完自动等下一位，直到有顾客进店，制造「等客人上门」的期待感
  const ENTER_RATE = 0.35;
  // 过道行走路线的纵向位置：门店图标靠过道下沿摆放，路线略微下移、贴近 🏪 门口
  const SIDEWALK_PATH_RATIO = 0.62;

  let host = null;
  let root = null;
  let sceneEl = null;
  let sidewalkEl = null;
  let customerEl = null;
  let avatarEl = null;
  let bubbleEl = null;
  let customerNameEl = null;
  let orderEl = null;
  let shelfEl = null;
  let hintEl = null;
  let helpBtn = null;
  let askEl = null;
  let receiptEl = null;
  let optionsEl = null;
  let sumEl = null;
  let flyLayerEl = null;
  let tillEl = null;
  let coinsEl = null;
  let bubbleObserver = null;

  // 每一轮重置的运行期状态
  const state = {
    phase: "intro", // intro / shop / checkout / ask / done
    mode: "basic",
    customer: null,
    order: [], // [{ product, price }]
    stock: [],
    picked: new Set(),
    total: 0,
    streak: 0,
    helpUsed: false,
    wrongPicked: false,
    helpBusy: false,
    roundStarted: false,
    // 本轮是否展开过顾客气泡（看过订单才允许挑商品）
    orderViewed: false,
    audioSet: new Set(),
    audioPrimed: false,
    entryActivated: false,
    // 柜台布局：只由屏幕尺寸决定，难度不参与
    layout: { cols: 4, rows: 2, slots: 8, cardSize: 90, gap: 8 },
  };

  let runId = 0;
  const timers = new Set();
  let askCloseTimer = 0;
  let relayoutTimer = 0;
  // 最近出现在过道上的顾客（入店或路过都算），下一位不会与他重复
  let lastShownCustomerId = "";

  // 营收硬币数：每次进入超市活动（mount）时清零
  let coins = 0;
  let coinsFlyBusy = false;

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

  function reduceMotion() {
    return (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  const rand = (n) => Math.floor(Math.random() * n);
  const pickOne = (list) => list[rand(list.length)];
  function shuffle(list) {
    const arr = list.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  // ---------- 语音 ----------
  function clipUrl(key) {
    if (!key || !state.audioSet.has(key)) return "";
    if (typeof Speaker === "undefined") return "";
    return Speaker.audioUrl(`market/${key}.mp3`);
  }

  function playClip(key, fallbackText, onDone) {
    const url = clipUrl(key);
    if (url) {
      Speaker.play([url], onDone);
      return true;
    }
    if (fallbackText && typeof Speaker !== "undefined") {
      Speaker.speak(fallbackText, { onDone });
      return true;
    }
    return false;
  }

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

  // ---------- 出题 ----------
  function productPrice(product) {
    if (state.mode === "basic") return 1;
    return state.mode === "expert" ? product.hardPrice : product.price;
  }

  function orderTotal(order) {
    return order.reduce((sum, item) => sum + productPrice(item), 0);
  }

  function unusedProduct(order) {
    return PRODUCTS.find((product) => !order.includes(product)) || null;
  }

  function makeOrder(customer) {
    const cfg = LEVELS[state.mode];
    const favorites = customer.favorites
      .map((name) => PRODUCT_INDEX.get(name))
      .filter(Boolean);

    for (let attempt = 0; attempt < 90; attempt++) {
      const order = [];
      const count = cfg.min + rand(cfg.max - cfg.min + 1);
      for (let i = 0; i < count; i++) {
        const useFavorite =
          favorites.length > 0 && Math.random() < cfg.favoriteRate;
        let pool = (useFavorite ? favorites : PRODUCTS).filter(
          (product) => product && !order.includes(product)
        );
        if (!pool.length) {
          pool = PRODUCTS.filter((product) => !order.includes(product));
        }
        if (!pool.length) break;
        order.push(pickOne(pool));
      }
      if (!order.length) continue;
      const total = orderTotal(order);
      const fits =
        state.mode === "basic"
          ? order.length >= 1 && order.length <= 5
          : state.mode === "advanced"
          ? order.length >= 2 && order.length <= 3 && total <= cfg.maxTotal
          : order.length >= 3 &&
            order.length <= 4 &&
            total >= cfg.minTotal &&
            total <= cfg.maxTotal;
      if (fits) return order.map((product) => ({ product, price: productPrice(product) }));
    }

    // 极端情况下兜底：保证件数与总价都在难度范围内
    let order = shuffle(PRODUCTS).slice(0, cfg.max);
    if (state.mode === "advanced") {
      while (order.length < 2) {
        const extra = unusedProduct(order);
        if (!extra) break;
        order.push(extra);
      }
      while (order.length > 2 && orderTotal(order) > cfg.maxTotal) {
        order.sort((a, b) => productPrice(a) - productPrice(b));
        order.pop();
      }
    } else if (state.mode === "expert") {
      while (order.length < 3) {
        const extra = unusedProduct(order);
        if (!extra) break;
        order.push(extra);
      }
      while (order.length > 1 && orderTotal(order) > cfg.maxTotal) {
        order.sort((a, b) => productPrice(a) - productPrice(b));
        order.pop();
      }
      let guard = 0;
      while (order.length < 4 && orderTotal(order) < cfg.minTotal && guard++ < 30) {
        const extra = unusedProduct(order);
        if (!extra) break;
        order.push(extra);
      }
    }
    return order.map((product) => ({ product, price: productPrice(product) }));
  }

  // 柜台：先把订单商品全部放进去，再补干扰项；进阶/高手额外放一个
  // 「该顾客爱吃但本轮没点」的商品，训练孩子认真看订单。
  // slots 由 computeShelfLayout 按屏幕尺寸算出，与难度无关。
  function makeStock(customer, order, slots) {
    const names = new Set(order.map((item) => item.product.name));
    const stock = order.map((item) => item.product);

    if (state.mode !== "basic") {
      const trap = customer.favorites
        .map((name) => PRODUCT_INDEX.get(name))
        .find((product) => product && !names.has(product.name));
      if (trap) {
        stock.push(trap);
        names.add(trap.name);
      }
    }

    const pool = shuffle(PRODUCTS.filter((product) => !names.has(product.name)));
    while (stock.length < slots && pool.length) {
      const product = pool.pop();
      stock.push(product);
      names.add(product.name);
    }
    return shuffle(stock);
  }

  // 柜台布局：宽度决定列数、高度决定行数，格子总数 = 列 × 行。
  // 商品数量因此只跟界面大小相关，换难度不会改变柜台上的商品数量。
  function computeShelfLayout() {
    const vw = Math.max(320, window.innerWidth || 1024);
    const vh = Math.max(320, window.innerHeight || 768);
    const rows = vh >= 900 ? 3 : vh >= 520 ? 2 : 1;
    const maxCols = rows === 1 ? 10 : 8;
    const gap = Math.round(Math.max(4, Math.min(9, Math.min(vw, vh) / 100)));

    // 优先用柜台的真实宽度；尚未排版时按视口宽度估算
    const fallbackWidth = Math.min(vw, 1100) - Math.min(vw * 0.06, 48);
    const avail = Math.max(180, (shelfEl && shelfEl.clientWidth) || fallbackWidth);

    // 单格最小宽度：屏幕越小格子越小，但保证至少能放下图标
    const minCard = Math.max(56, Math.min(104, Math.min(vw, vh) * 0.09));
    let cols = Math.floor((avail + gap) / (minCard + gap));
    cols = Math.max(4, Math.min(maxCols, cols));
    // 极窄/极矮时也要保证订单（最多 5 件）放得下
    cols = Math.max(cols, Math.min(maxCols, Math.ceil(6 / rows)));

    const widthCard = Math.floor((avail - gap * (cols - 1)) / cols);
    // 给店铺场景留出空间，矮屏不要因为柜台太高把场景挤没
    const rowBudget = vh * (rows === 3 ? 0.36 : rows === 2 ? 0.28 : 0.4);
    const maxCardByHeight = Math.floor(rowBudget / rows);
    const cardSize = Math.max(44, Math.min(widthCard, maxCardByHeight, 132));

    return { cols, rows, slots: cols * rows, cardSize, gap };
  }

  // 屏幕尺寸变化后按新格子数增删干扰项：订单商品与已拿状态必须保留
  function fitStock(slots) {
    const orderNames = new Set(state.order.map((item) => item.product.name));
    const next = state.stock.slice(0, slots);

    state.order.forEach((item) => {
      if (!next.some((product) => product.name === item.product.name)) {
        next.push(item.product);
      }
    });
    while (next.length > slots) {
      let index = -1;
      for (let i = next.length - 1; i >= 0; i--) {
        if (!orderNames.has(next[i].name)) {
          index = i;
          break;
        }
      }
      if (index < 0) break;
      next.splice(index, 1);
    }

    const used = new Set(next.map((product) => product.name));
    const pool = shuffle(PRODUCTS.filter((product) => !used.has(product.name)));
    while (next.length < slots && pool.length) {
      const product = pool.pop();
      next.push(product);
      used.add(product.name);
    }
    state.stock = next;
  }

  // 第一位顾客到店前先随机摆一批商品占位，顾客到店后再按订单刷新；
  // 这样进入活动时柜台就是陈列好的，不再出现空柜台加购物车的临时界面
  function renderPreviewStock() {
    state.layout = computeShelfLayout();
    state.stock = shuffle(PRODUCTS).slice(0, state.layout.slots);
    renderShelf();
  }

  // 窗口尺寸变化（含手机横竖屏切换）后重排柜台，商品数量跟着界面走
  function scheduleRelayout() {
    if (relayoutTimer) clearTimeout(relayoutTimer);
    relayoutTimer = setTimeout(() => {
      relayoutTimer = 0;
      if (!root || !shelfEl) return;
      // 头像位置随布局变化，展开中的气泡要跟着重新贴到头像下方
      if (isOrderVisible()) positionBubble();
      // 顾客还没进场时只重排预放的随机商品
      if (!state.roundStarted) {
        renderPreviewStock();
        return;
      }
      const next = computeShelfLayout();
      const current = state.layout;
      const slotsChanged = next.slots !== current.slots;
      if (!slotsChanged && next.cols === current.cols && next.cardSize === current.cardSize && next.gap === current.gap) {
        return;
      }
      state.layout = next;
      if (slotsChanged) {
        fitStock(next.slots);
        renderShelf(false);
      } else {
        applyShelfLayout();
      }
    }, 160);
  }

  function makeOptions(total) {
    const set = new Set([total]);
    const prices = state.order.map((item) => item.price);
    const candidates = [];

    if (state.mode === "basic") {
      [-1, 1, 2, -2, 3].forEach((delta) => candidates.push(total + delta));
    } else {
      // 少加/漏加一部分商品的结果，往往比随机数更像“算错了”
      const count = prices.length;
      for (let mask = 1; mask < (1 << count) - 1; mask++) {
        let sum = 0;
        for (let i = 0; i < count; i++) {
          if (mask & (1 << i)) sum += prices[i];
        }
        if (sum > 0) candidates.push(sum);
      }
      [-1, 1, -2, 2, -3, 3].forEach((delta) => candidates.push(total + delta));
      if (count) {
        candidates.push(total - Math.max.apply(null, prices));
        candidates.push(total + Math.min.apply(null, prices));
        candidates.push(Math.max.apply(null, prices));
      }
    }

    // 优先选离正确答案最近的干扰项：既避免一眼排除，也让孩子真正比较数量
    const pool = [];
    const seen = new Set([total]);
    candidates.forEach((value) => {
      if (!Number.isInteger(value) || value <= 0 || value > 40) return;
      if (seen.has(value)) return;
      seen.add(value);
      pool.push(value);
    });
    pool.sort(
      (a, b) => Math.abs(a - total) - Math.abs(b - total) || a - b
    );
    for (const value of pool) {
      if (set.size >= 4) break;
      set.add(value);
    }
    let extra = 1;
    while (set.size < 4) {
      if (!set.has(extra)) set.add(extra);
      extra++;
    }
    return shuffle(Array.from(set));
  }

  // ---------- 渲染 ----------
  function syncModeButtons() {
    if (!root) return;
    root.querySelectorAll(".market-mode button").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === state.mode);
    });
  }

  // ---------- 顾客入场 / 离场 ----------
  // 顾客全程用同一个 avatar 走两段路线，没有 wanderer 中间实体。
  //   入场：端点(小) ──横向──► 过道中间 ──纵向(变大)──► 柜台前
  //   离场：柜台前 ──纵向(变小)──► 过道中间 ──横向──► 端点(消失)
  //   时序：离场 done 回调才开始入场，全程无并行。
  // 动画期间 avatar 用 position:fixed 逐帧移动；动画结束后回到文档流，
  // 这样它贴在自己该在的位置（靠近柜台），名称自然排在头像上方。
  let sidewalkAnimTimer = 0;
  let lastEntryFromLeft = true; // 上一位顾客的进场方向，离场走反向

  // 读取头像在文档流里的真实位置；同一帧内同步改样式再还原，不会产生中间绘制
  function avatarNaturalRect() {
    if (!avatarEl) return null;
    const saved = {
      position: avatarEl.style.position,
      left: avatarEl.style.left,
      top: avatarEl.style.top,
      transform: avatarEl.style.transform,
      fontSize: avatarEl.style.fontSize,
      opacity: avatarEl.style.opacity,
      transition: avatarEl.style.transition,
    };
    avatarEl.style.transition = "none";
    avatarEl.style.position = "";
    avatarEl.style.left = "";
    avatarEl.style.top = "";
    avatarEl.style.transform = "";
    avatarEl.style.fontSize = "";
    const rect = avatarEl.getBoundingClientRect();
    avatarEl.style.position = saved.position;
    avatarEl.style.left = saved.left;
    avatarEl.style.top = saved.top;
    avatarEl.style.transform = saved.transform;
    avatarEl.style.fontSize = saved.fontSize;
    avatarEl.style.opacity = saved.opacity;
    avatarEl.style.transition = saved.transition;
    return rect;
  }

  // 把动画用的 fixed 头像还原成文档流布局（位置不变，因此不会闪）
  function settleAvatarInFlow() {
    if (!avatarEl) return;
    avatarEl.style.transition = "none";
    avatarEl.style.position = "";
    avatarEl.style.left = "";
    avatarEl.style.top = "";
    avatarEl.style.transform = "";
    avatarEl.style.fontSize = "";
    avatarEl.style.opacity = "";
  }

  // 入场路径：端点 → 中间 → 柜台前（3 段连续 transition）
  function enterCustomer(direction, done) {
    if (!avatarEl || !sidewalkEl || !customerEl) { if (done) done(); return; }
    const reduce = reduceMotion();
    const sRect = sidewalkEl.getBoundingClientRect();
    const endpointX = direction === "left" ? sRect.left + 24 : sRect.right - 24;
    const midX = sRect.left + sRect.width / 2;
    const midY = sRect.top + sRect.height * SIDEWALK_PATH_RATIO;
    // 落点取头像在文档流里的位置（贴着柜台），不再用顾客区容器的中心
    const natural = avatarNaturalRect();
    const frontX = natural ? natural.left + natural.width / 2 : sRect.left + sRect.width / 2;
    const frontY = natural ? natural.top + natural.height / 2 : sRect.bottom;

    if (reduce) {
      settleAvatarInFlow();
      if (done) done();
      return;
    }

    // 1) 设定 fixed + 端点 + 小尺寸 + 无 transition
    //    首次入场：avatar 可能还在 DOM 流（position=""），这步把它拉到 fixed 端点
    //    后续入场：avatar 已经是 fixed + 端点（由 leaveCustomer 留下的），直接覆盖值
    avatarEl.style.transition = "none";
    avatarEl.style.position = "fixed";
    avatarEl.style.left = `${endpointX}px`;
    avatarEl.style.top  = `${midY}px`;
    avatarEl.style.transform = "translate(-50%, -50%)";
    avatarEl.style.fontSize = "26px";
    avatarEl.style.opacity = "0";
    // 2) 下一帧淡入 + 段①（端点 → 中间，横向）
    requestAnimationFrame(() => {
      // 强制一次样式计算，把"fixed + 起点 + 无过渡"先落定，
      // 否则移动端可能从旧位置/auto 直接跳到终点，看不到横穿动画
      void avatarEl.offsetWidth;
      avatarEl.style.opacity = "1";
      avatarEl.style.transition = "opacity 0.3s ease, left 1.3s cubic-bezier(0.4, 0.15, 0.45, 1), top 1.3s cubic-bezier(0.4, 0.15, 0.45, 1)";
      avatarEl.style.left = `${midX}px`;
      avatarEl.style.top  = `${midY}px`;
      // 3) 段②（中间 → 柜台前，纵向 + 变大）
      sidewalkAnimTimer = setTimeout(() => {
        avatarEl.style.transition = "left 1.3s cubic-bezier(0.55, 0, 0.34, 1), top 1.3s cubic-bezier(0.55, 0, 0.34, 1), font-size 1.0s cubic-bezier(0.55, 0, 0.34, 1)";
        avatarEl.style.left = `${frontX}px`;
        avatarEl.style.top  = `${frontY}px`;
        avatarEl.style.fontSize = ""; // 恢复 CSS 默认尺寸
        // 4) DONE：动画落在头像的文档流位置，直接还原布局（位置一致，不会闪）
        sidewalkAnimTimer = setTimeout(() => {
          settleAvatarInFlow();
          sidewalkAnimTimer = 0;
          if (done) done();
        }, 1350);
      }, 1320);
    });
  }

  // 离场路径：柜台前 → 过道中间 → 端点淡出
  // DONE 时 avatar 留在 fixed + 端点位置 + opacity:0，为下一轮入场预存起点
  function leaveCustomer(direction, done) {
    if (!avatarEl || !sidewalkEl || !customerEl) { if (done) done(); return; }
    const sRect = sidewalkEl.getBoundingClientRect();
    const endpointX = direction === "left" ? sRect.left + 24 : sRect.right - 24;
    const midX = sRect.left + sRect.width / 2;
    const midY = sRect.top + sRect.height * SIDEWALK_PATH_RATIO;

    if (reduceMotion()) {
      closeBubble();
      avatarEl.style.transition = "none";
      avatarEl.style.position = "fixed";
      avatarEl.style.left = `${endpointX}px`;
      avatarEl.style.top  = `${midY}px`;
      avatarEl.style.transform = "translate(-50%, -50%)";
      avatarEl.style.fontSize = "26px";
      avatarEl.style.opacity = "0";
      if (done) done();
      return;
    }

    // 头像此刻在文档流里：先转成 fixed 并保持当前视觉位置，再开始离场动画
    const startRect = avatarEl.getBoundingClientRect();
    avatarEl.style.transition = "none";
    avatarEl.style.position = "fixed";
    avatarEl.style.left = `${startRect.left + startRect.width / 2}px`;
    avatarEl.style.top = `${startRect.top + startRect.height / 2}px`;
    avatarEl.style.transform = "translate(-50%, -50%)";
    avatarEl.style.fontSize = "";

    // 气泡缩回（收东西）0.5s + 名字淡出
    const avatarRect = avatarEl.getBoundingClientRect();
    const bubbleRect = bubbleEl ? bubbleEl.getBoundingClientRect() : null;
    if (bubbleRect) {
      const dx = (avatarRect.left + avatarRect.width / 2) - (bubbleRect.left + bubbleRect.width / 2);
      const dy = (avatarRect.top + avatarRect.height / 2) - (bubbleRect.top + bubbleRect.height / 2);
      bubbleEl.style.transition = "transform 0.5s ease, opacity 0.42s ease";
      // 气泡水平居中已交给 CSS（自动外边距），这里只需平移到头像中心再缩小
      bubbleEl.style.transform = `translate(${dx}px, ${dy}px) scale(0.1)`;
      bubbleEl.style.opacity = "0";
    }
    if (customerNameEl) {
      customerNameEl.style.transition = "transform 0.4s ease, opacity 0.3s ease";
      customerNameEl.style.transform = "scale(0.5)";
      customerNameEl.style.opacity = "0";
    }

    // 520ms 后开始段①（气泡缩回走完）
    sidewalkAnimTimer = setTimeout(() => {
      requestAnimationFrame(() => {
        // 气泡已缩到头像中心：顾客此刻正要离开柜台，立即彻底关掉气泡，不留残影
        if (bubbleEl) {
          closeBubble();
          bubbleEl.style.transition = "";
          bubbleEl.style.transform = "";
          bubbleEl.style.opacity = "";
        }
        // 段①：柜台前 → 过道中间（纵向 1.3s + 变小）
        avatarEl.style.transition = "left 1.3s cubic-bezier(0.55, 0, 0.34, 1), top 1.3s cubic-bezier(0.55, 0, 0.34, 1), font-size 1.3s cubic-bezier(0.55, 0, 0.34, 1)";
        avatarEl.style.left = `${midX}px`;
        avatarEl.style.top  = `${midY}px`;
        avatarEl.style.fontSize = "26px";
        // 段②：过道中间 → 端点（横向 1.2s + 淡出）
        sidewalkAnimTimer = setTimeout(() => {
          avatarEl.style.transition = "left 1.2s cubic-bezier(0.4, 0.15, 0.45, 1), opacity 0.3s ease 0.9s";
          avatarEl.style.left = `${endpointX}px`;
          avatarEl.style.opacity = "0";
          // DONE：保留 fixed + 端点位置 + opacity:0，给下一轮入场当起点
          sidewalkAnimTimer = setTimeout(() => {
            if (bubbleEl) { bubbleEl.style.transition = ""; bubbleEl.style.transform = ""; bubbleEl.style.opacity = ""; }
            if (customerNameEl) { customerNameEl.style.transition = ""; customerNameEl.style.transform = ""; customerNameEl.style.opacity = ""; }
            closeBubble();
            sidewalkAnimTimer = 0;
            if (done) done();
          }, 1300);
        }, 1350);
      });
    }, 520);
  }

  // 只负责把 DOM 换成新顾客的 emoji/名字，不触发动画
  function renderCustomer() {
    if (!state.customer) return;
    if (avatarEl) avatarEl.textContent = state.customer.icon;
    if (customerNameEl) customerNameEl.textContent = state.customer.name;
  }

  // 路过的顾客：不进店、不点单，小尺寸头像从过道一端横穿到另一端
  // （方向随机）后淡出消失；不显示名牌、不弹订单气泡，柜台保持锁定。
  // 走完停顿约 1 秒再由 onDone 抽下一位，直到有顾客真正进店。
  function passBy(my, onDone) {
    if (my !== runId || !root) return;
    // 路人同样避开上一位出现过的顾客
    const pool = CUSTOMERS.filter(
      (c) => !lastShownCustomerId || c.id !== lastShownCustomerId
    );
    const passer = pickOne(pool.length ? pool : CUSTOMERS);
    lastShownCustomerId = passer.id;
    setHint("有人路过小超市，等下一位吧…");
    // 减少动态或元素缺失时不做走路动画，短暂停顿后继续等下一位
    if (reduceMotion() || !avatarEl || !sidewalkEl || !customerEl) {
      playClip("passerby", "有人路过小超市。");
      later(onDone, 900);
      return;
    }
    customerEl.classList.remove("is-waiting");
    customerEl.classList.add("is-passing");
    avatarEl.textContent = passer.icon;
    const sRect = sidewalkEl.getBoundingClientRect();
    const fromLeft = Math.random() < 0.5;
    const fromX = fromLeft ? sRect.left + 24 : sRect.right - 24;
    const toX = fromLeft ? sRect.right - 24 : sRect.left + 24;
    const y = sRect.top + sRect.height * SIDEWALK_PATH_RATIO;

    // 与入场横段同款：fixed + 小尺寸头像，走完回到文档流并由 is-waiting 隐藏
    avatarEl.style.transition = "none";
    avatarEl.style.position = "fixed";
    avatarEl.style.left = `${fromX}px`;
    avatarEl.style.top = `${y}px`;
    avatarEl.style.transform = "translate(-50%, -50%)";
    avatarEl.style.fontSize = "26px";
    avatarEl.style.opacity = "0";
    requestAnimationFrame(() => {
      if (my !== runId || !root) return;
      // 强制一次样式计算，确保"fixed + 起点 + transition: none"已经生效，
      // 否则手机窄屏上过渡可能从旧的 auto/上一位位置起跳，直接出现在终点而看不到横穿
      void avatarEl.offsetWidth;
      avatarEl.style.opacity = "1";
      avatarEl.style.transition = "left 2.3s linear, opacity 0.32s ease";
      avatarEl.style.left = `${toX}px`;
      // 横穿共 2.3s，走到一半正好经过过道中央的 🏪，
      // 此时再播「有人路过小超市」，等头像到门口才开口，时机更自然
      later(() => {
        if (my !== runId || !root) return;
        playClip("passerby", "有人路过小超市。");
      }, 1150);
      // 接近终点时开始淡出：用 later() 纳入 timers 集合，unmount 可与
      // 下面的收尾定时器一并取消，避免双写 sidewalkAnimTimer 丢失句柄
      later(() => {
        if (my !== runId || !avatarEl) return;
        avatarEl.style.opacity = "0";
      }, 1950);
      sidewalkAnimTimer = setTimeout(() => {
        if (my !== runId || !root) return;
        customerEl.classList.remove("is-passing");
        customerEl.classList.add("is-waiting");
        settleAvatarInFlow();
        sidewalkAnimTimer = 0;
        later(onDone, 900);
      }, 2350);
    });
  }

  // 入场语音：固定 mp3「有位顾客进门了，问问他需要买什么？」
  function speakCustomerEntry() {
    playClip("entryGreet", "有位顾客进门了，问问他需要买什么？");
  }

  // 点击头像的询问语音：每个顾客都有预合成 mp3，优先播放；缺失时系统语音兜底
  function speakAskCustomer() {
    if (!state.customer) return;
    const fallback = `帮这位${state.customer.name}挑选所需物品吧。`;
    playClip(state.customer.audio, fallback);
  }

  // 顾客气泡默认收起，孩子要先点顾客才看得到订单；
  // 订单没展开过之前柜台商品不能挑
  function isOrderVisible() {
    return !!bubbleEl && bubbleEl.classList.contains("is-open");
  }

  // 气泡浮在头像正上方：水平方向交给 CSS（左右留边 + 自动外边距居中，
  // 宽度按 fit-content 从两端撑开），这里只负责纵向贴住头像上方
  function positionBubble() {
    if (!bubbleEl || !avatarEl) return;
    bubbleEl.style.left = "";
    const rect = avatarEl.getBoundingClientRect();
    // 气泡贴着头像上方展开，顶部空间不足时往下收，避免超出视口
    const height = bubbleEl.offsetHeight;
    bubbleEl.style.top = `${Math.max(8, rect.top - height - 10)}px`;
  }

  function openBubble() {
    if (!bubbleEl) return;
    state.orderViewed = true;
    bubbleEl.classList.add("is-open");
    positionBubble();
    // 订单看过后才允许挑商品：把求助按钮与提示补上
    if (state.phase === "shop") {
      showHelp(HELP_TEXT);
      setHint("把顾客要买的东西挑出来吧");
    }
  }

  // 气泡内容变化（选项卡展开、订单打勾）时，从旧高度平滑过渡到新高度，
  // 避免气泡瞬间变大/变小；过渡期间暂停 ResizeObserver 的重新定位，
  // 由 height + top 两条过渡一起把气泡往上撑、尾巴仍贴着顾客头像
  let bubbleResizeTimer = 0;
  let bubbleResizing = false;
  function withBubbleResize(mutate) {
    if (!bubbleEl || reduceMotion() || !isOrderVisible()) {
      mutate();
      positionBubble();
      return;
    }
    const fromHeight = bubbleEl.getBoundingClientRect().height;
    mutate();
    const toHeight = bubbleEl.getBoundingClientRect().height;
    if (bubbleResizeTimer) {
      clearTimeout(bubbleResizeTimer);
      timers.delete(bubbleResizeTimer);
      bubbleResizeTimer = 0;
    }
    if (Math.abs(toHeight - fromHeight) < 2) {
      bubbleResizing = false;
      bubbleEl.style.transition = "";
      bubbleEl.style.height = "";
      bubbleEl.style.overflow = "";
      positionBubble();
      return;
    }
    const avatarRect = avatarEl ? avatarEl.getBoundingClientRect() : null;
    const toTop = avatarRect ? Math.max(8, avatarRect.top - toHeight - 10) : null;
    bubbleResizing = true;
    bubbleEl.style.transition = "none";
    bubbleEl.style.height = `${fromHeight}px`;
    bubbleEl.style.overflow = "hidden";
    positionBubble();
    requestAnimationFrame(() => {
      if (!bubbleEl) return;
      bubbleEl.style.transition =
        "height 0.3s cubic-bezier(0.34, 1.15, 0.64, 1)" +
        (toTop === null ? "" : ", top 0.3s cubic-bezier(0.34, 1.15, 0.64, 1)");
      bubbleEl.style.height = `${toHeight}px`;
      if (toTop !== null) bubbleEl.style.top = `${toTop}px`;
      bubbleResizeTimer = later(() => {
        bubbleResizeTimer = 0;
        if (!bubbleEl) return;
        bubbleEl.style.transition = "";
        bubbleEl.style.height = "";
        bubbleEl.style.overflow = "";
        bubbleResizing = false;
        positionBubble();
      }, 320);
    });
  }

  function closeBubble() {
    if (!bubbleEl) return;
    bubbleEl.classList.remove("is-open");
  }

  // 点一次顾客展开订单，再点一次收起，方便收起后不挡柜台挑商品。
  // 只在挑商品/作答阶段响应：入场行走期间点击会打开上一轮的旧订单气泡，
  // 并提前置真 orderViewed 跳过首次引导，因此 intro 行走期间忽略点击。
  function onAvatarClick() {
    if (!root || !state.customer) return;
    if (
      state.phase !== "shop" &&
      state.phase !== "checkout" &&
      state.phase !== "ask"
    ) {
      return;
    }
    if (isOrderVisible()) {
      closeBubble();
      return;
    }
    openBubble();
    speakAskCustomer();
  }

  function renderOrder() {
    if (!orderEl) return;
    // 未选的排上面一组，已选的排下面一组，两组之间用整行虚线分隔；
    // 每组内部靠加宽气泡 + 紧凑卡片让一行尽量多放物品
    const items = state.order.slice().sort((a, b) => {
      const ap = state.picked.has(a.product.name);
      const bp = state.picked.has(b.product.name);
      return ap - bp; // false=0 在前，true=1 在后
    });
    const haveUnpicked = items.some((it) => !state.picked.has(it.product.name));
    const havePicked = items.some((it) => state.picked.has(it.product.name));
    // 同时存在未选和已选时，在两组之间插入一条虚线分隔行
    const divider = haveUnpicked && havePicked
      ? '<li class="market-order-divider" aria-hidden="true"></li>'
      : "";
    const pickedStart = divider
      ? items.findIndex((it) => state.picked.has(it.product.name))
      : -1;
    const dividerAfter = pickedStart > 0 ? pickedStart - 1 : -1;
    const html = items.map((item, idx) => {
      const picked = state.picked.has(item.product.name);
      const node = `<li class="market-order-item${picked ? " is-filled" : ""}" data-name="${
        item.product.name
      }" role="button" aria-label="${item.product.name}">
        <span class="market-order-icon" aria-hidden="true">${productIcon(item.product.name)}</span>
        <span class="market-order-hanzi">${item.product.name}</span>
        <span class="market-order-price">${item.price}${UNIT}</span>
        <span class="market-order-check" aria-hidden="true">✓</span>
      </li>`;
      if (dividerAfter >= 0 && idx === dividerAfter) return node + divider;
      return node;
    }).join("");
    // 订单卡片从汉字条变成方框、插入分组虚线都会改变气泡高度，
    // 统一走高度过渡，避免拿商品时气泡突然跳动
    withBubbleResize(() => {
      orderEl.innerHTML = html;
    });
  }

  function flyItemToOrderCard(btn, target) {
    if (reduceMotion() || !flyLayerEl || !target) return;
    const iconEl = btn.querySelector(".market-item-icon");
    const from = btn.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    const clone = document.createElement("span");
    clone.className = "market-fly-item";
    clone.textContent = iconEl ? iconEl.textContent : "";
    clone.style.left = `${from.left + from.width / 2}px`;
    clone.style.top = `${from.top + from.height / 2}px`;
    flyLayerEl.appendChild(clone);
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const anim = clone.animate(
      [
        { transform: "translate(-50%, -50%) scale(1)", opacity: 1 },
        {
          transform: `translate(calc(-50% + ${dx * 0.55}px), calc(-50% + ${
            dy * 0.55 - 22
          }px)) scale(1.18)`,
          opacity: 1,
          offset: 0.55,
        },
        {
          transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.5)`,
          opacity: 0,
        },
      ],
      { duration: 460, easing: "cubic-bezier(0.3, 0.7, 0.3, 1)" }
    );
    anim.finished.then(() => clone.remove(), () => clone.remove());
  }

  // 刷新钱箱上的数值显示（带跳动反馈）
  function refreshCoinsDisplay(bump) {
    if (!coinsEl) return;
    coinsEl.textContent = coins;
    if (bump) {
      coinsEl.classList.remove("is-bump");
      void coinsEl.offsetWidth;
      coinsEl.classList.add("is-bump");
    }
  }

  // 飞行 n 枚硬币从顾客头像到钱箱，全部到达后累加 coins 并刷新显示
  // 注意：coinsFlyBusy 是全局锁，防止同一 onSuccess 重入；分批 coin 的 cancel
  // （catch 分支）和 unmount 保护里必须正确推进 arrived 计数，否则锁会永远卡着
  function flyCoins(n) {
    if (!avatarEl || !tillEl || !flyLayerEl) return;
    // 减少动态：不播飞行动画，直接累加
    if (reduceMotion()) {
      coins += n;
      refreshCoinsDisplay(true);
      coinsFlyBusy = false;
      return;
    }
    const from = avatarEl.getBoundingClientRect();
    const to = tillEl.querySelector(".market-till-icon").getBoundingClientRect();
    const fx = from.left + from.width / 2;
    const fy = from.top + from.height * 0.45; // 头像"手心"位置（略高于中心）
    const tx = to.left + to.width / 2;
    const ty = to.top + to.height / 2;

    // 画面最多同时飞 8 枚，再多分一批（两批足够，高手模式总价最高 30）
    const count1 = Math.max(1, Math.min(n, 8));
    const count2 = Math.max(0, n - count1);
    let arrived = 0;
    const totalFly = n;

    const finalize = () => {
      // 无论 arrived 是否等于 totalFly（被 cancel 的硬币也算"已经入账"），
      // 都按请求的总数累加，保证营收数值正确、全局锁释放
      coins += totalFly;
      refreshCoinsDisplay(true);
      coinsFlyBusy = false;
    };

    const launch = (k, delay) => {
      for (let i = 0; i < k; i++) {
        setTimeout(() => {
          // unmount 保护：这一批全部算作"已抵达"，避免卡死 finalize
          if (!coinsEl) {
            arrived += 1;
            if (arrived >= totalFly) finalize();
            return;
          }
          const coin = document.createElement("span");
          coin.className = "market-fly-coin";
          coin.textContent = "🪙";
          // 起点散布在头像附近
          const sx = fx + (Math.random() - 0.5) * 40;
          const sy = fy + (Math.random() - 0.5) * 30;
          coin.style.left = `${sx}px`;
          coin.style.top = `${sy}px`;
          flyLayerEl.appendChild(coin);
          // 每枚硬币有独立的终点微偏 + 高度弧线，避免叠在一起
          const offX = (Math.random() - 0.5) * 18;
          const arcH = -50 - Math.random() * 40; // 中间向上弯
          const duration = 520 + Math.random() * 120;
          const dx = tx + offX - sx;
          const dy = ty - sy;
          const anim = coin.animate(
            [
              { transform: "translate(-50%, -50%) scale(0.6)", opacity: 0 },
              {
                transform: `translate(calc(-50% + ${dx * 0.55}px), calc(-50% + ${
                  dy * 0.55 + arcH
                }px)) scale(1.1)`,
                opacity: 1,
                offset: 0.55,
              },
              {
                transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.35)`,
                opacity: 0,
              },
            ],
            { duration, easing: "cubic-bezier(0.3, 0.8, 0.4, 1)" }
          );
          // 动画自然结束 或 被 cancel（startRound 清 DOM / unmount / 浏览器切 tab），
          // 都推进 arrived；cancel 也视作"硬币已入账"，保证最终一定能 finalize
          anim.finished.then(
            () => {
              coin.remove();
              // 每枚硬币落袋都响一次金属撞击声，多枚连续到达时形成一串清脆的金属"叮——"
              if (typeof Sound !== "undefined") Sound.play("coin");
              arrived += 1;
              if (arrived >= totalFly) finalize();
            },
            () => {
              // cancel 分支：硬币被取消也要 remove + 计为 arrived，
              // 否则 arrived 永远赶不上 totalFly，coinsFlyBusy 锁会永久卡死
              if (coin.isConnected) coin.remove();
              arrived += 1;
              if (arrived >= totalFly) finalize();
            }
          );
        }, delay + i * 120);
      }
    };
    launch(count1, 0);
    if (count2 > 0) launch(count2, 260);
  }

  function applyShelfLayout() {
    if (!shelfEl) return;
    const layout = state.layout;
    shelfEl.style.setProperty("--cols", layout.cols);
    shelfEl.style.setProperty("--card", `${layout.cardSize}px`);
    shelfEl.style.setProperty("--gap", `${layout.gap}px`);
  }

  function renderShelf(fresh) {
    if (!shelfEl) return;
    // 重排前记下还没拿走的提示高亮，重建后原样恢复
    const hinted = new Set(
      Array.from(shelfEl.querySelectorAll(".market-item.is-hint")).map(
        (btn) => btn.dataset.name
      )
    );
    const locked = shelfEl.classList.contains("is-locked");
    applyShelfLayout();
    shelfEl.innerHTML = state.stock
      .map((product, index) => {
        const picked = state.picked.has(product.name);
        const classes = ["market-item"];
        if (fresh !== false) classes.push("is-fresh");
        if (picked) classes.push("is-picked");
        if (hinted.has(product.name) && !picked) classes.push("is-hint");
        return `<button type="button" class="${classes.join(" ")}" data-name="${
          product.name
        }" data-sound="off" aria-label="${product.name}，${productPrice(product)}${UNIT}"${
          picked ? " disabled" : ""
        } style="--i:${Math.min(index, 10)}">
          <span class="market-item-price">${productPrice(product)}${UNIT}</span>
          <span class="market-item-icon" aria-hidden="true">${productIcon(product.name)}</span>
          <span class="market-item-name">${product.name}</span>
        </button>`;
      })
      .join("");
    if (locked) shelfEl.classList.add("is-locked");
    // 入场动画播完就摘掉 is-fresh：否则之后加/摘 is-hint 时 animation 会回落到
    // 入场动画，让卡片"消失又出现"地重播（求助高亮循环触发）
    if (fresh !== false) {
      later(() => {
        if (!shelfEl) return;
        shelfEl.querySelectorAll(".market-item.is-fresh").forEach((btn) => {
          btn.classList.remove("is-fresh");
        });
      }, 1000);
    }
  }

  function shelfButton(name) {
    if (!shelfEl) return null;
    return (
      Array.from(shelfEl.querySelectorAll(".market-item")).find(
        (btn) => btn.dataset.name === name
      ) || null
    );
  }

  function renderReceipt() {
    if (!receiptEl) return;
    receiptEl.innerHTML = state.order
      .map(
        (item) =>
          `<span class="market-receipt-row" data-name="${item.product.name}">
            <span class="market-receipt-icon" aria-hidden="true">${productIcon(item.product.name)}</span>
            <span class="market-receipt-name">${item.product.name}</span>
            <span class="market-receipt-price">${item.price}${UNIT}</span>
          </span>`
      )
      .join("");
  }

  function receiptRow(name) {
    if (!receiptEl) return null;
    return (
      Array.from(receiptEl.querySelectorAll(".market-receipt-row")).find(
        (row) => row.dataset.name === name
      ) || null
    );
  }

  function renderOptions() {
    if (!optionsEl) return;
    optionsEl.classList.remove("has-right");
    optionsEl.innerHTML = makeOptions(state.total)
      .map(
        (value) =>
          `<button type="button" class="market-option" data-value="${value}" aria-label="${value} ${UNIT}">${value}<span class="market-option-unit">${UNIT}</span></button>`
      )
      .join("");
  }

  function showHelp(text, again) {
    if (!helpBtn) return;
    helpBtn.textContent = text;
    helpBtn.classList.toggle("is-again", !!again);
    helpBtn.classList.remove("hidden");
    helpBtn.disabled = false;
  }

  function hideHelp() {
    if (!helpBtn) return;
    helpBtn.classList.add("hidden");
    helpBtn.classList.remove("is-again");
  }

  function setHint(text, ok) {
    if (!hintEl) return;
    hintEl.textContent = text;
    hintEl.classList.toggle("is-ok", !!ok);
  }

  // ---------- 选项卡 ----------
  function openAsk() {
    if (!root || (state.phase !== "checkout" && state.phase !== "ask")) return;
    state.phase = "ask";
    state.helpBusy = false;
    if (!askEl) {
      renderOptions();
      return;
    }
    if (askCloseTimer) {
      clearTimeout(askCloseTimer);
      timers.delete(askCloseTimer);
      askCloseTimer = 0;
    }
    const needsIn =
      askEl.classList.contains("hidden") || askEl.classList.contains("is-closing");
    // 选项卡会让气泡一下子变高：从旧高度平滑过渡，避免突然撑开
    withBubbleResize(() => {
      renderOptions();
      if (sumEl) {
        sumEl.classList.add("hidden");
        sumEl.innerHTML = "";
      }
      askEl.classList.remove("hidden", "is-closing", "is-shake");
      askEl.setAttribute("aria-hidden", "false");
      // 金额选项卡在气泡里，孩子可能已经收起气泡，这里强制展开
      openBubble();
    });
    if (needsIn) {
      askEl.classList.add("is-in");
      later(() => {
        if (askEl) askEl.classList.remove("is-in");
      }, 340);
    }
    showHelp(HELP_TEXT);
    setHint("数一数，一共多少钱呢？");
    playClip("totalAsk", "我的东西买齐了，请帮我算算一共多少钱呢？");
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

  function shakeAsk() {
    if (!askEl) return;
    askEl.classList.remove("is-shake");
    void askEl.offsetWidth;
    askEl.classList.add("is-shake");
    later(() => askEl && askEl.classList.remove("is-shake"), 420);
  }

  function chooseOption(btn) {
    if (!root || state.phase !== "ask" || state.helpBusy || btn.disabled) return;
    const value = Number(btn.dataset.value);
    if (value === state.total) {
      btn.classList.add("is-right");
      if (optionsEl) optionsEl.classList.add("has-right");
      onSuccess();
      return;
    }
    state.streak = 0;
    state.wrongPicked = true;
    btn.disabled = true;
    btn.classList.add("is-wrong");
    if (typeof Sound !== "undefined") Sound.play("wrong");
    playClip("again", "不对不对，你算错了！");
    shakeAsk();
    setHint("再算一算吧");
  }

  // ---------- 一轮流程 ----------
  function startRound() {
    if (!root) return;
    const my = ++runId;
    clearTimers();
    // 清掉上一轮气泡高度过渡留下的内联样式，避免新气泡被固定高度/裁剪卡住
    bubbleResizeTimer = 0;
    bubbleResizing = false;
    // 新一轮订单会变，先停掉上一轮的订单商品语音预取
    stopOrderAudioPrefetch();
    if (bubbleEl) {
      bubbleEl.style.transition = "";
      bubbleEl.style.height = "";
      bubbleEl.style.overflow = "";
    }
    // 庆祝动画会覆盖头像的 transform，离场前必须先停掉，否则头像会跳一下
    if (sceneEl) sceneEl.classList.remove("is-celebrate");
    state.phase = "intro";
    state.roundStarted = true;
    state.helpBusy = false;
    state.helpUsed = false;
    state.wrongPicked = false;
    state.orderViewed = false;
    state.picked = new Set();
    const hadCustomer = !!state.customer;
    state.customer = null;
    state.order = [];

    // 上一位顾客先离场（首次进入/尚未有顾客时跳过，避免白屏）
    const beginNext = () => {
      if (my !== runId || !root) return;
      // 约 35% 的顾客进店点单，其余只是路过；路人走完自动等下一位
      if (Math.random() >= ENTER_RATE) {
        passBy(my, beginNext);
        return;
      }
      // 避免与上一位出现过的顾客（含路人）重复
      const pool = CUSTOMERS.filter(
        (c) => !lastShownCustomerId || c.id !== lastShownCustomerId
      );
      state.customer = pickOne(pool.length ? pool : CUSTOMERS);
      lastShownCustomerId = state.customer.id;
      state.order = makeOrder(state.customer);
      state.layout = computeShelfLayout();
      state.stock = makeStock(state.customer, state.order, state.layout.slots);
      state.total = state.order.reduce((sum, item) => sum + item.price, 0);

      if (flyLayerEl) flyLayerEl.innerHTML = "";
      if (sceneEl) sceneEl.classList.remove("is-celebrate", "is-clearing");
      closeBubble();
      closeAsk(true);
      if (sumEl) {
        sumEl.classList.add("hidden");
        sumEl.innerHTML = "";
      }
      hideHelp();

      // 随机决定进场方向（左/右），记录下来让离场走反向
      const fromLeft = Math.random() < 0.5;
      lastEntryFromLeft = fromLeft;

      // 先换 DOM，再让 avatar 从端点走到柜台前
      // 顾客区从「等待顾客」的留空状态切回正常布局，头像随即走入场路线
      // is-entering：行走期间先藏起名牌，等头像落到柜台前（done 回调）再淡入
      customerEl.classList.remove("is-waiting");
      customerEl.classList.add("is-entering");
      renderCustomer();
      enterCustomer(fromLeft, () => {
        if (my !== runId || !root) return;
        customerEl.classList.remove("is-entering");
        // 名牌从 visibility:hidden 切回可见不会重播入场动画（行走期间动画已播完），
        // 手动重启一次 market-name-in 淡入
        if (customerNameEl) {
          customerNameEl.style.animation = "none";
          void customerNameEl.offsetWidth;
          customerNameEl.style.animation = "";
        }
        renderOrder();
        // 订单已确定：逐个预取订单商品的名称语音（入场动画+孩子点顾客的缓冲内完成）
        prefetchOrderAudios();
        renderShelf();
        setHint("顾客来啦，看看他要买什么…");
        if (shelfEl) shelfEl.classList.add("is-locked");
        speakCustomerEntry();
        // 等进场动画走完再解锁柜台
        later(() => {
          if (my === runId && state.phase === "intro") unlockShop();
        }, 200);
      });
    };

    if (hadCustomer) {
      // 离场方向 = 上一轮进场方向的反向（进左出右，进右出左）
      const exitDir = lastEntryFromLeft ? "right" : "left";
      leaveCustomer(exitDir, beginNext);
      return;
    }
    beginNext();
  }

  function unlockShop() {
    if (!root) return;
    state.phase = "shop";
    state.helpBusy = false;
    if (shelfEl) shelfEl.classList.remove("is-locked");
    if (state.orderViewed) {
      showHelp(HELP_TEXT);
      setHint("把顾客要买的东西挑出来吧");
    } else {
      // 订单还没展开过：先引导孩子点顾客，求助按钮也先收起来
      hideHelp();
      setHint("点一下顾客，问问他需要买什么吧");
    }
  }

  // 点商品卡片时朗读商品名；onDone 用于最后一件读完后再进入"买齐"收尾
  function speakItemName(product, fallbackText, onDone) {
    if (product && speakProductName(product.name, onDone)) return;
    if (onDone) onDone();
  }

  function onShelfClick(event) {
    const btn = event.target.closest(".market-item");
    if (!btn || btn.disabled) return;
    if (state.phase !== "shop" || state.helpBusy) return;
    // 还没展开过顾客气泡时看不到订单，先提示孩子去点顾客
    if (!state.orderViewed) {
      setHint("先点一下顾客，问问他需要买什么吧");
      return;
    }

    const name = btn.dataset.name;
    const product = PRODUCT_INDEX.get(name);
    const target = state.order.find((item) => item.product.name === name);
    if (target && !state.picked.has(name)) {
      state.picked.add(name);
      btn.classList.remove("is-hint");
      btn.classList.add("is-picked");
      btn.disabled = true;
      // 订单卡片先出现图标/价格（is-filled），然后飞行动画命中它
      renderOrder();
      const orderCard = orderEl
        ? orderEl.querySelector(`.market-order-item[data-name="${name}"]`)
        : null;
      if (orderCard) {
        orderCard.classList.remove("is-fly-pop");
        void orderCard.offsetWidth;
        orderCard.classList.add("is-fly-pop");
      }
      if (typeof Sound !== "undefined") Sound.play("pick");
      flyItemToOrderCard(btn, orderCard);
      setHint(`拿到${name}啦`);
      if (allPicked()) {
        state.phase = "checkout";
        if (shelfEl) shelfEl.classList.add("is-locked");
        hideHelp();
        // 最后一件：等商品名语音读完再播完成音效、再弹金额选项卡，
        // 避免"叮"和"我的东西买齐了"把商品名截断；
        // 语音被打断（点到别处）时靠定时兜底，保证一定能进入作答
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          if (!root || state.phase !== "checkout") return;
          if (typeof Sound !== "undefined") Sound.play("orderReady");
          later(openAsk, 760);
        };
        speakItemName(product, name, finish);
        later(finish, 3000);
      } else {
        speakItemName(product, name);
      }
      return;
    }

    // 点错商品不读名称（干扰项没有预载语音，名称会被下一句「这个我不用哦」截停，
    // 实际听不到），只播音效与提示
    state.wrongPicked = true;
    state.streak = 0;
    btn.classList.remove("is-wrong", "is-hint");
    // 只用 is-wrong 切颜色（transition 已在 CSS 中禁掉），
    // 抖动动画用 Web Animations API 直接播，动画结束自然归位 transform，
    // 完全避开 CSS animation 与 transition 的状态回退冲突
    btn.classList.add("is-wrong");
    if (btn.animate) {
      btn.animate(
        [
          { transform: "translateX(0)" },
          { transform: "translateX(-6px)", offset: 0.18 },
          { transform: "translateX(5px)", offset: 0.36 },
          { transform: "translateX(-4px)", offset: 0.54 },
          { transform: "translateX(3px)", offset: 0.72 },
          { transform: "translateX(0)" },
        ],
        { duration: 450, easing: "ease" }
      );
    }
    later(() => btn && btn.classList.remove("is-wrong"), 520);
    if (typeof Sound !== "undefined") Sound.play("wrong");
    playClip("wrongPick", "这个我不用哦。");
    setHint("这个不是顾客要的，再找找看");
  }

  function allPicked() {
    return state.order.every((item) => state.picked.has(item.product.name));
  }

  // ---------- 帮帮我：找商品 / 算总价 ----------
  async function helpPick() {
    if (!root || state.phase !== "shop" || state.helpBusy) return;
    const missing = state.order.filter((item) => !state.picked.has(item.product.name));
    if (!missing.length) return;
    state.helpUsed = true;
    state.helpBusy = true;
    const my = ++runId;
    if (helpBtn) helpBtn.disabled = true;
    try {
      if (typeof Sound !== "undefined") Sound.play("help");
      playClip("helpPick", "我帮你找一找。");
      setHint("看仔细啦，我帮你找一找…");
      for (const item of missing) {
        if (my !== runId || !root) return;
        const btn = shelfButton(item.product.name);
        if (!btn) continue;
        btn.classList.add("is-hint");
        setHint(`找一找${item.product.name}`);
        // 等名称语音播完再读下一件（语音回调不触发时 2.5 秒兜底），
        // 避免固定 1 秒间隔把 1.4~1.7s 的商品名截断
        await Promise.race([
          new Promise((resolve) => speakProductName(item.product.name, resolve)),
          wait(2500),
        ]);
        await wait(180);
        btn.classList.remove("is-hint");
        await wait(120);
      }
      if (my !== runId) return;
      // 演示结束后把所有还没拿的商品一直圈出来，孩子可以照着拿
      const stillMissing = missing.filter((item) => !state.picked.has(item.product.name));
      stillMissing.forEach((item) => {
        const btn = shelfButton(item.product.name);
        if (btn) btn.classList.add("is-hint");
      });
      setHint(
        stillMissing.length ? "这些就是顾客要的商品，拿给顾客吧" : "找到啦，把商品拿给顾客吧"
      );
    } finally {
      if (my === runId) {
        state.helpBusy = false;
        if (helpBtn) helpBtn.disabled = false;
      }
    }
  }

  async function helpCount() {
    if (!root || state.phase !== "ask" || state.helpBusy) return;
    state.helpUsed = true;
    state.helpBusy = true;
    const my = ++runId;
    if (helpBtn) helpBtn.disabled = true;
    if (optionsEl) {
      optionsEl.querySelectorAll(".market-option").forEach((btn) => {
        btn.disabled = true;
      });
    }
    withBubbleResize(() => {
      if (sumEl) {
        sumEl.classList.remove("hidden");
        sumEl.innerHTML = "";
      }
    });
    try {
      if (typeof Sound !== "undefined") Sound.play("help");
      await playClipAndWait("helpCount", "我们一起来算一算。", 4000);
      state.order.forEach((item, index) => {
        if (my !== runId || !root) return;
        const row = receiptRow(item.product.name);
        if (row) row.classList.add("is-counted");
        const terms = state.order.slice(0, index + 1).map((entry) => entry.price);
        const acc = terms.reduce((sum, value) => sum + value, 0);
        const last = index === state.order.length - 1;
        if (sumEl) {
          sumEl.innerHTML = `${terms.join(" + ")}${
            last ? ` = <b>${acc} ${UNIT}</b>` : ` = ${acc} ${UNIT}`
          }`;
        }
      });
      await wait(700);
    } finally {
      if (my === runId) {
        state.helpBusy = false;
        if (helpBtn) helpBtn.disabled = false;
        if (optionsEl) {
          optionsEl.querySelectorAll(".market-option").forEach((btn) => {
            if (!btn.classList.contains("is-wrong")) btn.disabled = false;
          });
        }
      }
    }
  }

  function onHelpClick() {
    if (state.helpBusy) return;
    if (state.phase === "shop") {
      helpPick();
    } else if (state.phase === "ask") {
      helpCount();
    }
  }

  function cancelHelp() {
    runId += 1;
    state.helpBusy = false;
    if (helpBtn) helpBtn.disabled = false;
    if (optionsEl) {
      optionsEl.querySelectorAll(".market-option").forEach((btn) => {
        if (!btn.classList.contains("is-wrong")) btn.disabled = false;
      });
    }
  }

  // ---------- 答对收尾 ----------
  // 答对夸奖语：praise1~praise6.mp3 每次随机播一条，音频缺失时系统语音也随机念一条
  const PRAISES = [
    "太棒了，你是最棒的小小售货员！",
    "你真细心，把顾客要买的东西都挑对啦！",
    "好厉害呀，小超市被你经营得越来越棒！",
    "真能干，帮顾客把东西都买齐啦！",
    "太了不起了，你算账又快又准！",
    "为你鼓掌，今天的生意特别红火！",
  ];

  function playPraise() {
    const i = Math.floor(Math.random() * PRAISES.length);
    playClip(`praise${i + 1}`, PRAISES[i]);
  }

  function onSuccess() {
    if (state.phase === "done") return;
    state.phase = "done";
    runId += 1; // 让仍在进行的求助高亮/累加立刻停下
    state.helpBusy = false;
    hideHelp();
    if (typeof Sound !== "undefined") Sound.play("correct");
    state.streak += 1;
    playPraise();
    setHint("太棒啦，算对啦！", true);
    // 收入本轮硬币：总价多少飞多少枚，全部到达后统一累加并跳动显示
    if (!coinsFlyBusy && state.total > 0) {
      coinsFlyBusy = true;
      flyCoins(state.total);
    }
    if (sceneEl) {
      sceneEl.classList.add("is-celebrate");
      later(() => sceneEl && sceneEl.classList.remove("is-celebrate"), 1700);
    }
    // 气泡（连同伴随的选项卡）先保持原样，接着由离场流程整块缩向头像中心，
    // 因此这里不关闭选项卡/算一算面板，避免气泡高度骤降后位置跳动
    later(startRound, 800);
  }

  // ---------- 难度 ----------
  function setMode(mode) {
    if (mode !== "basic" && mode !== "advanced" && mode !== "expert") return;
    if (state.mode === mode) return;
    state.mode = mode;
    if (typeof Storage !== "undefined" && typeof Storage.setMarketMode === "function") {
      Storage.setMarketMode(mode);
    }
    syncModeButtons();
    if (typeof Speaker !== "undefined") Speaker.stop();
    if (state.phase === "intro" || state.phase === "shop" || state.phase === "checkout" || state.phase === "ask") {
      startRound();
    }
  }

  // ---------- 欢迎语与资源预载 ----------
  // 进入活动时进度条只预载活动语音与欢迎语；商品名称语音（礼物表 gifts/<名称>.mp3）
  // 不在这里载——只有顾客要买的商品才需要朗读（干扰项点了只会提示答错），
  // 等顾客进门、订单确定后再按礼物袋同款策略逐个预取订单商品语音。
  function preloadResources() {
    if (state.audioPrimed) return Promise.resolve();
    state.audioPrimed = true;
    const h = host;
    const urls = Array.from(state.audioSet).map(clipUrl).filter(Boolean);
    if (typeof Speaker !== "undefined") {
      if (typeof Speaker.marketWelcomeFile === "function") {
        const welcome = Speaker.marketWelcomeFile((h && h.name) || "");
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
    if (hasLoading) h.showLoading("准备小超市…");
    const done = () => {
      if (h && typeof h.hideLoading === "function") h.hideLoading();
    };
    return Resource.preload(urls, hasLoading ? h.updateLoading : undefined).then(done, done);
  }

  // 订单商品语音逐个预取（礼物袋 prefetchGiftAudios 同款策略）：每 120ms 入队一个，
  // 返回 stop 函数可随时中止；已缓存（blob 就绪）的自动跳过，重复调用不重复下载。
  // 顾客入场动画约有 4 秒 + 孩子点顾客的缓冲，足够把订单内几个商品语音拉完；
  // 万一没下完，Resource.resolveSrc 会在等 600ms 后直接播原始地址兜底。
  let orderAudioPrefetchStop = null;
  function stopOrderAudioPrefetch() {
    if (orderAudioPrefetchStop) {
      orderAudioPrefetchStop();
      orderAudioPrefetchStop = null;
    }
  }
  function prefetchOrderAudios() {
    stopOrderAudioPrefetch();
    if (typeof Resource === "undefined") return;
    const urls = state.order
      .map((item) => productAudioUrl(item.product.name))
      .filter((u) => u && !Resource.getBlobUrl(u));
    if (!urls.length) return;
    let i = 0;
    let timer = 0;
    let stopped = false;
    const next = () => {
      if (stopped || i >= urls.length) return;
      Resource.preload([urls[i++]]);
      timer = setTimeout(next, 120);
    };
    next();
    orderAudioPrefetchStop = () => {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
        timer = 0;
      }
    };
  }

  function playEntry(onDone) {
    if (state.entryActivated) {
      if (onDone) onDone();
      return;
    }
    state.entryActivated = true;
    if (
      host &&
      host.deferAudio &&
      typeof Speaker !== "undefined" &&
      typeof Speaker.playWelcomeBack === "function"
    ) {
      Speaker.playWelcomeBack(host.name || "", onDone);
      return;
    }
    const played =
      typeof Speaker !== "undefined" &&
      typeof Speaker.playMarketWelcome === "function" &&
      Speaker.playMarketWelcome((host && host.name) || "", onDone);
    if (!played && typeof Speaker !== "undefined") {
      const who = host && host.name ? host.name + "，" : "小朋友，";
      Speaker.speak(who + "超市开业了，努力工作哟~", { onDone });
    } else if (!played && onDone) {
      onDone();
    }
  }

  // ---------- 挂载 / 卸载 ----------
  function mount(container, hostApi) {
    host = hostApi || {};
    state.phase = "intro";
    state.customer = null;
    state.order = [];
    state.stock = [];
    state.picked = new Set();
    state.total = 0;
    state.streak = 0;
    state.helpUsed = false;
    state.wrongPicked = false;
    state.helpBusy = false;
    state.roundStarted = false;
    state.orderViewed = false;
    state.layout = { cols: 4, rows: 2, slots: 8, cardSize: 90, gap: 8 };
    state.audioSet = new Set(window.MARKET_AUDIO || []);
    state.audioPrimed = false;
    state.entryActivated = false;
    runId = 0;
    clearTimers();
    bubbleResizeTimer = 0;
    bubbleResizing = false;
    lastShownCustomerId = "";
    state.mode =
      typeof Storage !== "undefined" && typeof Storage.marketMode === "function"
        ? Storage.marketMode()
        : "basic";

    container.innerHTML = `
      <div class="market-stage">
        <header class="market-topbar">
          <div class="market-topbar-row">
            <button type="button" class="market-back">返回</button>
            <div class="market-mode" role="group" aria-label="选择难度">
              <button type="button" data-mode="basic" class="active">入门</button>
              <button type="button" data-mode="advanced">进阶</button>
              <button type="button" data-mode="expert">高手</button>
            </div>
          </div>
        </header>
        <main class="market-main">
          <div class="market-sidewalk" aria-hidden="true"><span class="market-store-front">🏪</span></div>
          <section class="market-scene">
            <div class="market-awning" aria-hidden="true"></div>
            <div class="market-wall-goods" aria-hidden="true">
              <span>🍎</span><span>🍌</span><span>🍊</span><span>🍇</span>
              <span>🍞</span><span>🥛</span><span>🥕</span><span>🥬</span>
              <span>🥦</span><span>🌽</span><span>🍅</span><span>🥒</span>
              <span>🥔</span><span>🍆</span><span>🍄</span><span>🥜</span>
              <span>🧸</span><span>🎈</span><span>🚗</span><span>🧩</span>
              <span>⚽</span><span>🍪</span><span>🍭</span><span>🍫</span>
            </div>
            <div class="market-customer is-waiting">
              <div class="market-avatar" aria-hidden="true"></div>
              <div class="market-customer-name"></div>
            </div>
            <div class="market-till" title="收银">
              <span class="market-till-icon" aria-hidden="true">🪙</span>
              <span class="market-till-value">0</span>
            </div>
            <button type="button" class="market-help hidden" aria-label="帮帮我">💡 帮帮我</button>
          </section>
          <section class="market-counter-wrap">
            <div class="market-counter">
              <div class="market-shelf is-locked" style="--cols:4"></div>
            </div>
            <div class="market-tipbar">
              <p class="market-hint" aria-live="polite"></p>
            </div>
          </section>
        </main>
        <div class="market-bubble" role="status">
          <p class="market-bubble-title">我要买这些</p>
          <ul class="market-order"></ul>
          <div class="market-ask hidden" role="group" aria-label="选择总价" aria-hidden="true">
            <div class="market-receipt"></div>
            <p class="market-ask-title">一共多少钱？</p>
            <div class="market-options"></div>
            <div class="market-sum hidden" role="status" aria-live="polite"></div>
          </div>
        </div>
        <div class="market-fly-layer" aria-hidden="true"></div>
      </div>`;

    root = container.firstElementChild;
    sceneEl = root.querySelector(".market-scene");
    sidewalkEl = root.querySelector(".market-sidewalk");
    customerEl = root.querySelector(".market-customer");
    avatarEl = root.querySelector(".market-avatar");
    bubbleEl = root.querySelector(".market-bubble");
    customerNameEl = root.querySelector(".market-customer-name");
    orderEl = root.querySelector(".market-order");
    shelfEl = root.querySelector(".market-shelf");
    hintEl = root.querySelector(".market-hint");
    helpBtn = root.querySelector(".market-help");
    askEl = root.querySelector(".market-ask");
    receiptEl = root.querySelector(".market-receipt");
    optionsEl = root.querySelector(".market-options");
    sumEl = root.querySelector(".market-sum");
    flyLayerEl = root.querySelector(".market-fly-layer");
    tillEl = root.querySelector(".market-till");
    coinsEl = root.querySelector(".market-till-value");

    syncModeButtons();
    // 气泡内容（订单卡片、选项卡、算一算面板）变化会改变高度，
    // 尺寸一变就重新贴到头像上方，避免气泡底部脱离开头像
    if (typeof ResizeObserver === "function" && bubbleEl) {
      bubbleObserver = new ResizeObserver(() => {
        // 高度过渡期间由 withBubbleResize 自己控制位置，避免每帧重复定位打架
        if (isOrderVisible() && !bubbleResizing) positionBubble();
      });
      bubbleObserver.observe(bubbleEl);
    }
    // 进入即把柜台陈列好：先随机摆一批商品占位，顾客到店后再按订单刷新
    renderPreviewStock();
    // 营收硬币每次进入超市都从零开始
    coins = 0;
    coinsFlyBusy = false;
    refreshCoinsDisplay();
    setHint("小超市开门啦，等第一位顾客光临…");

    root.querySelector(".market-back").addEventListener("click", () => {
      if (host && typeof host.back === "function") host.back();
    });
    root.querySelectorAll(".market-mode button").forEach((btn) => {
      btn.addEventListener("click", () => setMode(btn.dataset.mode));
    });
    shelfEl.addEventListener("click", onShelfClick);
    avatarEl.addEventListener("click", onAvatarClick);
    customerNameEl.addEventListener("click", onAvatarClick);
    orderEl.addEventListener("click", (event) => {
      const row = event.target.closest(".market-order-item");
      if (!row) return;
      const item = state.order.find((entry) => entry.product.name === row.dataset.name);
      if (!item) return;
      // 已选商品点击：图标播放「变大 → 晃一晃 → 恢复」强调动画（参考礼物橱窗）
      if (state.picked.has(item.product.name)) {
        const icon = row.querySelector(".market-order-icon");
        if (icon) {
          icon.classList.remove("is-emph");
          void icon.offsetWidth;
          icon.classList.add("is-emph");
        }
      } else {
        // 未选商品点击：整卡「放大 → 恢复」反馈
        row.classList.remove("is-pulse");
        void row.offsetWidth;
        row.classList.add("is-pulse");
      }
      speakProductName(item.product.name);
    });
    optionsEl.addEventListener("click", (event) => {
      const btn = event.target.closest(".market-option");
      if (btn) chooseOption(btn);
    });
    helpBtn.addEventListener("click", onHelpClick);
    window.addEventListener("resize", scheduleRelayout);
    window.addEventListener("orientationchange", scheduleRelayout);

    preloadResources().then(() => {
      if (!root || !host) return;
      if (host.deferAudio) {
        startRound();
        return;
      }
      const begin = () => {
        if (!root || !host || state.roundStarted) return;
        startRound();
      };
      playEntry(begin);
      // 欢迎语音缺失或回调不触发时，最多等 3.2 秒也要把顾客请进来
      later(begin, 3200);
    });
  }

  function unmount() {
    runId += 1;
    clearTimers();
    if (bubbleObserver) {
      bubbleObserver.disconnect();
      bubbleObserver = null;
    }
    if (sidewalkAnimTimer) { clearTimeout(sidewalkAnimTimer); sidewalkAnimTimer = 0; }
    if (relayoutTimer) {
      clearTimeout(relayoutTimer);
      relayoutTimer = 0;
    }
    window.removeEventListener("resize", scheduleRelayout);
    window.removeEventListener("orientationchange", scheduleRelayout);
    // 退出活动时停掉订单商品语音的后台预取，避免下载阻塞宿主后续操作
    stopOrderAudioPrefetch();
    if (flyLayerEl) flyLayerEl.innerHTML = "";
    if (host && typeof host.hideLoading === "function") host.hideLoading();
    if (typeof Speaker !== "undefined") Speaker.stop();

    root = null;
    sceneEl = null;
    customerEl = null;
    avatarEl = null;
    bubbleEl = null;
    customerNameEl = null;
    orderEl = null;
    shelfEl = null;
    hintEl = null;
    helpBtn = null;
    askEl = null;
    receiptEl = null;
    optionsEl = null;
    sumEl = null;
    flyLayerEl = null;
    state.audioSet = new Set();
    state.audioPrimed = false;
    state.entryActivated = false;
    state.helpBusy = false;
    host = null;
  }

  (window.ActivityModules = window.ActivityModules || {}).market = {
    mount,
    unmount,
    // 恢复预览后由「欢迎回来」的点击触发，播放进入问候语
    activate: playEntry,
  };
})();
