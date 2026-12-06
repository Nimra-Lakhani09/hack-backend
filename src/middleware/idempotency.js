import IdempotencyKey from '../models/IdempotencyKey.js';

export const idempotent = async (req, res, next) => {
  const key = req.headers['idempotency-key'];
  if (!key || !req.user) return next();

  try {
    const existing = await IdempotencyKey.findOne({ key: String(key), user: req.user._id });
    if (existing) {
      return res.status(existing.statusCode).json(existing.responseBody);
    }

    const origJson = res.json.bind(res);
    res.json = (body) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        IdempotencyKey.create({
          key: String(key),
          user: req.user._id,
          statusCode: res.statusCode,
          responseBody: body
        }).catch(() => {});
      }
      return origJson(body);
    };

    next();
  } catch (err) {
    next(err);
  }
};
