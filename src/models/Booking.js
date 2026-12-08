import mongoose from 'mongoose';
import crypto from 'crypto';

const bookingSchema = new mongoose.Schema(
  {
    trackingNumber: {
      type: String,
      unique: true,
      required: true,
      default: () => `SHL-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
    },
    service: { type: mongoose.Schema.Types.ObjectId, ref: 'Service', required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    providerProfile: { type: mongoose.Schema.Types.ObjectId, ref: 'ProviderProfile', default: null },
    scheduledDate: { type: String, required: true }, // YYYY-MM-DD
    slot: {
      start: { type: String, required: true },
      end: { type: String, required: true }
    },
    address: { type: String, required: true, trim: true },
    area: { type: String, required: true, trim: true },
    notes: { type: String, default: '' },
    price: { type: Number, required: true, min: 0, default: 0 },
    status: {
      type: String,
      enum: ['requested', 'accepted', 'on_the_way', 'in_progress', 'completed', 'cancelled'],
      default: 'requested'
    },
    paymentStatus: {
      type: String,
      enum: ['unpaid', 'paid', 'refunded'],
      default: 'unpaid'
    },
    statusHistory: [
      {
        status: { type: String, required: true },
        at: { type: Date, default: Date.now },
        note: { type: String }
      }
    ],
    reviewed: { type: Boolean, default: false }
  },
  { timestamps: true }
);

bookingSchema.pre('validate', function (next) {
  if (this.isNew && (!this.statusHistory || this.statusHistory.length === 0)) {
    this.statusHistory = [{ status: this.status || 'requested', note: 'Booking created' }];
  }
  next();
});

export default mongoose.model('Booking', bookingSchema);