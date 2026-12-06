import mongoose from 'mongoose';

const bookingSchema = new mongoose.Schema({
  trackingNumber: { type: String, unique: true, required: true },
  service: { type: mongoose.Schema.Types.ObjectId, ref: 'Service', required: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  provider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  providerProfile: { type: mongoose.Schema.Types.ObjectId, ref: 'ProviderProfile', required: true },
  scheduledDate: { type: String, required: true }, // YYYY-MM-DD
  slot: {
    start: { type: String, required: true },
    end: { type: String, required: true }
  },
  address: { type: String, required: true },
  area: { type: String, required: true },
  notes: { type: String, default: '' },
  price: { type: Number, required: true, min: 0 },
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
  statusHistory: [{
    status: { type: String, required: true },
    at: { type: Date, default: Date.now },
    note: { type: String }
  }],
  reviewed: { type: Boolean, default: false }
}, { timestamps: true });

export default mongoose.model('Booking', bookingSchema);
