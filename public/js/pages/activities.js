// 学院活动（学生侧）：浏览官方活动 → 参加 → 提交打卡（文字+图片证据）→ 查看审核状态。
// 从「我的」页入口打开（overlay）。审核通过后校园积分由学校自动发放。
const ActivitiesPage = {
  body: null,

  async open() {
    const body = document.createElement('div');
    body.className = 'campus-body';
    body.innerHTML = '<div class="page-loading">加载中…</div>';
    this.body = body;
    UI.sheet({ title: '学院活动', body, actions: [], onClose: () => { this.body = null; } });
    await this.refresh();
  },

  async refresh() {
    const body = this.body;
    if (!body) return;
    body.innerHTML = '<div class="page-loading">加载中…</div>';
    try {
      const data = await api.get('/api/activities');
      this.draw(body, data.activities || []);
    } catch (e) {
      body.innerHTML = `<div class="empty big"><div class="empty-emoji">😿</div><div>${UI.esc(e.message)}</div></div>`;
    }
  },

  draw(body, list) {
    this._lastList = list;
    body.innerHTML = list.length
      ? list.map((a) => this.activityCard(a)).join('')
      : '<div class="empty big"><div class="empty-emoji">📚</div><div>暂时没有进行中的活动</div></div>';

    body.querySelectorAll('[data-join]').forEach((btn) => {
      btn.addEventListener('click', () => this.join(Number(btn.dataset.join)));
    });
    body.querySelectorAll('[data-checkin]').forEach((btn) => {
      btn.addEventListener('click', () => this.openCheckin(Number(btn.dataset.checkin)));
    });
  },

  dateText(a) {
    if (a.startDate && a.endDate) return `${a.startDate} ~ ${a.endDate}`;
    if (a.startDate) return `${a.startDate} 起`;
    return '长期进行';
  },

  statusBadge(a) {
    if (!a.joined) return '';
    if (!a.myCheckin) return '<span class="act-badge act-open">已参加 · 待打卡</span>';
    const st = a.myCheckin.status;
    if (st === 'pending') return '<span class="act-badge act-pending">审核中</span>';
    if (st === 'approved') return `<span class="act-badge act-done">已通过 +${UI.fmtNum(a.pointsReward)} 积分</span>`;
    if (st === 'rejected') return '<span class="act-badge act-reject">已驳回 · 可重交</span>';
    return '';
  },

  activityCard(a) {
    const joined = a.joined;
    const needCheckin = joined && !a.myCheckin;
    const rejected = a.myCheckin && a.myCheckin.status === 'rejected';
    const btn = !joined
      ? `<button class="btn primary" data-join="${a.id}">参加活动</button>`
      : (needCheckin || rejected)
        ? `<button class="btn primary" data-checkin="${a.id}">${rejected ? '重新打卡' : '去打卡'}</button>`
        : '';
    const rejectReason = a.myCheckin && a.myCheckin.status === 'rejected' && a.myCheckin.reason
      ? `<div class="hall-note act-reject-note">驳回理由：${UI.esc(a.myCheckin.reason)}</div>` : '';
    return `
      <div class="hall-card">
        <div class="hall-card-head">
          <span class="hall-avatar">${UI.esc(a.emoji || '📚')}</span>
          <div class="hall-who">
            <div class="hall-nick">${UI.esc(a.title)}</div>
            <div class="hall-time">${UI.esc(this.dateText(a))} · ${UI.fmtNum(a.pointsReward)} 积分 · ${a.memberCount} 人参加</div>
          </div>
          ${this.statusBadge(a)}
        </div>
        ${a.description ? `<div class="hall-note">${UI.esc(a.description)}</div>` : ''}
        ${rejectReason}
        ${btn ? `<div class="hall-btn-row">${btn}</div>` : ''}
      </div>`;
  },

  async join(id) {
    const yes = await UI.confirm('参加这个活动？参加后会生成一张日程卡，活动期内可提交打卡。', { okLabel: '参加' });
    if (!yes) return;
    try {
      await api.post(`/api/activities/${id}/join`);
      UI.toast('已参加，去打卡赢积分吧', 'ok');
      this.refresh();
    } catch (e) { UI.toast(e.message, 'err'); }
  },

  // 打卡弹窗：文字 + 图片证据
  openCheckin(activityId) {
    const a = this._lastList.find((x) => x.id === activityId);
    if (!a) return;
    let evidenceText = '';
    const evidenceIds = [];

    const body = document.createElement('div');
    body.className = 'checkin-body';
    body.innerHTML = `
      <div class="ci-goal">
        <span class="ci-emoji">${UI.esc(a.emoji || '📚')}</span>
        <div>
          <div class="ci-title">${UI.esc(a.title)}</div>
          <div class="ci-meta">活动打卡 · 通过后 +${UI.fmtNum(a.pointsReward)} 校园积分</div>
        </div>
      </div>
      <div class="ci-evidence">
        <span class="ci-label">打卡证据（文字或图片至少一个）</span>
        <textarea id="act-text" rows="3" maxlength="500" placeholder="说说你做了什么，或附上照片"></textarea>
        <div class="ci-photo-row" id="act-photos">
          <button type="button" class="photo-add" id="act-add-photo">${window.icon('camera')} 加一张图</button>
        </div>
      </div>`;

    function refreshPhotos() {
      const row = body.querySelector('#act-photos');
      const addBtn = row.querySelector('#act-add-photo');
      const thumbs = row.querySelectorAll('.photo-thumb');
      thumbs.forEach((t) => t.remove());
      evidenceIds.forEach((eid) => {
        const t = document.createElement('div');
        t.className = 'photo-thumb';
        t.style.backgroundImage = `url("/api/file/${eid}")`;
        row.insertBefore(t, addBtn);
      });
    }

    body.querySelector('#act-add-photo').addEventListener('click', async () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.addEventListener('change', async () => {
        const f = input.files && input.files[0];
        if (!f) return;
        if (f.size > 10 * 1024 * 1024) { UI.toast('图片别超过 10MB', 'warn'); return; }
        try {
          const up = await api.upload(f, 'evidence');
          evidenceIds.push(up.id);
          refreshPhotos();
        } catch (e) { UI.toast(e.message, 'err'); }
      });
      input.click();
    });

    let submitted = false;
    UI.sheet({
      title: '活动打卡',
      body,
      actions: [
        {
          label: '提交打卡',
          kind: 'primary big',
          async onClick(close) {
            if (submitted) return;
            submitted = true;
            evidenceText = body.querySelector('#act-text').value.trim();
            if (!evidenceText && !evidenceIds.length) {
              submitted = false;
              UI.toast('证据不能为空（文字或图片至少一个）', 'warn');
              return;
            }
            try {
              await api.post(`/api/activities/${activityId}/checkin`, { evidenceText, evidenceIds });
              close();
              UI.toast('打卡已提交，等学校审核', 'ok');
              ActivitiesPage.refresh();
            } catch (e) {
              submitted = false;
              UI.toast(e.message, 'err');
            }
          },
        },
      ],
    });
  },
};
