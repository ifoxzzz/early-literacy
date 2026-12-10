// 主逻辑：视图切换、练习流程、对错反馈
(function () {
  const $ = (s) => document.querySelector(s);

  // 字库里可以用「汉字(拼音)」标注强制纠正朗读读音（如 快乐(lè)）；
  // 标注只给语音生成脚本用，界面展示时去掉括号与拼音，只留汉字。
  // 清洗规则与系统语音共用 speaker.js 的实现，避免两处正则不一致
  const displayText = (text) => Speaker.stripAnnotation(text);

  // 禁用鼠标右键菜单，避免小朋友误触后不知道如何处理
  document.addEventListener("contextmenu", (e) => e.preventDefault());

  /* ---------- 鼠标气泡特效：光标移动时冒出小气泡，帮助孩子找到箭头 ---------- */
  let bubbleTime = 0;
  let bubbleX = 0;
  let bubbleY = 0;
  document.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return; // 触屏不冒泡
    const now = performance.now();
    // 节流：70ms 内或几乎没移动时不再冒泡，避免拖出一长串气泡
    if (now - bubbleTime < 70) return;
    if (Math.abs(e.clientX - bubbleX) < 8 && Math.abs(e.clientY - bubbleY) < 8) return;
    bubbleTime = now;
    bubbleX = e.clientX;
    bubbleY = e.clientY;

    const bubble = document.createElement("span");
    bubble.className = "cursor-bubble";
    const size = 6 + Math.random() * 6; // 6~12px，随机大小更自然
    bubble.style.width = bubble.style.height = `${size}px`;
    bubble.style.left = `${e.clientX + Math.random() * 16 - 8}px`;
    bubble.style.top = `${e.clientY + Math.random() * 16 - 8}px`;
    bubble.addEventListener("animationend", () => bubble.remove()); // 动画结束即回收
    document.body.appendChild(bubble);
  });

  const views = {
    home: $("#view-home"),
    volumes: $("#view-volumes"),
    activities: $("#view-activities"),
    activity: $("#view-activity"),
    settings: $("#view-settings"),
    admin: $("#view-admin"),
    history: $("#view-history"),
    card: $("#view-card"),
    volumeWords: $("#view-volume-words"),
    writing: $("#view-writing"),
    quiz: $("#view-quiz"),
    result: $("#view-result"),
    gifts: $("#view-gifts"),
  };

  // 本次练习状态
  const session = {
    queue: [], // 本组剩余题目
    total: 0, // 本组题数
    done: 0, // 已完成题数（答对、跳过、求助后点对都算完成）
    stars: 0,
    streak: 0, // 连续首次答对的题数（决定烟花周围绕转的星星数量）
    firstTryCorrect: 0, // 首答正确题数
    newLearned: [], // 本次新学会的字
    answers: [], // 本组每个字的首次作答结果 [{ c, pinyin, words, note, ok }]
    firstQuestion: false, // 本组第一题（播放欢迎语）
    userId: "", // 本组属于哪位小朋友（结束页返回时用）
    userName: "", // 当前小朋友名字（用于语音问候）
    volumeId: "", // 本组所选册 id（结束页「继续答题」时用）
    volume: "", // 当前学习的是哪一册
    optionCount: 4, // 每题候选字数（决定田字格布局）
    current: null, // 当前题目
    gen: 0, // 会话代次：重新开始或退出时自增，用于作废上一组残留的延时回调
    timer: null, // 进入下一题的 600ms 延时
    delayTimer: null, // 答对后播放夸奖语音前的 400ms 延时
    guardTimer: null, // 夸奖语音结束回调的 6 秒兜底
  };

  // 礼物兑换状态：本组可挑选数量、已选礼物、是否已领取；giftsReturnView 记录展柜返回去向
  let giftQuota = 0;
  let giftAllCorrect = false; // 本组是否全对（拿满星星），只有全对时礼物袋才包含固定礼物
  let giftPicked = [];
  let giftClaimed = false;
  let giftBagRefreshed = false; // 本次打开的礼物袋是否已用过「换一批」（每袋只能用一次）
  let giftBag = []; // 当前礼物袋里的一批礼物名，用于意外退出后原样恢复
  let giftsReturnView = "quiz";
  let giftShelfMode = "shelf"; // "shelf" 橱窗 / "box" 收纳盒 / "list" 记录

  /* ---------- 意外退出恢复：只保存纯数据，30 分钟内重开链接时按版本与内容校验恢复 ---------- */
  const RESUME_SCHEMA = 2;
  const RESUME_TTL_MS = 30 * 60 * 1000; // 恢复有效期：30 分钟内重开链接才回到原页面
  const RESUME_HEARTBEAT_MS = 30 * 1000; // 停留期间每 30 秒刷新一次活跃时间
  let resumeView = "";
  let resumeHeartbeatTimer = 0;
  let resumeWelcomeTask = null; // 进度页恢复后，点「欢迎回来」时要执行的激活动作
  let pendingResumeWelcome = null; // 等启动遮罩收起后再显示欢迎弹窗，确保先看到恢复页面
  let resultBagOpenForSave = null; // 结束页恢复预览期间，保留“礼物袋曾打开”的真实状态

  // 题目只保存字库键，恢复时重新取字库条目，避免快照携带大段重复文本
  function snapshotQuestion(q) {
    if (!q) return null;
    return {
      target: Quiz.keyOf(q.target),
      options: q.options.map((opt) => Quiz.keyOf(opt)),
      wrongPicks: q.wrongPicks || 0,
      wrongOptions: (q.wrongOptions || []).slice(),
      helped: !!q.helped,
      counted: !!q.counted,
    };
  }

  // 结束页：题目数据已全部结算，只需保存展示所需数据与礼物袋状态
  function snapshotResult() {
    return {
      total: session.total,
      stars: session.stars,
      firstTryCorrect: session.firstTryCorrect,
      newLearned: session.newLearned.slice(),
      answers: session.answers.map((a) => ({ c: a.c, pinyin: a.pinyin, ok: !!a.ok })),
      volumeId: session.volumeId,
      userName: session.userName,
      giftPicked: giftPicked.slice(),
      giftClaimed: giftClaimed,
      // 恢复预览时礼物袋先保持关闭，这里用临时标记保留“曾经打开”的状态
      bagOpen:
        resultBagOpenForSave != null
          ? resultBagOpenForSave
          : !$("#gift-dialog").classList.contains("hidden"),
      bag: giftBag.slice(),
      bagRefreshed: giftBagRefreshed,
    };
  }

  // quizOverride 用于 nextQuestion 已取出下一题、但语音尚在加载的短暂阶段：
  // 此时内存里的 current 仍是上一题，不能直接用它生成快照
  function saveResume(name, quizOverride) {
    if (!views[name]) return;
    const snapshot = {
      v: RESUME_SCHEMA,
      app: String(window.APP_VERSION || ""),
      at: Date.now(),
      view: name,
      userId: Storage.currentId(),
    };
    if (name === "writing" && writingVolume) {
      const markTotal = writingMarkPaths.length || 5;
      snapshot.volumeId = String(writingVolume.id);
      // 全亮会立刻进入礼物动画并在结束时复位；不把全亮写进快照，
      // 避免动画期间退出后恢复成「已全亮但礼物未发放」的死状态
      snapshot.writing = { markLit: Math.min(writingMarkLit, Math.max(0, markTotal - 1)) };
    }
    if (name === "volumeWords" && volumeWordVolume) {
      snapshot.volumeId = String(volumeWordVolume.id);
    }
    if (name === "history") {
      snapshot.history = { mode: historyMode, tab: historyTab };
    }
    if (name === "quiz") {
      const state = quizOverride || { current: session.current, queue: session.queue };
      snapshot.quiz = {
        total: session.total,
        done: session.done,
        stars: session.stars,
        streak: session.streak,
        firstTryCorrect: session.firstTryCorrect,
        newLearned: session.newLearned.slice(),
        answers: session.answers.map((a) => ({
          c: a.c,
          pinyin: a.pinyin,
          ok: !!a.ok,
        })),
        optionCount: session.optionCount,
        volumeId: session.volumeId,
        current: snapshotQuestion(state.current),
        queue: state.queue.map(snapshotQuestion),
      };
      snapshot.userId = session.userId;
    }
    if (name === "result" || (name === "gifts" && giftsReturnView === "result")) {
      snapshot.result = snapshotResult();
      if (session.userId) snapshot.userId = session.userId;
    }
    if (name === "gifts") {
      snapshot.gifts = { mode: giftShelfMode, returnView: giftsReturnView };
      // 从活动内打开的展柜：也记住活动 id，恢复时直接回到活动本身
      if (giftsReturnView === "activity" && activeActivityId) {
        snapshot.activityId = activeActivityId;
      }
    }
    if (name === "activity" && activeActivityId) {
      // 具体活动本身不做题内进度快照，但记住是哪个活动，恢复时直接回到它
      snapshot.activityId = activeActivityId;
    }
    Storage.saveResume(snapshot);
  }

  // 页面hide/关闭时再补写一次普通页面；练习页在出题、作答、求助时已逐次保存，
  // 这里不重写可避免语音加载期间 current 与 queue 的短暂错位
  function flushResume() {
    if (resumeView && resumeView !== "quiz") saveResume(resumeView);
  }

  // 页面可见期间每 30 秒刷新一次活跃时间：孩子长时间停在一道题上也不会让恢复过期。
  // 心跳只更新时间戳，不重写整份快照，避免与出题的保存竞争
  function startResumeHeartbeat() {
    if (resumeHeartbeatTimer) return;
    resumeHeartbeatTimer = setInterval(() => {
      if (document.visibilityState === "visible") Storage.touchResume();
    }, RESUME_HEARTBEAT_MS);
  }

  window.addEventListener("pagehide", () => {
    flushResume();
    Storage.touchResume();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flushResume();
      Storage.touchResume(); // 练习页不重写快照，这里只记下离开时间
    } else {
      Storage.touchResume();
    }
  });

  // 进度页恢复：先展示页面，再弹出可爱的「欢迎回来」；
  // 孩子点任意位置后才开始加载资源并播放欢迎语音（同时满足自动播放需要手势的前提）
  function showResumeWelcome(activate) {
    const modal = $("#resume-welcome");
    if (!modal) {
      activate();
      return;
    }
    modal.classList.remove("hidden");
    modal.addEventListener(
      "click",
      () => {
        modal.classList.add("hidden");
        activate();
      },
      { once: true }
    );
  }

  function restoreQuiz(snapshot, user, options) {
    const data = snapshot.quiz;
    if (!user || !data || typeof data !== "object") return false;
    const volume = window.VOLUMES.find((v) => String(v.id) === String(data.volumeId));
    if (!volume) return false;
    const entries = new Map(volume.entries.map((e) => [Quiz.keyOf(e), e]));
    const isCount = (n) => Number.isInteger(n) && n >= 0;
    if (
      !isCount(data.total) || data.total < 1 ||
      !isCount(data.done) || data.done > data.total ||
      !isCount(data.stars) || data.stars > data.total ||
      !isCount(data.streak) || data.streak > data.total ||
      !isCount(data.firstTryCorrect) || data.firstTryCorrect > data.total ||
      !Storage.OPTION_VALUES.includes(data.optionCount) ||
      !Array.isArray(data.queue) || !Array.isArray(data.answers) ||
      !Array.isArray(data.newLearned)
    ) {
      return false;
    }

    const restoreQuestion = (raw) => {
      if (!raw || typeof raw !== "object" || typeof raw.target !== "string") return null;
      if (!Array.isArray(raw.options) || !raw.options.length) return null;
      if (!isCount(raw.wrongPicks) || !Array.isArray(raw.wrongOptions)) return null;
      if (raw.wrongOptions.some((key) =>
        typeof key !== "string" || key === raw.target || !raw.options.includes(key)
      )) return null;
      const target = entries.get(raw.target);
      const options = raw.options.map((key) => entries.get(key));
      if (!target || options.some((e) => !e)) return null;
      if (!options.some((e) => Quiz.keyOf(e) === raw.target)) return null;
      return {
        target,
        options,
        wrongPicks: raw.wrongPicks,
        wrongOptions: raw.wrongOptions.slice(),
        helped: !!raw.helped,
        counted: !!raw.counted,
      };
    };

    const queue = data.queue.map(restoreQuestion);
    if (queue.some((q) => !q)) return false;
    const current = data.current == null ? null : restoreQuestion(data.current);
    if (data.current != null && !current) return false;
    const remaining = queue.length + (current && !current.counted ? 1 : 0);
    if (data.done + remaining !== data.total) return false;

    const answers = [];
    for (const a of data.answers) {
      if (!a || typeof a.c !== "string" || typeof a.pinyin !== "string") return false;
      const entry = entries.get(`${a.c}|${a.pinyin}`);
      if (!entry) return false;
      answers.push({
        c: entry.char,
        pinyin: entry.pinyin,
        words: entry.words,
        note: entry.note || "",
        ok: !!a.ok,
      });
    }
    if (answers.length > data.done) return false;
    const volumeChars = new Set(volume.entries.map((e) => e.char));
    if (data.newLearned.some((c) => typeof c !== "string" || !volumeChars.has(c))) {
      return false;
    }

    clearSessionTimers();
    session.gen += 1;
    Object.assign(session, {
      queue: current && !current.counted ? [current, ...queue] : queue,
      total: data.total,
      done: data.done,
      stars: data.stars,
      streak: data.streak,
      firstTryCorrect: data.firstTryCorrect,
      newLearned: data.newLearned.slice(),
      answers,
      firstQuestion: false,
      userId: user.id,
      userName: user.name,
      volumeId: String(volume.id),
      volume: volume.title,
      optionCount: data.optionCount,
      current: null,
    });
    show("quiz");
    refreshQuizTools();
    // 恢复预览：先把题目安静地画出来，等孩子点「欢迎回来」后再加载语音
    nextQuestion({ preview: !!(options && options.preview) });
    applyGridLayout();
    requestAnimationFrame(() => {
      if (!views.quiz.classList.contains("hidden")) applyGridLayout();
    });
    return true;
  }

  // 恢复预览后点击「欢迎回来」：按进入小朋友的方式加载全局资源与本题语音，
  // 加载完成再播放专属欢迎语，然后正常读题（已求助的题目只补欢迎语）
  function activateRestoredQuiz(q) {
    const gen = session.gen;
    let loadingShown = false;
    const showTimer = setTimeout(() => {
      loadingShown = true;
      showLoading("正在准备练习资源");
    }, 150);
    Speaker.preloadGlobal(session.userName, updateLoading, Speaker.entryUrls(q.target)).then(
      () => {
        clearTimeout(showTimer);
        if (gen !== session.gen || session.current !== q) {
          if (loadingShown) hideLoading();
          return;
        }
        if (loadingShown) hideLoading();
        if (q.helped) Speaker.playWelcomeBack(session.userName);
        else Speaker.readQuestion(q.target, { welcomeBack: true, name: session.userName });
        prefetchUpcoming();
      }
    );
  }

  // 结束页恢复：只重建界面，不写练习记录、不重播礼花和语音
  function restoreResult(snapshot, user, options) {
    const opts = options || {};
    const data = snapshot.result;
    if (!user || !data || typeof data !== "object") return false;
    const volume = window.VOLUMES.find((v) => String(v.id) === String(data.volumeId));
    if (!volume) return false;
    const entries = new Map(volume.entries.map((e) => [Quiz.keyOf(e), e]));
    const isCount = (n) => Number.isInteger(n) && n >= 0;
    if (
      !isCount(data.total) || data.total < 1 ||
      !isCount(data.stars) || data.stars > data.total ||
      !isCount(data.firstTryCorrect) || data.firstTryCorrect > data.stars ||
      !Array.isArray(data.answers) || data.answers.length > data.total ||
      !Array.isArray(data.newLearned) ||
      !Array.isArray(data.giftPicked) || !Array.isArray(data.bag) ||
      typeof data.bagOpen !== "boolean"
    ) {
      return false;
    }

    const answers = [];
    for (const a of data.answers) {
      if (!a || typeof a.c !== "string" || typeof a.pinyin !== "string") return false;
      const entry = entries.get(`${a.c}|${a.pinyin}`);
      if (!entry) return false;
      answers.push({
        c: entry.char,
        pinyin: entry.pinyin,
        words: entry.words,
        note: entry.note || "",
        ok: !!a.ok,
      });
    }
    if (answers.filter((a) => a.ok).length !== data.firstTryCorrect) return false;
    const volumeChars = new Set(volume.entries.map((e) => e.char));
    if (data.newLearned.some((c) => typeof c !== "string" || !volumeChars.has(c))) {
      return false;
    }

    const catalog = giftCatalog();
    const isNameList = (list) =>
      list.every((n) => typeof n === "string" && Object.prototype.hasOwnProperty.call(catalog, n)) &&
      new Set(list).size === list.length;
    if (!isNameList(data.giftPicked) || !isNameList(data.bag)) return false;
    const quota = giftQuotaFor(data.stars);
    // 已选必须来自当前这批礼物，且不超过本组可挑件数
    if (data.giftPicked.length > quota) return false;
    const bagSet = new Set(data.bag);
    if (data.giftPicked.some((n) => !bagSet.has(n))) return false;
    if (data.giftClaimed && data.giftPicked.length === 0) return false;
    if (data.bagOpen && (quota <= 0 || data.giftClaimed || data.bag.length === 0)) return false;

    cleanupResultFx();
    clearSessionTimers();
    session.gen += 1;
    Object.assign(session, {
      queue: [],
      current: null,
      done: data.total,
      total: data.total,
      stars: data.stars,
      streak: 0,
      firstTryCorrect: data.firstTryCorrect,
      newLearned: data.newLearned.slice(),
      answers,
      firstQuestion: false,
      userId: user.id,
      userName: data.userName || user.name,
      volumeId: String(volume.id),
      volume: volume.title,
    });
    giftQuota = quota;
    giftAllCorrect = data.total > 0 && data.stars >= data.total;
    giftPicked = data.giftPicked.slice();
    giftClaimed = !!data.giftClaimed;
    giftBag = data.bag.slice();
    giftBagRefreshed = !!data.bagRefreshed;

    $("#gift-dialog").classList.add("hidden");
    paintResult();
    renderGiftReward();
    // 礼物展柜恢复时只预绘制结束页，不切换显示
    if (opts.showPage === false) return true;

    // show() 会立即保存快照；恢复预览还没打开礼物袋，用临时标记保留真实状态
    resultBagOpenForSave = !!data.bagOpen;
    show("result");
    resultBagOpenForSave = null;
    if (opts.preview) {
      resumeWelcomeTask = () => activateRestoredResult(data.bagOpen);
      return true;
    }
    if (data.bagOpen) openRestoredGiftBag();
    // show() 保存时弹窗尚未打开，这里补写一次真实状态
    saveResume("result");
    return true;
  }

  // 恢复结束页时按原样重新打开礼物袋（不播放挑选提示，避免打断欢迎语音）
  function openRestoredGiftBag() {
    renderGiftBag(giftBag, false);
    prefetchGiftAudios(giftBag);
    updateGiftPickState();
    $("#btn-gift-refresh").classList.toggle("hidden", giftBagRefreshed);
    $("#gift-dialog").classList.remove("hidden");
    requestAnimationFrame(() => updateScrollFade($("#gift-grid")));
  }

  // 结束页恢复预览后点击「欢迎回来」：加载全局资源，恢复礼物袋，再播欢迎语
  function activateRestoredResult(bagOpen) {
    let loadingShown = false;
    const showTimer = setTimeout(() => {
      loadingShown = true;
      showLoading("正在准备页面资源");
    }, 150);
    Speaker.preloadGlobal(session.userName, updateLoading).then(() => {
      clearTimeout(showTimer);
      if (views.result.classList.contains("hidden")) {
        if (loadingShown) hideLoading();
        return;
      }
      if (loadingShown) hideLoading();
      if (bagOpen) openRestoredGiftBag();
      saveResume("result");
      Speaker.playWelcomeBack(session.userName);
    });
  }

  // 写字页恢复预览后点击「欢迎回来」：加载全局资源并播欢迎语
  function activateRestoredWriting(user) {
    let loadingShown = false;
    const showTimer = setTimeout(() => {
      loadingShown = true;
      showLoading("正在准备写字资源");
    }, 150);
    Speaker.preloadGlobal(user.name, updateLoading).then(() => {
      clearTimeout(showTimer);
      if (views.writing.classList.contains("hidden")) {
        if (loadingShown) hideLoading();
        return;
      }
      if (loadingShown) hideLoading();
      Speaker.playWelcomeBack(user.name);
    });
  }

  // 恢复进度页通用收尾：静默页面也补装楷体；进度页的欢迎弹窗留到启动遮罩收起后再显示
  function resumeSucceeded(isProgress) {
    // 静默恢复不经过 preloadGlobal，这里单独把字体装上，避免字形回退。
    // 注意：resource.js 用顶层 const 声明，不会挂到 window 上，只能用 typeof 探测
    if (typeof Resource !== "undefined" && Resource.loadKaitiFont) Resource.loadKaitiFont();
    if (isProgress && resumeWelcomeTask) {
      // 先记录待展示任务，由启动收尾统一弹出，保证孩子先看到恢复出来的页面
      pendingResumeWelcome = resumeWelcomeTask;
    }
    resumeWelcomeTask = null;
    return true;
  }

  // 快照已确定无法恢复：清除，避免每次启动都重试同一份无效快照
  function failResume() {
    Storage.clearResume();
    return false;
  }

  // 恢复到某个活动：先静默挂载出活动页面作为预览，等用户点「欢迎回来」
  // 拿到一次用户手势后再激活语音（否则会被浏览器的自动播放策略拦截）
  function restoreActivity(activityId) {
    const ready = openActivity(activityId, { deferAudio: true });
    resumeWelcomeTask = () => {
      Promise.resolve(ready).then(() => {
        if (
          activeActivityId === activityId &&
          activeActivity &&
          typeof activeActivity.activate === "function"
        ) {
          activeActivity.activate();
        }
      });
    };
    return resumeSucceeded(true);
  }

  function tryResume() {
    const snapshot = Storage.resume();
    if (!snapshot) return false;
    // 超过有效期不再恢复：优先用心跳时间，缺失时退回快照时间
    const aliveAt = Storage.resumeAliveAt() || Number(snapshot.at) || 0;
    if (!aliveAt || Date.now() - aliveAt > RESUME_TTL_MS) return failResume();
    if (snapshot.v !== RESUME_SCHEMA || snapshot.app !== String(window.APP_VERSION || "")) {
      return failResume();
    }
    resumeWelcomeTask = null;
    try {
      const user = snapshot.userId
        ? Storage.users().find((u) => u.id === snapshot.userId)
        : null;
      if (snapshot.userId && !user) return failResume();
      if (user) Storage.setCurrent(user.id);
      const volume = snapshot.volumeId
        ? window.VOLUMES.find((v) => String(v.id) === String(snapshot.volumeId))
        : null;

      switch (snapshot.view) {
        case "home":
          renderHome();
          return true;
        case "admin":
          renderAdmin();
          return true;
        case "volumes":
          if (!user) return failResume();
          renderVolumes(user);
          return resumeSucceeded();
        case "quiz":
          if (!restoreQuiz(snapshot, user, { preview: true })) return failResume();
          return resumeSucceeded(true);
        case "writing": {
          if (!user || !volume) return failResume();
          resetWritingMark();
          // 随快照恢复已点亮笔画，正常从册页进入仍从零开始
          const markLit = snapshot.writing && snapshot.writing.markLit;
          writingMarkLit = Number.isInteger(markLit) && markLit > 0 ? Math.min(markLit, 5) : 0;
          paintWritingMark();
          renderWriting(volume);
          if (writingMarkLit > 0) {
            // 写过一部分才算进度页：点「欢迎回来」后加载资源并播欢迎语
            resumeWelcomeTask = () => activateRestoredWriting(user);
          }
          return resumeSucceeded(writingMarkLit > 0);
        }
        case "volumeWords":
          if (!user || !volume) return failResume();
          renderVolumeWords(volume);
          return resumeSucceeded();
        case "history":
          if (!user) return failResume();
          historyMode = snapshot.history && snapshot.history.mode === "write" ? "write" : "read";
          historyTab = snapshot.history && snapshot.history.tab === "stats" ? "stats" : "record";
          renderHistory();
          return resumeSucceeded();
        case "settings":
          if (!user) return failResume();
          renderSettings();
          return resumeSucceeded();
        case "activities":
          if (!user) return failResume();
          renderActivities();
          return resumeSucceeded();
        case "activity": {
          if (!user) return failResume();
          // 记住的是具体活动且仍可用：直接回到该活动页（活动自己会恢复学习/练习与难度）
          const activityId = snapshot.activityId;
          const activityItem =
            activityId && window.ActivityRegistry
              ? window.ActivityRegistry.get(activityId)
              : null;
          if (activityItem && !activityItem.comingSoon) {
            return restoreActivity(activityId);
          }
          // 没记录活动或活动已下线：回落到小课堂大厅
          renderActivities();
          return resumeSucceeded();
        }
        case "result":
          if (!restoreResult(snapshot, user, { preview: true })) return failResume();
          // 还有可挑选的礼物没领，才算需要继续的进度页
          return resumeSucceeded(
            giftQuotaFor(snapshot.result.stars) > 0 && !snapshot.result.giftClaimed
          );
        case "gifts": {
          const saved = snapshot.gifts;
          if (!user || !saved || typeof saved !== "object") return failResume();
          // 从活动内打开的展柜：直接回到活动页，比恢复成展柜更符合“回到上次页面”
          if (saved.returnView === "activity" && snapshot.activityId) {
            const actItem = window.ActivityRegistry
              ? window.ActivityRegistry.get(snapshot.activityId)
              : null;
            if (actItem && !actItem.comingSoon) {
              return restoreActivity(snapshot.activityId);
            }
          }
          // 从结束页进的展柜可原样返回；练习页/写字页的展柜在恢复后回到选册页
          let returnView = "volumes";
          if (
            saved.returnView === "result" &&
            restoreResult(snapshot, user, { showPage: false })
          ) {
            returnView = "result";
          }
          giftsReturnView = returnView;
          giftShelfMode = ["shelf", "box", "list"].includes(saved.mode) ? saved.mode : "shelf";
          renderGiftShelf(true);
          return resumeSucceeded();
        }
        case "card":
          // 单字详情是临时弹层，回到该小朋友的小书桌
          backToVolumes();
          return resumeSucceeded();
        default:
          return failResume();
      }
    } catch (e) {
      Storage.clearResume();
      return false;
    }
  }

  /* ---------- 通用九宫格迷你礼物橱窗 ---------- */
  // 神秘礼物：名称为「神秘礼物」，被打开后随机变成清单中其他非神秘礼物
  const MYSTERY_GIFT_NAME = "神秘礼物";

  // 可复用于任意礼物入口：传入容器元素与可选尺寸（数字按 px，也接受 CSS 长度）。
  // 按橱窗顺序展示前 9 件礼物，不足留空；空橱窗居中显示会放大晃动的 🎁。
  const GiftMiniShelf = {
    render(el, options) {
      if (!el) return;
      const opts = options || {};
      el.classList.add("gift-mini-shelf");
      if (opts.size != null) {
        el.style.setProperty("--gms-size", typeof opts.size === "number" ? `${opts.size}px` : opts.size);
      }
      let items = [];
      try {
        items = Storage.currentId() ? Storage.gifts().slice(0, 9) : [];
      } catch (e) {
        items = [];
      }
      const catalog = window.GIFTS || {};
      const cells = [];
      for (let i = 0; i < 9; i++) {
        const gift = items[i];
        // 神秘礼物与清单缺失时统一回落为 🎁
        const icon = gift ? catalog[gift.name] || "🎁" : "";
        let cls = "gms-cell";
        if (!gift) cls += " is-empty";
        else if (gift.name === MYSTERY_GIFT_NAME) cls += " is-mystery";
        cells.push(`<span class="${cls}" aria-hidden="true">${icon}</span>`);
      }
      el.innerHTML =
        '<span class="gms-grid" aria-hidden="true">' + cells.join("") + "</span>" +
        (items.length ? "" : '<span class="gms-empty"><span class="gift-icon" aria-hidden="true">🎁</span></span>');
      el.classList.toggle("has-fresh", items.some((gift) => gift.fresh));
    },
  };
  window.GiftMiniShelf = GiftMiniShelf; // 供其他页面或模块按需复用

  function renderGiftMiniShelves() {
    GiftMiniShelf.render($("#btn-gift"));
    GiftMiniShelf.render($("#btn-writing-gift"));
    GiftMiniShelf.render($("#btn-volume-gift"));
    GiftMiniShelf.render($("#btn-gift-open"));
  }

  function show(name) {
    // 离开具体活动时卸载它并停止语音，避免后台继续播放或占用资源。
    // 例外：从活动内打开礼物展柜时先保留活动，返回时能原样回到时钟（进度不丢）。
    const keepActivity = name === "gifts" && giftsReturnView === "activity";
    if (name !== "activity" && activeActivity && !keepActivity) {
      if (typeof activeActivity.unmount === "function") activeActivity.unmount();
      activeActivity = null;
      views.activity.innerHTML = "";
      Speaker.stop();
    }
    Object.values(views).forEach((v) => v.classList.add("hidden"));
    views[name].classList.remove("hidden");
    if (name !== "writing") {
      cancelWritingStars();
      cancelWritingGiftFlight();
    }
    // 离开首页就停掉气泡漂移，避免后台空转
    if (name !== "home") stopBubbles();
    // 离开结束页时清理小手和水波纹
    if (name !== "result") cleanupResultFx();
    // 练习页、写字页与趣味小课堂活动页保持屏幕常亮（思考/临摹/拨表时需要），离开立即释放
    if (name === "quiz" || name === "writing" || name === "activity") WakeLock.enable();
    else WakeLock.disable();
    // 离开礼物展柜时停止礼物音频逐个加载，避免阻塞后续操作
    if (name !== "gifts") stopGiftAudioPrefetch();
    // 进入练习/写字/小书桌/结束页时刷新迷你礼物橱窗（从礼物展柜返回时礼物可能已变化）
    if (name === "quiz" || name === "writing" || name === "volumes" || name === "result") renderGiftMiniShelves();
    // 活动内的礼物缩略图是活动自己渲染的，回到活动时让它刷新（同写字页从展柜返回的做法）
    if (name === "activity" && activeActivity && typeof activeActivity.refresh === "function") {
      activeActivity.refresh();
    }
    // 回到首页时，「关于我」入口上的小气泡重新冒一次
    if (name === "home") replaySiteHint();
    // 进入小书桌时，入口上方的小气泡提示一次「趣味小课堂」
    if (name === "volumes") replayActivitiesHint();
    resumeView = name;
    saveResume(name);
  }

  /* ---------- 屏幕常亮：练习时避免手机自动息屏 ---------- */
  // 使用 Screen Wake Lock API（安卓 Chrome、iOS Safari 16.4+ 支持，需 HTTPS 或 localhost）
  const WakeLock = {
    lock: null,
    wanted: false, // 当前页面是否希望保持常亮

    async request() {
      if (!("wakeLock" in navigator)) return; // 不支持的浏览器直接跳过
      try {
        this.lock = await navigator.wakeLock.request("screen");
        this.lock.addEventListener("release", () => {
          this.lock = null;
        });
      } catch (e) {
        this.lock = null; // 电量过低、系统限制等原因会失败，静默忽略
      }
    },

    async enable() {
      this.wanted = true;
      if (!this.lock) await this.request();
    },

    async disable() {
      this.wanted = false;
      const lock = this.lock;
      if (!lock) return;
      this.lock = null;
      try {
        await lock.release();
      } catch (e) {}
    },
  };

  // 切到后台再回来时系统会释放锁，需要重新申请；请求失败时也不必重试
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && WakeLock.wanted && !WakeLock.lock) {
      WakeLock.request();
    }
  });

  // 候选字数量对应的行列：横屏行数少、竖屏列数少，避免卡片被拉得又宽又扁
  // 实际卡片尺寸由 applyGridLayout 按可用空间实时计算
  const GRID_LAYOUT = {
    2: { landscape: [2, 1], portrait: [1, 2] },
    3: { landscape: [3, 1], portrait: [1, 3] },
    4: { landscape: [2, 2], portrait: [2, 2] },
    6: { landscape: [3, 2], portrait: [2, 3] },
    8: { landscape: [4, 2], portrait: [2, 4] },
    9: { landscape: [3, 3], portrait: [3, 3] },
  };

  const quizStage = $("#quiz-stage");
  const quizHint = $("#view-quiz .hint-bar");
  const readBar = $("#read-bar");
  const btnRead = $("#btn-read");
  const btnHelp = $("#btn-help");
  // 上一次测量时底部提示条的高度：组词/注解文字换行会让提示条变高，
  // 高度一变就说明舞台被挤小了，需要重新算一次卡片尺寸
  let layoutHintH = -1;

  // 按当前数量 + 横竖屏计算行列与卡片尺寸；转屏时再次调用即可即时重排
  // 原则：田字格尽可能大，且绝不与顶部按钮、底部提示条或「再听一遍/帮帮我」重叠
  function applyGridLayout() {
    const conf = GRID_LAYOUT[session.optionCount] || GRID_LAYOUT[4];
    const portrait = window.innerHeight > window.innerWidth;
    const [cols, rows] = portrait ? conf.portrait : conf.landscape;
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    const gap = Math.min((3 * Math.min(vw, vh)) / 100, 20); // 与 --card-gap 保持一致
    // 悬停时卡片会 scale(1.07)，边缘卡片会向屏幕外/上下内容膨胀；
    // 计算尺寸时把四周膨胀量和一点安全余量预留出来，保证放大后仍完整可见
    const hoverGrow = 0.07;
    const safePad = 10;
    const cap = Math.min(Math.min(vw, vh) * 0.72, 420); // 超大屏时避免单字过大
    const fitSize = (w, h) =>
      Math.min(
        (w - (cols - 1) * gap - safePad * 2) / (cols + hoverGrow),
        (h - (rows - 1) * gap - safePad * 2) / (rows + hoverGrow),
        cap
      );

    views.quiz.style.setProperty("--cols", cols);
    views.quiz.style.setProperty("--rows", rows);
    views.quiz.style.setProperty("--card-gap", `${gap}px`);
    views.quiz.classList.remove("quiz-side");

    const stageW = quizStage.clientWidth;
    const stageH = quizStage.clientHeight;
    if (!stageW || !stageH) return;
    const stageGap = parseFloat(getComputedStyle(quizStage).rowGap) || 0;
    const availW = stageW; // 田字格可用宽度：竖屏时靠收窄视图左右内边距获得

    // 默认：按钮在田字格上方（竖屏或左右空间不足时）
    const availH = stageH - readBar.offsetHeight - stageGap;
    const topSize = fitSize(availW, availH);
    let size = topSize;

    // 横屏且左右放得下按钮时：把「再听一遍」「帮帮我」移到田字格两侧垂直居中
    // 这样纵向空间全部留给田字格，也就不会遮住顶部按钮
    if (!portrait) {
      views.quiz.classList.add("quiz-side");
      const reserve = Math.max(btnRead.offsetWidth, btnHelp.offsetWidth) + gap;
      const sideSize = fitSize(availW - reserve * 2, stageH);
      if (sideSize > topSize) size = sideSize;
      else views.quiz.classList.remove("quiz-side");
    }

    views.quiz.style.setProperty("--card-size", `${Math.max(0, Math.floor(size))}px`);
    layoutHintH = quizHint.offsetHeight;
  }

  // 题目文字填入提示条后再检查一次：组词/注解较长换行时提示条会变高，
  // 舞台随之变矮，需要把田字格缩到新的可用空间
  function fitGridToHint() {
    if (views.quiz.classList.contains("hidden")) return;
    if (quizHint.offsetHeight !== layoutHintH) applyGridLayout();
  }

  window.addEventListener("resize", () => {
    if (!views.quiz.classList.contains("hidden")) applyGridLayout();
  });

  /* ---------- 首页：选择小朋友 ---------- */
  function renderHome() {
    const users = Storage.users();
    const list = $("#user-list");
    list.innerHTML = "";
    users.forEach((u) => {
      const card = document.createElement("button");
      card.className = "user-card";
      card.dataset.id = u.id;
      card.textContent = u.name;
      list.appendChild(card);
    });
    const total = window.VOLUMES.reduce((s, v) => s + v.entries.length, 0);
    $("#home-stats").textContent =
      users.length === 0
        ? `字库共 ${total} 字，先创建一个小朋友吧`
        : "点小朋友的名字，开始练习";
    show("home");
    startBubbles();
    scheduleFullscreenTip();
  }

  /* ---------- 首页气泡：名字气泡悬浮漂移 + 相互碰撞 ---------- */
  // 名字按钮做成彩色气泡：缓慢漂浮，撞到边框或彼此就弹开（QQ 弹弹）。
  // 每帧只改 transform、不写 left/top；离开首页、没有名字或系统要求减少动态时立即停下。
  // 留白按外阴影的实际伸展量给：投影向下偏移 10px、模糊 24px、收拢 12px，
  // 所以底部要留约 22px，否则气泡贴到底边时阴影会被容器裁掉
  const BUBBLE_PAD_X = 14; // 左右：阴影向两侧各扩约 12px
  const BUBBLE_PAD_TOP = 10; // 上方：阴影基本不向上扩
  const BUBBLE_PAD_BOTTOM = 26; // 下方：给投影留足空间，气泡不会飘到最下区域
  const BUBBLE_GAP = 14; // 初始排布时气泡之间的间距
  const BUBBLE_SPEED = 20; // 基础漂移速度（px/s），慢一些方便小朋友点中

  const bubbles = {
    el: null, // 气泡容器 #user-list
    items: [], // [{ el, x, y, hw, hh, vx, vy, phase }]
    box: { w: 0, h: 0 }, // 活动场尺寸
    raf: 0,
    last: 0,
    running: false,
  };

  function prefersReducedMotion() {
    return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  // 气泡是两端半圆的胶囊。把每个气泡看成"一条水平线段 + 半径"：
  // 两条线段的最近距离小于两端半径之和，才是真正碰到。
  // 用线段距离（而不是椭圆近似）可以保证接触瞬间刚好贴边，不会先压进去一块。
  function capsuleGap(a, b) {
    const ar = Math.max(0, a.hw - a.hh); // 胶囊"芯"的半长（两端半圆的圆心范围）
    const br = Math.max(0, b.hw - b.hh);
    const dx = Math.abs(b.x - a.x) - (ar + br); // 两条芯线段的水平间隙
    const gapX = Math.max(0, dx);
    const gapY = Math.abs(b.y - a.y);
    const dist = Math.hypot(gapX, gapY);

    let nx = 0;
    let ny = b.y >= a.y ? 1 : -1;
    if (gapX > 0) {
      // 芯线段在水平方向错开：最近点落在两段相邻的端点上，法线沿这两个端点的连线
      const dir = b.x >= a.x ? 1 : -1;
      const cxA = a.x + ar * dir;
      const cxB = b.x - br * dir;
      const len = Math.hypot(cxB - cxA, b.y - a.y) || 1;
      nx = (cxB - cxA) / len;
      ny = (b.y - a.y) / len;
    }
    return { dist, nx, ny };
  }

  // 贪心换行：每行尽量多放，超出可用宽度就另起一行
  function packBubbleRows(sizes, availW) {
    const rows = [];
    let row = null;
    sizes.forEach((item) => {
      if (!row || row.w + BUBBLE_GAP + item.w > availW) {
        row = { items: [], w: 0, h: 0 };
        rows.push(row);
      }
      row.w += (row.items.length ? BUBBLE_GAP : 0) + item.w;
      row.h = Math.max(row.h, item.h);
      row.items.push(item);
    });
    return rows;
  }

  // 初始排布：先按自然尺寸排；放不下就等比缩小字号重排，保证气泡都在场内且不重叠
  function layoutBubbles() {
    const el = bubbles.el;
    if (!el) return;
    const availW = bubbles.box.w - BUBBLE_PAD_X * 2;
    const availH = bubbles.box.h - BUBBLE_PAD_TOP - BUBBLE_PAD_BOTTOM;
    if (availW <= 40 || availH <= 40) return;

    let scale = 1;
    let rows = [];
    for (let i = 0; i < 5; i++) {
      el.style.setProperty("--bscale", scale.toFixed(3));
      const sizes = bubbles.items.map((b) => ({
        b,
        w: b.el.offsetWidth,
        h: b.el.offsetHeight,
      }));
      rows = packBubbleRows(sizes, availW);
      const widest = Math.max(...sizes.map((s) => s.w));
      const needH = rows.reduce((s, r) => s + r.h, 0) + BUBBLE_GAP * (rows.length - 1);
      if (widest > availW) {
        scale *= Math.max(0.55, availW / widest); // 单个气泡比场地还宽：只能整体缩小
        continue;
      }
      if (needH > availH) {
        scale *= Math.max(0.55, availH / needH); // 行数太多放不下：整体缩小
        continue;
      }
      break;
    }

    // 行内水平居中、整体在"去掉上下留白后的区域"内垂直居中；坐标记的是气泡中心
    const totalH = rows.reduce((s, r) => s + r.h, 0) + BUBBLE_GAP * (rows.length - 1);
    let y = BUBBLE_PAD_TOP + Math.max(0, (availH - totalH) / 2);
    rows.forEach((row) => {
      let x = (bubbles.box.w - row.w) / 2;
      row.items.forEach((item) => {
        const b = item.b;
        b.hw = item.w / 2;
        b.hh = item.h / 2;
        b.x = x + b.hw;
        b.y = y + row.h / 2;
        x += item.w + BUBBLE_GAP;
      });
      y += row.h + BUBBLE_GAP;
    });
  }

  // 把气泡中心拉回活动场内（撞墙翻转在下一帧的位移里做）
  function clampBubble(b) {
    const midX = bubbles.box.w / 2;
    const midY = bubbles.box.h / 2;
    const minX = Math.min(b.hw + BUBBLE_PAD_X, midX);
    const maxX = Math.max(bubbles.box.w - b.hw - BUBBLE_PAD_X, midX);
    const minY = Math.min(b.hh + BUBBLE_PAD_TOP, midY);
    const maxY = Math.max(bubbles.box.h - b.hh - BUBBLE_PAD_BOTTOM, midY);
    b.x = Math.min(maxX, Math.max(minX, b.x));
    b.y = Math.min(maxY, Math.max(minY, b.y));
  }

  // 等质量弹性碰撞：交换沿碰撞法线方向的速度分量，切向不变，就像两个球撞在一起
  function collideBubbles(a, b) {
    const gap = capsuleGap(a, b);
    const minDist = a.hh + b.hh; // 两端半圆半径之和
    if (gap.dist >= minDist) return;

    const nx = gap.nx;
    const ny = gap.ny;
    // 各自让开一半，并多留 0.3px 缝隙：既消除视觉重叠，也避免贴边抖动
    const overlap = minDist - gap.dist + 0.3;
    a.x -= nx * overlap * 0.5;
    a.y -= ny * overlap * 0.5;
    b.x += nx * overlap * 0.5;
    b.y += ny * overlap * 0.5;

    const va = a.vx * nx + a.vy * ny;
    const vb = b.vx * nx + b.vy * ny;
    if (va - vb > 0) {
      a.vx += (vb - va) * nx;
      a.vy += (vb - va) * ny;
      b.vx += (va - vb) * nx;
      b.vy += (va - vb) * ny;
    }
  }

  // 一帧内：先漂移并撞墙反弹，再处理气泡互撞，最后统一写 transform
  function stepBubbles(dt) {
    const items = bubbles.items;
    items.forEach((b) => {
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      const midX = bubbles.box.w / 2;
      const midY = bubbles.box.h / 2;
      const minX = Math.min(b.hw + BUBBLE_PAD_X, midX);
      const maxX = Math.max(bubbles.box.w - b.hw - BUBBLE_PAD_X, midX);
      const minY = Math.min(b.hh + BUBBLE_PAD_TOP, midY);
      const maxY = Math.max(bubbles.box.h - b.hh - BUBBLE_PAD_BOTTOM, midY);
      if (b.x < minX) {
        b.x = minX;
        b.vx = Math.abs(b.vx);
      } else if (b.x > maxX) {
        b.x = maxX;
        b.vx = -Math.abs(b.vx);
      }
      if (b.y < minY) {
        b.y = minY;
        b.vy = Math.abs(b.vy);
      } else if (b.y > maxY) {
        b.y = maxY;
        b.vy = -Math.abs(b.vy);
      }
    });
    // 先处理气泡互撞，再统一写 transform
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        collideBubbles(items[i], items[j]);
      }
    }
    items.forEach(clampBubble);
  }

  // 气泡外观：位置之外只保留极轻的呼吸起伏；碰撞不再改变大小
  function paintBubble(b, now) {
    const k = 1 + Math.sin(now / 1100 + b.phase) * 0.012;
    b.el.style.transform =
      `translate3d(${(b.x - b.hw).toFixed(2)}px, ${(b.y - b.hh).toFixed(2)}px, 0) ` +
      `scale(${k.toFixed(3)})`;
  }

  function tickBubbles(now) {
    if (!bubbles.running) return;
    if (views.home.classList.contains("hidden")) {
      stopBubbles(); // 已经不在首页，别继续空转
      return;
    }
    const dt = bubbles.last ? Math.min(0.05, (now - bubbles.last) / 1000) : 0;
    bubbles.last = now;
    if (dt > 0) stepBubbles(dt);
    bubbles.items.forEach((b) => paintBubble(b, now));
    bubbles.raf = requestAnimationFrame(tickBubbles);
  }

  function stopBubbles() {
    bubbles.running = false;
    if (bubbles.raf) cancelAnimationFrame(bubbles.raf);
    bubbles.raf = 0;
    bubbles.last = 0;
  }

  // 进入首页时调用：排布气泡并启动漂移（系统开启"减少动态"时只静态排布）
  function startBubbles() {
    stopBubbles();
    const el = $("#user-list");
    bubbles.el = el;
    const cards = Array.from(el.querySelectorAll(".user-card"));
    bubbles.items = cards.map((card) => ({
      el: card,
      x: 0,
      y: 0,
      hw: 0,
      hh: 0,
      vx: 0,
      vy: 0,
      phase: Math.random() * Math.PI * 2,
    }));
    if (!cards.length) return;
    bubbles.box = { w: el.clientWidth, h: el.clientHeight };
    if (!bubbles.box.w || !bubbles.box.h) return; // 视图尚未显示，等下次进入时再排

    layoutBubbles();
    bubbles.items.forEach(clampBubble);
    // 起漂方向：只有一个小朋友时随便漂；有多个时先朝场地中心靠拢，
    // 这样很快就能看到它们撞在一起，之后各自弹开
    const speed = BUBBLE_SPEED * (bubbles.items.length > 1 ? 1.15 : 0.6);
    bubbles.items.forEach((b) => {
      const toCenter = Math.atan2(
        bubbles.box.h / 2 - b.y,
        bubbles.box.w / 2 - b.x
      );
      const ang =
        bubbles.items.length > 1
          ? toCenter + (Math.random() - 0.5) * Math.PI * 0.6
          : Math.random() * Math.PI * 2;
      const sp = speed * (0.75 + Math.random() * 0.5);
      b.vx = Math.cos(ang) * sp;
      b.vy = Math.sin(ang) * sp;
    });
    bubbles.items.forEach((b) => paintBubble(b, 0));
    if (prefersReducedMotion()) return;

    bubbles.running = true;
    bubbles.last = 0;
    bubbles.raf = requestAnimationFrame(tickBubbles);
  }

  // 窗口尺寸变化后重新排布（手机横竖屏切换、地址栏收起等）
  window.addEventListener("resize", () => {
    if (!views.home.classList.contains("hidden")) startBubbles();
  });

  /* ---------- 滚动容器效果：边缘淡出 + 滚动条自动隐藏 ---------- */
  // 内容超出时给容器加 fade-top / fade-bottom，滚到顶/底则取消对应一侧
  // fadeEl 省略时类加在容器自身（用遮罩）；汉字表传外层 .word-sheet（用渐变层），
  // 因为它的滚动区上方还有独立表头，遮罩会把表头一起淡掉
  function updateScrollFade(el, fadeEl) {
    if (!el || !el.clientHeight) return; // 所在视图隐藏时不计算
    const target = fadeEl || el;
    target.classList.toggle("fade-top", el.scrollTop > 2);
    target.classList.toggle(
      "fade-bottom",
      el.scrollTop + el.clientHeight < el.scrollHeight - 2
    );
  }

  // 滚动条只在滚动/拖动时露出：滚动时加 scrolling 类，停手 0.6 秒后移除
  const scrollTimers = new WeakMap();
  function showScrollbarTemporarily(el) {
    el.classList.add("scrolling");
    clearTimeout(scrollTimers.get(el));
    scrollTimers.set(el, setTimeout(() => el.classList.remove("scrolling"), 600));
  }

  function bindScrollFx(el, fadeEl) {
    el.addEventListener("scroll", () => {
      updateScrollFade(el, fadeEl);
      showScrollbarTemporarily(el);
    });
  }

  /* ---------- 趣味小课堂：小书桌入口 + 活动大厅 ---------- */
  // 入口画成一个小风车：圆形轮廓与右上角金色礼物橱窗差别明显，四片扇叶代表多个小活动，
  // 缓慢自转传达“可以玩起来”，不再沿用“小格橱窗”的形态。
  function renderActivityEntry() {
    const el = $("#btn-activities");
    if (!el) return;
    el.innerHTML = `<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle cx="32" cy="32" r="27" fill="#fffdf5" stroke="#e6c68f" stroke-width="2"></circle>
      <g class="blades">
        <path d="M32 32 L32 9 Q45 12 45 22 Q45 30 32 32 Z" fill="#f2a541"></path>
        <path d="M32 32 L55 32 Q52 45 42 45 Q34 45 32 32 Z" fill="#63b7a3"></path>
        <path d="M32 32 L32 55 Q19 52 19 42 Q19 34 32 32 Z" fill="#7fb3e8"></path>
        <path d="M32 32 L9 32 Q12 19 22 19 Q30 19 32 32 Z" fill="#ef8f8f"></path>
      </g>
      <circle cx="32" cy="32" r="4.5" fill="#fff3dc" stroke="#d9a566" stroke-width="2"></circle>
    </svg>`;
  }

  // 入口上方的小气泡：每次进入小书桌重新播一次「冒出 → 停留 → 收回」，
  // 与首页「关于我」气泡同样的做法，只提示入口在哪，不常驻。
  // 可点击时段由定时器精确控制：淡入完成后开启，淡出前关闭，不留隐形热区。
  let hintLiveTimer = 0;
  let hintEndTimer = 0;
  function replayActivitiesHint() {
    const el = $("#activities-hint");
    if (!el) return;
    clearTimeout(hintLiveTimer);
    clearTimeout(hintEndTimer);
    el.classList.remove("is-on", "is-live");
    void el.offsetWidth; // 强制回流，让动画从头开始
    el.classList.add("is-on");
    // 0.3s 延迟 + 淡入结束（约 0.8s）后才允许点击；淡出开始前收回
    hintLiveTimer = setTimeout(() => el.classList.add("is-live"), 900);
    hintEndTimer = setTimeout(() => {
      el.classList.remove("is-on", "is-live");
    }, 5500);
  }

  // 活动大厅：大图标网格；具体活动由 activities/<id>/ 独立实现，后续按需加载
  function renderActivities() {
    const user = Storage.currentUser();
    if (!user) {
      renderHome();
      return;
    }
    $("#activities-owner").textContent = `${user.name}的小课堂`;
    const list = window.ActivityRegistry ? ActivityRegistry.list() : [];
    const grid = $("#activities-grid");
    grid.innerHTML = list
      .map((activity) => {
        const soon = !!activity.comingSoon;
        const desc = activity.desc
          ? `<span class="activity-desc">${activity.desc}</span>`
          : "";
        const badge = soon ? '<span class="activity-badge">即将上线</span>' : "";
        return `<button type="button" class="activity-card${soon ? " is-soon" : ""}"
          data-id="${activity.id}"${soon ? " disabled" : ""}
          aria-label="${activity.name}${soon ? "（即将上线）" : ""}">
          <span class="activity-icon" aria-hidden="true">${activity.icon || "🧩"}</span>
          <span class="activity-name">${activity.name}</span>
          ${desc}
          ${badge}
        </button>`;
      })
      .join("");
    $("#activities-empty").classList.toggle("hidden", list.length > 0);
    show("activities");
    updateScrollFade(grid);
  }

  /* ---------- 具体活动：按需加载脚本/样式并挂载 ---------- */
  // 活动目录约定：
  //   activities/<id>/activity.js   → window.ActivityModules[id] = { mount(el), unmount() }
  //   activities/<id>/activity.css  → 仅在进入该活动时加载
  //   assets/audio/<id>/index.js    → 可选，活动自己的语音清单
  // 大厅与入口属于“壳”，具体活动由这里统一按需加载，避免拖慢首页。
  let activeActivity = null;
  let activeActivityId = ""; // 当前活动的 id，用于恢复时直接回到该活动页面
  let activityLoading = "";
  const activityScripts = new Map();

  function loadActivityScript(src) {
    if (activityScripts.has(src)) return activityScripts.get(src);
    const promise = new Promise((resolve) => {
      const el = document.createElement("script");
      el.src = src;
      el.onload = () => resolve(true);
      el.onerror = () => resolve(false);
      document.body.appendChild(el);
    });
    activityScripts.set(src, promise);
    promise.then((ok) => {
      if (!ok) activityScripts.delete(src); // 失败允许下次重试
    });
    return promise;
  }

  function loadActivityStyle(id) {
    if (document.querySelector(`link[data-activity-style="${id}"]`)) {
      return Promise.resolve(true);
    }
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = `activities/${id}/activity.css?v=${window.APP_VERSION || ""}`;
    link.dataset.activityStyle = id;
    return new Promise((resolve) => {
      link.onload = () => resolve(true);
      link.onerror = () => resolve(false);
      document.head.appendChild(link);
    });
  }

  function closeActivity() {
    if (activeActivity && typeof activeActivity.unmount === "function") {
      activeActivity.unmount();
    }
    activeActivity = null;
    activeActivityId = "";
    activityLoading = "";
    views.activity.innerHTML = "";
    Speaker.stop();
    renderActivities();
  }

  // 活动资源加载失败：给出提示与返回按钮，避免停在空白页
  function showActivityError(text) {
    // 加载失败时不再记录活动 id，下次恢复回落到小课堂大厅
    activeActivityId = "";
    saveResume("activity");
    views.activity.innerHTML = `<div class="activity-error">
      <p class="activity-loading">${text}</p>
      <button type="button" class="btn btn-ghost">返回小课堂</button>
    </div>`;
    views.activity.querySelector("button").addEventListener("click", () => {
      activityLoading = "";
      renderActivities();
    });
  }

  function openActivity(id, options) {
    const opts = options || {};
    const item = window.ActivityRegistry ? ActivityRegistry.get(id) : null;
    if (!item || item.comingSoon || activityLoading) return Promise.resolve(false);
    activityLoading = id;
    activeActivityId = id; // 记下当前活动，恢复时可直接回到这个活动页
    // 加载占位页：复用入口的小风车（四色扇叶自转），下方配文字与不确定进度条；
    // 活动资源就绪后整块被 mount 的场景替换，失败则换成纯文字错误页
    views.activity.innerHTML = `
      <div class="activity-boot" role="status" aria-live="polite">
        <div class="activity-boot-art" aria-hidden="true">
          <svg viewBox="0 0 64 64" focusable="false">
            <circle cx="32" cy="32" r="27" fill="#fffdf5" stroke="#e6c68f" stroke-width="2"></circle>
            <g class="blades">
              <path d="M32 32 L32 9 Q45 12 45 22 Q45 30 32 32 Z" fill="#f2a541"></path>
              <path d="M32 32 L55 32 Q52 45 42 45 Q34 45 32 32 Z" fill="#63b7a3"></path>
              <path d="M32 32 L32 55 Q19 52 19 42 Q19 34 32 32 Z" fill="#7fb3e8"></path>
              <path d="M32 32 L9 32 Q12 19 22 19 Q30 19 32 32 Z" fill="#ef8f8f"></path>
            </g>
            <circle cx="32" cy="32" r="4.5" fill="#fff3dc" stroke="#d9a566" stroke-width="2"></circle>
          </svg>
        </div>
        <p class="activity-boot-text">小课堂马上就来…</p>
        <span class="activity-boot-bar" aria-hidden="true"><i></i></span>
      </div>`;
    show("activity");
    const ver = window.APP_VERSION || "";
    const ready = Promise.all([
      loadActivityStyle(id),
      loadActivityScript(`assets/audio/${id}/index.js?v=${ver}`),
      loadActivityScript(`activities/${id}/activity.js?v=${ver}`),
    ]).then((results) => {
      if (activityLoading !== id) return false; // 加载期间已返回大厅
      activityLoading = "";
      const module = (window.ActivityModules || {})[id];
      if (!results[2] || !module || typeof module.mount !== "function") {
        showActivityError("小课堂暂时进不去，稍后再试试吧");
        return false;
      }
      views.activity.innerHTML = "";
      activeActivity = module;
      try {
        // 名字取当前小朋友（session.userName 只在开始/恢复答题后才赋值，
        // 从选册页直接进活动时还是空的，会导致名字语音回退成通用提示语）
        const user = Storage.currentUser();
        module.mount(views.activity, {
          back: closeActivity,
          name: (user && user.name) || session.userName || "",
          // 活动内点击礼物缩略图：打开礼物展柜，返回时回到该活动
          openGifts: () => openGiftView("activity"),
          // 恢复预览时先静默挂载，等用户点「欢迎回来」再激活语音
          deferAudio: !!opts.deferAudio,
          // 练习集满宝石后由活动发放的神秘礼物名称，避免两端各写一份字符串
          mysteryGiftName: MYSTERY_GIFT_NAME,
          // 复用全局资源加载进度框：活动可自行决定加载哪些资源
          showLoading,
          hideLoading,
          updateLoading,
        });
        return true;
      } catch (e) {
        console.error("小课堂加载失败", e);
        activeActivity = null;
        showActivityError("小课堂暂时进不去，稍后再试试吧");
        return false;
      }
    });
    return ready;
  }

  /* ---------- 选择学习内容：列出现有册 ---------- */
  function renderVolumes(user) {
    // 拼音 / 注解开关按小朋友保存，切换小朋友后要重新应用
    refreshDisplaySwitches();
    // 标题用小朋友的名字做个人空间入口；中间胶囊切换「认字 / 写字」（按小朋友保存）
    $("#volumes-title").textContent = user ? `${user.name}的小书桌` : "我的小书桌";
    const mode = user ? Storage.learnMode(user.id) : "read";
    document.querySelectorAll("#volume-mode .setting-switch-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.v === mode);
    });
    const list = $("#volume-list");
    list.innerHTML = "";
    // 最近点开过的册排到第一项，并用不同配色 + 分隔线与其他册区分（按小朋友保存）
    const lastId = user ? Storage.lastVolume(user.id) : "";
    const volumes = window.VOLUMES.slice();
    const recentIndex = lastId ? volumes.findIndex((v) => String(v.id) === lastId) : -1;
    const hasRecent = recentIndex >= 0;
    if (recentIndex > 0) volumes.unshift(volumes.splice(recentIndex, 1)[0]);
    // 写字进度看临摹次数：同一字形（多音字）只算一个字
    const traceCounts = Storage.traceCounts();
    volumes.forEach((v, i) => {
      const s = Storage.statsFor(v.entries);
      const writeCount = v.entries.filter((e) => e.level === "书写").length;
      const meta =
        mode === "write"
          ? `共 ${s.total} 字 · 书写 ${writeCount} 字`
          : `共 ${s.total} 字 · 已学 ${s.learned} · 待复习 ${s.due}`;
      // 学习进度：认字模式看已学条目，写字模式看已临摹过的字
      const done =
        mode === "write"
          ? new Set(v.entries.filter((e) => traceCounts[e.char] > 0).map((e) => e.char)).size
          : s.learned;
      const total =
        mode === "write" ? new Set(v.entries.map((e) => e.char)).size : s.total;
      const pct = total ? Math.round((done / total) * 100) : 0;
      const card = document.createElement("div");
      card.className = hasRecent && i === 0 ? "volume-card recent" : "volume-card";
      card.dataset.id = v.id;
      card.innerHTML = `<button type="button" class="volume-main" aria-label="进入${v.title}（学习进度 ${pct}%）">
          <span class="volume-fill" style="--p:${pct}%" aria-hidden="true"></span>
          <span class="volume-line">
            <span class="volume-name">${v.title}</span>
            <span class="volume-pct">${pct}%</span>
          </span>
          <span class="volume-meta">${meta}</span>
        </button>
        <button type="button" class="volume-sheet" aria-label="查看${v.title}汉字表" title="查看本册汉字表">
          <span class="volume-icon" role="img" aria-hidden="true">📖</span>
          <span class="volume-sheet-text">汉字表</span>
        </button>`;
      list.appendChild(card);
      if (hasRecent && i === 0) {
        const divider = document.createElement("div");
        divider.className = "volume-divider";
        divider.setAttribute("aria-hidden", "true");
        list.appendChild(divider);
      }
    });
    renderActivityEntry();
    show("volumes");
    updateScrollFade($("#volume-list"));
  }

  /* ---------- 某一册的汉字表（册目页右侧图标进入） ---------- */
  let volumeWordVolume = null; // 当前汉字表对应的册（从详情页返回时要用）

  function renderVolumeWords(volume) {
    volumeWordVolume = volume;
    $("#words-subtitle").textContent = `${volume.title} · 共 ${volume.entries.length} 个字`;
    // 表头独立于滚动区域，列宽与数据行共用同一套网格，既不会盖住数据也不会被淡出
    $("#word-head").innerHTML = `
        <span></span>
        <span>汉字</span>
        <span>拼音</span>
        <span>组词</span>
        <span>注解</span>
        <span>要求</span>`;
    $("#word-list").innerHTML = volume.entries
        .map(
          (e, i) => `<div class="word-item" data-idx="${i}" title="查看「${e.char}」">
          <button class="word-play" data-idx="${i}" title="播放读音、组词和注解">🔊</button>
          <span class="word-char">${e.char}</span>
          <span class="word-pinyin">${e.pinyin}</span>
          <span class="word-words">${displayText(e.words)}</span>
          <span class="word-note">${displayText(e.note)}</span>
          <span class="word-level">${e.level}</span>
        </div>`
        )
        .join("");
    show("volumeWords");
    updateScrollFade($("#word-list"), $("#word-sheet"));
  }

  /* ---------- 写字页：推荐练习 + 其他汉字 ---------- */
  let writingVolume = null; // 当前写字页对应的册（从临摹页返回时重新渲染）
  let writingCols = 0; // 推荐区当前列数，窗口尺寸变化后据此判断是否需要重排
  let writingMarkPaths = []; // 顶部「写」字的五笔 SVG 轮廓
  let writingMarkLit = 0; // 本次进入写字页后已点亮的笔画数
  let writingMarkLoading = false;
  let writingStarGen = 0; // 离开写字页后作废旧批次的飞星与到达回调
  let writingGiftFlight = null; // 当前全亮礼物动画及其 Web Animation 实例
  let writingGiftGen = 0; // 离开写字页后作废旧礼物动画的异步回调

  function paintWritingMark() {
    writingMarkPaths.forEach((path, i) => path.classList.toggle("lit", i < writingMarkLit));
    const allLit = writingMarkPaths.length > 0 && writingMarkLit >= writingMarkPaths.length;
    $("#writing-mark").classList.toggle("all-lit", allLit);
  }

  // 顶部「写」字沿用临摹笔顺数据：红色底字不变，每颗星星到达后把下一笔改为金色
  function prepareWritingMark() {
    if (writingMarkPaths.length || writingMarkLoading || !window.TraceView) return;
    writingMarkLoading = true;
    TraceView.load("写").then((data) => {
      writingMarkLoading = false;
      if (!data || writingMarkPaths.length) return;
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", "0 0 1024 1024");
      svg.setAttribute("aria-hidden", "true");
      const flip = document.createElementNS(ns, "g");
      flip.setAttribute("transform", "scale(1,-1) translate(0,-900)");
      svg.appendChild(flip);
      writingMarkPaths = data.strokes.map((d) => {
        const path = document.createElementNS(ns, "path");
        path.setAttribute("d", d);
        path.setAttribute("class", "writing-mark-stroke");
        flip.appendChild(path);
        return path;
      });
      const mark = $("#writing-mark");
      mark.innerHTML = "";
      mark.appendChild(svg);
      paintWritingMark();
    });
  }

  function resetWritingMark() {
    cancelWritingStars();
    writingMarkLit = 0;
    $("#writing-mark").classList.remove("light-pop");
    document.querySelectorAll(".writing-mark-stroke-ghost").forEach((ghost) => ghost.remove());
    paintWritingMark();
    // 全亮礼物动画结束后会复位；若仍停留在写字页，同步更新快照
    if (resumeView === "writing" && !views.writing.classList.contains("hidden")) {
      saveResume("writing");
    }
  }

  // 点亮特效：复制刚点亮的一笔作为金色分身，从笔画旁放大出现，再收拢贴合原笔画
  function spawnWritingMarkGhost(index) {
    const source = writingMarkPaths[index];
    if (!source || !source.parentNode) return;
    const ghost = source.cloneNode(false);
    ghost.setAttribute("class", "writing-mark-stroke-ghost");
    // 左右交替出现，避免每一笔都从同一侧飞入
    const dir = index % 2 === 0 ? 1 : -1;
    ghost.style.setProperty("--gx", `${dir * 13}px`);
    ghost.style.setProperty("--gy", "-16px");
    ghost.addEventListener("animationend", () => ghost.remove());
    source.parentNode.appendChild(ghost);
  }

  function lightWritingMarkStroke() {
    const total = writingMarkPaths.length || 5;
    if (writingMarkLit >= total) return; // 五笔全亮后，后续星星仍飞但不再重复播放点亮反馈
    writingMarkLit += 1;
    paintWritingMark();
    saveResume("writing"); // 逐笔记录，意外退出后恢复已点亮进度
    spawnWritingMarkGhost(writingMarkLit - 1);
    const mark = $("#writing-mark");
    mark.classList.remove("light-pop");
    void mark.offsetWidth; // 星星连续到达时也能重新播放缩放动画
    mark.classList.add("light-pop");
    if (typeof Sound !== "undefined") Sound.play("strokeLight", writingMarkLit);
    if (writingMarkLit === total) playWritingGiftFlight();
  }

  function cancelWritingStars() {
    writingStarGen += 1;
    document.querySelectorAll(".writing-star").forEach((star) => star.remove());
  }

  function cancelWritingGiftFlight() {
    writingGiftGen += 1;
    const flight = writingGiftFlight;
    if (!flight) return;
    writingGiftFlight = null;
    flight.animations.forEach((animation) => animation.cancel());
    flight.el.remove();
    resetWritingMark(); // 动画被切页打断时也要去掉全亮金框，避免返回后无法再次触发
  }

  // 五笔全亮：🎁 先向右上抛出，再加速落到屏幕 2/3 高度；🎈 在落点打开并接住礼物，
  // 随后两者一起飘向右上角礼物按钮，消失后将「写」字框恢复为初始红字状态。
  async function playWritingGiftFlight() {
    if (writingGiftFlight) return;
    cancelWritingStars(); // 全亮后不再接收本轮多余星星，防止复位后又被旧星星点亮
    const mark = $("#writing-mark");
    const targetEl = $("#btn-writing-gift .gift-icon") || $("#btn-writing-gift");
    if (!mark || !targetEl || typeof mark.animate !== "function") {
      resetWritingMark();
      return;
    }

    const startRect = mark.getBoundingClientRect();
    const start = { x: startRect.left + startRect.width / 2, y: startRect.top + startRect.height / 2 };
    const peak = {
      x: Math.min(window.innerWidth - 48, start.x + 56),
      y: Math.max(64, start.y - Math.min(110, window.innerHeight * 0.16)),
    };
    const caught = {
      x: Math.min(window.innerWidth - 36, start.x + Math.min(110, window.innerWidth * 0.24)),
      y: window.innerHeight * 2 / 3,
    };
    const gen = ++writingGiftGen;
    const el = document.createElement("div");
    el.className = "writing-gift-flight";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML = '<span class="writing-gift-flight-balloon">🎈</span><span class="writing-gift-flight-gift">🎁</span>';
    // 礼物周围撒一圈极小的爱心、星点与彩带，各自以不同半径和速度绕飞
    const sparkColors = ["#ff5b7f", "#ffb703", "#8ecae6", "#c77dff", "#f72585", "#4cc9f0", "#90be6d", "#ff9f1c"];
    const sparks = document.createElement("span");
    sparks.className = "writing-gift-flight-sparks";
    for (let i = 0; i < 14; i++) {
      const shape = i % 3;
      const spark = document.createElement("span");
      spark.className = "writing-gift-flight-spark" + (shape === 2 ? " is-ribbon" : "");
      spark.textContent = shape === 0 ? "♥" : shape === 1 ? "✦" : "";
      spark.style.color = sparkColors[i % sparkColors.length];
      spark.style.setProperty("--c", sparkColors[(i + 3) % sparkColors.length]);
      spark.style.setProperty("--r", `${18 + Math.random() * 18}px`);
      spark.style.setProperty("--dur", `${1.3 + Math.random() * 1.1}s`);
      spark.style.setProperty("--delay", `${-Math.random() * 1.6}s`);
      spark.style.setProperty("--tilt", `${Math.random() * 50 - 25}deg`);
      sparks.appendChild(spark);
    }
    el.appendChild(sparks);
    document.body.appendChild(el);
    const balloon = el.querySelector(".writing-gift-flight-balloon");
    const flight = { el, animations: [] };
    writingGiftFlight = flight;
    const pose = (point, scale = 1, rotate = 0) =>
      `translate(${point.x}px, ${point.y}px) scale(${scale}) rotate(${rotate}deg)`;
    const active = () =>
      gen === writingGiftGen && writingGiftFlight === flight && !views.writing.classList.contains("hidden");
    const animate = (target, keyframes, options) => {
      const animation = target.animate(keyframes, { fill: "forwards", ...options });
      flight.animations.push(animation);
      return animation.finished;
    };

    try {
      // 1) 向右上抛起：初速快、接近顶点变慢
      await animate(el, [
        { transform: pose(start, 0.5, -15), opacity: 0 },
        { transform: pose({ x: start.x + 16, y: start.y - 28 }, 1.05, -4), opacity: 1, offset: 0.25 },
        { transform: pose(peak, 1, 12), opacity: 1 },
      ], { duration: 420, easing: "cubic-bezier(0.2, 0.75, 0.35, 1)" });
      if (!active()) return;

      // 2) 自由落体：加速下降到屏幕三分之二处
      await animate(el, [
        { transform: pose(peak, 1, 12), opacity: 1 },
        { transform: pose(caught, 1, -5), opacity: 1 },
      ], { duration: 680, easing: "cubic-bezier(0.55, 0.06, 0.85, 0.5)" });
      if (!active()) return;

      // 3) 气球打开，礼物先向下顿一下再被拉住，模拟降落伞打开时的拖拽感
      await Promise.all([
        animate(el, [
          { transform: pose(caught, 1, -5), opacity: 1 },
          { transform: pose({ x: caught.x, y: caught.y + 14 }, 1.04, 3), opacity: 1, offset: 0.45 },
          { transform: pose(caught, 1, 0), opacity: 1 },
        ], { duration: 340, easing: "ease-out" }),
        animate(balloon, [
          { transform: "translate(-50%, -50%) scale(0)", opacity: 0 },
          { transform: "translate(-50%, -50%) scale(1.16)", opacity: 1, offset: 0.68 },
          { transform: "translate(-50%, -50%) scale(1)", opacity: 1 },
        ], { duration: 340, easing: "ease-out" }),
      ]);
      if (!active()) return;

      // 4) 气球带礼物轻轻上飘，再一起飞向礼物按钮并缩小消失
      const targetRect = targetEl.getBoundingClientRect();
      const target = { x: targetRect.left + targetRect.width / 2, y: targetRect.top + targetRect.height / 2 };
      const drift = { x: Math.min(window.innerWidth - 36, caught.x + 24), y: caught.y - 44 };
      const middle = { x: (drift.x + target.x) / 2, y: (drift.y + target.y) / 2 - 20 };
      await animate(el, [
        { transform: pose(caught, 1, 0), opacity: 1 },
        { transform: pose(drift, 1.03, 4), opacity: 1, offset: 0.28 },
        { transform: pose(middle, 0.78, -3), opacity: 1, offset: 0.68 },
        { transform: pose(target, 0.35, 0), opacity: 0 },
      ], { duration: 1350, easing: "cubic-bezier(0.4, 0, 0.2, 1)" });
      if (!active()) return;

      // 5) 礼物已飞入礼物按钮：在橱窗第一格放入「神秘礼物」，刷新入口并播报提示。
      // 动画被提前打开的橱窗打断时不会走到这里，礼物视为丢失。
      Storage.addGifts([MYSTERY_GIFT_NAME]);
      GiftMiniShelf.render($("#btn-writing-gift"));
      Speaker.playMysteryGiftFly();
    } catch (e) {
      // 切页时 cancel() 会让 finished Promise reject；清理由 finally 统一处理
    } finally {
      el.remove();
      if (writingGiftFlight === flight) {
        writingGiftFlight = null;
        if (gen === writingGiftGen && !views.writing.classList.contains("hidden")) resetWritingMark();
      }
    }
  }

  // 多次临摹在同一轮关闭时统一结算：每 260ms 起飞一颗，抵达后才点亮下一笔
  function playWritingStars(rect, count) {
    const gen = writingStarGen;
    for (let i = 0; i < count; i++) {
      setTimeout(() => {
        if (gen !== writingStarGen || views.writing.classList.contains("hidden")) return;
        popStarAt(
          rect,
          () => {
            if (gen === writingStarGen && !views.writing.classList.contains("hidden")) {
              lightWritingMarkStroke();
            }
          },
          $("#writing-mark"),
          "writing-star"
        );
      }, i * 260);
    }
  }

  // 推荐区固定两行，列数按屏幕宽度选择：平板/桌面 5×2，常见手机 4×2，极窄屏 3×2
  function writingRecommendCols() {
    const width = document.documentElement.clientWidth || window.innerWidth;
    if (width >= 640) return 5;
    if (width >= 360) return 4;
    return 3;
  }

  // 预取推荐字的笔顺数据：手机上第一次点开临摹框时不用等网络下载
  const prefetchedStrokes = new Set();
  function prefetchWritingStrokes(entries) {
    if (!window.TraceView || !entries.length) return;
    const chars = entries.map((e) => e.char).filter((c) => !prefetchedStrokes.has(c));
    if (!chars.length) return;
    chars.forEach((c) => prefetchedStrokes.add(c));
    let i = 0;
    const next = () => {
      if (i >= chars.length) return;
      TraceView.load(chars[i++]);
      setTimeout(next, 120); // 逐个取，避免同时发太多请求
    };
    setTimeout(next, 400);
  }

  // 礼物音频逐个预加载：每 120ms 入队一个，返回 stop 函数可随时中止后续调度。
  // 目的：用户退出礼物界面时立即停止，避免礼物音频下载阻塞答题/临摹等后续操作。
  // 已下载（blob 就绪）的礼物会被跳过，重复调用不会重新下载。
  let giftAudioPrefetchStop = null;
  function stopGiftAudioPrefetch() {
    if (giftAudioPrefetchStop) {
      giftAudioPrefetchStop();
      giftAudioPrefetchStop = null;
    }
  }
  function prefetchGiftAudios(names) {
    stopGiftAudioPrefetch();
    const urls = names
      .map((n) => Speaker.giftAudio(n))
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
    timer = setTimeout(next, 400);
    giftAudioPrefetchStop = () => {
      stopped = true;
      if (timer) { clearTimeout(timer); timer = 0; }
    };
  }

  function renderWriting(volume) {
    writingVolume = volume;
    const id = Storage.currentId();
    const counts = Storage.traceCounts(id);
    const limit = Storage.traceLimit(id);
    const scope = Storage.writingScope(id);
    $("#writing-subtitle").textContent = `${volume.title} · 写一写`;
    refreshWritingToggles(); // 同步顶部手势/语音按钮高亮
    prepareWritingMark();
    show("writing");
    // 推荐区列数按可见宽度决定，并让字号跟着格子一起放大
    const grid = $("#writing-recommend");
    writingCols = writingRecommendCols();
    grid.style.gridTemplateColumns = `repeat(${writingCols}, minmax(0, 1fr))`;
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 10;
    const cell = (grid.clientWidth - (writingCols - 1) * gap) / writingCols;
    grid.style.setProperty("--wchar-size", `${Math.min(cell * 0.6, 56)}px`);
    // 当天已经临摹过的字：推荐区与其他汉字都用另一种底色标记
    const todayStart = Storage.todayStart();
    const todayChars = new Set(
      Storage.loadTraceHistory(id)
        .filter((r) => r.date >= todayStart)
        .map((r) => r.char)
    );
    // 推荐区只占两行，容纳不下的推荐字转入「其他汉字」，不会从页面消失
    const pick = Quiz.pickWriting(volume.entries, counts, limit, scope, writingCols * 2);
    renderWritingCells(grid, pick.recommend, counts, limit, todayChars);
    renderWritingCells($("#writing-others"), pick.others, counts, limit, todayChars);
    prefetchWritingStrokes(pick.recommend);
    const empty = !pick.recommend.length && !pick.others.length;
    // 推荐字全部练够阈值时推荐区改为提示文案，其他汉字照常可练
    const recommendDone = !pick.recommend.length && !empty;
    $("#writing-recommend-title").classList.toggle("hidden", empty);
    $("#writing-recommend-empty").classList.toggle("hidden", !recommendDone);
    $("#writing-others-title").classList.toggle("hidden", !pick.others.length);
    $("#writing-empty").classList.toggle("hidden", !empty);
    updateScrollFade($("#writing-scroll"));
  }

  // 渲染一组田字格：右下角显示已临摹次数（0 次不显示），徽章随次数接近阈值由橙色渐变为红色
  function renderWritingCells(box, entries, counts, limit, todayChars) {
    box.innerHTML = "";
    entries.forEach((e) => {
      const n = counts[e.char] || 0;
      const cell = document.createElement("button");
      cell.type = "button";
      const classes = ["wcell"];
      if (n >= limit) classes.push("done");
      if (todayChars && todayChars.has(e.char)) classes.push("today");
      cell.className = classes.join(" ");
      cell.dataset.char = e.char;
      cell.title = n > 0 ? `临摹「${e.char}」，已临摹 ${n} 次` : `临摹「${e.char}」`;
      cell.style.setProperty("--count-hue", Math.round(32 - 28 * Math.min(n / limit, 1)));
      const count = n > 0 ? `<span class="wcount">${n}</span>` : "";
      cell.innerHTML = `<span class="wchar">${e.char}</span>${count}`;
      box.appendChild(cell);
    });
  }

  /* ---------- 写字页临摹模态框 ---------- */
  let traceModalFrom = null; // 源田字格相对视口中心的偏移，关闭时沿原路缩回
  let traceModalBusy = false; // 开关动画进行中，避免重复触发
  let traceReward = null; // 写字页本轮临摹的源格子与待飞星数量；详情页为 null
  let traceCloseCountdown = 0; // 临摹完成后自动关闭倒计时；0 表示未启动
  let traceCloseCountdownTimer = null;
  let traceCloseDelayTimer = null; // 完成后延迟 1 秒再启动倒计时的定时器

  // 同步写字页顶部手势/语音按钮的高亮（与临摹页共享同一份设置）
  function refreshWritingToggles() {
    if (!window.TraceView) return;
    $("#btn-writing-gesture").classList.toggle("active", TraceView.getGesture());
    $("#btn-writing-voice").classList.toggle("active", TraceView.getVoice());
  }

  // 完整临摹一遍：累计次数与逐字历史同时更新；阈值内的完成次数暂存为关闭时的飞星
  function completeWritingTrace(char, volume, flawless) {
    const count = Storage.addTraceCount(char);
    if (!count) return;
    Storage.addTraceHistory({ char, volume: volume || "", count });
    if (traceReward && traceReward.char === char && count <= Storage.traceLimit()) {
      traceReward.stars += 1;
    }
    // 临摹完成后延迟 1 秒再启动 3 秒自动关闭倒计时（一次写对或多遍写完都触发）
    if (traceCloseDelayTimer) clearTimeout(traceCloseDelayTimer);
    traceCloseDelayTimer = setTimeout(startTraceCloseCountdown, 1000);
    // 完成即加一颗奖杯星星，但累计次数超出换字阈值后不再加
    if (count <= Storage.traceLimit()) addTraceTrophyStar();
    // 每一笔都一次写成时再表扬
    if (!flawless) return;
    const user = Storage.currentUser();
    Speaker.playWritingPraise(user ? user.name : "");
  }

  /* ---------- 临摹奖杯星星：成功完成一次加一颗，最多5颗 ---------- */
  function resetTraceTrophyStars() {
    const el = $("#trace-trophy-stars");
    if (el) el.innerHTML = "";
  }

  function addTraceTrophyStar() {
    const el = $("#trace-trophy-stars");
    if (!el || el.children.length >= 5) return;
    const star = document.createElement("span");
    star.className = "trace-star";
    star.textContent = "⭐";
    el.appendChild(star);
  }

  /* ---------- 临摹完成后自动关闭倒计时 ---------- */
  function startTraceCloseCountdown() {
    cancelTraceCloseCountdown();
    traceCloseCountdown = 3;
    const btn = $("#btn-trace-close");
    if (btn) {
      btn.classList.add("countdown");
      btn.innerHTML = `✕ 关闭 <span class="countdown-badge">${traceCloseCountdown}</span>`;
    }
    traceCloseCountdownTimer = setInterval(() => {
      traceCloseCountdown -= 1;
      if (btn) {
        btn.innerHTML = traceCloseCountdown > 0
          ? `✕ 关闭 <span class="countdown-badge">${traceCloseCountdown}</span>`
          : "✕ 关闭";
      }
      if (traceCloseCountdown <= 0) {
        cancelTraceCloseCountdown();
        closeTraceModal();
      }
    }, 1000);
  }

  function cancelTraceCloseCountdown() {
    if (traceCloseDelayTimer) {
      clearTimeout(traceCloseDelayTimer);
      traceCloseDelayTimer = null;
    }
    if (traceCloseCountdownTimer) {
      clearInterval(traceCloseCountdownTimer);
      traceCloseCountdownTimer = null;
    }
    traceCloseCountdown = 0;
    const btn = $("#btn-trace-close");
    if (btn) {
      btn.classList.remove("countdown");
      btn.textContent = "✕ 关闭";
    }
  }

  // 点田字格：与礼物放大框一致，从源格子缩小/半透明状态放大到视口中央。
  // 该字的笔顺数据若还没下载，先显示进度框，下载完成后再打开临摹框
  function openWritingTrace(char, cell) {
    if (!char || !window.TraceView || traceModalBusy) return;
    const overlay = $("#trace-modal");
    if (!overlay.classList.contains("hidden")) return; // 已打开
    const volume = writingVolume ? writingVolume.title : "";
    const data = window.STROKES_DATA && window.STROKES_DATA[char];
    if (data) {
      showTraceModal(char, cell, volume);
      return;
    }
    const endLoading = beginStrokeLoading(char);
    traceModalBusy = true; // 加载期间忽略重复点击
    TraceView.load(char).then(() => {
      endLoading();
      traceModalBusy = false;
      // 加载期间可能已返回书架，这时不再弹出
      if (views.writing.classList.contains("hidden")) return;
      showTraceModal(char, cell, volume);
    });
  }

  // 单字详情页：点田字格弹出与写字页相同的临摹模态框
  function openCardTrace() {
    if (!cardEntry || !window.TraceView || traceModalBusy) return;
    const overlay = $("#trace-modal");
    if (!overlay.classList.contains("hidden")) return; // 已打开
    const char = cardEntry.char;
    if (!char) return;
    const card = $("#card-grid .card");
    const data = window.STROKES_DATA && window.STROKES_DATA[char];
    if (data) {
      showTraceModal(char, card, "");
      return;
    }
    const endLoading = beginStrokeLoading(char, 150, `正在准备「${char}」的笔顺`);
    traceModalBusy = true; // 加载期间忽略重复点击
    TraceView.load(char).then(() => {
      endLoading();
      traceModalBusy = false;
      // 加载期间可能已返回上一页，这时不再弹出
      if (views.card.classList.contains("hidden")) return;
      showTraceModal(char, card, "");
    });
  }

  function showTraceModal(char, cell, volume) {
    const overlay = $("#trace-modal");
    const inner = $("#trace-modal-inner");
    cancelTraceCloseCountdown();
    resetTraceTrophyStars();
    traceReward = views.writing.classList.contains("hidden") ? null : { char, cell, stars: 0 };
    overlay.classList.remove("hidden");
    // 模态框模式：田字格与提示挂载到面板，演示/重写挂载到面板上方外侧
    TraceView.open(char, {
      mount: $("#trace-modal-panel"),
      actions: $("#trace-modal-actions"),
      onComplete: (c, flawless) => completeWritingTrace(c, volume, flawless),
    });
    traceModalBusy = true;
    traceModalFrom = null;
    inner.style.transition = "none";
    if (cell) {
      const r = cell.getBoundingClientRect();
      traceModalFrom = {
        dx: r.left + r.width / 2 - window.innerWidth / 2,
        dy: r.top + r.height / 2 - window.innerHeight / 2,
      };
      inner.style.transform = `translate(${traceModalFrom.dx}px, ${traceModalFrom.dy}px) scale(0.3)`;
      inner.style.opacity = "0.4";
    } else {
      inner.style.transform = "scale(0.6)";
      inner.style.opacity = "0";
    }
    // 等一帧后清掉内联起始值并加 active，CSS 过渡接管：飞到中央并放大
    requestAnimationFrame(() => {
      inner.style.transition = "";
      inner.style.transform = "";
      inner.style.opacity = "";
      overlay.classList.add("active");
      setTimeout(() => { traceModalBusy = false; }, 320);
    });
  }

  // 笔顺数据下载进度框：复用进入书架时的加载对话框（含跑动的小动物与计数）
  let strokeLoadingTimer = 0;
  let strokeLoadingToken = 0;

  // 单个字的笔顺是一个文件：进度条持续推进，计数从 0 / 1 走到 1 / 1
  function setStrokeLoadingPct(pct) {
    $("#loading-fill").style.width = `${pct}%`;
    $("#loading-icon").style.left = `${pct}%`;
    $("#loading-count").textContent = pct >= 100 ? "1 / 1" : "0 / 1";
  }

  function showStrokeLoading(char, title) {
    const token = ++strokeLoadingToken;
    showLoading(title || `正在加载「${char}」的笔顺`);
    setStrokeLoadingPct(0);
    clearInterval(strokeLoadingTimer);
    let pct = 0;
    strokeLoadingTimer = setInterval(() => {
      pct = Math.min(92, pct + (pct < 40 ? 9 : 5)); // 慢慢推进，避免卡在 0%
      setStrokeLoadingPct(pct);
    }, 120);
    return token;
  }

  function hideStrokeLoading(token) {
    if (token !== strokeLoadingToken) return;
    clearInterval(strokeLoadingTimer);
    strokeLoadingTimer = 0;
    setStrokeLoadingPct(100);
    setTimeout(() => {
      if (token === strokeLoadingToken) hideLoading();
    }, 160);
  }

  // 笔顺数据未就绪时显示进度框，返回收尾函数；delay 毫秒后才出现，已缓存时不会闪一下
  function beginStrokeLoading(char, delay, title) {
    let token = 0;
    let timer = 0;
    const start = () => {
      timer = 0;
      token = showStrokeLoading(char, title);
    };
    if (delay > 0) timer = setTimeout(start, delay);
    else start();
    return () => {
      if (timer) clearTimeout(timer);
      if (token) hideStrokeLoading(token);
    };
  }

  // ---------- 礼物音频加载进度条（复用加载对话框） ----------
  let giftLoadingTimer = 0;
  let giftLoadingToken = 0;

  function setGiftLoadingPct(pct) {
    $("#loading-fill").style.width = `${pct}%`;
    $("#loading-icon").style.left = `${pct}%`;
    $("#loading-count").textContent = pct >= 100 ? "1 / 1" : "0 / 1";
  }

  function showGiftLoading(name) {
    const token = ++giftLoadingToken;
    showLoading(`正在加载「${name}」的语音`);
    setGiftLoadingPct(0);
    clearInterval(giftLoadingTimer);
    let pct = 0;
    giftLoadingTimer = setInterval(() => {
      pct = Math.min(92, pct + (pct < 40 ? 9 : 5)); // 慢慢推进，避免卡在 0%
      setGiftLoadingPct(pct);
    }, 120);
    return token;
  }

  function hideGiftLoading(token) {
    if (token !== giftLoadingToken) return;
    clearInterval(giftLoadingTimer);
    giftLoadingTimer = 0;
    setGiftLoadingPct(100);
    setTimeout(() => {
      if (token === giftLoadingToken) hideLoading();
    }, 160);
  }

  // 礼物语音未就绪时显示进度框，返回收尾函数；delay 毫秒后才出现，已缓存时不会闪一下
  function beginGiftLoading(name, delay) {
    let token = 0;
    let timer = 0;
    const start = () => {
      timer = 0;
      token = showGiftLoading(name);
    };
    if (delay > 0) timer = setTimeout(start, delay);
    else start();
    return () => {
      if (timer) clearTimeout(timer);
      if (token) hideGiftLoading(token);
    };
  }

  // 播放礼物名称：已缓存（blob 就绪）直接播；未缓存先弹进度条，加载完成后再播
  function playGiftNameSafe(name, onReady) {
    const url = Speaker.giftAudio(name);
    if (!url || Resource.getBlobUrl(url)) {
      Speaker.playGiftName(name);
      if (onReady) onReady();
      return;
    }
    const endLoading = beginGiftLoading(name, 150);
    Resource.preload([url]).then(() => {
      endLoading();
      Speaker.playGiftName(name);
      if (onReady) onReady();
    });
  }

  // 勾选礼物：播放「你挑选了：<礼物名称>」；礼物名称未缓存时先弹进度条再播放
  function playGiftPickSafe(name) {
    const url = Speaker.giftAudio(name);
    if (!url || Resource.getBlobUrl(url)) {
      Speaker.playGiftPick(name);
      return;
    }
    const endLoading = beginGiftLoading(name, 150);
    Resource.preload([url]).then(() => {
      endLoading();
      Speaker.playGiftPick(name);
    });
  }

  // 神秘礼物打开：播放「拆开礼物，你获得了：<礼物名称>」；礼物名称未缓存时先弹进度条再播放
  function playMysteryOpenSafe(name) {
    const url = Speaker.giftAudio(name);
    if (!url || Resource.getBlobUrl(url)) {
      Speaker.playMysteryOpen(name);
      return;
    }
    const endLoading = beginGiftLoading(name, 150);
    Resource.preload([url]).then(() => {
      endLoading();
      Speaker.playMysteryOpen(name);
    });
  }

  // 点框外关闭：整块内容沿原路收缩回源田字格并淡出；
  // 从写字页打开时刷新次数与推荐字，再从原格子逐颗飞出本轮获得的星星
  function closeTraceModal() {
    const overlay = $("#trace-modal");
    if (overlay.classList.contains("hidden") || traceModalBusy) return;
    traceModalBusy = true;
    cancelTraceCloseCountdown();
    const reward = traceReward;
    const rewardRect = reward && reward.cell ? reward.cell.getBoundingClientRect() : null;
    traceReward = null;
    TraceView.close();
    const inner = $("#trace-modal-inner");
    overlay.classList.remove("active");
    if (traceModalFrom) {
      inner.style.transform = `translate(${traceModalFrom.dx}px, ${traceModalFrom.dy}px) scale(0.3)`;
      inner.style.opacity = "0";
    }
    traceModalFrom = null;
    setTimeout(() => {
      overlay.classList.add("hidden");
      inner.style.transform = "";
      inner.style.opacity = "";
      traceModalBusy = false;
      if (writingVolume && !views.writing.classList.contains("hidden")) {
        renderWriting(writingVolume);
        if (reward && rewardRect && reward.stars) playWritingStars(rewardRect, reward.stars);
      }
    }, 320);
  }

  /* ---------- 应用设置 ---------- */
  function renderAdmin() {
    const users = Storage.users();
    const box = $("#admin-users");
    box.innerHTML = "";
    if (users.length === 0) {
      box.innerHTML = `<p class="admin-tip">还没有小朋友，点下面按钮新增。</p>`;
    }
    users.forEach((u) => {
      const row = document.createElement("div");
      row.className = "admin-user";
      const name = document.createElement("span");
      name.className = "admin-user-name";
      name.textContent = u.name;
      const del = document.createElement("button");
      del.className = "btn btn-danger btn-small";
      del.textContent = "删除";
      del.dataset.id = u.id;
      row.append(name, del);
      box.appendChild(row);
    });
    refreshClickSound();
    refreshUiFont();
    refreshFullscreen();
    show("admin");
    updateScrollFade($("#admin-scroll"));
  }

  /* ---------- 练习设置（按小朋友独立保存） ---------- */
  function renderSettings() {
    const user = Storage.currentUser();
    $("#settings-owner").textContent = user ? `${user.name} 的练习设置` : "";
    refreshSettings(user);
    show("settings");
    updateScrollFade($("#settings-scroll"));
  }

  // 读取该小朋友的设置并回填按钮与题数
  function refreshSettings(user) {
    const id = user ? user.id : Storage.currentId();
    const opt = Storage.quizOptions(id);
    $("#set-options")
      .querySelectorAll("button")
      .forEach((b) => b.classList.toggle("active", Number(b.dataset.v) === opt));
    $("#set-count").value = Storage.quizCount(id);
    $("#set-newlimit").value = Storage.dailyNewLimit(id);
    const order = Storage.quizOrder(id);
    $("#set-order")
      .querySelectorAll("button")
      .forEach((b) => b.classList.toggle("active", b.dataset.v === order));
    const level = Storage.traceLevel(id);
    $("#set-trace-level")
      .querySelectorAll("button")
      .forEach((b) => b.classList.toggle("active", b.dataset.v === level));
    $("#set-trace-limit").value = Storage.traceLimit(id);
    const scope = Storage.writingScope(id);
    $("#set-writing-scope")
      .querySelectorAll("button")
      .forEach((b) => b.classList.toggle("active", b.dataset.v === scope));
  }

  /* ---------- 通用单字详情页 ---------- */
  // 其他页面想展示某个字时都可复用 openCharCard(entry, { onBack })
  let cardEntry = null;
  let cardOnBack = null;

  function openCharCard(entry, opts) {
    cardEntry = entry;
    cardOnBack = (opts && opts.onBack) || null;
    $("#btn-card-back").classList.toggle("hidden", !cardOnBack);
    $("#card-words").textContent = entry.words ? `「${displayText(entry.words)}」` : "";
    const cardNote = displayText(entry.note);
    $("#card-note").textContent = cardNote;
    $("#card-note").classList.toggle("hidden", !cardNote);
    const grid = $("#card-grid");
    grid.innerHTML = "";
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML = `<span class="pinyin">${entry.pinyin || ""}</span><span class="char">${
      entry.char || ""
    }</span>`;
    grid.appendChild(card);
    show("card");
  }

  /* ---------- 练习记录 ---------- */
  // 当前记录页里每个可点击汉字对应的字库条目
  let historyEntries = [];
  let historyTab = "record"; // 记录页当前标签：record（默认）/ stats
  let historyMode = "read"; // 进入记录页时固定为认字 / 写字，详情返回后保持不变
  let statsEntries = []; // 统计页每个可点击错字对应的字库条目

  // 每条作答记录自带拼音、组词与注解，直接取出展示
  function entryOfAnswer(a) {
    return { char: a.c, pinyin: a.pinyin, words: a.words, note: a.note };
  }

  // 从选册页进入时根据胶囊模式展示对应记录，并总是回到「记录」标签
  function openHistory() {
    historyMode = Storage.learnMode();
    historyTab = "record";
    renderHistory();
  }

  // 按当前模式和标签渲染：认字 / 写字，记录列表 / 统计面板
  function renderHistory() {
    const user = Storage.currentUser();
    const isWriting = historyMode === "write";
    $("#history-owner").textContent = user
      ? `${user.name} 的${isWriting ? "写字" : "认字"}练习记录`
      : "";
    const list = isWriting ? Storage.loadTraceHistory() : Storage.loadHistory();
    const isStats = historyTab === "stats";
    document.querySelectorAll("#history-tab .setting-switch-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.v === historyTab);
    });
    // 写字没有对错与星星，认字图例和「汉字」开关只在认字记录列表显示
    $("#history-toolbar").classList.toggle("hidden", isStats || isWriting);
    const box = $("#history-list");
    if (isWriting) {
      if (isStats) renderTraceStats(box, list);
      else renderTraceRecordList(box, list);
    } else if (isStats) {
      renderStats(box, list);
    } else {
      renderRecordList(box, list);
    }
    // 当前模式的进度或记录任一存在就保留「清除记录」
    const hasData = isWriting
      ? list.length > 0 || Object.keys(Storage.traceCounts()).length > 0
      : list.length > 0 || Object.keys(Storage.loadAll()).length > 0;
    $("#btn-reset").classList.toggle("hidden", !hasData);
    show("history");
    updateScrollFade($("#history-list"));
  }

  function renderRecordList(box, list) {
    const reversed = list.slice().reverse(); // 最近一次在最上面
    historyEntries = [];
    if (reversed.length === 0) {
      box.innerHTML = `<p class="history-empty">还没有练习记录，快去练一组吧！</p>`;
      return;
    }
    box.innerHTML = reversed
      .map((r) => {
        const d = new Date(r.date);
        const when = `${d.getMonth() + 1}月${d.getDate()}日 ${String(
          d.getHours()
        ).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}${
          r.volume ? ` · ${r.volume}` : ""
        }`;
        // 星星不用数字，得几颗就画几颗
        const stars =
          r.stars > 0
            ? `<span class="history-stars">${"⭐".repeat(r.stars)}</span>`
            : `<span class="history-stars none">还没有星星</span>`;
        // 本组学过的字：绿色答对、红色答错；每个字都可点击查看详情
        const chars = r.chars
          .map((a) => {
            const idx = historyEntries.length;
            historyEntries.push(entryOfAnswer(a));
            return `<button class="hchar ${a.ok ? "ok" : "no"}" data-idx="${idx}">${
              a.c
            }</button>`;
          })
          .join("");
        const charsRow = chars
          ? `<div class="history-chars">${chars}</div>`
          : `<div class="history-chars"><span class="history-chars-empty">本组没有作答记录</span></div>`;
        return `<div class="history-item">
          <div class="history-head"><span class="history-date">${when}</span>${stars}</div>
          ${charsRow}
        </div>`;
      })
      .join("");
  }

  // 写字记录按天汇总：一天一条，日期下面是当天临摹过的所有字（同一个字只出现一次）
  function renderTraceRecordList(box, list) {
    historyEntries = [];
    if (list.length === 0) {
      box.innerHTML = `<p class="history-empty">还没有写字记录，完整临摹一个字后会显示在这里！</p>`;
      return;
    }
    // 按本地日期分组；记录按时间先后追加，这里再按日期倒序排，最近的一天在最上面
    const groups = [];
    const index = new Map();
    list.forEach((r) => {
      const d = new Date(r.date);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      let g = index.get(key);
      if (!g) {
        g = { time: d.getTime(), date: d, items: [] };
        index.set(key, g);
        groups.push(g);
      }
      g.time = Math.max(g.time, d.getTime());
      g.items.push(r);
    });
    groups.sort((a, b) => b.time - a.time);
    box.innerHTML = "";
    groups.forEach((g) => {
      // 当天练过的字：同一个字只占一个格子，重复临摹次数记在提示里
      const seen = new Map();
      const chars = [];
      g.items.forEach((r) => {
        const hit = seen.get(r.char);
        if (hit) {
          hit.times += 1;
          hit.last = r;
          return;
        }
        const rec = { char: r.char, times: 1, last: r };
        seen.set(r.char, rec);
        chars.push(rec);
      });

      const item = document.createElement("div");
      item.className = "history-item";
      const head = document.createElement("div");
      head.className = "history-head";
      const date = document.createElement("span");
      date.className = "history-date";
      date.textContent = `${g.date.getMonth() + 1}月${g.date.getDate()}日`;
      const sum = document.createElement("span");
      sum.className = "history-day-sum";
      sum.textContent = `${g.items.length} 次 · ${chars.length} 个字`;
      head.append(date, sum);

      const row = document.createElement("div");
      row.className = "history-chars";
      chars.forEach((rec) => {
        const entry = charEntryOf(rec.char);
        const idx = historyEntries.length;
        historyEntries.push({
          char: rec.char,
          pinyin: entry.pinyin || "",
          words: entry.words || "",
          note: entry.note || "",
        });
        const button = document.createElement("button");
        button.className = "hchar write";
        button.dataset.idx = idx;
        button.textContent = rec.char;
        const repeat = rec.times > 1 ? `，当天 ${rec.times} 次` : "";
        button.title = `查看「${rec.char}」的详情（累计第 ${rec.last.count} 次${repeat}）`;
        row.appendChild(button);
      });
      item.append(head, row);
      box.appendChild(item);
    });
  }

  // 写字统计：累计数据来自现有次数，今日数据来自逐字历史
  function renderTraceStats(box, history) {
    const counts = Storage.traceCounts();
    const nums = Object.keys(counts)
      .map((char) => counts[char])
      .filter((n) => Number.isInteger(n) && n > 0);
    const total = nums.reduce((sum, n) => sum + n, 0);
    const today = history.filter((r) => r.date >= Storage.todayStart()).length;
    const limit = Storage.traceLimit();
    const reached = nums.filter((n) => n >= limit).length;
    if (total === 0 && history.length === 0) {
      box.innerHTML = `<p class="history-empty">还没有写字数据，快去临摹一个字吧！</p>`;
      return;
    }
    const cards = [
      { value: `${total}<small>遍</small>`, label: "累计临摹", hint: "所有完整临摹次数" },
      { value: `${nums.length}<small>字</small>`, label: "练过的字", hint: "至少完整写过一遍" },
      { value: `${today}<small>遍</small>`, label: "今日临摹", hint: "今天完成的遍数" },
      { value: `${reached}<small>字</small>`, label: "达到阈值", hint: `当前换字阈值 ${limit} 次` },
    ];
    box.innerHTML = `<div class="stats-grid">${cards
      .map(
        (c) => `<div class="stats-card">
          <span class="stats-value">${c.value}</span>
          <span class="stats-label">${c.label}</span>
          <span class="stats-hint">${c.hint}</span>
        </div>`
      )
      .join("")}</div>`;
  }

  // 字库条目索引：把进度里的「汉字|拼音」还原成可打开详情页的条目
  let charEntryIndex = null;
  function charEntryOf(char) {
    if (!charEntryIndex) {
      charEntryIndex = new Map();
      (window.VOLUMES || []).forEach((v) => {
        (v.entries || []).forEach((e) => {
          if (!charEntryIndex.has(e.char)) charEntryIndex.set(e.char, e);
        });
      });
    }
    return charEntryIndex.get(char) || { char, pinyin: "", words: "", note: "" };
  }

  function renderStats(box, history) {
    const progress = Storage.loadAll();
    const now = Date.now();

    // 多音字按汉字合并：答对/答错求和，等级取最高，任一读音到期即算到期
    const chars = new Map();
    Object.keys(progress).forEach((key) => {
      const r = progress[key];
      if (!r) return;
      const c = key.split("|")[0];
      const cur = chars.get(c) || { correct: 0, wrong: 0, level: 0, due: false };
      cur.correct += r.correct || 0;
      cur.wrong += r.wrong || 0;
      cur.level = Math.max(cur.level, r.level || 0);
      if (r.nextReview && r.nextReview <= now) cur.due = true;
      chars.set(c, cur);
    });

    const learned = [];
    const wrongRows = [];
    chars.forEach((r, c) => {
      if (r.correct > 0) learned.push(r);
      if (r.wrong > 0) wrongRows.push({ char: c, wrong: r.wrong });
    });
    wrongRows.sort((a, b) => b.wrong - a.wrong);

    // 首答正确率只看练习记录里真正作答的题：跳过、求助不计入
    let answered = 0;
    let firstOk = 0;
    history.forEach((r) => {
      (r.chars || []).forEach((a) => {
        answered += 1;
        if (a.ok) firstOk += 1;
      });
    });

    if (learned.length === 0 && history.length === 0) {
      box.innerHTML = `<p class="history-empty">还没有学习数据，快去练一组吧！</p>`;
      return;
    }

    const stars = history.reduce((sum, r) => sum + (r.stars || 0), 0);
    const rate = answered ? Math.round((firstOk / answered) * 100) : null;
    const cards = [
      {
        value: `${learned.length}<small>字</small>`,
        label: "学过的字",
        hint: "首次答对过的字",
      },
      {
        value: rate === null ? "—" : `${rate}<small>%</small>`,
        label: "首答正确率",
        hint: answered ? `${firstOk} / ${answered} 题` : "还没有作答",
      },
      {
        value: `${wrongRows.length}<small>个</small>`,
        label: "出错的字",
        hint: wrongRows.length ? "按错误次数排序" : "保持下去",
      },
      {
        value: `${history.length}<small>组</small>`,
        label: "练习组数",
        hint: `⭐ ${stars}`,
      },
    ];
    const gridHtml = `<div class="stats-grid">${cards
      .map(
        (c) => `<div class="stats-card">
          <span class="stats-value">${c.value}</span>
          <span class="stats-label">${c.label}</span>
          <span class="stats-hint">${c.hint}</span>
        </div>`
      )
      .join("")}</div>`;

    // 掌握程度：初学 0~1 级 / 熟悉 2~3 级 / 掌握 4~6 级
    const mastery = [0, 0, 0];
    learned.forEach((r) => {
      mastery[r.level <= 1 ? 0 : r.level <= 3 ? 1 : 2] += 1;
    });
    const totalLearned = learned.length;
    const pct = (n) => (totalLearned ? (n / totalLearned) * 100 : 0);
    const due = learned.filter((r) => r.due).length;
    const masteryHtml = `<section class="stats-block">
      <h2 class="stats-title">掌握程度</h2>
      <div class="mastery-bar">
        <span class="mastery-seg low" style="width:${pct(mastery[0]).toFixed(1)}%"></span>
        <span class="mastery-seg mid" style="width:${pct(mastery[1]).toFixed(1)}%"></span>
        <span class="mastery-seg high" style="width:${pct(mastery[2]).toFixed(1)}%"></span>
      </div>
      <div class="mastery-legend">
        <span class="mastery-item"><i class="mastery-dot low"></i>初学 <b>${mastery[0]}</b></span>
        <span class="mastery-item"><i class="mastery-dot mid"></i>熟悉 <b>${mastery[1]}</b></span>
        <span class="mastery-item"><i class="mastery-dot high"></i>掌握 <b>${mastery[2]}</b></span>
      </div>
      <p class="stats-note">到期待复习 <b>${due}</b> 字</p>
    </section>`;

    // 易错字：错误次数从多到少，点击进入单字详情
    statsEntries = wrongRows.map((row) => {
      const e = charEntryOf(row.char);
      return { char: row.char, pinyin: e.pinyin, words: e.words, note: e.note || "" };
    });
    const wrongHtml = wrongRows.length
      ? `<div class="stats-wrong">${wrongRows
          .map(
            (row, i) =>
              `<button class="stats-wchar" data-idx="${i}" title="错 ${row.wrong} 次">${
                row.char
              }<span class="stats-badge">${row.wrong}</span></button>`
          )
          .join("")}</div>`
      : `<p class="stats-empty">还没有出错的字，真棒！</p>`;
    const wrongHtmlSection = `<section class="stats-block">
      <h2 class="stats-title">出错的字</h2>
      ${wrongHtml}
    </section>`;

    // 首答正确率：最近 7 组（逐组）+ 最近 7 天（按天合并）
    let trendSection = "";
    if (history.length > 0) {
      const col = (label, ok, total, title) => {
        const value = total ? Math.round((ok / total) * 100) : null;
        return `<div class="trend-col" title="${title}">
          <span class="trend-value">${value === null ? "—" : `${value}%`}</span>
          <span class="trend-track"><span class="trend-bar${
            value === null ? " empty" : ""
          }" style="height:${value === null ? 0 : Math.max(value, 4)}%"></span></span>
          <span class="trend-label">${label}</span>
        </div>`;
      };

      // 逐组：最近 7 组，每组一根柱子
      const recent = history.slice(-7);
      const groupCols = recent
        .map((r) => {
          const d = new Date(r.date);
          const answers = r.chars || [];
          const ok = answers.filter((a) => a.ok).length;
          return col(
            `${d.getMonth() + 1}/${d.getDate()}`,
            ok,
            answers.length,
            `${ok} / ${answers.length} 题首答正确`
          );
        })
        .join("");

      // 按天：最近 7 个自然日，同一天的多组练习合并计算
      const dayMap = new Map();
      history.forEach((r) => {
        const d = new Date(r.date);
        d.setHours(0, 0, 0, 0);
        const ts = d.getTime();
        const cur = dayMap.get(ts) || { ok: 0, total: 0 };
        (r.chars || []).forEach((a) => {
          cur.total += 1;
          if (a.ok) cur.ok += 1;
        });
        dayMap.set(ts, cur);
      });
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const dayCols = [];
      for (let i = 6; i >= 0; i -= 1) {
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        const v = dayMap.get(d.getTime()) || { ok: 0, total: 0 };
        const label = i === 0 ? "今天" : `${d.getMonth() + 1}/${d.getDate()}`;
        dayCols.push(col(label, v.ok, v.total, `${v.ok} / ${v.total} 题首答正确`));
      }

      trendSection = `<section class="stats-block">
        <h2 class="stats-title">首答正确率</h2>
        <p class="stats-subtitle">最近 7 组</p>
        <div class="trend-chart">${groupCols}</div>
        <p class="stats-subtitle">最近 7 天</p>
        <div class="trend-chart">${dayCols.join("")}</div>
      </section>`;
    }

    box.innerHTML = gridHtml + masteryHtml + wrongHtmlSection + trendSection;
  }

  /* ---------- 练习 ---------- */
  let enteringVolume = false; // 加载遮罩显示期间忽略重复点册

  // 加载进度条前端的小图标（会一颠一颠地往前跑）：可自由增删，每次加载随机取一个
  const LOADING_ICONS = ["🚗", "🚕", "🚓", "🛺", "🚌", "🦖", "🐢", "🐌", "🐠", "🚴"];

  function showLoading(title) {
    // 每次显示加载页随机换一个图标，避免每次都一样
    const icons = LOADING_ICONS.length ? LOADING_ICONS : ["🚗"];
    const icon = $("#loading-icon");
    icon.classList.remove("loading-icon-out", "loading-icon-in"); // 清掉可能残留的换装动画
    loadingIconSwapping = false; // 上一次换装若因遮罩提前隐藏而中断，这里重置
    icon.textContent = icons[Math.floor(Math.random() * icons.length)];
    $("#loading-title").textContent = title;
    $("#loading-fill").style.width = "0%";
    icon.style.left = "0%";
    $("#loading-count").textContent = "0 / 0";
    $("#loading-mask").classList.remove("hidden");
  }

  function updateLoading(done, total) {
    const pct = total ? Math.round((done / total) * 100) : 100;
    $("#loading-fill").style.width = `${pct}%`;
    $("#loading-icon").style.left = `${pct}%`; // 小图标跟着进度前端走
    $("#loading-count").textContent = `${done} / ${total}`;
  }

  function hideLoading() {
    $("#loading-mask").classList.add("hidden");
  }

  // 点击进度条上的小图标：随机换一个（不与当前相同），
  // 旧图标缩小淡出 → 新图标从小放大到略大于正常尺寸 → 回弹到正常，然后恢复跑动动画
  let loadingIconSwapping = false;

  function nextLoadingIcon(current) {
    const icons = LOADING_ICONS.length ? LOADING_ICONS : ["🚗"];
    if (icons.length <= 1) return icons[0];
    let next = current;
    while (next === current) {
      next = icons[Math.floor(Math.random() * icons.length)];
    }
    return next;
  }

  $("#loading-icon").addEventListener("click", () => {
    const icon = $("#loading-icon");
    if (loadingIconSwapping) return; // 动画进行中忽略重复点击
    loadingIconSwapping = true;
    icon.classList.add("loading-icon-out");
  });

  $("#loading-icon").addEventListener("animationend", (e) => {
    const icon = e.currentTarget;
    if (e.animationName === "loading-icon-out") {
      // 旧图标已收缩淡出：换成新图标，接着播放放大回弹
      icon.classList.remove("loading-icon-out");
      icon.textContent = nextLoadingIcon(icon.textContent);
      void icon.offsetWidth; // 强制重排，让下一段动画从头开始
      icon.classList.add("loading-icon-in");
    } else if (e.animationName === "loading-icon-in") {
      // 新图标已恢复到正常尺寸：清掉类名，交还给跑动动画
      icon.classList.remove("loading-icon-in");
      loadingIconSwapping = false;
    }
  });

  // 点册后只预加载第一题的语音，就绪即进入练习页；
  // 之后每出一题就后台预取下一题（prefetchUpcoming）
  function enterVolume(user, volume) {
    if (enteringVolume) return;
    // 该小朋友自己配置的候选字数 / 每组题数
    const uid = user ? user.id : Storage.currentId();
    const optionCount = Storage.quizOptions(uid);
    const questions = Quiz.buildSession(Storage.quizCount(uid), volume.entries, optionCount);
    if (questions.length === 0) return;
    enteringVolume = true;
    // 全部资源已缓存时可能瞬间完成，延迟一点再显示遮罩，避免进度条一闪而过
    let loadingShown = false;
    const showTimer = setTimeout(() => {
      loadingShown = true;
      showLoading(`正在准备「${volume.title}」`);
    }, 150);
    // 失败或超过 8 秒的文件会退回原始地址，同样计入进度，不会卡在加载页
    Speaker.preloadAll(Speaker.entryUrls(questions[0].target), updateLoading).then(() => {
      clearTimeout(showTimer);
      enteringVolume = false;
      if (loadingShown) hideLoading();
      startSession(user, volume, questions, optionCount);
    });
  }

  function startSession(user, volume, questions, optionCount) {
    if (questions.length === 0) return;
    // 换组时先作废旧代次并清掉上一组可能挂起的回调
    clearSessionTimers();
    session.gen += 1;
    Object.assign(session, {
      queue: questions,
      total: questions.length,
      done: 0,
      stars: 0,
      streak: 0,
      firstTryCorrect: 0,
      newLearned: [],
      answers: [],
      firstQuestion: true,
      userId: user ? user.id : "",
      userName: user ? user.name : "",
      volumeId: String(volume.id), // 结束页“继续答题”时回到同一册
      volume: volume.title,
      optionCount,
      current: null,
    });
    show("quiz");
    refreshQuizTools(); // 恢复该小朋友上次的顶部按钮展开状态
    nextQuestion(); // 第一题语音已由 enterVolume 预加载；后续题目由滑窗预取接力
    // 首次进入必须量一次尺寸；下一帧再量一次，避开手机浏览器地址栏/字体回流的时序差
    applyGridLayout();
    requestAnimationFrame(() => {
      if (!views.quiz.classList.contains("hidden")) applyGridLayout();
    });
  }

  // 本题只计一次进度：答对、跳过、求助后点对都会调用
  function markDone(q) {
    if (q.counted) return;
    q.counted = true;
    session.done += 1;
  }

  // 清掉本组练习挂起的全部延时回调。跳题、退出或重新组卷时必须调用，
  // 否则上一组的回调会在后台继续出题、朗读，甚至重复写入练习记录
  function clearSessionTimers() {
    clearTimeout(session.timer);
    clearTimeout(session.delayTimer);
    clearTimeout(session.guardTimer);
    session.timer = session.delayTimer = session.guardTimer = null;
  }

  // 后台预取下一题的语音（单字/组词/注解）：
  // 本题讲解播完后孩子还要作答，这段时间足够把下一题下完，下一题通常不必等进度条
  function prefetchUpcoming() {
    const next = session.queue[0];
    if (next) Speaker.preload(Speaker.entryUrls(next.target));
  }

  function nextQuestion(options) {
    if (session.queue.length === 0) {
      // 本组结束：清空当前题，避免已结算的旧题继续被延时回调当作“仍在作答”
      session.current = null;
      renderResult();
      return;
    }
    const q = session.queue.shift();
    // 先记下待出的题，加载语音期间关闭页面也能从这一题继续
    session.current = q;
    saveResume("quiz", { current: q, queue: session.queue });
    if (options && options.preview) {
      // 恢复预览：先安静地画出题目，等孩子点「欢迎回来」后再加载语音
      beginQuestion(q, { silent: true });
      resumeWelcomeTask = () => activateRestoredQuiz(q);
      return;
    }
    const gen = session.gen; // 加载期间若退出/换组，作废旧回调
    // 本题资源未就绪时显示遮罩，加载完才出题；出题后已预取下一题，绝大多数情况瞬间完成、遮罩根本不出现
    let loadingShown = false;
    const showTimer = setTimeout(() => {
      loadingShown = true;
      showLoading("正在准备本题资源");
    }, 150);
    Speaker.preloadAll(Speaker.entryUrls(q.target), updateLoading).then(() => {
      clearTimeout(showTimer);
      if (gen !== session.gen) return;
      if (loadingShown) hideLoading();
      beginQuestion(q);
      prefetchUpcoming(); // 出题即预取下一题；本题音频已在 blob 里，不占网络
    });
  }

  // 换题时田字格退场动画时长（与 CSS 的 card-out 保持一致）
  const CARD_OUT_MS = 260;

  function beginQuestion(q, options) {
    const silent = !!(options && options.silent);
    q.locked = false;
    session.current = q;
    saveResume("quiz");
    const gen = session.gen;
    const isFirst = session.firstQuestion;
    session.firstQuestion = false;
    const grid = $("#grid");

    const render = () => {
      if (gen !== session.gen || session.current !== q) return;

      // 题号并入底部信息行：小朋友 · 册名 · 第 x/x 题
      $("#quiz-user").textContent =
        `${session.userName} · ${session.volume} · 第 ${Math.min(session.done + 1, session.total)}/${session.total} 题`;
      setStars(session.stars, false);
      // 第一行组词（用「」包起来），第二行注解；拼音标注只给语音脚本，展示时去掉
      const words = displayText(q.target.words);
      $("#hint-words").textContent = words ? `「${words}」` : "";
      const hintNote = displayText(q.target.note);
      $("#hint-note").textContent = hintNote;
      $("#hint-note").classList.toggle("hidden", !hintNote);
      $("#btn-help").classList.remove("used"); // 新题目重新允许求助

      grid.classList.remove("locked", "helping", "leaving");
      grid.innerHTML = "";
      q.options.forEach((opt, i) => {
        const card = document.createElement("div");
        // card-in：由小变大、由透明到清晰，按序号依次浮现
        const wasWrong = q.wrongOptions && q.wrongOptions.includes(Quiz.keyOf(opt));
        // 恢复选错卡片时保留淡红与禁点状态，wrong-restored 用于避免重播抖动
        card.className = wasWrong
          ? "card card-in wrong dimmed wrong-restored"
          : "card card-in";
        card.style.setProperty("--card-in-delay", `${i * 35}ms`);
        card.dataset.key = Quiz.keyOf(opt); // 多音字：字同音不同是不同卡片
        card.dataset.char = opt.char;
        card.innerHTML = `<span class="pinyin">${opt.pinyin}</span><span class="char">${opt.char}</span>`;
        card.addEventListener("click", (e) => onPick(card, opt, q, e));
        // 鼠标悬停高亮卡片时播放轻音效；触屏的 pointerenter 不触发
        card.addEventListener("pointerenter", (e) => {
          if (e.pointerType === "mouse" && !q.locked) Sound.play("hover");
        });
        grid.appendChild(card);
      });

      fitGridToHint(); // 组词/注解文字换行导致提示条变高时，立即缩小田字格

      // 恢复已求助的题目时，重新展示正确答案与引导，但不重新计分
      if (q.helped) {
        q.helped = false;
        if (silent) {
          // 预览阶段安静地亮出答案，等孩子点「欢迎回来」后再补欢迎语
          requestAnimationFrame(() => {
            if (gen === session.gen && session.current === q) useHelp({ silent: true });
          });
        } else {
          useHelp();
        }
      } else if (!silent) {
        Speaker.readQuestion(q.target, { welcome: isFirst, name: session.userName });
      }
    };

    // 上一题的田字格先由大到小、逐渐淡化退场，播完再换上新题；
    // 本组第一题没有旧卡片，直接出题
    const leaving = grid.querySelectorAll(".card");
    if (leaving.length && !isFirst && !prefersReducedMotion()) {
      grid.classList.add("leaving");
      leaving.forEach((card) => card.classList.add("card-out"));
      setTimeout(render, CARD_OUT_MS);
    } else {
      render();
    }
  }

  // 作答后记录已写入：correct==1 且 wrong==0 说明是第一次接触的新字
  function isNewChar(key) {
    const r = Storage.loadAll()[key];
    return r && r.correct === 1 && r.wrong === 0;
  }

  /* ---------- 通用「手指引导 + 水波」特效 ---------- */
  // 手指 SVG：指尖位于顶部，宽度由调用方决定
  const HAND_SVG =
    '<svg viewBox="0 0 64 80" aria-hidden="true">' +
    '<rect x="26" y="3" width="14" height="44" rx="7" fill="#f5ad63"/>' +
    '<rect x="5" y="37" width="14" height="22" rx="7" transform="rotate(-22 12 48)" fill="#f5ad63"/>' +
    '<rect x="13" y="33" width="38" height="33" rx="15" fill="#f5ad63"/>' +
    '<rect x="16" y="63" width="32" height="9" rx="4.5" fill="#8ecfe0"/>' +
    "</svg>";

  let fingerGuideLayer = null;

  function hideFingerGuide() {
    if (fingerGuideLayer) {
      fingerGuideLayer.remove();
      fingerGuideLayer = null;
    }
  }

  // 通用接口：传入起点坐标、终点坐标、水波直径、手指宽度，即可在任意位置播放引导特效
  // container 默认 document.body（坐标为视口坐标）；传入元素时坐标相对该元素，特效随元素一起移动
  function showFingerGuide({
    from,
    to,
    rippleSize,
    fingerSize,
    container = document.body,
    color = "87, 166, 90",
  } = {}) {
    hideFingerGuide();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;

    const layer = document.createElement("div");
    layer.className = "finger-guide-layer";
    if (container === document.body) layer.classList.add("is-fixed");
    layer.setAttribute("aria-hidden", "true");
    layer.style.setProperty("--guide-color", color);
    layer.style.setProperty("--ripple-size", `${rippleSize}px`);
    layer.style.setProperty("--finger-size", `${fingerSize}px`);
    layer.style.setProperty("--hand-left", `${to.x - fingerSize / 2}px`);
    // 让食指（手指区域）的中心对准终点，而不是用指尖对准，视觉上整体略微上移
    // 0.20 = 食指中心在 SVG 中的高度占比
    layer.style.setProperty("--hand-top", `${to.y - fingerSize * 0.20}px`);
    layer.style.setProperty("--from-dx", `${from.x - to.x}px`);
    layer.style.setProperty("--from-dy", `${from.y - to.y}px`);

    const ripple = document.createElement("span");
    ripple.className = "finger-guide-ripple";
    ripple.style.left = `${to.x}px`;
    ripple.style.top = `${to.y}px`;
    for (let i = 0; i < 3; i++) {
      const ring = document.createElement("span");
      ring.className = "finger-guide-ring";
      ripple.appendChild(ring);
    }
    layer.appendChild(ripple);

    const hand = document.createElement("span");
    hand.className = "finger-guide-hand";
    hand.innerHTML = HAND_SVG;
    layer.appendChild(hand);

    container.appendChild(layer);
    fingerGuideLayer = layer;
    return layer;
  }

  window.FingerGuide = { show: showFingerGuide, hide: hideFingerGuide };

  // 「帮帮我」：正确答案移到屏幕中央并放大，其余卡片淡出，同时播放提示语
  // 揭示后必须由孩子自己点中正确卡片才进入下一题（本题不计分）
  function useHelp(options) {
    const q = session.current;
    if (!q || q.locked || q.helped) return; // 已作答或已求助过，忽略
    q.helped = true;
    session.streak = 0; // 求助后本题不算首次答对，连续链中断
    saveResume("quiz");
    clearSessionTimers();
    $("#btn-help").classList.add("used");
    if (!(options && options.silent)) {
      Sound.play("help");
      Speaker.help();
    }

    const targetKey = Quiz.keyOf(q.target);
    const grid = $("#grid");
    let targetCard = null;
    grid.classList.add("helping");
    grid.querySelectorAll(".card").forEach((c) => {
      if (c.dataset.key === targetKey) {
        c.classList.add("help-target");
        targetCard = c;
      } else {
        c.classList.add("help-fade");
      }
    });
    if (!targetCard) return;
    // 小手从田字格下方滑上来，指尖点中中心后轻点，同时中心向外扩散三层同心水波
    const cardW = targetCard.offsetWidth;
    const cardH = targetCard.offsetHeight;
    showFingerGuide({
      container: targetCard,
      from: { x: cardW / 2, y: cardH / 2 + cardW * 0.64 },
      to: { x: cardW / 2, y: cardH / 2 },
      rippleSize: cardW * 0.36,
      fingerSize: cardW * 0.24,
    });
    // 读取一次位置会强制提交上面的初始状态，再写入位移，动画才会从原位平滑开始
    const rect = targetCard.getBoundingClientRect();
    // 移到田字格舞台的中心（而不是整个视口中心），与新的居中布局保持一致
    const stageRect = quizStage.getBoundingClientRect();
    // 小屏时自动收小放大幅度，保证放大后的卡片仍完整落在舞台内
    const scale = Math.max(
      1,
      Math.min(1.5, (stageRect.width - 16) / rect.width, (stageRect.height - 16) / rect.height)
    );
    const dx = stageRect.left + stageRect.width / 2 - (rect.left + rect.width / 2);
    const dy = stageRect.top + stageRect.height / 2 - (rect.top + rect.height / 2);
    targetCard.style.transform = `translate(${dx}px, ${dy}px) scale(${scale})`;
  }

  function onPick(card, opt, q, evt) {
    if (q.locked) return;
    if (card.classList.contains("wrong")) return; // 已选错的卡片不再响应
    // 已用「帮帮我」：只有点中正确卡片才继续，本题按跳过处理（不计分、不记录对错）
    if (q.helped) {
      if (Quiz.keyOf(opt) === Quiz.keyOf(q.target)) {
        markDone(q);
        nextQuestion();
      }
      return;
    }

    const targetKey = Quiz.keyOf(q.target);
    const isCorrect = Quiz.keyOf(opt) === targetKey;

    // 选错：这张卡片晃动几下后变淡并禁用，本题继续；每次选错都计入复习权重
    if (!isCorrect) {
      q.wrongPicks = (q.wrongPicks || 0) + 1;
      const optionKey = Quiz.keyOf(opt);
      q.wrongOptions = q.wrongOptions || [];
      if (!q.wrongOptions.includes(optionKey)) q.wrongOptions.push(optionKey);
      session.streak = 0; // 选错即中断「连续首次答对」
      Storage.recordAnswer(targetKey, false);
      saveResume("quiz");
      Sound.play("wrong");
      card.classList.add("wrong");
      setTimeout(() => card.classList.add("dimmed"), 450); // 抖动结束再变淡
      return;
    }

    // 选对：锁定整组、其余卡片变淡、冒星星、播放夸奖语音，随后自动下一题
    q.locked = true;
    $("#grid").classList.add("locked");
    Sound.play("pick");
    card.classList.add("correct");
    $("#grid")
      .querySelectorAll(".card")
      .forEach((c) => {
        if (c !== card) c.classList.add("dimmed");
      });
    Sound.play("correct");

    // 首答计分：本题出现过错选就不再加星，但答对时仍播放语音、冒出星星
    const firstTry = !q.wrongPicks;
    if (firstTry) {
      Storage.recordAnswer(targetKey, true);
      session.stars += 1;
      session.streak += 1;
      session.firstTryCorrect += 1;
      if (isNewChar(targetKey)) session.newLearned.push(q.target.char);
      // 烟花从孩子刚才点/摸的位置炸开；键盘触发（坐标 0）时退回卡片中心
      const rect = card.getBoundingClientRect();
      const origin =
        evt && (evt.clientX || evt.clientY)
          ? { x: evt.clientX, y: evt.clientY }
          : { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      // 环绕星星从连续第 2 次首答正确才开始显示：第 1 次不显示，第 2 次 2 颗，之后随连对次数增加
      playFireworks(origin, session.streak >= 2 ? session.streak : 0);
      // 田字格里的星星飞到左上角计数处，抵达时才让数字滚动并弹一下星星图标
      popStar(card, () => setStars(session.stars, true));
    }
    if (!q.counted) {
      session.answers.push({
        c: q.target.char,
        pinyin: q.target.pinyin,
        words: q.target.words,
        note: q.target.note || "",
        ok: firstTry,
      });
      markDone(q);
    }
    saveResume("quiz");

    // 非首次答对（先选错过）：仍在卡片位置弹一下星星，但不计入左上角
    if (!firstTry) popStar(card);

    // 夸奖语音播完再进入下一题；若语音中途被打断（如关闭声音、
    // 播放异常）导致回调不触发，用兜底定时器保证流程不会卡在本页。
    // 所有延时都登记在 session 上，并由会话代次校验：跳题/退出后立即作废，
    // 不会再出现“退出后仍自动出题”或“结束页重复写入记录”
    const gen = session.gen;
    session.delayTimer = setTimeout(() => {
      session.delayTimer = null;
      if (gen !== session.gen || session.current !== q) return;
      let moved = false;
      const go = () => {
        if (moved || gen !== session.gen || session.current !== q) return;
        moved = true;
        clearTimeout(session.guardTimer);
        session.guardTimer = null;
        session.timer = setTimeout(nextQuestion, 600);
      };
      session.guardTimer = setTimeout(go, 6000);
      Speaker.correct(go, session.userName, session.streak);
    }, 400);
  }

  // 左上角星星计数：数量增加时星星图标弹一下，新数字从下往上把旧数字顶掉
  function setStars(next, animate) {
    const wrap = $("#quiz-stars");
    const num = $("#quiz-star-num");
    const icon = wrap.querySelector(".qs-icon");
    const prev = Number(wrap.dataset.count || 0);
    wrap.dataset.count = String(next);
    if (!animate || next <= prev) {
      num.textContent = String(next);
      return;
    }
    icon.classList.remove("bump");
    void icon.offsetWidth; // 强制回流，让弹跳动画重新开始
    icon.classList.add("bump");
    num.innerHTML =
      `<span class="qs-num-out">${prev}</span><span class="qs-num-in">${next}</span>`;
    setTimeout(() => {
      if (wrap.dataset.count === String(next)) num.textContent = String(next);
    }, 320);
  }

  // 从指定矩形中心冒出星星；传入目标与回调时沿用答对后的蓄力飞行动画
  function popStarAt(rect, onArrive, target, extraClass) {
    const fromX = rect.left + rect.width / 2;
    const fromY = rect.top + rect.height / 2;
    const star = document.createElement("div");
    star.className = onArrive ? "star-pop star-fly" : "star-pop";
    if (extraClass) star.classList.add(extraClass);
    star.textContent = "⭐";
    star.style.left = fromX - 32 + "px";
    star.style.top = fromY - 32 + "px";
    if (onArrive) {
      const tRect = target.getBoundingClientRect();
      star.style.setProperty("--dx", `${tRect.left + tRect.width / 2 - fromX}px`);
      star.style.setProperty("--dy", `${tRect.top + tRect.height / 2 - fromY}px`);
    }
    document.body.appendChild(star);
    if (onArrive) {
      star.addEventListener("animationend", () => {
        star.remove();
        onArrive();
      });
    } else {
      setTimeout(() => star.remove(), 1000);
    }
  }

  // 答对时田字格冒出星星：首次答对时飞向左上角计数处，抵达后触发数字滚动；
  // 非首次答对仍在原位弹一下后淡出
  function popStar(card, onArrive) {
    popStarAt(card.getBoundingClientRect(), onArrive, $("#quiz-stars .qs-icon"));
  }

  /* ---------- 烟花特效：首次选对时从点击位置连续绽放 ---------- */
  const FIREWORK_COLORS = ["#ff5252", "#ffca28", "#66bb6a", "#29b6f6", "#ab47bc", "#ff7043"];
  let fwGeneration = 0;
  let fwRaf = 0;

  // 连续首次答对时，让星星绕着烟花炸点旋转（连续第 1 次不显示，从第 2 次起为 2 颗）
  // 数量按面额折算：3 颗星 = 1 颗月亮，3 颗月亮 = 1 颗太阳（即 9 颗星 = 1 颗太阳）
  function spawnOrbitStars(cx, cy, count) {
    // 新一次烟花开始前清掉上一组残留的环绕星星
    document.querySelectorAll(".fw-orbit").forEach((el) => el.remove());
    if (!count) return;
    const tokens = [];
    for (let n = count; n >= 9; n -= 9) tokens.push("☀️");
    count %= 9;
    for (let n = count; n >= 3; n -= 3) tokens.push("🌙");
    count %= 3;
    for (let i = 0; i < count; i++) tokens.push("⭐");
    tokens.forEach((text, i) => {
      const orbit = document.createElement("span");
      orbit.className = "fw-orbit";
      orbit.style.left = `${cx}px`;
      orbit.style.top = `${cy}px`;
      orbit.style.setProperty("--r", `${68 + (i % 2) * 16}px`);
      orbit.style.setProperty("--start", `${(360 / tokens.length) * i}deg`);
      orbit.style.animationDelay = `${i * 0.05}s`;
      const star = document.createElement("span");
      star.className = "fw-orbit-star";
      star.textContent = text;
      orbit.appendChild(star);
      document.body.appendChild(orbit);
      // 烟花约 2 秒结束，之后星星再绕转约 2 秒才消失（含出场错开的时间）
      setTimeout(() => orbit.remove(), 4200 + i * 50);
    });
  }

  function playFireworks(at, orbitCount) {
    const canvas = $("#fx-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // 若上一次烟花还没放完，先停掉它，避免两套动画互相清屏
    const gen = ++fwGeneration;
    if (fwRaf) cancelAnimationFrame(fwRaf);
    // 按屏幕像素密度放大画布，保证高分屏也清晰
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.display = "block";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = FIREWORK_COLORS;
    const cx = at ? at.x : w / 2;
    const cy = at ? at.y : h / 2;
    spawnOrbitStars(cx, cy, orbitCount);
    // 点击位置连放三朵，颜色与力度略有差异，像真的烟花一簇簇炸开
    const bursts = [
      { at: 0, count: 46, min: 220, max: 430, color: 0 },
      { at: 190, count: 38, min: 190, max: 370, color: 1 },
      { at: 360, count: 38, min: 190, max: 350, color: 3 },
    ];
    const particles = [];
    let nextBurst = 0;
    let elapsed = 0;
    let last = performance.now();

    function spawn(burst) {
      // 炸点围绕点击位置轻微偏移，避免三朵完全同心
      const ox = cx + (Math.random() - 0.5) * 40;
      const oy = cy + (Math.random() - 0.5) * 40;
      for (let i = 0; i < burst.count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const power = burst.min + Math.random() * (burst.max - burst.min);
        particles.push({
          x: ox,
          y: oy,
          vx: Math.cos(angle) * power,
          vy: Math.sin(angle) * power,
          life: 0,
          maxLife: 1.1 + Math.random() * 0.5,
          color: colors[(burst.color + (i % 3 === 0 ? 1 : 0)) % colors.length],
          size: 2 + Math.random() * 2.2,
        });
      }
    }

    function frame(now) {
      if (gen !== fwGeneration) return; // 已被新一轮烟花接管
      // 限制单帧步长：切到后台再回来时粒子不会瞬移
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      elapsed += dt * 1000;

      while (nextBurst < bursts.length && elapsed >= bursts[nextBurst].at) {
        spawn(bursts[nextBurst++]);
      }

      // 每帧用透明度递减重绘，形成拖尾
      ctx.clearRect(0, 0, w, h);
      const drag = Math.pow(0.35, dt); // 空气阻力
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        p.vx *= drag;
        p.vy = p.vy * drag + 240 * dt; // 重力
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        ctx.globalAlpha = 1 - p.life / p.maxLife;
        ctx.strokeStyle = p.color;
        ctx.fillStyle = p.color;
        ctx.lineWidth = p.size * 0.9;
        ctx.beginPath();
        ctx.moveTo(p.x - p.vx * 0.02, p.y - p.vy * 0.02);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (nextBurst < bursts.length || particles.length > 0) {
        fwRaf = requestAnimationFrame(frame);
      } else {
        fwRaf = 0;
        canvas.style.display = "none";
        ctx.clearRect(0, 0, w, h);
      }
    }

    fwRaf = requestAnimationFrame(frame);
  }

  /* ---------- 结束页：每颗星星弹出时放一圈小礼花 ---------- */
  let resultFx = null;

  function ensureResultFx() {
    if (!resultFx) {
      resultFx = document.createElement("div");
      resultFx.id = "result-fx";
      document.body.appendChild(resultFx);
    }
    return resultFx;
  }

  function popStarConfetti(star) {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rect = star.getBoundingClientRect();
    if (!rect.width) return; // 页面已切走或星星已被重建
    const layer = ensureResultFx();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    // 彩色纸屑围绕每颗星星炸开一小团烟花
    const count = 26;
    for (let i = 0; i < count; i++) {
      const piece = document.createElement("span");
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const dist = 80 + Math.random() * 90;
      piece.className = "confetti-piece";
      piece.style.left = `${cx}px`;
      piece.style.top = `${cy}px`;
      piece.style.width = `${6 + Math.random() * 4}px`;
      piece.style.height = `${9 + Math.random() * 6}px`;
      piece.style.background = FIREWORK_COLORS[i % FIREWORK_COLORS.length];
      if (i % 3 === 0) piece.style.borderRadius = "50%";
      piece.style.setProperty("--dx", `${Math.cos(angle) * dist}px`);
      piece.style.setProperty("--dy", `${Math.sin(angle) * dist + 28}px`);
      piece.style.setProperty("--rot", `${(Math.random() - 0.5) * 360}deg`);
      layer.appendChild(piece);
      setTimeout(() => piece.remove(), 1200);
    }
  }

  // 与星星弹出的动画延迟对齐，在每颗星弹到最大的时候炸开一圈
  function queueStarConfetti() {
    document.querySelectorAll("#result-stars .result-star").forEach((star, i) => {
      setTimeout(() => popStarConfetti(star), i * 90 + 260);
    });
  }

  /* ---------- 结束页 ---------- */
  let resultResizeFn = null;

  function cleanupResultFx() {
    FingerGuide.hide();
    if (resultResizeFn) { window.removeEventListener("resize", resultResizeFn); resultResizeFn = null; }
  }

  // 只画结束页的静态内容；恢复时复用，避免重复写记录和重播动画
  function paintResult() {
    $("#result-user").textContent = session.userName ? `${session.userName}，你真棒！` : "";
    // 星星逐个画出来，不用数字
    if (session.stars > 0) {
      $("#result-stars").innerHTML = Array.from(
        { length: session.stars },
        (_, i) =>
          `<span class="result-star" style="animation-delay:${(i * 0.09).toFixed(2)}s">⭐</span>`
      ).join("");
    } else {
      $("#result-stars").textContent = "这一组还没有星星，下次加油！";
    }
    // 新学会的字：小田字格样式，绿色底
    const newWrap = $("#result-new");
    if (session.newLearned.length > 0) {
      newWrap.innerHTML =
        `<span class="result-new-label">新学会：</span>` +
        session.newLearned
          .map((c) => `<span class="new-learned-item">${c}</span>`)
          .join("");
    } else {
      newWrap.innerHTML = "";
    }
    // 底部：用户名 · 册名（参考练习页底部信息行）
    $("#result-footer").textContent =
      session.userName && session.volume ? `${session.userName} · ${session.volume}` : "";
  }

  function renderResult() {
    cleanupResultFx();
    Storage.addHistory({
      stars: session.stars,
      total: session.total,
      correct: session.firstTryCorrect,
      chars: session.answers,
      volume: session.volume,
    });
    paintResult();
    // 本组星星数决定礼物挑选次数：5 颗 1 件，6~9 颗 2 件，10 颗及以上 3 件
    giftQuota = giftQuotaFor(session.stars);
    // 本组全对（拿满星星）时才让 GIFTS_FIXED 中的礼物进入礼物袋
    giftAllCorrect = session.total > 0 && session.stars >= session.total;
    giftPicked = [];
    giftClaimed = false;
    giftBag = [];
    giftBagRefreshed = false;
    $("#gift-dialog").classList.add("hidden");
    renderGiftReward();
    show("result");
    // 星星渲染完成后再取位置放礼花，避免量到 0 尺寸
    if (session.stars > 0) {
      queueStarConfetti();
      // 每颗星的 confetti 持续 1.2s，最后一颗起点 (n-1)*90+260ms，再加 200ms 缓冲
      // 烟花全部结束后立即启动小手（语音还在后台播，两者并行）
      const delay = (session.stars - 1) * 90 + 260 + 1400;
      setTimeout(() => {
        if (giftQuota > 0 && giftQuotaFor(session.stars) > 0 && !document.getElementById("view-result").classList.contains("hidden")) {
          showGiftHand();
        }
      }, delay);
    }
    // 语音播放链：done → starsN → [gift] → cheer（独立播，不阻塞小手启动）
    Speaker.result(session.stars, session.userName, { gift: giftQuota > 0 });
  }

  // 礼物提示小手：用通用 FingerGuide 指向 #btn-gift-open，循环滑动 + 水波引导点击。
  // 切页或点击礼物按钮后由 cleanupResultFx 统一清理。
  function showGiftHand() {
    const target = document.getElementById("btn-gift-open");
    if (!target) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // 礼物袋已打开时不显示小手，避免手势盖在弹窗上
    if (!document.getElementById("gift-dialog").classList.contains("hidden")) return;
    cleanupResultFx();

    const t = target.getBoundingClientRect();
    if (!t.width) return;
    const cx = t.left + t.width / 2;
    const cy = t.top + t.height / 2;
    const size = Math.max(64, Math.min(t.width, 110) * 0.45);
    FingerGuide.show({
      color: "242, 165, 65",
      from: { x: cx, y: cy + (window.innerHeight - cy) / 2 },
      to: { x: cx, y: cy },
      rippleSize: size * 1.05,
      fingerSize: size,
    });

    resultResizeFn = () => {
      if (!document.getElementById("view-result").classList.contains("hidden")) showGiftHand();
    };
    window.addEventListener("resize", resultResizeFn);
  }

  /* ---------- 礼物兑换与展柜 ---------- */
  const giftCatalog = () => window.GIFTS || {};

  const MYSTERY_CONFETTI_COLORS = ["#f2c94c", "#e74c3c", "#3498db", "#2ecc71", "#9b59b6", "#ff6b9d"];
  const MYSTERY_BALLOON_EMOJIS = ["💖", "💝", "🎈", "⭐", "✨", "🎊"];
  // 打开神秘礼物时从中央四溅的道具：彩带、星星、爱心等
  const MYSTERY_PROP_EMOJIS = ["🎉", "🎊", "✨", "⭐", "💖", "❤️", "🧡", "💛", "💚", "💙", "💜", "🎈"];

  // 判断礼物名是否是神秘礼物
  function isMysteryGift(name) {
    return name === MYSTERY_GIFT_NAME;
  }

  // 在容器内注入飘动粒子（彩带 + 气球），粒子数量随容器类型而不同
  // container: 卡片容器（.gift-shelf-item.mystery 等）；count: 粒子数量
  function injectMysteryParticles(container, confettiCount, balloonCount) {
    if (!container) return;
    // 避免重复注入
    if (container.querySelector(".mystery-particles")) return;
    const layer = document.createElement("div");
    layer.className = "mystery-particles";
    layer.style.position = "absolute";
    layer.style.inset = "0";
    container.appendChild(layer);

    // 彩带粒子
    for (let i = 0; i < confettiCount; i++) {
      const c = document.createElement("span");
      c.className = "mystery-confetti";
      const color = MYSTERY_CONFETTI_COLORS[i % MYSTERY_CONFETTI_COLORS.length];
      c.style.background = color;
      c.style.left = `${8 + Math.random() * 84}%`;
      c.style.animationDelay = `${(Math.random() * 2200).toFixed(0)}ms`;
      c.style.setProperty("--cx", `${(Math.random() - 0.5) * 40}px`);
      c.style.setProperty("--cr", `${Math.random() * 360}deg`);
      layer.appendChild(c);
    }
    // 气球爱心粒子
    for (let i = 0; i < balloonCount; i++) {
      const b = document.createElement("span");
      b.className = "mystery-balloon";
      b.textContent = MYSTERY_BALLOON_EMOJIS[i % MYSTERY_BALLOON_EMOJIS.length];
      b.style.left = `${10 + Math.random() * 80}%`;
      b.style.animationDelay = `${(Math.random() * 3500).toFixed(0)}ms`;
      b.style.setProperty("--bx", `${(Math.random() - 0.5) * 30}px`);
      layer.appendChild(b);
    }
  }

  // 在大图 overlay 内注入覆盖全屏的飘动粒子层
  function injectZoomMysteryParticles(overlay) {
    if (!overlay) return;
    if (overlay.querySelector(".zoom-mystery-particles")) return;
    const layer = document.createElement("div");
    layer.className = "zoom-mystery-particles";
    overlay.appendChild(layer);

    // 更多彩带，从底部向上飘到 overlay 各处
    for (let i = 0; i < 24; i++) {
      const c = document.createElement("span");
      c.className = "zoom-mystery-confetti";
      c.style.background = MYSTERY_CONFETTI_COLORS[i % MYSTERY_CONFETTI_COLORS.length];
      c.style.left = `${Math.random() * 100}%`;
      c.style.bottom = `${Math.random() * 20}%`;
      c.style.animationDelay = `${(Math.random() * 2600).toFixed(0)}ms`;
      c.style.setProperty("--zx", `${(Math.random() - 0.5) * 80}px`);
      c.style.setProperty("--zr", `${Math.random() * 720}deg`);
      layer.appendChild(c);
    }
    for (let i = 0; i < 10; i++) {
      const b = document.createElement("span");
      b.className = "zoom-mystery-balloon";
      b.textContent = MYSTERY_BALLOON_EMOJIS[i % MYSTERY_BALLOON_EMOJIS.length];
      b.style.left = `${Math.random() * 100}%`;
      b.style.bottom = `${Math.random() * 15}%`;
      b.style.animationDelay = `${(Math.random() * 4000).toFixed(0)}ms`;
      b.style.setProperty("--bzx", `${(Math.random() - 0.5) * 60}px`);
      layer.appendChild(b);
    }
  }

  // 打开神秘礼物：彩带、星星、爱心等道具从大图中央四溅散开
  function spawnMysteryProps(overlay) {
    if (!overlay) return;
    overlay.querySelectorAll(".mystery-props").forEach((n) => n.remove());
    const layer = document.createElement("div");
    layer.className = "mystery-props";
    const count = 30;
    for (let i = 0; i < count; i++) {
      const p = document.createElement("span");
      p.className = "mystery-prop";
      p.textContent = MYSTERY_PROP_EMOJIS[i % MYSTERY_PROP_EMOJIS.length];
      // 均匀铺开一圈再随机抖动，保证四面八方都有道具飞出去
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.6;
      const dist = 140 + Math.random() * 220;
      p.style.setProperty("--pdx", `${(Math.cos(angle) * dist).toFixed(0)}px`);
      p.style.setProperty("--pdy", `${(Math.sin(angle) * dist).toFixed(0)}px`);
      p.style.setProperty("--psc", (0.8 + Math.random() * 0.9).toFixed(2));
      p.style.setProperty("--prot", `${((Math.random() - 0.5) * 540).toFixed(0)}deg`);
      p.style.setProperty("--pdur", `${(0.9 + Math.random() * 0.5).toFixed(2)}s`);
      p.style.setProperty("--pdelay", `${(Math.random() * 0.12).toFixed(2)}s`);
      layer.appendChild(p);
    }
    overlay.appendChild(layer);
    setTimeout(() => layer.remove(), 1700);
  }

  // 礼物袋固定礼物：window.GIFTS_FIXED 里的图标每次打开都必须在袋中
  // 图标按礼物清单反查名称；清单里没有该图标、或同一图标对应多个名称时直接报错
  function fixedGiftNames() {
    const raw = (window.GIFTS_FIXED || "").replace(/\s+/g, "");
    if (!raw) return [];
    const catalog = giftCatalog();
    const byIcon = new Map();
    Object.keys(catalog).forEach((name) => {
      const icon = catalog[name];
      if (byIcon.has(icon)) {
        throw new Error(`礼物清单存在重复图标：${icon}（${byIcon.get(icon)} / ${name}）`);
      }
      byIcon.set(icon, name);
    });
    // 按字素切分，避免带变体选择符或多个码点的 emoji 被拆开
    const icons =
      typeof Intl !== "undefined" && Intl.Segmenter
        ? [...new Intl.Segmenter("zh", { granularity: "grapheme" }).segment(raw)].map((s) => s.segment)
        : Array.from(raw);
    return icons.map((icon) => {
      const name = byIcon.get(icon);
      if (!name) throw new Error(`GIFTS_FIXED 中的图标不在礼物清单里：${icon}`);
      return name;
    });
  }

  // 本组星星数决定挑选次数：5 颗 1 件，6~9 颗 2 件，10 颗及以上 3 件
  function giftQuotaFor(stars) {
    if (stars >= 10) return 3;
    if (stars >= 6) return 2;
    if (stars >= 5) return 1;
    return 0;
  }

  // 结束页「已放入礼物橱窗：」后只展示图标，不显示名字
  function giftIconOnly(name) {
    return giftCatalog()[name] || "🎁";
  }

  // 结束页的礼物入口：未领取显示挑选按钮，已领取显示放入展柜的礼物
  function renderGiftReward() {
    const box = $("#gift-reward");
    if (giftQuota <= 0 || Object.keys(giftCatalog()).length === 0) {
      box.classList.add("hidden");
      return;
    }
    box.classList.remove("hidden");
    if (giftClaimed) {
      // 已领取：展示成果；放弃机会（一件没选就关闭）：整个入口隐藏
      if (giftPicked.length === 0) {
        box.classList.add("hidden");
        return;
      }
      $("#gift-reward-tip").textContent = `已放入礼物橱窗：${giftPicked.map(giftIconOnly).join(" ")}`;
      $("#btn-gift-open").setAttribute("aria-label", "查看我的礼物");
      $("#btn-gift-open").title = "查看我的礼物";
    } else {
      $("#gift-reward-tip").textContent = `本组可以挑选 ${giftQuota} 件礼物！`;
      $("#btn-gift-open").setAttribute("aria-label", "打开礼物袋");
      $("#btn-gift-open").title = "打开礼物袋";
    }
    GiftMiniShelf.render($("#btn-gift-open"));
  }

  // 橱窗：三种状态（橱窗 / 收纳盒 / 记录），按 localStorage 记忆「橱窗 / 记录」偏好
  // giftItems 是礼物实例数组，顺序即摆放顺序：前 N 件在橱窗，其余进入收纳盒（纯界面派生，不额外存储）
  let giftItems = [];
  let giftShelfCapacity = 0; // 当前窗口下橱窗能完整放下的礼物数量
  let giftShelfCols = 1;
  let giftShelfRows = 1;
  let giftDragId = null; // 正在拖拽的礼物实例 id
  let giftDragMoved = false; // 本次拖拽是否发生过移动（用来区分点击与拖拽）
  let giftDragOverId = null; // 最近一次交换的目标卡片 id，避免同一位置反复交换
  let giftOverflowPending = 0; // 刚领取的新礼物数：进柜时把被挤出的卡片飞进收纳盒
  let giftOverflowUid = ""; // 上面的数量属于哪位小朋友
  let lastShelfIds = null; // 上一次渲染时橱窗里的礼物 id，用于判断谁被挤进/补进
  let lastBoxIds = null; // 上一次渲染时收纳盒里的礼物 id
  let lastGiftUid = ""; // 上一次渲染属于哪位小朋友
  let giftReflowTimer = 0; // 窗口尺寸变化后延迟重排
  let giftSwapping = false; // 收纳盒礼物与橱窗礼物正在交换（动画期间忽略点击）
  let giftForceCapacity = 0; // 交换后重绘时沿用原容量，避免重新测量导致格子错位

  // 计算橱窗容量：按当前设备能完整放下的行列数得出（如 4 行 3 列 = 12 件），保证橱窗不出现滚动条
  // 测量时即使最终要显示收纳盒/记录，也先让展柜参与布局，量完立即恢复
  function measureGiftShelf() {
    const frame = $("#gift-shelf-frame");
    const shelf = $("#gift-shelf");
    const actions = $(".gift-actions");
    frame.classList.remove("hidden");
    const view = views.gifts;
    const viewCs = getComputedStyle(view);
    const viewRect = view.getBoundingClientRect();
    const padBottom = parseFloat(viewCs.paddingBottom) || 0;
    const frameTop = frame.getBoundingClientRect().top;
    const frameCs = getComputedStyle(frame);
    const marginBottom = parseFloat(frameCs.marginBottom) || 0;
    const borderY =
      (parseFloat(frameCs.borderTopWidth) || 0) + (parseFloat(frameCs.borderBottomWidth) || 0);
    const availH = Math.max(
      0,
      viewRect.bottom - padBottom - frameTop - marginBottom - actions.offsetHeight
    );

    // 用一张隐藏的示例卡片量出真实行高（字号随视口变化，不能写死）
    const probe = document.createElement("div");
    probe.className = "gift-shelf-item";
    probe.style.visibility = "hidden";
    probe.innerHTML = `<span class="gift-shelf-icon">🎁</span><span class="gift-shelf-name">有轨电车</span>`;
    shelf.appendChild(probe);
    const cardH = probe.getBoundingClientRect().height || 0;
    probe.remove();

    const shelfCs = getComputedStyle(shelf);
    const gap = parseFloat(shelfCs.rowGap) || 10;
    const padY = (parseFloat(shelfCs.paddingTop) || 0) + (parseFloat(shelfCs.paddingBottom) || 0);
    const padX = (parseFloat(shelfCs.paddingLeft) || 0) + (parseFloat(shelfCs.paddingRight) || 0);
    const innerW = Math.max(0, shelf.clientWidth - padX);
    const innerH = Math.max(0, availH - borderY);
    // 与 CSS 的 repeat(auto-fill, minmax(92px, 1fr)) 保持同样的列数
    const cols = Math.max(1, Math.floor((innerW + gap + 0.01) / (92 + gap)));
    const rows = Math.max(1, Math.floor((innerH - padY + gap + 0.01) / (cardH + gap)));
    giftShelfCols = cols;
    giftShelfRows = rows;
    giftShelfCapacity = Math.max(1, cols * rows);
    return giftShelfCapacity;
  }

  // 打开礼物展柜：每次进入都先显示橱窗
  function openGiftView(returnView) {
    giftsReturnView = returnView;
    giftShelfMode = "shelf";
    renderGiftShelf();
  }

  // 窗口尺寸变化（电脑拖动窗口 / 手机转屏）后橱窗容量会变，重新拆分橱窗与收纳盒
  function scheduleGiftReflow() {
    if (views.gifts.classList.contains("hidden")) return;
    clearTimeout(giftReflowTimer);
    giftReflowTimer = setTimeout(() => {
      giftReflowTimer = 0;
      if (views.gifts.classList.contains("hidden")) return;
      renderGiftShelf(true); // 窗口缩放导致的重排不播放音效
    }, 160);
  }

  function renderGiftShelf(silent) {
    closeGiftBubble(); // 重新渲染后卡片位置会变，先收起气泡
    const user = Storage.currentUser();
    const catalog = giftCatalog();
    const uid = user ? user.id : "";
    giftItems = Storage.gifts(uid);
    const total = giftItems.length;
    // 进入展柜时若有新礼物，先记下标记（下面会立即清除），用于播报提示
    const hasFresh = !silent && giftItems.some((g) => g.fresh);
    // 新礼物的闪烁只在本次首次进入橱窗时展示：拿到 fresh 状态后立即标记为已看，
    // 本次渲染保留闪烁，后续再次进入页面或切换模式都不会再闪
    giftItems.filter((g) => g.fresh).forEach((g) => Storage.markGiftSeen(g.id));
    // 逐个预取已拥有礼物的名称音频：橱窗在前、收纳盒在后，按 giftItems 顺序去重；
    // 每 120ms 入队一个，退出展柜时停止，避免阻塞后续操作
    const orderedNames = [];
    const seen = new Set();
    giftItems.forEach((g) => {
      if (!seen.has(g.name)) { seen.add(g.name); orderedNames.push(g.name); }
    });
    prefetchGiftAudios(orderedNames);
    $("#gifts-owner").textContent = user
      ? `${user.name} 的礼物 · 共 ${total} 件`
      : `我的礼物 · 共 ${total} 件`;

    // 先显示页面再测量：隐藏状态下量不到展柜的位置与尺寸
    show("gifts");

    // 按容量切分：前面的摆在橱窗，后面（超出的）进入收纳盒
    const capacity = total > 0 ? (giftForceCapacity || measureGiftShelf()) : 0;
    giftForceCapacity = 0;
    const shelfItems = giftItems.slice(0, capacity);
    const boxItems = giftItems.slice(capacity);
    const boxActive = boxItems.length > 0;

    // 「记录」按钮就是收纳盒入口：有礼物时改为「收纳盒」，为空时恢复「记录」
    if (boxActive && giftShelfMode === "list") giftShelfMode = "box";
    if (!boxActive && giftShelfMode === "box") giftShelfMode = "list";
    const mode = giftShelfMode;

    // 判断本次渲染中谁被挤进收纳盒、谁从收纳盒补进橱窗（用于飞行动画）
    const sameUser = lastGiftUid === uid;
    const prevShelf = sameUser && lastShelfIds ? new Set(lastShelfIds) : null;
    const prevBox = sameUser && lastBoxIds ? new Set(lastBoxIds) : null;
    const pushed = prevShelf
      ? boxItems.filter((g) => prevShelf.has(g.id))
      : giftOverflowPending > 0 && giftOverflowUid === uid
        ? boxItems.slice(0, Math.min(giftOverflowPending, boxItems.length))
        : [];
    const filled = prevBox ? shelfItems.filter((g) => prevBox.has(g.id)) : [];
    giftOverflowPending = 0;
    giftOverflowUid = "";
    lastGiftUid = uid;
    lastShelfIds = shelfItems.map((g) => g.id);
    lastBoxIds = boxItems.map((g) => g.id);

    // 进入展柜时播报：有新礼物先报，若有礼物被推进收纳盒再接一句（窗口缩放重排不播报）
    if (!silent && pushed.length > 0) {
      if (hasFresh) Speaker.playGiftShelfNew(() => Speaker.playGiftBoxOverflow());
      else Speaker.playGiftBoxOverflow();
    } else if (hasFresh) {
      Speaker.playGiftShelfNew();
    }

    // 模式按钮：第一个固定为「橱窗」，第二个在收纳盒有礼物时显示「收纳盒」，否则显示「记录」
    const modeBtns = document.querySelectorAll(".gift-mode-btn");
    modeBtns.forEach((btn) => {
      if (btn.dataset.mode === "shelf") {
        btn.classList.toggle("active", mode === "shelf");
        return;
      }
      btn.dataset.mode = boxActive ? "box" : "list";
      btn.textContent = boxActive ? "盒子" : "记录";
      btn.classList.toggle("active", mode === btn.dataset.mode);
    });

    const hasGifts = total > 0;
    $("#gift-shelf-frame").classList.toggle("hidden", !(hasGifts && mode === "shelf"));
    $("#gift-list").classList.toggle("hidden", !(hasGifts && mode === "list"));
    $("#gift-box").classList.toggle("hidden", !(hasGifts && mode === "box"));
    // 垃圾篓只在橱窗模式且拖拽时才需要可见；平时常驻提示也可以，这里只在橱窗模式显示
    $("#gift-trash").classList.toggle("hidden", !(hasGifts && mode === "shelf"));
    $("#gift-empty").classList.toggle("hidden", hasGifts);

    // 每件礼物实例一张卡片：同名礼物就是并列的多张卡片，可分别拖拽/删除
    $("#gift-shelf").innerHTML =
      hasGifts && mode === "shelf"
        ? shelfItems
            .map(
              (g) => `<div class="gift-shelf-item${g.fresh ? " fresh" : ""}${isMysteryGift(g.name) ? " mystery" : ""}" data-id="${g.id}">
            <span class="gift-shelf-icon">${catalog[g.name] || "🎁"}</span>
            <span class="gift-shelf-name">${g.name}</span>
          </div>`
            )
            .join("")
        : "";

    // 收纳盒：卡片只有图标、排列更紧凑；礼物太多时内部滚动
    $("#gift-box").innerHTML =
      hasGifts && mode === "box"
        ? boxItems
            .map(
              (g) => `<button type="button" class="gift-box-item${isMysteryGift(g.name) ? " mystery" : ""}" data-id="${g.id}" title="${g.name}" aria-label="${g.name}">
            <span class="gift-box-icon">${catalog[g.name] || "🎁"}</span>
          </button>`
            )
            .join("")
        : "";
    if (mode === "box") $("#gift-box").scrollTop = 0;

    if (hasGifts && mode === "list") {
      const log = Storage.giftLog(uid);
      // 倒序展示，最新在最上面
      const rows = [...log].reverse().map((rec) => {
        const icon = catalog[rec.name] || "🎁";
        const d = new Date(rec.time);
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const dd = String(d.getDate()).padStart(2, "0");
        const hh = String(d.getHours()).padStart(2, "0");
        const mi = String(d.getMinutes()).padStart(2, "0");
        const timeStr = `${d.getFullYear()}/${mm}/${dd} ${hh}:${mi}`;
        return `<div class="gift-list-row">
          <span class="gift-list-icon">${icon}</span>
          <span class="gift-list-name">${rec.name}</span>
          <span class="gift-list-stars">⭐ ${rec.stars}</span>
          <span class="gift-list-time">${timeStr}</span>
        </div>`;
      });
      $("#gift-list").innerHTML = rows.join("");
    } else {
      $("#gift-list").innerHTML = "";
    }

    // 视图显示后再计算当前模式滚动区的上下渐隐（内容少时两侧都不显示）
    requestAnimationFrame(() => {
      if (!hasGifts) return;
      const scroller =
        mode === "shelf" ? $("#gift-shelf") : mode === "box" ? $("#gift-box") : $("#gift-list");
      updateScrollFade(scroller);
    });

    // 飞行动画：被挤进收纳盒的卡片飞向收纳盒按钮；补进橱窗的卡片从收纳盒按钮飞入
    if (hasGifts && mode === "shelf" && (pushed.length || filled.length)) {
      const secondBtn = modeBtns[1];
      requestAnimationFrame(() => {
        if (pushed.length) {
          flyGiftsIntoBox(pushed, secondBtn);
          if (!silent) Sound.play("boxIn"); // 礼物收进盒子
        }
        if (filled.length) {
          flyGiftsIntoWardrobe(filled, secondBtn);
          // 补位通常发生在删除礼物之后，延后一点让「删除」音效先响完
          if (!silent) {
            setTimeout(() => {
              if (!views.gifts.classList.contains("hidden")) Sound.play("boxOut");
            }, 260);
          }
        }
      });
    }

    // 为神秘礼物卡片注入飘动粒子（橱窗和收纳盒各自处理）
    if (mode === "shelf") {
      $("#gift-shelf").querySelectorAll(".gift-shelf-item.mystery").forEach((card) => {
        injectMysteryParticles(card, 3, 2);
      });
    } else if (mode === "box") {
      $("#gift-box").querySelectorAll(".gift-box-item.mystery").forEach((card) => {
        injectMysteryParticles(card, 2, 1);
      });
    }

    // 同步内存态：上面 markGiftSeen 只清了 localStorage，内存里的 giftItems 仍是旧引用（fresh 还在）。
    // 若不在这里清掉，后续拖拽排序 persistGiftOrder 或收纳盒交换 swapBoxGiftIntoWardrobe
    // 整体 saveGifts 时会把 fresh:true 又写回 localStorage，导致切换模式时「发现新礼物」语音重复触发。
    // 放在渲染之后是因为本次橱窗卡片仍需凭 g.fresh 显示新礼物闪烁。
    giftItems.forEach((g) => {
      if (g.fresh) g.fresh = false;
    });
  }

  // 被挤进收纳盒：卡片从橱窗最后一行的位置飞向收纳盒按钮，缩小淡出后消失
  function flyGiftsIntoBox(items, boxBtn) {
    const shelf = $("#gift-shelf");
    const cards = shelf.querySelectorAll(".gift-shelf-item");
    if (!boxBtn || !cards.length) return;
    const first = cards[0].getBoundingClientRect();
    const gap = 10;
    const cardW = first.width;
    const cardH = first.height;
    const cols = Math.max(1, giftShelfCols);
    const rows = Math.max(1, giftShelfRows);
    const end = boxBtn.getBoundingClientRect();
    const catalog = giftCatalog();
    const ghosts = [];
    items.slice(0, 8).forEach((g, i) => {
      const left = first.left + (i % cols) * (cardW + gap);
      const top = first.top + (rows - 1) * (cardH + gap);
      const ghost = document.createElement("div");
      ghost.className = "gift-fly-ghost";
      ghost.style.width = cardW + "px";
      ghost.style.height = cardH + "px";
      ghost.style.left = left + "px";
      ghost.style.top = top + "px";
      ghost.innerHTML = `<span class="gift-fly-icon">${catalog[g.name] || "🎁"}</span><span class="gift-fly-name">${g.name}</span>`;
      document.body.appendChild(ghost);
      ghosts.push({
        ghost,
        dx: end.left + end.width / 2 - (left + cardW / 2),
        dy: end.top + end.height / 2 - (top + cardH / 2),
        delay: i * 70,
      });
    });
    if (!ghosts.length) return;
    requestAnimationFrame(() => {
      ghosts.forEach(({ ghost, dx, dy, delay }) => {
        ghost.style.transition =
          `transform 0.5s cubic-bezier(0.5, 0.05, 0.7, 0.4) ${delay}ms, ` +
          `opacity 0.16s ease ${delay + 360}ms`;
        ghost.style.transform = `translate(${dx}px, ${dy}px) scale(0.16) rotate(14deg)`;
        ghost.style.opacity = "0";
      });
      const total = 600 + (ghosts.length - 1) * 70;
      setTimeout(() => {
        ghosts.forEach(({ ghost }) => ghost.remove());
        // 收纳盒按钮接住礼物后弹一下
        boxBtn.classList.remove("receive");
        void boxBtn.offsetWidth;
        boxBtn.classList.add("receive");
      }, total);
    });
  }

  // 收纳盒补给橱窗：卡片从收纳盒按钮的位置飞进它在橱窗中的新格子
  function flyGiftsIntoWardrobe(items, boxBtn) {
    const shelf = $("#gift-shelf");
    if (!boxBtn || !shelf) return;
    // 礼物从盒子里取出时，盒子按钮同样弹一下
    boxBtn.classList.remove("receive");
    void boxBtn.offsetWidth;
    boxBtn.classList.add("receive");
    const end = boxBtn.getBoundingClientRect();
    items.slice(0, 8).forEach((g, i) => {
      const card = shelf.querySelector(`.gift-shelf-item[data-id="${g.id}"]`);
      if (!card) return;
      const r = card.getBoundingClientRect();
      const dx = end.left + end.width / 2 - (r.left + r.width / 2);
      const dy = end.top + end.height / 2 - (r.top + r.height / 2);
      card.style.transition = "none";
      // 从盒子按钮位置以缩小状态直接出现（不做透明渐变），让小朋友看清是从盒子里飞出来的
      card.style.transform = `translate(${dx}px, ${dy}px) scale(0.3)`;
      setTimeout(() => {
        card.style.transition = "transform 0.5s cubic-bezier(0.2, 1.1, 0.4, 1)";
        card.style.transform = "";
        setTimeout(() => {
          card.style.transition = "";
        }, 600);
      }, i * 60);
    });
  }

  // 收纳盒礼物气泡：点收纳盒里的礼物后，卡片上方弹出对话气泡
  // 气泡里有礼物图标（呼吸效果，点击晃动）和「放入橱窗」按钮
  let giftBubbleEl = null; // 气泡本体（懒创建，挂在 body 上避免被收纳盒滚动区裁切）
  let giftBubbleId = ""; // 气泡当前对应的礼物实例 id
  let giftBubbleOpenedAt = 0; // 气泡打开时刻（点击卡片时可能触发一次 scroll，需忽略）

  function ensureGiftBubble() {
    if (giftBubbleEl) return giftBubbleEl;
    const el = document.createElement("div");
    el.className = "gift-bubble";
    el.innerHTML = `
      <span class="gift-bubble-icon-wrap"><span class="gift-bubble-icon"></span></span>
      <button type="button" class="gift-bubble-btn">放入橱窗</button>
      <span class="gift-bubble-arrow"></span>`;
    document.body.appendChild(el);
    // 「放入橱窗」：把这件礼物与橱窗最后一格对调
    el.querySelector(".gift-bubble-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      if (giftBubbleId) swapBoxGiftIntoWardrobe(giftBubbleId);
    });
    // 点气泡上的礼物图标：晃动 + 点击音效（与收纳盒卡片点击手感一致）
    el.querySelector(".gift-bubble-icon-wrap").addEventListener("click", (e) => {
      e.stopPropagation();
      Sound.play("click");
      const icon = el.querySelector(".gift-bubble-icon");
      icon.classList.remove("shaking");
      void icon.offsetWidth; // 强制重排，连续点击都能重新播放
      icon.classList.add("shaking");
    });
    el.querySelector(".gift-bubble-icon").addEventListener("animationend", (e) => {
      if (e.animationName === "gift-icon-shake") e.currentTarget.classList.remove("shaking");
    });
    giftBubbleEl = el;
    return el;
  }

  function closeGiftBubble() {
    if (!giftBubbleEl) return;
    giftBubbleEl.classList.remove("show", "on");
    giftBubbleId = "";
  }

  // 在某张收纳盒卡片上方打开气泡；空间不够时翻到卡片下方
  function openGiftBubble(item) {
    const gift = giftItems.find((g) => g.id === item.dataset.id);
    if (!gift) return;
    const el = ensureGiftBubble();
    const wasShown = el.classList.contains("show");
    giftBubbleId = gift.id;
    el.querySelector(".gift-bubble-icon").textContent = giftCatalog()[gift.name] || "🎁";
    el.classList.remove("below");
    el.classList.add("on");
    // 先放在左上角量出气泡真实尺寸
    el.style.left = "0px";
    el.style.top = "0px";
    const r = item.getBoundingClientRect();
    const bw = el.offsetWidth;
    const bh = el.offsetHeight;
    const margin = 10;
    const arrowGap = 13; // 气泡与卡片之间留出倒三角的连接空间
    let left = r.left + r.width / 2 - bw / 2;
    left = Math.max(margin, Math.min(window.innerWidth - bw - margin, left));
    let top = r.top - bh - arrowGap;
    if (top < margin) {
      // 上方放不下：翻到卡片下方，箭头朝上
      el.classList.add("below");
      top = r.bottom + arrowGap;
    }
    el.style.left = left + "px";
    el.style.top = top + "px";
    // 箭头指向礼物中心；靠近窗口边缘时限制在气泡内
    const arrowX = Math.max(16, Math.min(bw - 16, r.left + r.width / 2 - left));
    el.style.setProperty("--arrow-x", arrowX + "px");
    giftBubbleOpenedAt = performance.now();
    if (!wasShown) {
      void el.offsetWidth; // 强制提交初始样式（缩放/透明），再触发展开过渡
      el.classList.add("show");
    }
  }

  // 收纳盒礼物插入橱窗首位：盒中礼物先飞进「橱窗」按钮，
  // 数据更新（橱窗整体后移、末位礼物回收到收纳盒）并重绘后，
  // 被回收的那件礼物再从「橱窗」按钮飞回原来的收纳盒格子
  function swapBoxGiftIntoWardrobe(giftId) {
    if (giftSwapping) return;
    const capacity = giftShelfCapacity;
    const idx = giftItems.findIndex((g) => g.id === giftId);
    // 只有收纳盒里的礼物（索引在橱窗容量之后）才能放入橱窗
    if (idx < capacity || capacity < 1) return;
    const boxGift = giftItems[idx];
    const shelfGift = giftItems[capacity - 1];
    const box = $("#gift-box");
    const card = box.querySelector(`.gift-box-item[data-id="${giftId}"]`);
    const wardrobeBtn = document.querySelector('.gift-mode-btn[data-mode="shelf"]');
    if (!boxGift || !shelfGift || !card || !wardrobeBtn) return;

    giftSwapping = true;
    closeGiftBubble();
    const catalog = giftCatalog();
    const c = card.getBoundingClientRect();
    const b = wardrobeBtn.getBoundingClientRect();
    // 起飞卡片：缩小飞向「橱窗」按钮并淡出（与礼物被收进收纳盒的特效一致）
    const ghost = document.createElement("div");
    ghost.className = "gift-fly-ghost";
    ghost.style.left = c.left + "px";
    ghost.style.top = c.top + "px";
    ghost.style.width = c.width + "px";
    ghost.style.height = c.height + "px";
    ghost.innerHTML = `<span class="gift-fly-icon">${catalog[boxGift.name] || "🎁"}</span>`;
    document.body.appendChild(ghost);
    card.style.visibility = "hidden";
    Sound.play("boxIn"); // 礼物飞进橱窗
    requestAnimationFrame(() => {
      ghost.style.transition =
        "transform 0.5s cubic-bezier(0.5, 0.05, 0.7, 0.4), opacity 0.16s ease 0.36s";
      ghost.style.transform =
        `translate(${b.left + b.width / 2 - (c.left + c.width / 2)}px, ` +
        `${b.top + b.height / 2 - (c.top + c.height / 2)}px) scale(0.16) rotate(14deg)`;
      ghost.style.opacity = "0";
    });

    setTimeout(() => {
      ghost.remove();
      if (views.gifts.classList.contains("hidden")) {
        giftSwapping = false;
        return;
      }
      wardrobeBtn.classList.remove("receive");
      void wardrobeBtn.offsetWidth;
      wardrobeBtn.classList.add("receive");

      // 收纳盒礼物插入橱窗首位：橱窗内已有礼物整体后移一位，
      // 橱窗末尾那件礼物回到收纳盒中被点选礼物让出的位置
      const keepScroll = box.scrollTop;
      for (let i = capacity - 1; i > 0; i--) {
        giftItems[i] = giftItems[i - 1];
      }
      giftItems[0] = boxGift;
      giftItems[idx] = shelfGift;
      Storage.saveGifts(giftItems);
      giftForceCapacity = capacity; // 沿用本次容量，保证交换后的格子一一对应
      renderGiftShelf(true); // 静默重绘，不播报
      box.scrollTop = keepScroll;

      // 橱窗那件礼物从「橱窗」按钮飞进原来的收纳盒格子
      const newCard = box.querySelector(`.gift-box-item[data-id="${shelfGift.id}"]`);
      if (!newCard) {
        giftSwapping = false;
        return;
      }
      const nr = newCard.getBoundingClientRect();
      const dx = b.left + b.width / 2 - (nr.left + nr.width / 2);
      const dy = b.top + b.height / 2 - (nr.top + nr.height / 2);
      newCard.style.transition = "none";
      newCard.style.transform = `translate(${dx}px, ${dy}px) scale(0.3)`;
      Sound.play("boxOut"); // 礼物从橱窗飞回收纳盒
      requestAnimationFrame(() => {
        newCard.style.transition = "transform 0.5s cubic-bezier(0.2, 1.1, 0.4, 1)";
        newCard.style.transform = "";
        setTimeout(() => {
          newCard.style.transition = "";
          giftSwapping = false;
        }, 600);
      });
    }, 620);
  }

  // 交换两张卡片在 DOM 中的位置，并用 FLIP 动画让被交换的非拖拽卡片平滑滑到新位置
  // 落位后拖拽卡片执行一次「变大 → 摇晃 → 恢复」的强调动画，确认交换完成
  function swapShelf(a, b) {
    Sound.play("swap"); // 互换音效
    // 参与交换的新礼物，交换后不再显示新礼物特效
    a.classList.remove("fresh");
    b.classList.remove("fresh");
    const shelf = $("#gift-shelf");
    const cards = [...shelf.querySelectorAll(".gift-shelf-item")];
    const first = new Map(cards.map((el) => [el, el.getBoundingClientRect()]));
    // 用占位节点互换 a、b 的位置，避免相邻/不相邻两种情况分支判断
    const ph = document.createElement("div");
    a.parentNode.insertBefore(ph, a);
    b.parentNode.insertBefore(a, b);
    ph.parentNode.insertBefore(b, ph);
    ph.remove();
    // FLIP：非拖拽卡片从旧位置平滑滑到新位置（拖拽卡片本身跟随光标，不做动画）
    cards.forEach((el) => {
      if (el === a) return;
      const f = first.get(el);
      if (!f) return;
      const l = el.getBoundingClientRect();
      const dx = f.left - l.left;
      const dy = f.top - l.top;
      if (dx || dy) {
        el.style.transition = "none";
        el.style.transform = `translate(${dx}px, ${dy}px)`;
        requestAnimationFrame(() => {
          el.style.transition = "transform 0.25s ease";
          el.style.transform = "";
        });
      }
    });
    emphasizeGiftEl(a);
  }

  // 给元素加一次「变大 → 摇晃 → 恢复」强调动画，动画结束自动移除类
  function emphasizeGiftEl(el) {
    if (!el) return;
    el.classList.remove("emph");
    void el.offsetWidth; // 强制重排，连续触发时重启动画
    el.classList.add("emph");
    el.addEventListener(
      "animationend",
      (e) => {
        if (e.animationName === "gift-card-emph") el.classList.remove("emph");
      },
      { once: true }
    );
  }

  // 点橱窗礼物：清除「新」标记（边框闪烁消失）并放大展示
  // 放大动画从被点卡片的位置开始：先平移+缩小到卡片处，再飞到屏幕中央变大；
  // giftZoomFrom 记住起飞偏移，关闭时缩回卡片位置，与展开相呼应
  let giftZoomFrom = null;
  let giftZoomEl = null; // 记录被放大的橱窗卡片，关闭大图后图标做一次强调动画
  let giftZoomMysteryInstance = null; // 当前被放大的神秘礼物实例（打开时用于定位 Storage 条目）

  function zoomGift(name, fromEl) {
    const catalog = giftCatalog();
    const count = giftItems.filter((g) => g.name === name).length;
    $("#gift-zoom-icon").textContent = catalog[name] || "🎁";
    $("#gift-zoom-name").textContent = name;
    $("#gift-zoom-count").textContent = count > 1 ? `共 ${count} 件` : "";

    const overlay = $("#gift-zoom");
    const isMystery = isMysteryGift(name);
    // 切换神秘礼物的特效类：普通礼物时先清除
    overlay.classList.remove("zoom-mystery", "zoom-revealing", "zoom-revealed");
    overlay.querySelectorAll(".zoom-mystery-particles, .mystery-props").forEach((n) => n.remove());

    if (isMystery) {
      overlay.classList.add("zoom-mystery");
      injectZoomMysteryParticles(overlay);
      // giftZoomMysteryInstance 存实例 id，openMysteryGift 时从 Storage 实时查询（不依赖内存缓存）
      const uidObj = Storage.currentUser();
      const uid = uidObj ? uidObj.id : "";
      const arr = Storage.gifts(uid);
      const candidate = fromEl
        ? arr.find((g) => g.id === fromEl.dataset.id)
        : arr.find((g) => g.name === MYSTERY_GIFT_NAME);
      giftZoomMysteryInstance = candidate ? { id: candidate.id } : null;
    } else {
      giftZoomMysteryInstance = null;
    }

    Sound.play("correct"); // 先播音效，再播礼物名称
    playGiftNameSafe(name);
    const inner = overlay.querySelector(".gift-zoom-inner");
    overlay.classList.remove("hidden");
    // 神秘礼物的名称与数量只占位不显示（大图框与普通礼物一样大），
    // 礼盒按占位区块高度下移一半，落在大图框正中间
    const iconWrap = inner.querySelector(".gift-zoom-icon-wrap");
    if (isMystery) {
      iconWrap.style.top = "0px";
      const boxCs = getComputedStyle(inner);
      const below =
        inner.clientHeight -
        (parseFloat(boxCs.paddingTop) || 0) -
        (parseFloat(boxCs.paddingBottom) || 0) -
        iconWrap.offsetHeight;
      iconWrap.style.top = `${Math.max(0, below / 2).toFixed(1)}px`;
    } else {
      iconWrap.style.top = "";
    }
    // 起始状态：定位到卡片中心（视口中心为原点计算偏移），缩小、半透明
    giftZoomFrom = null;
    giftZoomEl = fromEl || null;
    inner.style.transition = "none";
    if (fromEl) {
      const r = fromEl.getBoundingClientRect();
      giftZoomFrom = {
        dx: r.left + r.width / 2 - window.innerWidth / 2,
        dy: r.top + r.height / 2 - window.innerHeight / 2,
      };
      inner.style.transform = `translate(${giftZoomFrom.dx}px, ${giftZoomFrom.dy}px) scale(0.3)`;
      inner.style.opacity = "0.4";
    } else {
      inner.style.transform = "scale(0.6)";
      inner.style.opacity = "0";
    }
    // 等一帧后清掉内联起始值并加 active，CSS 过渡接管：飞到中央并放大
    requestAnimationFrame(() => {
      inner.style.transition = "";
      inner.style.transform = "";
      inner.style.opacity = "";
      overlay.classList.add("active");
    });
  }

  // 神秘礼物被点击打开：
  // 1. 礼盒缩小消失、紫色背景淡出，彩带/星星/爱心等道具从中央四溅散开
  // 2. 随机选一件非神秘礼物写入 Storage，礼物在原地由小变大（略超尺寸后回弹）
  // 3. 短暂展示后关闭大图并刷新橱窗（橱窗卡片同步播放同样的揭晓动画）
  function openMysteryGift() {
    if (mysteryOpening) return;
    if (!giftZoomMysteryInstance) return;

    const catalog = giftCatalog();
    const candidates = Object.keys(catalog).filter((n) => !isMysteryGift(n));
    if (candidates.length === 0) return;
    // 先定好结果，礼盒消失的同时礼物就能在原地长出来
    const newName = candidates[Math.floor(Math.random() * candidates.length)];
    const newIcon = catalog[newName] || "🎁";

    mysteryOpening = true;
    const overlay = $("#gift-zoom");
    const inner = overlay.querySelector(".gift-zoom-inner");
    const instance = giftZoomMysteryInstance;
    // 橱窗中同一实例的卡片：与大图同步揭晓
    const shelfCard = $("#gift-shelf").querySelector(`.gift-shelf-item[data-id="${instance.id}"]`);

    // ---- 阶段 1：礼盒缩小、背景淡出、道具四溅 ----
    overlay.classList.add("zoom-revealing");
    if (shelfCard) shelfCard.classList.add("revealing");
    Sound.play("mysteryOpen");
    spawnMysteryProps(overlay);

    // ---- 阶段 2：换成新礼物，由小变大 ----
    setTimeout(() => {
      // 更新 Storage：替换该实例的 name（实例 id 不变，橱窗位置保持不变）
      const uidObj = Storage.currentUser();
      const uid = uidObj ? uidObj.id : "";
      const arr = Storage.gifts(uid);
      const target = arr.find((g) => g.id === instance.id);
      if (target) {
        target.name = newName;
        Storage.saveGifts(arr, uid);
      }
      giftItems = Storage.gifts(uid);

      // 大图：神秘样式退场（名称与数量保持隐藏，礼盒始终居中）
      $("#gift-zoom-icon").textContent = newIcon;
      overlay.classList.remove("zoom-revealing");
      overlay.classList.add("zoom-revealed");
      overlay.querySelectorAll(".zoom-mystery-particles").forEach((n) => n.remove());

      // 橱窗卡片：同步换成新礼物
      if (shelfCard) {
        shelfCard.classList.add("revealed");
        const cardIcon = shelfCard.querySelector(".gift-shelf-icon");
        const cardName = shelfCard.querySelector(".gift-shelf-name");
        if (cardIcon) cardIcon.textContent = newIcon;
        if (cardName) cardName.textContent = newName;
      }

      playMysteryOpenSafe(newName);

      // 卡片揭晓动画结束后恢复成普通礼物的样式
      setTimeout(() => {
        if (shelfCard) {
          shelfCard.classList.remove("mystery", "revealing", "revealed");
          shelfCard.querySelectorAll(".mystery-particles").forEach((n) => n.remove());
        }
      }, 700);
    }, 380);

    // ---- 阶段 3：展示后关闭大图，刷新橱窗 ----
    setTimeout(() => {
      overlay.classList.remove("active");
      // 飞回卡片位置
      if (giftZoomFrom) {
        inner.style.transition = "transform 0.32s cubic-bezier(0.2, 1.2, 0.3, 1), opacity 0.25s";
        inner.style.transform = `translate(${giftZoomFrom.dx}px, ${giftZoomFrom.dy}px) scale(0.3)`;
        inner.style.opacity = "0";
        giftZoomFrom = null;
      }
      giftZoomMysteryInstance = null;
      giftZoomEl = null;
      setTimeout(() => {
        overlay.classList.add("hidden");
        overlay.classList.remove("zoom-mystery", "zoom-revealing", "zoom-revealed");
        overlay.querySelectorAll(".mystery-props").forEach((n) => n.remove());
        // 刷新橱窗（神秘礼物卡片已变成新礼物）
        renderGiftShelf();
        mysteryOpening = false;
      }, 320);
    }, 1900);
  }

  // 点礼物袋里的礼物：图标放大、摇晃再恢复（与橱窗放大的手感一致）
  function popGiftEmoji(item) {
    const icon = item.querySelector(".gift-emoji");
    if (!icon) return;
    icon.classList.remove("pop");
    void icon.offsetWidth; // 强制重排，保证连续点击都能重新播放
    icon.classList.add("pop");
  }

  function updateGiftPickState() {
    $("#gift-pick-tip").textContent =
      giftPicked.length > 0
        ? `已选 ${giftPicked.length} / ${giftQuota} 件`
        : `可以挑 ${giftQuota} 件礼物，点一下图标选中`;
    document.querySelectorAll("#gift-grid .gift-item").forEach((el) => {
      el.classList.toggle("selected", giftPicked.includes(el.dataset.name));
    });
    $("#btn-gift-ok").disabled = giftPicked.length === 0;
  }

  // 组装一批礼物（每批 50 件，顺序随机）：
  // withFixed=true 为首批，本组全对时 GIFTS_FIXED 里的礼物必在；false 为「换一批」，完全不含固定礼物
  function buildGiftBag(withFixed) {
    // 固定礼物只在「本组全对（拿满星星）」且首批时加入
    const fixed = withFixed && giftAllCorrect ? fixedGiftNames() : [];
    const all = Object.keys(giftCatalog());
    const bagSize = Math.min(50, all.length);
    if (fixed.length > bagSize) {
      throw new Error(`GIFTS_FIXED 固定礼物有 ${fixed.length} 件，超过礼物袋容量 ${bagSize} 件`);
    }
    if (new Set(fixed).size !== fixed.length) {
      throw new Error("GIFTS_FIXED 中存在重复配置的礼物");
    }
    const pool = all.filter((name) => !fixed.includes(name));
    if (!withFixed) return Quiz.shuffle(pool).slice(0, Math.min(bagSize, pool.length));
    return Quiz.shuffle(fixed.concat(Quiz.shuffle(pool).slice(0, bagSize - fixed.length)));
  }

  // 把一批礼物渲染到弹窗网格；animate=true 时卡片逐个弹入（换一批使用）
  function renderGiftBag(bag, animate) {
    giftBag = bag.slice(); // 记录当前批次，意外退出后按同一批恢复
    // 统计各礼物已有数量（实例数组按名字聚合计数）
    const owned = {};
    Storage.gifts(session.userId).forEach((g) => {
      owned[g.name] = (owned[g.name] || 0) + 1;
    });
    $("#gift-grid").innerHTML = bag
      .map((name, i) => {
        const icon = giftCatalog()[name];
        const count = owned[name] || 0;
        const isMystery = isMysteryGift(name);
        // --i 供消失/弹入动画计算逐张延迟；位置索引同时是卡片序号
        return `<button type="button" class="gift-item${animate ? " bag-in" : ""}${isMystery ? " mystery" : ""}" data-name="${name}" style="--i:${i}">
          <span class="gift-emoji">${icon}</span>
          <span class="gift-name">${name}</span>
          ${count > 0 ? `<span class="gift-owned">已有 ${count}</span>` : ""}
        </button>`;
      })
      .join("");
  }

  function openGiftPicker() {
    if (giftClaimed || giftQuota <= 0) return;
    giftPicked = [];
    giftBagRefreshed = false;
    $("#btn-gift-refresh").classList.remove("hidden");
    const bag = buildGiftBag(true);
    renderGiftBag(bag, false);
    prefetchGiftAudios(bag); // 逐个预取礼物袋中的礼物名称音频
    updateGiftPickState();
    $("#gift-dialog").classList.remove("hidden");
    // 弹窗显示后再计算礼物网格的上下渐隐（未滚动时只显示底部淡出）
    requestAnimationFrame(() => updateScrollFade($("#gift-grid")));
    Speaker.playGiftBagOpen(giftQuota); // 打开礼物袋时播报可挑件数
    saveResume("result"); // 弹窗已打开，记录 bagOpen 与当前这批礼物
  }

  /* ---------- 事件绑定 ---------- */
  // 多个页面共用的“返回”：回到当前小朋友的选册页；没有小朋友则回首页
  function backToVolumes() {
    const user = Storage.currentUser();
    if (user) renderVolumes(user);
    else renderHome();
  }

  // 通用显示开关：状态存 localStorage，按钮高亮 + body 挂 class 控制显隐
  // 默认开启；关闭时给 body 加 hideClass
  // 拼音、注解按小朋友保存，切换小朋友时需要重新刷新
  const displayRefreshers = [];
  function refreshDisplaySwitches() {
    displayRefreshers.forEach((fn) => fn());
  }

  function bindDisplaySwitch(key, hideClass, btn) {
    const isOn = () => Storage.pref(key);
    const refresh = () => {
      document.body.classList.toggle(hideClass, !isOn());
      btn.classList.toggle("active", isOn());
    };
    btn.addEventListener("click", () => {
      Storage.setPref(key, !isOn());
      refresh();
      // 注解（组词 + 注解两行）显示/收起会改变底部提示条高度，练习中要重新按新空间缩放田字格，
      // 否则卡片会溢出到提示条、顶部按钮或「再听一遍/帮帮我」上
      if (!views.quiz.classList.contains("hidden")) applyGridLayout();
    });
    displayRefreshers.push(refresh);
    refresh();
  }
  // 拼音（即时生效） / 注解（只影响显示，语音仍会朗读） / 记录汉字
  bindDisplaySwitch(Storage.PREF_KEYS.PINYIN, "hide-pinyin", $("#btn-pinyin"));
  bindDisplaySwitch(Storage.PREF_KEYS.NOTE, "hide-note", $("#btn-note"));
  bindDisplaySwitch(Storage.PREF_KEYS.SHOWCHARS, "hide-history-chars", $("#btn-history-chars"));

  // 按钮音效开关（全局设置，默认开启）：只控制按钮点击音，不影响语音朗读
  // 单个按钮同时显示当前状态：开启时高亮并显示「开启」，关闭时变灰并显示「关闭」
  function refreshClickSound() {
    const on = Storage.pref(Storage.PREF_KEYS.CLICK);
    const btn = $("#btn-click-sound");
    btn.classList.toggle("active", on);
    btn.textContent = on ? "开启" : "关闭";
    btn.setAttribute("aria-pressed", String(on));
  }

  /* ---------- 全屏模式（全局设置，仅环境支持时显示） ---------- */
  // 各浏览器前缀不同：优先标准 API，其次 WebKit（旧 Safari / Android WebView）与 IE/Edge
  function getFullscreenApi() {
    const root = document.documentElement;
    if (root.requestFullscreen) {
      return {
        available: () => document.fullscreenEnabled !== false,
        active: () => !!document.fullscreenElement,
        enter: () => root.requestFullscreen(),
        exit: () => document.exitFullscreen(),
        event: "fullscreenchange",
      };
    }
    if (root.webkitRequestFullscreen) {
      return {
        available: () => document.webkitFullscreenEnabled !== false,
        active: () => !!document.webkitFullscreenElement,
        enter: () => root.webkitRequestFullscreen(),
        exit: () => document.webkitExitFullscreen(),
        event: "webkitfullscreenchange",
      };
    }
    if (root.msRequestFullscreen) {
      return {
        available: () => document.msFullscreenEnabled !== false,
        active: () => !!document.msFullscreenElement,
        enter: () => root.msRequestFullscreen(),
        exit: () => document.msExitFullscreen(),
        event: "MSFullscreenChange",
      };
    }
    return null;
  }
  const fsApi = getFullscreenApi();

  // 胶囊按钮状态始终跟随真实全屏状态：按 Esc 或浏览器自行退出时也会同步
  function refreshFullscreen() {
    const supported = !!(fsApi && fsApi.available());
    $("#admin-fullscreen").classList.toggle("hidden", !supported);
    const on = supported && fsApi.active();
    $("#set-fullscreen")
      .querySelectorAll("button")
      .forEach((b) => b.classList.toggle("active", (b.dataset.v === "on") === on));
    if (on) dismissFullscreenTip();
  }

  // 首页全屏引导条：进入首页 0.5 秒后从顶部拉下，本次页面加载只提示一次
  const fullscreenTip = $("#fullscreen-tip");
  let fullscreenTipTimer = 0;
  let fullscreenTipHideTimer = 0;
  let fullscreenTipShown = false;
  let fullscreenTipIdleTimer = 0;

  // 引导条展示后，用户 5 秒内没有任何操作就自动收回；有操作则重新计时
  const FULLSCREEN_TIP_IDLE_MS = 5000;

  function resetFullscreenTipIdle() {
    clearTimeout(fullscreenTipIdleTimer);
    if (!fullscreenTip.classList.contains("show")) return;
    fullscreenTipIdleTimer = setTimeout(dismissFullscreenTip, FULLSCREEN_TIP_IDLE_MS);
  }

  ["pointerdown", "keydown", "wheel"].forEach((type) => {
    document.addEventListener(type, resetFullscreenTipIdle, { passive: true });
  });

  function showFullscreenTip() {
    fullscreenTipShown = true;
    clearTimeout(fullscreenTipHideTimer);
    fullscreenTip.classList.remove("hidden");
    // 强制回流，让「屏幕外 + 透明」的起始状态先生效，再加 show 触发下拉动画
    void fullscreenTip.offsetWidth;
    fullscreenTip.classList.add("show");
    resetFullscreenTipIdle();
  }

  function dismissFullscreenTip() {
    if (fullscreenTip.classList.contains("hidden")) return;
    clearTimeout(fullscreenTipHideTimer);
    clearTimeout(fullscreenTipIdleTimer);
    fullscreenTip.classList.remove("show");
    fullscreenTipHideTimer = setTimeout(() => fullscreenTip.classList.add("hidden"), 800);
  }

  function scheduleFullscreenTip() {
    if (fullscreenTipShown || !fsApi || !fsApi.available() || fsApi.active()) return;
    clearTimeout(fullscreenTipTimer);
    fullscreenTipTimer = setTimeout(() => {
      if (fullscreenTipShown || !fsApi || !fsApi.available() || fsApi.active()) return;
      // 已经离开首页就不再打扰，下次回到首页重新计时
      if (views.home.classList.contains("hidden")) return;
      showFullscreenTip();
    }, 500);
  }

  /* ---------- 界面字号（全局设置） ---------- */
  // 五档字号，滑块从左到右：更小 / 小 / 标准 / 大 / 更大
  // 小字号用来抵消系统大字体，大字号让眼睛不好的家长也能看清
  const UI_FONT_LEVELS = [
    { key: "xsmall", label: "更小", scale: 0.8 },
    { key: "small", label: "小", scale: 0.9 },
    { key: "normal", label: "标准", scale: 1 },
    { key: "large", label: "大", scale: 1.12 },
    { key: "xlarge", label: "更大", scale: 1.25 },
  ];
  const UI_FONT_DEFAULT_INDEX = 2;
  // 系统字体放大倍数（只在启动时测量一次；未放大为 1）
  let systemFontScale = 0;

  function uiFontIndex(key) {
    const i = UI_FONT_LEVELS.findIndex((l) => l.key === key);
    return i < 0 ? UI_FONT_DEFAULT_INDEX : i;
  }

  // 手机把系统字体调大后，浏览器 / WebView 会把页面文字整体放大，排版会被撑坏。
  // 用 canvas 排版宽度与真实渲染宽度对比得到放大倍数，再用 --fs 反向抵消。
  function detectSystemFontScale() {
    if (systemFontScale) return systemFontScale;
    systemFontScale = 1;
    try {
      const ctx = document.createElement("canvas").getContext("2d");
      if (!ctx) return systemFontScale;
      const text = "国国国";
      ctx.font = '100px "Microsoft YaHei", "PingFang SC", sans-serif';
      const expect = ctx.measureText(text).width;
      // canvas 字体设置失败时宽度会明显偏小，这种测量结果直接作废
      if (expect < 150) return systemFontScale;
      const probe = document.createElement("span");
      probe.textContent = text;
      probe.style.cssText =
        "position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;" +
        "font-size:100px;line-height:1;letter-spacing:0;";
      document.body.appendChild(probe);
      const actual = probe.getBoundingClientRect().width;
      probe.remove();
      if (actual > 0) {
        const ratio = actual / expect;
        // 只有明显放大才补偿，避免测量误差把正常界面缩小
        if (ratio > 1.05) systemFontScale = Math.min(2, ratio);
      }
    } catch (e) {
      systemFontScale = 1;
    }
    return systemFontScale;
  }

  // 把「家长选的档位 ÷ 系统放大倍数」写进 --fs，CSS 里所有字号都乘这个系数
  function applyUiFont() {
    const idx = uiFontIndex(Storage.uiFont());
    const scale = UI_FONT_LEVELS[idx].scale / detectSystemFontScale();
    document.documentElement.style.setProperty("--fs", scale.toFixed(3));
    refreshUiFont(idx);
  }

  // 滑块位置、当前档位文字、下方五个标签的高亮
  function refreshUiFont(idx) {
    const i = typeof idx === "number" ? idx : uiFontIndex(Storage.uiFont());
    $("#ui-font-range").value = String(i);
    $("#ui-font-now").textContent = UI_FONT_LEVELS[i].label;
    $("#ui-font-labels")
      .querySelectorAll("span")
      .forEach((el, n) => el.classList.toggle("active", n === i));
  }

  // 练习页顶部悬浮面板展开/收起：按小朋友保存（默认展开）
  let drawerTimer = 0;

  function refreshQuizTools() {
    clearTimeout(drawerTimer);
    drawerTimer = 0;
    const on = Storage.pref(Storage.PREF_KEYS.TOOLS);
    const wrap = $("#quiz-tools-wrap");
    wrap.classList.remove("drawer-out");
    wrap.classList.toggle("collapsed", !on);
    $("#btn-tools-hide").setAttribute("aria-expanded", String(on));
    $("#btn-tools-show").setAttribute("aria-expanded", String(on));
  }

  // 折叠/展开的 0.24s 内舞台高度持续变化，逐帧重算田字格尺寸才能平滑缩放
  let toolsResizeRaf = 0;
  function resizeWhileToolsAnimate() {
    cancelAnimationFrame(toolsResizeRaf);
    const until = performance.now() + 260;
    const tick = (now) => {
      if (views.quiz.classList.contains("hidden")) return;
      applyGridLayout();
      toolsResizeRaf = now < until ? requestAnimationFrame(tick) : 0;
    };
    toolsResizeRaf = requestAnimationFrame(tick);
  }

  function setToolsExpanded(on) {
    Storage.setPref(Storage.PREF_KEYS.TOOLS, on);
    if (on) {
      refreshQuizTools();
      resizeWhileToolsAnimate();
      return;
    }
    const wrap = $("#quiz-tools-wrap");
    if (wrap.classList.contains("drawer-out")) return;
    // 抽屉：按钮先整体向右滑进灰色关闭区，滑完再折叠面板
    wrap.classList.add("drawer-out");
    drawerTimer = setTimeout(() => {
      drawerTimer = 0;
      refreshQuizTools();
      resizeWhileToolsAnimate();
    }, 200);
  }
  $("#btn-tools-hide").addEventListener("click", () => setToolsExpanded(false));
  $("#btn-tools-show").addEventListener("click", () => setToolsExpanded(true));
  displayRefreshers.push(refreshQuizTools);

  // 重读本题（答对后正在播夸奖语音并即将进入下一题，此时重读会打断语音回调，忽略）
  $("#btn-read").addEventListener("click", () => {
    const q = session.current;
    if (!q || q.locked) return;
    Speaker.readQuestion(q.target);
  });
  // 帮帮我：亮出正确答案（本题不计分）
  $("#btn-help").addEventListener("click", useHelp);
  // 跳过：不记录对错、不得星，仅推进题号进度（幂等，不重复计数）
  $("#btn-skip").addEventListener("click", () => {
    clearSessionTimers(); // 取消上一题未走完的“夸奖后进入下一题”流程
    Speaker.stop();
    session.streak = 0; // 跳过不算首次答对，连续链中断
    const q = session.current;
    if (q) markDone(q);
    nextQuestion();
  });
  // 点击小朋友的名字：先加载全局资源（内置楷体、提示语、名字语音、星星播报、礼物语音），
  // 全部就绪后才进入选册页；题目语音留到点册/答题过程中按需加载
  let enteringUser = false;
  $("#user-list").addEventListener("click", (e) => {
    const card = e.target.closest(".user-card");
    if (!card || enteringUser) return;
    const user = Storage.users().find((u) => u.id === card.dataset.id);
    if (!user) return;
    Storage.setCurrent(user.id);
    // 埋点：进入小朋友（上报设备/浏览器/分辨率等环境信息，IP 由服务端补）
    try { if (window.Cloud) Cloud.reportEnterChild(user.id, "home", user.name); } catch (e) { /* Cloud 未加载时静默 */ }
    enteringUser = true;
    let loadingShown = false;
    const showTimer = setTimeout(() => {
      loadingShown = true;
      showLoading(`正在为${user.name}更新应用资源`);
    }, 150);
    Speaker.preloadGlobal(user.name, updateLoading).then(() => {
      clearTimeout(showTimer);
      enteringUser = false;
      if (loadingShown) hideLoading();
      renderVolumes(user);
    });
  });
  // 选择某一册：认字模式进入练习，写字模式进入写字页；点右侧汉字表区则先查看该册汉字表
  $("#volume-list").addEventListener("click", (e) => {
    const card = e.target.closest(".volume-card");
    if (!card) return;
    const volume = window.VOLUMES.find((v) => String(v.id) === card.dataset.id);
    if (!volume) return;
    // 记住最近点开的册，下次进入该小朋友的选册页时排在第一项
    Storage.setLastVolume(volume.id);
    if (e.target.closest(".volume-sheet")) {
      renderVolumeWords(volume);
      return;
    }
    const user = Storage.currentUser();
    if (user && Storage.learnMode(user.id) === "write") {
      resetWritingMark();
      renderWriting(volume);
      Speaker.playWritingWelcome(user.name);
    } else enterVolume(user, volume);
  });
  // 小书桌顶部「认字 | 写字」切换（按小朋友保存）
  $("#volume-mode").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-v]");
    if (!btn) return;
    Storage.setLearnMode(btn.dataset.v, Storage.currentId());
    renderVolumes(Storage.currentUser());
  });
  // 写字页：点推荐区或其他区的田字格都会弹出临摹模态框；顶部「返回」回到小书桌
  $("#view-writing").addEventListener("click", (e) => {
    const cell = e.target.closest(".wcell");
    if (!cell) return;
    openWritingTrace(cell.dataset.char, cell);
  });
  // 写字页「退出」：与练习页的「结束」一致，先弹应用内确认框，确定后回到选册页
  $("#btn-writing-back").addEventListener("click", () => {
    $("#writing-quit-dialog").classList.remove("hidden");
  });
  $("#writing-quit-dialog").addEventListener("click", () => {
    $("#writing-quit-dialog").classList.add("hidden");
  });
  $("#btn-writing-quit-ok").addEventListener("click", (e) => {
    e.stopPropagation(); // 避免触发遮罩的关闭逻辑
    $("#writing-quit-dialog").classList.add("hidden");
    backToVolumes();
  });
  // 写字页顶部手势 / 语音开关：与临摹页共享同一份状态与存储
  $("#btn-writing-gesture").addEventListener("click", () => {
    if (!window.TraceView) return;
    TraceView.setGesture(!TraceView.getGesture());
    refreshWritingToggles();
  });
  $("#btn-writing-voice").addEventListener("click", () => {
    if (!window.TraceView) return;
    TraceView.setVoice(!TraceView.getVoice());
    refreshWritingToggles();
  });
  // 临摹模态框：与礼物放大框一致，只有点内容区域外才关闭
  $("#trace-modal").addEventListener("click", (e) => {
    if (e.target.closest(".trace-modal-inner")) return;
    closeTraceModal();
  });
  // 临摹模态框内任何 pointerdown 都中断自动关闭倒计时
  $("#trace-modal").addEventListener("pointerdown", () => {
    if (traceCloseCountdownTimer) cancelTraceCloseCountdown();
  });
  // 「关闭」按钮：手动点击立即关闭
  $("#btn-trace-close").addEventListener("click", () => {
    closeTraceModal();
  });
  // 写字页顶部按钮条折叠 / 展开（与临摹页、练习页一致）
  const writingToolsWrap = $("#writing-tools-wrap");
  const writingToolsHide = $("#btn-writing-tools-hide");
  const writingToolsShow = $("#btn-writing-tools-show");
  let writingDrawerTimer = 0;
  writingToolsHide.addEventListener("click", () => {
    if (writingToolsWrap.classList.contains("drawer-out")) return;
    writingToolsWrap.classList.add("drawer-out");
    writingDrawerTimer = setTimeout(() => {
      writingDrawerTimer = 0;
      writingToolsWrap.classList.remove("drawer-out");
      writingToolsWrap.classList.add("collapsed");
    }, 200);
    writingToolsHide.setAttribute("aria-expanded", "false");
    writingToolsShow.setAttribute("aria-expanded", "true");
  });
  writingToolsShow.addEventListener("click", () => {
    clearTimeout(writingDrawerTimer);
    writingDrawerTimer = 0;
    writingToolsWrap.classList.remove("drawer-out");
    writingToolsWrap.classList.remove("collapsed");
    writingToolsHide.setAttribute("aria-expanded", "true");
    writingToolsShow.setAttribute("aria-expanded", "false");
  });
  // 册目列表、汉字表、练习记录、练习设置、应用设置、礼物橱窗、礼物记录与礼物袋网格滚动时更新边缘淡出与滚动条显隐；窗口尺寸变化时重新计算
  bindScrollFx($("#volume-list"));
  bindScrollFx($("#word-list"), $("#word-sheet"));
  bindScrollFx($("#writing-scroll"));
  bindScrollFx($("#history-list"));
  bindScrollFx($("#settings-scroll"));
  bindScrollFx($("#admin-scroll"));
  bindScrollFx($("#gift-shelf"));
  bindScrollFx($("#gift-list"));
  bindScrollFx($("#gift-box"));
  bindScrollFx($("#gift-grid"));
  bindScrollFx($(".about-card"));
  window.addEventListener("resize", () => {
    updateScrollFade($("#volume-list"));
    updateScrollFade($("#word-list"), $("#word-sheet"));
    updateScrollFade($("#writing-scroll"));
    updateScrollFade($("#history-list"));
    updateScrollFade($("#settings-scroll"));
    updateScrollFade($("#admin-scroll"));
    updateScrollFade($("#gift-shelf"));
    updateScrollFade($("#gift-list"));
    updateScrollFade($("#gift-box"));
    // 转屏或改变窗口后推荐区可能需要换列数，重新排一次
    if (writingVolume && !views.writing.classList.contains("hidden")) {
      if (writingRecommendCols() !== writingCols) renderWriting(writingVolume);
    }
    closeGiftBubble(); // 窗口尺寸变化后气泡位置失效
    scheduleGiftReflow(); // 展柜打开时按新窗口重新计算橱窗容量
  });
  // 汉字表小喇叭：先加载该字的语音（未缓存时显示进度条），就绪后再播放
  let loadingWordAudio = false;

  function playEntryAudio(entry) {
    if (loadingWordAudio) return;
    const urls = Speaker.entryUrls(entry);
    // 全部已缓存时直接播放，不弹加载框
    if (urls.every((u) => Resource.cache.has(u))) {
      Speaker.readEntry(entry);
      return;
    }
    loadingWordAudio = true;
    let shown = false;
    let progress = [0, urls.length];
    // 与进入练习页一致：加载很快时不闪进度条，超过 150ms 才显示
    const showTimer = setTimeout(() => {
      shown = true;
      showLoading(`正在加载「${entry.char}」的语音`);
      updateLoading(progress[0], progress[1]);
    }, 150);
    Speaker.preloadAll(urls, (done, total) => {
      progress = [done, total];
      if (shown) updateLoading(done, total);
    }).then(() => {
      clearTimeout(showTimer);
      loadingWordAudio = false;
      if (shown) hideLoading();
      Speaker.readEntry(entry);
    });
  }

  // 汉字表：点小喇叭播放读音、组词和注解，点整行进入通用单字详情页
  $("#word-list").addEventListener("click", (e) => {
    const row = e.target.closest(".word-item");
    if (!row) return;
    const entry = volumeWordVolume && volumeWordVolume.entries[Number(row.dataset.idx)];
    if (!entry) return;
    if (e.target.closest(".word-play")) {
      playEntryAudio(entry);
      return;
    }
    openCharCard(entry, { onBack: () => renderVolumeWords(volumeWordVolume) });
  });
  // 汉字表返回册目页
  $("#btn-words-back").addEventListener("click", backToVolumes);
  $("#btn-volume-back").addEventListener("click", renderHome);
  // 选册页「练习设置」：按当前小朋友读取并展示设置
  $("#btn-settings").addEventListener("click", renderSettings);
  $("#btn-settings-back").addEventListener("click", backToVolumes);

  // 创建小朋友：输入名字
  const dialog = $("#user-dialog");
  const nameInput = $("#user-name-input");
  function openUserDialog() {
    nameInput.value = "";
    dialog.classList.remove("hidden");
    nameInput.focus();
  }
  function closeUserDialog() {
    dialog.classList.add("hidden");
  }
  $("#btn-create-user").addEventListener("click", openUserDialog);
  $("#btn-user-cancel").addEventListener("click", closeUserDialog);
  // 应用设置：新增完成后若仍在应用设置页则刷新列表，否则回首页
  function afterUserAdded() {
    closeUserDialog();
    if (views.admin.classList.contains("hidden")) renderHome();
    else renderAdmin();
  }
  $("#btn-user-ok").addEventListener("click", () => {
    const name = nameInput.value.trim();
    if (!name) {
      nameInput.focus();
      return;
    }
    const newUser = Storage.addUser(name);
    afterUserAdded();
    // 埋点：新建并进入小朋友（环境信息采集同上）
    try { if (newUser && window.Cloud) Cloud.reportEnterChild(newUser.id, "new_user", newUser.name); } catch (e) { /* 静默 */ }
  });
  nameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") $("#btn-user-ok").click();
  });

  // 练习设置：候选字数、每组题数、每日生字上限（只写当前小朋友，改动后下一组练习生效）
  $("#set-options").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-v]");
    if (!btn) return;
    Storage.setQuizOptions(btn.dataset.v, Storage.currentId());
    refreshSettings(Storage.currentUser());
  });
  $("#set-count").addEventListener("change", () => {
    $("#set-count").value = Storage.setQuizCount($("#set-count").value, Storage.currentId());
  });
  $("#set-newlimit").addEventListener("change", () => {
    $("#set-newlimit").value = Storage.setDailyNewLimit(
      $("#set-newlimit").value,
      Storage.currentId()
    );
  });
  // 优先顺序：复习优先 / 生字优先（胶囊开关，样式同礼物展柜的「橱窗｜记录」）
  $("#set-order").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-v]");
    if (!btn) return;
    Storage.setQuizOrder(btn.dataset.v, Storage.currentId());
    refreshSettings(Storage.currentUser());
  });
  // 临摹判定松紧：宽松 / 标准 / 严格（按小朋友保存，重新进入写一写时生效）
  $("#set-trace-level").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-v]");
    if (!btn) return;
    Storage.setTraceLevel(btn.dataset.v, Storage.currentId());
    refreshSettings(Storage.currentUser());
  });
  // 写字设置：推荐换字阈值与写字页展现范围（按小朋友保存）
  $("#set-trace-limit").addEventListener("change", () => {
    $("#set-trace-limit").value = Storage.setTraceLimit(
      $("#set-trace-limit").value,
      Storage.currentId()
    );
  });
  $("#set-writing-scope").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-v]");
    if (!btn) return;
    Storage.setWritingScope(btn.dataset.v, Storage.currentId());
    refreshSettings(Storage.currentUser());
  });

  // 练习设置里的「学习重置」：应用内二次确认
  // 确认后清空该小朋友的学习进度与练习记录，礼物、练习设置等其余数据保留
  const learningResetDialog = $("#learning-reset-dialog");
  $("#btn-learning-reset").addEventListener("click", () => {
    learningResetDialog.classList.remove("hidden");
  });
  learningResetDialog.addEventListener("click", () => {
    learningResetDialog.classList.add("hidden");
  });
  $("#btn-learning-reset-ok").addEventListener("click", (e) => {
    e.stopPropagation(); // 避免触发遮罩的关闭逻辑
    learningResetDialog.classList.add("hidden");
    Storage.clearUserData();
  });

  /* ---------- 数据导入 / 导出 ---------- */
  // 导入结果提示：成功摘要或失败原因
  const dataMessageDialog = $("#data-message-dialog");
  function showDataMessage(title, note) {
    $("#data-message-title").textContent = title;
    $("#data-message-note").textContent = note;
    dataMessageDialog.classList.remove("hidden");
  }
  dataMessageDialog.addEventListener("click", () => dataMessageDialog.classList.add("hidden"));

  // 文件名中不能出现的字符替换为下划线
  function safeFileName(name) {
    return String(name || "小朋友").replace(/[\\/:*?"<>|\s]+/g, "_");
  }

  // 导出：把当前小朋友的全部相关数据打包为 JSON 并触发下载
  $("#btn-data-export").addEventListener("click", () => {
    const user = Storage.currentUser();
    if (!user) {
      showDataMessage("无法导出", "尚未选择小朋友，请先选择后再试。");
      return;
    }
    const backup = Storage.exportUserData(user.id);
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `识字数据-${safeFileName(user.name)}-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  // 导入：选择文件 → 校验格式 → 二次确认后覆盖当前小朋友的相关数据
  const importFile = $("#import-file");
  const importDialog = $("#import-dialog");
  let pendingImport = null;

  function closeImportDialog() {
    pendingImport = null;
    importDialog.classList.add("hidden");
  }

  $("#btn-data-import").addEventListener("click", () => {
    importFile.value = ""; // 清空后可重复选择同一个文件
    importFile.click();
  });

  importFile.addEventListener("change", () => {
    const file = importFile.files && importFile.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let raw = null;
      try {
        raw = JSON.parse(String(reader.result));
      } catch (e) {
        showDataMessage("导入失败", "文件内容不是合法的 JSON，无法解析。");
        return;
      }
      try {
        Storage.validateUserData(raw); // 先在确认前校验，避免确认后才报错
      } catch (err) {
        showDataMessage("导入失败", err.message);
        return;
      }
      const user = Storage.currentUser();
      if (!user) {
        showDataMessage("无法导入", "尚未选择小朋友，请先选择后再试。");
        return;
      }
      pendingImport = raw;
      const fromName = raw.user && raw.user.name ? `「${raw.user.name}」的` : "这份";
      $("#import-dialog-note").textContent =
        `即将把${fromName}备份导入到当前小朋友「${user.name}」，覆盖其学习进度、` +
        "练习记录、礼物与练习设置。此操作不可恢复。";
      importDialog.classList.remove("hidden");
    };
    reader.onerror = () => showDataMessage("导入失败", "读取文件失败，请重试。");
    reader.readAsText(file);
  });

  // 只有点在遮罩空白处才关闭确认框，避免误触取消
  importDialog.addEventListener("click", (e) => {
    if (e.target === importDialog) closeImportDialog();
  });
  $("#btn-import-cancel").addEventListener("click", closeImportDialog);
  $("#btn-import-ok").addEventListener("click", (e) => {
    e.stopPropagation();
    const raw = pendingImport;
    closeImportDialog();
    if (!raw) return;
    try {
      const result = Storage.importUserData(raw);
      refreshSettings(Storage.currentUser());
      showDataMessage(
        "导入成功",
        `已恢复 ${result.progress} 个字的学习进度、${result.history} 条认字记录、` +
          `${result.traceHistory} 条写字记录、${result.gifts} 件礼物与 ${result.giftLog} 条礼物领取记录。`
      );
    } catch (err) {
      showDataMessage("导入失败", err.message);
    }
  });

  /* ---------- 云端同步（基于 Cloud.js） ---------- */

  // 上传：导出当前用户数据 → 调 Cloud.upload → 弹恢复码或冲突提示
  var cloudConflict = null; // 暂存冲突时的服务端信息，供后续决策

  $("#btn-cloud-upload").addEventListener("click", async () => {
    var user = Storage.currentUser();
    if (!user) {
      showDataMessage("无法上传", "尚未选择小朋友，请先选择后再试。");
      return;
    }
    var backup;
    try {
      backup = Storage.exportUserData(user.id);
    } catch (e) {
      showDataMessage("导出失败", e.message || "无法读取当前小朋友的数据。");
      return;
    }

    showDataMessage("正在上传…", "请稍候。"); // 先提示一个过渡
    try {
      var result = await Cloud.upload(user.id, backup);
      if (result.ok) {
        // 上传成功 → 显示恢复码对话框
        var code = Cloud.buildRecoveryCode(user.id);
        var note = result.isNew
          ? "首次云端上传成功，下面是你的恢复码。"
          : "云端上传成功。下面的恢复码未变，之前保存过可以直接用。";
        $("#cloud-recovery-note").textContent = note;
        $("#cloud-recovery-code").textContent = code;
        $("#cloud-recovery-dialog").classList.remove("hidden");
        // 隐藏 data-message（如果还显示的话）
        dataMessageDialog.classList.add("hidden");
      } else if (result.conflict) {
        // 版本冲突
        cloudConflict = {
          user: user,
          revision: result.revision,
          recovery_code: result.recovery_code,
        };
        var time = result.server_updated_at
          ? new Date(result.server_updated_at).toLocaleString()
          : "未知";
        $("#cloud-conflict-note").textContent =
          "云端已有较新版本（第 " + result.server_revision + " 版，更新时间 " + time + "）。" +
          "选择「下载最新版本」会拉取云端数据到当前小朋友；选择「强制覆盖」会用本地数据覆盖云端（会丢失对方改动）。";
        dataMessageDialog.classList.add("hidden");
        $("#cloud-conflict-dialog").classList.remove("hidden");
      } else {
        showDataMessage("上传失败", result.error || "未知错误。");
      }
    } catch (err) {
      showDataMessage("上传失败", err.message || "网络异常。");
    }
  });

  // 恢复码对话框：复制 + 关闭
  $("#btn-cloud-copy").addEventListener("click", function () {
    var code = $("#cloud-recovery-code").textContent;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(
        function () { $("#btn-cloud-copy").textContent = "已复制"; },
        function () { fallbackCopy(code); }
      );
    } else {
      fallbackCopy(code);
    }
  });
  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    document.body.removeChild(ta);
    $("#btn-cloud-copy").textContent = "已复制";
  }
  $("#cloud-recovery-dialog").addEventListener("click", function (e) {
    if (e.target === this) this.classList.add("hidden");
  });
  $("#btn-cloud-recovery-close").addEventListener("click", function () {
    $("#cloud-recovery-dialog").classList.add("hidden");
    $("#btn-cloud-copy").textContent = "复制";
  });

  // 版本冲突对话框
  $("#cloud-conflict-dialog").addEventListener("click", function (e) {
    if (e.target === this) this.classList.add("hidden");
  });
  $("#btn-cloud-conflict-download").addEventListener("click", async function () {
    $("#cloud-conflict-dialog").classList.add("hidden");
    if (!cloudConflict) return;
    // 下载云端最新版本到当前小朋友
    var r = await Cloud.download(cloudConflict.recovery_code);
    handleCloudDownloadResult(r);
    cloudConflict = null;
  });
  $("#btn-cloud-conflict-force").addEventListener("click", async function () {
    $("#cloud-conflict-dialog").classList.add("hidden");
    if (!cloudConflict) return;
    // 强制覆盖：先下载拿到服务端 revision，然后用更高 base_revision 再上传
    var user = cloudConflict.user;
    var backup = Storage.exportUserData(user.id);
    var bind = Cloud.bindFromRecoveryCode(user.id, cloudConflict.recovery_code);
    // 把 revision 手动拉高 1000，确保服务器认为这是新版本
    Cloud.setRevision(user.id, (cloudConflict.revision || 0) + 1000);
    var r = await Cloud.upload(user.id, backup);
    if (r.ok) {
      showDataMessage("已覆盖", "本地数据已强制上传到云端。");
    } else {
      showDataMessage("覆盖失败", r.error || "未知错误。");
    }
    cloudConflict = null;
  });

  // 恢复对话框：输入恢复码下载
  $("#btn-cloud-download").addEventListener("click", function () {
    $("#cloud-recovery-input").value = "";
    $("#cloud-download-status").textContent = "";
    $("#cloud-download-status").className = "cloud-download-status";
    $("#cloud-download-dialog").classList.remove("hidden");
    $("#cloud-recovery-input").focus();
  });
  $("#cloud-download-dialog").addEventListener("click", function (e) {
    if (e.target === this) this.classList.add("hidden");
  });
  $("#btn-cloud-download-cancel").addEventListener("click", function () {
    $("#cloud-download-dialog").classList.add("hidden");
  });
  $("#cloud-recovery-input").addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      $("#btn-cloud-download-go").click();
    }
  });
  $("#btn-cloud-download-go").addEventListener("click", async function () {
    var code = $("#cloud-recovery-input").value.trim();
    var statusEl = $("#cloud-download-status");
    if (!code) {
      statusEl.textContent = "请先粘贴恢复码。";
      statusEl.className = "cloud-download-status error";
      return;
    }
    statusEl.textContent = "正在从云端恢复…";
    statusEl.className = "cloud-download-status";
    try {
      var result = await Cloud.download(code);
      if (!result.ok) {
        statusEl.textContent = result.error || "恢复失败。";
        statusEl.className = "cloud-download-status error";
        return;
      }
      $("#cloud-download-dialog").classList.add("hidden");
      handleCloudDownloadResult(result);
    } catch (err) {
      statusEl.textContent = err.message || "网络错误。";
      statusEl.className = "cloud-download-status error";
    }
  });

  // 下载成功后的处理：让用户选择覆盖当前小朋友还是新建
  async function handleCloudDownloadResult(result) {
    var user = Storage.currentUser();
    if (!user) {
      showDataMessage("无法恢复", "尚未选择小朋友，请先选择后再试。");
      return;
    }
    // 校验数据格式
    try {
      Storage.validateUserData(result.payload);
    } catch (err) {
      showDataMessage("数据损坏", err.message || "云端数据格式不正确。");
      return;
    }
    var fromName = (result.payload && result.payload.user && result.payload.user.name) ||
      (result.backup_name || "云端备份");
    showDataMessage(
      "恢复数据",
      "即将把「" + fromName + "」的云端数据恢复到当前小朋友「" + user.name + "」，" +
        "覆盖其学习进度、练习记录、礼物与练习设置。此操作不可恢复。" +
        "\n\n（恢复后会自动绑定云端恢复码，后续可继续上传/同步。）"
    );
    // 覆盖导入
    try {
      var apply = Storage.importUserData(result.payload);
      // 绑定恢复码到当前小朋友
      Cloud.bindFromRecoveryCode(user.id, result.bid + "::" + result.secret);
      Cloud.setRevision(user.id, result.revision);
      refreshSettings(user);
      showDataMessage(
        "恢复成功",
        "已恢复 " + apply.progress + " 个字的学习进度、" + apply.history + " 条认字记录、" +
          apply.traceHistory + " 条写字记录、" + apply.gifts + " 件礼物与 " +
          apply.giftLog + " 条礼物领取记录。"
      );
    } catch (err) {
      showDataMessage("恢复失败", err.message);
    }
  }

  $("#btn-history").addEventListener("click", openHistory);
  // 结束本组练习（已作答的记录保留），回到该小朋友的册目选择页
  // 不用系统 confirm：手机端 WebView 的系统对话框可能触发返回或关闭页面等不一致行为；
  // 改为应用内对话框，点「确定」才结束，点屏幕其他位置直接关闭对话框
  $("#btn-quit").addEventListener("click", () => {
    $("#quit-dialog").classList.remove("hidden");
  });
  $("#quit-dialog").addEventListener("click", () => {
    $("#quit-dialog").classList.add("hidden");
  });
  $("#btn-quit-ok").addEventListener("click", (e) => {
    e.stopPropagation(); // 避免触发遮罩的关闭逻辑
    $("#quit-dialog").classList.add("hidden");
    // 退出时作废代次、清空当前题并清掉全部延时，防止离开后仍自动出题或补写记录
    session.gen += 1;
    session.current = null;
    clearSessionTimers();
    Speaker.stop();
    backToVolumes();
  });
  // 练习记录页顶部的「记录｜统计」胶囊
  $("#history-tab").addEventListener("click", (e) => {
    const btn = e.target.closest(".setting-switch-btn");
    if (!btn || btn.dataset.v === historyTab) return;
    historyTab = btn.dataset.v;
    renderHistory();
  });
  // 练习记录从"选册页"进入，返回时回到该小朋友的选册页
  $("#btn-history-back").addEventListener("click", backToVolumes);
  // 记录里的汉字、统计里的错字：点击进入通用单字详情页，返回时回到当前标签
  $("#history-list").addEventListener("click", (e) => {
    const wchar = e.target.closest(".stats-wchar");
    if (wchar) {
      const entry = statsEntries[Number(wchar.dataset.idx)];
      if (entry) openCharCard(entry, { onBack: renderHistory });
      return;
    }
    const el = e.target.closest(".hchar");
    if (!el) return;
    const entry = historyEntries[Number(el.dataset.idx)];
    if (entry) openCharCard(entry, { onBack: renderHistory });
  });
  // 单字详情页：读音 + 组词 + 注解
  $("#btn-card-read").addEventListener("click", () => {
    if (cardEntry) Speaker.readEntry(cardEntry);
  });
  // 单字详情页：点田字格打开临摹模态框（与写字页同一套逻辑与加载体验）
  $("#card-grid").addEventListener("click", openCardTrace);
  $("#btn-card-back").addEventListener("click", () => {
    if (cardOnBack) cardOnBack();
  });
  // 按记录页模式清理对应数据，认字与写字互不影响
  $("#btn-reset").addEventListener("click", () => {
    const isWriting = historyMode === "write";
    const message = isWriting
      ? "确定要清除这位小朋友的所有写字记录和临摹次数吗？此操作不可恢复。"
      : "确定要清除这位小朋友的所有认字记录和学习进度吗？此操作不可恢复。";
    if (confirm(message)) {
      if (isWriting) Storage.clearTraceData();
      else Storage.clearReadData();
      renderHistory();
    }
  });
  // 结束页“返回”：回到该小朋友的册目选择页
  $("#btn-again").addEventListener("click", backToVolumes);
  // 继续答题：沿用上一组所选册，立即开始新一组
  $("#btn-continue").addEventListener("click", () => {
    const volume = window.VOLUMES.find((v) => String(v.id) === session.volumeId);
    if (!volume) {
      renderHome();
      return;
    }
    const user = Storage.users().find((u) => u.id === session.userId) || Storage.currentUser();
    enterVolume(user, volume);
  });
  // 练习页顶部的礼物图标：进入当前小朋友的礼物展柜，返回时回到练习页
  $("#btn-gift").addEventListener("click", () => {
    openGiftView("quiz");
  });
  // 写字页顶部的礼物图标：进入礼物展柜，返回时回到写字页
  $("#btn-writing-gift").addEventListener("click", () => {
    openGiftView("writing");
  });
  // 小书桌左上角：进入趣味小课堂
  $("#btn-activities").addEventListener("click", () => {
    renderActivities();
  });
  // 入口上方的小气泡同样可点，点了也直接进小课堂
  $("#activities-hint").addEventListener("click", () => {
    renderActivities();
  });
  $("#btn-activities-back").addEventListener("click", backToVolumes);
  // 大厅卡片：非「即将上线」的活动按需加载并进入
  $("#activities-grid").addEventListener("click", (e) => {
    const card = e.target.closest(".activity-card");
    if (!card || card.disabled) return;
    openActivity(card.dataset.id);
  });
  bindScrollFx($("#activities-grid"));
  // 小书桌副标题右侧的礼物图标：进入礼物展柜，返回时回到小书桌
  $("#btn-volume-gift").addEventListener("click", () => {
    openGiftView("volumes");
  });
  // 结束页礼物入口：未领取时打开礼物袋，已领取时直接查看展柜
  $("#btn-gift-open").addEventListener("click", () => {
    cleanupResultFx(); // 点击后立即隐藏小手和水波纹，避免挡住礼物弹窗/展柜
    if (giftClaimed) {
      openGiftView("result");
    } else {
      openGiftPicker();
    }
  });
  $("#btn-gifts-back").addEventListener("click", () => {
    closeGiftBubble();
    stopGiftAudioPrefetch(); // 退出展柜时停止礼物音频逐个加载
    // 从活动内打开的展柜：回到仍挂载着的活动（时钟进度不丢），并重算一次布局
    if (giftsReturnView === "activity") {
      if (activeActivity) {
        show("activity");
        window.dispatchEvent(new Event("resize"));
      } else {
        show("volumes"); // 刷新等异常情况下活动已不在，退回小书桌
      }
      return;
    }
    show(giftsReturnView);
    if (giftsReturnView === "quiz") applyGridLayout();
  });
  // 展柜模式切换（橱窗 / 盒子 / 记录）：收纳盒是临时状态，不记忆
  document.querySelectorAll(".gift-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      giftShelfMode = btn.dataset.mode;
      renderGiftShelf();
    });
  });
  // 橱窗：点礼物卡片 → 居中放大
  $("#gift-shelf").addEventListener("click", (e) => {
    const item = e.target.closest(".gift-shelf-item");
    if (!item || giftDragMoved) return; // 刚结束拖拽时不触发点击
    const gift = giftItems.find((g) => g.id === item.dataset.id);
    if (!gift) return;
    item.classList.remove("fresh"); // 点开看过之后，新礼物特效消失
    zoomGift(gift.name, item);
  });
  // 收纳盒：点礼物卡片 → 图标抖动，并在卡片上方弹出气泡（气泡里可一键放入橱窗）
  $("#gift-box").addEventListener("click", (e) => {
    const item = e.target.closest(".gift-box-item");
    if (!item || giftSwapping) return;
    const gift = giftItems.find((g) => g.id === item.dataset.id);
    if (!gift) return;
    item.classList.remove("pop");
    void item.offsetWidth; // 强制重排，连续点击都能重新播放
    item.classList.add("pop");
    playGiftNameSafe(gift.name); // 报出礼物名字，与放大展示时一致
    openGiftBubble(item);
  });
  // 收纳盒滚动时卡片会移出气泡箭头位置，直接收起（忽略点击卡片瞬间自身触发的滚动）
  $("#gift-box").addEventListener("scroll", () => {
    if (performance.now() - giftBubbleOpenedAt < 200) return;
    closeGiftBubble();
  });
  // 点空白处收起气泡；点另一件收纳盒礼物时由卡片点击自己切换
  document.addEventListener("click", (e) => {
    if (!giftBubbleEl || !giftBubbleEl.classList.contains("show")) return;
    if (e.target.closest(".gift-bubble")) return;
    if (e.target.closest(".gift-box-item")) return;
    closeGiftBubble();
  });
  // 点击大图上的礼物图标：
  // - 神秘礼物：触发打开流程（随机变成真实礼物 + 震撼动画）
  // - 普通礼物：左右晃动 + 点击音效（不会关闭大图）
  let mysteryOpening = false; // 打开动画进行中，期间阻止重复点击
  $("#gift-zoom-icon").addEventListener("click", (e) => {
    e.stopPropagation();
    if (mysteryOpening) return;
    if (giftZoomMysteryInstance) {
      openMysteryGift();
      return;
    }
    const icon = e.currentTarget;
    Sound.play("click");
    icon.classList.remove("shaking");
    void icon.offsetWidth; // 强制重排以重启动画
    icon.classList.add("shaking");
  });
  $("#gift-zoom-icon").addEventListener("animationend", (e) => {
    if (e.animationName === "gift-icon-shake") e.currentTarget.classList.remove("shaking");
  });
  // 放大 overlay：只有点卡片外区域才恢复——沿原路飞回卡片位置并缩小淡出，再隐藏遮罩
  $("#gift-zoom").addEventListener("click", (e) => {
    if (e.target.closest(".gift-zoom-inner")) return; // 点大图卡片内部不关闭
    if (mysteryOpening) return; // 打开动画进行中，禁止关闭
    const overlay = e.currentTarget;
    const inner = overlay.querySelector(".gift-zoom-inner");
    overlay.classList.remove("active"); // 背景遮罩淡出
    if (giftZoomFrom) {
      // 回到起飞时的卡片中心位置
      inner.style.transform = `translate(${giftZoomFrom.dx}px, ${giftZoomFrom.dy}px) scale(0.3)`;
      inner.style.opacity = "0";
      giftZoomFrom = null;
    }
    // 大图飞回卡片后，卡片上的图标做一次「变大 → 摇晃 → 恢复」强调动画
    const zoomedCard = giftZoomEl;
    giftZoomEl = null;
    setTimeout(() => {
      overlay.classList.add("hidden");
      if (zoomedCard) emphasizeGiftEl(zoomedCard.querySelector(".gift-shelf-icon, .gift-box-icon"));
    }, 320);
  });

  /* ---------- 橱窗拖拽排序 + 垃圾篓删除（统一用 Pointer Events，兼容鼠标/触摸/触控笔） ---------- */
  const giftShelf = $("#gift-shelf");
  const giftTrash = $("#gift-trash");
  let pointerDrag = null; // { id, ghost, offX, offY, pointerId, lastTarget, started }
  let pointerStart = null; // { id, x, y, pointerId } 记录按下位置，移动超过阈值才启动拖拽

  giftShelf.addEventListener("pointerdown", (e) => {
    if (giftShelfMode !== "shelf") return;
    if (e.button !== undefined && e.button !== 0) return;
    const item = e.target.closest(".gift-shelf-item");
    if (!item) return;
    // 不在 pointerdown 里 preventDefault，否则 click 事件会被吞掉，点击放大会失效；
    // 只记录起始位置，等移动超过阈值再正式启动拖拽
    pointerStart = { id: item.dataset.id, x: e.clientX, y: e.clientY, pointerId: e.pointerId };
  });

  giftShelf.addEventListener("pointermove", (e) => {
    // 还没按下，或已经启动了拖拽
    if (!pointerStart) return;
    if (e.pointerId !== pointerStart.pointerId) return;

    if (!pointerDrag) {
      // 尚未启动拖拽：判断移动距离是否超过阈值（5px），超过才视为拖拽而非点击
      const dx = e.clientX - pointerStart.x;
      const dy = e.clientY - pointerStart.y;
      if (Math.hypot(dx, dy) < 5) return;
      // 启动拖拽
      const item = giftShelf.querySelector(`.gift-shelf-item[data-id="${pointerStart.id}"]`);
      if (!item) { pointerStart = null; return; }
      const rect = item.getBoundingClientRect();
      const ghost = item.cloneNode(true);
      ghost.classList.add("gift-touch-ghost");
      ghost.style.width = rect.width + "px";
      ghost.style.left = (e.clientX - (pointerStart.x - rect.left)) + "px";
      ghost.style.top = (e.clientY - (pointerStart.y - rect.top)) + "px";
      document.body.appendChild(ghost);
      item.classList.add("dragging");
      giftDragId = item.dataset.id;
      giftDragMoved = false;
      giftTrash.classList.add("ready");
      pointerDrag = {
        id: item.dataset.id,
        ghost,
        offX: pointerStart.x - rect.left,
        offY: pointerStart.y - rect.top,
        pointerId: e.pointerId,
        lastTarget: null,
        started: true,
      };
      try { item.setPointerCapture(e.pointerId); } catch (err) {}
    }

    // 已在拖拽中：移动幽灵 + 命中检测
    e.preventDefault();
    const g = pointerDrag.ghost;
    g.style.left = (e.clientX - pointerDrag.offX) + "px";
    g.style.top = (e.clientY - pointerDrag.offY) + "px";
    g.style.display = "none";
    const dragEl = giftShelf.querySelector(`.gift-shelf-item[data-id="${pointerDrag.id}"]`);
    if (dragEl) { dragEl.style.visibility = "hidden"; dragEl.style.pointerEvents = "none"; }
    const offset = e.pointerType === "touch" ? 24 : 0;
    const hit = document.elementFromPoint(e.clientX, e.clientY - offset);
    if (dragEl) { dragEl.style.visibility = ""; dragEl.style.pointerEvents = ""; }
    g.style.display = "";
    giftShelf.querySelectorAll(".gift-shelf-item.drag-over").forEach((c) => c.classList.remove("drag-over"));
    if (hit && giftTrash.contains(hit)) {
      giftTrash.classList.add("hover");
      pointerDrag.lastTarget = "__trash__";
      return;
    }
    giftTrash.classList.remove("hover");
    const targetCard = hit ? hit.closest(".gift-shelf-item") : null;
    if (targetCard && targetCard.dataset.id !== pointerDrag.id) {
      targetCard.classList.add("drag-over");
      pointerDrag.lastTarget = targetCard.dataset.id;
    } else {
      pointerDrag.lastTarget = null;
    }
  });

  function endPointerDrag(e) {
    if (pointerStart && e.pointerId === pointerStart.pointerId) {
      // 如果没启动拖拽（点击），直接清理，让 click 事件正常触发放大
      if (!pointerDrag) {
        pointerStart = null;
        return;
      }
    }
    if (!pointerDrag || e.pointerId !== pointerDrag.pointerId) return;
    giftDragMoved = true; // 已发生拖拽，阻止后续 click 触发放大
    const pd = pointerDrag;
    const g = pd.ghost;
    g.style.display = "none";
    const dragEl = giftShelf.querySelector(`.gift-shelf-item[data-id="${pd.id}"]`);
    if (dragEl) { dragEl.style.visibility = "hidden"; dragEl.style.pointerEvents = "none"; }
    const offset = e.pointerType === "touch" ? 24 : 0;
    const hit = document.elementFromPoint(e.clientX, e.clientY - offset);
    if (dragEl) { dragEl.style.visibility = ""; dragEl.style.pointerEvents = ""; dragEl.classList.remove("dragging"); }
    g.style.display = "";
    g.remove();
    const targetEl = giftShelf.querySelector(".gift-shelf-item.drag-over");
    giftShelf.querySelectorAll(".gift-shelf-item.drag-over").forEach((c) => c.classList.remove("drag-over"));
    giftTrash.classList.remove("ready", "hover");
    if (hit && giftTrash.contains(hit)) {
      giftDragId = null;
      deleteGift(pd.id);
    } else if (dragEl && targetEl && targetEl !== dragEl) {
      swapShelf(dragEl, targetEl);
      persistGiftOrder();
      giftDragId = null;
    } else {
      persistGiftOrder();
      giftDragId = null;
    }
    giftDragOverId = null;
    pointerDrag = null;
    pointerStart = null;
    setTimeout(() => { giftDragMoved = false; }, 50);
  }
  giftShelf.addEventListener("pointerup", endPointerDrag);
  giftShelf.addEventListener("pointercancel", endPointerDrag);

  // 按当前橱窗 DOM 顺序回写 giftItems 并持久化
  // 收纳盒里的礼物不在橱窗 DOM 中，必须保持在它们后面，不能被排到前面
  function persistGiftOrder() {
    if (!giftDragId) return;
    const ids = [...giftShelf.querySelectorAll(".gift-shelf-item")].map((c) => c.dataset.id);
    const shelfItems = ids.map((id) => giftItems.find((g) => g.id === id)).filter(Boolean);
    const rest = giftItems.filter((g) => !ids.includes(g.id));
    giftItems = shelfItems.concat(rest);
    Storage.saveGifts(giftItems);
  }

  // 删除指定礼物：垃圾篓抖动 + 卡片缩小消失后重渲染
  function deleteGift(id) {
    Sound.play("trash"); // 删除音效
    // 垃圾篓变大抖动特效
    giftTrash.classList.remove("hover", "gulp");
    void giftTrash.offsetWidth; // 重新触发动画
    giftTrash.classList.add("gulp");
    const el = giftShelf.querySelector(`.gift-shelf-item[data-id="${id}"]`);
    if (el) {
      el.style.transition = "transform 0.25s ease, opacity 0.25s ease";
      el.style.transform = "scale(0.3)";
      el.style.opacity = "0";
    }
    setTimeout(() => {
      giftItems = giftItems.filter((g) => g.id !== id);
      Storage.removeGiftItem(id);
      giftTrash.classList.remove("ready", "gulp");
      renderGiftShelf();
    }, 260);
  }
  // 礼物袋：点一下选中，再点一下取消；超过可挑数量时提示先取消一件
  $("#gift-grid").addEventListener("click", (e) => {
    const item = e.target.closest(".gift-item");
    if (!item) return;
    const name = item.dataset.name;
    const idx = giftPicked.indexOf(name);
    if (idx >= 0) {
      giftPicked.splice(idx, 1);
      popGiftEmoji(item);
    } else if (giftPicked.length < giftQuota) {
      giftPicked.push(name);
      popGiftEmoji(item);
      Sound.play("pick"); // 先播选中音效，再播「你从礼物袋中挑选了：<礼物名称>」
      playGiftPickSafe(name);
    } else {
      // 已选满：不播放放大动画，改用偏低的提示音，与选中音（高音"叮"）区分
      $("#gift-pick-tip").textContent = `最多选 ${giftQuota} 件，可以先取消一件`;
      Sound.play("full");
      return;
    }
    updateGiftPickState();
    saveResume("result");
  });
  // 换一批（每个礼物袋仅一次）：旧礼物逐张缩小消失，再从非固定礼物中换一批弹入
  $("#btn-gift-refresh").addEventListener("click", () => {
    if (giftBagRefreshed || giftClaimed) return;
    giftBagRefreshed = true;
    $("#btn-gift-refresh").classList.add("hidden");
    Sound.play("swap");
    // 旧批次的已选项立即作废（否则动画期间还能点「收下礼物」领走旧礼物）
    giftPicked = [];
    updateGiftPickState();
    saveResume("result"); // 先记下「已换过」，避免动画期间退出后还能再换
    const grid = $("#gift-grid");
    grid.querySelectorAll(".gift-item").forEach((el) => el.classList.add("bag-out"));
    // 等旧卡片全部消失（0.2s 动画 + 逐张延迟）后再替换内容
    setTimeout(() => {
      const newBag = buildGiftBag(false);
      renderGiftBag(newBag, true);
      prefetchGiftAudios(newBag); // 换一批后重新逐个预取新批次的礼物名称音频
      grid.scrollTop = 0;
      grid.classList.remove("fade-top", "fade-bottom");
      requestAnimationFrame(() => updateScrollFade(grid));
      saveResume("result"); // 新一批礼物已替换完成
    }, 400);
  });
  // 收下礼物：写入计数 + 领取日志；每组只有一次挑选机会，
  // 没有取消按钮，点其他区域也不会关闭，只有选中礼物后点此按钮才关闭弹窗
  $("#btn-gift-ok").addEventListener("click", () => {
    if (giftClaimed || giftPicked.length === 0) return;
    const pickedCount = giftPicked.length;
    Storage.addGifts(giftPicked, session.userId);
    Storage.addGiftLog(giftPicked, session.stars, session.userId);
    giftClaimed = true;
    // 新礼物摆在橱窗顶部；进柜时若有旧礼物被挤进收纳盒，按这个数量播放飞入动画
    giftOverflowPending += pickedCount;
    giftOverflowUid = session.userId;
    stopGiftAudioPrefetch(); // 收下礼物、关闭礼物袋时停止逐个加载
    $("#gift-dialog").classList.add("hidden");
    Sound.play("correct");
    Speaker.playGiftSaved();
    renderGiftReward();
    // 礼物袋关闭后重新出现小手，指向「查看我的礼物」
    showGiftHand();
    saveResume("result"); // 已领取状态必须保存，避免刷新后重复领取
  });
  // 应用设置入口（首页左下角小齿轮）
  $("#btn-admin").addEventListener("click", renderAdmin);
  $("#btn-admin-add").addEventListener("click", openUserDialog);
  // 按钮音效开关（全局设置）：点一下切换开启/关闭
  $("#btn-click-sound").addEventListener("click", () => {
    Storage.setPref(Storage.PREF_KEYS.CLICK, !Storage.pref(Storage.PREF_KEYS.CLICK));
    refreshClickSound();
  });
  // 全屏模式（全局设置，仅环境支持时可见）：胶囊开关，默认关闭
  $("#set-fullscreen").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-v]");
    if (!btn || !fsApi || !fsApi.available()) return;
    const want = btn.dataset.v === "on";
    if (want === fsApi.active()) return;
    try {
      const result = want ? fsApi.enter() : fsApi.exit();
      // 标准 API 返回 Promise：成功或失败都按真实状态刷新，避免界面误报
      if (result && typeof result.then === "function") {
        result.then(refreshFullscreen, refreshFullscreen);
      }
    } catch (err) {
      refreshFullscreen();
    }
  });
  // 按 Esc 或浏览器自行退出全屏时，同步胶囊按钮状态
  if (fsApi) document.addEventListener(fsApi.event, refreshFullscreen);
  // 首页全屏引导条：一键开启全屏，成功后自动收起；× 直接关闭提示
  $("#btn-fullscreen-tip").addEventListener("click", () => {
    if (!fsApi || !fsApi.available()) return;
    try {
      const result = fsApi.enter();
      if (result && typeof result.then === "function") {
        result.then(refreshFullscreen, refreshFullscreen);
      }
    } catch (err) {
      refreshFullscreen();
    }
  });
  $("#btn-fullscreen-tip-close").addEventListener("click", dismissFullscreenTip);
  // 点击悬浮条以外的任意区域也收起提示；不拦截事件，点击照常传递给下方元素
  document.addEventListener("click", (e) => {
    if (!fullscreenTip.classList.contains("show") || fullscreenTip.contains(e.target)) return;
    dismissFullscreenTip();
  });
  // 界面字号（全局设置）：五档滑块，拖动时立即生效
  $("#ui-font-range").addEventListener("input", (e) => {
    const idx = Number(e.target.value);
    Storage.setUiFont(UI_FONT_LEVELS[idx].key);
    applyUiFont();
  });
  // 清理资源缓存（应用设置）：释放内存中的音频副本，并更换资源标记，
  // 让音频、字体、笔顺、图片等资源在后续加载时重新下载
  $("#btn-clear-resource-cache").addEventListener("click", () => {
    Resource.clearCache();
    const btn = $("#btn-clear-resource-cache");
    btn.textContent = "已清理";
    btn.disabled = true;
    setTimeout(() => {
      btn.textContent = "清理资源缓存";
      btn.disabled = false;
    }, 1200);
  });
  // 清空所有数据（应用设置）：需二次确认，删除全部小朋友、进度、记录、设置与缓存后刷新
  $("#btn-clear-all-data").addEventListener("click", () => {
    if (
      !confirm(
        "确定要清空所有数据吗？\n这将删除全部小朋友、学习进度、练习记录、设置与缓存，且不可恢复。"
      )
    )
      return;
    Resource.clearCache();
    Storage.clearAll();
    location.reload();
  });
  $("#btn-admin-back").addEventListener("click", renderHome);
  $("#admin-users").addEventListener("click", (e) => {
    const btn = e.target.closest(".btn-danger");
    if (!btn) return;
    const user = Storage.users().find((u) => u.id === btn.dataset.id);
    if (!user) return;
    if (!confirm(`确定删除「${user.name}」吗？该小朋友的练习记录会一并删除。`)) return;
    Storage.removeUser(user.id);
    renderAdmin();
  });

  // 首页右下角版本号：与 index.html 里的 CACHE_VERSION 保持一致
  $("#home-version").textContent = "v" + (window.APP_VERSION || "");

  // 匿名活跃上报：每天打开应用时上报一次设备活跃
  try {
    Cloud.reportActivity(Storage.currentId(), "device");
  } catch (e) { /* Cloud 模块未加载时静默忽略 */ }

  // 作者信息浮层：点首页底部「关于我」打开，点浮层以外区域关闭
  const aboutMask = $("#about-mask");
  const aboutAvatarSmall = $("#about-avatar");
  const aboutAvatarBig = $("#avatar-zoom-img");

  // 图片地址与音频/字体一致：拼上内容哈希（清单里查不到时回落到版本号），
  // 再带上资源缓存标记；内容没变的头像跨版本不会重复下载
  function imageUrl(rel) {
    const ver = Resource.hash(rel) || window.APP_VERSION || "1";
    return Resource.url(`assets/${rel}?h=${ver}`);
  }

  const AVATAR_SMALL_URL = imageUrl("images/about/avatar_small.jpg");
  const AVATAR_BIG_URL = imageUrl("images/about/avatar.jpg");

  // preload 完后把 img.src 换成 blobUrl；已缓存过（blobUrl 存在）则直接同步替换
  function applyBlobSrc(imgEl, url) {
    const blobUrl = Resource.getBlobUrl(url);
    if (blobUrl) {
      imgEl.src = blobUrl;
      return true;
    }
    return false;
  }

  // 预加载一张图片并把它挂到 img 元素上；已缓存则立刻替换不弹进度条
  function preloadAndApply(imgEl, url, title) {
    if (applyBlobSrc(imgEl, url)) return Promise.resolve(); // 已缓存，直接跳过
    showLoading(title);
    return Resource.preload([url], (done, total) => updateLoading(done, total)).then(() => {
      const applied = applyBlobSrc(imgEl, url);
      // 如果 Resource 因为超时等原因没拿到 blob，兜底用原始 URL 让浏览器渲染
      if (!applied) imgEl.src = url;
      hideLoading();
    });
  }

  let aboutOpening = false; // 防抖：避免 aboutMask 打开过程中重复点击触发多次 preload

  const openAbout = () => {
    if (aboutOpening) return;
    aboutOpening = true;
    preloadAndApply(aboutAvatarSmall, AVATAR_SMALL_URL, "正在加载头像...")
      .then(() => {
        aboutMask.classList.remove("hidden");
      })
      .finally(() => {
        aboutOpening = false;
      });
  };

  const closeAbout = () => aboutMask.classList.add("hidden");

  $("#btn-about").addEventListener("click", openAbout);
  $("#btn-about-close").addEventListener("click", closeAbout);
  // 遮罩本身铺满全屏，只有点在遮罩上（即浮层以外区域）才关闭
  aboutMask.addEventListener("click", (e) => {
    if (e.target === aboutMask) closeAbout();
  });

  // 头像大图预览：点小头像 → 先 preload 原图（若未缓存）→ 展开大图
  const avatarZoom = $("#avatar-zoom");
  let avatarZoomClosing = false;
  let avatarZoomOpening = false;

  const openAvatarZoom = () => {
    if (avatarZoomOpening || avatarZoomClosing) return;
    avatarZoomOpening = true;
    preloadAndApply(aboutAvatarBig, AVATAR_BIG_URL, "正在加载大图...")
      .then(() => {
        avatarZoomClosing = false;
        avatarZoom.classList.remove("hidden", "closing");
        requestAnimationFrame(() => {
          requestAnimationFrame(() => avatarZoom.classList.add("show"));
        });
      })
      .finally(() => {
        avatarZoomOpening = false;
      });
  };

  const closeAvatarZoom = () => {
    if (avatarZoomClosing) return;
    avatarZoomClosing = true;
    avatarZoom.classList.remove("show");
    avatarZoom.classList.add("closing");
    avatarZoom.addEventListener("transitionend", function onEnd(e) {
      if (e.target !== avatarZoom) return;
      avatarZoom.removeEventListener("transitionend", onEnd);
      avatarZoom.classList.remove("closing");
      avatarZoom.classList.add("hidden");
      avatarZoomClosing = false;
    });
  };

  aboutAvatarSmall.addEventListener("click", openAvatarZoom);
  avatarZoom.addEventListener("click", closeAvatarZoom);

  // 「关于我」入口上的小气泡：每次回到首页重新播一次「冒出 → 停留 → 收回」动画，
  // 只提示一下这个入口可点，不常驻、不抢注意力
  const siteHintEl = $("#site-hint");
  function replaySiteHint() {
    if (!siteHintEl) return;
    siteHintEl.classList.remove("site-hint-on");
    void siteHintEl.offsetWidth; // 强制回流，让动画从头开始
    siteHintEl.classList.add("site-hint-on");
  }

  // 先按设置与系统字体放大倍数确定界面字号，再恢复页面，避免首屏字号跳变
  applyUiFont();
  startResumeHeartbeat();
  if (!tryResume()) renderHome();
  // 首屏就绪：收起加载遮罩
  if (window.__boot) window.__boot.finish();
  // 启动遮罩淡出后再弹「欢迎回来」，让孩子先看到恢复出来的页面
  if (pendingResumeWelcome) {
    const task = pendingResumeWelcome;
    pendingResumeWelcome = null;
    setTimeout(() => showResumeWelcome(task), 300);
  }
})();
