// token 本地持久化：登录后由后端响应返回，后续请求走 Authorization: Bearer 头。
const TOKEN_KEY = 'lcb_token';
const USER_KEY = 'lcb_user';

function setSession(token, expiresAt, user) {
  wx.setStorageSync(TOKEN_KEY, token || '');
  if (expiresAt) wx.setStorageSync('lcb_expires', expiresAt);
  if (user) wx.setStorageSync(USER_KEY, user);
}

function getToken() {
  return wx.getStorageSync(TOKEN_KEY) || '';
}

function getUser() {
  return wx.getStorageSync(USER_KEY) || null;
}

// 仅更新用户资料；会话 token 由 setSession / clear 管理。
function setUser(user) {
  wx.setStorageSync(USER_KEY, user);
}

function clearUser() {
  wx.removeStorageSync(USER_KEY);
}

function clear() {
  wx.removeStorageSync(TOKEN_KEY);
  wx.removeStorageSync('lcb_expires');
  wx.removeStorageSync(USER_KEY);
}

module.exports = { setSession, getToken, getUser, setUser, clearUser, clear };
