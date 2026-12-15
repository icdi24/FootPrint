// 大目标：表单、详情弹层（整条路线 + 手改 + 和 zoowy 讨论）。
// 路线规则：未启动（planned）不进统计/「我们」页/首页；手改优先于 AI 重排；
// 重排只碰 planned；勾选候选 = 一次确认。
const BigGoalForm = {
  async open({ bigGoal, onSaved }) {
    const editing = !!bigGoal;
    const g = bigGoal || { title: '', emoji: '🏔️', description: '' };
    const EMOJIS = ['🏔️', '🚀', '🎓', '💼', '🏃', '📖', '🎸', '💻', '🏆', '🌱', '🎯', '✈️'];
    const body = document.createElement('div');
    body.className = 'goal-form';
    body.innerHTML = `
      <div class="gf-row gf-title-row">
        <div class="emoji-pick" id="bg-emoji">
          ${EMOJIS.map((e) => `<button type="button" data-e="${e}" class="${e === g.emoji ? 'on' : ''}">${e}</button>`).join('')}
        </div>
        <input id="bg-title" maxlength="40" placeholder="大目标名称，比如：找到 Agent 开发工程师的工作" value="${UI.esc(g.title)}"/>
      </div>
      <div class="gf-row">
        <label class="gf-label">描述（这段会作为背景给 zoowy 参考）</label>
        <textarea id="bg-desc" rows="3" maxlength="500" placeholder="想到哪写到哪：为什么想做、现在什么水平、大概多久想成">${UI.esc(g.description)}</textarea>
      </div>
    `;
    let emoji = g.emoji;
    body.querySelector('#bg-emoji').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-e]');
      if (!b) return;
      emoji = b.dataset.e;
      body.querySelectorAll('#bg-emoji button').forEach((x) => x.classList.toggle('on', x === b));
    });
    await UI.sheet({
      title: editing ? '编辑大目标' : '新建大目标',
      body,
      actions: [
        {
          label: editing ? '保存' : '创建',
          kind: 'primary',
          async onClick(close) {
            const title = body.querySelector('#bg-title').value.trim();
            const description = body.querySelector('#bg-desc').value.trim();
            if (!title) return UI.toast('先起个名字', 'err');
            try {
              if (editing) await api.patch(`/api/biggoals/${g.id}`, { title, emoji, description });
              else await api.post('/api/biggoals', { title, emoji, description });
              UI.toast(editing ? '已保存' : '大目标建好了 🏔️', 'ok');
              close();
              if (onSaved) onSaved();
            } catch (e) { UI.toast(e.message, 'err'); }
          },
        },
      ],
    });
  },
};

// 大目标详情：整条路线（含未启动）+ 进度条 + 手改/增删/调序 + 和 zoowy 讨论
const BG_PLAN_BADGE = {
  planned: { label: '未启动', cls: 'gray' },
  released: { label: '进行中', cls: 'active' },
  done: { label: '已达成', cls: 'achieved' },
};

const BigGoalDetail = {
  async open(bgId, { onChanged } = {}) {
    let data;
    try {
      data = await api.get(`/api/biggoals/${bgId}`);
    } catch (e) { return UI.toast(e.message, 'err'); }
    const bg = data.bigGoal;
    const changed = () => { this.open(bgId, { onChanged }); if (onChanged) onChanged(); };

    const body = document.createElement('div');
    body.className = 'bgd-body';
    const pct = Math.max(0, Math.min(100, Number(bg.progress) || 0));
    const statusText = { active: '推进中', done: '已达成', archived: '已归档' };
    body.innerHTML = `
      <div class="bgd-head">
        <div class="bgd-emoji">${UI.esc(bg.emoji)}</div>
        <div class="bgd-info">
          <div class="bgd-title">${UI.esc(bg.title)}</div>
          <div class="bgd-sub">${statusText[bg.status] || ''} · 客观 ${data.done}/${data.total} 个小目标达成</div>
        </div>
      </div>
      <div class="bgd-progress">
        <div class="bgd-bar"><i style="width:${pct}%"></i></div>
        <div class="bgd-pct-row">
          <b>${pct}%</b><span>zoowy 估的进度</span>
        </div>
        ${bg.progress_note ? `<div class="bgd-note">${UI.esc(bg.progress_note)}${bg.progress_at ? ` · ${UI.fmtTimeIso(bg.progress_at)}` : ''}</div>` : ''}
      </div>
      ${bg.description ? `<p class="bgd-desc">${UI.esc(bg.description)}</p>` : ''}
      <div class="bgd-list-title">整条路线（含未启动）</div>
      <div class="bgd-chain" id="bgd-chain">
        ${data.chain.length ? data.chain.map((g) => this.chainItem(g)).join('') : '<div class="gd-empty">还没有小目标，点「让荔子拆解」或「加个小目标」开始</div>'}
      </div>
    `;

    // 链上每项的操作（事件委托）：点击卡片主体打开详情；点击动作按钮执行动作
    body.querySelector('#bgd-chain').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-act]');
      const item = e.target.closest('.bgd-item');
      if (btn) {
        const goal = item && data.chain.find((g) => g.id === Number(item.dataset.id));
        if (!goal) return;
        const act = btn.dataset.act;
        if (act === 'edit') return this.editChainGoal(bgId, goal, changed);
        if (act === 'unbind') {
          const yes = await UI.confirm(`把「${UI.esc(goal.title)}」从路线里移出？<br/>目标本身不删，只是不再挂在路线上。`, { okLabel: '移出' });
          if (!yes) return;
          try {
            await api.delete(`/api/biggoals/${bgId}/goals/${goal.id}`);
            UI.toast('已移出路线', 'ok');
            changed();
          } catch (err) { UI.toast(err.message, 'err'); }
        }
        return;
      }
      // 点击卡片主体（非按钮）→ 打开小目标详情抽屉
      if (item && !e.target.closest('button')) {
        const goal = data.chain.find((g) => g.id === Number(item.dataset.id));
        if (goal) this.openChainDetail(bgId, goal, changed);
      }
    });

    UI.sheet({
      title: '大目标',
      body,
      actions: [
        { label: '和 zoowy 讨论', kind: 'primary', onClick: () => { ZoowyChat.open({ bigGoalId: bgId, title: bg.title, onApplied: changed }); } },
        { label: '✨ 让荔子拆解', onClick: () => { this.decomposePreview(bgId, changed); } },
        { label: '加个小目标', onClick: () => { this.addChainGoal(bgId, data.chain.length, changed); } },
        { label: '整体顺延 / 提前', onClick: () => { this.shiftSheet(bgId, changed); } },
        { label: '编辑', onClick: () => { BigGoalForm.open({ bigGoal: bg, onSaved: changed }); } },
      ],
    });
  },

  chainItem(g) {
    const badge = BG_PLAN_BADGE[g.plan_status] || BG_PLAN_BADGE.planned;
    const st = g.status;
    const stateLabel = st === 'achieved' ? '已达成 ✓' : st === 'reviewing' ? '待验收' : st === 'abandoned' ? '已放弃' : '';
    const editable = st !== 'achieved' && st !== 'abandoned' && st !== 'reviewing' && st !== 'archived';
    const overdue = g.planned_date && g.plan_status !== 'done' && st !== 'achieved' && g.planned_date < new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    return `
      <div class="bgd-item ${st === 'achieved' ? 'is-done' : ''}" data-id="${g.id}">
        <div class="bgd-item-main">
          <div class="bgd-item-title">${UI.esc(g.emoji || '🎯')} ${UI.esc(g.title)}</div>
          <div class="bgd-item-meta">
            ${g.planned_date ? `计划 ${UI.fmtDate(g.planned_date)}${overdue ? ' <b class="warn-txt">已逾期</b>' : ''}` : '未排日期'}
            · <span class="sc-badge ${badge.cls}">${badge.label}</span>
            ${stateLabel ? ` · ${stateLabel}` : ''}
          </div>
          ${g.accept_criteria ? `<div class="bgd-item-crit">${UI.esc(g.accept_criteria)}</div>` : ''}
        </div>
        ${editable ? `
        <div class="bgd-item-acts">
          <button class="sc-btn ghost" data-act="edit">改</button>
          ${g.plan_status === 'planned' ? '<button class="sc-btn ghost danger" data-act="unbind">移出</button>' : ''}
        </div>` : ''}
      </div>`;
  },

  // 小目标详情抽屉（点击卡片打开）
  openChainDetail(bgId, g, onChanged) {
    const statusBadge = {
      draft: { label: '草稿', cls: 'gray' },
      active: { label: '进行中', cls: 'active' },
      reviewing: { label: '已送审待验收', cls: 'reviewing' },
      achieved: { label: '已验收通过', cls: 'achieved' },
      abandoned: { label: '已放弃', cls: 'abandoned' },
      archived: { label: '已归档', cls: 'abandoned' },
    };
    const planBadge = { planned: '待解锁(计划中)', released: '进行中', done: '已达成' };
    const badge = statusBadge[g.status] || statusBadge.active;
    const editable = g.status === 'draft' || g.status === 'active';
    const readonlyHint = g.status === 'reviewing' ? '已送审等待对方验收，当前不可编辑'
      : g.status === 'achieved' ? '已验收通过，不可编辑'
      : (g.status === 'abandoned' || g.status === 'archived') ? '已结束，不可编辑' : '';

    const body = document.createElement('div');
    body.className = 'chain-detail-body';
    body.innerHTML = `
      <div class="cd-head">
        <div class="cd-emoji">${UI.esc(g.emoji || '🎯')}</div>
        <div class="cd-info">
          <div class="cd-title">${UI.esc(g.title)}</div>
          <span class="sc-badge ${badge.cls}">${badge.label}</span>
          ${g.plan_status ? ` · <span class="cd-plan">${planBadge[g.plan_status] || ''}</span>` : ''}
        </div>
      </div>
      <div class="cd-block">
        <div class="cd-label">说明</div>
        <p class="cd-text">${g.description ? UI.esc(g.description) : '暂无说明'}</p>
      </div>
      <div class="cd-block">
        <div class="cd-label">验收标准</div>
        <p class="cd-text">${g.accept_criteria ? UI.esc(g.accept_criteria) : '未填写'}</p>
      </div>
      <div class="cd-block">
        <div class="cd-label">计划时间</div>
        <p class="cd-text">${g.planned_date ? UI.fmtDate(g.planned_date) : '未设定'}</p>
      </div>
      ${readonlyHint ? `<div class="cd-readonly-hint">${UI.esc(readonlyHint)}</div>` : ''}
    `;

    const actions = [];
    if (editable) {
      actions.push({ label: '编辑', kind: 'primary', onClick: (close) => { close(); this.editChainGoalFromDetail(bgId, g, onChanged); } });
    }
    actions.push({ label: '关闭', onClick: (close) => close() });

    UI.sheet({ title: '小目标详情', body, actions });
  },

  // 从详情抽屉进入的编辑（成功后同时刷新详情和路线）
  editChainGoalFromDetail(bgId, g, onChanged) {
    const body = document.createElement('div');
    body.className = 'goal-form';
    body.innerHTML = `
      <div class="gf-row">
        <label class="gf-label">标题（必填）</label>
        <input id="dg-title" maxlength="30" value="${UI.esc(g.title)}"/>
      </div>
      <div class="gf-row">
        <label class="gf-label">说明</label>
        <textarea id="dg-desc" rows="3" maxlength="200" placeholder="补充说明（可选）">${UI.esc(g.description || '')}</textarea>
      </div>
      <div class="gf-row">
        <label class="gf-label">验收标准</label>
        <textarea id="dg-crit" rows="3" maxlength="500">${UI.esc(g.accept_criteria || '')}</textarea>
      </div>
      <div class="gf-row">
        <label class="gf-label">计划日期</label>
        <input id="dg-date" type="date" value="${g.planned_date || ''}"/>
      </div>
    `;
    UI.sheet({
      title: '编辑小目标',
      body,
      actions: [
        {
          label: '保存', kind: 'primary',
          async onClick(close) {
            const title = body.querySelector('#dg-title').value.trim();
            if (!title) return UI.toast('标题必填', 'err');
            const patch = {
              title,
              description: body.querySelector('#dg-desc').value.trim(),
              accept_criteria: body.querySelector('#dg-crit').value.trim(),
              planned_date: body.querySelector('#dg-date').value || undefined,
            };
            if (!patch.planned_date) delete patch.planned_date;
            try {
              await api.patch(`/api/biggoals/${bgId}/goals/${g.id}`, patch);
              UI.toast('已保存', 'ok');
              close();
              onChanged();
            } catch (e) { UI.toast(e.message, 'err'); }
          },
        },
      ],
    });
  },

  // ✨ 让荔子拆解：预览确认流
  async decomposePreview(bgId, onChanged) {
    UI.toast('荔子正在拆解…', 'warn');
    let preview;
    try {
      preview = await api.post(`/api/biggoals/${bgId}/decompose-preview`, {});
    } catch (e) {
      UI.toast(e.message || '荔子暂时走神了，请稍后重试', 'err');
      return;
    }
    if (!preview.steps || !preview.steps.length) {
      UI.toast('荔子这次没拆出步骤，请稍后重试', 'err');
      return;
    }

    // 默认全选，记录勾选状态
    const checked = new Set(preview.steps.map((s) => s.index));

    const body = document.createElement('div');
    body.className = 'decompose-preview';
    body.innerHTML = `
      <div class="dp-summary">${UI.esc(preview.summary || '')}</div>
      <div class="dp-tip">确认后将追加到路线末尾，保留全部已有小目标与验收记录</div>
      <div class="dp-steps">
        ${preview.steps.map((s) => `
          <div class="dp-step" data-idx="${s.index}">
            <label class="dp-check">
              <input type="checkbox" data-idx="${s.index}" ${checked.has(s.index) ? 'checked' : ''}/>
            </label>
            <div class="dp-step-main">
              <div class="dp-step-title">${UI.esc(s.title)}</div>
              ${s.description ? `<div class="dp-step-desc">${UI.esc(s.description)}</div>` : ''}
              <div class="dp-step-crit"><b>验收：</b>${UI.esc(s.accept_criteria || '未填写')}</div>
              <div class="dp-step-meta">计划 ${s.planned_date ? UI.fmtDate(s.planned_date) : '未设定'} · 预估 ${s.duration_min} 分钟</div>
            </div>
          </div>
        `).join('')}
      </div>
    `;

    // 勾选交互
    body.querySelectorAll('input[type=checkbox][data-idx]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const idx = Number(cb.dataset.idx);
        if (cb.checked) checked.add(idx); else checked.delete(idx);
      });
    });

    UI.sheet({
      title: '✨ 荔子拆解预览',
      body,
      actions: [
        {
          label: '取消', onClick: (close) => close(),
        },
        {
          label: '确认加入路线', kind: 'primary',
          async onClick(close) {
            const selected = preview.steps.filter((s) => checked.has(s.index));
            if (!selected.length) return UI.toast('请至少保留一个步骤', 'err');
            try {
              const r = await api.post(`/api/biggoals/${bgId}/decompose-confirm`, {
                draft_id: preview.draft_id,
                steps: selected,
              });
              UI.toast(`已加入 ${r.created_goals.length} 个小目标`, 'ok');
              close();
              onChanged();
            } catch (e) {
              UI.toast(e.message || '确认失败，请重试', 'err');
            }
          },
        },
      ],
    });
  },

  // 手改链上小目标（日期/标题/验收标准/顺序）
  editChainGoal(bgId, g, onChanged) {
    const body = document.createElement('div');
    body.className = 'goal-form';
    body.innerHTML = `
      <div class="gf-row">
        <label class="gf-label">名称</label>
        <input id="cg-title" maxlength="30" value="${UI.esc(g.title)}"/>
      </div>
      <div class="gf-row">
        <label class="gf-label">计划日期</label>
        <input id="cg-date" type="date" value="${g.planned_date || ''}"/>
      </div>
      <div class="gf-row">
        <label class="gf-label">验收标准</label>
        <textarea id="cg-crit" rows="3" maxlength="500">${UI.esc(g.accept_criteria || '')}</textarea>
      </div>
      <div class="gf-row">
        <label class="gf-label">顺序（1 = 最先做）</label>
        <input id="cg-order" type="number" min="1" value="${g.plan_order || 1}"/>
      </div>
      <div class="gf-hint">手改过的，zoowy 重排时默认不动</div>
    `;
    UI.sheet({
      title: '改路线上的小目标',
      body,
      actions: [
        {
          label: '保存', kind: 'primary',
          async onClick(close) {
            const patch = {};
            const title = body.querySelector('#cg-title').value.trim();
            const date = body.querySelector('#cg-date').value;
            const crit = body.querySelector('#cg-crit').value.trim();
            const order = Number(body.querySelector('#cg-order').value);
            if (title && title !== g.title) patch.title = title;
            if (date && date !== g.planned_date) patch.planned_date = date;
            if (crit !== (g.accept_criteria || '')) patch.accept_criteria = crit;
            if (Number.isInteger(order) && order !== g.plan_order) patch.plan_order = order;
            if (!Object.keys(patch).length) return close();
            try {
              await api.patch(`/api/biggoals/${bgId}/goals/${g.id}`, patch);
              UI.toast('已保存（手改优先）', 'ok');
              close();
              onChanged();
            } catch (e) { UI.toast(e.message, 'err'); }
          },
        },
      ],
    });
  },

  // 往链上加小目标：建新的（复用 StageGoalForm 再绑定）——这里给个轻表单直接建并挂链
  addChainGoal(bgId, chainLen, onChanged) {
    const tomorrow = new Date(Date.now() + 8 * 3600 * 1000 + 86400000).toISOString().slice(0, 10);
    const body = document.createElement('div');
    body.className = 'goal-form';
    body.innerHTML = `
      <div class="gf-row">
        <label class="gf-label">小目标名称</label>
        <input id="ag-title" maxlength="30" placeholder="比如：写完简历初稿"/>
      </div>
      <div class="gf-row">
        <label class="gf-label">计划日期</label>
        <input id="ag-date" type="date" value="${tomorrow}"/>
      </div>
      <div class="gf-row">
        <label class="gf-label">验收标准（必填）</label>
        <textarea id="ag-crit" rows="3" maxlength="500" placeholder="写成能被「是/否」回答的标准"></textarea>
      </div>
      <div class="gf-hint">建成即挂到路线末尾，未启动前不进统计、对方看不见</div>
    `;
    UI.sheet({
      title: '加个小目标',
      body,
      actions: [
        {
          label: '创建', kind: 'primary',
          async onClick(close) {
            const title = body.querySelector('#ag-title').value.trim();
            const date = body.querySelector('#ag-date').value;
            const crit = body.querySelector('#ag-crit').value.trim();
            if (!title) return UI.toast('起个名字', 'err');
            if (!crit) return UI.toast('验收标准必填', 'err');
            try {
              const created = await api.post('/api/goals', { type: 'stage', title, accept_criteria: crit, start_date: date });
              await api.post(`/api/biggoals/${bgId}/goals`, { goal_id: created.goal.id, planned_date: date, plan_order: chainLen + 1 });
              UI.toast('已挂到路线末尾', 'ok');
              close();
              onChanged();
            } catch (e) { UI.toast(e.message, 'err'); }
          },
        },
      ],
    });
  },

  // 整体顺延 / 提前
  shiftSheet(bgId, onChanged) {
    const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const body = document.createElement('div');
    body.className = 'goal-form';
    body.innerHTML = `
      <div class="gf-row">
        <label class="gf-label">从哪天起</label>
        <input id="sh-date" type="date" value="${today}"/>
      </div>
      <div class="gf-row">
        <label class="gf-label">挪几天（负数 = 提前）</label>
        <div class="gf-inline">
          <button type="button" class="step-btn" id="sh-minus">−</button>
          <input id="sh-days" type="number" value="7"/>
          <button type="button" class="step-btn" id="sh-plus">+</button>
        </div>
      </div>
      <div class="gf-hint">只挪「未启动」的；已进行中 / 待验收 / 已达成的不动</div>
    `;
    const daysInput = body.querySelector('#sh-days');
    body.querySelector('#sh-minus').addEventListener('click', () => daysInput.value = Number(daysInput.value || 0) - 1);
    body.querySelector('#sh-plus').addEventListener('click', () => daysInput.value = Number(daysInput.value || 0) + 1);
    UI.sheet({
      title: '整体顺延 / 提前',
      body,
      actions: [
        {
          label: '挪', kind: 'primary',
          async onClick(close) {
            const days = Number(daysInput.value);
            const from = body.querySelector('#sh-date').value;
            if (!days) return UI.toast('填个非零天数', 'err');
            try {
              const r = await api.post(`/api/biggoals/${bgId}/shift`, { from_date: from, days });
              UI.toast(`挪了 ${r.moved} 项`, 'ok');
              close();
              onChanged();
            } catch (e) { UI.toast(e.message, 'err'); }
          },
        },
      ],
    });
  },
};

