// 单组详情：成员 / 申请审核 / 共同目标 / 打卡贡献 / 进度 / 贡献榜 / 退出解散。
const ORG_TYPE_LABEL = { class: '班级', club: '社团', college: '学院' };
const GroupDetail = {
  groupId: null,
  onChanged: null,
  container: null,
  data: null,

  async open(groupId, { onChanged } = {}) {
    this.groupId = groupId;
    this.onChanged = onChanged || null;
    const body = document.createElement('div');
    body.className = 'group-body';
    body.innerHTML = '<div class="page-loading">加载中…</div>';
    this.container = body;
    UI.sheet({
      title: '小组',
      body,
      actions: [],
      onClose: () => { this.container = null; if (this.onChanged) this.onChanged(); },
    });
    await this.refresh();
  },

  async refresh() {
    if (!this.container) return;
    this.container.innerHTML = '<div class="page-loading">加载中…</div>';
    try {
      this.data = await api.get(`/api/groups/${this.groupId}`);
      this.draw();
    } catch (e) {
      this.container.innerHTML = `<div class="empty big"><div class="empty-emoji">😿</div><div>${UI.esc(e.message)}</div></div>`;
    }
  },

  draw() {
    const d = this.data;
    const c = this.container;
    if (!c || !d) return;
    const isOwner = d.myRole === 'owner';

    c.innerHTML = `
      <div class="group-head">
        <div class="group-emoji">${UI.esc(d.emoji)}</div>
        <div class="group-title">${UI.esc(d.name)}</div>
        <div class="group-sub">${d.memberCount} 人 · ${isOwner ? '我是组长' : '我是成员'}${d.isPublic ? ' · 公开组' : ' · 私密组'}${d.isOfficial ? ' · 🏛️ 官方' : ''}${d.orgType ? ' · ' + (ORG_TYPE_LABEL[d.orgType] || d.orgType) : ''}</div>
        ${d.description ? `<div class="hall-note">${UI.esc(d.description)}</div>` : ''}
      </div>

      <button class="btn ghost" id="group-board" style="width:100%;margin-bottom:10px">🏆 总贡献榜</button>

      ${isOwner ? this.inviteHtml() : ''}

      <div class="hall-sec">
        <div class="hall-sec-title">成员（${d.memberCount}）</div>
        ${d.members.map((m) => `
          <div class="hall-invite">
            <span class="hall-avatar">${UI.esc(m.avatar)}</span>
            <div class="hall-who">
              <div class="hall-nick">${UI.esc(m.username)}${m.role === 'owner' ? ' 👑' : ''}</div>
              <div class="hall-time">${m.status === 'active' ? `贡献 ${UI.fmtNum(m.contribution)}` : '已退出'}</div>
            </div>
          </div>`).join('')}
      </div>

      ${isOwner ? this.applicationsHtml() : ''}

      <div class="hall-sec">
        <div class="hall-sec-title">共同目标（${d.goals.length}）</div>
        ${d.goals.length ? d.goals.map((g) => this.goalCard(g)).join('') : `
          <div class="empty small"><div class="empty-sub">还没有共同目标，建一个吧</div></div>`}
        <button class="btn primary" id="create-goal" style="width:100%;margin-top:8px">${window.icon('plus')} 建共同目标</button>
      </div>

      <div class="hall-btn-row" style="margin-top:12px">
        ${isOwner
          ? `<button class="btn ghost" id="edit-group">编辑小组</button>
             <button class="btn outline danger" id="dissolve">解散小组</button>`
          : `<button class="btn outline danger" id="leave">退出小组</button>`}
      </div>
    `;

    // 成员行无需点击
    c.querySelector('#create-goal').addEventListener('click', () => this.createGoalSheet());
    c.querySelectorAll('[data-approve]').forEach((btn) => {
      btn.addEventListener('click', () => this.handleApplication(Number(btn.dataset.approve), 'approve'));
    });
    c.querySelectorAll('[data-reject]').forEach((btn) => {
      btn.addEventListener('click', () => this.handleApplication(Number(btn.dataset.reject), 'reject'));
    });
    c.querySelectorAll('[data-contribute]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const goal = d.goals.find((g) => g.id === Number(btn.dataset.contribute));
        if (goal) this.contributeSheet(goal);
      });
    });
    c.querySelectorAll('[data-board]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const goal = d.goals.find((g) => g.id === Number(btn.dataset.board));
        if (goal) this.leaderboardSheet(goal);
      });
    });
    const groupBoard = c.querySelector('#group-board');
    if (groupBoard) groupBoard.addEventListener('click', () => this.groupLeaderboardSheet());
    const genInvite = c.querySelector('#gen-invite');
    if (genInvite) genInvite.addEventListener('click', () => this.showInvite());
    const dissolve = c.querySelector('#dissolve');
    if (dissolve) dissolve.addEventListener('click', () => this.dissolve());
    const leave = c.querySelector('#leave');
    if (leave) leave.addEventListener('click', () => this.leave());
    const editGroup = c.querySelector('#edit-group');
    if (editGroup) editGroup.addEventListener('click', () => this.editGroupSheet());
  },

  applicationsHtml() {
    const pending = this.data.applications || [];
    if (!pending.length) return '';
    return `
      <div class="hall-sec">
        <div class="hall-sec-title">待处理申请（${pending.length}）</div>
        ${pending.map((a) => `
          <div class="hall-card">
            <div class="hall-card-head">
              <span class="hall-avatar">${UI.esc(a.avatar)}</span>
              <div class="hall-who">
                <div class="hall-nick">${UI.esc(a.username)}</div>
                <div class="hall-time">${UI.fmtTimeIso(a.createdAt)}</div>
              </div>
            </div>
            ${a.message ? `<div class="hall-note">${UI.esc(a.message)}</div>` : ''}
            <div class="hall-btn-row">
              <button class="btn ghost" data-reject="${a.id}">拒绝</button>
              <button class="btn primary" data-approve="${a.id}">通过</button>
            </div>
          </div>`).join('')}
      </div>`;
  },

  inviteHtml() {
    return `
      <div class="hall-sec">
        <div class="hall-sec-title">邀请码</div>
        <div class="hall-note">私密组成员靠邀请码加入，24 小时有效、可多人使用。</div>
        <button class="btn primary" id="gen-invite" style="width:100%;margin-top:6px">生成 / 查看邀请码</button>
        <div id="invite-code-box"></div>
      </div>`;
  },

  async showInvite() {
    try {
      const data = await api.post(`/api/groups/${this.groupId}/invite`);
      const box = this.container.querySelector('#invite-code-box');
      if (box) box.innerHTML = `
        <div class="hall-card">
          <div class="hall-nick" style="font-size:22px;letter-spacing:3px;font-weight:bold">${UI.esc(data.code)}</div>
          <div class="hall-time">有效期至 ${UI.fmtTimeIso(data.expiresAt)}</div>
        </div>`;
    } catch (e) { UI.toast(e.message, 'err'); }
  },

  async groupLeaderboardSheet() {
    let data;
    try {
      data = await api.get(`/api/groups/${this.groupId}/leaderboard`);
    } catch (e) { return UI.toast(e.message, 'err'); }
    const body = document.createElement('div');
    body.innerHTML = data.leaderboard.length
      ? data.leaderboard.map((r, i) => `
          <div class="hall-invite">
            <span class="hall-avatar">${UI.esc(r.avatar)}</span>
            <div class="hall-who"><div class="hall-nick">${i + 1}. ${UI.esc(r.username)}</div></div>
            <div class="hall-time">${this.fmtMinutes(r.total)}</div>
          </div>`).join('')
      : '<div class="empty small"><div class="empty-sub">还没有人贡献</div></div>';
    UI.sheet({ title: '总贡献榜', body, actions: [] });
  },

  fmtMinutes(min) {
    const n = Math.round(Number(min) || 0);
    if (n >= 60) {
      const h = Math.floor(n / 60);
      const m = n % 60;
      return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
    }
    return `${n} 分钟`;
  },

  goalCard(g) {
    const pct = Math.min(100, Math.round(g.ratio * 100));
    const unit = UI.esc(g.unit);
    const metricLabel = { count: '累计次数', duration: '累计时长', checkin_days: '打卡天数' }[g.metricType] || g.metricType;
    return `
      <div class="hall-card">
        <div class="hall-card-head">
          <span class="hall-avatar">${UI.esc(g.emoji)}</span>
          <div class="hall-who">
            <div class="hall-nick">${UI.esc(g.title)}</div>
            <div class="hall-time">${metricLabel} · 目标 ${UI.fmtNum(g.targetValue)} ${unit}</div>
          </div>
        </div>
        <div class="hall-sum">📈 ${UI.fmtNum(g.progress)} / ${UI.fmtNum(g.targetValue)} ${unit} · ${pct}%</div>
        <div class="rate-bar" style="margin:6px 0"><span class="rate-fill me" style="width:${pct}%"></span></div>
        <div class="hall-btn-row">
          <button class="btn ghost" data-board="${g.id}">贡献榜</button>
          <button class="btn primary" data-contribute="${g.id}">打卡</button>
        </div>
      </div>`;
  },

  async handleApplication(appId, action) {
    try {
      await api.post(`/api/groups/applications/${appId}/${action}`);
      UI.toast(action === 'approve' ? '已通过' : '已拒绝', 'ok');
      this.refresh();
    } catch (e) { UI.toast(e.message, 'err'); }
  },

  contributeSheet(goal) {
    const body = document.createElement('div');
    if (goal.metricType === 'checkin_days') {
      body.innerHTML = `<div class="gf-label">给「${UI.esc(goal.title)}」打卡今天（+1 天）</div>`;
    } else {
      body.innerHTML = `
        <label class="gf-label">本次贡献量（${UI.esc(goal.unit)}）</label>
        <input id="g-amount" class="text-input" type="number" inputmode="decimal" value="1" />
        <div class="hall-form-tip">${goal.metricType === 'duration' ? '时长按分钟数填写，例如 30.5' : '打卡次数，可大于 1'}</div>`;
    }
    UI.sheet({
      title: '打卡贡献',
      body,
      actions: [
        { label: '取消', onClick: (cl) => cl() },
        {
          label: '提交', kind: 'primary', async onClick(close) {
            const payload = {};
            if (goal.metricType !== 'checkin_days') {
              const v = body.querySelector('#g-amount').value;
              payload.amount = Number(v);
            }
            try {
              await api.post(`/api/groups/${goal.groupId}/goals/${goal.id}/contribute`, payload);
              close();
              UI.toast('贡献已记录', 'ok');
              GroupDetail.refresh();
            } catch (e) { UI.toast(e.message, 'err'); }
          },
        },
      ],
    });
  },

  async leaderboardSheet(goal) {
    let data;
    try {
      data = await api.get(`/api/groups/${goal.groupId}/goals/${goal.id}/leaderboard`);
    } catch (e) { return UI.toast(e.message, 'err'); }
    const body = document.createElement('div');
    body.innerHTML = data.leaderboard.length
      ? data.leaderboard.map((r, i) => `
          <div class="hall-invite">
            <span class="hall-avatar">${UI.esc(r.avatar)}</span>
            <div class="hall-who"><div class="hall-nick">${i + 1}. ${UI.esc(r.username)}</div></div>
            <div class="hall-time">${UI.fmtNum(r.total)} ${UI.esc(goal.unit)}</div>
          </div>`).join('')
      : '<div class="empty small"><div class="empty-sub">还没有人贡献</div></div>';
    UI.sheet({ title: '贡献榜', body, actions: [] });
  },

  createGoalSheet() {
    const body = document.createElement('div');
    body.innerHTML = `
      <label class="gf-label">目标标题（1–40 字）</label>
      <input id="g-title" class="text-input" maxlength="40" placeholder="比如：一起跑步 30 公里" />
      <label class="gf-label">计量方式</label>
      <select id="g-metric" class="text-input">
        <option value="count">累计次数</option>
        <option value="duration">累计时长（分钟）</option>
        <option value="checkin_days">打卡天数</option>
      </select>
      <label class="gf-label">单位（展示用）</label>
      <input id="g-unit" class="text-input" placeholder="次 / 分钟 / 天 / 公里…" />
      <label class="gf-label">目标值</label>
      <input id="g-target" class="text-input" type="number" inputmode="decimal" placeholder="比如 30" />
      <label class="gf-label">描述（选填）</label>
      <textarea id="g-desc" class="text-input" rows="2" maxlength="500"></textarea>
    `;
    UI.sheet({
      title: '建共同目标',
      body,
      actions: [
        { label: '取消', onClick: (cl) => cl() },
        {
          label: '创建', kind: 'primary', async onClick(close) {
            const title = body.querySelector('#g-title').value.trim();
            const metricType = body.querySelector('#g-metric').value;
            let unit = body.querySelector('#g-unit').value.trim();
            const targetValue = body.querySelector('#g-target').value;
            const description = body.querySelector('#g-desc').value.trim();
            if (!title) return UI.toast('标题不能为空', 'err');
            if (!unit) unit = metricType === 'duration' ? '分钟' : metricType === 'checkin_days' ? '天' : '次';
            try {
              await api.post(`/api/groups/${GroupDetail.groupId}/goals`, {
                title, metricType, unit, targetValue: Number(targetValue), description,
              });
              close();
              UI.toast('目标已创建', 'ok');
              GroupDetail.refresh();
            } catch (e) { UI.toast(e.message, 'err'); }
          },
        },
      ],
    });
  },

  async leave() {
    const yes = await UI.confirm('退出后不再参与这个小组的打卡，确定吗？', { danger: true, okLabel: '退出' });
    if (!yes) return;
    try {
      await api.post(`/api/groups/${this.groupId}/leave`);
      UI.toast('已退出小组', 'ok');
      this.close();
    } catch (e) { UI.toast(e.message, 'err'); }
  },

  async dissolve() {
    const yes = await UI.confirm('解散后小组不可恢复，历史贡献会保留，确定吗？', { danger: true, okLabel: '解散' });
    if (!yes) return;
    try {
      await api.post(`/api/groups/${this.groupId}/dissolve`);
      UI.toast('已解散小组', 'ok');
      this.close();
    } catch (e) { UI.toast(e.message, 'err'); }
  },

  editGroupSheet() {
    const d = this.data;
    const body = document.createElement('div');
    body.innerHTML = `
      <label class="gf-label">组名（1–40 字）</label>
      <input id="eg-name" class="text-input" maxlength="40" value="${UI.esc(d.name)}" />
      <label class="gf-label">图标 emoji</label>
      <input id="eg-emoji" class="text-input" maxlength="8" value="${UI.esc(d.emoji)}" />
      <label class="gf-label">一句话介绍（选填）</label>
      <textarea id="eg-desc" class="text-input" rows="2" maxlength="500">${UI.esc(d.description)}</textarea>
      <label class="gf-label"><input type="checkbox" id="eg-public" ${d.isPublic ? 'checked' : ''} /> 公开（可被搜索申请）</label>
    `;
    UI.sheet({
      title: '编辑小组',
      body,
      actions: [
        { label: '取消', onClick: (cl) => cl() },
        { label: '保存', kind: 'primary', async onClick(close) {
          const name = body.querySelector('#eg-name').value.trim();
          const emoji = body.querySelector('#eg-emoji').value.trim() || '🏕️';
          const description = body.querySelector('#eg-desc').value.trim();
          const isPublic = body.querySelector('#eg-public').checked;
          if (!name) return UI.toast('组名不能为空', 'err');
          try {
            await api.patch(`/api/groups/${GroupDetail.groupId}`, { name, emoji, description, isPublic });
            close();
            UI.toast('已保存', 'ok');
            GroupDetail.refresh();
          } catch (e) { UI.toast(e.message, 'err'); }
        }},
      ],
    });
  },

  close() {
    const wrap = document.querySelector('.sheet-wrap.show');
    if (wrap) wrap.querySelector('.sheet-backdrop')?.click();
  },
};
