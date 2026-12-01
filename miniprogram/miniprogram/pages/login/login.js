const api = require('../../utils/api');
const auth = require('../../utils/auth');

Page({
  data: {
    mode: 'login', // login | register
    username: '',
    password: '',
    password2: '',
    submitting: false,
    error: '',
  },

  onLoad() {
    // 已有会话直接进首页
    if (auth.getToken()) {
      wx.switchTab({ url: '/pages/home/home' });
    }
  },

  onInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value, error: '' });
  },

  switchMode() {
    this.setData({ mode: this.data.mode === 'login' ? 'register' : 'login', error: '' });
  },

  async submit() {
    const { mode, username, password, password2 } = this.data;
    if (this.data.submitting) return;
    if (!username.trim()) return this.setData({ error: '请填用户名' });
    if (!password) return this.setData({ error: '请填密码' });
    if (mode === 'register' && password !== password2) {
      return this.setData({ error: '两次密码不一致' });
    }
    this.setData({ submitting: true, error: '' });
    try {
      const path = mode === 'register' ? '/api/register' : '/api/login';
      const data = mode === 'register'
        ? { username: username.trim(), password, avatar: '🐾' }
        : { username: username.trim(), password };
      const res = await api.post(path, data);
      auth.setSession(res.token, res.expiresAt, res.user);
      const app = getApp();
      if (app && app.setUser) app.setUser(res.user);
      wx.switchTab({ url: '/pages/home/home' });
    } catch (e) {
      this.setData({ error: e.message || '操作失败' });
    } finally {
      this.setData({ submitting: false });
    }
  },
});
