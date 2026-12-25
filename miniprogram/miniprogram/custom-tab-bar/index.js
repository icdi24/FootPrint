Component({
  data: { selected: 0, hidden:false, tabs: [
    { text: '首页', url: '/pages/schedule/schedule' },
    { text: '目标', url: '/pages/goals/goals' },
    { text: '荔行', url: '/pages/lixing/lixing' },
    { text: '我的', url: '/pages/me/me' }
  ] },
  lifetimes:{attached(){this.syncRoute();}},
  pageLifetimes: { show() { this.syncRoute(); } },
  methods: {
    syncRoute(){const pages=getCurrentPages(),page=pages[pages.length-1];if(!page)return;const selected=this.data.tabs.findIndex(t=>t.url==='/'+page.route);if(selected>=0)this.setData({selected});require('../utils/tabbar').sync(page,selected>=0?selected:undefined);},
    switchTab(e) { const index = Number(e.currentTarget.dataset.index);if(!this.data.tabs[index])return;wx.switchTab({ url: this.data.tabs[index].url,success:()=>this.syncRoute(),fail:()=>this.syncRoute() }); }
  }
});
