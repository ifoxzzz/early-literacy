// 音效封装：Web Audio API 实时合成，无需音频文件
// 按钮音效受应用设置「按钮音效」全局开关控制（Storage.PREF_KEYS.CLICK），其余答题反馈音效始终开启
const Sound = {
  ctx: null,
  lastHover: 0, // 上次悬停音效时间，用于节流

  // AudioContext 需在用户手势后创建/恢复（浏览器自动播放策略）
  ensureCtx() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!this.ctx) {
      this.ctx = new AC();
      // iOS / 微信 WebView 的音频引擎必须在用户手势中真正"启动"一次：
      // 用 1 帧静音缓冲播放，此后同一个上下文里的合成音效才能正常发声
      try {
        const buf = this.ctx.createBuffer(1, 1, 22050);
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(this.ctx.destination);
        src.start(0);
      } catch (e) {}
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
    return this.ctx;
  },

  // 单个音：频率、起始延迟、时长、波形、音量
  tone(freq, delay, dur, type = "sine", vol = 0.2) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur); // 淡出防爆音
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur);
  },

  play(name, step = 0) {
    // 只有按钮音效受「按钮音效」开关控制；正确/错误/求助等答题反馈音效不受影响
    if (name === "click" && !Storage.pref(Storage.PREF_KEYS.CLICK)) return;
    if (name === "pick") {
      this.tone(880, 0, 0.09, "sine", 0.12); // 选中：短促轻"叮"
    } else if (name === "hover") {
      // 悬停：更轻更短的"嘀"，快速划过卡片时 80ms 内只响一次
      const now = performance.now();
      if (now - this.lastHover < 80) return;
      this.lastHover = now;
      this.tone(1175, 0, 0.035, "triangle", 0.06);
    } else if (name === "fruitDrop") {
      // 水果落到托盘上：轻快的下滑「噗通」，比砝码更软
      this.tone(620, 0, 0.05, "sine", 0.1);
      this.tone(340, 0.04, 0.1, "sine", 0.12);
      this.tone(220, 0.09, 0.08, "triangle", 0.08);
    } else if (name === "weightIn") {
      // 天平放砝码：低沉的「咚」，像金属砝码落在盘面上
      this.tone(196, 0, 0.08, "triangle", 0.2);
      this.tone(330, 0.05, 0.13, "sine", 0.12);
    } else if (name === "weightOut") {
      // 天平取砝码：轻轻的回弹「嗒」，比放上去更短更轻
      this.tone(392, 0, 0.06, "triangle", 0.12);
      this.tone(294, 0.06, 0.1, "triangle", 0.12);
    } else if (name === "balance") {
      // 天平平衡：清亮的两连上行「叮-咚」，尾音稍长，提示进入下一步
      this.tone(1047, 0, 0.14, "sine", 0.16);
      this.tone(1319, 0.12, 0.18, "sine", 0.14);
      this.tone(1568, 0.26, 0.45, "sine", 0.12);
    } else if (name === "correct") {
      this.tone(523, 0, 0.14, "triangle"); // 答对：do-mi-sol 上行
      this.tone(659, 0.11, 0.14, "triangle");
      this.tone(784, 0.22, 0.28, "triangle");
    } else if (name === "help") {
      // 求助：清脆的"叮~"，两段高音叠加，尾音稍长
      this.tone(880, 0, 0.22, "sine", 0.18);
      this.tone(1320, 0.04, 0.5, "sine", 0.12);
    } else if (name === "click") {
      // 通用按钮：短促柔和的"嘀"，比答题选中音更轻，避免喧宾夺主
      this.tone(720, 0, 0.05, "sine", 0.08);
    } else if (name === "wrong") {
      // 答错：温和的低音下行。手机小扬声器对 200Hz 以下的低频衰减很重，
      // 因此把音高抬到 349/262Hz 并略提高音量，保证手机上也能听见
      this.tone(349, 0, 0.16, "triangle", 0.22);
      this.tone(262, 0.13, 0.26, "triangle", 0.22);
    } else if (name === "full") {
      // 礼物已选满：两声偏低、短促的「嘟-嘟」，与选中音（高音"叮"）明显区分，
      // 音量比答错音轻，只做提醒不吓到小朋友
      this.tone(392, 0, 0.09, "triangle", 0.16);
      this.tone(294, 0.08, 0.15, "triangle", 0.16);
    } else if (name === "swap") {
      // 礼物卡片互换：两声清脆的"叮-叮"，第二声略高，表示两张卡换位
      this.tone(880, 0, 0.08, "sine", 0.14);
      this.tone(1175, 0.09, 0.1, "sine", 0.14);
    } else if (name === "trash") {
      // 礼物删除（拖入垃圾篓）：下行"咻"声，从高到低表示东西被收走
      this.tone(659, 0, 0.08, "triangle", 0.18);
      this.tone(523, 0.07, 0.08, "triangle", 0.18);
      this.tone(392, 0.14, 0.18, "triangle", 0.18);
    } else if (name === "boxIn") {
      // 礼物收进盒子：短促的下行「咚」，像卡片落进盒底
      this.tone(523, 0, 0.07, "sine", 0.16);
      this.tone(392, 0.07, 0.14, "sine", 0.18);
    } else if (name === "boxOut") {
      // 礼物从盒子取出：轻快的三连上行「铃」，与两连升的交换音区分
      this.tone(622, 0, 0.07, "sine", 0.14);
      this.tone(932, 0.08, 0.1, "sine", 0.14);
      this.tone(1245, 0.18, 0.12, "sine", 0.1);
    } else if (name === "strokeLight") {
      // 「写」字逐笔点亮：短促清脆的铃声，五笔音高逐级上行，并叠加轻微八度泛音
      const scale = [880, 988, 1175, 1319, 1568];
      const freq = scale[Math.min(Math.max(step - 1, 0), scale.length - 1)];
      this.tone(freq, 0, 0.14, "sine", 0.14);
      this.tone(freq * 2, 0.035, 0.22, "sine", 0.065);
    } else if (name === "sparkle") {
      // 临摹整字写完：配合金色流光的"流光"音，音高一路向上，尾部点缀细碎高音闪光
      this.tone(784, 0, 0.3, "sine", 0.14);
      this.tone(988, 0.22, 0.3, "sine", 0.13);
      this.tone(1245, 0.46, 0.4, "sine", 0.12);
      this.tone(1568, 0.72, 0.55, "sine", 0.1);
      this.tone(1760, 1.05, 0.7, "triangle", 0.06);
      this.tone(2093, 1.3, 0.18, "sine", 0.05);
      this.tone(2349, 1.6, 0.18, "sine", 0.045);
      this.tone(2637, 1.9, 0.24, "sine", 0.04);
    } else if (name === "mysteryOpen") {
      // 神秘礼物打开：中华小当家经典"当当当当"——四连上行惊喜音
      // do-mi-sol-do，渐次升高，最后一拍最长最亮
      this.tone(262, 0, 0.18, "triangle", 0.2);    // C4 咚
      this.tone(330, 0.12, 0.18, "triangle", 0.2);  // E4 当
      this.tone(392, 0.24, 0.22, "triangle", 0.22); // G4 当
      this.tone(523, 0.38, 0.42, "triangle", 0.24); // C5 当（延长音，最亮）
      // 高音装饰：最后一拍叠加一个八度高音，更闪亮
      this.tone(1047, 0.4, 0.35, "sine", 0.1);       // C6 泛音装饰
    } else if (name === "orderReady") {
      // 东西买齐：轻快的上行"叮-咚-叮"，尾部叠一层细碎高音，
      // 表达"都拿齐啦"的完成感与小小惊喜，与答对音（do-mi-sol）区分
      this.tone(659, 0, 0.1, "triangle", 0.16);
      this.tone(880, 0.09, 0.12, "triangle", 0.16);
      this.tone(1109, 0.18, 0.14, "triangle", 0.15);
      this.tone(1319, 0.28, 0.32, "sine", 0.13);
      this.tone(1760, 0.34, 0.24, "sine", 0.06);
    } else if (name === "coin") {
      // 硬币落袋：两枚金属硬币相撞的清脆"叮——"，
      // 基音 + 八度泛音叠加，快速衰减，模拟金属撞击的亮度与短暂泛音
      this.tone(1175, 0, 0.26, "sine", 0.18);    // D6 基音（比 gift 交换音的 880 高半段）
      this.tone(2349, 0.01, 0.22, "sine", 0.09); // 八度泛音，音量更小做金属反光
    }
  },
};

// 首次交互时初始化音频上下文：悬停（mousemove/pointerenter）不算用户手势，
// 若等到第一次答题才创建，之前的悬停音效会被浏览器自动播放策略静音
document.addEventListener("pointerdown", () => Sound.ensureCtx(), { once: true });

// 所有按钮统一点击音效：按下即响。
// - 只匹配 <button> 与模拟按钮行为的 .word-item（汉字表整行）；
// - 田字格卡片是 div.card，答题时的 pick/correct/wrong 由 app.js 单独播放，此处排除；
// - 用捕获阶段，保证按下反馈先于按钮自身的逻辑（例如先响再切换开关）。
document.addEventListener(
  "pointerdown",
  (e) => {
    const target = e.target;
    if (!target || !target.closest) return;
    const el = target.closest("button, .word-item");
    if (!el || el.disabled) return;
    if (el.closest(".card, .grid")) return;
    // 活动里自己配了更贴切音效的元素（如天平砝码）可标记跳过通用按钮音
    if (el.closest("[data-sound='off']")) return;
    Sound.play("click");
  },
  true
);
