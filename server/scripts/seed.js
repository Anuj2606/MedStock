import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { connectDatabase } from '../src/config/db.js';
import { Medicine } from '../src/models/Medicine.js';
import { User } from '../src/models/User.js';
import { addDaysToDateOnly, dateOnlyToDate, getTodayInIST } from '../src/utils/date.js';

const medicines = [
  {
    name: 'Paracetamol 500 mg',
    batchNo: 'PCM-2026-A01',
    quantity: 36,
    expiryDate: -7,
    reorderLevel: 10,
    supplierName: 'Northstar Pharma',
  },
  {
    name: 'Amoxicillin 250 mg',
    batchNo: 'AMX-2026-B04',
    quantity: 24,
    expiryDate: 15,
    reorderLevel: 8,
    supplierName: 'Crescent Medical Supply',
  },
  {
    name: 'Cetirizine 10 mg',
    batchNo: 'CTZ-2026-C12',
    quantity: 3,
    expiryDate: 90,
    reorderLevel: 10,
    supplierName: 'Northstar Pharma',
  },
  {
    name: 'Omeprazole 20 mg',
    batchNo: 'OMP-2026-D07',
    quantity: 28,
    expiryDate: 120,
    reorderLevel: 8,
    supplierName: 'Crescent Medical Supply',
  },
  {
    name: 'ORS Sachet',
    batchNo: 'ORS-2026-E02',
    quantity: 42,
    expiryDate: 60,
    reorderLevel: 12,
    supplierName: 'Wellcare Distributors',
  },
];

async function seed() {
  if (!env.OWNER_EMAIL || !env.OWNER_PASSWORD) {
    throw new Error('OWNER_EMAIL and OWNER_PASSWORD are required to seed the owner account');
  }

  await connectDatabase();

  const passwordHash = await bcrypt.hash(env.OWNER_PASSWORD, 12);
  const email = env.OWNER_EMAIL.toLowerCase();
  const owner = await User.findOneAndUpdate(
    { email: { $regex: `^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } },
    {
      $set: {
        name: 'Owner',
        email,
        passwordHash,
        role: 'owner',
      },
    },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );

  const today = getTodayInIST();
  for (const medicine of medicines) {
    const { expiryDate, ...fields } = medicine;
    await Medicine.findOneAndUpdate(
      { userId: owner._id, name: fields.name, batchNo: fields.batchNo },
      {
        $set: {
          userId: owner._id,
          ...fields,
          expiryDate: dateOnlyToDate(addDaysToDateOnly(today, expiryDate)),
        },
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
  }
}

try {
  await seed();
  console.log('Owner account and sample medicines seeded.');
} catch (error) {
  console.error('Failed to seed MedStock:', error);
  process.exitCode = 1;
} finally {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}