// 趣味小课堂：活动注册表
//
// 这里只维护“有哪些小课堂”，具体功能放在 activities/<id>/ 下独立实现。
// 新增一个活动时：
//   1. 在文件末尾 register 一条清单；
//   2. 在 activities/<id>/ 下创建 activity.js / activity.css；
//   3. 把 comingSoon 去掉，由大厅按需加载并挂载。
//
// 注意：项目使用传统脚本（非 ES Module），活动脚本也通过动态 <script> 注入，
// 以兼容 file:// 直接打开的场景。
(function () {
  const items = [];

  const ActivityRegistry = {
    // 登记一个活动；id 重复时忽略，避免重复加载
    register(activity) {
      if (!activity || !activity.id) return;
      if (items.some((item) => item.id === activity.id)) return;
      items.push(activity);
    },

    // 返回全部活动的浅拷贝，供大厅与入口缩略图使用
    list() {
      return items.slice();
    },

    get(id) {
      return items.find((item) => item.id === id) || null;
    },
  };

  window.ActivityRegistry = ActivityRegistry;

  // 认识时钟：入门模式只显示时针，进阶模式加上分针、秒针
  ActivityRegistry.register({
    id: "clock",
    name: "认识时钟",
    icon: "⏰",
    desc: "认一认，读一读",
  });

  // 认识天平：左盘放食物，右盘挑砝码，平衡后填写总重量
  ActivityRegistry.register({
    id: "scale",
    name: "认识天平",
    icon: "⚖️",
    desc: "放砝码，找平衡",
  });

  // 认识天体：三级缩放镜头，观察自转、月亮绕地与地球公转
  ActivityRegistry.register({
    id: "solar",
    name: "我们的家",
    icon: "🌍",
    desc: "认识太阳、地球、月亮",
  });

  // 我的小超市：顾客进店点单，挑商品、算总价
  ActivityRegistry.register({
    id: "market",
    name: "我的小超市",
    icon: "🏪",
    desc: "挑商品，算价钱",
  });
})();
