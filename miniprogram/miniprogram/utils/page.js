const auth = require('./auth');
function signedIn() { if (auth.getToken()) return true; wx.reLaunch({ url: '/pages/login/login' }); return false; }
function confirm(title, content) { return new Promise(resolve => wx.showModal({ title, content, success: r => resolve(r.confirm), fail: () => resolve(false) })); }
function prompt(title, content = '') { return new Promise(resolve => wx.showModal({ title, editable: true, content, success: r => resolve(r.confirm ? r.content : null), fail: () => resolve(null) })); }
module.exports = { signedIn, confirm, prompt };
