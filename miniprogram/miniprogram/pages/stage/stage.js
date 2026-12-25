const api = require('../../utils/api');

function extractImages(v) {
  if (!v) return [];
  const out = [];
  if (Array.isArray(v.evidence_urls)) out.push(...v.evidence_urls);
  if (v.evidence_url) out.push(v.evidence_url);
  if (v.evidence_id && !out.length) out.push('/api/evidence/' + v.evidence_id);
  return out.filter(Boolean);
}

Page({
  data: {
    tab: 'submit', // submit | pending
    goalId: 0,
    goal: null,
    loading: true,
    selfStatement: '',
    evidenceText: '',
    photo: null,
    uploading: false,
    submitting: false,
    pendings: [],
    // 页内验收详情 / 驳回面板
    activeVerify: null,
    activeImages: [],
    rejectMode: false,
    rejectReason: '',
    busy: false,
    error: '',
  },

  onLoad(options = {}) {
    const id = Number(options.goalId);
    const goalId = Number.isInteger(id) && id > 0 ? id : 0;
    this.setData({ goalId, tab: goalId ? 'submit' : 'pending' });
  },

  onShow() { this.load(); },

  async load() {
    try {
      const [goalRes, pendingRes] = await Promise.all([
        this.data.goalId ? api.get(`/api/goals/${this.data.goalId}`) : Promise.resolve(null),
        api.get('/api/verifications/pending'),
      ]);
      this.setData({
        loading: false,
        goal: goalRes ? goalRes.goal : null,
        pendings: pendingRes ? (pendingRes.verifications || []) : [],
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  switchTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab });
  },

  onStatement(e) { this.setData({ selfStatement: e.detail.value }); },
  onEvidence(e) { this.setData({ evidenceText: e.detail.value }); },

  addPhoto() {
    if (this.data.uploading || this.data.submitting || typeof wx.chooseMedia !== 'function') return;
    this.setData({ uploading: true, error: '' });
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album', 'camera'],
      success: (res) => {
        const path = res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath;
        if (!path) { this.setData({ uploading: false }); return; }
        const token = typeof wx.getStorageSync === 'function' ? wx.getStorageSync('fp_token') : '';
        const base = (getApp && getApp()?.globalData?.baseUrl) || '';
        if (!base || typeof wx.uploadFile !== 'function') {
          this.setData({ photo: { id: null, path }, uploading: false });
          return;
        }
        wx.uploadFile({
          url: base + '/api/evidence',
          filePath: path,
          name: 'file',
          header: token ? { Authorization: 'Bearer ' + token } : {},
          success: (up) => {
            try {
              const d = JSON.parse(up.data || '{}');
              if (up.statusCode >= 200 && up.statusCode < 300 && d.id) {
                this.setData({ photo: { id: d.id, path } });
              } else {
                this.setData({ error: d.error || '图片上传失败' });
              }
            } catch (err) { this.setData({ error: '图片上传失败' }); }
          },
          fail: () => this.setData({ error: '图片上传失败' }),
          complete: () => this.setData({ uploading: false }),
        });
      },
      fail: () => this.setData({ uploading: false }),
    });
  },

  removePhoto() { this.setData({ photo: null }); },

  async submit() {
    if (this.data.submitting || this.data.uploading) return;
    if (!this.data.selfStatement.trim()) {
      return wx.showToast({ title: '写一句完成情况吧', icon: 'none' });
    }
    this.setData({ submitting: true, error: '' });
    try {
      const payload = {
        self_statement: this.data.selfStatement,
        evidence_text: this.data.evidenceText,
      };
      if (this.data.photo && this.data.photo.id) payload.evidence_id = this.data.photo.id;
      await api.post(`/api/goals/${this.data.goalId}/submit`, payload);
      wx.showToast({ title: '已提交，等对方验收', icon: 'success' });
      setTimeout(() => wx.navigateBack(), 800);
    } catch (e) {
      this.setData({ error: e.message || '提交失败' });
      wx.showToast({ title: e.message || '提交失败', icon: 'none' });
    } finally {
      this.setData({ submitting: false });
    }
  },

  // 页内验收与驳回面板（替代原生 showModal）
  openVerify(e) {
    const id = Number(e.currentTarget.dataset.id);
    const v = this.data.pendings.find((x) => Number(x.id) === id);
    if (!v) return;
    this.setData({
      activeVerify: v,
      activeImages: extractImages(v),
      rejectMode: false,
      rejectReason: '',
      error: '',
    });
  },

  closeVerify() {
    if (this.data.busy) return;
    this.setData({ activeVerify: null, activeImages: [], rejectMode: false, rejectReason: '', error: '' });
  },

  noop() {},

  previewImg(e) {
    const current = e.currentTarget.dataset.url;
    if (current && typeof wx.previewImage === 'function') {
      wx.previewImage({ current, urls: this.data.activeImages });
    }
  },

  startReject() { this.setData({ rejectMode: true, error: '' }); },
  cancelReject() { this.setData({ rejectMode: false, rejectReason: '', error: '' }); },
  onRejectReason(e) { this.setData({ rejectReason: e.detail.value, error: '' }); },

  async approveActive() {
    const v = this.data.activeVerify;
    if (!v || this.data.busy) return;
    await this.decide(v.id, 'approve', '');
  },

  async submitReject() {
    const v = this.data.activeVerify;
    if (!v || this.data.busy) return;
    const reason = (this.data.rejectReason || '').trim();
    if (!reason) return this.setData({ error: '请写清驳回理由（1–200 字）' });
    await this.decide(v.id, 'reject', reason);
  },

  async decide(id, action, reason) {
    this.setData({ busy: true, error: '' });
    try {
      await api.post(`/api/verifications/${id}/${action}`, action === 'reject' ? { reason } : {});
      this.setData({ activeVerify: null, activeImages: [], rejectMode: false, rejectReason: '' });
      wx.showToast({ title: action === 'approve' ? '已通过' : '已驳回', icon: 'success' });
      this.load();
    } catch (e) {
      this.setData({ error: e.message || '操作失败' });
      wx.showToast({ title: e.message || '操作失败', icon: 'none' });
    } finally {
      this.setData({ busy: false });
    }
  },
});
