import mongoose from 'mongoose';

const slotSchema = new mongoose.Schema({
  start: { type: String, required: true }, // "09:00"
  end: { type: String, required: true },   // "11:00"
  booked: { type: Boolean, default: false },
  bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null }
}, { _id: false });

const availabilitySchema = new mongoose.Schema({
  provider: { type: mongoose.Schema.Types.ObjectId, ref: 'ProviderProfile', required: true },
  date: { type: String, required: true }, // YYYY-MM-DD
  slots: [slotSchema]
}, { timestamps: true });

availabilitySchema.index({ provider: 1, date: 1 }, { unique: true });

export default mongoose.model('Availability', availabilitySchema);
