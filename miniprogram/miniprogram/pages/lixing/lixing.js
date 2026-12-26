const tabbar = require('../../utils/tabbar');
const auth = require('../../utils/auth');

Page({
  data: { sub: 'partner', guest: true, wishSwiping: false },
  onShow() {
    tabbar.sync(this, 2);
    const guest = !auth.getToken();
    this.setData({ guest, wishSwiping: !guest && this.data.wishSwiping });
  },
  tab(e) {
    const sub = e.currentTarget.dataset.sub;
    if (sub !== this.data.sub) this.setData({ sub, wishSwiping: false });
  },
  onWishSwipe(e) {
    if (!this.data.guest && this.data.sub === 'wish') this.setData({ wishSwiping: e.detail.open });
  },
  gate() { this.selectComponent('#lizi').open(); },
  login(e) { wx.navigateTo({ url: '/pages/login/login?mode=' + e.currentTarget.dataset.mode }); },
  open(e) { wx.navigateTo({ url: '/pages/' + e.currentTarget.dataset.page + '/' + e.currentTarget.dataset.page }); },
});
