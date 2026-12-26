// 搭子私聊弹层：打开拉历史 → 发送 → WebSocket 实时收到新消息。样式复用 .zc-* 聊天 UI。
function chatBubble(m) {
  const mine = App.state.me && m.senderId === App.state.me.id;
  if (mine) {
    return `<div class="zc-msg me"><div class="zc-text">${UI.esc(m.content)}</div></div>`;
  }
  const avatar = ChatSheet.partner ? ChatSheet.partner.avatar : '🐾';
  return `<div class="zc-msg"><div class="zc-avatar">${UI.esc(avatar)}</div><div class="zc-text">${UI.esc(m.content)}</div></div>`;
}

const ChatSheet = {
  get isOpen() { return !!this.active; },

  async open(partner = App.state.partner, pairId, origin) {
    if (this.active || !App.state.me || !Number.isSafeInteger(partner?.id) || partner.id <= 0) return;
    const uid = App.state.me.id;
    const generation = api.generation;
    const session = { initialFrames: [] };
    this.active = session;
    this.partner = partner;
    this.messages = [];

    const body = document.createElement('div');
    body.className = 'zc-body';
    body.innerHTML = `
      <div class="zc-list" id="chat-list"><div class="zp-loading">加载中…</div></div>
      <div class="zc-input-row">
        <textarea id="chat-input" rows="1" maxlength="2000" placeholder="给 ta 发条消息…"></textarea>
        <button class="btn primary" id="chat-send">发</button>
      </div>
    `;
    const list = body.querySelector('#chat-list');
    const input = body.querySelector('#chat-input');
    const sendBtn = body.querySelector('#chat-send');
    input.disabled = sendBtn.disabled = true;
    const close = () => {
      if (this.active !== session) return;
      this.active = null;
      this.partner = null;
      this.messages = [];
      input.value = '';
      list.innerHTML = '';
    };
    const retire = () => {
      if (this.active !== session || session.retired) return;
      session.retired = true;
      input.value = '';
      input.disabled = sendBtn.disabled = true;
      this.messages = [];
      list.innerHTML = '<div class="zp-err">会话已变化，请返回搭档页重新打开私聊</div>';
    };
    session.retire = retire;
    const current = () => {
      if (this.active !== session || session.retired) return false;
      if (generation !== api.generation || App.state.me?.id !== uid ||
          (origin ? !origin.isConnected : App.state.partner && App.state.partner.id !== partner.id)) {
        retire();
        return false;
      }
      return true;
    };
    const fail = (e, quiet = false) => {
      if (!current()) return;
      if (e.status === 409 || e.code === 'CHAT_PAIR_CHANGED') retire();
      else if (!quiet) UI.toast(e.message, 'err');
    };
    const valid = m => Number.isSafeInteger(m?.id) && m.id > 0 &&
      (m.senderId === uid || m.senderId === partner.id);
    const merge = (rows, prepend = false) => {
      const byId = new Map([...this.messages, ...rows].map(m => [m.id, m]));
      this.messages = [...byId.values()].sort((a, b) => a.id - b.id);
      const prevHeight = list.scrollHeight;
      list.innerHTML = this.messages.length ? this.messages.map(chatBubble).join('')
        : '<div class="zc-empty">还没聊过，跟 ta 说点什么吧。</div>';
      list.scrollTop = prepend ? list.scrollHeight - prevHeight : list.scrollHeight;
    };

    let expected;
    let readSeq = 0;
    const read = async id => {
      const seq = ++readSeq;
      const revision = Chat.badgeRevision();
      try {
        await api.post('/api/chat/read', { upToId: id, ...expected });
        if (current() && seq === readSeq && revision === Chat.badgeRevision()) App.setChatUnread(0);
      } catch (e) { fail(e, true); }
    };
    session.receive = frame => {
      if (!current()) return false;
      if (!expected) {
        session.initialFrames.push(frame);
        return true;
      }
      const m = frame.message;
      if (frame.pairId !== expected.expectedPairId || !valid(m)) return false;
      if (!this.messages.some(row => row.id === m.id)) {
        merge([m]);
        if (m.senderId === partner.id) read(m.id);
      }
      return true;
    };

    let fetchSeq = 0;
    session.refresh = async () => {
      const seq = ++fetchSeq;
      try {
        const d = await api.get('/api/chat');
        if (!current() || seq !== fetchSeq) return;
        // Legacy snapshots omit pairId. Do not silently downgrade an already bound window.
        if (d.partner?.id !== partner.id ||
            (d.pairId !== undefined && (!Number.isSafeInteger(d.pairId) || d.pairId <= 0 ||
              (pairId != null && pairId !== d.pairId))) ||
            (expected && expected.expectedPairId !== d.pairId) || !(d.messages || []).every(valid)) {
          return retire();
        }
        expected = { expectedPartnerId: partner.id };
        if (d.pairId !== undefined) expected.expectedPairId = d.pairId;
        this.partner = d.partner;
        merge(d.messages || []);
        input.disabled = false;
        sendBtn.disabled = sending;
        const incoming = this.messages.filter(m => m.senderId === partner.id).at(-1);
        if (incoming) read(incoming.id);
        for (const frame of session.initialFrames.splice(0)) {
          if (!session.receive(frame) && frame.message.senderId !== uid) Chat.refreshBadge();
        }
      } catch (e) {
        if (!current() || seq !== fetchSeq) return;
        if (!expected) list.innerHTML = `<div class="zp-err">${UI.esc(e.message)}</div>`;
        fail(e);
      }
    };

    let sending = false;
    const send = async () => {
      if (!current() || !expected || sending) return;
      const draft = input.value;
      const content = draft.trim();
      if (!content) return;
      sending = sendBtn.disabled = true;
      try {
        const r = await api.post('/api/chat/messages', { content, ...expected });
        if (!current()) return;
        if (!valid(r.message) || r.message.senderId !== uid) return retire();
        merge([r.message]);
        if (input.value === draft) input.value = '';
      } catch (e) { fail(e); }
      finally {
        sending = false;
        if (current()) {
          sendBtn.disabled = false;
          input.focus();
        }
      }
    };
    sendBtn.addEventListener('click', send);
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    });
    let paging = false;
    list.addEventListener('scroll', async () => {
      if (!current() || !expected || paging || list.scrollTop !== 0 || !this.messages.length) return;
      paging = true;
      const query = new URLSearchParams({ before: this.messages[0].id, limit: 40, ...expected });
      try {
        const d = await api.get('/api/chat/messages?' + query);
        if (!current() || !d.messages?.length) return;
        if (!d.messages.every(valid)) return retire();
        merge(d.messages, true);
      } catch (e) { fail(e, true); }
      finally { paging = false; }
    });

    // sheet resolves at close, before the exit animation and delayed onClose callback.
    UI.sheet({
      title: `和 ${UI.esc(partner.nickname || partner.username)} 私聊`,
      body, actions: [], onClose: close,
    }).then(close);
    await session.refresh();
  },
};

window.addEventListener('footprint:auth-change', () => ChatSheet.active?.retire());
