// 趣味小课堂：太阳、地球和月亮
//
// 学习目标（只观察，不答题）：
//   - 自转：地球自己转一圈 = 一天，同时展示白天与黑夜；
//   - 月轨：月亮绕着地球转一圈 ≈ 一个月；
//   - 公转：地球绕着太阳转一圈 = 一年（月亮同时绕地球转）。
//
// 画面用三级缩放镜头：近景（地球自转）→ 中景（月亮绕地）→ 远景（地球公转）。
// 切换时新旧场景交叉缩放，形成「镜头拉远 / 推近」的连贯感。
//
// 响应式：世界坐标固定为 1000×1000，fitWorld() 按可用区域等比缩放，
// 桌面横屏时信息面板在右侧，手机竖屏时面板在下方，任何比例都不裁切。
//
// 动画主要由 CSS keyframes 驱动：暂停 / 减少动态只需切类，卸载时无需逐帧清理。
(function () {
  "use strict";

  const LEVELS = ["spin", "moon", "orbit"];

  // 语音资源缺失时的兜底文本，与 tools/scripts/gen_solar_audio.py 保持一致
  const SPEAK_TEXT = {
    sun: "这是太阳。太阳会发光发热，地球绕着太阳转。",
    earth: "这是地球，是我们的家。地球自己会转，还会绕着太阳转。",
    moon: "这是月亮，它绕着地球转。月亮有时弯弯的像小船，有时圆圆的像玉盘。它自己不发光，是反射太阳的光；绕地球转时被照亮的角度不同，所以看起来有时圆、有时弯。",
    spinDay: "地球自己转一圈，就是一天。",
    dayNight: "朝着太阳的一面是白天，背着太阳的一面是黑夜。",
    moonMonth: "月亮绕着地球转一圈，大约是一个月。",
    orbitYear: "地球绕着太阳转一圈，就是一年。月亮也跟着地球一起走。",
  };

  // 点击星球时弹出的名称标注（电商式标签 + 虚线指引），替代常驻文字标签
  const CALLOUT_NAMES = { sun: "太阳", earth: "地球", moon: "月亮" };

  // 每级镜头的标题、说明与要播报的语音
  const LEVEL_INFO = {
    spin: {
      title: "自转 · 一天",
      text: "地球自己转一圈，就是一天。朝着太阳的一面是白天，背着太阳的一面是黑夜。",
      speech: ["spinDay", "dayNight"],
      speechText: SPEAK_TEXT.spinDay + SPEAK_TEXT.dayNight,
    },
    moon: {
      title: "月亮 · 一月",
      text: "月亮绕着地球转一圈，大约是一个月。",
      speech: ["moonMonth"],
      speechText: SPEAK_TEXT.moonMonth,
    },
    orbit: {
      title: "公转 · 一年",
      text: "地球绕着太阳转一圈，就是一年。月亮也跟着地球一起走。",
      speech: ["orbitYear"],
      speechText: SPEAK_TEXT.orbitYear,
    },
  };

  const REDUCE_MOTION =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  let root = null;
  let host = null;
  let stage = null;
  let viewport = null;
  let world = null;
  let scenes = {};
  let levelBtns = [];
  let captionTitle = null;
  let captionText = null;
  let level = "spin";
  let transitionTimer = 0;
  let audioSet = new Set();
  let audioPrimed = false;
  let entryActivated = false;
  let observer = null;
  let moonMidEl = null;
  let earthSystemEl = null;
  let earthMiniEl = null;
  let moonMiniEl = null;
  let calloutEl = null;
  let calloutChip = null;
  let calloutLine = null;
  let calloutDot = null;
  let calloutTarget = null;
  let calloutTimer = 0;
  // 标签左右方向的迟滞状态：0 未定、+1 放右侧、-1 放左侧
  let calloutDx = 0;
  // 轨道动画用椭圆参数方程在 rAF 里实时算坐标（旋转容器只能得到圆，元素会偏离椭圆轨道）
  let simTime = 0;
  let lastFrame = 0;
  let orbitRaf = 0;
  // 用户手动暂停（页面切后台是另一种暂停）；动画速度倍率，CSS 动画与轨道运算共用
  let userPaused = false;
  let animSpeed = 1;
  // 速度循环：1× → 2× → 4× → ½× → ¼× → 1×（先加速再逐级放慢）
  const ANIM_SPEEDS = [1, 2, 4, 0.5, 0.25];
  const SPEED_LABELS = { 4: "4×", 2: "2×", 1: "1×", 0.5: "½×", 0.25: "¼×" };

  // 地球贴图：同一张 400×400 世界地图并排画两遍，滚动半屏后正好接回起点，循环无跳变。
  // 地图为 Natural Earth 真实海岸线（gen_world_map_svg.py 生成），接缝在太平洋，跨缝陆地由 ±400 复制补全。
  // 地图贴图位图：预渲染成 PNG（gen_world_map_svg.py 生成），所有球面条带共享同一张纹理。
  // 之前每个条带都引用矢量 <use>，整幅几百条路径被重复光栅化几十次，动画会明显卡顿。
  function earthMapUrl() {
    const rel = "images/solar/earth-map.png";
    const ver =
      (typeof Resource !== "undefined" && Resource.hash && Resource.hash(rel)) ||
      window.APP_VERSION ||
      "1";
    return Resource.url(`assets/${rel}?h=${ver}`);
  }

  // 云层贴图位图：真实气象云图（Solar System Scope 2K Earth Clouds，CC BY 4.0），
  // 已转成透明底白云并拉伸成与地图一致的 800×400 两幅画布。
  function earthCloudUrl() {
    const rel = "images/solar/earth-clouds.png";
    const ver =
      (typeof Resource !== "undefined" && Resource.hash && Resource.hash(rel)) ||
      window.APP_VERSION ||
      "1";
    return Resource.url(`assets/${rel}?h=${ver}`);
  }

  // 球面条带：把等距圆柱贴图按经度切成竖条，每条按球面正交投影 R·sin(经度) 定位并缩窄，
  // 正面被撑开、左右边沿被压扁。条带内并排两幅贴图横向滚动（滚动 400 单位 = 一整圈经度，
  // 各条同步，内容不错位；屏幕速度由条宽决定，边缘自然变慢）。
  // 地图与云层放在同一条带、同一坐标系里：两者的屏幕移动速度天然一致
  // （云层若用整幅平面，中间区域会因缺少球面放大而明显慢于陆地）。
  function earthSphere(cls) {
    const R = 200;
    const mapUrl = earthMapUrl();
    const cloudUrl = earthCloudUrl();
    // 小地球尺寸很小，减少竖条数以省渲染开销
    const N = /mini/.test(cls) ? 12 : /mid/.test(cls) ? 18 : 24;
    let out = "";
    for (let j = 0; j < N; j++) {
      const l1 = -Math.PI / 2 + (j / N) * Math.PI; // 左界经度
      const l2 = -Math.PI / 2 + ((j + 1) / N) * Math.PI; // 右界经度
      const xL = 200 + R * Math.sin(l1);
      const w = R * (Math.sin(l2) - Math.sin(l1));
      // 可见半球 180° 对应等距圆柱贴图 200 宽（整幅 400 = 360°）
      const u1 = ((l1 + Math.PI / 2) / Math.PI) * 200;
      const du = ((l2 - l1) / Math.PI) * 200;
      out +=
        `<svg x="${xL.toFixed(2)}" y="0" width="${w.toFixed(
          2
        )}" height="400" viewBox="0 0 ${du.toFixed(3)} 400" preserveAspectRatio="none" overflow="hidden">` +
        `<g transform="translate(${(-u1).toFixed(2)} 0)">` +
        `<g class="solar-earth-scroll"><image href="${mapUrl}" width="800" height="400" preserveAspectRatio="none"></image></g>` +
        `<g class="solar-cloud-scroll"><image href="${cloudUrl}" width="800" height="400" preserveAspectRatio="none"></image></g>` +
        `</g></svg>`;
    }
    return out;
  }

  function earthMarkup(cls) {
    return `
      <button type="button" class="solar-hit solar-earth ${cls}" data-speak="earth" aria-label="地球">
        <svg class="solar-earth-map" viewBox="0 0 400 400" preserveAspectRatio="none" aria-hidden="true">
          ${earthSphere(cls)}
        </svg>
        <span class="solar-earth-ice"></span>
        <span class="solar-earth-shade"></span>
        <span class="solar-earth-night"></span>
      </button>`;
  }

  // NASA LRO 真实月面照片（公有领域，Image credit: NASA LRO/GSFC/ASU）：
  // 等距圆柱贴图 1024×512，近地半球对应中央经度区间（x 256..768），裁剪后拉伸到圆形；
  // 贴图加载失败时，底层仍显示矢量月面（#solar-moon-surface）作为兜底。
  function moonPhotoUrl() {
    const rel = "images/solar/moon-lroc.jpg";
    const ver =
      (typeof Resource !== "undefined" && Resource.hash && Resource.hash(rel)) ||
      window.APP_VERSION ||
      "1";
    return Resource.url(`assets/${rel}?h=${ver}`);
  }

  function moonMarkup(cls) {
    return `
      <button type="button" class="solar-hit solar-moon ${cls}" data-speak="moon" aria-label="月亮">
        <span class="solar-moon-spin">
          <svg class="solar-moon-map" viewBox="0 0 400 400" preserveAspectRatio="none" aria-hidden="true">
            <use href="#solar-moon-surface"></use>
          </svg>
          <svg class="solar-moon-photo" viewBox="256 0 512 512" preserveAspectRatio="none" aria-hidden="true">
            <image href="${moonPhotoUrl()}" x="256" y="0" width="512" height="512" preserveAspectRatio="none"></image>
          </svg>
        </span>
        <span class="solar-moon-night"></span>
        <span class="solar-moon-shade"></span>
      </button>`;
  }

  // 太阳的光芒与笑脸：光芒层缓慢旋转，每根三角光芒交错伸缩
  function sunArt() {
    const uid = "sunray" + Math.random().toString(36).slice(2, 8);
    let rays = "";
    for (let i = 0; i < 16; i++) {
      const angle = ((i / 16) * 360).toFixed(2);
      const parity = i % 2 === 0 ? "solar-ray-even" : "solar-ray-odd";
      rays += `<g transform="rotate(${angle} 100 100)"><polygon class="solar-ray ${parity}" points="100,26 104,48 96,48" fill="url(#${uid})"></polygon></g>`;
    }
    return `
      <svg class="solar-rays" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="${uid}" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stop-color="#ffcf7a" stop-opacity="0.55"></stop>
            <stop offset="0.7" stop-color="#ffcf7a" stop-opacity="0.22"></stop>
            <stop offset="1" stop-color="#ffcf7a" stop-opacity="0"></stop>
          </linearGradient>
        </defs>
        ${rays}
      </svg>
      <span class="solar-face" aria-hidden="true">
        <i class="solar-eye solar-eye-l"></i>
        <i class="solar-eye solar-eye-r"></i>
        <i class="solar-cheek solar-cheek-l"></i>
        <i class="solar-cheek solar-cheek-r"></i>
        <i class="solar-mouth"></i>
      </span>`;
  }

  function starMarkup() {
    let out = "";
    for (let i = 0; i < 64; i++) {
      const size = (1.2 + Math.random() * 2.4).toFixed(1);
      out += `<i style="left:${(Math.random() * 100).toFixed(2)}%;top:${(
        Math.random() * 100
      ).toFixed(2)}%;width:${size}px;height:${size}px;animation-delay:${(
        Math.random() * 3
      ).toFixed(2)}s"></i>`;
    }
    return out;
  }

  function clipUrl(key) {
    if (!audioSet.has(key)) return "";
    const rel = `solar/${key}.mp3`;
    const ver =
      (typeof Resource !== "undefined" && Resource.hash && Resource.hash(rel)) ||
      window.APP_VERSION ||
      "1";
    return Resource.url(`assets/audio/${rel}?h=${ver}`);
  }

  function speakKey(key) {
    if (!root || typeof Speaker === "undefined") return;
    const url = clipUrl(key);
    if (url) Speaker.play([url]);
    else if (SPEAK_TEXT[key]) Speaker.speak(SPEAK_TEXT[key]);
  }

  function playLevel(next) {
    const info = LEVEL_INFO[next || level];
    if (!root || !info || typeof Speaker === "undefined") return;
    // 点 🔊 重播时，把底部说明恢复为当前镜头的知识点文字（点击星球时临时改成了星球介绍）
    if (captionTitle && captionText) {
      captionTitle.textContent = info.title;
      captionText.textContent = info.text;
    }
    const urls = info.speech.map(clipUrl);
    if (urls.every(Boolean)) Speaker.play(urls);
    else Speaker.speak(info.speechText);
  }

  // 进入活动先打招呼；恢复预览时等用户点「欢迎回来」再播
  function playWelcome() {
    if (entryActivated || !root || !host) return;
    entryActivated = true;
    if (typeof Speaker === "undefined") return;
    if (host.deferAudio && typeof Speaker.playWelcomeBack === "function") {
      Speaker.playWelcomeBack(host.name || "");
      return;
    }
    const played =
      typeof Speaker.playSolarWelcome === "function" &&
      Speaker.playSolarWelcome(host.name || "");
    if (!played) {
      const who = host.name ? host.name + "，" : "小朋友，";
      Speaker.speak(who + "我们来看看太阳、地球和月亮吧！");
    }
  }

  function updateLevelUi(next) {
    stage.dataset.level = next;
    levelBtns.forEach((btn) => {
      const on = btn.dataset.level === next;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
    const info = LEVEL_INFO[next];
    captionTitle.textContent = info.title;
    captionText.textContent = info.text;
  }

  function clearTransition() {
    if (transitionTimer) {
      clearTimeout(transitionTimer);
      transitionTimer = 0;
    }
  }

  // 让所有场景回到「只有 activeKey 可见」的稳定状态
  function settleScenes(activeKey) {
    LEVELS.forEach((key) => {
      const scene = scenes[key];
      if (!scene) return;
      scene.classList.remove("is-entering", "is-leaving");
      scene.classList.toggle("is-active", key === activeKey);
    });
  }

  function setLevel(next, opts) {
    opts = opts || {};
    if (!scenes[next] || LEVELS.indexOf(next) < 0) return;
    const prev = level;
    if (next === prev) {
      if (opts.narrate !== false) playLevel(next);
      return;
    }
    clearTransition();
    hideCallout();
    settleScenes(prev);
    level = next;
    updateLevelUi(next);
    updateOrbits();

    const oldScene = scenes[prev];
    const newScene = scenes[next];
    const dir = LEVELS.indexOf(next) - LEVELS.indexOf(prev); // >0 表示镜头拉远

    if (REDUCE_MOTION) {
      settleScenes(next);
    } else {
      // 拉远时旧场景缩小、新场景从放大回到原尺寸；推近时反过来
      oldScene.style.setProperty("--zoom-to", dir > 0 ? "0.62" : "1.45");
      newScene.style.setProperty("--zoom-from", dir > 0 ? "1.45" : "0.62");
      newScene.classList.add("is-active", "is-entering");
      oldScene.classList.add("is-leaving");
      transitionTimer = window.setTimeout(() => {
        transitionTimer = 0;
        oldScene.classList.remove("is-active", "is-leaving");
        newScene.classList.remove("is-entering");
      }, 760);
    }
    if (opts.narrate !== false) playLevel(next);
  }

  // 世界坐标 1000×1000，按可用区域取短边等比缩放，保证完整显示
  function fitWorld() {
    if (!viewport || !world) return;
    const rect = viewport.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const scale = Math.min(rect.width, rect.height) / 1000;
    world.style.setProperty("--scene-scale", scale.toFixed(4));
  }

  // 公转轨道上的 12 个「月份」标记
  function buildMonthDots() {
    const box = root.querySelector(".solar-month-dots");
    if (!box) return;
    const dots = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      const x = 50 + Math.cos(a) * 50;
      const y = 50 + Math.sin(a) * 50;
      dots.push(`<i style="left:${x.toFixed(3)}%;top:${y.toFixed(3)}%"></i>`);
    }
    box.innerHTML = dots.join("");
  }

  // 暂停状态 = 用户手动暂停 或 页面切到后台
  function applyPause() {
    if (!stage) return;
    stage.classList.toggle("is-paused", userPaused || !!document.hidden);
  }

  function onVisibility() {
    // 回到前台时先跳过一帧，避免累积的时间差让星球突然跳一下
    if (!document.hidden) lastFrame = 0;
    applyPause();
  }

  // ---------- 点击星球弹出名称标注 ----------
  // 标注画在世界坐标层（.solar-callout），屏幕坐标换算回世界坐标，
  // 这样星球在轨道上移动时虚线与标签能逐帧跟随。
  function worldCenterOf(el) {
    const wr = world.getBoundingClientRect();
    const scale = wr.width / 1000 || 1;
    const r = el.getBoundingClientRect();
    return {
      x: (r.left + r.width / 2 - wr.left) / scale,
      y: (r.top + r.height / 2 - wr.top) / scale,
      radius: Math.min(r.width, r.height) / 2 / scale,
    };
  }

  function updateCalloutPos() {
    if (!calloutEl || !calloutTarget || !world) return;
    // 目标星球所在场景已不是当前镜头（例如切换瞬间）时直接收起
    const scene = calloutTarget.closest(".solar-scene");
    if (scene && !scene.classList.contains("is-active")) {
      hideCallout();
      return;
    }
    const c = worldCenterOf(calloutTarget);
    // 默认标签放在右上；靠近顶边改放下方，靠近右边改放左侧，避免被裁切。
    // 左右方向加迟滞：目标恰好落在阈值附近时（如竖屏太阳中心正好在 760），
    // 逐帧测量的浮点抖动会让标签在左上/右上之间反复跳动，必须跨越阈值带才翻转。
    let dx;
    if (calloutDx > 0) dx = c.x > 760 ? -0.62 : 0.62;
    else if (calloutDx < 0) dx = c.x < 720 ? 0.62 : -0.62;
    else dx = c.x > 740 ? -0.62 : 0.62;
    calloutDx = dx;
    let dy = -0.78;
    if (c.y < 190) dy = 0.78;
    const chipDist = c.radius + 84;
    const cx = c.x + dx * chipDist;
    const cy = c.y + dy * chipDist;
    calloutChip.style.left = `${cx.toFixed(1)}px`;
    calloutChip.style.top = `${cy.toFixed(1)}px`;
    // 发光亮点嵌在标签牌边缘上：按引线方向求牌子矩形边界的交点，亮点中心压在边界
    const hw = (calloutChip.offsetWidth || 120) / 2;
    const hh = (calloutChip.offsetHeight || 46) / 2;
    const edge = Math.min(hw / Math.abs(dx), hh / Math.abs(dy));
    const dotX = cx - dx * edge;
    const dotY = cy - dy * edge;
    if (calloutDot) {
      calloutDot.style.left = `${dotX.toFixed(1)}px`;
      calloutDot.style.top = `${dotY.toFixed(1)}px`;
    }
    // 虚线从星球边缘连到亮点外缘（亮点直径 13，留 1px 余量）
    const sx = c.x + dx * (c.radius + 6);
    const sy = c.y + dy * (c.radius + 6);
    const ex = dotX - dx * 7.5;
    const ey = dotY - dy * 7.5;
    const len = Math.hypot(ex - sx, ey - sy);
    const angle = (Math.atan2(ey - sy, ex - sx) * 180) / Math.PI;
    calloutLine.style.left = `${sx.toFixed(1)}px`;
    calloutLine.style.top = `${sy.toFixed(1)}px`;
    calloutLine.style.width = `${len.toFixed(1)}px`;
    calloutLine.style.transform = `rotate(${angle.toFixed(2)}deg)`;
  }

  function showCallout(target) {
    if (!calloutEl || !calloutChip) return;
    calloutTarget = target;
    calloutDx = 0;
    calloutChip.textContent = CALLOUT_NAMES[target.dataset.speak] || "";
    updateCalloutPos();
    calloutEl.classList.add("is-show");
    if (calloutTimer) clearTimeout(calloutTimer);
    // 标注停留几秒后自动消失，保持画面干净
    calloutTimer = window.setTimeout(() => {
      calloutTimer = 0;
      hideCallout();
    }, 4200);
  }

  function hideCallout() {
    if (calloutTimer) {
      clearTimeout(calloutTimer);
      calloutTimer = 0;
    }
    calloutTarget = null;
    calloutDx = 0;
    if (calloutEl) calloutEl.classList.remove("is-show");
  }

  // 月亮绕地球：平面 700×440，从正上方开始顺时针走
  // 地球绕太阳：平面 820×560，月亮再以 170×120 的小椭圆绕地球
  function updateOrbits() {
    if (!root) return;
    if (moonMidEl) {
      const a = (simTime / 12) * Math.PI * 2;
      const x = 350 * Math.sin(a);
      const y = -220 * Math.cos(a);
      moonMidEl.style.transform = `translate(-50%, -50%) translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
    }
    if (earthSystemEl) {
      const a = (simTime / 30) * Math.PI * 2;
      const x = 410 * Math.sin(a);
      const y = -280 * Math.cos(a);
      earthSystemEl.style.transform = `translate(-50%, -50%) translate(${x.toFixed(2)}px, ${y.toFixed(2)}px)`;
      if (earthMiniEl) {
        // 地球暗面始终背对太阳：默认暗面朝左（180°），按外法线方向旋转
        const outward = (Math.atan2(y, x) * 180) / Math.PI;
        earthMiniEl.style.setProperty("--night-rot", `${(outward - 180).toFixed(1)}deg`);
      }
      if (moonMiniEl) {
        const m = (simTime / 2.5) * Math.PI * 2;
        const mx = 80 * Math.sin(m);
        const my = -80 * Math.cos(m);
        // 近处（下半圈）略大、远处略小，配合小轨道环增强绕转的纵深感
        const depth = 0.94 + (0.14 * (my + 80)) / 160;
        moonMiniEl.style.transform = `translate(-50%, -50%) translate(${mx.toFixed(
          2
        )}px, ${my.toFixed(2)}px) scale(${depth.toFixed(3)})`;
        // 月亮的暗面也始终背对太阳：按月亮相对太阳的世界角度旋转昼夜层
        const mo = (Math.atan2(y + my, x + mx) * 180) / Math.PI;
        moonMiniEl.style.setProperty("--night-rot", `${(mo - 180).toFixed(1)}deg`);
      }
    }
    updateCalloutPos();
  }

  function stopOrbitLoop() {
    if (orbitRaf) cancelAnimationFrame(orbitRaf);
    orbitRaf = 0;
    lastFrame = 0;
  }

  function startOrbitLoop() {
    stopOrbitLoop();
    const step = (ts) => {
      orbitRaf = requestAnimationFrame(step);
      if (!lastFrame) {
        lastFrame = ts;
        return;
      }
      const dt = Math.min((ts - lastFrame) / 1000, 0.05); // 防止切回前台时时间差过大
      lastFrame = ts;
      if (REDUCE_MOTION || document.hidden || userPaused) return;
      simTime += dt * animSpeed;
      updateOrbits();
    };
    orbitRaf = requestAnimationFrame(step);
  }

  function mount(container, hostApi) {
    host = hostApi || {};
    entryActivated = false;
    audioPrimed = false;
    audioSet = new Set(window.SOLAR_AUDIO || []);
    level = "spin";
    clearTransition();
    // 挂载期间给宿主加深色底，避免镜头切换时露出页面米白背景（见 activity.css）
    container.classList.add("solar-host");

    container.innerHTML = `
      <div class="solar-stage" data-level="spin">
        <svg class="solar-sprite" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id="solar-ocean" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#2f6fb8"></stop>
              <stop offset="0.5" stop-color="#46a6ec"></stop>
              <stop offset="1" stop-color="#2a63a8"></stop>
            </linearGradient>
            <linearGradient id="solar-land" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#62b56a"></stop>
              <stop offset="1" stop-color="#489258"></stop>
            </linearGradient>
            <!-- 赤道水域提亮：渐变过渡，避免色带矩形边缘出现横线 -->
            <linearGradient id="solar-equator" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0.3" stop-color="#4aa8ea" stop-opacity="0"></stop>
              <stop offset="0.5" stop-color="#4aa8ea" stop-opacity="0.18"></stop>
              <stop offset="0.7" stop-color="#4aa8ea" stop-opacity="0"></stop>
            </linearGradient>
            <!-- 世界地图贴图：400×400，接缝落在太平洋。真实海岸线由 tools/scripts/gen_world_map_svg.py
                 从 Natural Earth 数据生成（见下方 solar-land-shapes）；跨越左右边界的陆地（楚科奇、阿拉斯加等）
                 依赖 ±400 三份 <use> 复制补全，symbol 视口裁剪后天然无缝，并排两幅滚动半幅即循环。 -->
            <symbol id="solar-map" viewBox="0 0 400 400" preserveAspectRatio="none">
              <rect width="400" height="400" fill="url(#solar-ocean)"></rect>
              <rect width="400" height="400" fill="url(#solar-equator)"></rect>
              <!-- WORLD_MAP:BEGIN -->
              <use href="#solar-land-shapes" x="-400"></use>
              <use href="#solar-land-shapes"></use>
              <use href="#solar-land-shapes" x="400"></use>
              <use href="#solar-ice-shapes" x="-400"></use>
              <use href="#solar-ice-shapes"></use>
              <use href="#solar-ice-shapes" x="400"></use>
              <!-- WORLD_MAP:END -->
            </symbol>
            <!-- 真实海岸线路径：自动生成，请勿手改（重跑 tools/scripts/gen_world_map_svg.py 更新） -->
            <g id="solar-land-shapes" fill="url(#solar-land)" stroke="#2f6f45" stroke-width="1" stroke-opacity=".3" stroke-linejoin="round">
              <!-- WORLD_MAP_PATHS:BEGIN -->
                <path d="M397.9,238.9L398.6,239.2L397.7,240.6Z"></path>
                <path d="M237.7,202.1L241.9,206.9L243.6,210.4L243.5,218.9L244.8,222.9L240.6,226.0L238.4,225.6L237.5,220.9L234.2,218.5L232.9,214.5L232.6,210.0L234.2,207.5L233.8,202.5Z"></path>
                <path d="M190.4,138.5L190.3,142.5L186.7,142.4L186.7,148.1L185.7,148.3L185.6,152.6L181.3,152.6L181.0,153.3L181.1,152.4L183.6,152.2L187.3,140.3L190.2,139.7Z"></path>
                <path d="M63.5,91.1L58.4,87.0L57.9,83.7L56.5,82.8L55.0,79.4L55.5,75.7L53.7,74.3L49.5,67.1L47.3,69.1L45.5,66.7L43.3,66.0L43.3,45.1L48.3,46.9L50.6,45.3L52.3,45.5L55.8,44.0L56.5,44.9L57.6,43.4L60.3,45.6L61.7,44.1L61.9,45.8L65.0,44.9L71.9,46.9L73.4,48.0L71.9,49.1L73.9,49.6L77.8,48.9L79.0,50.3L80.2,49.1L79.1,48.2L79.8,47.4L82.1,47.1L84.1,48.8L87.3,49.7L90.6,49.4L90.5,48.0L91.5,47.6L93.2,48.4L93.2,50.5L93.9,48.7L94.8,48.7L95.3,46.5L92.8,44.2L92.9,41.8L94.2,40.2L96.8,41.5L98.3,44.0L97.3,45.1L99.4,45.6L99.4,47.8L100.9,46.1L102.2,47.5L101.9,49.2L102.9,50.7L104.9,47.1L105.0,44.7L108.2,45.2L109.7,46.3L108.9,48.6L109.6,50.9L107.4,52.4L104.7,52.1L103.0,56.1L99.2,58.6L99.1,60.1L97.9,60.4L95.3,64.7L94.8,69.0L96.4,69.4L97.4,73.1L99.0,72.7L105.5,77.1L108.6,77.4L108.7,81.6L111.2,86.2L112.7,83.2L111.3,78.5L113.1,77.5L115.0,74.4L112.8,69.3L114.1,67.0L113.2,61.5L118.0,61.2L120.7,64.1L122.7,64.3L123.0,69.0L124.8,70.6L128.2,65.9L131.8,73.4L131.3,74.8L136.3,78.6L138.0,81.6L138.1,84.1L133.3,88.4L126.2,88.4L121.0,96.0L123.7,92.7L127.7,90.6L128.7,91.7L127.6,93.2L128.4,97.2L129.8,98.4L131.6,98.0L132.8,95.5L133.6,98.0L132.2,99.4L126.5,103.1L126.5,101.2L128.4,99.4L125.4,99.7L124.7,95.4L123.1,94.6L120.5,100.0L116.8,100.0L114.6,103.0L112.5,103.1L112.3,104.7L108.4,107.4L107.6,106.7L108.7,103.2L108.3,99.2L101.8,92.7L98.2,93.0L95.2,91.8L94.6,90.2L94.3,91.1Z"></path>
                <path d="M106.7,61.2L107.5,60.2L109.0,60.2Z"></path>
                <path d="M111.4,38.2L110.1,37.0L110.7,36.1L113.3,36.3L115.3,38.2Z"></path>
                <path d="M110.8,62.0L111.6,61.4L111.5,63.0Z"></path>
                <path d="M96.0,33.4L95.4,34.2L92.4,33.5L94.6,31.9Z"></path>
                <path d="M92.5,25.0L93.8,25.7L93.5,26.5L91.0,26.5L90.4,24.7Z"></path>
                <path d="M102.1,34.7L97.3,33.7L96.8,31.4L92.1,29.4L92.5,28.5L98.2,29.4L98.9,30.9L100.9,32.0L109.9,31.7L111.0,32.6L110.6,34.1Z"></path>
                <path d="M76.4,26.3L77.9,26.7L77.6,27.3L75.5,28.0L73.9,27.3Z"></path>
                <path d="M76.7,24.9L78.2,25.3L75.0,25.8Z"></path>
                <path d="M138.2,86.0L136.9,89.3L137.6,88.6L138.0,89.8L140.6,90.6L140.2,92.2L141.0,91.8L141.5,94.4L141.0,96.3L139.8,96.0L139.7,93.9L138.4,95.8L137.8,95.7L138.6,94.7L137.5,94.1L134.1,94.2L134.0,93.6L136.3,87.3Z"></path>
                <path d="M106.8,55.3L111.0,58.4L110.0,59.1L107.7,57.6L105.0,59.9L104.6,58.6L103.1,58.8L104.1,57.7L104.6,53.9Z"></path>
                <path d="M112.5,39.2L113.5,38.3L117.5,40.5L117.7,41.5L119.7,41.0L120.9,42.4L123.6,43.3L125.6,46.3L123.5,47.3L127.9,49.2L129.5,51.3L131.3,51.4L129.0,55.6L125.9,52.5L124.4,52.7L124.3,54.0L127.4,56.9L128.1,59.1L127.8,60.7L123.6,58.3L126.5,62.4L121.1,60.2L116.8,56.3L116.9,56.9L113.7,57.3L112.7,56.5L113.4,54.9L117.8,54.5L117.8,52.6L119.3,50.5L118.5,48.7L114.6,46.9L115.3,46.3L114.1,45.0L112.3,44.1L109.7,45.0L105.6,44.5L100.5,42.8L101.7,41.7L100.1,41.7L99.8,39.5L101.8,36.6L104.6,36.0L103.8,37.4L104.7,38.8L105.7,37.0L108.5,36.1L110.4,38.4Z"></path>
                <path d="M95.0,35.3L99.4,35.9L95.3,39.9L94.0,39.9L93.3,37.9Z"></path>
                <path d="M63.5,30.9L67.7,27.7L70.9,27.5L69.9,29.9Z"></path>
                <path d="M52.5,79.9L53.6,79.7L53.3,82.3L54.2,84.0L52.2,81.3Z"></path>
                <path d="M82.8,23.8L88.0,24.9L89.3,26.9L83.1,25.8L84.2,25.2Z"></path>
                <path d="M62.8,92.2L60.4,91.5L57.7,88.9L57.4,87.2L60.3,88.2Z"></path>
                <path d="M65.0,34.6L69.4,35.1L71.7,36.7L67.5,38.8L66.2,41.4L63.2,42.4L60.1,40.3L62.3,36.3Z"></path>
                <path d="M80.2,31.5L82.4,31.2L81.9,33.3L75.3,34.6L73.6,34.7L73.5,34.0L75.8,33.0L69.2,32.8L71.8,30.0L78.8,32.3L77.2,30.2L78.2,29.3Z"></path>
                <path d="M81.6,37.6L82.9,38.5L83.9,42.2L87.8,44.4L87.7,45.4L85.9,45.5L86.2,47.2L82.3,46.3L74.1,47.7L73.5,46.6L71.0,46.3L69.6,44.5L75.1,43.6L69.0,43.2L68.4,42.4L71.0,41.5L67.3,41.0L69.0,38.4L72.0,37.1L73.1,37.5L72.6,38.6L75.1,37.9L76.6,39.0L77.9,37.9L79.8,40.8L80.3,39.9L79.6,37.6Z"></path>
                <path d="M88.4,38.4L87.2,37.0L88.5,35.9L91.8,36.1L91.1,37.8L92.7,38.8L92.5,40.8L89.6,41.4Z"></path>
                <path d="M81.6,36.4L83.9,36.8L82.9,38.3Z"></path>
                <path d="M90.6,29.5L91.4,30.5L90.9,33.3L89.1,33.6L87.9,33.2L87.9,31.9L86.1,32.1L86.0,30.4Z"></path>
                <path d="M93.3,20.9L95.2,20.0L94.7,19.5L97.3,19.4L102.4,21.5L104.6,23.7L101.1,26.0L96.8,25.9L95.6,25.0L96.5,23.6L94.5,23.6Z"></path>
                <path d="M98.2,18.0L105.0,16.3L107.6,17.1L108.4,15.9L111.9,15.3L119.1,15.0L131.3,16.4L124.8,18.9L127.2,18.9L120.9,22.7L114.5,23.7L116.1,24.0L115.3,24.4L116.2,25.5L111.4,28.4L113.5,29.4L110.5,30.7L100.6,30.1L100.4,29.0L102.5,28.5L101.9,26.9L105.6,27.7L102.3,25.8L105.4,23.7L103.4,21.7L107.3,22.0L109.1,21.2L102.7,21.1Z"></path>
                <path d="M116.4,50.1L114.5,50.9L114.7,48.6L115.7,48.3Z"></path>
                <path d="M93.0,45.6L93.7,46.4L93.0,47.2L89.1,45.8L90.9,44.1Z"></path>
                <path d="M128.9,95.5L129.3,96.6L131.1,96.8L130.5,97.7Z"></path>
                <path d="M63.5,91.1L94.3,91.1L94.6,90.2L95.2,91.8L98.2,93.0L101.8,92.7L108.3,99.2L108.1,107.4L112.3,104.7L112.5,103.1L114.6,103.0L116.8,100.0L120.5,100.0L123.1,94.6L124.2,94.8L125.6,100.4L122.1,102.9L121.3,105.9L122.3,107.5L118.1,109.0L120.1,109.0L117.8,109.4L116.8,113.5L116.1,112.2L116.6,114.7L115.6,117.3L115.2,113.0L115.2,115.4L114.5,115.0L115.9,121.0L109.6,130.1L111.0,140.3L110.7,144.0L109.8,144.0L109.2,142.5L107.9,135.3L106.6,133.1L105.4,134.1L104.0,132.4L100.9,132.6L100.7,135.2L96.4,133.8L94.8,134.5L92.1,138.2L91.6,142.6L90.0,141.4L87.8,134.7L86.1,133.9L85.4,135.6L84.5,135.0L81.7,129.4L76.6,130.4L72.5,127.3L69.9,127.7L68.3,124.4L66.0,123.1L61.8,110.4L62.3,98.8L61.5,92.9L63.2,93.2L63.8,95.3Z"></path>
                <path d="M27.3,155.4L28.0,156.6L27.0,158.0Z"></path>
                <path d="M29.7,71.2L31.0,72.0L28.9,73.9L28.1,72.3Z"></path>
                <path d="M43.3,45.1L43.3,66.0L45.5,66.7L47.3,69.1L49.5,67.1L53.7,74.3L55.5,75.7L55.0,78.2L53.4,76.7L51.0,70.8L48.2,70.6L44.6,67.7L40.0,66.7L36.5,64.7L35.3,65.2L35.5,66.7L31.4,68.5L32.6,63.8L28.9,68.1L29.7,69.2L28.6,70.8L24.0,75.6L16.9,79.1L24.8,72.1L25.5,69.1L23.3,70.2L21.8,68.7L20.0,69.6L19.4,66.7L18.0,67.1L16.3,65.5L15.9,62.1L17.2,59.7L18.8,59.9L21.4,58.3L20.5,56.9L21.4,56.0L19.2,57.0L16.7,56.8L13.2,54.1L17.3,52.1L18.2,52.1L18.0,53.2L20.4,53.1L14.7,48.1L15.3,46.9L17.3,46.9L20.1,43.7L26.0,41.4L28.5,42.9L30.9,42.6Z"></path>
                <path d="M9.2,58.3L12.6,59.3L11.6,60.1Z"></path>
                <path d="M297.1,90.6L295.3,92.3L294.6,95.6L292.4,94.8L291.6,98.8L288.9,100.2L289.9,104.0L289.2,105.9L287.9,104.8L284.0,104.7L282.5,103.8L281.7,105.6L279.1,105.1L276.3,109.6L274.1,108.5L273.4,104.4L272.1,102.8L268.9,103.3L265.0,98.7L262.1,100.0L262.2,108.2L260.1,105.9L258.3,107.1L258.3,104.9L257.0,104.1L255.9,100.9L257.0,101.1L257.0,99.5L258.9,99.4L258.9,95.9L256.9,95.4L254.6,96.9L253.4,93.9L251.6,92.5L252.8,87.9L254.0,89.2L254.1,87.5L256.4,85.1L258.1,85.1L261.9,87.5L263.1,86.6L264.8,86.5L266.3,87.7L268.2,87.1L268.4,86.1L266.6,84.5L268.6,82.3L267.8,80.7L268.3,80.0L272.4,79.2L276.7,76.9L278.7,77.4L279.1,79.7L280.3,79.2L281.7,79.9L281.6,81.1L285.4,78.9L285.0,79.6L288.9,87.0L289.5,85.8L291.1,87.1L292.6,86.5L295.0,89.6Z"></path>
                <path d="M262.2,108.2L262.1,100.0L265.0,98.7L268.9,103.3L272.1,102.8L273.4,104.4L274.1,108.5L275.5,108.6L275.8,109.6L278.8,106.1L278.2,107.7L281.2,109.2L279.8,110.8L278.4,110.6L278.5,109.0L277.0,109.5L276.2,112.1L275.2,112.0L276.0,115.2L275.4,117.5L273.9,117.0L273.9,115.6L271.3,113.6L268.8,108.7L267.2,108.4L266.6,106.2L265.1,105.0L263.3,107.1Z"></path>
                <path d="M356.7,205.8L360.6,208.6L362.2,212.1L364.1,213.5L363.5,216.4L367.4,223.5L364.3,222.5L362.3,217.9L360.8,217.0L359.2,218.3L359.3,220.0L358.5,220.7L356.7,220.3Z"></path>
                <path d="M369.6,208.1L369.8,210.6L367.7,205.6Z"></path>
                <path d="M368.1,213.0L366.3,214.0L364.9,212.1L366.5,212.2L366.8,211.1L366.9,212.3L367.6,212.1L369.0,209.2Z"></path>
                <path d="M372.0,211.9L373.4,214.5L372.9,215.4Z"></path>
                <path d="M356.7,205.8L356.7,220.3L355.7,218.4L352.9,218.7L354.1,216.3L353.3,212.0L348.5,207.9L347.8,209.1L346.7,206.3L348.6,204.9L346.9,204.9L345.0,202.1L347.1,200.8L348.9,201.7L349.4,206.2L350.5,207.5L352.7,203.8Z"></path>
                <path d="M338.9,219.8L338.3,222.5L337.3,223.0Z"></path>
                <path d="M331.0,190.8L330.3,192.8L332.2,198.0L330.9,198.3L329.1,208.9L328.9,208.1L327.6,209.1L325.8,206.9L324.5,207.7L324.1,206.7L322.5,206.5L321.2,197.0L321.8,195.5L322.8,198.3L325.4,196.7L327.4,196.8L328.7,190.4Z"></path>
                <path d="M343.7,206.2L345.0,206.9L345.4,208.6L342.1,207.5Z"></path>
                <path d="M342.1,195.2L343.0,197.5L342.3,202.0Z"></path>
                <path d="M336.6,198.1L337.9,198.0L339.0,196.3L338.3,199.1L333.5,199.5L333.4,201.2L334.4,203.1L337.0,201.4L335.0,204.2L336.8,211.9L336.3,212.5L335.8,211.7L336.4,209.9L335.3,210.8L335.0,210.2L334.4,205.8L333.7,206.5L333.8,212.3L333.1,212.6L332.0,206.2L333.4,198.7L334.3,197.1Z"></path>
                <path d="M333.7,222.8L332.2,221.2L333.2,220.8Z"></path>
                <path d="M334.8,219.0L336.6,218.0L336.4,219.2L334.7,219.9L333.2,219.6Z"></path>
                <path d="M331.4,218.6L332.4,219.3L329.7,220.1Z"></path>
                <path d="M320.5,214.3L320.7,215.1L322.8,215.3L323.1,214.4L325.1,215.4L325.5,216.9L328.6,218.6L327.3,219.4L318.3,216.3L317.1,215.2L317.8,213.1Z"></path>
                <path d="M316.0,202.4L317.9,206.8L317.6,213.0L316.3,213.1L312.7,206.2L309.6,195.9L305.9,187.8L308.3,188.3L311.8,195.3L313.0,195.4L313.9,196.9Z"></path>
                <path d="M123.7,317.0L124.7,319.7L127.7,321.6L127.2,322.7Z"></path>
                <path d="M136.0,267.1L135.0,276.5L136.4,278.4L136.9,282.0L135.8,284.9L134.2,286.0L130.7,286.3L130.3,291.2L127.6,291.3L127.8,293.5L128.6,294.1L129.2,293.4L129.5,294.6L127.6,296.7L127.1,300.1L125.2,301.2L124.9,302.9L127.1,305.0L123.2,312.7L124.3,316.3L120.1,315.6L118.4,309.6L119.6,307.2L120.9,299.5L119.8,293.9L121.3,285.7L121.0,281.5L122.4,276.0L121.6,269.7L122.6,263.2L124.1,259.8L124.0,254.5L125.2,253.4L126.4,248.5L127.8,249.1L128.5,250.7L128.9,248.9L130.2,249.0L132.4,253.1L135.8,255.9L134.9,260.3L138.1,260.9L139.9,256.8L140.4,259.8Z"></path>
                <path d="M123.7,317.0L123.7,321.9L125.6,322.0L124.3,323.6L121.1,322.3L117.0,317.4L121.0,320.2Z"></path>
                <path d="M122.7,239.1L124.6,250.8L125.6,251.1L125.2,253.4L124.0,254.5L124.1,259.8L122.6,263.2L121.6,269.7L122.4,276.0L121.0,281.5L121.3,285.7L119.8,293.9L120.9,299.5L119.6,307.2L118.4,309.6L120.1,315.6L123.8,316.2L121.3,317.6L120.6,319.7L116.7,316.1L116.0,308.2L117.6,304.3L115.9,303.7L117.4,298.0L118.6,298.8L119.2,294.2L118.5,293.6L118.1,296.4L117.4,296.1L118.6,287.2L118.2,282.6L120.6,272.0Z"></path>
                <path d="M232.6,210.0L234.2,218.5L231.9,218.9L231.5,226.2L232.9,227.1L233.0,229.5L232.2,229.4L230.2,225.8L229.5,226.5L227.0,224.3L224.6,224.6L224.1,216.2L222.3,215.4L221.1,217.8L219.4,217.9L218.1,213.1L213.7,213.6L214.0,211.1L215.1,210.0L216.2,211.0L217.8,207.9L219.6,200.9L220.6,190.7L221.6,188.8L224.9,191.0L225.4,189.5L228.5,188.3L230.4,188.4L231.6,190.5L233.0,189.8L234.6,195.1L233.2,198.7Z"></path>
                <path d="M246.2,203.7L245.5,193.8L246.8,190.6L248.5,189.0L250.0,188.9L254.4,179.0L254.4,174.6L256.8,173.3L254.0,188.1Z"></path>
                <path d="M243.6,210.4L241.9,206.9L237.7,202.1L238.9,195.8L237.8,190.6L239.2,187.8L240.2,190.1L242.4,192.0L244.0,192.4L245.3,190.5L246.5,191.3L245.5,193.8L246.2,203.7L244.7,205.7Z"></path>
                <path d="M227.3,181.7L226.1,180.1L226.2,177.6L224.4,172.0L225.6,165.2L226.5,165.3L226.5,155.6L227.8,155.5L227.8,151.1L241.0,151.1L241.6,158.6L242.7,160.0L240.9,162.3L240.3,169.9L238.1,176.4L237.8,180.7L236.4,172.8L234.8,178.2L233.3,177.1L232.2,179.1L229.7,179.0L228.7,176.9Z"></path>
                <path d="M226.5,156.5L226.5,165.3L225.6,165.2L224.4,172.0L225.4,175.2L223.3,178.9L220.9,180.0L220.0,182.5L217.0,183.5L215.5,178.8L215.7,177.7L217.2,177.8L216.2,170.4L215.5,170.3L215.0,168.1L216.9,163.1L217.7,154.7L216.5,149.2L217.6,148.0Z"></path>
                <path d="M120.3,156.2L120.3,159.9L117.9,159.9L117.4,158.5L119.6,158.5L118.4,156.4Z"></path>
                <path d="M120.3,159.9L120.3,156.2L121.3,155.8L124.1,158.6L123.7,159.5L121.5,159.1Z"></path>
                <path d="M304.2,19.9L306.6,19.4L308.8,20.6L311.3,22.7L311.0,24.7L305.5,24.3Z"></path>
                <path d="M314.3,23.8L317.1,25.1L316.8,26.0L310.5,26.8Z"></path>
                <path d="M354.3,30.8L361.2,32.1L360.3,33.7L354.4,34.2L352.2,32.8Z"></path>
                <path d="M364.7,32.6L367.5,33.1L364.4,33.8L362.4,33.0Z"></path>
                <path d="M355.4,37.0L357.8,35.9L359.6,37.3Z"></path>
                <path d="M249.8,20.9L257.2,20.7L252.9,22.2L251.7,21.7Z"></path>
                <path d="M225.3,79.3L221.8,79.1L223.6,77.4Z"></path>
                <path d="M259.5,36.1L262.1,34.2L261.8,33.2L268.0,30.6L275.7,29.0L276.5,29.9L265.0,34.9L261.6,39.2L261.8,41.0L263.9,42.8L259.6,42.7L259.3,41.8L257.3,41.2L258.3,38.3Z"></path>
                <path d="M358.8,80.7L360.7,91.2L359.1,90.4L358.4,93.6L359.5,97.5L358.6,96.1L357.9,97.9L357.4,81.5Z"></path>
                <path d="M345.3,106.2L345.6,100.1L346.5,99.3L347.9,99.7L350.0,92.3L345.5,93.8L343.8,90.1L341.8,89.4L339.9,82.7L339.0,81.9L334.4,81.7L332.5,88.6L331.0,90.0L327.1,88.3L323.0,90.8L320.5,90.5L318.8,88.3L315.2,88.7L313.6,87.8L313.4,86.1L309.8,84.3L308.1,89.5L302.5,87.1L297.1,90.6L296.5,89.3L295.0,89.6L292.6,86.5L291.1,87.1L289.5,85.8L288.9,87.0L285.0,79.6L285.4,78.9L281.6,81.1L281.7,79.9L280.3,79.2L279.1,79.7L278.7,77.4L276.7,76.9L272.4,79.2L268.3,80.0L267.8,80.7L268.6,82.3L266.6,84.5L268.4,86.1L268.2,87.1L266.3,87.7L264.8,86.5L263.1,86.6L261.9,87.5L258.1,85.1L256.4,85.1L254.1,87.5L254.0,89.2L252.8,87.9L251.6,92.5L253.4,93.9L254.6,96.9L251.9,100.9L254.0,107.1L253.1,108.6L250.5,105.6L244.4,103.5L240.8,99.5L242.5,97.2L241.9,96.4L243.5,95.5L242.5,95.3L242.5,94.3L244.2,93.6L244.5,89.8L239.3,87.6L237.5,83.7L235.3,84.2L234.8,82.1L236.3,81.4L234.2,78.2L234.3,76.6L231.3,75.2L230.5,69.5L232.4,66.6L231.2,65.5L235.0,60.3L233.4,58.8L233.8,57.3L232.8,55.7L233.6,53.8L232.3,51.2L233.3,49.6L231.6,48.1L231.8,46.5L235.7,44.7L244.8,49.0L245.7,51.6L244.5,52.7L242.6,53.3L236.9,51.9L238.7,53.6L238.8,56.9L241.1,58.1L240.6,56.1L241.3,55.2L244.0,56.6L244.9,56.1L244.2,54.4L246.8,52.3L248.8,53.2L249.5,51.7L248.3,47.6L251.4,48.3L252.0,49.6L250.6,49.9L250.6,51.1L251.5,51.9L253.2,51.4L253.5,50.0L259.7,47.0L260.5,47.1L259.4,48.4L265.3,46.9L266.6,48.3L267.9,46.8L266.7,45.5L267.3,44.8L270.6,45.4L276.1,48.7L276.9,47.5L275.7,45.9L274.4,45.7L274.1,42.2L277.7,37.7L280.7,38.3L280.9,39.5L279.8,41.3L280.9,43.6L280.6,46.6L281.9,48.0L279.2,52.6L280.5,52.9L283.4,49.4L283.3,46.7L282.0,46.5L281.8,45.3L282.7,43.0L281.2,41.2L283.2,39.7L283.0,38.1L284.1,39.3L283.7,41.5L284.8,41.9L284.3,40.3L286.2,39.4L288.5,39.3L290.6,40.6L289.5,36.3L296.5,35.7L295.6,34.5L296.9,33.1L303.6,31.0L307.4,31.3L312.0,30.2L313.3,28.2L315.9,27.3L317.9,28.1L316.3,28.6L318.9,28.9L319.2,30.0L323.4,29.5L326.8,31.4L326.5,32.6L321.6,35.2L325.6,35.6L326.1,37.0L328.4,36.1L332.0,36.5L332.2,37.5L336.9,37.8L337.0,36.1L341.1,36.5L342.9,37.7L343.4,39.1L342.7,40.0L345.9,42.7L346.9,40.4L348.7,41.4L355.4,41.1L354.6,39.1L356.1,38.1L366.1,39.6L370.0,42.6L376.7,42.5L377.6,43.4L377.5,45.1L378.8,45.7L386.5,45.4L388.4,47.3L389.8,46.6L388.9,45.2L389.4,44.2L398.4,45.8M0.0,46.7L5.6,50.7L6.3,52.6L6.0,51.0L9.0,51.3L11.2,53.4L8.3,54.6L7.8,57.2L4.5,55.7L4.2,54.8L1.8,54.7L1.5,53.1L0.1,53.6L0.0,55.6M400.0,55.6L397.1,56.4L399.3,60.0L399.1,61.5L397.1,61.1L393.0,63.0L389.3,66.9L387.7,65.4L384.8,67.1L384.3,66.3L383.2,67.3L381.7,67.0L380.0,70.6L381.3,72.0L381.2,75.2L380.1,75.3L379.7,77.1L380.1,78.1L378.2,79.2L377.8,81.8L376.1,82.3L375.8,84.6L374.2,86.6L372.7,76.9L373.2,73.9L374.2,71.5L376.0,71.0L381.9,64.1L382.7,61.0L381.4,61.2L380.7,63.0L377.9,65.5L377.0,62.7L374.1,63.5L371.4,67.2L372.3,68.6L368.1,69.4L368.2,67.8L366.4,67.4L365.1,68.5L358.0,68.8L350.1,78.4L351.9,78.7L353.5,80.5L354.2,79.4L355.4,79.6L357.1,82.0L355.6,92.3L349.9,103.6L348.4,104.9L347.0,103.8Z"></path>
                <path d="M0.0,41.1L2.7,41.6L0.0,42.6Z"></path>
                <path d="M237.2,97.8L237.4,97.3L239.5,99.1L240.6,99.0L240.4,99.7L237.6,101.4L236.1,99.3Z"></path>
                <path d="M132.0,315.2L134.9,313.6L135.8,314.6Z"></path>
                <path d="M216.8,22.9L218.9,22.1L223.9,24.5L221.1,25.4L219.0,29.3L217.7,29.4L215.3,28.0L216.3,27.3L212.5,24.7L211.6,23.0L214.6,22.2Z"></path>
                <path d="M234.6,45.4L231.8,46.5L232.2,45.0L230.8,44.1L229.1,44.8L227.5,47.4L224.8,47.0L223.6,45.8L222.3,46.5L222.1,48.0L220.0,47.6L215.1,56.0L215.1,57.7L214.0,57.6L213.3,59.7L213.7,66.4L212.3,69.2L211.5,67.8L209.3,70.4L207.8,70.9L206.3,69.8L205.5,62.3L211.7,56.7L216.4,49.3L221.3,44.9L225.6,44.0L227.3,42.2L231.3,41.8L234.8,43.4Z"></path>
                <path d="M230.5,22.1L228.8,23.3L225.6,23.6L222.3,23.2L219.3,21.5L225.5,20.8Z"></path>
                <path d="M227.5,27.0L225.0,27.9L223.0,27.4L223.8,26.8L223.1,26.1L225.4,25.7Z"></path>
                <path d="M148.0,16.4L157.1,14.3L169.9,14.4L176.8,16.2L165.1,17.7L172.4,18.3L174.6,17.6L175.5,18.4L174.3,19.7L182.5,18.0L185.8,18.4L186.4,19.4L181.3,21.4L177.7,21.8L180.3,21.9L178.1,25.0L178.1,27.5L179.5,28.9L175.9,29.7L178.0,30.9L178.2,32.8L177.0,33.0L178.5,34.9L176.0,35.1L177.3,36.0L176.9,36.7L173.8,37.1L175.2,39.6L173.0,38.7L172.5,39.3L175.4,41.2L175.8,43.0L173.8,43.4L171.6,41.3L172.0,42.8L170.7,43.9L175.2,44.2L169.2,47.8L164.7,48.6L162.0,51.8L155.8,54.5L154.2,58.9L152.4,60.7L152.9,62.4L151.8,66.4L150.2,66.6L148.6,64.8L146.4,64.8L142.6,58.6L140.0,50.7L141.1,48.1L142.8,47.3L143.5,44.6L140.6,46.0L139.2,45.3L139.6,42.6L142.9,43.2L140.0,41.0L138.0,40.8L139.2,38.7L134.9,32.2L131.9,30.9L123.9,31.0L120.7,28.9L125.8,28.1L118.6,26.6L118.7,25.7L127.0,23.6L127.4,22.8L124.4,22.0L130.8,19.3L130.4,18.3L136.4,17.4L141.1,18.0L144.0,16.8L150.5,18.5Z"></path>
                <path d="M276.6,308.1L278.4,309.0L278.1,310.5L276.4,310.6Z"></path>
                <path d="M218.2,263.5L218.7,262.4L220.5,264.5L222.1,263.2L222.1,255.0L223.2,259.6L224.0,259.4L225.9,256.2L226.9,257.0L228.5,256.6L230.1,252.4L232.7,249.1L234.7,249.4L235.4,257.4L234.5,257.2L234.1,259.4L234.8,260.6L236.5,259.4L236.1,262.9L230.5,273.8L228.6,275.4L225.1,275.3L221.8,277.4L220.4,275.9L220.2,270.4Z"></path>
                <path d="M232.2,264.3L231.2,264.1L230.0,266.4L230.8,268.1Z"></path>
                <path d="M232.2,264.3L232.1,266.8L230.8,268.1L230.0,266.4Z"></path>
                <path d="M69.9,127.7L72.5,127.3L76.6,130.4L81.7,129.4L84.5,135.0L85.4,135.6L86.1,133.9L87.8,134.7L90.0,141.4L92.1,142.5L91.4,151.3L93.4,158.2L95.1,159.7L99.1,157.1L99.7,153.3L103.3,152.1L102.4,159.4L101.7,158.9L101.3,160.3L98.9,160.4L98.4,161.7L99.5,164.3L98.1,164.3L97.5,167.7L95.7,164.6L94.8,164.0L92.7,165.2L85.0,159.4L83.3,157.1L82.2,149.4L78.6,143.2L78.6,141.2L75.3,135.7L73.5,129.9L72.5,129.3L72.6,133.0L78.4,148.1L77.7,149.3L75.4,145.0L75.2,142.2L72.2,138.4L73.2,136.5Z"></path>
                <path d="M136.0,267.1L138.2,268.6L140.9,272.7L140.2,276.4L139.0,277.7L135.8,276.6L135.1,275.4Z"></path>
                <path d="M140.7,275.0L140.2,271.2L136.7,266.9L136.0,267.1L140.4,259.8L140.4,258.1L139.9,256.8L139.3,257.2L139.7,253.4L138.4,253.2L138.0,249.7L135.6,249.1L136.1,240.4L135.3,236.2L133.2,236.1L132.8,230.6L128.5,227.7L127.3,225.7L127.4,221.7L125.9,222.1L124.1,224.5L121.6,224.5L121.7,221.1L119.8,222.3L118.6,221.0L117.8,216.7L119.0,211.7L121.3,209.4L122.3,209.6L122.9,202.5L122.2,198.8L123.1,197.8L122.4,196.2L124.6,196.2L125.0,195.5L125.5,197.5L127.2,198.2L129.6,195.1L128.6,194.5L128.0,191.0L129.9,191.6L133.1,188.3L134.4,197.1L136.3,195.7L137.8,196.0L137.8,194.4L141.2,195.3L143.0,190.7L144.5,196.1L144.0,200.2L146.0,200.5L146.0,202.8L146.9,201.3L150.1,203.4L150.5,206.0L151.8,205.3L155.6,206.4L158.6,210.7L160.4,211.4L161.4,216.3L161.0,220.0L157.0,229.0L156.4,239.7L154.5,248.7L153.3,251.0L150.4,251.9L147.1,255.3L145.7,263.7Z"></path>
                <path d="M122.7,224.3L124.1,224.5L125.9,222.1L127.4,221.7L127.3,225.7L128.5,227.7L132.8,230.6L133.2,236.1L135.3,236.2L136.1,240.4L135.7,244.4L134.3,243.0L131.3,243.6L130.3,249.4L128.9,248.9L128.5,250.7L127.8,249.1L126.4,248.5L124.6,250.8L122.7,239.1Z"></path>
                <path d="M122.3,209.6L121.3,209.4L119.0,211.7L117.8,216.7L118.6,221.0L119.8,222.3L121.7,221.1L121.6,224.5L122.7,224.3L123.7,227.9L123.4,236.7L121.8,240.8L115.5,232.6L111.4,216.0L109.7,213.6L109.5,210.5L110.8,207.6L110.6,209.8L112.0,211.0L112.6,210.1L113.5,206.7L116.1,203.5L116.5,200.1L118.8,205.1L121.3,205.0L122.2,206.1Z"></path>
                <path d="M125.7,197.2L125.0,195.5L124.6,196.2L122.4,196.2L123.1,197.8L122.2,198.8L122.9,202.5L122.3,209.6L121.5,208.3L122.2,206.1L121.3,205.0L118.8,205.1L116.5,200.1L114.0,199.1L112.4,196.9L114.3,191.4L113.9,181.1L115.9,179.0L116.8,175.4L118.4,175.1L120.3,172.4L121.0,173.1L118.5,179.7L120.0,184.5L122.1,184.5L122.9,186.4L125.2,186.5L124.7,193.7Z"></path>
                <path d="M114.1,180.7L113.5,183.9L112.1,180.0L110.1,184.0L109.2,182.0L107.9,182.1L107.9,178.9L109.5,180.5L111.6,178.6Z"></path>
                <path d="M108.3,178.7L107.8,181.7L107.2,181.2L105.9,178.0L105.4,178.8L104.8,177.9L104.9,175.1L107.0,175.7Z"></path>
                <path d="M107.0,175.7L104.8,175.4L102.6,171.3L105.6,167.1L107.2,166.6Z"></path>
                <path d="M107.6,166.7L105.6,167.1L103.0,171.1L102.4,169.1L100.7,167.9L102.3,164.7L105.6,164.5Z"></path>
                <path d="M100.7,167.9L102.5,169.4L102.3,170.8L100.2,170.0Z"></path>
                <path d="M97.5,167.7L98.1,164.3L99.5,164.3L98.4,161.7L98.9,160.4L101.0,160.4L100.9,164.7L102.0,165.0L99.9,169.5Z"></path>
                <path d="M101.0,160.4L102.1,159.2L101.2,164.7Z"></path>
                <path d="M132.5,188.4L132.3,189.9L129.9,191.6L128.0,191.0L128.6,194.5L129.6,195.1L126.3,198.4L124.7,193.7L125.2,186.5L122.9,186.4L122.1,184.5L120.0,184.5L119.5,183.5L118.5,179.7L120.0,174.2L120.7,173.8L120.1,174.6L120.3,179.8L120.7,175.6L122.0,174.7L122.3,173.0L124.2,176.5L126.4,176.3L127.9,177.6L128.5,176.4L131.2,176.2L130.3,176.8L130.7,177.9L133.6,181.4Z"></path>
                <path d="M137.2,195.8L135.0,197.2L133.7,196.0L133.4,188.9L131.8,186.8L133.6,181.4L136.5,186.7L135.5,191.0Z"></path>
                <path d="M139.4,194.9L137.8,194.4L137.8,196.0L137.2,195.8L136.0,192.6L135.5,191.0L136.5,186.7L140.0,187.2Z"></path>
                <path d="M142.6,190.8L141.2,195.3L139.9,195.3L140.0,187.2Z"></path>
                <path d="M206.9,90.1L209.0,91.1L208.3,94.2L206.7,96.2L208.3,102.9L207.3,104.2L205.1,103.6L203.4,104.3L203.3,105.6L202.0,105.9L198.3,104.4L198.7,97.7L196.7,94.3L195.0,93.4L194.9,91.8L198.2,91.9L197.8,89.4L198.9,90.3L201.5,88.6L201.8,86.8L202.8,86.3Z"></path>
                <path d="M209.7,105.3L210.4,104.4L210.3,108.0Z"></path>
                <path d="M116.3,200.3L116.1,203.5L113.5,206.7L112.0,211.0L110.6,209.8L111.1,204.9L110.7,206.0L110.0,205.0L111.0,198.3L112.4,196.9L114.0,199.1Z"></path>
                <path d="M126.4,158.9L126.8,160.1L125.3,160.1Z"></path>
                <path d="M113.8,158.9L115.3,160.2L113.6,160.3L113.0,159.5Z"></path>
                <path d="M108.6,148.5L112.9,150.0L117.4,155.4L113.6,155.9L114.3,154.6L112.5,152.0L109.1,150.7L109.1,149.7L105.6,151.3Z"></path>
                <path d="M234.7,249.4L231.1,247.7L228.1,239.4L230.1,239.9L233.6,234.5L236.5,237.1Z"></path>
                <path d="M232.7,249.1L230.1,252.4L228.5,256.6L226.9,257.0L225.9,256.2L223.2,259.6L222.1,255.0L222.1,248.6L223.2,248.5L223.2,240.6L225.8,239.7L226.2,240.6L228.1,239.4L231.1,247.7Z"></path>
                <path d="M222.1,255.0L222.1,263.2L220.5,264.5L218.7,262.4L218.2,263.5L217.3,261.8L215.8,249.1L213.1,240.2L213.0,238.4L214.2,237.6L215.6,238.7L220.3,238.5L221.1,239.5L223.8,239.8L226.7,238.4L227.9,239.1L226.2,240.6L225.8,239.7L223.2,240.6L223.2,248.5Z"></path>
                <path d="M181.4,169.8L180.4,167.3L182.1,163.4L183.8,163.1L186.5,167.5L187.2,172.3L181.5,172.5L181.3,170.8L184.6,170.0L183.2,169.2Z"></path>
                <path d="M187.2,172.3L186.5,167.5L187.0,165.8L188.2,166.4L189.4,165.6L193.8,165.6L192.8,144.5L194.5,144.5L203.5,156.2L203.5,157.7L204.7,157.4L204.0,165.4L198.8,166.7L196.5,169.9L195.5,170.1L193.3,177.6L193.1,176.6L191.1,177.3L189.9,172.6L188.7,173.7Z"></path>
                <path d="M181.0,153.3L181.3,152.6L185.6,152.6L185.7,148.3L186.7,148.1L186.7,142.4L190.3,142.5L190.3,139.1L194.5,144.5L192.8,144.5L193.8,165.6L189.4,165.6L188.2,166.4L187.0,165.8L186.5,167.5L183.8,163.1L181.7,164.1Z"></path>
                <path d="M203.0,186.1L202.1,186.3L201.9,179.7L200.9,176.7L203.2,172.8L204.2,176.1Z"></path>
                <path d="M216.5,149.2L217.7,154.7L216.9,163.1L215.0,168.1L215.5,170.3L216.2,170.4L215.8,172.3L214.5,169.8L213.7,171.0L212.2,170.3L210.0,171.5L208.7,170.3L207.6,170.9L206.0,169.2L204.6,169.9L204.0,174.1L203.2,172.8L202.4,173.5L202.4,171.9L201.1,171.4L200.4,166.8L204.0,165.4L204.7,157.4L213.3,147.8Z"></path>
                <path d="M203.0,186.1L204.9,169.4L206.0,169.2L207.6,170.9L208.7,170.3L210.0,171.5L212.2,170.3L213.7,171.0L214.8,169.9L216.2,173.1L213.1,184.5L212.3,185.2L211.2,184.4L209.4,189.4L207.4,190.6L206.6,190.5L204.8,186.1Z"></path>
                <path d="M216.1,171.4L217.2,177.8L215.7,177.7L215.5,178.8L217.2,182.9L216.1,189.5L217.7,196.2L215.9,195.0L210.7,194.9L210.9,193.2L209.4,190.0L210.3,185.7L211.2,184.4L212.3,185.2L213.1,184.5L216.0,174.3Z"></path>
                <path d="M201.0,175.6L202.1,186.3L201.2,186.8Z"></path>
                <path d="M200.0,175.5L201.2,186.8L197.8,189.5L196.8,188.9L196.4,186.1L197.2,181.7L196.7,175.6Z"></path>
                <path d="M191.1,177.3L193.1,176.6L195.2,178.6L196.1,178.0L197.2,181.7L196.8,188.9L194.8,188.5L191.6,190.4L191.6,187.3L190.4,185.6L191.3,180.9Z"></path>
                <path d="M184.8,172.0L187.2,172.3L188.7,173.7L189.6,172.6L190.1,173.1L191.3,180.9L190.1,183.8L189.2,181.0L188.3,181.4L187.6,177.7L186.2,178.1L185.3,180.2L183.8,177.3L183.2,175.5Z"></path>
                <path d="M181.5,172.5L184.8,172.0L184.7,173.8L183.2,175.5Z"></path>
                <path d="M190.6,182.9L191.4,190.3L187.3,184.9L188.6,181.3L189.2,181.0L189.8,183.7Z"></path>
                <path d="M185.3,180.2L186.2,178.1L187.6,177.7L188.6,181.3L187.3,184.9Z"></path>
                <path d="M194.0,177.0L195.5,170.1L196.5,169.9L198.8,166.7L200.4,166.8L201.1,171.4L202.4,171.9L202.2,174.1L201.0,175.6L196.7,175.6L196.9,178.6L196.1,178.0L195.2,178.6Z"></path>
                <path d="M230.4,188.4L227.1,188.6L225.4,189.5L224.9,191.0L221.6,188.8L220.5,192.2L219.0,191.7L217.8,195.0L216.1,189.5L216.2,186.2L217.0,183.5L220.0,182.5L220.9,180.0L223.3,178.9L225.4,175.2L226.1,180.1Z"></path>
                <path d="M220.5,192.2L219.6,200.9L217.8,207.9L216.2,211.0L215.7,210.0L214.7,210.8L214.0,209.9L213.2,211.2L212.3,208.8L213.2,207.6L212.8,206.1L214.0,204.3L215.5,205.5L216.0,203.0L215.9,197.3L214.8,197.1L214.5,195.0L217.7,196.2L218.4,192.9L219.0,191.7Z"></path>
                <path d="M212.5,195.0L214.4,194.8L214.8,197.1L215.9,197.3L216.0,203.0L215.5,205.5L214.0,204.3L212.8,206.1L213.2,207.6L212.3,208.8L209.8,202.5L210.5,197.8Z"></path>
                <path d="M210.7,194.9L212.5,195.0L212.5,197.6Z"></path>
                <path d="M234.2,218.5L236.9,221.5L236.9,231.0L233.5,232.9L233.6,234.5L230.1,239.9L227.4,238.6L225.8,238.9L224.3,235.7L224.4,228.7L226.7,228.7L226.6,224.3L228.6,226.2L230.2,225.8L232.2,229.4L233.0,229.5L232.9,227.1L231.5,226.2L231.6,220.4L231.9,218.9Z"></path>
                <path d="M236.4,220.5L238.1,222.6L238.4,230.2L239.7,232.5L238.9,237.3L238.3,232.5L236.3,230.5Z"></path>
                <path d="M238.4,225.6L241.6,225.7L244.8,222.9L245.3,232.7L243.8,237.2L241.6,239.1L238.7,244.0L239.4,253.6L236.7,256.3L236.5,259.4L235.6,259.4L234.7,249.4L236.3,245.1L236.5,237.1L233.7,235.3L233.5,232.9L236.9,231.0L238.3,232.5L238.9,237.3L239.7,232.5Z"></path>
                <path d="M235.6,259.4L234.8,260.6L234.1,259.4L234.8,257.0Z"></path>
                <path d="M213.7,213.6L218.1,213.1L219.4,217.9L221.1,217.8L222.3,215.4L224.1,216.2L224.6,224.6L226.6,224.3L226.8,227.1L226.7,228.7L224.4,228.7L224.3,235.7L225.8,238.9L223.8,239.8L221.1,239.5L220.3,238.5L215.6,238.7L215.0,237.7L213.0,238.4L215.3,225.1Z"></path>
                <path d="M233.9,205.4L234.2,207.5L232.6,210.0L232.3,206.3L232.9,206.5Z"></path>
                <path d="M239.7,127.3L238.8,134.4L238.1,130.6L239.0,126.5L239.8,126.0Z"></path>
                <path d="M239.8,126.0L239.0,126.5L240.0,123.0L240.7,124.0Z"></path>
                <path d="M255.0,227.7L256.0,234.9L255.4,234.3L255.2,234.9L252.3,255.4L250.5,256.9L248.9,255.5L248.2,250.6L249.4,243.2L248.8,238.7L249.4,236.0L251.5,235.1L253.0,232.4Z"></path>
                <path d="M181.4,169.8L183.2,169.2L184.6,170.0Z"></path>
                <path d="M210.5,132.6L208.4,124.2L209.4,117.9L210.6,117.0L211.3,118.4L212.3,117.6L211.3,123.7L212.8,126.4Z"></path>
                <path d="M190.3,139.1L190.4,135.9L194.2,133.3L195.9,131.3L195.9,129.7L198.5,128.3L197.6,121.8L198.7,120.6L201.6,118.7L209.4,117.9L208.4,124.2L210.1,128.7L210.9,134.6L210.4,142.0L211.5,145.8L212.0,145.4L213.3,147.8L206.3,156.4L203.5,157.7L203.5,156.2Z"></path>
                <path d="M239.5,128.0L239.7,127.3L240.9,128.2L243.1,125.8L243.6,128.5L241.1,130.0L242.2,132.2L240.1,135.1L238.8,134.4Z"></path>
                <path d="M257.3,146.1L260.0,146.4L262.3,142.1L262.7,144.6L261.1,150.0L257.8,148.9Z"></path>
                <path d="M253.3,133.4L253.8,136.6L253.0,136.6L251.7,135.3Z"></path>
                <path d="M243.6,128.5L243.1,125.8L245.6,123.5L245.9,119.2L247.5,116.9L249.7,117.4L251.2,120.7L250.5,124.5L252.6,127.8L254.0,133.5L252.6,133.2L251.7,135.3L249.7,135.2Z"></path>
                <path d="M261.3,149.5L262.7,144.6L266.5,150.4L264.3,155.0L264.1,157.9L260.9,162.3L259.0,163.0L257.8,157.8L261.1,155.6Z"></path>
                <path d="M314.0,172.9L314.4,168.4L315.9,168.0L317.8,169.2L318.3,167.6L319.3,168.4L319.4,172.6L317.6,174.3L318.1,175.6L315.9,176.7Z"></path>
                <path d="M316.9,168.3L314.4,168.4L314.0,172.9L312.0,171.9L312.2,170.2L311.2,170.2L310.2,179.5L311.0,179.5L311.6,183.5L313.5,186.2L312.4,187.4L309.1,181.4L310.7,173.6L309.1,166.4L309.9,164.0L308.2,159.0L309.2,156.2L311.2,154.6L312.5,156.7L312.3,161.1L313.5,159.8L315.5,159.5Z"></path>
                <path d="M319.3,168.4L318.3,167.6L317.8,169.2L316.9,168.3L317.3,165.4L315.5,159.5L313.5,159.8L312.3,161.1L312.5,156.7L311.2,154.6L312.4,152.4L313.1,152.9L313.5,150.1L314.7,153.9L316.0,153.9L316.5,155.8L315.4,157.2L316.8,158.5Z"></path>
                <path d="M311.2,154.6L309.2,156.2L308.2,159.0L309.9,164.0L309.1,166.4L310.7,173.6L309.5,177.9L309.5,170.8L308.0,162.4L306.0,165.1L304.7,164.4L304.8,159.5L302.6,152.3L305.7,140.9L307.1,139.4L307.9,139.8L308.8,137.0L309.6,142.4L308.5,146.9L309.6,146.5L310.3,150.8L311.6,152.1L312.4,151.4Z"></path>
                <path d="M315.9,176.7L318.1,175.6L317.6,174.3L319.4,172.6L319.5,166.2L316.8,158.5L315.4,157.2L316.5,155.8L316.0,153.9L314.7,153.9L313.5,150.1L317.0,148.1L320.1,152.1L317.4,157.6L321.0,166.1L321.5,170.2L321.3,174.1L316.8,180.9Z"></path>
                <path d="M345.2,105.8L344.1,109.1L341.7,111.7L342.5,114.7L339.2,116.3L338.6,115.3L339.2,112.1L338.1,111.3L341.0,107.1L342.5,107.9L342.3,106.7Z"></path>
                <path d="M340.2,116.1L342.6,114.2L343.8,118.3L343.4,122.0L340.5,123.6L340.1,118.4Z"></path>
                <path d="M297.5,90.4L302.5,87.1L308.1,89.5L309.8,84.3L313.4,86.1L313.6,87.8L315.2,88.7L318.8,88.3L320.5,90.5L323.0,90.8L327.1,88.3L329.6,89.1L328.6,93.9L331.2,93.2L333.1,95.4L333.0,96.2L330.5,96.3L326.1,100.4L324.3,99.8L324.3,102.8L322.7,104.7L316.6,107.6L312.1,105.2L307.1,105.1L305.9,101.7L301.1,99.4L300.3,94.0Z"></path>
                <path d="M308.1,137.2L307.9,139.8L307.1,139.4L305.7,140.9L303.0,151.0L302.4,147.5L301.9,148.9L301.3,147.8L302.6,144.5L299.9,143.8L299.8,142.3L298.4,141.2L298.0,142.7L298.8,143.9L297.9,145.6L298.8,151.8L296.6,152.2L296.1,155.2L294.5,156.7L291.3,163.2L289.3,164.7L288.7,177.0L286.2,182.3L281.7,164.5L280.7,152.5L278.3,153.6L275.8,147.4L276.5,145.9L278.9,145.9L277.2,140.1L278.5,137.8L279.8,138.0L283.6,128.3L281.9,123.7L282.5,122.8L285.4,123.0L286.5,121.1L287.7,123.7L287.5,130.0L290.1,132.9L289.0,136.0L294.7,140.6L297.8,141.3L298.6,137.6L298.7,139.8L299.7,140.6L302.3,140.4L301.9,138.3L305.1,134.9L306.0,135.5L306.8,134.5Z"></path>
                <path d="M303.0,151.0L302.6,154.1L301.6,149.4L300.6,149.3L300.3,151.5L298.9,151.0L297.9,145.6L298.8,143.9L298.0,142.7L298.4,141.2L299.8,142.3L299.9,143.8L302.6,144.5L301.3,147.8L301.9,148.9Z"></path>
                <path d="M301.9,138.3L302.3,140.4L299.7,140.6L298.7,139.8L300.0,137.1Z"></path>
                <path d="M297.9,138.1L297.8,141.3L294.7,140.6L289.0,136.0L289.4,133.9L290.6,132.4Z"></path>
                <path d="M286.5,121.1L285.4,123.0L282.5,122.8L281.9,123.7L283.6,128.3L279.8,138.0L278.5,137.8L277.2,140.1L278.9,145.9L276.5,145.9L275.8,147.4L273.7,143.5L268.3,144.3L268.8,141.7L270.4,140.5L269.7,137.2L267.6,133.7L269.5,134.8L273.7,133.6L274.4,130.4L277.0,129.1L279.8,118.9L283.5,117.5Z"></path>
                <path d="M273.9,117.0L276.9,117.4L278.7,114.5L279.8,118.4L281.4,116.7L283.5,117.5L279.2,119.8L279.6,121.9L278.8,124.5L277.7,124.4L278.1,125.9L277.0,129.1L274.4,130.4L273.7,133.6L269.5,134.8L267.6,133.7L268.6,131.7L267.3,126.7L268.0,120.8L270.0,121.3L271.7,119.3L271.9,117.5L273.1,116.3Z"></path>
                <path d="M275.4,117.5L276.0,115.2L275.2,112.0L276.2,112.1L277.0,109.5L278.5,109.0L278.9,110.6L277.3,110.9L277.2,112.2L281.9,112.4L283.3,116.8L281.4,116.7L279.8,118.4L278.7,114.5L277.9,116.5Z"></path>
                <path d="M278.8,106.1L279.8,104.8L281.7,105.6L282.5,103.8L284.0,104.7L287.9,104.8L289.2,105.9L286.9,108.5L285.5,108.7L285.0,110.2L283.9,109.9L281.9,112.4L279.8,112.7L277.2,112.2L277.3,110.9L279.8,110.8L281.2,109.2L278.2,107.7Z"></path>
                <path d="M258.3,107.1L260.1,105.9L261.6,108.3L263.4,108.2L263.3,107.1L265.1,105.0L266.6,106.2L267.2,108.4L268.8,108.7L271.3,113.6L273.9,115.6L273.9,117.0L273.1,116.3L271.7,119.3L269.1,121.6L268.0,120.8L267.9,118.9L263.7,115.5L261.7,115.6L259.9,117.3L259.9,113.4L258.6,111.0L258.8,109.2L259.8,109.7L260.8,109.0L259.7,106.4Z"></path>
                <path d="M254.0,133.5L252.6,127.8L250.5,124.5L251.3,122.0L249.1,115.6L249.0,112.4L249.8,111.7L251.3,113.9L253.4,112.0L254.7,116.5L256.5,118.1L259.8,117.9L262.9,115.3L267.9,118.9L267.3,126.7L268.6,131.7L267.6,133.7L269.7,137.2L270.4,140.5L268.8,141.7L268.3,144.3L263.8,142.8L262.8,139.7L260.8,141.2L259.4,140.4L257.2,138.1L255.7,133.0Z"></path>
                <path d="M239.7,127.3L240.8,118.2L243.9,118.4L247.1,117.3L245.9,119.2L245.6,123.5Z"></path>
                <path d="M251.7,113.8L248.5,110.5L248.4,108.7L250.0,108.3Z"></path>
                <path d="M212.3,69.2L213.7,66.4L213.3,59.7L214.0,57.6L215.1,57.7L215.1,56.0L218.6,48.9L219.7,48.9L220.0,47.6L222.1,48.0L222.9,46.4L226.2,49.0L226.6,53.3L224.6,53.9L223.7,56.9L219.8,60.6L219.0,63.7L220.9,66.5L219.9,69.0L218.7,69.5L217.6,75.3L216.3,75.1L215.7,76.9L214.4,77.0Z"></path>
                <path d="M231.3,75.2L234.3,76.6L234.2,78.2L236.3,81.4L234.8,82.1L235.3,84.2L234.4,84.4L234.0,86.0L228.1,84.6L226.1,85.4L226.1,80.2L228.4,79.4Z"></path>
                <path d="M235.3,84.2L237.5,83.7L239.3,87.6L244.5,89.8L244.3,92.8L242.5,95.3L238.8,97.2L238.9,98.4L235.3,97.0L235.2,96.2L234.2,96.5L232.9,99.3L231.9,99.3L232.1,96.8L233.4,96.8L231.9,93.1L230.6,92.3L227.6,93.9L225.2,93.6L224.5,92.4L226.6,87.9L226.1,85.4L228.1,84.6L234.0,86.0Z"></path>
                <path d="M226.1,80.2L226.7,87.3L225.0,90.1L225.3,91.1L224.0,90.1L221.0,90.1L216.7,86.4L215.6,82.3L216.4,79.9L219.6,78.1L220.8,79.0Z"></path>
                <path d="M218.9,93.1L217.8,96.3L216.3,96.8L213.5,95.3L212.3,96.1L210.5,95.3L211.0,94.3L214.4,94.5L215.1,91.4L215.9,92.1L217.0,91.0Z"></path>
                <path d="M224.5,92.4L225.2,93.6L223.4,97.1L220.5,98.3L218.4,96.7L218.9,93.1L219.8,93.9L223.1,91.9Z"></path>
                <path d="M229.6,92.8L230.6,92.3L231.9,93.1L233.2,96.3L232.1,96.8L231.4,98.9Z"></path>
                <path d="M231.4,98.9L232.9,99.3L231.7,102.9L230.3,101.8L228.4,102.9L225.5,102.6L225.2,100.9L224.0,100.5L222.5,97.5L225.7,93.1L227.6,93.9L229.6,92.8L231.3,96.0Z"></path>
                <path d="M229.4,76.4L228.4,79.4L226.1,80.2L225.3,78.1L223.6,77.4L223.4,75.5L224.7,74.8Z"></path>
                <path d="M230.3,72.3L231.3,75.2L229.4,76.4L227.6,74.7L223.4,75.5L224.0,72.4L225.0,71.7L225.9,73.3L226.8,73.3L227.0,71.6L228.0,71.2Z"></path>
                <path d="M231.1,67.8L230.3,72.3L227.0,71.6L225.9,68.5Z"></path>
                <path d="M215.7,80.5L216.7,86.4L213.6,88.3L215.1,91.4L214.4,94.5L208.3,94.2L209.0,91.1L207.4,90.7L206.7,88.6L206.7,84.8L207.6,83.9L207.9,80.7L209.0,81.0L209.8,80.0L209.5,77.9L211.0,77.8L212.2,80.0L213.9,79.0Z"></path>
                <path d="M225.2,101.7L225.5,102.6L228.4,102.9L230.3,101.8L231.7,102.9L231.1,106.6L229.0,107.1L229.0,108.2L225.5,108.1Z"></path>
                <path d="M229.2,121.6L227.5,122.4L226.1,121.6L226.3,120.7Z"></path>
                <path d="M225.5,108.1L229.0,108.2L229.0,107.1L229.6,107.6L229.0,109.3L226.4,109.6L227.1,110.8L225.1,110.5L226.7,116.3L225.7,115.7L225.7,119.1L225.0,119.1L222.4,111.9L223.4,109.2Z"></path>
                <path d="M249.7,117.4L247.5,116.9L243.9,118.4L240.8,118.2L240.2,120.4L240.2,118.6L238.6,118.2L237.8,119.5L236.1,119.8L234.0,118.5L233.0,119.7L230.7,118.5L229.1,112.3L230.3,110.2L232.0,110.1L232.5,108.4L234.6,108.7L237.2,106.6L239.1,106.6L242.6,109.0L247.4,107.6L249.8,111.7L249.0,112.4Z"></path>
                <path d="M229.0,107.1L231.1,106.6L232.2,108.2L229.3,110.8Z"></path>
                <path d="M223.4,109.2L222.4,111.9L221.6,110.6L221.9,105.1Z"></path>
                <path d="M218.4,96.7L220.9,98.0L221.5,99.5L221.1,100.3L217.7,99.5L217.5,100.4L220.5,105.6L217.8,103.3L216.6,99.8L215.8,99.5L215.5,100.4L215.2,99.7L215.2,98.9L217.0,99.0Z"></path>
                <path d="M210.7,94.4L210.5,95.3L211.6,95.8L211.0,97.1L208.1,98.3L207.2,96.8L206.7,97.2L207.5,94.4Z"></path>
                <path d="M206.8,87.1L206.3,89.9L202.8,86.3L205.5,85.6Z"></path>
                <path d="M207.7,81.2L206.8,87.1L205.5,85.6L203.7,85.9L205.2,82.0Z"></path>
                <path d="M190.0,106.9L190.8,106.0L192.9,108.0L191.3,118.1L190.1,118.1L189.4,113.9Z"></path>
                <path d="M191.7,117.6L191.7,111.9L192.9,108.0L190.8,106.0L190.0,106.9L189.6,104.4L191.1,102.8L197.9,103.5L200.4,105.4L203.3,105.6L202.3,108.4L200.9,108.9L199.7,112.6L200.1,113.9L197.6,118.5L195.1,118.5L194.0,120.1Z"></path>
                <path d="M193.1,80.3L192.5,83.9L190.5,85.2L188.9,84.8L189.8,82.5L189.2,80.3L191.6,77.5L191.6,79.9Z"></path>
                <path d="M384.2,246.8L385.3,249.8L382.4,245.4L382.7,244.7Z"></path>
                <path d="M396.5,289.0L395.6,291.8L394.7,292.6L394.1,291.7L394.7,289.9L393.1,287.8L394.1,283.1L392.2,276.6L393.7,278.4L394.8,282.7L394.8,281.2L396.4,284.2L398.4,283.8Z"></path>
                <path d="M388.5,296.8L392.0,290.0L392.5,291.8L393.3,290.9L393.6,291.9L391.9,296.4L392.3,297.5L390.5,298.3L389.6,302.0L388.1,303.6L385.2,302.7L385.0,301.9Z"></path>
                <path d="M364.1,290.7L364.8,290.8L364.3,296.0L364.0,295.4L363.2,297.0L362.3,296.8L360.8,290.5Z"></path>
                <path d="M340.2,271.6L338.0,273.2L337.4,275.3L333.2,275.5L331.1,277.9L329.6,277.8L327.8,276.0L328.5,270.3L325.9,258.0L326.0,256.9L326.9,258.4L326.0,254.2L326.8,248.3L326.9,250.0L329.7,246.0L334.3,243.7L336.7,236.5L337.1,238.4L337.6,237.9L337.2,236.9L339.7,231.6L341.2,230.7L342.6,233.0L344.0,233.3L345.1,227.9L347.3,226.9L346.5,225.1L347.1,224.7L350.3,227.2L351.7,226.3L352.2,227.4L350.6,233.3L355.8,239.4L357.0,236.4L358.4,223.7L359.9,232.3L360.6,231.5L361.5,233.3L362.7,242.1L365.4,245.3L366.3,249.7L367.5,249.8L370.2,257.9L370.1,268.7L366.7,283.2L362.6,286.7L361.0,285.4L361.1,284.2L359.6,286.2L356.3,284.5L355.1,280.3L353.5,279.1L353.6,276.4L352.0,278.4L353.1,273.1L351.1,277.5L349.2,272.5L345.9,270.0Z"></path>
                <path d="M290.9,183.3L290.7,185.6L289.3,186.7L289.1,178.2Z"></path>
                <path d="M321.6,159.6L320.7,158.9L320.7,157.0L323.1,155.4Z"></path>
                <path d="M289.2,105.9L289.9,104.0L288.9,100.2L291.6,98.8L292.4,94.8L294.6,95.6L295.3,92.3L297.5,90.4L297.8,92.0L301.1,95.8L301.1,99.4L305.9,101.7L307.1,105.1L312.1,105.2L316.6,107.6L321.4,105.5L324.3,102.8L324.3,99.8L326.1,100.4L330.5,96.3L333.0,96.2L331.2,93.2L328.6,93.9L328.3,93.0L329.6,89.1L331.0,90.0L332.5,88.6L334.2,84.5L333.5,82.8L335.8,81.3L339.9,82.7L341.8,89.4L343.8,90.1L345.5,93.8L350.0,92.3L347.9,99.7L346.5,99.3L345.6,100.1L345.2,105.8L344.4,104.5L342.3,106.7L342.5,107.9L341.0,107.1L338.1,111.3L334.5,113.6L335.7,110.2L335.2,109.0L330.6,113.9L333.0,117.4L334.2,115.8L336.0,116.8L336.1,117.9L334.6,118.6L332.4,122.4L333.6,123.6L335.5,129.6L334.7,131.8L335.7,133.7L335.2,137.3L331.8,145.4L328.8,149.4L326.8,150.6L326.5,149.9L323.1,152.4L322.7,154.8L322.1,154.9L322.1,152.5L318.9,151.5L318.6,149.3L317.0,148.1L312.9,150.4L313.1,152.9L312.4,151.4L311.6,152.1L310.3,150.8L309.6,146.5L308.5,146.9L309.6,138.9L308.8,137.0L306.9,136.9L306.8,134.5L306.0,135.5L305.1,134.9L302.8,138.0L300.0,137.1L298.7,139.3L298.6,137.6L295.4,137.3L287.5,130.0L287.7,123.7L286.5,121.1L284.7,120.2L281.9,112.4L283.1,110.3L285.0,110.2L285.5,108.7Z"></path>
                <path d="M335.3,145.8L334.2,151.2L333.5,147.7L335.0,143.8Z"></path>
                <path d="M211.6,95.8L213.5,95.3L215.3,96.6L215.5,98.7L213.7,99.2L214.0,102.0L216.8,106.8L217.7,106.8L220.4,110.3L220.3,111.5L218.7,110.1L218.9,113.6L217.4,115.8L217.9,113.4L217.1,111.0L212.4,105.9L211.3,102.4L209.9,101.4L208.3,102.9L207.8,101.7L207.6,97.8L208.6,98.2Z"></path>
                <path d="M216.4,115.2L217.2,115.0L216.8,118.6L213.8,116.4L214.0,115.3Z"></path>
                <path d="M209.7,109.1L210.2,108.4L210.9,110.0L210.7,112.9L209.8,113.5Z"></path>
                <path d="M211.0,77.8L209.5,77.9L209.0,74.4L211.8,71.7L211.4,73.6L212.1,74.5Z"></path>
                <path d="M193.1,80.3L191.6,79.9L191.6,77.5Z"></path>
                <path d="M196.6,81.3L196.0,78.6L194.4,77.6L194.4,76.0L193.8,77.1L193.2,73.8L194.4,69.7L196.7,69.7L195.5,72.1L197.8,71.8L196.5,75.6L197.7,75.8L200.5,82.4L201.9,82.8L201.6,86.0L200.6,87.2L196.7,87.3L194.2,89.0L193.6,88.5L196.2,85.7L194.1,84.5L195.3,83.8Z"></path>
                <path d="M183.9,52.3L183.6,53.8L184.9,55.3L183.4,57.0L179.3,58.9L174.7,57.9L175.8,56.9L173.4,55.8L175.3,54.7L173.0,54.2L173.7,52.7L175.4,52.4L177.1,53.9Z"></path>
                <path d="M251.6,107.0L253.1,108.6L254.0,107.1L256.0,110.5L255.1,110.7L254.0,115.0L253.4,112.0L251.7,113.8L250.7,111.3L250.0,108.3L251.7,108.7Z"></path>
                <path d="M244.4,103.5L250.5,105.6L251.7,108.7L246.2,107.7L246.1,105.2Z"></path>
                <path d="M334.3,171.8L333.7,170.1L335.0,171.0Z"></path>
                <path d="M336.2,177.8L336.6,175.8L337.2,175.7L337.0,177.2L337.9,175.0L336.7,180.0Z"></path>
                <path d="M340.4,181.3L340.6,184.0L340.2,186.1L339.8,183.8L339.3,184.9L339.3,187.6L338.0,186.3L337.3,182.6L335.7,184.7L335.5,184.0L337.2,180.7L337.6,181.7L339.4,180.0L339.3,178.3Z"></path>
                <path d="M331.7,179.3L330.2,181.4L332.8,174.7Z"></path>
                <path d="M335.9,159.5L335.3,168.2L337.7,169.4L337.9,172.1L336.6,169.9L336.3,170.7L335.6,169.4L334.0,169.2L334.4,167.7L333.2,165.8L334.1,158.9Z"></path>
                <path d="M335.6,174.6L335.4,173.6L336.8,174.3L335.6,176.8Z"></path>
                <path d="M339.4,173.0L339.8,175.5L338.9,174.9L338.7,177.5L338.1,172.1Z"></path>
                <path d="M311.2,185.6L312.4,187.4L313.5,186.2L314.4,187.7L315.8,197.1L315.0,197.3L312.7,193.9Z"></path>
                <path d="M331.0,190.8L328.7,190.4L327.4,196.8L325.4,196.7L322.8,198.3L321.8,195.5L323.5,195.9L323.7,194.0L325.6,193.1L326.9,189.9L327.4,191.1L328.2,190.4L329.7,184.6L332.4,188.0Z"></path>
                <path d="M215.3,96.6L218.0,95.9L218.4,96.7L217.0,99.0L215.2,98.9Z"></path>
                <path d="M231.8,46.5L231.6,48.1L233.3,49.6L232.3,51.2L233.6,53.8L232.8,55.7L233.8,57.3L233.4,58.8L235.0,60.3L231.2,65.5L225.4,67.0L223.7,65.1L223.4,60.9L228.2,55.3L228.1,54.4L226.2,52.5L226.2,49.0L222.9,46.4L223.6,45.8L224.8,47.0L227.5,47.4L229.1,44.8L230.8,44.1Z"></path>
                <path d="M225.1,90.9L224.3,92.6L223.1,91.9L219.8,93.9L218.9,93.1L219.0,91.5L220.6,90.0Z"></path>
                <path d="M216.7,86.4L220.9,90.0L218.8,92.0L217.0,91.0L215.9,92.1L213.9,89.9L213.6,88.3Z"></path>
                <path d="M240.5,167.9L240.9,162.3L242.7,160.0L243.6,164.6L247.9,171.8L247.1,172.1L244.5,167.7L242.8,167.8L242.1,166.8Z"></path>
                <path d="M357.6,112.9L355.8,121.9L352.5,123.1L350.9,125.6L350.1,123.1L345.5,124.7L346.7,126.3L345.2,131.0L343.8,126.0L347.4,121.3L350.8,121.1L351.9,117.1L352.7,118.2L354.9,115.1L355.9,108.5L357.1,108.0Z"></path>
                <path d="M360.7,102.3L361.5,101.4L361.7,103.9L360.1,104.5L359.1,106.7L357.3,105.2L356.7,107.6L355.5,107.6L355.4,105.4L355.9,103.7L357.1,103.6L357.7,98.8Z"></path>
                <path d="M347.1,125.6L348.8,123.6L349.6,124.1L349.1,126.2L348.7,125.5L347.8,127.3Z"></path>
                <path d="M135.4,244.8L135.6,249.1L138.0,249.7L138.4,253.2L139.7,253.4L139.1,259.2L137.2,261.2L134.9,260.3L135.8,255.9L132.4,253.1L130.3,249.4L131.3,243.6L134.3,243.0Z"></path>
                <path d="M257.8,157.8L259.0,163.0L258.0,165.3L250.0,171.8L248.3,171.9L247.3,166.2L248.2,160.9L251.9,161.6L252.2,162.3Z"></path>
                <path d="M238.8,134.8L240.1,135.1L242.2,132.2L241.1,130.0L243.6,128.5L244.9,129.1L249.7,135.2L252.7,135.5L253.8,136.6L257.8,148.9L261.3,149.5L261.1,155.6L254.6,158.6L252.2,162.3L251.9,161.6L248.2,160.9L247.5,163.7L243.5,152.7L242.8,147.4L238.5,137.6Z"></path>
                <path d="M236.4,121.9L238.4,120.7L237.8,122.1Z"></path>
                <path d="M236.4,121.9L237.8,122.3L236.6,123.2Z"></path>
                <path d="M197.6,121.8L198.5,128.3L195.9,129.7L195.9,131.3L194.2,133.3L190.4,135.9L190.2,139.7L187.3,140.3L183.6,152.2L181.1,152.4L184.0,141.7L189.4,133.5L189.1,130.7L190.4,126.1L192.3,124.2L193.4,120.5Z"></path>
                <path d="M241.0,151.1L227.8,151.1L228.0,129.8L232.1,131.4L234.4,129.9L235.5,131.3L235.8,130.5L238.1,130.6L238.8,134.4L238.0,138.2L235.9,133.9L239.7,146.8L239.5,148.7Z"></path>
                <path d="M227.8,151.1L227.8,155.5L226.5,155.6L226.5,156.5L217.6,148.0L215.7,150.0L212.0,145.4L211.5,145.8L210.4,142.0L210.5,132.6L212.8,126.4L216.9,128.3L217.5,130.3L221.2,132.7L223.2,127.3L225.4,127.5L227.7,129.1Z"></path>
                <path d="M253.1,182.2L250.0,188.9L248.5,189.0L246.5,191.3L245.3,190.5L244.0,192.4L240.2,190.1L238.6,185.3L236.6,182.7L237.6,181.4L240.5,167.9L241.8,168.4L242.1,166.8L245.4,168.6L247.1,172.1L246.4,175.4L247.5,175.7L248.5,179.6Z"></path>
                <path d="M247.1,172.1L248.1,172.5L247.5,175.7L246.4,175.4Z"></path>
                <path d="M254.4,174.6L254.4,179.0L253.1,182.2L252.2,182.2L248.5,179.6L247.3,176.5L247.9,174.5L249.0,176.8Z"></path>
                <path d="M237.7,202.1L234.2,202.3L233.1,203.2L232.9,201.3L234.6,195.1L234.3,192.2L237.1,191.6L237.8,190.6L238.9,195.8Z"></path>
                <path d="M233.8,202.5L234.2,205.1L232.3,206.3Z"></path>
                <path d="M220.6,105.2L218.3,102.1L217.7,99.5L221.5,100.3L221.6,103.2Z"></path>
                <path d="M224.9,106.0L225.5,108.1L223.4,109.2L222.9,107.0Z"></path>
                <path d="M220.9,98.0L222.5,97.5L224.0,100.5L225.2,100.9L224.9,106.0L224.0,106.1L223.1,103.8L222.5,104.9L221.4,103.3Z"></path>
                <path d="M222.3,105.4L221.5,106.9L220.5,105.6L221.4,103.3Z"></path>
                <path d="M222.9,107.0L222.3,105.4L223.1,103.8L224.2,105.1Z"></path>
                <path d="M131.5,176.1L132.3,175.9L132.3,177.5L131.4,177.8Z"></path>
                <path d="M234.3,192.2L233.0,189.8L231.1,190.2L226.5,180.8L228.7,176.9L229.7,179.0L232.2,179.1L233.3,177.1L234.8,178.2L236.4,172.8L237.7,179.0L236.6,182.7L239.2,187.8L237.1,191.6Z"></path>
                <!-- WORLD_MAP_PATHS:END -->
            </g>
            <!-- 南极洲冰盖路径：自动生成，请勿手改 -->
            <g id="solar-ice-shapes" fill="#e8f3fa" stroke="#9fc6dd" stroke-width="0.8" stroke-opacity=".4" stroke-linejoin="round">
              <!-- WORLD_MAP_ICE:BEGIN -->
              <path d="M145.9,373.4L148.2,373.0L151.2,374.4L151.9,377.8L143.9,380.1L139.8,379.2L140.0,378.3L143.3,376.9L143.3,400.0L145.9,400.0Z"></path>
              <path d="M126.3,378.3L131.2,378.7L132.7,377.0L133.8,377.9L133.2,380.0L133.2,400.0L126.3,400.0Z"></path>
              <path d="M117.9,358.4L119.9,358.2L120.3,354.5L121.9,353.1L123.9,357.7L123.6,360.4L117.6,360.8Z"></path>
              <path d="M86.3,359.8L92.5,359.9L93.1,361.2Z"></path>
              <path d="M63.8,363.7L64.0,362.9L68.1,363.3L66.4,364.6Z"></path>
              <path d="M58.6,363.2L59.4,362.8L62.2,364.2Z"></path>
              <path d="M18.1,374.7L18.8,373.8L20.8,374.2L23.1,376.7L21.0,377.0L21.0,400.0L18.1,400.0Z"></path>
              <path d="M0.0,388.3L1.0,387.0L3.0,387.7L4.6,386.9L6.2,387.9L11.2,386.4L14.4,387.9L24.4,389.7L27.6,389.1L35.0,390.2L41.0,389.0L41.2,387.9L33.3,387.3L29.3,386.0L30.2,382.3L25.7,380.2L31.0,380.0L32.6,380.7L37.3,378.5L33.9,376.4L27.4,375.7L24.4,373.4L24.0,370.9L25.6,371.8L29.2,371.3L30.1,372.2L31.9,372.0L37.7,370.0L37.6,367.5L39.0,367.1L39.6,367.9L49.8,365.1L67.0,365.5L73.4,363.8L75.2,366.0L76.4,365.4L80.5,367.1L83.5,366.6L88.2,367.3L88.8,366.4L87.5,364.9L86.1,364.7L84.8,361.4L89.8,362.0L93.0,363.6L99.9,362.9L100.9,361.2L105.3,363.3L109.5,364.1L110.8,362.5L115.3,364.4L123.4,362.2L125.4,360.1L123.8,354.9L125.3,348.6L130.0,343.6L135.8,340.6L136.0,341.9L131.1,344.0L130.4,345.5L131.0,347.1L129.2,347.8L127.0,351.0L129.8,353.8L131.3,357.1L132.4,363.8L128.5,367.2L121.6,370.3L114.2,370.5L118.2,373.1L113.4,374.2L113.3,376.0L116.3,378.4L133.7,383.1L135.3,384.9L144.7,381.6L152.4,382.4L154.7,380.8L168.3,378.5L167.0,376.1L160.4,376.6L160.7,373.6L167.9,370.4L175.0,369.1L180.5,366.9L182.6,365.6L182.9,364.7L181.7,364.2L182.8,362.5L186.3,360.9L188.6,358.4L191.8,359.3L192.4,357.6L195.2,358.8L199.3,358.3L199.7,359.2L208.6,355.3L210.6,355.6L212.0,357.4L214.9,355.5L216.8,356.5L221.4,355.3L223.8,355.7L225.1,357.1L230.1,356.6L235.5,354.8L237.6,352.2L242.9,355.1L246.6,352.4L252.7,350.5L260.6,346.3L262.6,346.6L265.3,349.5L268.3,351.0L271.2,349.8L276.5,351.0L277.4,353.8L275.3,356.2L275.5,357.1L276.7,357.1L275.5,359.7L277.6,360.6L278.9,360.2L282.1,355.3L286.3,354.4L287.9,351.8L292.0,349.4L296.4,349.2L297.8,347.1L299.6,349.2L306.4,349.7L310.8,349.4L314.3,345.7L318.0,348.7L322.5,348.2L326.2,346.4L328.4,348.2L333.1,349.5L336.9,347.7L343.1,348.4L349.7,347.1L350.1,345.1L352.7,348.8L361.7,348.7L362.9,350.9L365.4,352.0L369.4,353.1L371.4,352.4L376.9,354.7L379.5,356.8L385.9,357.4L390.2,359.3L388.1,363.7L384.5,365.3L381.7,369.4L381.7,371.3L383.0,373.7L385.1,374.0L385.6,375.0L379.7,375.9L377.5,379.9L381.9,383.1L387.7,385.2L388.2,386.3L400.0,388.3L400.0,400.0L0.0,400.0Z"></path>
                <!-- WORLD_MAP_ICE:END -->
            </g>
            <symbol id="solar-clouds" viewBox="0 0 400 400" preserveAspectRatio="none">
              <!-- 云层：按纬度带分布的云系（赤道多雨带、中纬度风暴带），高斯模糊让边缘柔和 -->
              <defs>
                <filter id="solar-cloud-blur" x="-30%" y="-60%" width="160%" height="220%">
                  <feGaussianBlur stdDeviation="4.5"></feGaussianBlur>
                </filter>
              </defs>
              <g filter="url(#solar-cloud-blur)" fill="#ffffff">
                <!-- 赤道多雨带 -->
                <ellipse cx="60" cy="200" rx="50" ry="7" opacity=".16" transform="rotate(-3 60 200)"></ellipse>
                <ellipse cx="150" cy="206" rx="58" ry="8" opacity=".15" transform="rotate(3 150 206)"></ellipse>
                <ellipse cx="255" cy="198" rx="55" ry="7" opacity=".17" transform="rotate(-2 255 198)"></ellipse>
                <ellipse cx="345" cy="204" rx="48" ry="7" opacity=".14" transform="rotate(2 345 204)"></ellipse>
                <!-- 北半球中纬度云带 -->
                <ellipse cx="45" cy="108" rx="40" ry="6" opacity=".12" transform="rotate(-6 45 108)"></ellipse>
                <ellipse cx="150" cy="120" rx="46" ry="6" opacity=".11" transform="rotate(5 150 120)"></ellipse>
                <ellipse cx="300" cy="100" rx="42" ry="6" opacity=".12" transform="rotate(-5 300 100)"></ellipse>
                <ellipse cx="205" cy="150" rx="24" ry="6" opacity=".1" transform="rotate(-10 205 150)"></ellipse>
                <!-- 南半球中纬度云带 -->
                <ellipse cx="100" cy="282" rx="48" ry="7" opacity=".13" transform="rotate(5 100 282)"></ellipse>
                <ellipse cx="220" cy="290" rx="52" ry="7" opacity=".14" transform="rotate(-4 220 290)"></ellipse>
                <ellipse cx="340" cy="276" rx="44" ry="6" opacity=".12" transform="rotate(4 340 276)"></ellipse>
                <!-- 高纬度薄云 -->
                <ellipse cx="120" cy="60" rx="36" ry="5" opacity=".1" transform="rotate(-8 120 60)"></ellipse>
                <ellipse cx="280" cy="330" rx="40" ry="5" opacity=".1" transform="rotate(6 280 330)"></ellipse>
                <ellipse cx="60" cy="330" rx="34" ry="5" opacity=".09" transform="rotate(8 60 330)"></ellipse>
                <ellipse cx="30" cy="160" rx="20" ry="5" opacity=".09" transform="rotate(8 30 160)"></ellipse>
              </g>
            </symbol>
            <!-- 月面贴图：按朝向地球的月面重绘——月海（风暴洋、雨海、静海、危海、丰富海、云海、湿海）、
                 带边缘的环形山（柏拉图、哥白尼、开普勒、阿里斯塔克、第谷）与第谷辐射纹 -->
            <radialGradient id="solar-lunar" cx="0.65" cy="0.3" r="0.95">
              <stop offset="0" stop-color="#fbfaf2"></stop>
              <stop offset="0.5" stop-color="#e6e5db"></stop>
              <stop offset="0.8" stop-color="#cbcac0"></stop>
              <stop offset="1" stop-color="#b2b1a7"></stop>
            </radialGradient>
            <symbol id="solar-moon-surface" viewBox="0 0 400 400" preserveAspectRatio="none">
              <circle cx="200" cy="200" r="200" fill="url(#solar-lunar)"></circle>
              <!-- 月海 -->
              <g fill="#979a99">
                <path opacity=".5" d="M88 160 C80 120 110 92 150 88 C190 84 215 100 218 128 C222 156 205 190 170 198 C135 206 96 195 88 160 Z"></path>
                <path opacity=".48" d="M228 86 C252 76 282 82 294 102 C306 122 298 146 276 152 C252 158 226 146 220 124 C216 108 218 92 228 86 Z"></path>
                <path opacity=".45" d="M250 148 C272 142 298 150 306 168 C314 186 304 202 284 206 C262 210 244 198 242 180 C240 164 242 152 250 148 Z"></path>
                <ellipse opacity=".5" cx="322" cy="128" rx="22" ry="26"></ellipse>
                <path opacity=".42" d="M180 232 C202 226 226 234 232 252 C238 270 228 286 206 290 C184 294 164 284 162 264 C160 248 166 236 180 232 Z"></path>
                <ellipse opacity=".45" cx="128" cy="258" rx="24" ry="26"></ellipse>
                <ellipse opacity=".4" cx="288" cy="220" rx="18" ry="20"></ellipse>
                <ellipse opacity=".35" cx="210" cy="170" rx="16" ry="14"></ellipse>
              </g>
              <!-- 高地高光 -->
              <g fill="#ffffff" opacity=".2">
                <ellipse cx="90" cy="90" rx="30" ry="18"></ellipse>
                <ellipse cx="330" cy="230" rx="26" ry="20"></ellipse>
                <ellipse cx="230" cy="60" rx="24" ry="12"></ellipse>
                <ellipse cx="120" cy="330" rx="28" ry="14"></ellipse>
              </g>
              <!-- 第谷辐射纹 -->
              <g stroke="#ffffff" stroke-width="2.5" opacity=".13" stroke-linecap="round">
                <line x1="172" y1="312" x2="90" y2="270"></line>
                <line x1="172" y1="312" x2="112" y2="362"></line>
                <line x1="172" y1="312" x2="238" y2="372"></line>
                <line x1="172" y1="312" x2="262" y2="330"></line>
                <line x1="172" y1="312" x2="148" y2="248"></line>
                <line x1="172" y1="312" x2="228" y2="252"></line>
                <line x1="172" y1="312" x2="64" y2="330"></line>
                <line x1="172" y1="312" x2="298" y2="378"></line>
              </g>
              <!-- 环形山 -->
              <g>
                <circle cx="190" cy="108" r="10" fill="#8e9089" opacity=".7"></circle>
                <circle cx="165" cy="205" r="11" fill="#d6d5cb" stroke="#f7f6ec" stroke-width="2"></circle>
                <circle cx="125" cy="218" r="6" fill="#c9c8be" stroke="#e9e8de" stroke-width="1.5"></circle>
                <circle cx="105" cy="150" r="7" fill="#f2f1e7"></circle>
                <circle cx="172" cy="312" r="13" fill="#d0cfc5" stroke="#f2f1e7" stroke-width="2"></circle>
                <g fill="#b7b6ac" opacity=".55" stroke="#e3e2d8" stroke-width="1">
                  <circle cx="250" cy="250" r="4"></circle>
                  <circle cx="215" cy="168" r="3"></circle>
                  <circle cx="145" cy="140" r="4"></circle>
                  <circle cx="300" cy="190" r="3"></circle>
                  <circle cx="105" cy="255" r="4"></circle>
                  <circle cx="220" cy="300" r="5"></circle>
                  <circle cx="275" cy="105" r="3"></circle>
                  <circle cx="330" cy="300" r="4"></circle>
                </g>
              </g>
            </symbol>
          </defs>
        </svg>

        <div class="solar-sky" aria-hidden="true">
          <div class="solar-stars">${starMarkup()}</div>
          <div class="solar-nebula solar-nebula-a"></div>
          <div class="solar-nebula solar-nebula-b"></div>
        </div>

        <header class="solar-topbar">
          <button type="button" class="solar-back">返回</button>
          <button type="button" class="solar-speed" aria-label="动画速度 1 倍，点击切换">1×</button>
          <button type="button" class="solar-pause" aria-label="暂停画面">
            <svg class="solar-pause-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <g class="solar-icon-pause">
                <rect x="7.2" y="5" width="3.6" height="14" rx="1.8"></rect>
                <rect x="13.2" y="5" width="3.6" height="14" rx="1.8"></rect>
              </g>
              <path class="solar-icon-play" d="M8.5 5.8 18.5 12 8.5 18.2 Z"></path>
            </svg>
          </button>
          <button type="button" class="solar-replay" aria-label="再听一遍">🔊</button>
        </header>

        <div class="solar-main">
          <div class="solar-viewport">
            <div class="solar-world">
              <section class="solar-scene solar-scene-spin is-active" data-level="spin" aria-label="地球自转">
                <button type="button" class="solar-hit solar-sun solar-sun-spin" data-speak="sun" aria-label="太阳"></button>
                ${earthMarkup("solar-earth-big")}
              </section>

              <section class="solar-scene solar-scene-moon" data-level="moon" aria-label="月亮绕着地球转">
                <button type="button" class="solar-hit solar-sun solar-sun-far" data-speak="sun" aria-label="太阳"></button>
                <div class="solar-orbit-plane solar-plane-moon">
                  <div class="solar-orbit-ring"></div>
                  <div class="solar-moon-orbit solar-moon-orbit-mid">
                    ${moonMarkup("solar-moon-mid")}
                  </div>
                </div>
                ${earthMarkup("solar-earth-mid")}
              </section>

              <section class="solar-scene solar-scene-orbit" data-level="orbit" aria-label="地球绕着太阳转">
                <button type="button" class="solar-hit solar-sun solar-sun-center" data-speak="sun" aria-label="太阳"></button>
                <div class="solar-orbit-plane solar-plane-year">
                  <div class="solar-orbit-ring solar-ring-year"></div>
                  <div class="solar-month-dots" aria-hidden="true"></div>
                  <div class="solar-year-orbit">
                    <div class="solar-earth-system">
                      <div class="solar-orbit-ring solar-ring-mini" aria-hidden="true"></div>
                      <div class="solar-moon-orbit solar-moon-orbit-mini">
                        ${moonMarkup("solar-moon-mini")}
                      </div>
                      ${earthMarkup("solar-earth-mini")}
                    </div>
                  </div>
                </div>
              </section>

              <div class="solar-callout" aria-hidden="true">
                <i class="solar-callout-line"></i>
                <span class="solar-callout-chip"></span>
                <i class="solar-callout-dot"></i>
              </div>
            </div>
          </div>

          <aside class="solar-panel">
            <div class="solar-levels" role="group" aria-label="选择观察内容">
              <button type="button" data-level="spin" class="is-active" aria-pressed="true">
                <span class="solar-level-ico" aria-hidden="true">🌍</span><span>自转 · 一天</span>
              </button>
              <button type="button" data-level="moon" aria-pressed="false">
                <span class="solar-level-ico" aria-hidden="true">🌙</span><span>月亮 · 一月</span>
              </button>
              <button type="button" data-level="orbit" aria-pressed="false">
                <span class="solar-level-ico" aria-hidden="true">☀️</span><span>公转 · 一年</span>
              </button>
            </div>
            <div class="solar-caption" aria-live="polite">
              <p class="solar-caption-title"></p>
              <p class="solar-caption-text"></p>
            </div>
            <p class="solar-hint">点一点太阳、地球和月亮，听听它们说什么</p>
          </aside>
        </div>
      </div>`;

    root = container.firstElementChild;
    stage = root;
    // 三颗太阳共用的光芒与笑脸
    root.querySelectorAll(".solar-sun").forEach((sun) => {
      sun.insertAdjacentHTML("afterbegin", sunArt());
    });
    viewport = root.querySelector(".solar-viewport");
    world = root.querySelector(".solar-world");
    captionTitle = root.querySelector(".solar-caption-title");
    captionText = root.querySelector(".solar-caption-text");
    levelBtns = Array.from(root.querySelectorAll(".solar-levels button"));
    scenes = {};
    root.querySelectorAll(".solar-scene").forEach((scene) => {
      scenes[scene.dataset.level] = scene;
    });
    moonMidEl = root.querySelector(".solar-moon-mid");
    earthSystemEl = root.querySelector(".solar-earth-system");
    earthMiniEl = root.querySelector(".solar-earth-mini");
    moonMiniEl = root.querySelector(".solar-moon-mini");
    calloutEl = root.querySelector(".solar-callout");
    calloutChip = root.querySelector(".solar-callout-chip");
    calloutLine = root.querySelector(".solar-callout-line");
    calloutDot = root.querySelector(".solar-callout-dot");

    root.querySelector(".solar-back").addEventListener("click", () => {
      if (host && typeof host.back === "function") host.back();
    });
    root.querySelector(".solar-replay").addEventListener("click", () => playLevel());
    const speedBtn = root.querySelector(".solar-speed");
    const pauseBtn = root.querySelector(".solar-pause");
    // 减少动态模式下动画本来就静止，隐藏速度与暂停按钮
    if (REDUCE_MOTION) {
      speedBtn.hidden = true;
      pauseBtn.hidden = true;
    }
    // 速度循环切换：1× → 2× → 4× → ½× → ¼× → 1×；轨道运算与 CSS 动画同用 --anim-speed，保持同步
    speedBtn.addEventListener("click", () => {
      const next =
        ANIM_SPEEDS[(ANIM_SPEEDS.indexOf(animSpeed) + 1) % ANIM_SPEEDS.length];
      animSpeed = next;
      if (stage) stage.style.setProperty("--anim-speed", String(next));
      speedBtn.textContent = SPEED_LABELS[next];
      speedBtn.setAttribute("aria-label", `动画速度 ${next} 倍，点击切换`);
    });
    pauseBtn.addEventListener("click", () => {
      userPaused = !userPaused;
      applyPause();
      // 图标用自绘 SVG 切换（暂停两根竖条 / 继续三角），不再依赖平台 emoji 字形
      pauseBtn.classList.toggle("is-play", userPaused);
      pauseBtn.setAttribute("aria-label", userPaused ? "继续播放" : "暂停画面");
    });
    levelBtns.forEach((btn) => {
      btn.addEventListener("click", () => setLevel(btn.dataset.level));
    });
    // 所有星球都是按钮，统一代理点击：播报介绍 + 弹出名称标注
    root.addEventListener("click", (e) => {
      const hit = e.target.closest("[data-speak]");
      if (hit) {
        const key = hit.dataset.speak;
        speakKey(key);
        showCallout(hit);
        // 底部说明区临时显示该星球的讲解文字，与语音对应；切换镜头或点 🔊 时恢复知识点
        if (captionText && SPEAK_TEXT[key]) {
          captionText.textContent = SPEAK_TEXT[key];
        }
      }
    });

    buildMonthDots();
    updateLevelUi("spin");
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("resize", fitWorld);
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(fitWorld);
      observer.observe(viewport);
    }
    fitWorld();
    requestAnimationFrame(fitWorld);

    simTime = 0;
    updateOrbits();
    startOrbitLoop();

    preloadResources().then(() => {
      // 恢复预览（deferAudio）时先不出声，等用户点「欢迎回来」再 activate
      if (!host.deferAudio) playWelcome();
    });
  }

  // 预加载音频 + 月面图片：复用宿主传入的全局进度框；失败也计入完成，不会卡住
  function preloadResources() {
    if (audioPrimed) return Promise.resolve();
    audioPrimed = true;
    const urls = [...audioSet].map(clipUrl).filter(Boolean);
    // 欢迎语（通用 + 当前小朋友专属）
    if (typeof Speaker !== "undefined") {
      if (typeof Speaker.solarWelcomeFile === "function") {
        const welcome = Speaker.solarWelcomeFile(host.name || "");
        if (welcome) urls.push(welcome);
      }
      if (typeof Speaker.welcomeBackFile === "function") {
        const back = Speaker.welcomeBackFile(host.name || "");
        if (back) urls.push(back);
      }
    }
    // 月面真实照片贴图
    urls.push(moonPhotoUrl());
    if (!urls.length || typeof Resource === "undefined") return Promise.resolve();
    const hasLoading =
      typeof host.showLoading === "function" &&
      typeof host.hideLoading === "function" &&
      typeof host.updateLoading === "function";
    if (hasLoading) host.showLoading("准备天体…");
    return Resource.preload(urls, hasLoading ? host.updateLoading : undefined).then(
      () => {
        if (hasLoading) host.hideLoading();
      },
      () => {
        if (hasLoading) host.hideLoading();
      }
    );
  }

  function unmount() {
    // 若用户在资源加载过程中返回，确保进度框被收起
    if (host && typeof host.hideLoading === "function") host.hideLoading();
    // 移除宿主深色底，方便下次进入时先显示奶油色加载页
    if (root && root.parentElement) root.parentElement.classList.remove("solar-host");
    clearTransition();
    stopOrbitLoop();
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("resize", fitWorld);
    userPaused = false;
    animSpeed = 1;
    if (stage) stage.style.removeProperty("--anim-speed");
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    entryActivated = false;
    audioPrimed = false;
    audioSet = new Set();
    root = null;
    host = null;
    stage = null;
    viewport = null;
    world = null;
    scenes = {};
    levelBtns = [];
    captionTitle = null;
    captionText = null;
    moonMidEl = null;
    earthSystemEl = null;
    earthMiniEl = null;
    moonMiniEl = null;
    if (calloutTimer) {
      clearTimeout(calloutTimer);
      calloutTimer = 0;
    }
    calloutTarget = null;
    calloutEl = null;
    calloutChip = null;
    calloutLine = null;
    calloutDot = null;
    if (typeof Speaker !== "undefined") Speaker.stop();
  }

  (window.ActivityModules = window.ActivityModules || {}).solar = {
    mount,
    unmount,
    // 恢复预览后由「欢迎回来」的点击触发，播放进入问候
    activate: playWelcome,
  };
})();
