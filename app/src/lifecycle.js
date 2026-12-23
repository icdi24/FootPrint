const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { durableWrite } = require('./durable-files');
const admitted = Symbol('lifecycle admitted request');

class Lifecycle {
  constructor() {
    this.state = 'RUNNING';
    this.tasks = new Map(); this.pools = new Set(); this.stoppers = new Set();
    this.unknown = []; this.epoch = randomUUID();
  }
  configure(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'maintenance.json');
    // Missing/corrupt control state is never interpreted as permission to write.
    try {
      const record = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.state = record.version === 1 && record.state === 'RUNNING' ? 'RUNNING' : 'MAINTENANCE';
    } catch { this.state = 'MAINTENANCE'; }
    if (this.state === 'RUNNING') {
      fs.mkdirSync(dir, { recursive: true });
      try {
        const fd = fs.openSync(path.join(dir, 'instance.lock'), 'wx', 0o600);
        try { fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, epoch: this.epoch })); fs.fsyncSync(fd); }
        finally { fs.closeSync(fd); }
      } catch { this.state = 'MAINTENANCE'; }
    }
  }
  persist(state) {
    if (this.file) durableWrite(this.file, JSON.stringify({ version: 1, state, epoch: this.epoch, at: new Date().toISOString() }));
  }
  ticket(label) {
    if (this.closing) this.holdUnknown('late task during pool closure: ' + label);
    const id = randomUUID();
    this.tasks.set(id, { id, label, since: new Date().toISOString() });
    return () => this.tasks.delete(id);
  }
  async run(label, fn) {
    const done = this.ticket(label);
    try { return await fn(); }
    catch (error) { if (error.code === 'commit_unknown') this.holdUnknown(label); throw error; }
    finally { done(); }
  }
  holdUnknown(label) {
    this.unknown.push({ label, at: new Date().toISOString() });
    this.state = 'DRAIN_TIMEOUT_HOLD';
    this.persist(this.state);
  }
  pool(pool) {
    if (this.closing) throw new Error('数据库连接池正在关闭');
    this.pools.add(pool); return pool;
  }
  schedule(label, fn, ms) {
    let running = false;
    const tick = () => {
      if (this.state !== 'RUNNING' || running) return;
      running = true;
      this.run(label, fn).catch(() => this.holdUnknown(label + ': failed'))
        .finally(() => { running = false; });
    };
    const timer = setInterval(tick, ms);
    timer.unref();
    const stop = () => clearInterval(timer);
    this.stoppers.add(stop); tick();
    return stop;
  }
  gate(req, res, next) {
    if (this.state !== 'RUNNING') {
      res.setHeader('Connection', 'close');
      return res.status(503).json({ error: '服务维护中', code: 'maintenance' });
    }
    const done = this.ticket(`http ${req.method} ${req.path}`);
    req[admitted] = true;
    res.once('finish', done); res.once('close', done);
    next();
  }
  wrapStack(stack) {
    for (const layer of stack || []) {
      if (layer.route) { this.wrapStack(layer.route.stack); continue; }
      if (layer.handle.stack) { this.wrapStack(layer.handle.stack); continue; }
      const fn = layer.handle;
      if (fn.length === 4) continue;
      const lifecycle = this;
      layer.handle = function tracked(req, res, next) {
        // Express query/init and the admission gate run before acceptance.
        // Refused maintenance traffic is not a late business operation.
        if (!req[admitted]) return fn(req, res, next);
        const done = lifecycle.ticket(`handler ${req.method} ${req.path}`);
        try {
          const result = fn(req, res, next);
          if (result?.then) result.then(done, (error) => { done(); next(error); });
          else done();
        } catch (error) { done(); next(error); }
      };
    }
  }
  status() { return { state: this.state, epoch: this.epoch, tasks: [...this.tasks.values()], unknown: this.unknown, pools: this.pools.size }; }
  drain(timeoutMs = 90000) {
    if (['MAINTENANCE', 'DRAIN_TIMEOUT_HOLD', 'QUIESCENT'].includes(this.state)) return Promise.resolve(this.status());
    if (this.draining) return this.draining;
    this.state = 'DRAINING';
    try { this.persist(this.state); } catch (error) { this.state = 'DRAIN_TIMEOUT_HOLD'; throw error; }
    for (const stop of this.stoppers) stop();
    const deadline = Date.now() + timeoutMs;
    this.draining = (async () => {
      while (this.tasks.size) {
        if (Date.now() >= deadline) { this.state = 'DRAIN_TIMEOUT_HOLD'; this.persist(this.state); return this.status(); }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      if (this.unknown.length || this.state !== 'DRAINING') { this.state = 'DRAIN_TIMEOUT_HOLD'; this.persist(this.state); return this.status(); }
      this.closing = true;
      const epoch = this.epoch;
      let timer;
      const closed = Promise.all([...this.pools].map((pool) => Promise.resolve().then(() => pool.end()))).then(() => true);
      const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(false), Math.max(1, deadline - Date.now())); });
      try {
        if (!await Promise.race([closed, timeout])) this.state = 'DRAIN_TIMEOUT_HOLD';
        else {
          this.pools.clear();
          this.state = this.state === 'DRAINING' && this.epoch === epoch && !this.tasks.size
            && !this.unknown.length && Date.now() < deadline ? 'QUIESCENT' : 'DRAIN_TIMEOUT_HOLD';
        }
      } catch { this.state = 'DRAIN_TIMEOUT_HOLD'; }
      finally { clearTimeout(timer); }
      this.persist(this.state);
      return this.status();
    })();
    return this.draining;
  }
}
const lifecycle = new Lifecycle();
module.exports = { Lifecycle, lifecycle };
