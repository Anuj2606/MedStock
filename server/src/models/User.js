import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['owner'], required: true, default: 'owner' },
  },
  { timestamps: true },
);

userSchema.index({ role: 1 }, { unique: true });

export const User = mongoose.model('User', userSchema);
