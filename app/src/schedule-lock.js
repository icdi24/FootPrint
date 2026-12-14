const { tx } = require('./db');

function withScheduleLock(db, userId, fn) {
  return tx(db, async (c) => {
    await c.get('SELECT pg_advisory_xact_lock(734152, ?::integer)', [userId]);
    return fn(c);
  });
}

function scheduleError(status, message) {
  return Object.assign(new Error(message), { status });
}

// End the transaction before sending a success response, including on legacy CRUD.
function scheduleMutation(db, fn) {
  return async (req, res, next) => {
    try {
      res.json(await withScheduleLock(db, req.user.id, (c) => fn(req, c)));
    } catch (error) {
      if (error.status >= 400 && error.status <= 503) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  };
}

module.exports = { withScheduleLock, scheduleError, scheduleMutation };
