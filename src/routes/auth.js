import express from 'express';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import User from '../models/User.js';
import InviteCode from '../models/InviteCode.js';
import ProviderProfile from '../models/ProviderProfile.js';
import { ensureWallet } from '../services/helpers.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: { message: 'Too many login attempts. Please try again in 15 minutes.' }
});

const signToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET || 'sahulat_jwt_secret_2026_key', { expiresIn: '7d' });

const sanitizeUser = (u) => ({
  _id: u._id,
  name: u.name,
  email: u.email,
  phone: u.phone,
  role: u.role,
  area: u.area
});

const sendAuth = (res, user, status = 200) => {
  const token = signToken(user._id);
  res.cookie('sahulat_token', token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
  res.status(status).json({ user: sanitizeUser(user), token });
};

router.post('/register', async (req, res, next) => {
  try {
    const { name, email, phone, password, role = 'customer', inviteCode } = req.body;

    if (!name || name.trim().length < 3) {
      return res.status(400).json({ message: 'Name must be at least 3 characters' });
    }
    if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({ message: 'Enter a valid email address' });
    }
    if (!phone || !/^03\d{9}$/.test(phone)) {
      return res.status(400).json({ message: 'Use a Pakistani mobile number like 03001234567' });
    }
    if (!password || password.length < 8 || !/^(?=.*[A-Za-z])(?=.*\d).+$/.test(password)) {
      return res.status(400).json({ message: 'Password must be 8+ characters with letters and a number' });
    }
    if (!['customer', 'provider', 'admin'].includes(role)) {
      return res.status(400).json({ message: 'Invalid role selected' });
    }

    const existing = await User.findOne({ email: email.toLowerCase().trim() });
    if (existing) {
      return res.status(409).json({ message: 'An account with this email already exists' });
    }

    let validInvite = null;
    if (role === 'admin') {
      const codeStr = String(inviteCode || '').trim().toUpperCase();
      if (!codeStr) {
        return res.status(400).json({ message: 'An invite code is required to register as admin' });
      }
      const envCode = (process.env.ADMIN_INVITE_CODE || 'SAHULAT-ADMIN-2026').toUpperCase();
      if (codeStr !== envCode) {
        validInvite = await InviteCode.findOne({ code: codeStr, used: false });
        if (!validInvite) {
          return res.status(400).json({ message: 'Invalid or already used admin invite code' });
        }
      }
    }

    const user = await User.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      phone: phone.trim(),
      password,
      role
    });

    if (validInvite) {
      validInvite.used = true;
      validInvite.usedBy = user._id;
      validInvite.usedAt = new Date();
      await validInvite.save();
    }

    await ensureWallet(user._id);

    if (role === 'provider') {
      await ProviderProfile.create({ user: user._id, applicationStatus: 'draft' });
    }

    sendAuth(res, user, 201);
  } catch (err) {
    next(err);
  }
});

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }
    const user = await User.findOne({ email: String(email).toLowerCase().trim() }).select('+password');
    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    sendAuth(res, user);
  } catch (err) {
    next(err);
  }
});

router.post('/logout', (req, res) => {
  res.clearCookie('sahulat_token');
  res.json({ message: 'Logged out' });
});

router.get('/me', protect, (req, res) => {
  res.json({ user: sanitizeUser(req.user) });
});

router.patch('/profile', protect, async (req, res, next) => {
  try {
    const { name, phone, area } = req.body;
    if (name !== undefined) {
      if (String(name).trim().length < 3) return res.status(400).json({ message: 'Name must be at least 3 characters' });
      req.user.name = String(name).trim();
    }
    if (phone !== undefined) {
      if (!/^03\d{9}$/.test(String(phone).trim())) return res.status(400).json({ message: 'Use a number like 03001234567' });
      req.user.phone = String(phone).trim();
    }
    if (area !== undefined) {
      req.user.area = String(area).trim();
    }
    await req.user.save();
    res.json({ user: sanitizeUser(req.user) });
  } catch (err) {
    next(err);
  }
});

router.patch('/password', protect, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const user = await User.findById(req.user._id).select('+password');
    if (!(await user.comparePassword(currentPassword))) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }
    if (!newPassword || newPassword.length < 8 || !/^(?=.*[A-Za-z])(?=.*\d).+$/.test(newPassword)) {
      return res.status(400).json({ message: 'New password must be 8+ characters with letters and a number' });
    }
    user.password = newPassword;
    await user.save();
    res.json({ message: 'Password updated' });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password', (req, res) => {
  // Always return 200 without revealing if email exists
  res.json({ message: 'If an account matches that email, reset instructions have been sent.' });
});

export default router;
