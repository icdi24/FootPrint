// Shared by mobile and desktop Web. All slot calculations and writes live on the server.
(() => {
  const dateTime = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const formatClock = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  const formatSlot = (slot) => slot ? `${slot.date} ${formatClock(slot.start)}–${formatClock(slot.start + slot.minutes)}` : '未安排';
  let connection;
  let dialog;
  let badge;
  let notificationVersion = 0;
  let authChanging = false;
  let inboxSink = null;   // 当前打开的站内提醒页的唯一更新入口
  let lastInbox = null;   // 最近一次成功读取的提醒数据，角标与弹窗共用
  let inboxDataVersion = 0; // 显式操作成功后递增，阻止旧轮询覆盖新状态
  const active = () => !authChanging && connection?.active();

  function element(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value != null) node.textContent = value;
    return node;
  }

  function button(label, handler, primary = false) {
    const node = element('button', primary ? 'fp-schedule-button primary' : 'fp-schedule-button', label);
    node.type = 'button';
    node.addEventListener('click', handler);
    return node;
  }

  function request(method, path, payload) {
    return connection.api[method](connection.prefix + path, payload);
  }

  function close() {
    if (!dialog) return;
    inboxSink = null;
    dialog.close();
    dialog.remove();
    dialog = null;
  }

  function open(tab) {
    if (!active()) return;
    close();
    const modal = element('dialog', 'fp-schedule-dialog');
    modal.setAttribute('aria-labelledby', 'fp-schedule-heading');
    dialog = modal;
    const heading = element('h2', '', '排程助手');
    heading.id = 'fp-schedule-heading';
    const header = element('div', 'fp-schedule-header');
    const closeButton = button('关闭', close);
    header.append(heading, closeButton);
    const nav = element('nav', 'fp-schedule-actions');
    nav.setAttribute('aria-label', '排程助手选项');
    const status = element('p', 'fp-schedule-status');
    status.setAttribute('role', 'status');
    const content = element('div', 'fp-schedule-content');
    modal.append(header, nav, status, content);
    document.body.append(modal);
    modal.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
    modal.showModal();

    const current = () => modal === dialog;
    const selected = new Set();
    let busy = false;
    let planner;
    let inboxTabActive = false;
    let inboxView = null;
    let listHost = null;

    async function run(work, loading) {
      if (!current() || busy) return;
      notificationVersion++; // 用户操作优先：使先前发出的轮询结果失效
      busy = true;
      nav.inert = true;
      content.inert = true;
      modal.setAttribute('aria-busy', 'true');
      status.textContent = loading || '';
      try {
        await work();
      } catch (error) {
        if (current()) status.textContent = error.message || '操作失败，请重试';
      } finally {
        if (current()) {
          busy = false;
          nav.inert = false;
          content.inert = false;
          modal.removeAttribute('aria-busy');
        }
      }
    }

    const planTab = button('安排待办', () => loadPlan());
    const inboxTab = button('站内提醒', () => loadInbox());
    nav.append(planTab, inboxTab);

    function selectTab(next) {
      inboxTabActive = next === 'inbox';
      planTab.setAttribute('aria-pressed', String(next === 'plan'));
      inboxTab.setAttribute('aria-pressed', String(next === 'inbox'));
    }

    function tell(message) {
      if (current()) status.textContent = message;
    }

    async function reloadPlan() {
      planner = await request('get', '/schedule/assistant');
      if (current()) renderPlan();
    }

    function loadPlan() {
      return run(async () => {
        await reloadPlan();
        tell('');
      }, '正在读取你的待办…');
    }

    async function showReceipt(receipt, committed) {
      tell(`${committed}，正在刷新日程…`);
      let refreshed;
      try {
        refreshed = active() && await connection.refresh();
      } catch {
        refreshed = false;
      }
      void refreshNotifications();
      if (!current()) return;
      renderReceipt(receipt);
      if (refreshed === false) {
        tell(`${committed}，首页刷新失败。`);
        content.append(button('重试刷新日程', () => run(() => showReceipt(receipt, committed))));
        return;
      }
      tell(receipt.status === 'undone' ? '已撤销这次排程。' : '已应用这次排程。');
    }

    function undoPlan() {
      return run(async () => {
        const result = await request('post', `/schedule/assistant/previews/${planner.latest.id}/undo`, {});
        await showReceipt(result, '排程已撤销');
      }, '正在撤销…');
    }

    function renderPlan() {
      selectTab('plan');
      content.replaceChildren();
      content.append(element('p', '', `最多选择 ${planner.maxSelection} 条待办。按上海时间计算空档。`));
      const list = element('ul', 'fp-schedule-list');
      for (const item of planner.items) {
        if (item.reason) selected.delete(item.id);
        const row = element('li');
        const label = element('label', 'fp-schedule-choice');
        const input = element('input');
        input.type = 'checkbox';
        input.disabled = Boolean(item.reason);
        input.checked = selected.has(item.id);
        const labelText = element('span');
        labelText.append(element('strong', '', item.title));
        labelText.append(element('small', '', [
          `${item.minutes} 分钟`, formatSlot(item.from), item.dueDate ? `截止 ${item.dueDate}` : '',
          item.overdue ? '已逾期' : '', item.reason,
        ].filter(Boolean).join(' · ')));
        label.append(input, labelText);
        row.append(label);
        input.addEventListener('change', () => {
          if (input.checked && selected.size === planner.maxSelection) {
            input.checked = false;
            tell(`最多选择 ${planner.maxSelection} 条待办。`);
            return;
          }
          if (input.checked) selected.add(item.id);
          else selected.delete(item.id);
          previewButton.disabled = !selected.size;
          tell('');
        });
        if (item.adjustable) row.append(button(item.fixed ? '允许重排' : '固定安排', () => run(async () => {
          await request('patch', `/schedule/blocks/${item.blockId}`, { fixed: !item.fixed, revision: item.blockRevision });
          await reloadPlan();
          tell(item.fixed ? '现在可选中这条待办重排。' : '已固定这条安排。');
        })));
        list.append(row);
      }
      // Remove IDs that disappeared since the list was last shown.
      const available = new Set(planner.items.filter((item) => !item.reason).map((item) => item.id));
      for (const id of selected) if (!available.has(id)) selected.delete(id);
      if (list.children.length) content.append(list);
      else content.append(element('p', '', '还没有未完成的待办。'));
      const actions = element('div', 'fp-schedule-actions');
      const previewButton = button('预览方案', () => run(async () => {
        const proposal = await request('post', '/schedule/assistant/previews', { todoIds: [...selected] });
        if (current()) renderProposal(proposal);
        tell('');
      }, '正在计算空档…'), true);
      previewButton.disabled = !selected.size;
      actions.append(previewButton);
      if (planner.latest) actions.append(button('撤销最近应用', undoPlan));
      content.append(actions);
    }

    function renderProposal(proposal) {
      content.replaceChildren();
      content.append(element('p', '', '预览保留 15 分钟。确认前请核对每条待办的原安排和新安排。'));
      content.append(button('返回修改选择', loadPlan));
      for (const option of proposal.options) {
        const section = element('section', 'fp-schedule-option');
        section.append(element('h3', '', option.label));
        if (!option.changes.length && !option.unplaced.length) section.append(element('p', '', '维持原安排'));
        const rows = element('ul', 'fp-schedule-list');
        for (const change of option.changes) {
          const row = element('li');
          row.append(element('strong', '', change.title));
          const next = change.deferredUntil ? `暂缓至 ${change.deferredUntil}，留在待排列表` : formatSlot(change.to);
          row.append(element('p', '', `${formatSlot(change.from)} → ${next}`));
          if (change.afterDeadline) row.append(element('small', '', `新时段晚于 ${change.dueDate} 截止日`));
          rows.append(row);
        }
        for (const item of option.unplaced) {
          const row = element('li');
          row.append(element('strong', '', item.title), element('p', '', `${formatSlot(item.from)} · ${item.reason}`));
          rows.append(row);
        }
        section.append(rows);
        if (option.changes.length) section.append(button(`确认${option.label}`, () => run(async () => {
          const result = await request('post', `/schedule/assistant/previews/${proposal.id}/confirm`, { option: option.key });
          selected.clear();
          planner.latest = result;
          await showReceipt(result, '排程已应用');
        }, '正在应用…'), true));
        content.append(section);
      }
    }

    function renderReceipt(receipt) {
      content.replaceChildren(button('返回待办', loadPlan));
      if (receipt.status === 'applied') content.append(button('撤销这次排程', undoPlan));
    }

    function inboxSignature(inbox, settings) {
      const items = (list) => (list || []).map((x) =>
        [x.id, x.revision, x.title, x.snoozedUntil || '', x.dueAt, x.overdue].join('|')).join(';');
      const blocks = (settings?.blocks || []).map((b) => [b.id, b.revision, b.remind].join('|')).join(';');
      return [inbox.enabled, items(inbox.reminders), items(inbox.snoozed), blocks].join('##');
    }

    function fillInboxLists(inbox, settings) {
      const sig = inboxSignature(inbox, settings);
      if (!rebuildLists && listHost && listHost.dataset.sig === sig) return; // 内容未变，保留滚动/展开/焦点
      const scrollTop = content.scrollTop;
      const focusKey = document.activeElement?.dataset?.focusKey;
      listHost.replaceChildren();
      if (!inbox.enabled) {
        listHost.dataset.sig = sig;
        content.scrollTop = scrollTop;
        return;
      }
      for (const [name, reminders] of [['到期和逾期', inbox.reminders], ['已延后', inbox.snoozed]]) {
        if (!reminders.length) {
          if (name === '到期和逾期') listHost.append(element('p', '', '没有待处理的提醒。'));
          continue;
        }
        const list = element('ul', 'fp-schedule-list');
        listHost.append(element('h3', '', name), list);
        for (const item of reminders) {
          const row = element('li');
          row.append(element('strong', '', item.title), element('small', '', item.snoozedUntil
            ? `延后至 ${dateTime.format(new Date(item.snoozedUntil))}`
            : `${item.overdue ? '逾期' : '到期'} · ${item.source === 'block' ? '时间块' : '待办'} · ${dateTime.format(new Date(item.dueAt))}`));
          const change = (action, minutes) => run(async () => {
            const next = await request('patch', `/schedule/reminders/${item.id}`, { action, minutes, revision: item.revision });
            const data = next.enabled ? (settings || await request('get', '/schedule/assistant')) : null;
            if (current()) renderInbox(next, data);
          });
          const actions = element('div', 'fp-schedule-actions');
          if (!item.snoozedUntil) {
            const snooze15 = button('延后 15 分钟', () => change('snooze', 15));
            const snooze60 = button('延后 1 小时', () => change('snooze', 60));
            snooze15.dataset.focusKey = `rem:${item.id}:snooze15`;
            snooze60.dataset.focusKey = `rem:${item.id}:snooze60`;
            actions.append(snooze15, snooze60);
          }
          const cancel = button('取消此提醒', () => change('cancel'));
          cancel.dataset.focusKey = `rem:${item.id}:cancel`;
          actions.append(cancel);
          row.append(actions);
          list.append(row);
        }
      }
      listHost.dataset.sig = sig;
      content.scrollTop = scrollTop;
      if (focusKey) {
        const nextFocus = [...listHost.querySelectorAll('[data-focus-key]')].find((node) => node.dataset.focusKey === focusKey);
        if (nextFocus) nextFocus.focus();
      }
    }

    function loadInbox() {
      return run(async () => {
        const inbox = await request('get', '/schedule/reminders');
        const settings = inbox.enabled ? await request('get', '/schedule/assistant') : null;
        if (current()) renderInbox(inbox, settings);
        tell('');
      }, '正在读取提醒…');
    }

    let rebuildLists = true;

    function renderInbox(inbox, settings) {
      selectTab('inbox');
      inboxView = { inbox, settings };
      lastInbox = inbox;
      inboxDataVersion++;
      setBadge(inbox.reminders.length);
      const detailOpen = content.querySelector('details')?.open;
      const scrollTop = content.scrollTop;
      const focusKey = document.activeElement?.dataset?.focusKey;
      content.replaceChildren();
      content.append(element('p', '', '仅本人登录网页可见。日期待办当天到期，开启单项提醒的时间块在开始时到期。网页关闭期间的提醒会在下次打开时补齐。'));
      const toggle = button(inbox.enabled ? '关闭站内提醒' : '开启站内提醒', () => run(async () => {
        const next = await request('put', '/schedule/reminders', { enabled: !inbox.enabled });
        const data = next.enabled ? await request('get', '/schedule/assistant') : null;
        if (current()) renderInbox(next, data);
      }), true);
      toggle.dataset.focusKey = 'inbox:toggle';
      content.append(toggle);
      listHost = element('div', 'fp-schedule-list-host');
      content.append(listHost);
      rebuildLists = true;
      fillInboxLists(inbox, settings);
      rebuildLists = false;
      if (inbox.enabled && settings) {
        const details = element('details');
        details.open = Boolean(detailOpen);
        details.append(element('summary', '', '时间块提醒设置 · 今明后天'));
        const blocks = element('ul', 'fp-schedule-list');
        for (const item of settings.blocks) {
          const row = element('li');
          row.append(element('strong', '', item.title), element('small', '', formatSlot(item.slot)));
          const blockBtn = button(item.remind ? '关闭该时间块提醒' : '提醒我', () => run(async () => {
            await request('patch', `/schedule/blocks/${item.id}`, { remind: !item.remind, revision: item.revision });
            const next = await request('get', '/schedule/reminders');
            const data = await request('get', '/schedule/assistant');
            if (current()) {
              renderInbox(next, data);
              content.querySelector('details').open = true;
            }
          }));
          blockBtn.dataset.focusKey = `block:${item.id}:remind`;
          row.append(blockBtn);
          blocks.append(row);
        }
        details.append(blocks.children.length ? blocks : element('p', '', '这三天没有未完成的时间块。'));
        content.append(details);
      }
      const refresh = button('刷新提醒', loadInbox);
      refresh.dataset.focusKey = 'inbox:refresh';
      content.append(refresh);
      content.scrollTop = scrollTop;
      if (focusKey) {
        const nextFocus = [...content.querySelectorAll('[data-focus-key]')].find((node) => node.dataset.focusKey === focusKey);
        if (nextFocus) nextFocus.focus();
      }
    }

    inboxSink = (inbox) => {
      if (!current() || !inboxTabActive || busy) return;
      const cached = inboxView?.inbox;
      if (!cached || cached.enabled !== inbox.enabled) {
        renderInbox(inbox, inboxView?.settings); // 开关变化需同步按钮/空态/设置区
        return;
      }
      inboxView = { inbox, settings: inboxView?.settings };
      fillInboxLists(inbox, inboxView.settings);
    };

    if (tab === 'inbox') loadInbox();
    else loadPlan();
  }

  function setBadge(count) {
    const shown = (el) => el && el.getClientRects().length > 0;
    const board = document.querySelector('#schBoard');
    const topbar = document.querySelector('.sch-topbar');
    const scheduleVisible = shown(board) || shown(topbar);
    if (scheduleVisible) {
      // 日程可见时移除浮动覆盖，把数量并入现有站内提醒/排程入口的原位小徽标。
      if (badge) badge.hidden = true;
      const hosts = [...document.querySelectorAll('[data-schedule-assistant]')]
        .filter((h) => h.closest('#schBoard, .sch-topbar'));
      const desktopInbox = hosts.find((h) => h.dataset.scheduleAssistant === 'inbox');
      for (const host of hosts) {
        const use = host === desktopInbox || (!desktopInbox && host.dataset.scheduleAssistant === 'plan');
        const old = host.querySelector('.fp-rem-inline');
        if (!use) { if (old) old.remove(); continue; }
        let el = old;
        if (!el) {
          el = element('span', 'fp-rem-inline');
          el.setAttribute('data-schedule-assistant', 'inbox');
          host.appendChild(el);
        }
        el.textContent = count ? String(count) : '';
        el.hidden = !count;
        el.setAttribute('aria-label', `${count} 条排程提醒，打开站内提醒`);
      }
      return;
    }
    // 其余页面保留可用提醒入口
    if (!badge) {
      badge = element('div', 'fp-schedule-alert');
      badge.setAttribute('aria-live', 'polite');
      badge.append(button('站内排程提醒', () => open('inbox')));
      document.body.append(badge);
    }
    badge.hidden = !count;
    const label = `${count} 条排程提醒`;
    if (count && badge.firstElementChild.textContent !== label) badge.firstElementChild.textContent = label;
  }

  async function refreshNotifications() {
    if (!active() || document.hidden) return;
    const version = ++notificationVersion;
    const dataVersion = inboxDataVersion;
    try {
      const result = await request('get', '/schedule/reminders');
      if (version !== notificationVersion || !active() || dataVersion !== inboxDataVersion) return;
      lastInbox = result;
      setBadge(result.reminders.length);
      if (inboxSink) inboxSink(result);
    } catch (error) {
      if (version === notificationVersion && error.status === 401) setBadge(0);
    }
  }

  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-schedule-assistant]');
    if (!trigger) return;
    open(trigger.dataset.scheduleAssistant);
  });
  document.addEventListener('visibilitychange', refreshNotifications);
  window.addEventListener('focus', refreshNotifications);
  window.addEventListener('footprint:auth-change', () => {
    authChanging = true;
    notificationVersion++;
    inboxDataVersion++;
    lastInbox = null;
    if (badge) badge.hidden = true;
    close();
  });
  window.setInterval(refreshNotifications, 30000);

  window.FP_SCHEDULE_ASSISTANT = {
    connect(options) {
      connection = options;
      void refreshNotifications();
    },
    resumeNotifications() {
      authChanging = false;
      void refreshNotifications();
    },
  };
})();
