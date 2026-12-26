// 私聊 WebSocket 客户端：登录后常驻连接，接收新消息推送并更新未读红点。
const Chat = (() => {
  let ws = null;
  let timer = null;
  let retry = 0;
  let revision = 0;
  let owner;
  let generation;

  function connect() {
    const uid = App.state.me?.id;
    if (!uid) return;
    if (owner !== uid || generation !== api.generation) disconnect();
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    clearTimeout(timer);
    owner = uid;
    generation = api.generation;
    const sameAccount = () => owner === App.state.me?.id && generation === api.generation;
    const socket = ws = new WebSocket(FP.wsUrl('/ws'));
    const current = () => ws === socket && sameAccount();
    socket.onopen = () => {
      if (!current()) return;
      if (retry) {
        if (ChatSheet.active && !ChatSheet.active.retired) ChatSheet.active.refresh();
        else refreshBadge();
      }
      retry = 0;
    };
    socket.onmessage = ev => {
      if (!current()) return;
      let data;
      try { data = JSON.parse(ev.data); } catch (_) { return; }
      onWsMessage(data);
    };
    socket.onerror = () => {};
    socket.onclose = ev => {
      if (!current()) return;
      ws = null;
      if (ev.code === 4401) { App.showAuth(); return; }
      retry = Math.min(retry + 1, 5);
      timer = setTimeout(() => {
        if (sameAccount()) connect();
      }, Math.min(1000 * 2 ** retry, 30000));
    };
  }

  function disconnect() {
    clearTimeout(timer);
    owner = null;
    retry = 0;
    revision++;
    const previous = ws;
    ws = null;
    previous?.close();
  }

  // A closed or mismatched window has no trusted pair for a push. Ask for the
  // current unread count, and discard it if a window opened or a newer event arrived.
  async function refreshBadge() {
    const request = ++revision;
    const active = ChatSheet.active;
    const uid = App.state.me?.id;
    const started = api.generation;
    try {
      const d = await api.get('/api/chat');
      if (request === revision && started === api.generation && uid === App.state.me?.id &&
          active === ChatSheet.active && Number.isInteger(d.unread)) App.setChatUnread(d.unread);
    } catch (_) { /* Keep the last confirmed count. */ }
  }

  function onWsMessage(data) {
    if (!data?.message || !['message', 'pair_message'].includes(data.type)) return;
    if ((data.type === 'pair_message' || data.pairId !== undefined) &&
        (!Number.isSafeInteger(data.pairId) || data.pairId <= 0)) return;
    const uid = App.state.me?.id;
    if (!uid) return;
    if (data.message.senderId !== uid) revision++;
    if (ChatSheet.active?.receive(data)) return;
    if (data.message.senderId !== uid) refreshBadge();
  }

  window.addEventListener('footprint:auth-change', disconnect);
  return { connect, disconnect, onWsMessage, refreshBadge, badgeRevision: () => revision };
})();
