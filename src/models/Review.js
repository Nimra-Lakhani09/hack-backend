import mongoose from 'mongoose';

const reviewSchema = new mongoose.Schema({
  booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, unique: true },
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  provider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  providerProfile: { type: mongoose.Schema.Types.ObjectId, ref: 'ProviderProfile', required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  comment: { type: String, required: true, maxlength: 500 },
  status: { type: String, enum: ['approved', 'hidden'], default: 'approved' }
}, { timestamps: true });

export default mongoose.model('Review', reviewSchema);
