import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import dotenv from 'dotenv';
import http from 'http';
import bcrypt from 'bcryptjs';
import { Server } from 'socket.io';

import User from './models/User.js';
import Service from './models/Service.js';
import ProviderProfile from './models/ProviderProfile.js';
import Availability from './models/Availability.js';

dotenv.config();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE']
  }
});

const allowedOrigins = [
  'https://hack-frontendd.vercel.app', // Aapka live Vercel frontend URL
  'http://localhost:5173',
  'http://localhost:3000'
];

app.use(cors({
  origin: function (origin, callback) {
    // Postman ya server-to-server requests ke liye origin undefined ho sakta hai
    if (!origin || allowedOrigins.indexOf(origin) !== -1) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true
}));
app.use(express.json());
app.set('io', io);

// --- AUTH ROUTES ---
app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, email, password, role, phone, city } = req.body;
    const existing = await User.findOne({ email });
    if (existing) return res.status(400).json({ message: 'User already exists' });
    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.create({ name, email, password: hashedPassword, role: role || 'customer', phone, city });
    res.status(201).json({ message: 'Registered successfully', user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ message: 'Invalid email or password' });
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ message: 'Invalid email or password' });
    res.json({ message: 'Login successful', user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- SERVICES ROUTES ---
app.get('/api/services', async (req, res) => {
  try {
    const { category, q, page = 1, limit = 12 } = req.query;
    const filter = {};
    if (category) filter.category = category;
    if (q) filter.name = { $regex: q, $options: 'i' };

    const skip = (Number(page) - 1) * Number(limit);
    const data = await Service.find(filter).populate('provider', 'name city phone').skip(skip).limit(Number(limit));
    const total = await Service.countDocuments(filter);

    res.json({
      data,
      page: Number(page),
      pages: Math.ceil(total / Number(limit)) || 1,
      total
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/services/:id', async (req, res) => {
  try {
    const service = await Service.findById(req.params.id).populate('provider', 'name city phone');
    if (!service) return res.status(404).json({ message: 'Service not found' });
    res.json(service);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- PROVIDERS & FLEXIBLE AVAILABILITY ROUTES ---
app.get('/api/providers/:id/availability', async (req, res) => {
  try {
    const { id } = req.params;
    const { date } = req.query;
    let availability = await Availability.findOne({ provider: id, date });
    
    // Agar specific date ka record na mile to default flexible slots return kar dein
    if (!availability) {
      return res.json({
        provider: id,
        date: date || new Date().toISOString().split('T')[0],
        isFullyAvailable: true,
        slots: [
          { _id: 'slot-1', startTime: '08:00', endTime: '12:00', isBooked: false },
          { _id: 'slot-2', startTime: '12:00', endTime: '16:00', isBooked: false },
          { _id: 'slot-3', startTime: '16:00', endTime: '20:00', isBooked: false },
          { _id: 'slot-4', startTime: '20:00', endTime: '23:00', isBooked: false }
        ]
      });
    }
    res.json(availability);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/', (req, res) => {
  res.json({ message: 'Profix / Sahulat API is running successfully!' });
});

io.on('connection', (socket) => {
  socket.on('disconnect', () => {});
});

const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/sahulat';

mongoose.connect(MONGO_URI)
  .then(() => {
    console.log('Connected to MongoDB successfully!');
    server.listen(PORT, () => {
      console.log(`Sahulat API & Socket.IO listening on http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to start server:', err);
  });