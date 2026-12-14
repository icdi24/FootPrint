const express = require('express');
const { makeMiddleware } = require('../middleware');
const { scheduleMutation } = require('../schedule-lock');
const planner = require('../schedule-planner');
const reminders = require('../schedule-reminders');

module.exports = function scheduleAssistantRoutes(db) {
  const router = express.Router();
  const { requireUser } = makeMiddleware(db);
  function personal(method, path, handler) {
    router[method](path, requireUser, (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      if (method !== 'get' && !req.is('application/json')) return res.status(415).json({ error: '请发送 JSON 请求' });
      next();
    }, scheduleMutation(db, (req, c) => handler(c, req.user.id, req)));
  }
  personal('get', '/schedule/assistant', planner.getPlanner);
  personal('post', '/schedule/assistant/previews', (c, userId, req) => planner.preview(c, userId, req.body?.todoIds));
  personal('post', '/schedule/assistant/previews/:id/confirm', (c, userId, req) =>
    planner.confirm(c, userId, req.params.id, req.body?.option));
  personal('post', '/schedule/assistant/previews/:id/undo', (c, userId, req) => planner.undo(c, userId, req.params.id));
  personal('get', '/schedule/reminders', reminders.getReminders);
  personal('put', '/schedule/reminders', (c, userId, req) => reminders.setReminders(c, userId, req.body?.enabled));
  personal('patch', '/schedule/reminders/:id', (c, userId, req) =>
    reminders.updateReminder(c, userId, Number(req.params.id), req.body || {}));
  return router;
};
