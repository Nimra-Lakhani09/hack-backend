import mongoose from 'mongoose';

const transactionSchema = new mongoose.Schema({
  reference: { type: String, unique: true, required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: ['topup', 'payment', 'refund', 'payout'], required: true },
  direction: { type: String, enum: ['credit', 'debit'], required: true },
  amount: { type: Number, required: true, min: 0 },
  status: { type: String, enum: ['success', 'failed'], default: 'success' },
  booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null }
}, { timestamps: true });

export default mongoose.model('Transaction', transactionSchema);
