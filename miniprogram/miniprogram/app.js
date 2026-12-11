// 荔程碑小程序 · 全局入口
const auth = require('./utils/auth');
const { BASE_URL } = require('./config');

App({
  globalData: {
    user: null,
    baseUrl: BASE_URL,
  },
  onLaunch() {
    // 恢复本地会话；无效则留在登录页由页面逻辑处理
    const user = auth.getUser();
    if (user) this.globalData.user = user;
  },
  setUser(user) {
    this.globalData.user = user || null;
    if (user) auth.setUser(user);
    else auth.clearUser();
  },
});
