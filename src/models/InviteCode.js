import mongoose from 'mongoose';

const inviteCodeSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true },
  used: { type: Boolean, default: false },
  usedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  usedAt: { type: Date }
}, { timestamps: true });

export default mongoose.model('InviteCode', inviteCodeSchema);
