// 小组：我的小组 + 搜索公开小组 + 建组入口。单组详情见 group.js 的 GroupDetail。
const ORG_TYPE_LABEL = { class: '班级', club: '社团', college: '学院' };
const GroupsPage = {
  async render(root) {
    if (App.isGuest()) {
      root.innerHTML = `<section class="sec">${UI.guestPrompt({ emoji: '🏕️', title: '登录后才能加入小组', sub: '和一群人朝同一个目标打卡，看小组整体进度' })}</section>`;
      UI.bindAuthEntry(root);
      return;
    }
    root.innerHTML = '<div class="page-loading">加载中…</div>';
    let data;
    try {
      data = await api.get('/api/groups/mine');
    } catch (e) {
      root.innerHTML = `<div class="empty big"><div class="empty-emoji">😿</div><div>${UI.esc(e.message)}</div><button class="btn primary" id="retry">重试</button></div>`;
      root.querySelector('#retry').addEventListener('click', () => GroupsPage.render(root));
      return;
    }
    const groups = data.groups;
    root.innerHTML = `
      <header class="page-head home-head">
        <div>
          <div class="hello">🏕️ 小组</div>
          <div class="date-line">和一群人朝同一个目标打卡</div>
        </div>
      </header>

      <section class="sec">
        <div class="sec-head"><h2>我的小组</h2>${groups.length ? `<span class="sec-count">${groups.length} 个</span>` : ''}</div>
        ${groups.length ? groups.map((g) => this.groupCard(g)).join('') : `
          <div class="empty">
            <div class="empty-emoji">🏕️</div>
            <div class="empty-title">还没加入任何小组</div>
            <div class="empty-sub">建一个，或搜一个公开小组申请加入</div>
          </div>`}
        <button class="btn primary" id="create-group" style="width:100%;margin-top:8px">${window.icon('plus')} 建小组</button>
      </section>

      <section class="sec">
        <div class="sec-head"><h2>搜索公开小组</h2></div>
        <input id="group-search" class="text-input" placeholder="输入小组名搜索…" autocomplete="off" />
        <div id="search-results"></div>
      </section>
    `;

    root.querySelector('#create-group').addEventListener('click', () => this.createSheet());
    root.querySelectorAll('[data-group]').forEach((el) => {
      el.setAttribute('role', 'button');
      el.addEventListener('click', () => GroupDetail.open(Number(el.dataset.group), { onChanged: () => GroupsPage.render(root) }));
    });

    const searchInput = root.querySelector('#group-search');
    searchInput.addEventListener('input', UI.debounce(async () => {
      const q = searchInput.value.trim();
      const box = root.querySelector('#search-results');
      if (!q) { box.innerHTML = ''; return; }
      box.innerHTML = '<div class="zp-loading">搜索中…</div>';
      let res;
      try {
        res = await api.get(`/api/groups/search?q=${encodeURIComponent(q)}`);
      } catch (e) {
        box.innerHTML = `<div class="zp-err">${UI.esc(e.message)}</div>`;
        return;
      }
      box.innerHTML = res.groups.length
        ? res.groups.map((g) => this.searchCard(g)).join('')
        : '<div class="empty small"><div class="empty-sub">没有找到匹配的小组</div></div>';
      box.querySelectorAll('[data-apply]').forEach((btn) => {
        btn.addEventListener('click', () => this.apply(Number(btn.dataset.apply), box));
      });
    }, 300));
  },

  groupCard(g) {
    return `
      <div class="hall-card" data-group="${g.id}">
        <div class="hall-card-head">
          <span class="hall-avatar">${UI.esc(g.emoji)}</span>
          <div class="hall-who">
            <div class="hall-nick">${UI.esc(g.name)}${g.isOfficial ? ' 🏛️' : ''}</div>
            <div class="hall-time">${g.orgType ? (ORG_TYPE_LABEL[g.orgType] || g.orgType) + ' · ' : ''}${g.memberCount} 人 · ${g.myRole === 'owner' ? '组长' : '成员'}</div>
          </div>
        </div>
        ${g.description ? `<div class="hall-note">${UI.esc(g.description)}</div>` : ''}
      </div>`;
  },

  searchCard(g) {
    return `
      <div class="hall-card">
        <div class="hall-card-head">
          <span class="hall-avatar">${UI.esc(g.emoji)}</span>
          <div class="hall-who">
            <div class="hall-nick">${UI.esc(g.name)}</div>
            <div class="hall-time">${g.memberCount} 人</div>
          </div>
        </div>
        ${g.description ? `<div class="hall-note">${UI.esc(g.description)}</div>` : ''}
        <div class="hall-btn-row"><button class="btn primary" data-apply="${g.id}">申请加入</button></div>
      </div>`;
  },

  async apply(groupId, box) {
    const body = document.createElement('div');
    body.innerHTML = `<label class="gf-label">申请附言（选填，最多 200 字）</label><textarea id="g-msg" class="text-input" rows="2" maxlength="200" placeholder="简单介绍一下自己"></textarea>`;
    UI.sheet({
      title: '申请加入',
      body,
      actions: [
        { label: '取消', onClick: (c) => c() },
        {
          label: '提交申请', kind: 'primary', async onClick(close) {
            const message = body.querySelector('#g-msg').value.trim();
            try {
              await api.post(`/api/groups/${groupId}/apply`, { message });
              close();
              UI.toast('申请已提交，等组长通过', 'ok');
              if (box) box.innerHTML = '';
            } catch (e) { UI.toast(e.message, 'err'); }
          },
        },
      ],
    });
  },

  createSheet() {
    const body = document.createElement('div');
    body.innerHTML = `
      <label class="gf-label">组名（1–40 字）</label>
      <input id="g-name" class="text-input" maxlength="40" placeholder="比如：考研冲刺组" />
      <label class="gf-label">小组图标（emoji）</label>
      <input id="g-emoji" class="text-input" maxlength="8" value="🏕️" />
      <label class="gf-label">一句话介绍（选填）</label>
      <textarea id="g-desc" class="text-input" rows="2" maxlength="500"></textarea>
      <label class="gf-label"><input type="checkbox" id="g-public" checked /> 公开（可被搜索申请）</label>
    `;
    UI.sheet({
      title: '建小组',
      body,
      actions: [
        { label: '取消', onClick: (c) => c() },
        {
          label: '创建', kind: 'primary', async onClick(close) {
            const name = body.querySelector('#g-name').value.trim();
            const emoji = body.querySelector('#g-emoji').value.trim() || '🏕️';
            const description = body.querySelector('#g-desc').value.trim();
            const isPublic = body.querySelector('#g-public').checked;
            if (!name) return UI.toast('组名不能为空', 'err');
            try {
              await api.post('/api/groups', { name, emoji, description, isPublic });
              close();
              UI.toast('小组已创建', 'ok');
              App.showTab('groups');
            } catch (e) { UI.toast(e.message, 'err'); }
          },
        },
      ],
    });
  },
};
