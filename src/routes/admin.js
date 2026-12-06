import express from 'express';
import PDFDocument from 'pdfkit';
import User from '../models/User.js';
import ProviderProfile from '../models/ProviderProfile.js';
import Booking from '../models/Booking.js';
import Transaction from '../models/Transaction.js';
import { protect, requireRole } from '../middleware/auth.js';
import { getIO } from '../services/socket.js';
import { notifyUser } from '../services/notify.js';

const router = express.Router();

router.use(protect, requireRole('admin'));

// Admin KPI stats
router.get('/stats', async (req, res, next) => {
  try {
    const [
      customers,
      providers,
      verifiedProviders,
      pendingApplications,
      totalBookings,
      requested,
      completed,
      cancelled,
      paidBookings
    ] = await Promise.all([
      User.countDocuments({ role: 'customer' }),
      User.countDocuments({ role: 'provider' }),
      ProviderProfile.countDocuments({ applicationStatus: 'approved' }),
      ProviderProfile.countDocuments({ applicationStatus: 'pending' }),
      Booking.countDocuments(),
      Booking.countDocuments({ status: 'requested' }),
      Booking.countDocuments({ status: 'completed' }),
      Booking.countDocuments({ status: 'cancelled' }),
      Booking.find({ paymentStatus: 'paid' }).select('price')
    ]);

    const revenue = paidBookings.reduce((sum, b) => sum + (b.price || 0), 0);

    res.json({
      customers,
      providers,
      verifiedProviders,
      pendingApplications,
      revenue,
      bookings: {
        total: totalBookings,
        requested,
        completed,
        cancelled
      }
    });
  } catch (err) {
    next(err);
  }
});

// Admin analytics charts
router.get('/analytics', async (req, res, next) => {
  try {
    const bookings = await Booking.find().populate('service', 'category');

    const statuses = ['requested', 'accepted', 'on_the_way', 'in_progress', 'completed', 'cancelled'];
    const byStatus = statuses.map((status) => ({
      status,
      count: bookings.filter((b) => b.status === status).length
    }));

    // Last 14 days revenue
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      days.push(d);
    }
    const revenueByDay = days.map((date) => {
      const rev = bookings
        .filter((b) => b.paymentStatus === 'paid' && b.createdAt.toISOString().slice(0, 10) === date)
        .reduce((sum, b) => sum + (b.price || 0), 0);
      return { date: date.slice(5), revenue: rev };
    });

    // By category
    const catCounts = {};
    bookings.forEach((b) => {
      const cat = b.service?.category || 'other';
      catCounts[cat] = (catCounts[cat] || 0) + 1;
    });
    const byCategory = Object.entries(catCounts).map(([category, count]) => ({ category, count }));

    // By area
    const areaCounts = {};
    bookings.forEach((b) => {
      const area = b.area || 'Other';
      areaCounts[area] = (areaCounts[area] || 0) + 1;
    });
    const byArea = Object.entries(areaCounts)
      .map(([area, count]) => ({ area, count }))
      .sort((a, b) => b.count - a.count);

    res.json({ byStatus, revenueByDay, byCategory, byArea });
  } catch (err) {
    next(err);
  }
});

// Latest 5 bookings and transactions
router.get('/recent', async (req, res, next) => {
  try {
    const [bookings, transactions] = await Promise.all([
      Booking.find()
        .populate('service', 'name')
        .populate('customer', 'name')
        .sort({ createdAt: -1 })
        .limit(5),
      Transaction.find().sort({ createdAt: -1 }).limit(5)
    ]);
    res.json({ bookings, transactions });
  } catch (err) {
    next(err);
  }
});

// Provider applications list
router.get('/providers', async (req, res, next) => {
  try {
    const { status, q } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 6));

    const filter = {};
    if (status) filter.applicationStatus = status;

    if (q) {
      const matchedUsers = await User.find({
        role: 'provider',
        $or: [
          { name: { $regex: q, $options: 'i' } },
          { email: { $regex: q, $options: 'i' } }
        ]
      }).select('_id');
      filter.user = { $in: matchedUsers.map((u) => u._id) };
    }

    const total = await ProviderProfile.countDocuments(filter);
    const data = await ProviderProfile.find(filter)
      .populate('user', 'name email phone')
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

// Approve / Reject / Suspend provider
router.patch('/providers/:id/verify', async (req, res, next) => {
  try {
    const { action, note = '' } = req.body;
    const map = { approve: 'approved', reject: 'rejected', suspend: 'suspended' };
    const nextStatus = map[action];

    if (!nextStatus) {
      return res.status(400).json({ message: 'Invalid verification action' });
    }
    if (action !== 'approve' && !String(note).trim()) {
      return res.status(400).json({ message: 'Note is required when rejecting or suspending a provider' });
    }

    const profile = await ProviderProfile.findByIdAndUpdate(
      req.params.id,
      {
        applicationStatus: nextStatus,
        reviewNote: String(note).trim()
      },
      { new: true }
    ).populate('user', 'name email phone');

    if (!profile) return res.status(404).json({ message: 'Provider profile not found' });

    await notifyUser(profile.user._id, {
      title: `Application ${nextStatus[0].toUpperCase() + nextStatus.slice(1)}`,
      message: note ? `Admin note: ${note}` : `Your provider profile status is now ${nextStatus}.`,
      link: '/app/provider/apply'
    });

    getIO()?.to('admin').emit('dashboard:update');
    res.json({ profile });
  } catch (err) {
    next(err);
  }
});

// Customers list with booking counts
router.get('/customers', async (req, res, next) => {
  try {
    const { q } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));

    const filter = { role: 'customer' };
    if (q) {
      filter.$or = [
        { name: { $regex: q, $options: 'i' } },
        { email: { $regex: q, $options: 'i' } },
        { phone: { $regex: q, $options: 'i' } }
      ];
    }

    const total = await User.countDocuments(filter);
    const users = await User.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const data = await Promise.all(
      users.map(async (u) => {
        const bookingCount = await Booking.countDocuments({ customer: u._id });
        return {
          _id: u._id,
          name: u.name,
          email: u.email,
          phone: u.phone,
          bookingCount,
          createdAt: u.createdAt
        };
      })
    );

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

// Export CSV or PDF reports
router.get('/export/:type', async (req, res, next) => {
  try {
    const { type } = req.params;
    const format = req.query.format === 'pdf' ? 'pdf' : 'csv';

    let headers = [];
    let rows = [];

    if (type === 'bookings') {
      headers = ['Tracking', 'Service', 'Customer', 'Provider', 'Area', 'Date', 'Price (PKR)', 'Status'];
      const list = await Booking.find()
        .populate('service', 'name')
        .populate('customer', 'name')
        .populate('provider', 'name')
        .sort({ createdAt: -1 });
      rows = list.map((b) => [
        b.trackingNumber,
        b.service?.name || '',
        b.customer?.name || '',
        b.provider?.name || '',
        b.area,
        b.scheduledDate,
        b.price,
        b.status
      ]);
    } else if (type === 'revenue') {
      headers = ['Reference', 'Type', 'Amount (PKR)', 'Status', 'Date'];
      const list = await Transaction.find({ type: 'payment' }).sort({ createdAt: -1 });
      rows = list.map((t) => [
        t.reference,
        t.type,
        t.amount,
        t.status,
        t.createdAt.toISOString().slice(0, 10)
      ]);
    } else if (type === 'providers') {
      headers = ['Name', 'Email', 'Phone', 'Status', 'Experience', 'Rating'];
      const list = await ProviderProfile.find().populate('user', 'name email phone');
      rows = list.map((p) => [
        p.user?.name || '',
        p.user?.email || '',
        p.user?.phone || '',
        p.applicationStatus,
        `${p.experienceYears} yrs`,
        p.avgRating
      ]);
    } else if (type === 'customers') {
      headers = ['Name', 'Email', 'Phone', 'Area', 'Joined'];
      const list = await User.find({ role: 'customer' }).sort({ createdAt: -1 });
      rows = list.map((u) => [
        u.name,
        u.email,
        u.phone,
        u.area || '-',
        u.createdAt.toISOString().slice(0, 10)
      ]);
    } else {
      return res.status(400).json({ message: 'Invalid report type' });
    }

    if (format === 'csv') {
      const escape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
      const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="sahulat-${type}-report.csv"`);
      return res.send(csv);
    }

    // PDF output via PDFKit
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="sahulat-${type}-report.pdf"`);
    const doc = new PDFDocument({ margin: 40, size: 'A4' });
    doc.pipe(res);

    doc.fontSize(18).text(`Sahulat — ${type[0].toUpperCase() + type.slice(1)} Report`, { underline: true });
    doc.fontSize(10).fillColor('#666666').text(`Generated on ${new Date().toLocaleString('en-PK')}`);
    doc.moveDown();

    doc.fontSize(10).fillColor('#000000').text(headers.join('  |  '));
    doc.moveDown(0.5);

    rows.forEach((r) => {
      doc.fontSize(9).text(r.join('  |  '));
      doc.moveDown(0.3);
    });

    doc.end();
  } catch (err) {
    next(err);
  }
});

export default router;
