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
    avatar: '🐱',
    avatars: ['🐱', '🐻', '🐰', '🦊', '🐶', '🐼', '🐨', '🦁'],
  },

  onLoad(options) {
    if (options && options.mode === 'register') this.setData({mode:'register'});
    // 已有会话直接进首页
    if (auth.getToken()) {
      wx.switchTab({ url: '/pages/schedule/schedule' });
    }
  },

  onInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value, error: '' });
  },

  switchMode() {
    this.setData({ mode: this.data.mode === 'login' ? 'register' : 'login', error: '' });
  },
  browse() { if (!this.data.submitting) wx.switchTab({url:'/pages/schedule/schedule'}); },
  chooseAvatar(e) { this.setData({avatar:e.currentTarget.dataset.avatar}); },
  acceptSession(res) {
    auth.setSession(res.token, res.expiresAt, res.user);
    const app = getApp();
    if (app && app.setUser) app.setUser(res.user);
    wx.switchTab({url:'/pages/schedule/schedule'});
  },
  async demo(e) {
    if (this.data.submitting) return;
    const slot = e.currentTarget.dataset.slot;
    if (slot !== 'lizi' && slot !== 'abai') return;
    this.setData({submitting:true,error:''});
    try { this.acceptSession(await api.post('/api/demo-login',{slot})); }
    catch (e) { this.setData({error:e.message || '操作失败'}); }
    finally { this.setData({submitting:false}); }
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
        ? { username: username.trim(), password, avatar: this.data.avatar }
        : { username: username.trim(), password };
      const res = await api.post(path, data);
      this.acceptSession(res);
    } catch (e) {
      this.setData({ error: e.message || '操作失败' });
    } finally {
      this.setData({ submitting: false });
    }
  },
});
