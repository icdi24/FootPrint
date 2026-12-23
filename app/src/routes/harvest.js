const express = require('express');
const { makeMiddleware } = require('../middleware');
const { scheduleMutation } = require('../schedule-lock');
const harvest = require('../harvest');

// 今日收成：只读清单 + 完成/退回/撤销。全部走本人鉴权、排程事务锁与版本冲突校验。
module.exports = function harvestRoutes(db) {
  const router = express.Router();
  const { requireUser } = makeMiddleware(db);
  function personal(method, path, handler) {
    router[method](path, requireUser, (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      if (method !== 'get' && !req.is('application/json')) return res.status(415).json({ error: '请发送 JSON 请求' });
      next();
    }, scheduleMutation(db, (req, c) => handler(c, req.user.id, req)));
  }
  personal('get', '/schedule/harvest', (c, userId, req) => harvest.list(c, userId, req.query.date));
  personal('post', '/schedule/harvest/complete', (c, userId, req) => harvest.complete(c, userId, req.body || {}));
  personal('post', '/schedule/harvest/return', (c, userId, req) => harvest.returnBlock(c, userId, req.body || {}));
  personal('post', '/schedule/harvest/undo', (c, userId, req) => harvest.undo(c, userId, req.body || {}));
  return router;
};
