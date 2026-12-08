// 趣味小课堂：认识时钟
//
// 交互约定：
//   - 入门模式只显示时针，拖动一格是半小时（1 点、1 点半、2 点……）；
//   - 进阶模式显示分针、秒针，分针/秒针都按“一格”拖动，秒针跨过 59→0 时分针进位；
//   - 内部统一用 24 小时制，表盘按 12 小时展示，播报用“上午九点半”这种说法；
//   - 拖动结束（松手）后播报当前时间，秒针不播报；
//   - 读数牌可点击，点击立刻播报当前时间；
//   - 太阳/月亮可点击：放大还原一下，并按当前时段说句话（greetXxx 音频）；
//   - 进入活动时播报「XXX，我们来认识时钟吧」（clockWelcome，见 gen_name_audio.py）；
//   - 背景天空随 24 小时连续变化：太阳 6 点升起、12 点最高、18 点落下，月亮相反；
//   - 读数牌下方有「学习|练习」胶囊：学习模式即上面的自由拨表；练习模式进入即出题，
//     先播「请将时钟调整到：」再播目标时间，拨对（松手判定）后自动进入下一轮，集满 5 颗💎停在「我还想玩」。
(function () {
  "use strict";

  // 时段：凌晨 / 上午 / 中午 / 下午 / 晚上（12 点单独说“中午十二点”）
  function periodOf(hour) {
    if (hour === 12) return "中午";
    if (hour >= 6 && hour < 12) return "上午";
    if (hour >= 13 && hour < 18) return "下午";
    if (hour >= 18) return "晚上";
    return "凌晨";
  }

  function readoutText(p) {
    const withSeconds = state.mode === "expert" && p.second > 0;
    let minuteText;
    if (withSeconds) {
      minuteText = pad2(p.minute) + "分";
    } else if (p.minute === 0) {
      minuteText = "整";
    } else if (p.minute === 30) {
      minuteText = "半";
    } else {
      minuteText = pad2(p.minute) + "分";
    }
    const hour = p.hour % 12 || 12;
    let text = `${periodOf(p.hour)}${hour}点${minuteText}`;
    if (withSeconds) {
      text += pad2(p.second) + "秒";
    }
    return text;
  }

  const pad2 = (n) => (n < 10 ? "0" + n : String(n));

  // 天空颜色关键帧（按 24 小时线性插值），够用就好，避免引入复杂配色系统
  const SKY_STOPS = [
    { t: 0, top: [24, 38, 76], bottom: [52, 68, 116] },
    { t: 4.5, top: [30, 44, 86], bottom: [78, 84, 132] },
    { t: 6, top: [110, 118, 178], bottom: [255, 196, 156] },
    { t: 7.5, top: [138, 205, 240], bottom: [255, 233, 205] },
    { t: 12, top: [124, 203, 243], bottom: [219, 243, 255] },
    { t: 16, top: [142, 206, 238], bottom: [255, 238, 204] },
    { t: 18, top: [255, 158, 112], bottom: [255, 214, 161] },
    { t: 19.5, top: [78, 66, 118], bottom: [176, 108, 130] },
    { t: 21, top: [28, 42, 82], bottom: [58, 72, 120] },
    { t: 24, top: [24, 38, 76], bottom: [52, 68, 116] },
  ];

  const mix = (a, b, p) => Math.round(a + (b - a) * p);

  function skyColors(t) {
    for (let i = 1; i < SKY_STOPS.length; i++) {
      const a = SKY_STOPS[i - 1];
      const b = SKY_STOPS[i];
      if (t <= b.t) {
        const p = (t - a.t) / (b.t - a.t || 1);
        return {
          top: `rgb(${mix(a.top[0], b.top[0], p)}, ${mix(a.top[1], b.top[1], p)}, ${mix(
            a.top[2],
            b.top[2],
            p
          )})`,
          bottom: `rgb(${mix(a.bottom[0], b.bottom[0], p)}, ${mix(
            a.bottom[1],
            b.bottom[1],
            p
          )}, ${mix(a.bottom[2], b.bottom[2], p)})`,
        };
      }
    }
    return { top: "rgb(24, 38, 76)", bottom: "rgb(52, 68, 116)" };
  }

  // 夜间程度：用于星星淡入与夜色滤镜
  function nightFactor(t) {
    if (t <= 4.5 || t >= 19.5) return 1;
    if (t < 6.5) return (6.5 - t) / 2;
    if (t > 17.5) return (t - 17.5) / 2;
    return 0;
  }

  // 楼宇窗户灯光：19:00 起陆续亮起，23:00 前后接近全亮，
  // 之后到 02:00 逐渐熄灭，02:00–06:00 只留极少数通宵灯，白天全灭
  function updateCityLights(t) {
    if (!sceneWindows.length) return;
    const nt = t < 6 ? t + 24 : t;
    for (const w of sceneWindows) {
      const lit = nt >= w.on && nt < w.off;
      if (lit !== w.lit) {
        w.lit = lit;
        w.el.classList.toggle("on", lit);
      }
    }
  }

  // 把 0~1 的弧线进度映射到舞台坐标；太阳、月亮共用同一条抛物线
  function applyOrb(el, p) {
    const k = Math.min(1, Math.max(0, p));
    el.style.left = 7 + 86 * k + "%";
    el.style.bottom = 8 + (skyGeom.peak - 8) * 4 * k * (1 - k) + "%";
  }

  // 0（完全在表盘外）~ 1（完全进入表盘），用于把透明度平滑压到 75%
  function dialOverlap(el) {
    if (!dial) return 0;
    const d = dial.getBoundingClientRect();
    const o = el.getBoundingClientRect();
    const dx = o.left + o.width / 2 - (d.left + d.width / 2);
    const dy = o.top + o.height / 2 - (d.top + d.height / 2);
    const dist = Math.hypot(dx, dy);
    const rDial = d.width / 2;
    const rOrb = o.width / 2;
    const band = Math.max(1, rOrb * 1.4);
    return Math.min(1, Math.max(0, (rDial + rOrb - dist) / band));
  }

  function skyAlphaTargets(t) {
    const nt = t < 6 ? t + 24 : t;
    const sunBase =
      t >= 6 && t <= 18
        ? Math.max(0, Math.min(1, (t - 6) / 0.6, (18 - t) / 0.6))
        : 0;
    const moonBase =
      nt >= 18
        ? Math.max(0, Math.min(1, (nt - 18) / 0.6, (30 - nt) / 0.6))
        : 0;
    return {
      sun: sunBase * (1 - 0.25 * dialOverlap(skyRefs.sun)),
      moon: moonBase * (1 - 0.25 * dialOverlap(skyRefs.moon)),
    };
  }

  // 沿弧线缓动：对“进度”插值，而不是对 left/bottom 做 CSS 过渡，
  // 这样太阳、月亮始终落在抛物线上，不会在快速转动时走直线抄近路。
  function skyTick(now) {
    skyAnim.raf = 0;
    if (!root || !skyRefs) return;
    if (!skyAnim.last) skyAnim.last = now;
    const dt = Math.min(64, Math.max(0, now - skyAnim.last));
    skyAnim.last = now;
    const k = REDUCE_MOTION ? 1 : 1 - Math.exp(-dt / 90);
    const t = skyAnim.target;
    const nt = t < 6 ? t + 24 : t;
    let moving = false;

    if (t >= 6 && t <= 18) {
      const target = (t - 6) / 12;
      skyAnim.sunP += (target - skyAnim.sunP) * k;
      if (Math.abs(target - skyAnim.sunP) > 0.0005) moving = true;
      else skyAnim.sunP = target;
    }
    if (nt >= 18) {
      const target = (nt - 18) / 12;
      skyAnim.moonP += (target - skyAnim.moonP) * k;
      if (Math.abs(target - skyAnim.moonP) > 0.0005) moving = true;
      else skyAnim.moonP = target;
    }

    applyOrb(skyRefs.sun, skyAnim.sunP);
    applyOrb(skyRefs.moon, skyAnim.moonP);

    // 透明度：昼夜淡入淡出 × 进入表盘后压到 50%
    const alpha = skyAlphaTargets(t);
    const alphaK = REDUCE_MOTION ? 1 : 1 - Math.exp(-dt / 120);
    skyAnim.sunAlpha += (alpha.sun - skyAnim.sunAlpha) * alphaK;
    skyAnim.moonAlpha += (alpha.moon - skyAnim.moonAlpha) * alphaK;
    if (Math.abs(alpha.sun - skyAnim.sunAlpha) > 0.002) moving = true;
    else skyAnim.sunAlpha = alpha.sun;
    if (Math.abs(alpha.moon - skyAnim.moonAlpha) > 0.002) moving = true;
    else skyAnim.moonAlpha = alpha.moon;
    skyRefs.sun.style.opacity = skyAnim.sunAlpha;
    skyRefs.moon.style.opacity = skyAnim.moonAlpha;
    // 只有挂在天上时可点击，落到地平线下后不再挡住下面的元素
    skyRefs.sun.style.pointerEvents = skyAnim.sunAlpha > 0.05 ? "auto" : "none";
    skyRefs.moon.style.pointerEvents = skyAnim.moonAlpha > 0.05 ? "auto" : "none";

    if (moving) {
      skyAnim.raf = requestAnimationFrame(skyTick);
    } else {
      skyAnim.last = 0;
    }
  }

  function startSkyAnim() {
    if (skyAnim.raf) return;
    skyAnim.last = 0;
    skyAnim.raf = requestAnimationFrame(skyTick);
  }

  // 按当前屏幕计算弧线峰值：11:00 / 13:00 的弧高约 0.972，
  // 以“此时太阳完整位于表盘上方”为准，兼顾宽屏与窄屏。
  function computeSkyGeometry() {
    if (!stage || !dial || !skyRefs) return;
    const stageH = stage.clientHeight || 1;
    const stageRect = stage.getBoundingClientRect();
    const dialTop =
      ((dial.getBoundingClientRect().top - stageRect.top) / stageH) * 100;
    const halfSun = ((skyRefs.sun.offsetWidth || 0) / 2 / stageH) * 100;
    const required = 100 - dialTop + halfSun + 2;
    const peak = 8 + Math.max(0, required - 8) / 0.972;
    skyGeom.peak = Math.max(70, Math.min(100 - halfSun - 1, peak));
  }

  function onResize() {
    checkViewport();
    computeSkyGeometry();
    render();
  }

  // 视口/容器高度不够时隐藏楼宇/云朵/星星，避免被读数牌/提示牌挤出
  // 条件：容器高度 < 表盘 + 顶栏 + gap + 读数牌 + tip + scene 期望露出的高度
  // 不直接用 window.innerHeight，因为 activity 可能被放进更矮的容器里
  const SCENE_MIN_HEIGHT = 80; // scene 希望露出的最小高度，低于此值就隐藏
  function checkViewport() {
    if (!root || !dial) return;
    const h = root.clientHeight;
    const dialH = dial.offsetHeight;
    // 顶栏 + 读数牌 + 学习/练习胶囊 + tip + gap 的大致高度（不用精确算，给个够大的安全值）
    const overhead = 230;
    if (h - dialH - overhead < SCENE_MIN_HEIGHT) {
      root.classList.add("clock-low-viewport");
    } else {
      root.classList.remove("clock-low-viewport");
    }
  }

  // 太阳光芒：12 个宽底三角形交替长短，外层负责旋转，内层负责一伸一缩
  const SUN_RAYS = (() => {
    const rays = [];
    const base = 26;
    const half = (11.5 * Math.PI) / 180;
    const point = (r, a) =>
      `${(50 + Math.sin(a) * r).toFixed(2)},${(50 - Math.cos(a) * r).toFixed(2)}`;
    for (let i = 0; i < 12; i++) {
      const angle = (i * 30 * Math.PI) / 180;
      const tip = i % 2 ? 43 : 48;
      rays.push(
        `<polygon points="${point(base, angle - half)} ${point(tip, angle)} ${point(
          base,
          angle + half
        )}" fill="#eda62a" opacity="0.9"></polygon>`
      );
    }
    return rays.join("");
  })();

  const SUN_SVG = `
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id="clockSunFill" cx="38%" cy="32%" r="72%">
          <stop offset="0%" stop-color="#fff8c4"></stop>
          <stop offset="38%" stop-color="#ffd93b"></stop>
          <stop offset="78%" stop-color="#ffc21f"></stop>
          <stop offset="100%" stop-color="#f29b0c"></stop>
        </radialGradient>
      </defs>
      <g class="sun-rays-spin">
        <g class="sun-rays-pulse">${SUN_RAYS}</g>
      </g>
      <circle cx="50" cy="50" r="30" fill="url(#clockSunFill)"></circle>
      <circle cx="38.5" cy="45" r="4.3" fill="#5a3a12"></circle>
      <circle cx="61.5" cy="45" r="4.3" fill="#5a3a12"></circle>
      <ellipse cx="32.5" cy="54" rx="5.2" ry="3.2" fill="#ff9b9b" opacity="0.75"></ellipse>
      <ellipse cx="67.5" cy="54" rx="5.2" ry="3.2" fill="#ff9b9b" opacity="0.75"></ellipse>
      <path d="M42 55 q8 7 16 0" stroke="#5a3a12" stroke-width="3" fill="none" stroke-linecap="round"></path>
    </svg>`;

  // 底部远景：两层扁平楼宇 + 山坡；夜间楼宇窗户整齐亮起
  const SCENE_BACK = [
    [6, 216, 46, 64],
    [58, 210, 52, 70],
    [116, 222, 40, 58],
    [162, 212, 54, 68],
    [222, 220, 44, 60],
    [272, 208, 56, 72],
    [334, 218, 46, 62],
    [386, 210, 50, 70],
    [442, 224, 38, 56],
    [486, 212, 58, 68],
    [550, 220, 44, 60],
    [600, 206, 54, 74],
    [660, 216, 48, 64],
    [714, 210, 46, 70],
    [766, 222, 58, 58],
    [830, 208, 44, 72],
    [880, 218, 52, 62],
    [938, 206, 46, 74],
    [990, 216, 58, 64],
    [1054, 210, 44, 70],
    [1104, 222, 50, 58],
    [1160, 208, 54, 72],
  ];
  const SCENE_NEAR = [
    [24, 224, 58, 54],
    [96, 228, 46, 50],
    [156, 220, 64, 58],
    [234, 230, 50, 48],
    [298, 222, 62, 56],
    [374, 228, 46, 50],
    [434, 218, 68, 60],
    [516, 230, 48, 48],
    [578, 222, 60, 56],
    [652, 228, 54, 50],
    [720, 220, 62, 58],
    [796, 230, 48, 48],
    [858, 222, 64, 56],
    [936, 228, 50, 50],
    [1000, 220, 60, 58],
    [1074, 230, 48, 48],
    [1136, 222, 56, 56],
  ];

  const SCENE_SVG = (() => {
    // 每栋楼都排一整格整齐的小窗；白天是暗色窗，夜里同位置覆盖暖色灯光
    const build = (list, color, darkColor, winColor) => {
      const base = list
        .map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}"></rect>`)
        .join("");
      let dark = "";
      let lights = "";
      list.forEach(([x, y, w, h]) => {
        const ww = 3;
        const wh = 4.5;
        const gapX = 9;
        const gapY = 10;
        const cols = Math.max(1, Math.floor((w - 8) / gapX));
        const rows = Math.max(1, Math.floor((h - 8) / gapY));
        const startX = x + (w - ((cols - 1) * gapX + ww)) / 2;
        const startY = y + (h - ((rows - 1) * gapY + wh)) / 2;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const rx = startX + c * gapX;
            const ry = startY + r * gapY;
            dark += `<rect x="${rx}" y="${ry}" width="${ww}" height="${wh}" fill="${darkColor}"></rect>`;
            // 每扇窗独立随机开关灯时间：少数通宵，其余 19:00–23:00 间陆续亮，
            // 22:30–02:00 间陆续灭，模拟人们各自的作息
            let on;
            let off;
            if (Math.random() < 0.04) {
              on = 19;
              off = 30;
            } else {
              on = Math.random() < 0.08 ? 19 : 19 + Math.random() * 4;
              off = 22.5 + Math.random() * 3.5;
              if (off <= on) off = on + 0.15;
            }
            lights += `<rect class="scene-lit" data-on="${on.toFixed(2)}" data-off="${off.toFixed(
              2
            )}" x="${rx}" y="${ry}" width="${ww}" height="${wh}" fill="${winColor}"></rect>`;
          }
        }
      });
      return { base, dark, lights };
    };
    const back = build(SCENE_BACK, "#b6ccda", "#8fa9bd", "#ffe9a8");
    const near = build(SCENE_NEAR, "#9ab6c9", "#728da2", "#ffe28a");
    return `
    <svg class="clock-scene" viewBox="0 0 1200 320" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <g class="scene-base">${back.base}${back.dark}</g>
      <g class="scene-lights">${back.lights}</g>
      <g class="scene-base">${near.base}${near.dark}</g>
      <g class="scene-lights">${near.lights}</g>
      <g class="scene-base">
        <path d="M0 276 Q 220 244 440 258 T 860 254 T 1200 264 L1200 320 L0 320 Z" fill="#b7e0a8"></path>
        <path d="M0 298 Q 300 272 620 288 T 1200 282 L1200 320 L0 320 Z" fill="#8ecb82"></path>
      </g>
    </svg>`;
  })();

  const MOON_SVG = `
    <svg viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id="clockMoonFill" cx="32%" cy="72%" r="78%">
          <stop offset="0%" stop-color="#fff8cc"></stop>
          <stop offset="45%" stop-color="#ffe98f"></stop>
          <stop offset="100%" stop-color="#f3c94a"></stop>
        </radialGradient>
        <mask id="clockMoonMask">
          <rect width="100" height="100" fill="black"></rect>
          <circle cx="50" cy="50" r="32" fill="white"></circle>
          <circle cx="72" cy="30" r="41" fill="black"></circle>
        </mask>
      </defs>
      <g mask="url(#clockMoonMask)">
        <circle cx="50" cy="50" r="32" fill="url(#clockMoonFill)"></circle>
        <circle cx="38" cy="57" r="3.8" fill="#5a3a12"></circle>
        <ellipse cx="33" cy="70" rx="4.2" ry="2.6" fill="#ff9b9b" opacity="0.7"></ellipse>
        <path d="M30 63 q4 4.5 9 2" stroke="#5a3a12" stroke-width="2.8" fill="none" stroke-linecap="round"></path>
      </g>
    </svg>`;

  // 默认上午 7:00；每次进入活动都从这里开始
  // phase：learn 自由拨表 / practice 练习；practice：idle 待开始 / asking 等作答 / done 答对
  // target：练习目标总秒数（null 表示还没有目标）
  const state = {
    total: 7 * 3600,
    mode: "basic",
    phase: "learn",
    practice: "asking",
    target: null,
  };

  let root = null;
  let host = null;
  let drag = null;
  let announceTimer = 0;
  let audioSet = new Set();
  let audioPrimed = false;

  let stage = null;
  let dial = null;
  let readout = null;
  let learnEl = null;
  let tip = null;
  let skyRefs = null;
  let handEls = null;
  let starsEl = null;
  let giftBtnEl = null;

  // 练习奖励：每答对一颗星飞到左上角，集满 5 颗触发礼物下落动画
  let practiceStars = 0;
  let lastPointer = null; // 最近一次指针位置，星星从作答处飞出
  let fxGen = 0; // 离开练习/卸载后作废进行中的星星与礼物动画
  let giftFlight = null;
  let nextRoundTimer = 0; // 答对后自动出下一题的延时
  let entryActivated = false; // 恢复预览时是否已由用户点击「欢迎回来」激活语音
  const skyGeom = { peak: 86 };
  // 太阳/月亮沿弧线缓动的显示进度（0~1），与真实时间解耦，保证轨迹始终贴合抛物线
  let sceneWindows = [];

  const skyAnim = {
    target: 7,
    sunP: 1 / 12,
    moonP: 1,
    sunAlpha: 0,
    moonAlpha: 0,
    sunUp: true,
    moonUp: false,
    raf: 0,
    last: 0,
  };
  const REDUCE_MOTION =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // 点击太阳/月亮的时段问候：键 -> 兜底文本（音频缺失时用系统语音读）
  // 与 tools/scripts/gen_clock_audio.py 的 GREETINGS / greet_key 保持一致
  const GREET_TEXT = {
    greetDawn: "夜深了，做个好梦吧~",
    greetSunrise: "天快亮啦，太阳公公马上就要起床咯~",
    greetBreakfast: "该吃早饭了哟~",
    greetMorning: "上午好！我们一起认识时钟吧~",
    greetLunch: "该吃午饭啦，吃饱饱才有力气玩哟~",
    greetNap: "午休时间，休息一会儿更精神哟~",
    greetAfternoon: "下午好！太阳公公陪着你呢~",
    greetDinner: "太阳下山啦，该吃晚饭咯~",
    greetEvening: "晚风轻轻吹，星星眨眼睛哟~",
    greetBedtime: "快上床睡觉吧，明天见哟~",
  };

  function greetKey(hour) {
    if (hour === 23 || hour <= 4) return "greetDawn";
    if (hour === 5) return "greetSunrise";
    if (hour <= 8) return "greetBreakfast";
    if (hour <= 11) return "greetMorning";
    if (hour <= 13) return "greetLunch";
    if (hour === 14) return "greetNap";
    if (hour <= 17) return "greetAfternoon";
    if (hour === 18) return "greetDinner";
    if (hour <= 20) return "greetEvening";
    return "greetBedtime";
  }

  function playGreeting() {
    if (!root || typeof Speaker === "undefined") return;
    const key = greetKey(parts(state.total).hour);
    const url = clipUrl(key);
    if (url) Speaker.play([url]);
    else Speaker.speak(GREET_TEXT[key] || "");
  }

  // 点一下太阳/月亮：放大又还原，并按当前时间说句话
  function pokeOrb(which) {
    if (!skyRefs) return;
    const el = which === "moon" ? skyRefs.moon : skyRefs.sun;
    const alpha = which === "moon" ? skyAnim.moonAlpha : skyAnim.sunAlpha;
    if (alpha <= 0.05) return; // 还没升起来（或已落下）时不响应
    el.classList.remove("orb-poke");
    void el.offsetWidth; // 强制回流，连续点击也能重新播放放大动画
    el.classList.add("orb-poke");
    playGreeting();
  }

  function parts(total) {
    const value = ((total % 86400) + 86400) % 86400;
    return {
      total: value,
      hour: Math.floor(value / 3600) % 24,
      minute: Math.floor(value / 60) % 60,
      second: value % 60,
    };
  }

  // 三根指针的角度：时针随分钟连续走，分针/秒针各按整格显示更清楚
  function angles() {
    const p = parts(state.total);
    return {
      hour: (((p.hour % 12) * 60 + p.minute) / 720) * 360,
      minute: (p.minute / 60) * 360,
      second: (p.second / 60) * 360,
    };
  }

  function clipUrl(key) {
    if (!audioSet.has(key)) return "";
    const rel = `clock/${key}.mp3`;
    const ver = Resource.hash(rel) || window.APP_VERSION || "1";
    return Resource.url(`assets/audio/${rel}?h=${ver}`);
  }

  function preloadAudio() {
    if (audioPrimed || !audioSet.size) return;
    audioPrimed = true;
    const urls = [...audioSet].map(clipUrl).filter(Boolean);
    // 进入问候语（名字专属或通用）也并入同一次预载
    if (typeof Speaker !== "undefined" && typeof Speaker.clockWelcomeFile === "function") {
      urls.push(Speaker.clockWelcomeFile(host.name || ""));
    }
    // 恢复时点「欢迎回来」要播的话，也一并预载
    if (typeof Speaker !== "undefined" && typeof Speaker.welcomeBackFile === "function") {
      urls.push(Speaker.welcomeBackFile(host.name || ""));
    }
    // 练习出题前的「请将时钟调整到：」也预载，保证第一轮不等待网络
    if (typeof Speaker !== "undefined" && typeof Speaker.audioUrl === "function") {
      urls.push(Speaker.audioUrl("phrases/clockAdjust.mp3"));
    }
    if (urls.length) Resource.preload(urls);
  }

  // withPrefix=true 时先播「请将时钟调整到：」再播时间（练习出题用）
  function announce(total, withPrefix) {
    if (!root || typeof Speaker === "undefined") return;
    const p = parts(total == null ? state.total : total);
    const prefix = withPrefix ? [Speaker.audioUrl("phrases/clockAdjust.mp3")] : [];
    const showSecond = state.mode === "expert" && p.second > 0;
    // 整点/半点优先用整句，避免“点”和“整/半”之间停顿过长
    if (!showSecond && (p.minute === 0 || p.minute === 30)) {
      const whole = clipUrl(`hm${pad2(p.hour)}_${pad2(p.minute)}`);
      if (whole) {
        Speaker.play(prefix.concat(whole));
        return;
      }
    }
    const keys = [`h${pad2(p.hour)}`];
    if (showSecond) {
      // 带秒时分钟不能用“半/整”，改用完整读法片段（m00f / m30f）
      keys.push(
        p.minute === 0 ? "m00f" : p.minute === 30 ? "m30f" : `m${pad2(p.minute)}`
      );
      keys.push(`s${pad2(p.second)}`);
    } else {
      keys.push(`m${pad2(p.minute)}`);
    }
    const urls = keys.map(clipUrl);
    if (urls.every(Boolean)) {
      Speaker.play(prefix.concat(urls));
      return;
    }
    Speaker.speak((withPrefix ? "请将时钟调整到：" : "") + readoutText(p));
  }

  function scheduleAnnounce(delay) {
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      announceTimer = 0;
      announce();
    }, delay == null ? 220 : delay);
  }

  // ---------- 学习 / 练习 ----------
  // 匹配键：内部是 24 小时制，按完整小时比较（上午/下午必须一致）。
  // 表盘只有 12 格，时针多转一圈就跨到另一半天的相同时刻，孩子靠天空白天/黑夜区分。
  // 同时按难度取整到可比对的刻度。
  function matchKey(total) {
    const p = parts(total);
    let minute = p.minute;
    let second = 0;
    if (state.mode === "basic") minute = p.minute < 30 ? 0 : 30;
    else if (state.mode === "expert") second = p.second;
    return p.hour * 3600 + minute * 60 + second;
  }

  // 练习目标：按当前难度随机，入门只出整点/半点
  function randomTarget() {
    const hour = Math.floor(Math.random() * 24);
    let minute = 0;
    let second = 0;
    if (state.mode === "basic") minute = Math.random() < 0.5 ? 0 : 30;
    else {
      minute = Math.floor(Math.random() * 60);
      if (state.mode === "expert") second = Math.floor(Math.random() * 60);
    }
    return hour * 3600 + minute * 60 + second;
  }

  function updateTip() {
    if (!tip) return;
    if (state.phase === "practice") {
      tip.textContent =
        state.practice === "paused"
          ? "已经得到 5 颗💎啦，还想玩就点上面的按钮"
          : state.practice === "done"
          ? "哇，拨对啦！真棒！"
          : "把时钟拨到上面显示的时间吧";
      return;
    }
    tip.textContent =
      state.mode === "basic"
        ? "拖动时针，看看现在是几点"
        : state.mode === "advanced"
        ? "拖动时针或分针，分针走一格是一分钟"
        : "三根针都能拖，秒针走一格是一秒钟";
  }

  // 练习态：出题/作答中显示目标时间，集满 5 颗后显示「我还想玩」
  function readoutLabel() {
    if (state.phase === "practice") {
      if (state.practice === "paused") return "我还想玩";
      if (state.target != null) return readoutText(parts(state.target));
      return "请稍等…";
    }
    return readoutText(parts(state.total));
  }

  function startPractice() {
    if (state.phase !== "practice") return;
    clearTimeout(nextRoundTimer);
    nextRoundTimer = 0;
    let target = randomTarget();
    let guard = 0;
    // 避免一开始就和表盘当前时间重合，那样会瞬间“答对”
    while (matchKey(target) === matchKey(state.total) && guard++ < 20) {
      target = randomTarget();
    }
    state.target = target; // 保留 24 小时制原值，读数/播报需要区分上午下午
    state.practice = "asking";
    updateTip();
    render();
    announce(state.target, true); // 前置「请将时钟调整到：」+ 时间
  }

  // 拨到目标时间就播放成功音效（Web Audio 合成的 do-mi-sol）；下一题在星星飞到位后自动开始
  function checkPractice() {
    if (
      state.phase !== "practice" ||
      state.practice !== "asking" ||
      state.target == null
    ) {
      return;
    }
    if (matchKey(state.total) !== matchKey(state.target)) return;
    state.practice = "done";
    // 对齐到目标的 24 小时制时间：指针位置不变，但天空/时段词与目标一致
    state.total = state.target;
    // 结束当前拖动，避免手指继续移动时又从旧基准重算导致指针回跳
    drag = null;
    if (dial) dial.classList.remove("is-dragging");
    if (typeof Sound !== "undefined") Sound.play("correct");
    updateTip();
    render();
    // 从作答处飞出一颗星星到左上角（抵达后计数 +1，并决定自动出下一题还是停在「我还想玩」）
    flyRewardStar(lastPointer);
  }

  function onReadoutClick() {
    if (state.phase === "learn") {
      announce();
      return;
    }
    if (state.practice === "asking" && state.target != null) {
      announce(state.target, true); // 重新播放「请将时钟调整到：」+ 目标时间
    } else if (state.practice === "paused") {
      startPractice(); // 「我还想玩」：开始下一轮
    }
  }

  function setPhase(phase) {
    if (phase !== "learn" && phase !== "practice") return;
    if (state.phase === phase) return;
    state.phase = phase;
    // 记住当前小朋友选的是学习还是练习
    if (typeof Storage !== "undefined" && typeof Storage.setClockPhase === "function") {
      Storage.setClockPhase(phase);
    }
    clearTimeout(nextRoundTimer);
    nextRoundTimer = 0;
    learnEl.querySelectorAll("button").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.phase === phase);
    });
    stage.classList.toggle("is-practice", phase === "practice");
    // 切换学习/练习时停掉进行中的动画；已得宝石保留，便于恢复后接着计数
    cancelRewardFx();
    state.target = null;
    renderPracticeStars();
    if (phase === "practice") {
      refreshGiftShelf();
      startPractice(); // 进入练习立即出第一题并播报
    } else {
      state.practice = "asking";
      updateTip();
      render();
    }
  }

  /* ---------- 练习奖励：星星 -> 集满 5 颗 -> 礼物下落 + 气球接住 + 飞入橱窗 ---------- */
  function renderPracticeStars() {
    if (!starsEl) return;
    starsEl.innerHTML = "";
    for (let i = 0; i < practiceStars; i++) {
      const s = document.createElement("span");
      s.className = "clock-reward";
      s.textContent = "💎";
      starsEl.appendChild(s);
    }
  }

  function refreshGiftShelf() {
    if (!giftBtnEl) return;
    if (window.GiftMiniShelf) window.GiftMiniShelf.render(giftBtnEl);
  }

  // 点击缩略图：交给宿主打开礼物展柜（返回时保留时钟进度）
  function openGiftShelf() {
    if (typeof Speaker !== "undefined") Speaker.stop(); // 别让正在播的时间念白盖住展柜
    if (host && typeof host.openGifts === "function") host.openGifts();
  }

  function cancelRewardFx() {
    fxGen += 1;
    clearTimeout(nextRoundTimer);
    nextRoundTimer = 0;
    document.querySelectorAll(".clock-reward-fly, .clock-gift-flight").forEach((el) => el.remove());
    if (giftFlight) {
      giftFlight.animations.forEach((a) => a.cancel());
      giftFlight.el.remove();
      giftFlight = null;
    }
  }

  // 从作答处飞出一颗星星到左上角，抵达后才把星星计数加一（与答题页同款 starFly）
  function flyRewardStar(origin) {
    if (!starsEl) {
      addRewardStar();
      return;
    }
    const rect = starsEl.getBoundingClientRect();
    const toX = rect.left + rect.width / 2;
    const toY = rect.top + rect.height / 2;
    const fromX = origin ? origin.x : toX;
    const fromY = origin ? origin.y : toY;
    const star = document.createElement("div");
    star.className = "star-pop star-fly clock-reward-fly";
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
      if (gen === fxGen && state.phase === "practice") addRewardStar();
    };
    star.addEventListener("animationend", arrive);
    setTimeout(arrive, 1600); // 兜底：动画事件未触发时也能计数
  }

  // 把已得宝石数写回存储，退出/恢复后可以接着计数
  function persistPracticeStars() {
    if (typeof Storage !== "undefined" && typeof Storage.setClockStars === "function") {
      Storage.setClockStars(practiceStars);
    }
  }

  function addRewardStar() {
    practiceStars = Math.min(5, practiceStars + 1);
    persistPracticeStars();
    renderPracticeStars();
    const last = starsEl && starsEl.lastElementChild;
    if (last) last.classList.add("is-new");
    if (practiceStars >= 5) {
      // 集满 5 颗：停在「我还想玩」，等用户主动开始下一轮，同时播放集星+礼物动画
      state.practice = "paused";
      updateTip();
      render();
      setTimeout(collectRewardStars, 420);
    } else {
      // 未满 5 颗：等星星飞到位后自动出下一题
      nextRoundTimer = setTimeout(startPractice, 700);
    }
  }

  // 5 颗星星聚拢到中心缩小消失，然后从消失处放飞礼物
  async function collectRewardStars() {
    if (state.phase !== "practice" || practiceStars < 5 || !starsEl) return;
    const gen = fxGen;
    const rect = starsEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const items = Array.from(starsEl.children);
    const animations = items.map((el) => {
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
    try {
      await Promise.all(animations.map((a) => a.finished.catch(() => {})));
    } catch (e) {
      /* 动画被取消时忽略 */
    }
    if (gen !== fxGen) return;
    practiceStars = 0;
    persistPracticeStars();
    renderPracticeStars();
    playGiftFlight(cx, cy);
  }

  // 🎁 从星星消失处冒出 -> 落到半空 -> 🎈 接住 -> 一起飞向右上角礼物缩略图
  async function playGiftFlight(startX, startY) {
    if (giftFlight || !giftBtnEl) return;
    const el = document.createElement("div");
    el.className = "clock-gift-flight";
    el.setAttribute("aria-hidden", "true");
    el.innerHTML =
      '<span class="clock-gift-balloon">🎈</span><span class="clock-gift-emoji">🎁</span>';
    document.body.appendChild(el);
    const balloon = el.querySelector(".clock-gift-balloon");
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

  function updateSky(t) {
    computeSkyGeometry();
    const colors = skyColors(t);
    stage.style.setProperty("--sky-top", colors.top);
    stage.style.setProperty("--sky-bottom", colors.bottom);

    const nt = t < 6 ? t + 24 : t;
    const sunUp = t >= 6 && t <= 18;
    const moonUp = nt >= 18;

    skyAnim.target = t;
    // 刚升起时直接落到弧线起点；不在天上的那颗先归位，避免再次出现时滑过天空
    if (sunUp && !skyAnim.sunUp) skyAnim.sunP = (t - 6) / 12;
    if (!sunUp) skyAnim.sunP = t < 6 ? 0 : 1;
    if (moonUp && !skyAnim.moonUp) skyAnim.moonP = (nt - 18) / 12;
    if (!moonUp) skyAnim.moonP = 0;
    skyAnim.sunUp = sunUp;
    skyAnim.moonUp = moonUp;

    applyOrb(skyRefs.sun, skyAnim.sunP);
    applyOrb(skyRefs.moon, skyAnim.moonP);
    startSkyAnim();

    const night = nightFactor(t);
    skyRefs.stars.style.opacity = night;
    stage.style.setProperty("--night", night);
    updateCityLights(t);
  }

  function render() {
    if (!root) return;
    const p = parts(state.total);
    const a = angles();
    handEls.hour.style.setProperty("--rot", a.hour + "deg");
    handEls.minute.style.setProperty("--rot", a.minute + "deg");
    handEls.second.style.setProperty("--rot", a.second + "deg");
    readout.textContent = readoutLabel();
    // 「请稍等…」表示题目还没生成（如恢复后正在播问候语），此时点击没有作用，直接禁用
    readout.disabled =
      state.phase === "practice" &&
      state.practice === "asking" &&
      state.target == null;
    readout.classList.toggle(
      "is-correct",
      state.phase === "practice" && state.practice === "done"
    );
    updateSky(p.hour + p.minute / 60 + p.second / 3600);
    // 判定不放在这里：拖动过程中扫过目标刻度会误判（枚举作弊），改到松手后判断
  }

  function snapHalfHour(total) {
    const snapped = Math.round(total / 1800) * 1800;
    return ((snapped % 86400) + 86400) % 86400;
  }

  function setMode(mode) {
    if (mode !== "basic" && mode !== "advanced" && mode !== "expert") return;
    if (state.mode === mode) return;
    state.mode = mode;
    // 记住当前小朋友选的难度
    if (typeof Storage !== "undefined" && typeof Storage.setClockMode === "function") {
      Storage.setClockMode(mode);
    }
    // 从其他模式切回入门时，时间吸附到最近的整点/半点
    if (mode === "basic") state.total = snapHalfHour(state.total);
    stage.dataset.mode = mode;
    root.querySelectorAll(".clock-mode button").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === mode);
    });
    // 练习中换难度：直接按新刻度出一题（已得宝石保留；先作废旧题未落地的飞星/动画）
    if (state.phase === "practice") {
      cancelRewardFx();
      startPractice();
      return;
    }
    updateTip();
    render();
    scheduleAnnounce(320);
  }

  // ---------- 拖动指针 ----------
  function pointerInfo(e) {
    const rect = dial.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    return {
      angle: ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360,
      radius: Math.hypot(dx, dy) / (rect.width / 2),
    };
  }

  // 按“指针方向 + 可点范围”挑最近的一根针：小朋友手指粗，判定放宽一些
  function pickHand(info) {
    const degs = angles();
    const visible =
      state.mode === "basic"
        ? ["hour"]
        : state.mode === "advanced"
        ? ["hour", "minute"]
        : ["hour", "minute", "second"];
    const limits = { hour: [0.08, 0.62, 30], minute: [0.08, 0.8, 16], second: [0.08, 0.9, 11] };
    let picked = "";
    let best = 1;
    visible.forEach((hand) => {
      const [minR, maxR, tolerance] = limits[hand];
      if (info.radius < minR || info.radius > maxR) return;
      const raw = Math.abs(info.angle - degs[hand]);
      const diff = Math.min(raw, 360 - raw);
      const score = diff / tolerance;
      if (score <= 1 && score < best) {
        best = score;
        picked = hand;
      }
    });
    return picked;
  }

  function applyDrag() {
    if (!drag) return;
    let next = drag.base;
    if (drag.hand === "hour") {
      // 360° = 12 小时 = 720 分钟；吸附到半小时，并把秒清零
      const minutes = drag.base / 60 + drag.accum * 2;
      next = Math.round(minutes / 30) * 30 * 60;
    } else if (drag.hand === "minute") {
      // 分针一格 = 6° = 1 分钟，秒保持不变
      const baseMinutes = Math.floor(drag.base / 60);
      const baseSeconds = drag.base % 60;
      next = (baseMinutes + Math.round(drag.accum / 6)) * 60 + baseSeconds;
    } else {
      // 秒针一格 = 6° = 1 秒，跨 59→0 时由总秒数自然进位
      next = drag.base + Math.round(drag.accum / 6);
    }
    state.total = ((next % 86400) + 86400) % 86400;
    render();
  }

  function onPointerDown(e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // 练习的过渡/等待状态不接受拖动，避免和自动出题抢状态
    if (state.phase === "practice" && state.practice !== "asking") return;
    lastPointer = { x: e.clientX, y: e.clientY };
    const info = pointerInfo(e);
    const hand = pickHand(info);
    if (!hand) return;
    e.preventDefault();
    drag = { hand, last: info.angle, accum: 0, base: state.total };
    dial.classList.add("is-dragging");
    // 拖时针会把分针/秒针带着飞速旋转，先隐藏它们，松手后再淡入
    if (hand === "hour" && stage) stage.classList.add("is-hour-drag");
    try {
      dial.setPointerCapture(e.pointerId);
    } catch (err) {}
  }

  function onPointerMove(e) {
    if (!drag) return;
    e.preventDefault();
    lastPointer = { x: e.clientX, y: e.clientY };
    const angle = pointerInfo(e).angle;
    let delta = angle - drag.last;
    if (delta > 180) delta -= 360;
    else if (delta < -180) delta += 360;
    drag.last = angle;
    drag.accum += delta;
    applyDrag();
  }

  function endDrag(e) {
    if (!drag) return;
    const hand = drag.hand;
    drag = null;
    if (stage) stage.classList.remove("is-hour-drag");
    dial.classList.remove("is-dragging");
    try {
      dial.releasePointerCapture(e.pointerId);
    } catch (err) {}
    if (e && typeof e.clientX === "number") {
      lastPointer = { x: e.clientX, y: e.clientY };
    }
    // 秒针只在显示它的“高手”模式里播报；练习模式下不朗读，交给成功音效反馈
    if (state.phase === "learn" && (hand !== "second" || state.mode === "expert")) {
      scheduleAnnounce();
    }
    // 松手才判定：只有最终停下的时间等于目标才算答对，避免转一圈扫过目标就自动通过
    else if (state.phase === "practice") {
      checkPractice();
    }
  }

  // ---------- 挂载 / 卸载 ----------
  function mount(container, hostApi) {
    host = hostApi || {};
    state.total = 7 * 3600;
    // 恢复当前小朋友上次的「学习/练习」状态与难度（按用户分别存储）
    state.mode =
      typeof Storage !== "undefined" && typeof Storage.clockMode === "function"
        ? Storage.clockMode()
        : "basic";
    state.phase =
      typeof Storage !== "undefined" && typeof Storage.clockPhase === "function"
        ? Storage.clockPhase()
        : "learn";
    // 恢复上次练习已得的宝石（按小朋友存储）
    practiceStars =
      typeof Storage !== "undefined" && typeof Storage.clockStars === "function"
        ? Storage.clockStars()
        : 0;
    // 上次正好集满 5 颗：恢复后先停在「我还想玩」，避免又多送一次礼物
    state.practice = practiceStars >= 5 ? "paused" : "asking";
    state.target = null;
    lastPointer = null;
    fxGen += 1;
    giftFlight = null;
    clearTimeout(nextRoundTimer);
    nextRoundTimer = 0;
    entryActivated = false;
    audioSet = new Set(window.CLOCK_AUDIO || []);

    const stars = [];
    for (let i = 0; i < 34; i++) {
      const size = (1.5 + Math.random() * 2.5).toFixed(1);
      stars.push(
        `<i style="left:${(Math.random() * 100).toFixed(1)}%;top:${(
          Math.random() * 70
        ).toFixed(1)}%;width:${size}px;height:${size}px;animation-delay:${(
          Math.random() * 2.6
        ).toFixed(2)}s"></i>`
      );
    }

    container.innerHTML = `
      <div class="clock-stage" data-mode="basic">
        <div class="clock-sky" aria-hidden="true">
          <div class="clock-stars">${stars.join("")}</div>
          <div class="clock-cloud cloud-a"></div>
          <div class="clock-cloud cloud-b"></div>
          <div class="clock-cloud cloud-c"></div>
        </div>
        <header class="clock-topbar">
          <div class="clock-topbar-row">
            <button type="button" class="clock-back">返回</button>
            <div class="clock-mode" role="group" aria-label="选择模式">
              <button type="button" data-mode="basic" class="active">入门</button>
              <button type="button" data-mode="advanced">进阶</button>
              <button type="button" data-mode="expert">高手</button>
            </div>
          </div>
          <div class="clock-topbar-row clock-topbar-rewards">
            <span class="clock-rewards" aria-label="练习获得的宝石"></span>
            <button type="button" class="clock-gift" aria-label="打开礼物橱窗"></button>
          </div>
        </header>
        <main class="clock-main">
          <div class="clock-dial" role="img" aria-label="时钟表盘">
            <div class="clock-numbers"></div>
            <div class="clock-hand hand-hour"><span class="hand-bar"></span></div>
            <div class="clock-hand hand-minute"><span class="hand-bar"></span></div>
            <div class="clock-hand hand-second"><span class="hand-bar"></span></div>
            <span class="clock-pin"></span>
          </div>
          <button type="button" class="clock-readout" aria-live="polite" aria-label="点击播报当前时间"></button>
          <div class="clock-learn" role="group" aria-label="学习或练习">
            <button type="button" data-phase="learn" class="active">学习</button>
            <button type="button" data-phase="practice">练习</button>
          </div>
        </main>
        <p class="clock-tip">拖动时针，看看现在是几点</p>
        <div class="clock-orbs" aria-hidden="true">
          <div class="sky-moon clock-orb">${MOON_SVG}</div>
          <div class="sky-sun clock-orb">${SUN_SVG}</div>
        </div>
        ${SCENE_SVG}
      </div>`;

    root = container.firstElementChild;
    stage = root;
    dial = root.querySelector(".clock-dial");
    readout = root.querySelector(".clock-readout");
    learnEl = root.querySelector(".clock-learn");
    tip = root.querySelector(".clock-tip");
    starsEl = root.querySelector(".clock-rewards");
    giftBtnEl = root.querySelector(".clock-gift");
    // 按恢复的状态同步初始 DOM（模板默认是“入门 + 学习”）
    stage.dataset.mode = state.mode;
    root.querySelectorAll(".clock-mode button").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === state.mode);
    });
    learnEl.querySelectorAll("button").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.phase === state.phase);
    });
    stage.classList.toggle("is-practice", state.phase === "practice");
    handEls = {
      hour: root.querySelector(".hand-hour"),
      minute: root.querySelector(".hand-minute"),
      second: root.querySelector(".hand-second"),
    };
    // 每扇亮灯的窗户带着自己的随机开关时间，时间变化时按需点亮或熄灭
    sceneWindows = Array.from(root.querySelectorAll(".scene-lit")).map((el) => ({
      el,
      on: Number(el.getAttribute("data-on")),
      off: Number(el.getAttribute("data-off")),
      lit: false,
    }));

    // 刻度与数字
    const numbers = [];
    for (let i = 0; i < 60; i++) {
      numbers.push(
        `<i class="clock-tick${i % 5 ? "" : " major"}" style="transform:rotate(${
          i * 6
        }deg)"></i>`
      );
    }
    for (let n = 1; n <= 12; n++) {
      const rad = (n * 30 * Math.PI) / 180;
      const left = 50 + Math.sin(rad) * 37;
      const top = 50 - Math.cos(rad) * 37;
      numbers.push(
        `<span class="clock-num" style="left:${left}%;top:${top}%">${n}</span>`
      );
    }
    root.querySelector(".clock-numbers").innerHTML = numbers.join("");

    skyRefs = {
      sun: root.querySelector(".sky-sun"),
      moon: root.querySelector(".sky-moon"),
      stars: root.querySelector(".clock-stars"),
    };

    root.querySelector(".clock-back").addEventListener("click", () => {
      if (host && typeof host.back === "function") host.back();
    });
    // 点读数牌：学习态播报当前时间；练习态开始/重播目标时间
    readout.addEventListener("click", onReadoutClick);
    // 点太阳/月亮：放大还原 + 时段问候
    skyRefs.sun.addEventListener("click", () => pokeOrb("sun"));
    skyRefs.moon.addEventListener("click", () => pokeOrb("moon"));
    root.querySelectorAll(".clock-mode button").forEach((btn) => {
      btn.addEventListener("click", () => setMode(btn.dataset.mode));
    });
    learnEl.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", () => setPhase(btn.dataset.phase));
    });
    if (giftBtnEl) giftBtnEl.addEventListener("click", openGiftShelf);
    dial.addEventListener("pointerdown", onPointerDown);
    dial.addEventListener("pointermove", onPointerMove);
    dial.addEventListener("pointerup", endDrag);
    dial.addEventListener("pointercancel", endDrag);
    window.addEventListener("resize", onResize);

    skyAnim.target = 7;
    skyAnim.sunP = 1 / 12;
    skyAnim.moonP = 1;
    skyAnim.sunAlpha = 0;
    skyAnim.moonAlpha = 0;
    skyAnim.sunUp = true;
    skyAnim.moonUp = false;
    computeSkyGeometry();
    render();
    updateTip();
    renderPracticeStars();
    refreshGiftShelf();
    preloadAudio();
    checkViewport();
    // 恢复预览（deferAudio）时先不出声，等用户点「欢迎回来」再 activate
    if (!host.deferAudio) playEntry();
  }

  // 播放入口问候「XXX，我们来认识时钟吧」；练习模式则在问候结束后自动出第一题
  function playEntry() {
    if (entryActivated || !root || !host) return;
    entryActivated = true;
    const startRestoredPractice =
      state.phase === "practice" && state.practice === "asking"
        ? () => {
            // 问候语播完时可能已切走/已集满，保持这两道保护
            if (root && state.phase === "practice" && state.practice === "asking") {
              startPractice();
            }
          }
        : null;
    // 恢复（deferAudio）：先播「欢迎回来」，播完再出题，不重复“我们来认识时钟吧”
    if (
      host.deferAudio &&
      typeof Speaker !== "undefined" &&
      typeof Speaker.playWelcomeBack === "function"
    ) {
      Speaker.playWelcomeBack(host.name || "", startRestoredPractice);
      return;
    }
    if (typeof Speaker !== "undefined" && typeof Speaker.playClockWelcome === "function") {
      Speaker.playClockWelcome(host.name || "", startRestoredPractice);
    } else if (startRestoredPractice) {
      startRestoredPractice();
    }
  }

  function unmount() {
    clearTimeout(announceTimer);
    announceTimer = 0;
    if (skyAnim.raf) cancelAnimationFrame(skyAnim.raf);
    skyAnim.raf = 0;
    skyAnim.last = 0;
    window.removeEventListener("resize", onResize);
    cancelRewardFx();
    entryActivated = false;
    if (stage) stage.classList.remove("is-hour-drag");
    drag = null;
    root = null;
    host = null;
    stage = null;
    dial = null;
    readout = null;
    learnEl = null;
    tip = null;
    starsEl = null;
    giftBtnEl = null;
    skyRefs = null;
    handEls = null;
    if (typeof Speaker !== "undefined") Speaker.stop();
  }

  (window.ActivityModules = window.ActivityModules || {}).clock = {
    mount,
    unmount,
    // 从礼物展柜等页面回到活动时由宿主调用，重新读取礼物并刷新缩略图
    refresh: refreshGiftShelf,
    // 恢复预览后由「欢迎回来」的点击触发，播放进入问候（练习模式随后出题）
    activate: playEntry,
  };
})();
