// 荔行页（合并栏目）：顶部子页签 搭档 / 愿望单 / 小组，原三个栏目并入一个底部入口。
// 三个子视图直接调用 App.pages 里已注册模块的 render，原页面文件一行不改。
// 子页签选择存 App.state.usSub：切去别的栏目再切回保持；首次进入默认「搭档」。
const UsPage = {
  SUBS: [
    { key: 'partner', label: '搭档' },
    { key: 'wish', label: '愿望单' },
    { key: 'groups', label: '小组' },
  ],

  render(root) {
    if (!this.SUBS.some((s) => s.key === App.state.usSub)) App.state.usSub = 'partner';
    // 子页签复用愿望单「我的 / ta 的」的 freq-seg 视觉，不新造样式
    root.innerHTML = `
      <div class="wish-tabs freq-seg" role="tablist">
        ${this.SUBS.map((s) => `<button type="button" data-sub="${s.key}" role="tab"></button>`).join('')}
      </div>
      <div class="us-body"></div>
    `;
    const body = root.querySelector('.us-body');
    const tabs = Array.from(root.querySelectorAll('[data-sub]'));

    const paintTabs = () => {
      tabs.forEach((btn) => {
        const sub = this.SUBS.find((s) => s.key === btn.dataset.sub);
        const on = App.state.usSub === sub.key;
        btn.className = on ? 'on' : '';
        btn.setAttribute('aria-selected', String(on));
        btn.textContent = sub.label;
      });
    };

    const draw = () => {
      paintTabs();
      body.innerHTML = '';
      const page = App.pages[App.state.usSub];
      if (page) page.render(body);
    };

    tabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (App.state.usSub === btn.dataset.sub) return;
        App.state.usSub = btn.dataset.sub;
        draw();
      });
    });

    draw();
  },
};