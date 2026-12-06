import Booking from '../models/Booking.js';
import Transaction from '../models/Transaction.js';
import Wallet from '../models/Wallet.js';

export const nextTrackingNumber = async () => {
  const year = new Date().getFullYear();
  const count = await Booking.countDocuments();
  let seq = count + 1;
  while (true) {
    const code = `SH-${year}-${String(seq).padStart(4, '0')}`;
    const exists = await Booking.exists({ trackingNumber: code });
    if (!exists) return code;
    seq++;
  }
};

export const nextTxRef = async () => {
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `TXN-${Date.now().toString().slice(-6)}-${rand}`;
};

export const ensureWallet = async (userId) => {
  let wallet = await Wallet.findOne({ user: userId });
  if (!wallet) {
    wallet = await Wallet.create({ user: userId, balance: 0 });
  }
  return wallet;
};

export const recordTransaction = async ({ user, type, direction, amount, booking = null }) => {
  const reference = await nextTxRef();
  return Transaction.create({
    reference,
    user,
    type,
    direction,
    amount,
    status: 'success',
    booking
  });
};
