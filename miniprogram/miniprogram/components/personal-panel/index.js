const api = require('../../utils/api');
const auth = require('../../utils/auth');
const ui = require('../../utils/page');

const names = { basic: '基本情况', resume: '简历', skills: '能力', goal_progress: '目标进展', important: '重要信息' };
const WORKFLOW_NAMES = { chat: '聊天', plan: '拆计划', progress: '进度分析', daily: '日报', user: '你手动', ai: 'zoowy' };
function fmtTime(iso) {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return String(iso);
  return new Date(ms + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
}
const STATUS_GROUPS = [
  { key: 'mood', name: '心情想法', items: [['美滋滋', '😊'], ['裂开', '😵'], ['求安慰', '🥺'], ['等天晴', '🌤️'], ['疲惫', '😮‍💨'], ['发呆', '🫥'], ['冲', '💪'], ['emo', '😢'], ['元气满满', '✨']] },
  { key: 'work', name: '工作学习', items: [['搬砖', '🧱'], ['沉迷学习', '📚'], ['忙', '🏃'], ['摸鱼', '🐟'], ['出差', '✈️'], ['飞奔回家', '🏠'], ['勿扰模式', '🌙']] },
  { key: 'activity', name: '活动', items: [['浪', '🌊'], ['打卡', '✅'], ['运动', '🏃‍♀️'], ['喝咖啡', '☕'], ['喝奶茶', '🧋'], ['干饭', '🍚'], ['玩游戏', '🎮']] },
  { key: 'rest', name: '休息', items: [['闭关', '🚪'], ['宅', '🛋️'], ['睡觉', '😴'], ['吸猫', '🐱'], ['听歌', '🎧']] },
];
const DEFAULT_POINTS = {
  unit: 0.5, cap: 60, maxPer: 300,
  difficulty: { 1: 1.0, 2: 1.2, 3: 1.5, 4: 1.8, 5: 2.2 },
  freq: { daily: 1.0, weekly34: 1.2, weekly12: 1.5, weekdays: 1.0 },
  window: { in: 1.1, none: 1.0, out: 0.8 },
};

Component({
  properties: {
    mode: String,
    isAdmin: { type: Boolean, value: false },
  },
  data: {
    loading: true,
    busy: false,
    error: '',
    notice: '',
    diary: null,
    editing: false,
    content: '',
    settings: null,
    blocks: [],
    editor: null,
    // 状态设置
    statusGroups: STATUS_GROUPS,
    statusSel: null,
    statusText: '',
    // 画像历史与回滚
    versions: [],
    changes: [],
    // 积分系数
    pointsCfg: null,
    // 备份与个人导出
    exportSummary: '',
    exportFilePath: '',
    exportFileName: '',
    exportFallbackHint: '',
    backups: [],
  },
  lifetimes: {
    attached() { this.detached = false; this.load(); },
    detached() { this.detached = true; this.seq = (this.seq || 0) + 1; },
  },
  methods: {
    async load() {
      const token = auth.getToken(), seq = (this.seq = (this.seq || 0) + 1);
      this.setData({ loading: true, error: '', notice: '' });
      try {
        const mode = this.data.mode;
        if (mode === 'diary') {
          const r = await api.get('/api/diaries/today');
          if (seq !== this.seq || token !== auth.getToken()) return;
          this.setData({ diary: r.diary || null, content: r.diary?.content || '', editing: false });
        } else if (mode === 'settings') {
          const r = await api.get('/api/me/settings');
          if (seq !== this.seq || token !== auth.getToken()) return;
          this.setData({ settings: { reportChanges: !!r.reportChanges, dailyEnabled: !!r.dailyEnabled } });
        } else if (mode === 'status') {
          const r = await api.get('/api/status');
          if (seq !== this.seq || token !== auth.getToken()) return;
          const m = r.mine || null;
          this.setData({
            statusSel: m ? { key: m.key, emoji: m.emoji, label: m.label, group: m.group } : null,
            statusText: m?.text || '',
          });
        } else if (mode === 'history') {
          const [vRes, cRes] = await Promise.all([
            api.get('/api/me/profile/versions?limit=20'),
            api.get('/api/me/profile/changes?limit=20'),
          ]);
          if (seq !== this.seq || token !== auth.getToken()) return;
          const rawVersions = Array.isArray(vRes?.versions) ? vRes.versions : [];
          const rawChanges = Array.isArray(cRes?.items) ? cRes.items : (Array.isArray(cRes?.changes) ? cRes.changes : []);
          this.setData({
            versions: rawVersions.map((v) => ({
              ...v,
              changedByLabel: WORKFLOW_NAMES[v.changedBy] || v.changedBy || 'zoowy',
              createdAtText: fmtTime(v.createdAt || v.created_at),
              blockCount: Number(v.blockCount) || 0,
              reasonText: v.reason || '版本快照',
            })),
            changes: rawChanges.map((c) => {
              const detail = Array.isArray(c.detail) ? c.detail : [];
              const reasonText = c.reason || detail.map((d) => d && d.reason).filter(Boolean).join('；');
              const workflow = c.workflow || c.source || 'zoowy';
              const readText = c.reported === false ? '静默留痕' : (c.read ? '已读' : '未读');
              return {
                ...c,
                workflowLabel: WORKFLOW_NAMES[workflow] || workflow,
                createdAtText: fmtTime(c.createdAt || c.created_at),
                reasonText,
                readText,
              };
            }),
          });
        } else if (mode === 'points') {
          const r = await api.get('/api/settings');
          if (seq !== this.seq || token !== auth.getToken()) return;
          const p = (r.settings && r.settings.points) || r.points || DEFAULT_POINTS;
          this.setData({
            pointsCfg: {
              unit: String(p.unit ?? DEFAULT_POINTS.unit),
              cap: String(p.cap ?? DEFAULT_POINTS.cap),
              maxPer: String(p.maxPer ?? DEFAULT_POINTS.maxPer),
              d1: String(p.difficulty?.[1] ?? 1.0),
              d2: String(p.difficulty?.[2] ?? 1.2),
              d3: String(p.difficulty?.[3] ?? 1.5),
              d4: String(p.difficulty?.[4] ?? 1.8),
              d5: String(p.difficulty?.[5] ?? 2.2),
              fDaily: String(p.freq?.daily ?? 1.0),
              fW34: String(p.freq?.weekly34 ?? 1.2),
              fW12: String(p.freq?.weekly12 ?? 1.5),
              fWeekdays: String(p.freq?.weekdays ?? 1.0),
              wIn: String(p.window?.in ?? 1.1),
              wNone: String(p.window?.none ?? 1.0),
              wOut: String(p.window?.out ?? 0.8),
            },
          });
        } else if (mode === 'backup') {
          const backups = this.data.isAdmin ? ((await api.get('/api/backups')).backups || []) : [];
          if (seq !== this.seq || token !== auth.getToken()) return;
          this.setData({ backups });
        } else {
          const r = await api.get('/api/me/profile');
          if (seq !== this.seq || token !== auth.getToken()) return;
          this.setData({
            blocks: (r.blocks || []).filter((b) => b.status === 'active').map((b) => ({ ...b, title: names[b.block] || b.block })),
            editor: null,
          });
        }
      } catch (e) {
        if (seq === this.seq && token === auth.getToken()) this.setData({ error: e.message || '加载失败' });
      } finally {
        if (seq === this.seq && token === auth.getToken()) this.setData({ loading: false });
      }
    },

    async mutate(fn) {
      if (this.data.busy || this.detached) return;
      const token = auth.getToken(), seq = this.seq;
      this.setData({ busy: true, error: '', notice: '' });
      try {
        await fn();
        if (seq !== this.seq || token !== auth.getToken()) return;
        await this.load();
        if (!this.detached && token === auth.getToken()) this.triggerEvent('updated');
      } catch (e) {
        if (seq === this.seq && token === auth.getToken()) this.setData({ error: e.message || '操作失败' });
      } finally {
        if (!this.detached && token === auth.getToken()) this.setData({ busy: false });
      }
    },

    // 日报
    editDiary() { this.setData({ editing: true }); },
    diaryInput(e) { this.setData({ content: e.detail.value }); },
    saveDiary() {
      if (!this.data.diary || !this.data.editing) return;
      const content = this.data.content.trim();
      if (!content) return this.setData({ error: '内容不能为空' });
      return this.mutate(() => api.patch('/api/diaries/' + this.data.diary.diary_date, { user_edited: content }));
    },
    shareDiary() {
      if (!this.data.diary) return;
      return this.mutate(() => api.post('/api/diaries/' + this.data.diary.diary_date + '/share', { shared: !this.data.diary.shared }));
    },

    // AI 设置
    toggle(e) {
      if (this.data.busy) return;
      const key = e.currentTarget.dataset.key;
      if (!['reportChanges', 'dailyEnabled'].includes(key)) return;
      this.setData({ ['settings.' + key]: !this.data.settings[key] });
    },
    saveSettings() {
      if (this.data.settings) return this.mutate(() => api.put('/api/me/settings', this.data.settings));
    },

    // 我的画像
    editBlock(e) {
      if (this.data.busy) return;
      const b = this.data.blocks.find((x) => x.block === e.currentTarget.dataset.block);
      this.setData({ editor: { block: b?.block || '', content: b?.content || '', existing: !!b }, error: '' });
    },
    field(e) { this.setData({ ['editor.' + e.currentTarget.dataset.field]: e.detail.value }); },
    closeEditor() { if (!this.data.busy) this.setData({ editor: null }); },
    saveBlock() {
      const e = this.data.editor;
      if (!e) return;
      if (!e.block.trim()) return this.setData({ error: '块名不能为空' });
      return this.mutate(() => api.put('/api/me/profile/' + encodeURIComponent(e.block.trim()), { content: e.content.trim() }));
    },
    async removeBlock(e) {
      if (this.data.busy) return;
      const block = e.currentTarget.dataset.block, token = auth.getToken();
      if (!await ui.confirm('删除画像块', '删掉「' + block + '」这块？只标失效，历史还能找回。') || token !== auth.getToken()) return;
      return this.mutate(() => api.put('/api/me/profile/' + encodeURIComponent(block), { content: '' }));
    },

    // 我的状态
    pickStatus(e) {
      const { gi, ii } = e.currentTarget.dataset;
      const g = STATUS_GROUPS[Number(gi)];
      const pair = g && g.items[Number(ii)];
      if (!pair) return;
      this.setData({ statusSel: { key: `${g.key}:${pair[0]}`, emoji: pair[1], label: pair[0], group: g.key }, error: '' });
    },
    onStatusText(e) { this.setData({ statusText: e.detail.value }); },
    saveStatus() {
      const sel = this.data.statusSel;
      if (!sel) return this.setData({ error: '请先挑一个状态' });
      return this.mutate(() => api.put('/api/status', { ...sel, text: (this.data.statusText || '').trim() }));
    },
    async clearStatus() {
      if (!await ui.confirm('清除状态', '清掉当前状态？对方将不再看到。')) return;
      return this.mutate(() => api.del('/api/status'));
    },

    // 画像历史回滚
    async rollbackVersion(e) {
      const id = Number(e.currentTarget.dataset.id);
      if (!id || this.data.busy) return;
      if (!await ui.confirm('回滚画像版本', '将此历史版本恢复为当前画像？原内容仍保留在历史中。')) return;
      return this.mutate(() => api.post(`/api/me/profile/versions/${id}/rollback`, {}));
    },
    markChangesRead() {
      return this.mutate(() => api.post('/api/me/profile/changes/read', {}));
    },

    // 积分系数
    pointsField(e) {
      this.setData({ ['pointsCfg.' + e.currentTarget.dataset.field]: e.detail.value, error: '' });
    },
    savePoints() {
      const c = this.data.pointsCfg;
      if (!c) return;
      const points = {
        unit: Number(c.unit),
        cap: Number(c.cap),
        maxPer: Number(c.maxPer),
        difficulty: { 1: Number(c.d1), 2: Number(c.d2), 3: Number(c.d3), 4: Number(c.d4), 5: Number(c.d5) },
        freq: { daily: Number(c.fDaily), weekly34: Number(c.fW34), weekly12: Number(c.fW12), weekdays: Number(c.fWeekdays) },
        window: { in: Number(c.wIn), none: Number(c.wNone), out: Number(c.wOut) },
      };
      if (!(points.unit > 0) || !(points.cap > 0) || !(points.maxPer > 0)) {
        return this.setData({ error: '基础分、单次时长上限、单次封顶必须大于 0' });
      }
      return this.mutate(() => api.put('/api/settings', { points }));
    },
    async resetPoints() {
      if (!await ui.confirm('恢复默认积分系数', '将积分公式参数恢复为系统默认值？')) return;
      return this.mutate(() => api.put('/api/settings', { points: DEFAULT_POINTS }));
    },

    // 个人导出与备份（/api/export 返回本人 ZIP 压缩包；微信 wx.openDocument 不支持 ZIP，需提供显式提示与不吞错回退）
    async exportMine() {
      if (this.data.busy) return;
      const token = auth.getToken();
      this.setData({
        busy: true,
        error: '',
        notice: '',
        exportSummary: '',
        exportFilePath: '',
        exportFileName: '',
        exportFallbackHint: '',
      });
      try {
        const base = typeof getApp === 'function' ? (getApp()?.globalData?.baseUrl || '') : '';
        if (typeof wx !== 'undefined' && typeof wx.downloadFile === 'function' && base) {
          const dl = await new Promise((resolve, reject) => {
            wx.downloadFile({
              url: base + '/api/export',
              header: token ? { Authorization: 'Bearer ' + token } : {},
              success: (r) => {
                if (!(r && r.statusCode >= 200 && r.statusCode < 300)) {
                  const code = r && r.statusCode != null ? r.statusCode : '未知';
                  reject(new Error(`导出 ZIP 下载失败（HTTP ${code}），请稍后重试或改用浏览器网页端「我的 → 导出本人数据」下载。`));
                  return;
                }
                const path = r.filePath || r.tempFilePath || '';
                if (!path) {
                  reject(new Error('下载接口返回成功但未获得本地文件路径，请重试或改用浏览器网页端导出。'));
                  return;
                }
                resolve({ ...r, resolvedPath: path });
              },
              fail: (e) => reject(new Error(`导出 ZIP 下载失败：${(e && e.errMsg) || '网络或域名校验异常'}。请检查网络后重试，或改用浏览器网页端导出。`)),
            });
          });
          if (this.detached || token !== auth.getToken()) return;
          const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
          const fileName = `footprint-personal-${today}.zip`;
          const filePath = dl.resolvedPath;
          this.setData({
            exportFilePath: filePath,
            exportFileName: fileName,
            exportSummary: `已下载本人数据压缩包（ZIP）：${fileName}（本地路径：${filePath}）。仅含本人数据，不含他人隐私。`,
            exportFallbackHint: '微信内置文档预览（openDocument）不支持直接打开 ZIP 压缩包。请点「转发到微信保存」发给「文件传输助手」后解压，或改用浏览器网页端「我的 → 导出本人数据」直接下载。',
          });
        } else {
          const data = await api.get('/api/export');
          if (this.detached || token !== auth.getToken()) return;
          const summary = typeof data === 'string' ? `已获取导出数据（${data.length} 字节）` : '已获取本人导出数据';
          this.setData({
            exportSummary: `${summary}。仅含本人数据，不含他人隐私。`,
            exportFallbackHint: '当前环境不支持落盘保存 ZIP，请使用浏览器访问网页端「我的 → 导出本人数据」下载完整 ZIP。',
          });
        }
      } catch (e) {
        if (!this.detached && token === auth.getToken()) {
          this.setData({
            error: e.message || '导出失败',
            exportFallbackHint: '下载失败不会丢失服务端数据，可稍后重试或改用浏览器网页端「我的 → 导出本人数据」下载本人 ZIP。',
          });
        }
      } finally {
        if (!this.detached && token === auth.getToken()) this.setData({ busy: false });
      }
    },
    async shareExport() {
      if (this.data.busy || this.detached) return;
      const filePath = this.data.exportFilePath;
      if (!filePath) return this.setData({ error: '请先点击「下载本人数据压缩包（ZIP）」' });
      const fileName = this.data.exportFileName || 'footprint-personal.zip';
      const token = auth.getToken();
      if (typeof wx === 'undefined' || typeof wx.shareFileMessage !== 'function') {
        this.setData({
          error: '当前微信客户端或模拟器不支持「转发文件保存（shareFileMessage）」，请复制路径或改用浏览器网页端导出本人 ZIP。',
          notice: '',
        });
        return;
      }
      this.setData({ busy: true, error: '', notice: '' });
      try {
        await new Promise((resolve, reject) => {
          wx.shareFileMessage({
            filePath,
            fileName,
            success: resolve,
            fail: (e) => reject(new Error(`转发保存 ZIP 失败：${(e && e.errMsg) || '操作已取消或客户端不支持'}。可改用浏览器网页端导出本人 ZIP。`)),
          });
        });
        if (!this.detached && token === auth.getToken()) {
          this.setData({ notice: '已调起微信转发，可发送给「文件传输助手」保存后解压查看。' });
        }
      } catch (e) {
        if (!this.detached && token === auth.getToken()) {
          this.setData({ error: e.message || '转发保存失败' });
        }
      } finally {
        if (!this.detached && token === auth.getToken()) this.setData({ busy: false });
      }
    },
    async openExport() {
      if (this.data.busy || this.detached) return;
      const filePath = this.data.exportFilePath;
      if (!filePath) return this.setData({ error: '请先点击「下载本人数据压缩包（ZIP）」' });
      const token = auth.getToken();
      if (typeof wx === 'undefined' || typeof wx.openDocument !== 'function') {
        this.setData({
          error: '当前环境不支持 wx.openDocument，且微信内置预览不支持打开 ZIP 压缩包。请点击「转发到微信保存」或改用网页端下载。',
          notice: '',
        });
        return;
      }
      this.setData({ busy: true, error: '', notice: '' });
      try {
        await new Promise((resolve, reject) => {
          wx.openDocument({
            filePath,
            showMenu: true,
            success: resolve,
            fail: (e) => reject(new Error(`微信不支持直接打开 ZIP 压缩包（${(e && e.errMsg) || 'openDocument filetype not supported'}）。请点「转发到微信保存」发给文件传输助手，或在网页端下载解压。`)),
          });
        });
        if (!this.detached && token === auth.getToken()) {
          this.setData({ notice: '已打开导出文件预览。' });
        }
      } catch (e) {
        if (!this.detached && token === auth.getToken()) {
          this.setData({ error: e.message || '打开 ZIP 失败，请改用转发保存或网页端下载' });
        }
      } finally {
        if (!this.detached && token === auth.getToken()) this.setData({ busy: false });
      }
    },
    async copyExportGuide() {
      if (this.data.busy || this.detached) return;
      const filePath = this.data.exportFilePath;
      const fileName = this.data.exportFileName || 'footprint-personal.zip';
      const token = auth.getToken();
      const text = filePath
        ? `本人导出 ZIP：${fileName}\n微信临时路径：${filePath}\n网页端导出入口：在浏览器登录荔程碑 → 我的 → 导出本人数据（ZIP）`
        : '网页端导出入口：在浏览器登录荔程碑 → 我的 → 导出本人数据（ZIP）';
      if (typeof wx === 'undefined' || typeof wx.setClipboardData !== 'function') {
        this.setData({ error: '当前环境不支持剪贴板复制，请直接在浏览器网页端「我的 → 导出本人数据」下载 ZIP。' });
        return;
      }
      try {
        await new Promise((resolve, reject) => {
          wx.setClipboardData({
            data: text,
            success: resolve,
            fail: (e) => reject(new Error(`复制失败：${(e && e.errMsg) || '剪贴板不可用'}`)),
          });
        });
        if (!this.detached && token === auth.getToken()) {
          this.setData({ notice: '已复制路径与网页端导出说明。', error: '' });
        }
      } catch (e) {
        if (!this.detached && token === auth.getToken()) {
          this.setData({ error: e.message || '复制失败' });
        }
      }
    },
    createBackup() {
      if (!this.data.isAdmin) return;
      return this.mutate(() => api.post('/api/backups', {}));
    },
  },
});
