import mongoose from 'mongoose';

const providerProfileSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  bio: { type: String, default: '' },
  experienceYears: { type: Number, default: 0, min: 0, max: 50 },
  categories: [{ type: String, enum: ['home', 'health', 'bills', 'tutoring'] }],
  areas: [{ type: String }],
  documents: [{
    label: { type: String },
    url: { type: String }
  }],
  applicationStatus: {
    type: String,
    enum: ['draft', 'pending', 'approved', 'rejected', 'suspended'],
    default: 'draft'
  },
  reviewNote: { type: String, default: '' },
  avgRating: { type: Number, default: 0 },
  reviewCount: { type: Number, default: 0 }
}, { timestamps: true });

export default mongoose.model('ProviderProfile', providerProfileSchema);
