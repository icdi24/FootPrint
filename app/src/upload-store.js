const fs = require('fs');
const path = require('path');
const { createHash, randomUUID } = require('crypto');
const { tx } = require('./db');
const { durableWrite } = require('./durable-files');

async function storeUpload(db, dir, { userId, key, kind, ext, bytes }) {
  if (key !== undefined && !/^[A-Za-z0-9_-]{16,128}$/.test(key)) {
    throw Object.assign(new Error('上传操作键格式无效'), { status: 400 });
  }
  key = key || randomUUID(); // Legacy callers remain supported, without retry deduplication.
  const hash = createHash('sha256').update(bytes).digest('hex');
  return tx(db, async (c) => {
    await c.get('SELECT pg_advisory_xact_lock(7421, ?)', [userId]);
    const existing = await c.get('SELECT * FROM uploads WHERE user_id=? AND operation_key=?', [userId, key]);
    if (existing) {
      if (existing.content_hash !== hash || existing.ext !== ext || existing.kind !== kind || Number(existing.byte_size) !== bytes.length) {
        throw Object.assign(new Error('同一上传操作键不能用于不同内容'), { status: 409 });
      }
      const file = path.join(dir, `${existing.id}.${ext}`);
      // A missing/corrupt committed file is an incident, not a successful replay.
      if (!fs.existsSync(file) || createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== hash) {
        throw Object.assign(new Error('上传文件完整性校验失败'), { status: 503 });
      }
      return { id: Number(existing.id), url: `/api/file/${existing.id}` };
    }
    const info = await c.run(`INSERT INTO uploads
      (user_id,kind,ext,created_at,operation_key,content_hash,byte_size) VALUES (?,?,?,?,?,?,?) RETURNING id`,
    [userId, kind, ext, new Date().toISOString(), key, hash, bytes.length]);
    // File is durable BEFORE the row commits. A crash may leave an unreferenced
    // file, never a committed row waiting for rename. Preserve orphans for audit.
    durableWrite(path.join(dir, `${info.id}.${ext}`), bytes);
    return { id: Number(info.id), url: `/api/file/${info.id}` };
  });
}
module.exports = { storeUpload };
