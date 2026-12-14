// 数据持久化层：localStorage 读写封装（用户、进度、记录、练习设置、显示开关）
//
// 关键设计：
// - 多用户隔离：进度与记录按用户 id 分别存储；用户列表与"当前用户"全局共享
// - 条目唯一键：`汉字|拼音`，多音字的不同读音各自独立记录
// - 全部数据留在本机，不依赖网络；页面走 file:// 时也能正常读写
const Storage = {
  // ---------- localStorage 键 ----------
  USERS_KEY: "early-literacy-users", // [{ id, name }]
  CURRENT_KEY: "early-literacy-current", // 当前用户 id
  RESUME_KEY: "early-literacy-resume", // 意外退出前的页面与练习快照
  RESUME_ALIVE_KEY: "early-literacy-resume-alive", // 恢复有效期心跳（只存最近活跃时间戳）
  HISTORY_MAX: 50, // 每个用户只保留最近 50 组认字记录
  TRACE_HISTORY_MAX: 200, // 写字逐字记录较多，每个用户保留最近 200 条

  // 显示开关（默认开启，存 "0" 表示关闭）
  PREF_KEYS: {
    PINYIN: "early-literacy-pinyin", // 卡片拼音
    NOTE: "early-literacy-note", // 底部组词 + 注解提示（按钮名为「注解」）
    SHOWCHARS: "early-literacy-showchars", // 练习记录里的汉字
    TOOLS: "early-literacy-quiz-tools", // 练习页顶部按钮行是否展开
    CLICK: "early-literacy-click-sound", // 按钮音效（全局设置）
  },

  // 按小朋友隔离的显示开关：拼音、注解、顶部按钮行按当前用户分别保存
  // 其余开关（记录汉字、按钮音效）为全局设置；键值直接复用 PREF_KEYS，避免重复维护
  get USER_PREF_KEYS() {
    return [this.PREF_KEYS.PINYIN, this.PREF_KEYS.NOTE, this.PREF_KEYS.TOOLS];
  },

  // 界面字号（全局设置）：更小 / 小 / 标准 / 大 / 更大
  UI_FONT_KEY: "early-literacy-ui-font",
  UI_FONT_VALUES: ["xsmall", "small", "normal", "large", "xlarge"],

  // 练习设置（按小朋友独立保存，见 quizOptionsKey / quizCountKey / dailyNewLimitKey）
  OPTION_VALUES: [2, 3, 4, 6, 8, 9], // 每题候选字数可选值

  // ---------- 通用 JSON 读写 ----------
  // 解析失败时返回 fallback，避免脏数据让整个应用崩溃
  readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const value = JSON.parse(raw);
      return value == null ? fallback : value;
    } catch (e) {
      return fallback;
    }
  },

  writeJSON(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  },

  // ---------- 用户 ----------
  users() {
    return this.readJSON(this.USERS_KEY, []);
  },

  saveUsers(list) {
    this.writeJSON(this.USERS_KEY, list);
  },

  currentId() {
    return localStorage.getItem(this.CURRENT_KEY) || "";
  },

  setCurrent(id) {
    localStorage.setItem(this.CURRENT_KEY, id);
  },

  currentUser() {
    return this.users().find((u) => u.id === this.currentId()) || null;
  },

  addUser(name) {
    const user = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name,
    };
    this.saveUsers([...this.users(), user]);
    this.setCurrent(user.id); // 新建后自动切换为当前用户
    return user;
  },

  // 删除用户：连同其练习进度、记录与练习设置一起清除
  removeUser(id) {
    this.saveUsers(this.users().filter((u) => u.id !== id));
    localStorage.removeItem(this.progressKey(id));
    localStorage.removeItem(this.historyKey(id));
    localStorage.removeItem(this.quizOptionsKey(id));
    localStorage.removeItem(this.quizCountKey(id));
    localStorage.removeItem(this.dailyNewLimitKey(id));
    localStorage.removeItem(this.quizOrderKey(id));
    localStorage.removeItem(this.traceLevelKey(id));
    localStorage.removeItem(this.lastVolumeKey(id));
    localStorage.removeItem(this.learnModeKey(id));
    localStorage.removeItem(this.traceCountKey(id));
    localStorage.removeItem(this.traceHistoryKey(id));
    localStorage.removeItem(this.traceLimitKey(id));
    localStorage.removeItem(this.writingScopeKey(id));
    localStorage.removeItem(this.giftsKey(id));
    localStorage.removeItem(this.giftLogKey(id));
    localStorage.removeItem(this.scaleStarsKey(id));
    localStorage.removeItem(this.scaleModeKey(id));
    localStorage.removeItem(this.marketModeKey(id));
    // 拼音、注解开关也按小朋友保存，删除时一并清理
    this.USER_PREF_KEYS.forEach((k) => localStorage.removeItem(this.prefKey(k, id)));
    if (this.currentId() === id) localStorage.removeItem(this.CURRENT_KEY);
    const resume = this.resume();
    if (resume && resume.userId === id) this.clearResume();
  },

  // ---------- 页面与练习恢复 ----------
  // 只保存纯数据；读取失败或内容不是对象时按没有快照处理
  resume() {
    const data = this.readJSON(this.RESUME_KEY, null);
    return data && typeof data === "object" && !Array.isArray(data) ? data : null;
  },

  // 保存快照并刷新恢复有效期心跳；隐私模式或存储空间不足时不能影响正常使用，静默放弃
  saveResume(data) {
    try {
      this.writeJSON(this.RESUME_KEY, data);
      this.touchResume();
      return true;
    } catch (e) {
      return false;
    }
  },

  // 恢复有效期心跳：只更新时间戳，不重写整个快照
  // 空闲时每 30 秒调用一次，避免孩子长时间停留在一道题上导致恢复过期
  touchResume() {
    try {
      if (!localStorage.getItem(this.RESUME_KEY)) return false;
      this.writeJSON(this.RESUME_ALIVE_KEY, { at: Date.now() });
      return true;
    } catch (e) {
      return false;
    }
  },

  // 最近一次活跃时间；心跳缺失时返回 0，由调用方回退到快照时间
  resumeAliveAt() {
    const data = this.readJSON(this.RESUME_ALIVE_KEY, null);
    if (!data || typeof data !== "object") return 0;
    const at = Number(data.at);
    return Number.isFinite(at) && at > 0 ? at : 0;
  },

  clearResume() {
    try {
      localStorage.removeItem(this.RESUME_KEY);
      localStorage.removeItem(this.RESUME_ALIVE_KEY);
    } catch (e) {}
  },

  // ---------- 当前用户的存储键 ----------
  // 传入 id 可操作指定用户；不传时用当前用户
  progressKey(id) {
    return `early-literacy-progress:${id || this.currentId()}`;
  },

  historyKey(id) {
    return `early-literacy-history:${id || this.currentId()}`;
  },

  quizOptionsKey(id) {
    return `early-literacy-quiz-options:${id || this.currentId()}`;
  },

  quizCountKey(id) {
    return `early-literacy-quiz-count:${id || this.currentId()}`;
  },

  dailyNewLimitKey(id) {
    return `early-literacy-quiz-daily-new:${id || this.currentId()}`;
  },

  quizOrderKey(id) {
    return `early-literacy-quiz-order:${id || this.currentId()}`;
  },

  traceLevelKey(id) {
    return `early-literacy-trace-level:${id || this.currentId()}`;
  },

  lastVolumeKey(id) {
    return `early-literacy-last-volume:${id || this.currentId()}`;
  },

  learnModeKey(id) {
    return `early-literacy-learn-mode:${id || this.currentId()}`;
  },

  clockPhaseKey(id) {
    return `early-literacy-clock-phase:${id || this.currentId()}`;
  },

  clockModeKey(id) {
    return `early-literacy-clock-mode:${id || this.currentId()}`;
  },

  clockStarsKey(id) {
    return `early-literacy-clock-stars:${id || this.currentId()}`;
  },

  scaleStarsKey(id) {
    return `early-literacy-scale-stars:${id || this.currentId()}`;
  },

  scaleModeKey(id) {
    return `early-literacy-scale-mode:${id || this.currentId()}`;
  },

  marketModeKey(id) {
    return `early-literacy-market-mode:${id || this.currentId()}`;
  },

  traceCountKey(id) {
    return `early-literacy-trace-count:${id || this.currentId()}`;
  },

  traceHistoryKey(id) {
    return `early-literacy-trace-history:${id || this.currentId()}`;
  },

  traceLimitKey(id) {
    return `early-literacy-trace-limit:${id || this.currentId()}`;
  },

  writingScopeKey(id) {
    return `early-literacy-writing-scope:${id || this.currentId()}`;
  },

  giftsKey(id) {
    return `early-literacy-gifts:${id || this.currentId()}`;
  },

  // ---------- 礼物橱窗（按小朋友独立保存） ----------
  // 数据结构：[{ id, name, fresh }]
  //   id    每件礼物实例的唯一标识（同名礼物是两件独立物品，可分别排序/删除）
  //   name  与 data/gifts.js 清单对应的礼物名
  //   fresh 新获得标记：true 时橱窗卡片带边框闪烁，首次展示后立即清除
  gifts(id) {
    const raw = this.readJSON(this.giftsKey(id), []);
    return Array.isArray(raw) ? raw : [];
  },

  _giftItem(name, fresh) {
    return {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name,
      fresh: !!fresh,
    };
  },

  addGifts(names, id) {
    const arr = this.gifts(id);
    // 新礼物放在最前面（橱窗从第一件开始摆放），装不下的旧礼物会按顺序进入收纳盒
    const added = (names || []).map((name) => this._giftItem(name, true));
    this.writeJSON(this.giftsKey(id), added.concat(arr));
  },

  // 整体保存顺序（拖拽排序后用）
  saveGifts(arr, id) {
    this.writeJSON(this.giftsKey(id), Array.isArray(arr) ? arr : []);
  },

  // 删除某一件礼物（拖进垃圾篓）
  removeGiftItem(giftId, id) {
    const arr = this.gifts(id).filter((g) => g.id !== giftId);
    this.writeJSON(this.giftsKey(id), arr);
  },

  // 清除某件礼物的「新」标记（首次展示后边框闪烁不再出现）
  markGiftSeen(giftId, id) {
    const arr = this.gifts(id);
    const item = arr.find((g) => g.id === giftId);
    if (item && item.fresh) {
      item.fresh = false;
      this.writeJSON(this.giftsKey(id), arr);
    }
  },

  // ---------- 礼物领取日志（按小朋友独立保存） ----------
  // 记录每次领取时的星星数和时间戳，用于展柜的"列表模式"展示
  // 数据结构：[{ name, stars, time }]，按时间升序
  giftLogKey(id) {
    return `early-literacy-gift-log:${id || this.currentId()}`;
  },

  giftLog(id) {
    const data = this.readJSON(this.giftLogKey(id), []);
    return Array.isArray(data) ? data : [];
  },

  // 追加一组领取记录：names 是礼物名数组，stars 是本组星星数
  addGiftLog(names, stars, id) {
    const list = this.giftLog(id);
    const now = Date.now();
    (names || []).forEach((name) => {
      list.push({ name, stars: stars || 0, time: now });
    });
    // 限制最多 500 条（约每天 2 组可用一年半）
    const trimmed = list.slice(-500);
    this.writeJSON(this.giftLogKey(id), trimmed);
  },

  // ---------- 最近选中的册（按小朋友独立保存） ----------
  // 选册页把它排到列表第一项并用不同配色区分
  lastVolume(id) {
    return localStorage.getItem(this.lastVolumeKey(id)) || "";
  },

  setLastVolume(volumeId, id) {
    localStorage.setItem(this.lastVolumeKey(id), String(volumeId));
  },

  // ---------- 学习模式（认字 / 写字，按小朋友独立保存） ----------
  learnMode(id) {
    return localStorage.getItem(this.learnModeKey(id)) === "write" ? "write" : "read";
  },

  setLearnMode(v, id) {
    const mode = v === "write" ? "write" : "read";
    localStorage.setItem(this.learnModeKey(id), mode);
    return mode;
  },

  // ---------- 认识时钟：记住「学习|练习」与难度 ----------
  clockPhase(id) {
    return localStorage.getItem(this.clockPhaseKey(id)) === "practice" ? "practice" : "learn";
  },

  setClockPhase(v, id) {
    const phase = v === "practice" ? "practice" : "learn";
    localStorage.setItem(this.clockPhaseKey(id), phase);
    return phase;
  },

  clockMode(id) {
    const v = localStorage.getItem(this.clockModeKey(id));
    return v === "advanced" || v === "expert" ? v : "basic";
  },

  setClockMode(v, id) {
    const mode = v === "advanced" || v === "expert" ? v : "basic";
    localStorage.setItem(this.clockModeKey(id), mode);
    return mode;
  },

  // 练习中已得的宝石数量（0–5），用于退出/恢复后接着计数
  clockStars(id) {
    const n = parseInt(localStorage.getItem(this.clockStarsKey(id)), 10);
    return Number.isFinite(n) ? Math.max(0, Math.min(5, n)) : 0;
  },

  setClockStars(v, id) {
    const n = Math.max(0, Math.min(5, Number(v) || 0));
    localStorage.setItem(this.clockStarsKey(id), String(n));
    return n;
  },

  // 认识天平：没求助且一次答对才得的钻石数量（0–5），集满 5 颗换神秘礼物
  scaleStars(id) {
    const n = parseInt(localStorage.getItem(this.scaleStarsKey(id)), 10);
    return Number.isFinite(n) ? Math.max(0, Math.min(5, n)) : 0;
  },

  setScaleStars(v, id) {
    const n = Math.max(0, Math.min(5, Number(v) || 0));
    localStorage.setItem(this.scaleStarsKey(id), String(n));
    return n;
  },

  // 认识天平：当前难度（入门 basic / 进阶 advanced / 高手 expert）
  scaleMode(id) {
    const v = localStorage.getItem(this.scaleModeKey(id));
    return v === "advanced" || v === "expert" ? v : "basic";
  },

  setScaleMode(v, id) {
    const mode = v === "advanced" || v === "expert" ? v : "basic";
    localStorage.setItem(this.scaleModeKey(id), mode);
    return mode;
  },

  // 我的小超市：当前难度（入门 basic / 进阶 advanced / 高手 expert）
  marketMode(id) {
    const v = localStorage.getItem(this.marketModeKey(id));
    return v === "advanced" || v === "expert" ? v : "basic";
  },

  setMarketMode(v, id) {
    const mode = v === "advanced" || v === "expert" ? v : "basic";
    localStorage.setItem(this.marketModeKey(id), mode);
    return mode;
  },

  // ---------- 临摹次数（按汉字记录，按小朋友独立保存） ----------
  // 数据结构：{ "汉字": 次数 }；临摹的是字形，多音字只记一次
  traceCounts(id) {
    const raw = this.readJSON(this.traceCountKey(id), {});
    return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  },

  addTraceCount(char, id) {
    if (!char) return 0;
    const data = this.traceCounts(id);
    const n = (Number.isInteger(data[char]) ? data[char] : 0) + 1;
    data[char] = n;
    this.writeJSON(this.traceCountKey(id), data);
    return n;
  },

  clearTraceCounts(id) {
    localStorage.removeItem(this.traceCountKey(id));
  },

  // ---------- 写字记录（每完整临摹一个字一遍记一条） ----------
  // 数据结构：[{ char, volume, count, date }]；count 是完成后该字的累计次数
  loadTraceHistory(id) {
    return this.readJSON(this.traceHistoryKey(id), []);
  },

  addTraceHistory(record, id) {
    const list = this.loadTraceHistory(id);
    list.push({ ...record, date: Date.now() });
    this.writeJSON(this.traceHistoryKey(id), list.slice(-this.TRACE_HISTORY_MAX));
  },

  clearTraceHistory(id) {
    localStorage.removeItem(this.traceHistoryKey(id));
  },

  // 推荐换字阈值：1 ~ 50；未设置时默认 10
  traceLimit(id) {
    const raw = localStorage.getItem(this.traceLimitKey(id));
    if (raw == null) return 10;
    const v = parseInt(raw, 10);
    if (!(v >= 1 && v <= 50)) {
      throw new Error(`写字设置（换字阈值）值非法：${raw}`);
    }
    return v;
  },

  setTraceLimit(v, id) {
    const n = Math.max(1, Math.min(50, parseInt(v, 10) || 10));
    localStorage.setItem(this.traceLimitKey(id), String(n));
    return n;
  },

  // 写字页展现范围：all（全部字，默认）/ write（只展现要求书写的字）
  writingScope(id) {
    return localStorage.getItem(this.writingScopeKey(id)) === "write" ? "write" : "all";
  },

  setWritingScope(v, id) {
    const scope = v === "write" ? "write" : "all";
    localStorage.setItem(this.writingScopeKey(id), scope);
    return scope;
  },

  // ---------- 学习进度 ----------
  // 数据结构：{ "汉字|拼音": { level, correct, wrong, lastReview, nextReview, firstLearned } }
  // firstLearned 是第一次学习时间，用于统计每日生字数量；旧数据没有该字段时不参与统计
  loadAll() {
    return this.readJSON(this.progressKey(), {});
  },

  saveAll(data) {
    this.writeJSON(this.progressKey(), data);
  },

  // 记录一次作答，按遗忘曲线更新记忆等级与下次复习时间
  // 答对：等级 +1；答错：等级归零（调度间隔见 memory.js）
  recordAnswer(key, isCorrect) {
    const data = this.loadAll();
    const now = Date.now();
    const r = data[key] || {
      level: 0,
      correct: 0,
      wrong: 0,
      lastReview: 0,
      nextReview: 0,
      firstLearned: now, // 首次学习即视为当天的生字
    };
    if (isCorrect) {
      r.correct += 1;
      r.level = Math.min(r.level + 1, Memory.MAX_LEVEL);
    } else {
      r.wrong += 1;
      r.level = 0;
    }
    r.lastReview = now;
    r.nextReview = now + Memory.INTERVALS[r.level];
    data[key] = r;
    this.saveAll(data);
  },

  // 本地当天 0 点的毫秒时间戳（每日生字上限按本地自然日重置）
  todayStart() {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  },

  // 今天第一次学习的汉字集合（同一汉字的不同读音只算一个字）
  todayLearnedChars(progress) {
    const data = progress || this.loadAll();
    const start = this.todayStart();
    const chars = new Set();
    Object.keys(data).forEach((k) => {
      const r = data[k];
      if (r && r.firstLearned >= start) chars.add(k.split("|")[0]);
    });
    return chars;
  },

  // 某一册的统计：总条目数 / 已学 / 到期待复习（用于选册页）
  statsFor(entries) {
    const data = this.loadAll();
    const now = Date.now();
    let learned = 0;
    let due = 0;
    (entries || []).forEach((e) => {
      const r = data[`${e.char}|${e.pinyin}`];
      if (!r) return;
      learned += 1;
      if (r.nextReview <= now) due += 1;
    });
    return { total: (entries || []).length, learned, due };
  },

  // ---------- 练习记录 ----------
  loadHistory() {
    return this.readJSON(this.historyKey(), []);
  },

  // 一组练习结束时调用：{ stars, total, correct, chars, volume }
  // chars 内每条为 { c, pinyin, words, note, ok }
  // 超出 HISTORY_MAX 时丢弃最旧的记录
  addHistory(record) {
    const list = this.loadHistory();
    list.push({ ...record, date: Date.now() });
    this.writeJSON(this.historyKey(), list.slice(-this.HISTORY_MAX));
  },

  // 记录页按模式清理，避免清除认字数据时误删写字数据，反之亦然
  clearReadData() {
    localStorage.removeItem(this.progressKey());
    localStorage.removeItem(this.historyKey());
  },

  clearTraceData() {
    this.clearTraceCounts();
    this.clearTraceHistory();
  },

  // 全量学习数据重置：认字与写字一并清空，不影响礼物和设置
  clearUserData() {
    this.clearReadData();
    this.clearTraceData();
  },

  // ---------- 显示开关（拼音 / 注解 / 记录汉字） ----------
  // 未设置过或值为 "1" 时视为开启
  // 拼音、注解按小朋友隔离；记录汉字为全局设置
  prefKey(key, id) {
    if (!this.USER_PREF_KEYS.includes(key)) return key;
    const uid = id || this.currentId();
    return uid ? `${key}:${uid}` : key;
  },

  pref(key, id) {
    return localStorage.getItem(this.prefKey(key, id)) !== "0";
  },

  setPref(key, on, id) {
    localStorage.setItem(this.prefKey(key, id), on ? "1" : "0");
  },

  // ---------- 界面字号（全局设置） ----------
  // 返回 small / normal / large；未设置过或值非法时按 normal 处理
  uiFont() {
    const raw = localStorage.getItem(this.UI_FONT_KEY);
    return this.UI_FONT_VALUES.includes(raw) ? raw : "normal";
  },

  setUiFont(v) {
    const val = this.UI_FONT_VALUES.includes(v) ? v : "normal";
    localStorage.setItem(this.UI_FONT_KEY, val);
    return val;
  },

  // ---------- 练习设置（按小朋友独立保存） ----------
  // 每题候选字数：只支持 2 / 3 / 4 / 6 / 8 / 9；未设置时默认 4，值非法时直接报错
  quizOptions(id) {
    const raw = localStorage.getItem(this.quizOptionsKey(id));
    if (raw == null) return 4;
    const v = parseInt(raw, 10);
    if (!this.OPTION_VALUES.includes(v)) {
      throw new Error(`练习设置（候选字数）值非法：${raw}`);
    }
    return v;
  },

  setQuizOptions(v, id) {
    const n = this.OPTION_VALUES.includes(Number(v)) ? Number(v) : 4;
    localStorage.setItem(this.quizOptionsKey(id), String(n));
    return n;
  },

  // 每组题数：5 ~ 20；未设置时默认 10，值非法时直接报错
  quizCount(id) {
    const raw = localStorage.getItem(this.quizCountKey(id));
    if (raw == null) return 10;
    const v = parseInt(raw, 10);
    if (!(v >= 5 && v <= 20)) {
      throw new Error(`练习设置（每组题数）值非法：${raw}`);
    }
    return v;
  },

  setQuizCount(v, id) {
    const n = Math.max(5, Math.min(20, parseInt(v, 10) || 10));
    localStorage.setItem(this.quizCountKey(id), String(n));
    return n;
  },

  // 每日生字上限：1 ~ 50；未设置时默认 30，值非法时直接报错
  dailyNewLimit(id) {
    const raw = localStorage.getItem(this.dailyNewLimitKey(id));
    if (raw == null) return 30;
    const v = parseInt(raw, 10);
    if (!(v >= 1 && v <= 50)) {
      throw new Error(`练习设置（每日生字上限）值非法：${raw}`);
    }
    return v;
  },

  setDailyNewLimit(v, id) {
    const n = Math.max(1, Math.min(50, parseInt(v, 10) || 30));
    localStorage.setItem(this.dailyNewLimitKey(id), String(n));
    return n;
  },

  // 出题优先顺序：review（复习优先，默认）/ new（生字优先）
  quizOrder(id) {
    const raw = localStorage.getItem(this.quizOrderKey(id));
    if (raw == null) return "review";
    if (raw !== "review" && raw !== "new") {
      throw new Error(`练习设置（优先顺序）值非法：${raw}`);
    }
    return raw;
  },

  setQuizOrder(v, id) {
    const order = v === "new" ? "new" : "review";
    localStorage.setItem(this.quizOrderKey(id), order);
    return order;
  },

  // 临摹判定松紧：loose（宽松，默认）/ normal（标准）/ strict（严格）
  TRACE_LEVELS: ["loose", "normal", "strict"],

  traceLevel(id) {
    const raw = localStorage.getItem(this.traceLevelKey(id));
    if (raw == null) return "loose";
    if (!this.TRACE_LEVELS.includes(raw)) {
      throw new Error(`临摹设置（判定松紧）值非法：${raw}`);
    }
    return raw;
  },

  setTraceLevel(v, id) {
    const level = this.TRACE_LEVELS.includes(v) ? v : "loose";
    localStorage.setItem(this.traceLevelKey(id), level);
    return level;
  },

  // ---------- 数据导入 / 导出 ----------
  // 备份文件结构：{ format, version, exportedAt, user, data }
  // data 内含该小朋友的全部本地数据：学习进度、练习记录、礼物、设置与显示开关
  EXPORT_FORMAT: "early-literacy-backup",
  EXPORT_VERSION: 3,

  exportUserData(id) {
    const uid = id || this.currentId();
    const user = this.users().find((u) => u.id === uid) || null;
    // 设置项遇到历史脏数据时会抛错，导出时退回默认值，保证备份文件始终可用
    const safeRead = (fn, fallback) => {
      try {
        return fn();
      } catch (e) {
        return fallback;
      }
    };
    return {
      format: this.EXPORT_FORMAT,
      version: this.EXPORT_VERSION,
      exportedAt: Date.now(),
      user: { id: uid, name: user ? user.name : "" },
      data: {
        progress: this.readJSON(this.progressKey(uid), {}),
        history: this.readJSON(this.historyKey(uid), []),
        gifts: this.gifts(uid),
        giftLog: this.giftLog(uid),
        quizOptions: safeRead(() => this.quizOptions(uid), 4),
        quizCount: safeRead(() => this.quizCount(uid), 10),
        dailyNewLimit: safeRead(() => this.dailyNewLimit(uid), 30),
        quizOrder: safeRead(() => this.quizOrder(uid), "review"),
        traceLevel: safeRead(() => this.traceLevel(uid), "loose"),
        learnMode: this.learnMode(uid),
        traceCounts: this.traceCounts(uid),
        traceHistory: this.loadTraceHistory(uid),
        traceLimit: safeRead(() => this.traceLimit(uid), 10),
        writingScope: this.writingScope(uid),
        lastVolume: this.lastVolume(uid),
        prefs: {
          pinyin: this.pref(this.PREF_KEYS.PINYIN, uid),
          note: this.pref(this.PREF_KEYS.NOTE, uid),
          tools: this.pref(this.PREF_KEYS.TOOLS, uid),
        },
      },
    };
  },

  // 校验备份文件内容，合法时返回 data，非法时抛出带中文原因的 Error
  // 覆盖导入后会写入的所有字段，避免脏数据破坏应用
  validateUserData(raw) {
    const fail = (msg) => {
      throw new Error(msg);
    };
    const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
    const isNum = (v) => typeof v === "number" && Number.isFinite(v);
    const isNonNegNum = (v) => isNum(v) && v >= 0;
    const isNonNegInt = (v) => Number.isInteger(v) && v >= 0;

    if (!isObj(raw)) fail("文件内容不是有效的备份数据。");
    if (raw.format !== this.EXPORT_FORMAT) fail("这不是本应用导出的备份文件。");
    if (!Number.isInteger(raw.version) || raw.version < 1 || raw.version > this.EXPORT_VERSION) {
      fail("备份文件版本不支持，请升级应用后重试。");
    }
    const d = raw.data;
    if (!isObj(d)) fail("备份文件缺少 data 数据。");

    // 学习进度：{ "汉字|拼音": { level, correct, wrong, lastReview, nextReview, firstLearned? } }
    if (!isObj(d.progress)) fail("学习进度格式不正确。");
    Object.keys(d.progress).forEach((key) => {
      const r = d.progress[key];
      if (!key.includes("|")) fail(`学习进度条目「${key}」缺少拼音分隔符。`);
      if (!isObj(r)) fail(`学习进度条目「${key}」格式不正确。`);
      if (!isNonNegInt(r.level) || r.level > Memory.MAX_LEVEL) {
        fail(`学习进度条目「${key}」的记忆等级无效。`);
      }
      if (!isNonNegInt(r.correct) || !isNonNegInt(r.wrong)) {
        fail(`学习进度条目「${key}」的答题次数无效。`);
      }
      if (!isNonNegNum(r.lastReview) || !isNonNegNum(r.nextReview)) {
        fail(`学习进度条目「${key}」的复习时间无效。`);
      }
      if (r.firstLearned != null && !isNonNegNum(r.firstLearned)) {
        fail(`学习进度条目「${key}」的首次学习时间无效。`);
      }
    });

    // 练习记录：[{ stars, total, correct, chars: [{ c, pinyin, words, note, ok }], volume, date }]
    if (!Array.isArray(d.history)) fail("练习记录格式不正确。");
    d.history.forEach((h, i) => {
      const no = i + 1;
      if (!isObj(h)) fail(`第 ${no} 条练习记录格式不正确。`);
      if (!isNonNegInt(h.stars) || !isNonNegInt(h.total) || !isNonNegInt(h.correct)) {
        fail(`第 ${no} 条练习记录的星星或题数无效。`);
      }
      if (!isNonNegNum(h.date)) fail(`第 ${no} 条练习记录的时间无效。`);
      if (!Array.isArray(h.chars)) fail(`第 ${no} 条练习记录的汉字列表无效。`);
      h.chars.forEach((c) => {
        if (!isObj(c) || typeof c.c !== "string" || typeof c.ok !== "boolean") {
          fail(`第 ${no} 条练习记录中的汉字条目无效。`);
        }
      });
      if (h.volume != null && typeof h.volume !== "string") {
        fail(`第 ${no} 条练习记录所属册目无效。`);
      }
    });

    // 礼物橱窗：[{ id, name, fresh? }]
    if (!Array.isArray(d.gifts)) fail("礼物数据格式不正确。");
    d.gifts.forEach((g, i) => {
      if (
        !isObj(g) ||
        typeof g.id !== "string" ||
        !g.id ||
        typeof g.name !== "string" ||
        !g.name
      ) {
        fail(`第 ${i + 1} 件礼物数据无效。`);
      }
      if (g.fresh != null && typeof g.fresh !== "boolean") {
        fail(`第 ${i + 1} 件礼物的新获得标记无效。`);
      }
    });

    // 礼物领取记录：[{ name, stars, time }]
    if (!Array.isArray(d.giftLog)) fail("礼物领取记录格式不正确。");
    d.giftLog.forEach((g, i) => {
      if (
        !isObj(g) ||
        typeof g.name !== "string" ||
        !isNonNegNum(g.stars) ||
        !isNonNegNum(g.time)
      ) {
        fail(`第 ${i + 1} 条礼物领取记录无效。`);
      }
    });

    // 练习设置与显示开关
    if (!this.OPTION_VALUES.includes(d.quizOptions)) fail("每题候选字数设置无效。");
    if (!Number.isInteger(d.quizCount) || d.quizCount < 5 || d.quizCount > 20) {
      fail("每组题数设置无效。");
    }
    if (!Number.isInteger(d.dailyNewLimit) || d.dailyNewLimit < 1 || d.dailyNewLimit > 50) {
      fail("每日生字上限设置无效。");
    }
    if (d.quizOrder !== "review" && d.quizOrder !== "new") fail("每日出题顺序设置无效。");
    // 写字相关：v1 备份没有这些字段，缺省时按默认值导入
    if (d.learnMode != null && d.learnMode !== "read" && d.learnMode !== "write") {
      fail("学习模式设置无效。");
    }
    if (d.traceCounts != null) {
      if (!isObj(d.traceCounts)) fail("临摹次数格式不正确。");
      Object.keys(d.traceCounts).forEach((ch) => {
        if (!isNonNegInt(d.traceCounts[ch])) fail(`「${ch}」的临摹次数无效。`);
      });
    }
    // v1/v2 备份没有写字历史，缺省时按空数组导入
    if (d.traceHistory != null) {
      if (!Array.isArray(d.traceHistory)) fail("写字记录格式不正确。");
      d.traceHistory.forEach((h, i) => {
        const no = i + 1;
        if (!isObj(h) || typeof h.char !== "string" || !h.char) {
          fail(`第 ${no} 条写字记录的汉字无效。`);
        }
        if (typeof h.volume !== "string") fail(`第 ${no} 条写字记录所属册目无效。`);
        if (!Number.isInteger(h.count) || h.count < 1) {
          fail(`第 ${no} 条写字记录的累计次数无效。`);
        }
        if (!isNonNegNum(h.date)) fail(`第 ${no} 条写字记录的时间无效。`);
      });
    }
    if (
      d.traceLimit != null &&
      (!Number.isInteger(d.traceLimit) || d.traceLimit < 1 || d.traceLimit > 50)
    ) {
      fail("临摹换字阈值设置无效。");
    }
    if (d.writingScope != null && d.writingScope !== "all" && d.writingScope !== "write") {
      fail("写字页展现范围设置无效。");
    }
    if (typeof d.lastVolume !== "string") fail("最近选中的册格式不正确。");
    if (d.prefs != null) {
      if (!isObj(d.prefs)) fail("显示开关格式不正确。");
      ["pinyin", "note", "tools"].forEach((k) => {
        if (d.prefs[k] != null && typeof d.prefs[k] !== "boolean") {
          fail("显示开关格式不正确。");
        }
      });
    }

    return d;
  },

  // 将备份数据写入指定用户（默认当前用户）；返回导入的条目数，用于结果提示
  importUserData(raw, id) {
    const uid = id || this.currentId();
    const d = this.validateUserData(raw);
    // 与正常写入保持一致的上限，避免一次导入塞入过多历史
    const history = d.history.slice(-this.HISTORY_MAX);
    const traceHistory = (d.traceHistory || []).slice(-this.TRACE_HISTORY_MAX);
    const giftLog = d.giftLog.slice(-500);
    this.writeJSON(this.progressKey(uid), d.progress);
    this.writeJSON(this.historyKey(uid), history);
    this.writeJSON(this.traceHistoryKey(uid), traceHistory);
    this.writeJSON(this.giftsKey(uid), d.gifts);
    this.writeJSON(this.giftLogKey(uid), giftLog);
    localStorage.setItem(this.quizOptionsKey(uid), String(d.quizOptions));
    localStorage.setItem(this.quizCountKey(uid), String(d.quizCount));
    localStorage.setItem(this.dailyNewLimitKey(uid), String(d.dailyNewLimit));
    localStorage.setItem(this.quizOrderKey(uid), d.quizOrder);
    localStorage.setItem(
      this.traceLevelKey(uid),
      this.TRACE_LEVELS.includes(d.traceLevel) ? d.traceLevel : "loose"
    );
    if (d.lastVolume) this.setLastVolume(d.lastVolume, uid);
    else localStorage.removeItem(this.lastVolumeKey(uid));
    // 写字相关数据；旧备份缺少字段时按默认值处理
    this.setLearnMode(d.learnMode, uid);
    if (d.traceCounts) this.writeJSON(this.traceCountKey(uid), d.traceCounts);
    else localStorage.removeItem(this.traceCountKey(uid));
    this.setTraceLimit(d.traceLimit, uid);
    this.setWritingScope(d.writingScope, uid);
    // 显示开关缺省为开启，与 Storage.pref 的默认行为一致
    const prefs = { pinyin: true, note: true, tools: true };
    if (d.prefs) {
      ["pinyin", "note", "tools"].forEach((k) => {
        if (typeof d.prefs[k] === "boolean") prefs[k] = d.prefs[k];
      });
    }
    this.setPref(this.PREF_KEYS.PINYIN, prefs.pinyin, uid);
    this.setPref(this.PREF_KEYS.NOTE, prefs.note, uid);
    this.setPref(this.PREF_KEYS.TOOLS, prefs.tools, uid);
    return {
      progress: Object.keys(d.progress).length,
      history: history.length,
      traceHistory: traceHistory.length,
      gifts: d.gifts.length,
      giftLog: giftLog.length,
    };
  },

  // ---------- 清空全部数据 ----------
  // 删除本应用写入 localStorage 的所有键（前缀 early-literacy-），
  // 用于「应用设置 - 清空所有数据」。调用方需自行刷新页面以重建内存状态
  clearAll() {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("early-literacy-")) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
    return keys.length;
  },
};
