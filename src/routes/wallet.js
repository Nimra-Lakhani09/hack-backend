import express from 'express';
import Booking from '../models/Booking.js';
import Transaction from '../models/Transaction.js';
import { protect } from '../middleware/auth.js';
import { idempotent } from '../middleware/idempotency.js';
import { ensureWallet, recordTransaction } from '../services/helpers.js';
import { emitBookingUpdate, emitWalletUpdate, notifyUser } from '../services/notify.js';

const router = express.Router();

router.get('/', protect, async (req, res, next) => {
  try {
    const wallet = await ensureWallet(req.user._id);
    res.json({ wallet: { balance: wallet.balance } });
  } catch (err) {
    next(err);
  }
});

router.post('/topup', protect, idempotent, async (req, res, next) => {
  try {
    const amount = Number(req.body.amount);
    if (!Number.isInteger(amount) || amount < 100 || amount > 100000) {
      return res.status(400).json({ message: 'Enter a whole amount between Rs 100 and Rs 100,000' });
    }

    const wallet = await ensureWallet(req.user._id);
    wallet.balance += amount;
    await wallet.save();

    const transaction = await recordTransaction({
      user: req.user._id,
      type: 'topup',
      direction: 'credit',
      amount
    });

    emitWalletUpdate(req.user._id);
    res.status(201).json({ wallet: { balance: wallet.balance }, transaction });
  } catch (err) {
    next(err);
  }
});

router.post('/pay', protect, idempotent, async (req, res, next) => {
  try {
    const { bookingId } = req.body;
    const booking = await Booking.findById(bookingId);
    if (!booking) return res.status(404).json({ message: 'Booking not found' });

    if (String(booking.customer) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to pay for this booking' });
    }
    if (booking.paymentStatus === 'paid') {
      return res.status(400).json({ message: 'Booking is already paid' });
    }
    if (booking.status === 'cancelled') {
      return res.status(400).json({ message: 'Cannot pay for a cancelled booking' });
    }

    const wallet = await ensureWallet(req.user._id);
    if (wallet.balance < booking.price) {
      return res.status(400).json({ message: 'Insufficient wallet balance. Please top up first.' });
    }

    wallet.balance -= booking.price;
    await wallet.save();

    booking.paymentStatus = 'paid';
    await booking.save();

    const transaction = await recordTransaction({
      user: req.user._id,
      type: 'payment',
      direction: 'debit',
      amount: booking.price,
      booking: booking._id
    });

    // If booking was already completed before payment, credit provider immediately
    if (booking.status === 'completed') {
      const provWallet = await ensureWallet(booking.provider);
      provWallet.balance += booking.price;
      await provWallet.save();
      await recordTransaction({
        user: booking.provider,
        type: 'payout',
        direction: 'credit',
        amount: booking.price,
        booking: booking._id
      });
      emitWalletUpdate(booking.provider);
    }

    await notifyUser(booking.provider, {
      title: 'Payment Received',
      message: `Customer paid for booking ${booking.trackingNumber}.`,
      link: `/app/bookings/${booking._id}`
    });

    emitWalletUpdate(req.user._id);
    emitBookingUpdate(booking);

    res.json({ wallet: { balance: wallet.balance }, booking, transaction });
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

export default router;
