import mongoose from 'mongoose';

const draftSchema = new mongoose.Schema(
  {
    draftId: { type: String, required: true },
    medicineId: { type: String, required: true },
    quantity: { type: Number, required: true },
    channel: { type: String, enum: ['email', 'whatsapp'], required: true },
    status: { type: String, required: true },
  },
  { _id: false },
);

const sourceSchema = new mongoose.Schema(
  {
    type: { type: String, required: true },
    id: { type: String, required: true },
    label: { type: String, required: true },
  },
  { _id: false },
);

const messageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true, maxlength: 8000 },
    createdDrafts: { type: [draftSchema], default: [] },
    sources: { type: [sourceSchema], default: [] },
    followUps: { type: [String], default: [] },
  },
  { timestamps: true },
);

const conversationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 80 },
    messages: { type: [messageSchema], default: [] },
  },
  { timestamps: true },
);

export const AssistantConversation = mongoose.model(
  'AssistantConversation',
  conversationSchema,
);
