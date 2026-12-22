// 学院打卡的双端共用上传队列。每张图片单独重试，只有全部就绪后才允许提交。
window.ActivityEvidence = (() => {
  const formats = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

  function extension(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    if (!Object.hasOwn(formats, ext) || (file.type && file.type !== formats[ext])) {
      throw new Error('请选择 JPG、PNG、WebP 或 GIF 图片');
    }
    if (!file.size || file.size > 10 * 1024 * 1024) throw new Error('图片不能为空或超过 10 MB');
    return ext === 'jpeg' ? 'jpg' : ext;
  }

  async function upload(file, kind, signal) {
    const ext = extension(file);
    const res = await fetch(FP.url('/api/uploads?ext=' + ext + '&kind=' + encodeURIComponent(kind || 'evidence')), {
      method: 'PUT', body: file, credentials: FP.cred, signal,
      headers: { 'Content-Type': formats[ext] },
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !Number.isSafeInteger(data?.id) || data.id <= 0) {
      throw new Error(data?.error || '上传未成功，请重试');
    }
    return data;
  }

  function mount({ host, submit, note, send, notify, onSuccess, uploadFile = upload }) {
    const entries = [];
    let busy = false;
    let disposed = false;
    host.innerHTML = `
      <div class="ae-list"></div>
      <div class="ae-footer">
        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden>
        <button type="button" class="ae-add">＋ 添加图片</button>
        <span role="status" aria-live="polite"></span>
      </div>`;
    const list = host.querySelector('.ae-list');
    const input = host.querySelector('input');
    const add = host.querySelector('.ae-add');
    const status = host.querySelector('[role=status]');

    function sync() {
      if (disposed) return;
      const pending = entries.filter(item => !item.id && !item.error).length;
      const failed = entries.filter(item => item.error).length;
      submit.disabled = busy || pending > 0 || failed > 0;
      note.readOnly = add.disabled = busy;
      list.querySelectorAll('button').forEach(btn => { btn.disabled = busy; });
      status.textContent = busy ? '提交中…' : pending ? '上传中，剩余 ' + pending + ' 张'
        : failed ? '请重试或移除失败的图片' : entries.length ? '已上传 ' + entries.length + ' 张' : '每张最多 10 MB';
    }

    async function start(item) {
      item.error = '';
      item.retry.hidden = true;
      item.label.textContent = '正在上传…';
      sync();
      try {
        extension(item.file);
        await item.image.decode();
        if (!entries.includes(item)) return;
        const result = await uploadFile(item.file, 'evidence', item.controller.signal);
        item.id = result.id;
        item.label.textContent = '已上传';
      } catch (err) {
        if (!entries.includes(item)) return;
        item.error = err.name === 'EncodingError' ? '无法读取图片，请重新选择'
          : err instanceof TypeError ? '上传失败，请检查网络' : err.message || '上传失败';
        item.label.textContent = item.error;
        item.retry.hidden = false;
      } finally {
        sync();
      }
    }

    function append(file) {
      const row = document.createElement('div');
      row.className = 'ae-row';
      row.innerHTML = '<img><span></span><button type="button" hidden>重试</button><button type="button">移除</button>';
      const [retry, remove] = row.querySelectorAll('button');
      const image = row.querySelector('img');
      const item = { file, image, retry, label: row.querySelector('span'), controller: new AbortController() };
      image.alt = file.name;
      image.src = URL.createObjectURL(file);
      entries.push(item);
      list.appendChild(row);
      retry.onclick = () => start(item);
      remove.onclick = () => {
        entries.splice(entries.indexOf(item), 1);
        item.controller.abort();
        URL.revokeObjectURL(image.src);
        row.remove();
        sync();
      };
      start(item);
    }

    add.onclick = () => input.click();
    input.onchange = () => {
      if (!busy && !disposed) Array.from(input.files).forEach(append);
      input.value = '';
    };
    sync();

    function dispose() {
      disposed = true;
      submit.disabled = add.disabled = true;
      for (const item of entries) {
        item.controller.abort();
        URL.revokeObjectURL(item.image.src);
      }
      entries.length = 0;
      window.removeEventListener('footprint:auth-change', dispose);
    }
    window.addEventListener('footprint:auth-change', dispose);
    return {
      dispose,
      async submit(close) {
        if (disposed || busy || entries.some(item => !item.id)) return;
        const evidenceText = note.value.trim();
        const evidenceIds = entries.map(item => item.id);
        if (!evidenceText && !evidenceIds.length) return notify('请填写文字或添加图片');
        busy = true;
        sync();
        try {
          await send({ evidenceText, evidenceIds });
        } catch (err) {
          busy = false;
          sync();
          notify(err.message || '打卡失败，请重试');
          return;
        }
        if (!disposed) onSuccess(close);
      },
    };
  }

  return { mount, upload };
})();
