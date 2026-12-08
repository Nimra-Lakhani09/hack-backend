import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import http from 'http';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';

import User from './models/User.js';
import Service from './models/Service.js';
import ProviderProfile from './models/ProviderProfile.js';
import Availability from './models/Availability.js';

import authRoutes from './routes/auth.js';
import bookingsRoutes from './routes/bookings.js';
import notificationsRoutes from './routes/notifications.js';
import providersRoutes from './routes/providers.js';
import adminRoutes from './routes/admin.js';
import aiRoutes from './routes/ai.js';
import walletRoutes from './routes/wallet.js';

dotenv.config();

const app = express();
const server = http.createServer(app);

const allowedOrigins = [
  'https://hack-frontendd.vercel.app',
  'http://localhost:5173',
  'http://localhost:3000'
];

const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
  }
});

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true
  })
);
app.use(cookieParser());
app.use(express.json());
app.set('io', io);

const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/sahulat';

let cachedDbPromise = null;
async function ensureDbConnected() {
  if (mongoose.connection.readyState === 1) return;
  if (!cachedDbPromise) {
    cachedDbPromise = mongoose.connect(MONGO_URI).catch((err) => {
      cachedDbPromise = null;
      throw err;
    });
  }
  await cachedDbPromise;
}

// Ensure DB connection on API requests (especially helpful on Vercel serverless)
app.use('/api', async (req, res, next) => {
  try {
    await ensureDbConnected();
    next();
  } catch (err) {
    next(err);
  }
});

// Socket authentication & room assignment
io.use((socket, next) => {
  try {
    const token =
      socket.handshake.auth?.token ||
      socket.handshake.headers?.authorization?.replace(/^Bearer\s+/i, '');
    if (!token) return next();
    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET || 'sahulat_jwt_secret_2026_key'
    );
    socket.userId = String(decoded.id);
    next();
  } catch {
    next();
  }
});

io.on('connection', async (socket) => {
  if (socket.userId) {
    socket.join(socket.userId);
    const u = await User.findById(socket.userId).select('role').catch(() => null);
    if (u?.role === 'admin') socket.join('admin');
  }
  socket.on('disconnect', () => {});
});

// Health check
app.get('/', (req, res) => {
  res.json({ message: 'Profix / Sahulat API is running successfully!' });
});

// Mounted routes
app.use('/api/auth', authRoutes);
app.use('/api/bookings', bookingsRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/providers', providersRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/wallet', walletRoutes);

// Services & availability routes
app.get('/api/services', async (req, res, next) => {
  try {
    const { category, q } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));

    const filter = { active: { $ne: false } };
    if (category && String(category).trim()) {
      filter.category = String(category).trim();
    }
    if (q && String(q).trim()) {
      const regex = { $regex: String(q).trim(), $options: 'i' };
      filter.$or = [{ name: regex }, { description: regex }];
    }

    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      Service.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Service.countDocuments(filter)
    ]);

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

app.get('/api/services/:id', async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid service ID' });
    }
    const service = await Service.findById(req.params.id);
    if (!service) return res.status(404).json({ message: 'Service not found' });

    const profiles = await ProviderProfile.find({
      applicationStatus: 'approved',
      ...(service.category ? { categories: service.category } : {})
    }).populate('user', 'name area phone');

    const providers = profiles.map((p) => ({
      _id: p.user?._id || p._id,
      profileId: p._id,
      name: p.user?.name || 'Provider',
      avgRating: p.avgRating ?? 0,
      experienceYears: p.experienceYears ?? 0,
      areas: p.areas || []
    }));

    res.json({ service, providers });
  } catch (err) {
    next(err);
  }
});

app.get('/api/providers/:id/availability', async (req, res, next) => {
  try {
    const { id } = req.params;
    const date = req.query.date || new Date().toISOString().split('T')[0];
    const availability = await Availability.findOne({ provider: id, date });

    const rawSlots = availability?.slots?.length
      ? availability.slots
      : [
          { startTime: '08:00', endTime: '12:00', isBooked: false },
          { startTime: '12:00', endTime: '16:00', isBooked: false },
          { startTime: '16:00', endTime: '20:00', isBooked: false },
          { startTime: '20:00', endTime: '23:00', isBooked: false }
        ];

    const slots = rawSlots.map((s, idx) => ({
      _id: s._id || `slot-${idx + 1}`,
      start: s.start || s.startTime,
      end: s.end || s.endTime,
      isBooked: Boolean(s.isBooked),
      available: s.available !== undefined ? Boolean(s.available) : !s.isBooked
    }));

    res.json({
      provider: id,
      date,
      isFullyAvailable: availability ? Boolean(availability.isFullyAvailable) : true,
      slots
    });
  } catch (err) {
    next(err);
  }
});

// 404 & global error handler
app.use((req, res) => {
  res.status(404).json({ message: 'Route not found' });
});

app.use((err, req, res, next) => {
  console.error(err);
  const status = err.statusCode || err.status || (err.name === 'ValidationError' ? 400 : 500);
  res.status(status).json({
    message: err.message || 'Internal server error'
  });
});

// Only bind a local port when not running as a Vercel serverless function
if (!process.env.VERCEL) {
  ensureDbConnected()
    .then(() => {
      console.log('Connected to MongoDB successfully!');
      server.listen(PORT, () => {
        console.log(`Sahulat API & Socket.IO listening on http://localhost:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
    });
}

export default app;