import express from 'express';
import Booking from '../models/Booking.js';

const router = express.Router();

// Public QR receipt tracking (limited, non-private fields only)
router.get('/track/:trackingNumber', async (req, res, next) => {
  try {
    const code = String(req.params.trackingNumber || '').trim().toUpperCase();
    const booking = await Booking.findOne({ trackingNumber: code }).populate('service', 'name');
    if (!booking) {
      return res.status(404).json({ message: 'Tracking number not found' });
    }

    res.json({
      booking: {
        trackingNumber: booking.trackingNumber,
        status: booking.status,
        serviceName: booking.service?.name || 'Service',
        area: booking.area,
        history: (booking.statusHistory || []).map((h) => ({
          status: h.status,
          at: h.at
        }))
      }
    });
  } catch (err) {
    next(err);
  }
});

export default router;
