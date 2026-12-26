// 请求封装：注入 Bearer 头、统一 401 跳登录、错误 toast。
const auth = require('./auth');
const { BASE_URL } = require('../config');

function request(method, path, data, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const token = auth.getToken();
    wx.request({
      url: BASE_URL + path,
      method,
      data: data || {},
      timeout,
      header: Object.assign(
        { 'Content-Type': 'application/json' },
        token ? { Authorization: 'Bearer ' + token } : {}
      ),
      success(res) {
        if (token !== auth.getToken()) {
          const err = new Error('登录状态已变化，请刷新');
          err.code = 'session_changed';
          reject(err);
          return;
        }
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data);
          return;
        }
        if (res.statusCode === 401) {
          auth.clear();
          const pages = getCurrentPages();
          const cur = pages.length ? pages[pages.length - 1].route : '';
          if (cur !== 'pages/login/login') {
            wx.reLaunch({ url: '/pages/login/login' });
          }
        }
        const msg = (res.data && res.data.error) || `请求失败（${res.statusCode}）`;
        const err = new Error(msg);
        err.status = res.statusCode;
        if (path.startsWith('/api/chat')) err.code = res.data && res.data.code;
        reject(err);
      },
      fail() {
        reject(new Error('网络不通，检查服务是否在跑'));
      },
    });
  });
}

module.exports = {
  get: (path) => request('GET', path),
  post: (path, data, timeout) => request('POST', path, data, timeout),
  put: (path, data) => request('PUT', path, data),
  patch: (path, data) => request('PATCH', path, data),
  del: (path) => request('DELETE', path),
  BASE_URL,
};
