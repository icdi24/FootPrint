const api = require('../../utils/api');

Page({
  data: {
    tab: 'pending', // pending | reminders
    loading: true,
    busy: false,
    error: '',
    verifications: [],
    pairRequest: null,
    pendingCount: 0,
    rejectModal: null,
  },

  onShow() { this.load(); },

  switchTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab });
  },

  async load() {
    this.setData({ loading: true, error: '' });
    try {
      const [pending, status, home] = await Promise.all([
        api.get('/api/verifications/pending'),
        api.get('/api/pair/status'),
        api.get('/api/home'),
      ]);
      this.setData({
        loading: false,
        verifications: pending.verifications || [],
        pairRequest: (status && !status.paired && status.pendingRequest) ? status.pendingRequest : null,
        pendingCount: home.pendingCount || 0,
      });
    } catch (e) {
      this.setData({ loading: false, error: e.message || '加载失败' });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  async approveVerify(e) {
    if (this.data.busy) return;
    const id = Number(e.currentTarget.dataset.id);
    this.setData({ busy: true, error: '' });
    try {
      await api.post(`/api/verifications/${id}/approve`, {});
      wx.showToast({ title: '已通过验收', icon: 'success' });
      await this.load();
    } catch (err) {
      this.setData({ error: err.message || '操作失败' });
    } finally {
      this.setData({ busy: false });
    }
  },

  openReject(e) {
    const { id, title } = e.currentTarget.dataset;
    this.setData({ rejectModal: { id: Number(id), title: title || '', reason: '' }, error: '' });
  },
  onRejectReason(e) { this.setData({ 'rejectModal.reason': e.detail.value }); },
  closeReject() { if (!this.data.busy) this.setData({ rejectModal: null }); },
  noop() {},

  async submitReject() {
    const m = this.data.rejectModal;
    if (!m || this.data.busy) return;
    const reason = (m.reason || '').trim();
    if (!reason) return this.setData({ error: '请填写驳回理由' });
    this.setData({ busy: true, error: '' });
    try {
      await api.post(`/api/verifications/${m.id}/reject`, { reason });
      this.setData({ rejectModal: null });
      wx.showToast({ title: '已驳回', icon: 'none' });
      await this.load();
    } catch (err) {
      this.setData({ error: err.message || '驳回失败' });
    } finally {
      this.setData({ busy: false });
    }
  },

  async handlePair(e) {
    if (this.data.busy || !this.data.pairRequest) return;
    const action = e.currentTarget.dataset.action;
    this.setData({ busy: true, error: '' });
    try {
      await api.post(`/api/pair/request/${this.data.pairRequest.id}/${action}`, {});
      wx.showToast({ title: action === 'approve' ? '配对成功' : '已拒绝', icon: 'success' });
      await this.load();
    } catch (err) {
      this.setData({ error: err.message || '操作失败' });
    } finally {
      this.setData({ busy: false });
    }
  },

  goStage() { wx.navigateTo({ url: '/pages/stage/stage' }); },
  goPartner() { wx.navigateTo({ url: '/pages/partner/partner' }); },
  goHome() { wx.switchTab({ url: '/pages/schedule/schedule' }); },
  goCheckinList() { wx.navigateTo({ url: '/pages/home/home' }); },
});
