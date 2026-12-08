import express from 'express';
import crypto from 'crypto';
import Wallet from '../models/Wallet.js';
import Transaction from '../models/Transaction.js';
import { protect } from '../middleware/auth.js';
import { getIO } from '../services/socket.js';

const router = express.Router();

const getOrCreateWallet = async (userId) => {
  let wallet = await Wallet.findOne({ user: userId });
  if (!wallet) {
    wallet = await Wallet.create({ user: userId, balance: 0 });
  }
  return wallet;
};

router.get('/', protect, async (req, res, next) => {
  try {
    const wallet = await getOrCreateWallet(req.user._id);
    res.json({ wallet });
  } catch (err) {
    next(err);
  }
});

router.get('/transactions', protect, async (req, res, next) => {
  try {
    const { type } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));

    const filter = { user: req.user._id };
    if (type) filter.type = type;

    const total = await Transaction.countDocuments(filter);
    const data = await Transaction.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    res.json({
      data,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
      total
    });
  } catch (err) {
    next(err);
  }
});

router.post('/topup', protect, async (req, res, next) => {
  try {
    const amount = Number(req.body?.amount);
    if (!Number.isInteger(amount) || amount < 100 || amount > 100000) {
      return res.status(400).json({ message: 'Enter a whole amount between Rs 100 and Rs 100,000' });
    }

    const idemKey = String(req.headers['idempotency-key'] || '').trim();
    if (idemKey) {
      const existingTx = await Transaction.findOne({ user: req.user._id, idempotencyKey: idemKey });
      if (existingTx) {
        const wallet = await getOrCreateWallet(req.user._id);
        return res.status(200).json({ wallet, transaction: existingTx, duplicate: true });
      }
    }

    const wallet = await getOrCreateWallet(req.user._id);
    wallet.balance = (wallet.balance || 0) + amount;
    await wallet.save();

    const reference = `TXN-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const transaction = await Transaction.create({
      user: req.user._id,
      type: 'topup',
      direction: 'credit',
      amount,
      status: 'success',
      reference,
      ...(idemKey ? { idempotencyKey: idemKey } : {})
    });

    getIO()?.to(String(req.user._id)).emit('wallet:updated');
    getIO()?.to('admin').emit('dashboard:update');

    res.status(201).json({ wallet, transaction });
  } catch (err) {
    next(err);
  }
});

export default router;