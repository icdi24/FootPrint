const api = require('../../utils/api');

Page({
  data: {
    tab: 'submit', // submit | pending
    goalId: 0,
    goal: null,
    loading: true,
    // 提交验收
    selfStatement: '',
    evidenceText: '',
    submitting: false,
    // 待我验收
    pendings: [],
  },

  onLoad(options) {
    if (options.goalId) {
      this.setData({ goalId: Number(options.goalId) || 0, tab: 'submit' });
    }
    this.load();
  },

  onShow() { this.load(); },

  async load() {
    try {
      const tasks = [];
      if (this.data.goalId) tasks.push(api.get(`/api/goals/${this.data.goalId}`));
      tasks.push(api.get('/api/verifications/pending'));
      const [goalRes, pendingRes] = await Promise.all(tasks);
      this.setData({
        loading: false,
        goal: goalRes ? goalRes.goal : this.data.goal,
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

  async submit() {
    if (this.data.submitting) return;
    if (!this.data.selfStatement.trim()) {
      return wx.showToast({ title: '写一句完成情况吧', icon: 'none' });
    }
    this.setData({ submitting: true });
    try {
      await api.post(`/api/goals/${this.data.goalId}/submit`, {
        self_statement: this.data.selfStatement,
        evidence_text: this.data.evidenceText,
      });
      wx.showToast({ title: '已提交，等对方验收', icon: 'success' });
      setTimeout(() => wx.navigateBack(), 800);
    } catch (e) {
      wx.showToast({ title: e.message || '提交失败', icon: 'none' });
    } finally {
      this.setData({ submitting: false });
    }
  },

  openVerify(e) {
    const id = e.currentTarget.dataset.id;
    const v = this.data.pendings.find((x) => x.id === id);
    if (!v) return;
    wx.showModal({
      title: `${v.goal_emoji} ${v.goal_title}`,
      content: `提交人：${v.submitter_username}\n总分：${v.total_points || 0} 分\n\n${v.self_statement || '（无自述）'}${v.evidence_text ? '\n证据：' + v.evidence_text : ''}`,
      confirmText: '通过',
      cancelText: '驳回',
      success: (m) => {
        if (m.confirm) this.decide(id, 'approve', '');
        else if (m.cancel) this.askReject(id);
      },
    });
  },

  askReject(id) {
    wx.showModal({
      title: '驳回理由',
      editable: true,
      placeholderText: '写清为什么不过（1–200 字）',
      success: (m) => {
        if (m.confirm && m.content) this.decide(id, 'reject', m.content);
      },
    });
  },

  async decide(id, action, reason) {
    try {
      const res = await api.post(`/api/verifications/${id}/${action}`, action === 'reject' ? { reason } : {});
      wx.showToast({ title: action === 'approve' ? '已通过' : '已驳回', icon: 'success' });
      this.load();
    } catch (e) {
      wx.showToast({ title: e.message || '操作失败', icon: 'none' });
    }
  },
});
