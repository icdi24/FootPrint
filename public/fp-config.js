/* 后端基址。
   自部署（前端与 Express 同源）时 window.FP_BACKEND_ORIGIN 未定义，行为与改造前一致；
   前端被单独静态托管（如 Qoder Sites）时由构建脚本注入后端地址。
   支持两种写法：绝对地址 https://api.example.com（跨源，需后端 CORS + 会话 cookie SameSite=None）
   与同站路径前缀 /functions/v1/app（同源，cookie 无需改造）。 */
window.FP = (() => {
  const origin = String(window.FP_BACKEND_ORIGIN || '').replace(/\/+$/, '');
  const absolute = /^https?:\/\//i.test(origin);
  const u = absolute ? new URL(origin) : null;
  const host = u ? u.host : '';
  const cross = absolute && host !== location.host;

  const wsProto = (proto) => (String(proto).toLowerCase().startsWith('https') ? 'wss://' : 'ws://');

  function url(path) { return origin + path; }

  function wsUrl(path) {
    if (!origin) return wsProto(location.protocol) + location.host + path;
    if (absolute) return wsProto(new URL(origin).protocol) + host + path;
    return wsProto(location.protocol) + location.host + origin + path;
  }

  return { origin, cross, url, wsUrl, cred: cross ? 'include' : 'same-origin' };
})();
