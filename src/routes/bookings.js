import express from 'express';
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import User from '../models/User.js';
import { protect, requireRole } from '../middleware/auth.js';
import { getIO } from '../services/socket.js';

const router = express.Router();

// Get bookings
router.get('/', protect, async (req, res, next) => {
  try {
    let query = {};
    if (req.user.role === 'customer') query.customer = req.user._id;
    else if (req.user.role === 'provider') query.provider = req.user._id;

    const bookings = await Booking.find(query)
      .populate('service', 'title price category')
      .populate('customer', 'name email phone')
      .populate('provider', 'name email phone')
      .sort({ createdAt: -1 });

    res.json({ bookings });
  } catch (err) {
    next(err);
  }
});

// Create Booking with Atomic Transaction (Safe & Glitch-free)
router.post('/', protect, requireRole('customer'), async (req, res, next) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { serviceId, providerId, date, timeSlot, address, notes, useWallet } = req.body;

    if (!serviceId || !date || !timeSlot) {
      await session.abortTransaction();
      session.endSession();
      return res.status(400).json({ message: 'Service, date, and time slot are required' });
    }

    // Create booking inside transaction session
    const booking = await Booking.create(
      [
        {
          customer: req.user._id,
          service: serviceId,
          provider: providerId || null,
          date,
          timeSlot,
          address: address || '',
          notes: notes || '',
          status: 'pending'
        }
      ],
      { session }
    );

    await session.commitTransaction();
    session.endSession();

    // Notify via socket if provider exists
    if (providerId) {
      getIO()?.to(providerId).emit('booking:new', { message: 'New booking received!' });
    }
    getIO()?.to('admin').emit('dashboard:update');

    res.status(201).json({ success: true, booking: booking[0] });
  } catch (err) {
    await session.abortTransaction();
    session.endSession();
    next(err);
  }
});

export default router;
