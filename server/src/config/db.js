import mongoose from 'mongoose';
import { AssistantConversation } from '../models/AssistantConversation.js';
import { Medicine } from '../models/Medicine.js';
import { RestockDraft } from '../models/RestockDraft.js';
import { RestockHistory } from '../models/RestockHistory.js';
import { Sale } from '../models/Sale.js';
import { User } from '../models/User.js';
import { env } from './env.js';

async function dropLegacyIndex(collection, name) {
  const indexes = await collection.indexes();
  if (indexes.some((index) => index.name === name)) {
    await collection.dropIndex(name);
  }
}

export async function connectDatabase(uri = env.MONGODB_URI) {
  await mongoose.connect(uri);

  await Promise.all([
    User.init(),
    Medicine.init(),
    Sale.init(),
    RestockDraft.init(),
    RestockHistory.init(),
    AssistantConversation.init(),
  ]);

  const users = await User.find().select('_id').lean();
  if (users.length === 1) {
    const { _id: userId } = users[0];
    await Promise.all([
      Medicine.updateMany({ userId: { $exists: false } }, { $set: { userId } }),
      Sale.updateMany({ userId: { $exists: false } }, { $set: { userId } }),
      RestockDraft.updateMany({ userId: { $exists: false } }, { $set: { userId } }),
      AssistantConversation.updateMany({ userId: { $exists: false } }, { $set: { userId } }),
    ]);
  }

  await Promise.all([
    dropLegacyIndex(User.collection, 'role_1'),
    dropLegacyIndex(Medicine.collection, 'name_1_batchNo_1'),
  ]);

  return mongoose.connection;
}
