const api = require('./api');
const auth = require('./auth');
const sch = require('./schedule');
const { STATUS_GROUPS, timeAgo } = require('./status-data');

const DRAWER_KEY = 'footprint.partner.drawers';
const DEFAULT_DRAWERS = { today: true, stats: false, plan: false, record: false };

function loadDrawers() {
  try {
    const v = wx.getStorageSync(DRAWER_KEY);
    if (v && typeof v === 'object') return { ...DEFAULT_DRAWERS, ...v };
  } catch (e) {}
  return { ...DEFAULT_DRAWERS };
}

function saveDrawers(state) {
  try { wx.setStorageSync(DRAWER_KEY, state); } catch (e) {}
}

function fmtMin(min) {
  const n = Math.max(0, Math.round(Number(min) || 0));
  if (n < 60) return `${n} 分钟`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return m ? `${h} 时 ${m} 分` : `${h} 小时`;
}

function barPct(val, max) {
  if (!max) return 0;
  return Math.max(4, Math.min(100, Math.round((Number(val) || 0) / max * 100)));
}

function canReject({ partnerToday, pendingVerifications }, kind, id) {
  if (!Number.isSafeInteger(id) || id <= 0) return false;
  if (kind === 'verify') return pendingVerifications.some(v => Number(v.id) === id);
  return kind === 'checkin' && partnerToday.some(c => Number(c.id) === id && c.status === 'credited');
}

module.exports = ({ embedded = false } = {}) => ({
  data: {
    loading: true,
    error: '',
    status: null,
    partnerData: null,
    partnerStatus: null,
    partnerStatusAgo: '',
    myStatus: null,
    drawers: loadDrawers(),
    allExpanded: false,
    compareRows: [],
    usageSummary: null,
    weekBars: [],
    activeGoals: [],
    bigGoals: [],
    sharedProfile: [],
    sharedDiaries: [],
    recentRedemptions: [],
    pendingVerifications: [],
    partnerToday: [],
    drawerCounts: { today: '', stats: '', plan: '', record: '', todayAlert: false },
    joinCode: '',
    busy: false,
    // 页内弹层
    diaryModal: null,
    statusDetail: false,
    statusPicker: false,
    statusGroups: STATUS_GROUPS,
    statusSel: null,
    statusText: '',
    rejectModal: null, // { kind: 'checkin' | 'verify', id, title, reason }
  },

  onShow() {
    this.closed = false;
    if (!auth.getToken()) {
      this.seq = (this.seq || 0) + 1;
      this.setData({ loading: false, status: null, partnerData: null, partnerToday: [], pendingVerifications: [], rejectModal: null, error: '' });
      if (!embedded && !this.redirecting) {
        this.redirecting = true;
        wx.reLaunch({ url: '/pages/login/login', complete: () => { this.redirecting = false; } });
      }
      return;
    }
    const drawers = loadDrawers();
    this.setData({ drawers, allExpanded: Object.values(drawers).every(Boolean) });
    this.load();
  },

  onUnload() {
    this.closed = true;
    this.seq = (this.seq || 0) + 1;
  },

  async load() {
    const token = auth.getToken();
    const seq = (this.seq = (this.seq || 0) + 1);
    if (!token) return this.onShow();
    const current = () => !this.closed && seq === this.seq && token === auth.getToken();
    this.setData({ loading: true, error: '' });
    try {
      const status = await api.get('/api/pair/status');
      if (!current()) return;
      if (!status.paired) {
        this.setData({ loading: false, status, partnerData: null, partnerToday: [], pendingVerifications: [], rejectModal: null });
        return;
      }
      const partnerData = await api.get('/api/partner');
      if (!current()) return;
      // /partner 只返回打卡状态和原分值。缺驳回理由时从双方流水按打卡 ID 补齐。
      const rows = partnerData.partnerToday || [];
      const needReasons = rows.some(c => c.status === 'rejected' && !c.reason);
      const [mineUsage, partnerUsage, rangeUsage, stRes, history] = await Promise.allSettled([
        api.get('/api/usage/today'),
        api.get('/api/usage/partner'),
        api.get('/api/usage/range?days=7'),
        api.get('/api/status'),
        needReasons ? api.get('/api/checkins') : null,
      ]);
      if (!current()) return;

      const myStats = partnerData.myStats || {};
      const pStats = partnerData.partnerStats || {};
      const metrics = [
        { label: '可用余额', mine: Number(myStats.balance) || 0, partner: Number(pStats.balance) || 0, unit: '分' },
        { label: '连续打卡', mine: Number(myStats.currentStreak) || 0, partner: Number(pStats.currentStreak) || 0, unit: '天' },
        { label: '本月积分', mine: Number(myStats.monthPoints) || 0, partner: Number(pStats.monthPoints) || 0, unit: '分' },
      ];
      const compareRows = metrics.map((m) => {
        const max = Math.max(m.mine, m.partner, 1);
        return { ...m, myPct: barPct(m.mine, max), partnerPct: barPct(m.partner, max) };
      });

      const mMin = mineUsage.status === 'fulfilled' ? Number(mineUsage.value?.totalMin || mineUsage.value?.total_min || 0) : null;
      const pMin = partnerUsage.status === 'fulfilled' ? Number(partnerUsage.value?.totalMin || partnerUsage.value?.total_min || 0) : null;
      const usageSummary = (mMin !== null || pMin !== null)
        ? { mineText: mMin !== null ? fmtMin(mMin) : '未上报', partnerText: pMin !== null ? fmtMin(pMin) : '未上报' }
        : null;

      let weekBars = [];
      if (rangeUsage.status === 'fulfilled' && rangeUsage.value) {
        const days = Array.isArray(rangeUsage.value.days) ? rangeUsage.value.days : [];
        const maxDay = Math.max(1, ...days.map((d) => Math.max(Number(d.mineMin || d.mine || 0), Number(d.partnerMin || d.partner || 0))));
        weekBars = days.slice(-7).map((d) => ({
          day: String(d.day || d.date || '').slice(5),
          mineMin: Number(d.mineMin || d.mine || 0),
          partnerMin: Number(d.partnerMin || d.partner || 0),
          myPct: barPct(d.mineMin || d.mine || 0, maxDay),
          partnerPct: barPct(d.partnerMin || d.partner || 0, maxDay),
        }));
      }

      const rawPartner = stRes.status === 'fulfilled' ? stRes.value?.partner : null;
      const partnerStatus = rawPartner && typeof rawPartner === 'object'
        ? ('status' in rawPartner ? (rawPartner.status || null) : (rawPartner.label ? rawPartner : null))
        : null;
      const myStatus = stRes.status === 'fulfilled' ? (stRes.value?.mine || null) : null;

      const activeGoals = (partnerData.partnerGoals || []).filter((g) => g.status === 'active');
      const bigGoals = (partnerData.partnerBigGoals || []).map((b) => ({
        ...b,
        pct: Math.max(0, Math.min(100, Number(b.progress) || 0)),
      }));
      const sharedProfile = partnerData.sharedProfile || [];
      const sharedDiaries = (partnerData.sharedDiaries || []).map((d) => ({
        ...d,
        preview: String(d.content || '').slice(0, 80) + (String(d.content || '').length > 80 ? '…' : ''),
      }));
      const recentRedemptions = (partnerData.partnerRecentRedemptions || []).slice(0, 5).map((r) => ({
        ...r,
        timeText: typeof sch.formatShanghaiTime === 'function' ? sch.formatShanghaiTime(r.applied_at) : r.applied_at,
      }));
      const pendingVerifications = partnerData.pendingVerifications || [];
      const reasons = new Map();
      for (const c of history.value?.checkins || []) {
        if (c.status === 'rejected' && Number(c.user_id) === Number(partnerData.partner?.id)) {
          reasons.set(Number(c.id), c.reason);
        }
      }
      const partnerToday = rows.map(c => c.status === 'rejected' && !c.reason
        ? { ...c, reason: reasons.get(Number(c.id)) || '' } : c);
      const creditedCount = partnerToday.filter(c => c.status === 'credited').length;
      const modal = this.data.rejectModal;
      this.loadedToken = token;

      this.setData({
        loading: false,
        status,
        partnerData,
        partnerStatus,
        partnerStatusAgo: partnerStatus ? timeAgo(partnerStatus.at) : '',
        myStatus,
        compareRows,
        usageSummary,
        weekBars,
        activeGoals,
        bigGoals,
        sharedProfile,
        sharedDiaries,
        recentRedemptions,
        pendingVerifications,
        partnerToday,
        rejectModal: modal && canReject({ partnerToday, pendingVerifications }, modal.kind, modal.id) ? modal : null,
        drawerCounts: {
          today: pendingVerifications.length ? `${pendingVerifications.length} 条待验收` : `${creditedCount} 条打卡`,
          todayAlert: pendingVerifications.length > 0,
          stats: weekBars.length ? `近 ${weekBars.length} 天` : '并排看看',
          plan: `${activeGoals.length + bigGoals.length} 项计划`,
          record: `${sharedDiaries.length + recentRedemptions.length} 条记录`,
        },
      });
    } catch (e) {
      if (!current()) return;
      this.setData({ loading: false, error: e.message || '加载失败' });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  toggleDrawer(e) {
    const key = e.currentTarget.dataset.key;
    if (!key) return;
    const drawers = { ...this.data.drawers, [key]: !this.data.drawers[key] };
    saveDrawers(drawers);
    this.setData({ drawers, allExpanded: Object.values(drawers).every(Boolean) });
  },

  toggleAllDrawers() {
    const next = !this.data.allExpanded;
    const drawers = { today: next, stats: next, plan: next, record: next };
    saveDrawers(drawers);
    this.setData({ drawers, allExpanded: next });
  },

  openChat() {
    const { status, partnerData, loading } = this.data;
    const partnerId = partnerData?.partner?.id;
    if (loading || this.loadedToken !== auth.getToken() || !partnerId ||
        (status?.partner && status.partner.id !== partnerId)) {
      return wx.showToast({ title: '请刷新搭档信息后再试', icon: 'none' });
    }
    const pair = status?.pairId ? '&pairId=' + status.pairId : '';
    wx.navigateTo({ url: '/pages/chat/chat?partnerId=' + partnerId + pair });
  },
  openStage() { wx.navigateTo({ url: '/pages/stage/stage' }); },

  openDiary(e) {
    const date = e.currentTarget.dataset.date;
    const d = this.data.sharedDiaries.find((x) => x.diary_date === date);
    if (d) this.setData({ diaryModal: d });
  },
  closeDiary() { this.setData({ diaryModal: null }); },

  openPartnerStatus() { this.setData({ statusDetail: true }); },
  closePartnerStatus() { this.setData({ statusDetail: false }); },

  openStatusPicker() {
    const cur = this.data.myStatus;
    this.setData({
      statusDetail: false,
      statusPicker: true,
      statusSel: cur ? { key: cur.key, emoji: cur.emoji, label: cur.label, group: cur.group } : null,
      statusText: cur?.text || '',
    });
  },
  closeStatusPicker() { if (!this.data.busy) this.setData({ statusPicker: false }); },
  pickStatus(e) {
    const { gi, ii } = e.currentTarget.dataset;
    const g = STATUS_GROUPS[Number(gi)];
    const pair = g && g.items[Number(ii)];
    if (!pair) return;
    this.setData({ statusSel: { key: `${g.key}:${pair[0]}`, emoji: pair[1], label: pair[0], group: g.key } });
  },
  onStatusText(e) { this.setData({ statusText: e.detail.value }); },
  async saveStatus() {
    if (this.data.busy) return;
    const sel = this.data.statusSel;
    if (!sel) return wx.showToast({ title: '先挑一个状态', icon: 'none' });
    this.setData({ busy: true });
    try {
      const payload = { ...sel, text: (this.data.statusText || '').trim() };
      const r = await api.put('/api/status', payload);
      this.setData({ myStatus: r.status || payload, statusPicker: false });
      wx.showToast({ title: '状态已更新', icon: 'success' });
    } catch (e) {
      wx.showToast({ title: e.message || '保存失败', icon: 'none' });
    } finally {
      this.setData({ busy: false });
    }
  },
  async clearStatus() {
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      await api.del('/api/status');
      this.setData({ myStatus: null, statusPicker: false });
      wx.showToast({ title: '状态已清除', icon: 'none' });
    } catch (e) {
      wx.showToast({ title: e.message || '清除失败', icon: 'none' });
    } finally {
      this.setData({ busy: false });
    }
  },

  async approveVerify(e) {
    if (this.data.busy) return;
    const id = Number(e.currentTarget.dataset.id);
    const v = this.data.pendingVerifications.find((x) => Number(x.id) === id);
    if (!v) return;
    const ok = await new Promise((r) => wx.showModal({
      title: '通过验收',
      content: `通过「${v.goal_title}」的验收？对方将入账 +${v.total_points || 0} 分。`,
      success: (m) => r(m.confirm),
      fail: () => r(false),
    }));
    if (!ok) return;
    this.setData({ busy: true });
    try {
      const res = await api.post(`/api/verifications/${id}/approve`, {});
      wx.showToast({ title: `已通过 +${res.points || 0} 分`, icon: 'success' });
      await this.load();
    } catch (err) {
      wx.showToast({ title: err.message || '操作失败', icon: 'none' });
    } finally {
      this.setData({ busy: false });
    }
  },

  openReject(e) {
    const { kind, id, title } = e.currentTarget.dataset;
    if (this.closed || this.data.busy || this.data.loading || this.data.error || this.loadedToken !== auth.getToken()) return;
    if (!canReject(this.data, kind, Number(id))) return;
    this.setData({ rejectModal: { kind, id: Number(id), title: title || '', reason: '' } });
  },
  onRejectReason(e) { if (this.data.rejectModal) this.setData({ 'rejectModal.reason': e.detail.value }); },
  closeReject() { if (!this.data.busy) this.setData({ rejectModal: null }); },
  async submitReject() {
    const m = this.data.rejectModal;
    if (!m || this.closed || this.data.busy || this.data.loading) return;
    if (this.data.error || this.loadedToken !== auth.getToken() || !canReject(this.data, m.kind, m.id)) {
      return this.closeReject();
    }
    const reason = (m.reason || '').trim();
    if (!reason) return wx.showToast({ title: '请填写驳回理由', icon: 'none' });
    this.setData({ busy: true });
    try {
      const url = m.kind === 'verify' ? `/api/verifications/${m.id}/reject` : `/api/checkins/${m.id}/reject`;
      await api.post(url, { reason });
      this.setData({ rejectModal: null });
      wx.showToast({ title: '已驳回', icon: 'none' });
      await this.load();
    } catch (err) {
      wx.showToast({ title: err.message || '驳回失败', icon: 'none' });
      if (!this.closed && m.kind === 'checkin' && err.status === 400) await this.load();
    } finally {
      this.setData({ busy: false });
    }
  },

  noop() {},
  onJoinCode(e) { this.setData({ joinCode: e.detail.value }); },

  copyCode() {
    if (!this.data.status || !this.data.status.myCode) return;
    wx.setClipboardData({ data: this.data.status.myCode.code });
  },

  async refreshCode() {
    try {
      const code = this.data.status && this.data.status.myCode && this.data.status.myCode.code;
      const res = await api.post(code ? '/api/pair/invite/' + encodeURIComponent(code) + '/revoke' : '/api/pair/invite', {});
      this.setData({ 'status.myCode': res });
      wx.showToast({ title: '已换新码', icon: 'none' });
    } catch (e) {
      wx.showToast({ title: e.message || '操作失败', icon: 'none' });
    }
  },

  async join() {
    const code = this.data.joinCode.trim();
    if (!code) return wx.showToast({ title: '请填邀请码', icon: 'none' });
    if (this.data.busy) return;
    this.setData({ busy: true });
    try {
      await api.post('/api/pair/join', { code });
      wx.showToast({ title: '已申请，等对方同意', icon: 'success' });
      this.setData({ joinCode: '' });
      this.load();
    } catch (e) {
      wx.showToast({ title: e.message || '申请失败', icon: 'none' });
    } finally {
      this.setData({ busy: false });
    }
  },

  async approve(e) {
    try {
      await api.post(`/api/pair/request/${e.currentTarget.dataset.id}/approve`, {});
      wx.showToast({ title: '配对成功', icon: 'success' });
      this.load();
    } catch (err) { wx.showToast({ title: err.message || '操作失败', icon: 'none' }); }
  },

  async reject(e) {
    try {
      await api.post(`/api/pair/request/${e.currentTarget.dataset.id}/reject`, {});
      this.load();
    } catch (err) { wx.showToast({ title: err.message || '操作失败', icon: 'none' }); }
  },

  async cancelRequest(e) {
    try {
      await api.del(`/api/pair/request/${e.currentTarget.dataset.id}`);
      this.load();
    } catch (err) { wx.showToast({ title: err.message || '操作失败', icon: 'none' }); }
  },

  async unbind() {
    const ok = await new Promise((r) => wx.showModal({
      title: '解除配对',
      content: '双方会一起退出，在途验收与兑换会作废/退分。确定？',
      success: (m) => r(m.confirm),
      fail: () => r(false),
    }));
    if (!ok) return;
    try {
      await api.post('/api/pair/unbind', {});
      wx.showToast({ title: '已解除', icon: 'none' });
      this.load();
    } catch (e) {
      wx.showToast({ title: e.message || '操作失败', icon: 'none' });
    }
  },
});
