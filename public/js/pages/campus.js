// 校园积分：学校发放、兑换校内礼品。学生侧只读余额 + 浏览礼品 + 兑换。
// 从「我的」页入口打开（overlay）。
const CampusPage = {
  body: null,

  async open() {
    const body = document.createElement('div');
    body.className = 'campus-body';
    body.innerHTML = '<div class="page-loading">加载中…</div>';
    this.body = body;
    UI.sheet({ title: '校园积分', body, actions: [], onClose: () => { this.body = null; } });
    await this.refresh();
  },

  async refresh() {
    const body = this.body;
    if (!body) return;
    body.innerHTML = '<div class="page-loading">加载中…</div>';
    try {
      const [me, gifts] = await Promise.all([api.get('/api/campus/me'), api.get('/api/campus/gifts')]);
      this.draw(body, me, gifts);
    } catch (e) {
      body.innerHTML = `<div class="empty big"><div class="empty-emoji">😿</div><div>${UI.esc(e.message)}</div></div>`;
    }
  },

  draw(body, me, gifts) {
    const balance = me.balance;
    const redeemEnabled = !!gifts.redeemEnabled;
    const giftList = gifts.gifts || [];
    body.innerHTML = `
      <div class="hall-sec">
        <div class="campus-balance">我的校园积分 <b>${UI.fmtNum(balance)}</b></div>
      </div>

      <div class="hall-sec">
        <div class="hall-sec-title">校内礼品</div>
        ${giftList.length ? giftList.map((g) => this.giftCard(g, balance, redeemEnabled)).join('')
          : '<div class="empty small"><div class="empty-sub">暂时没有可兑换的礼品</div></div>'}
      </div>

      <div class="hall-sec">
        <div class="hall-sec-title">兑换记录</div>
        ${(me.redemptions || []).length ? me.redemptions.map((r) => this.redemptionRow(r)).join('')
          : '<div class="empty small"><div class="empty-sub">还没有兑换记录</div></div>'}
      </div>
    `;
    body.querySelectorAll('[data-redeem]').forEach((btn) => {
      btn.addEventListener('click', () => this.redeem(Number(btn.dataset.redeem)));
    });
  },

  giftCard(g, balance, redeemEnabled) {
    const enough = balance >= g.pointsCost;
    const stockText = g.stock === null ? '不限量' : `剩 ${g.stock} 件`;
    const actionBtn = redeemEnabled
      ? `<button class="btn ${enough ? 'primary' : 'ghost'}" data-redeem="${g.id}" ${enough ? '' : 'disabled'}>${enough ? '兑换' : '积分不足'}</button>`
      : '<button class="btn ghost" disabled>兑换暂未开放</button>';
    return `
      <div class="hall-card">
        <div class="hall-card-head">
          <span class="hall-avatar">${UI.esc(g.emoji)}</span>
          <div class="hall-who">
            <div class="hall-nick">${UI.esc(g.title)}</div>
            <div class="hall-time">${UI.fmtNum(g.pointsCost)} 积分 · ${stockText}</div>
          </div>
        </div>
        ${g.description ? `<div class="hall-note">${UI.esc(g.description)}</div>` : ''}
        <div class="hall-btn-row">${actionBtn}</div>
      </div>`;
  },

  redemptionRow(r) {
    const statusText = r.status === 'applied' ? '待学校确认' : r.status === 'done' ? '已发放' : '已取消';
    return `
      <div class="hall-invite">
        <span class="hall-avatar">${UI.esc(r.giftEmoji || '🎁')}</span>
        <div class="hall-who">
          <div class="hall-nick">${UI.esc(r.giftTitle || '（已下架）')}</div>
          <div class="hall-time">-${UI.fmtNum(r.pointsCharged)} 积分 · ${statusText}</div>
        </div>
      </div>`;
  },

  async redeem(giftId) {
    const yes = await UI.confirm('确认用校园积分兑换这件礼品？', { okLabel: '兑换' });
    if (!yes) return;
    try {
      await api.post(`/api/campus/gifts/${giftId}/redeem`);
      UI.toast('兑换成功，等学校确认发放', 'ok');
      this.refresh();
    } catch (e) { UI.toast(e.message, 'err'); }
  },
};
