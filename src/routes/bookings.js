import express from 'express';
import mongoose from 'mongoose';
import Booking from '../models/Booking.js';
import Service from '../models/Service.js';
import ProviderProfile from '../models/ProviderProfile.js';
import { protect, requireRole } from '../middleware/auth.js';
import { getIO } from '../services/socket.js';
import { notifyUser } from '../services/notify.js';

const router = express.Router();

const ALLOWED_TRANSITIONS = {
  requested: ['accepted', 'cancelled'],
  accepted: ['on_the_way', 'cancelled'],
  on_the_way: ['in_progress'],
  in_progress: ['completed'],
  completed: [],
  cancelled: []
};

// GET /api/bookings (filter by status, q, page, limit)
router.get('/', protect, async (req, res, next) => {
  try {
    const { status, q } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));

    const query = {};
    if (req.user.role === 'customer') query.customer = req.user._id;
    else if (req.user.role === 'provider') query.provider = req.user._id;

    if (status) query.status = status;
    if (q && String(q).trim()) {
      query.trackingNumber = { $regex: String(q).trim(), $options: 'i' };
    }

    const total = await Booking.countDocuments(query);
    const data = await Booking.find(query)
      .populate('service', 'name basePrice category')
      .populate('customer', 'name email phone area')
      .populate('provider', 'name email phone area')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    res.json({
      data,
      bookings: data,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
      total
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/bookings/summary (must come BEFORE /:id)
router.get('/summary', protect, async (req, res, next) => {
  try {
    const query = {};
    if (req.user.role === 'customer') query.customer = req.user._id;
    else if (req.user.role === 'provider') query.provider = req.user._id;

    const [total, requested, accepted, onTheWay, inProgress, completed, cancelled] =
      await Promise.all([
        Booking.countDocuments(query),
        Booking.countDocuments({ ...query, status: 'requested' }),
        Booking.countDocuments({ ...query, status: 'accepted' }),
        Booking.countDocuments({ ...query, status: 'on_the_way' }),
        Booking.countDocuments({ ...query, status: 'in_progress' }),
        Booking.countDocuments({ ...query, status: 'completed' }),
        Booking.countDocuments({ ...query, status: 'cancelled' })
      ]);

    res.json({
      total,
      requested,
      accepted,
      on_the_way: onTheWay,
      in_progress: inProgress,
      completed,
      cancelled
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/bookings/:id
router.get('/:id', protect, async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid booking ID' });
    }

    const booking = await Booking.findById(req.params.id)
      .populate('service', 'name basePrice category description')
      .populate('customer', 'name email phone area')
      .populate('provider', 'name email phone area')
      .populate('providerProfile');

    if (!booking) return res.status(404).json({ message: 'Booking not found' });

    const isOwner =
      String(booking.customer?._id || booking.customer) === String(req.user._id) ||
      String(booking.provider?._id || booking.provider) === String(req.user._id) ||
      req.user.role === 'admin';

    if (!isOwner) {
      return res.status(403).json({ message: 'Not authorized to view this booking' });
    }

    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

// POST /api/bookings
router.post('/', protect, requireRole('customer'), async (req, res, next) => {
  let session = null;
  let useTxn = false;

  try {
    const { serviceId, providerId, date, slot, address, area, notes } = req.body;

    if (!serviceId || !date || !slot?.start || !slot?.end) {
      return res.status(400).json({ message: 'Service, date, and time slot are required' });
    }
    if (!address || String(address).trim().length < 5) {
      return res.status(400).json({ message: 'Full address is required' });
    }
    if (!area || !String(area).trim()) {
      return res.status(400).json({ message: 'Area is required' });
    }
    if (!mongoose.Types.ObjectId.isValid(serviceId)) {
      return res.status(400).json({ message: 'Invalid service ID' });
    }

    const service = await Service.findById(serviceId);
    if (!service) return res.status(404).json({ message: 'Service not found' });

    const resolvedProviderId = providerId || service.provider || null;
    let providerProfileId = null;
    if (resolvedProviderId && mongoose.Types.ObjectId.isValid(resolvedProviderId)) {
      const profile = await ProviderProfile.findOne({ user: resolvedProviderId }).select('_id');
      providerProfileId = profile?._id || null;
    }

    try {
      session = await mongoose.startSession();
      session.startTransaction();
      useTxn = true;
    } catch {
      session = null;
      useTxn = false;
    }

    const payload = {
      customer: req.user._id,
      service: service._id,
      provider: resolvedProviderId,
      providerProfile: providerProfileId,
      scheduledDate: date,
      slot: { start: slot.start, end: slot.end },
      address: String(address).trim(),
      area: String(area).trim(),
      notes: String(notes || '').trim(),
      price: service.basePrice ?? 0,
      status: 'requested',
      paymentStatus: 'unpaid',
      statusHistory: [{ status: 'requested', note: 'Booking requested' }]
    };

    const created = useTxn
      ? await Booking.create([payload], { session })
      : [await Booking.create(payload)];

    if (useTxn && session) {
      await session.commitTransaction();
      session.endSession();
    }

    const booking = created[0];
    const io = getIO();
    if (booking.provider) {
      io?.to(String(booking.provider)).emit('booking:new', { bookingId: booking._id });
      io?.to(String(booking.provider)).emit('booking:updated', { bookingId: booking._id });
      await notifyUser(booking.provider, {
        title: 'New Booking Request',
        message: `Booking ${booking.trackingNumber} requested for ${booking.scheduledDate}.`,
        link: `/app/bookings/${booking._id}`
      }).catch(() => {});
    }
    io?.to('admin').emit('dashboard:update');

    res.status(201).json({ success: true, booking });
  } catch (err) {
    if (useTxn && session) {
      await session.abortTransaction().catch(() => {});
      session.endSession();
    }
    next(err);
  }
});

// PATCH /api/bookings/:id/status
router.patch('/:id/status', protect, requireRole('provider', 'admin'), async (req, res, next) => {
  try {
    const { status, note } = req.body;
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found' });

    if (req.user.role === 'provider' && String(booking.provider) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not assigned to this booking' });
    }

    const allowed = ALLOWED_TRANSITIONS[booking.status] || [];
    if (!allowed.includes(status)) {
      return res.status(400).json({ message: `Cannot transition from ${booking.status} to ${status}` });
    }

    booking.status = status;
    booking.statusHistory.push({
      status,
      at: new Date(),
      note: note ? String(note).trim() : `Status updated to ${status}`
    });
    await booking.save();

    const io = getIO();
    io?.to(String(booking.customer)).emit('booking:updated', { bookingId: booking._id });
    if (booking.provider) io?.to(String(booking.provider)).emit('booking:updated', { bookingId: booking._id });
    io?.to('admin').emit('dashboard:update');

    await notifyUser(booking.customer, {
      title: 'Booking Status Updated',
      message: `${booking.trackingNumber} is now ${status.replace('_', ' ')}.`,
      link: `/app/bookings/${booking._id}`
    }).catch(() => {});

    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

// POST /api/bookings/:id/cancel
router.post('/:id/cancel', protect, async (req, res, next) => {
  try {
    const { reason } = req.body;
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ message: 'Booking not found' });

    const isCustomer = String(booking.customer) === String(req.user._id);
    const isProvider = String(booking.provider) === String(req.user._id);
    if (!isCustomer && !isProvider && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to cancel this booking' });
    }

    if (!['requested', 'accepted'].includes(booking.status)) {
      return res.status(400).json({ message: 'Booking can no longer be cancelled at this stage' });
    }

    booking.status = 'cancelled';
    booking.statusHistory.push({
      status: 'cancelled',
      at: new Date(),
      note: reason ? `Cancelled: ${String(reason).trim()}` : 'Booking cancelled'
    });
    await booking.save();

    const io = getIO();
    io?.to(String(booking.customer)).emit('booking:updated', { bookingId: booking._id });
    if (booking.provider) io?.to(String(booking.provider)).emit('booking:updated', { bookingId: booking._id });
    io?.to('admin').emit('dashboard:update');

    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

export default router;