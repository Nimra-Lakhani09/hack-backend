import Notification from '../models/Notification.js';
import { getIO } from './socket.js';

export const notifyUser = async (userId, { title, message, link = '' }) => {
  try {
    const doc = await Notification.create({ user: userId, title, message, link });
    const io = getIO();
    if (io) {
      io.to(`user:${userId}`).emit('notification:new', {
        _id: doc._id,
        title: doc.title,
        message: doc.message,
        link: doc.link,
        createdAt: doc.createdAt
      });
    }
    return doc;
  } catch (err) {
    console.error('Notification failed:', err.message);
  }
};

export const emitBookingUpdate = (booking) => {
  const io = getIO();
  if (!io) return;
  const payload = { bookingId: booking._id, status: booking.status };
  io.to(`user:${booking.customer}`).emit('booking:updated', payload);
  io.to(`user:${booking.provider}`).emit('booking:updated', payload);
  io.to('admin').emit('dashboard:update');
};

export const emitWalletUpdate = (userId) => {
  const io = getIO();
  if (!io) return;
  io.to(`user:${userId}`).emit('wallet:updated');
  io.to('admin').emit('dashboard:update');
};
