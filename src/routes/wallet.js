import express from 'express';
import crypto from 'crypto';
import mongoose from 'mongoose';
import Wallet from '../models/Wallet.js';
import Transaction from '../models/Transaction.js';
import Booking from '../models/Booking.js';
import { protect } from '../middleware/auth.js';
import { getIO } from '../services/socket.js';
import { notifyUser } from '../services/notify.js';

const router = express.Router();

const makeRef = (prefix = 'TXN') =>
  `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

const getOrCreateWallet = async (userId) => {
  let wallet = await Wallet.findOne({ user: userId });
  if (!wallet) {
    wallet = await Wallet.create({ user: userId, balance: 0 });
  }
  return wallet;
};

// GET /api/wallet
router.get('/', protect, async (req, res, next) => {
  try {
    const wallet = await getOrCreateWallet(req.user._id);
    res.json({ wallet });
  } catch (err) {
    next(err);
  }
});

// GET /api/wallet/transactions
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

// POST /api/wallet/topup
router.post('/topup', protect, async (req, res, next) => {
  try {
    const amount = Number(req.body?.amount);
    if (!Number.isInteger(amount) || amount < 100 || amount > 100000) {
      return res.status(400).json({ message: 'Enter a whole amount between Rs 100 and Rs 100,000' });
    }

    const wallet = await getOrCreateWallet(req.user._id);
    wallet.balance = (wallet.balance || 0) + amount;
    await wallet.save();

    const transaction = await Transaction.create({
      reference: makeRef('TOP'),
      user: req.user._id,
      type: 'topup',
      direction: 'credit',
      amount,
      status: 'success',
      booking: null
    });

    const io = getIO();
    io?.to(String(req.user._id)).emit('wallet:updated');
    io?.to('admin').emit('dashboard:update');

    res.status(201).json({ wallet, transaction });
  } catch (err) {
    next(err);
  }
});

// POST /api/wallet/pay
router.post('/pay', protect, async (req, res, next) => {
  try {
    const { bookingId } = req.body;
    if (!bookingId || !mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({ message: 'Valid bookingId is required' });
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) {
      return res.status(404).json({ message: 'Booking not found' });
    }

    if (String(booking.customer) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Only the booking customer can pay for this booking' });
    }

    if (booking.status === 'cancelled') {
      return res.status(400).json({ message: 'Cancelled booking cannot be paid' });
    }

    if (booking.paymentStatus === 'paid') {
      const wallet = await getOrCreateWallet(req.user._id);
      return res.json({ message: 'Booking already paid', booking, wallet });
    }

    const amount = Number(booking.price ?? 0);
    const customerWallet = await getOrCreateWallet(req.user._id);

    if ((customerWallet.balance || 0) < amount) {
      return res.status(400).json({ message: 'Insufficient wallet balance. Please top up first.' });
    }

    customerWallet.balance = customerWallet.balance - amount;
    await customerWallet.save();

    const paymentTx = await Transaction.create({
      reference: makeRef('PAY'),
      user: req.user._id,
      type: 'payment',
      direction: 'debit',
      amount,
      status: 'success',
      booking: booking._id
    });

    if (booking.provider) {
      const providerWallet = await getOrCreateWallet(booking.provider);
      providerWallet.balance = (providerWallet.balance || 0) + amount;
      await providerWallet.save();

      await Transaction.create({
        reference: makeRef('ERN'),
        user: booking.provider,
        type: 'payout',
        direction: 'credit',
        amount,
        status: 'success',
        booking: booking._id
      });
    }

    booking.paymentStatus = 'paid';
    await booking.save();

    const io = getIO();
    io?.to(String(req.user._id)).emit('wallet:updated');
    io?.to(String(req.user._id)).emit('booking:updated', { bookingId: booking._id });
    if (booking.provider) {
      io?.to(String(booking.provider)).emit('wallet:updated');
      io?.to(String(booking.provider)).emit('booking:updated', { bookingId: booking._id });
      await notifyUser(booking.provider, {
        title: 'Payment Received',
        message: `Payment received for booking ${booking.trackingNumber}.`,
        link: `/app/bookings/${booking._id}`
      }).catch(() => {});
    }
    io?.to('admin').emit('dashboard:update');

    res.json({
      booking,
      wallet: customerWallet,
      transaction: paymentTx
    });
  } catch (err) {
    next(err);
  }
});

export default router;