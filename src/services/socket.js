import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import ProviderProfile from '../models/ProviderProfile.js';

let io = null;

export const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: process.env.CLIENT_URL || 'http://localhost:5173',
      credentials: true
    }
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('Unauthorized'));
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'sahulat_jwt_secret_2026_key');
      const user = await User.findById(decoded.id);
      if (!user) return next(new Error('User not found'));
      socket.user = user;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', async (socket) => {
    const u = socket.user;
    socket.join(`user:${u._id}`);

    if (u.role === 'admin') {
      socket.join('admin');
    } else if (u.role === 'provider') {
      const profile = await ProviderProfile.findOne({ user: u._id });
      if (profile?.applicationStatus === 'approved') {
        socket.join('role:provider');
      }
    }
  });

  return io;
};

export const getIO = () => io;
