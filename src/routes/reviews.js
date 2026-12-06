import express from 'express';
import Booking from '../models/Booking.js';
import Review from '../models/Review.js';
import ProviderProfile from '../models/ProviderProfile.js';
import { protect, requireRole } from '../middleware/auth.js';

const router = express.Router();

const recalculateProviderRating = async (providerProfileId) => {
  const approvedReviews = await Review.find({
    providerProfile: providerProfileId,
    status: 'approved'
  });
  const count = approvedReviews.length;
  const avg = count > 0
    ? Number((approvedReviews.reduce((sum, r) => sum + r.rating, 0) / count).toFixed(2))
    : 0;

  await ProviderProfile.findByIdAndUpdate(providerProfileId, {
    avgRating: avg,
    reviewCount: count
  });
};

router.get('/pending', protect, requireRole('customer'), async (req, res, next) => {
  try {
    const data = await Booking.find({
      customer: req.user._id,
      status: 'completed',
      reviewed: false
    })
      .populate('service', 'name')
      .populate('provider', 'name')
      .sort({ updatedAt: -1 });

    res.json({ data });
  } catch (err) {
    next(err);
  }
});

router.post('/', protect, requireRole('customer'), async (req, res, next) => {
  try {
    const { bookingId, rating, comment } = req.body;
    const numRating = Number(rating);

    if (!numRating || numRating < 1 || numRating > 5) {
      return res.status(400).json({ message: 'Rating must be between 1 and 5' });
    }
    if (!comment || comment.trim().length < 5) {
      return res.status(400).json({ message: 'Comment must be at least 5 characters' });
    }

    const booking = await Booking.findById(bookingId);
    if (!booking) return res.status(404).json({ message: 'Booking not found' });
    if (String(booking.customer) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Not authorized to review this booking' });
    }
    if (booking.status !== 'completed') {
      return res.status(400).json({ message: 'Only completed bookings can be reviewed' });
    }
    if (booking.reviewed) {
      return res.status(409).json({ message: 'This booking has already been reviewed' });
    }

    const review = await Review.create({
      booking: booking._id,
      customer: req.user._id,
      provider: booking.provider,
      providerProfile: booking.providerProfile,
      rating: numRating,
      comment: comment.trim(),
      status: 'approved'
    });

    booking.reviewed = true;
    await booking.save();

    await recalculateProviderRating(booking.providerProfile);

    res.status(201).json({ review });
  } catch (err) {
    next(err);
  }
});

router.get('/', protect, async (req, res, next) => {
  try {
    const { mine } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));

    const filter = {};
    if (req.user.role === 'customer' || (mine && req.user.role === 'customer')) {
      filter.customer = req.user._id;
    } else if (req.user.role === 'provider' || (mine && req.user.role === 'provider')) {
      filter.provider = req.user._id;
      filter.status = 'approved';
    }

    const total = await Review.countDocuments(filter);
    const data = await Review.find(filter)
      .populate('customer', 'name')
      .populate('provider', 'name')
      .populate('booking', 'trackingNumber')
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

router.patch('/:id/moderate', protect, requireRole('admin'), async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!['approved', 'hidden'].includes(status)) {
      return res.status(400).json({ message: 'Invalid moderation status' });
    }

    const review = await Review.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true }
    );
    if (!review) return res.status(404).json({ message: 'Review not found' });

    await recalculateProviderRating(review.providerProfile);
    res.json({ review });
  } catch (err) {
    next(err);
  }
});

export default router;
