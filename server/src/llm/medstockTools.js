import { z } from 'zod';
import { Medicine } from '../models/Medicine.js';
import { addDaysToDateOnly, dateOnlyToDate, getTodayInIST } from '../utils/date.js';
import { createRestockDraft } from '../services/restockService.js';

const toolSchemas = {
  get_expiring: z.object({
    days: z.number().int().min(1).max(365),
  }).strict(),
  get_low_stock: z.object({}).strict(),
  get_medicine: z.object({
    name: z.string().trim().min(1).max(100),
  }).strict(),
  draft_restock: z.object({
    medicineId: z.string().regex(/^[a-f\d]{24}$/i),
    quantity: z.number().int().min(1).max(100000),
    channel: z.enum(['email', 'whatsapp']),
  }).strict(),
};

function createToolError(code, message) {
  const error = new Error(message);
  error.statusCode = 502;
  error.code = code;
  return error;
}

function medicineSummary(medicine) {
  return {
    id: medicine._id.toString(),
    name: medicine.name,
    batchNo: medicine.batchNo,
    quantity: medicine.quantity,
    reorderLevel: medicine.reorderLevel,
    expiryDate: medicine.expiryDate.toISOString().slice(0, 10),
  };
}

async function getExpiring({ days }, userId) {
  const today = getTodayInIST();
  const medicines = await Medicine.find({
    userId,
    expiryDate: {
      $gte: dateOnlyToDate(today),
      $lte: dateOnlyToDate(addDaysToDateOnly(today, days)),
    },
  }).sort({ expiryDate: 1, name: 1, batchNo: 1 });

  return medicines.map(medicineSummary);
}

async function getLowStock(_arguments, userId) {
  const medicines = await Medicine.find({
    userId,
    $expr: { $lte: ['$quantity', '$reorderLevel'] },
  }).sort({ name: 1, batchNo: 1 });

  return medicines.map(medicineSummary);
}

async function getMedicine({ name }, userId) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const medicines = await Medicine.find({
    userId,
    name: { $regex: `^${escapedName}$`, $options: 'i' },
  }).sort({ batchNo: 1 }).limit(20);

  return medicines.map(medicineSummary);
}

async function draftRestock({ medicineId, quantity, channel }, userId) {
  const draft = await createRestockDraft({ medicineId, quantity, channel }, userId);
  return {
    draftId: draft._id.toString(),
    medicineId: draft.medicineId.toString(),
    quantity: draft.quantity,
    channel: draft.channel,
    status: draft.status,
  };
}

const toolHandlers = {
  get_expiring: getExpiring,
  get_low_stock: getLowStock,
  get_medicine: getMedicine,
  draft_restock: draftRestock,
};

export const medstockToolDeclarations = [
  {
    name: 'get_expiring',
    description: 'List medicine batches expiring within the next number of days, starting today.',
    parameters: {
      type: 'OBJECT',
      properties: {
        days: { type: 'INTEGER', description: 'Number of days ahead, from 1 to 365.' },
      },
      required: ['days'],
    },
  },
  {
    name: 'get_low_stock',
    description: 'List medicine batches at or below their reorder level.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'get_medicine',
    description: 'Find all batches for an exact medicine name, case-insensitively.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'The exact medicine name.' },
      },
      required: ['name'],
    },
  },
  {
    name: 'draft_restock',
    description: 'Create a restock draft only when the owner explicitly asks. Never sends anything.',
    parameters: {
      type: 'OBJECT',
      properties: {
        medicineId: { type: 'STRING', description: 'Medicine batch ID returned by an inventory tool.' },
        quantity: { type: 'INTEGER', description: 'Number of units to request.' },
        channel: { type: 'STRING', enum: ['email', 'whatsapp'] },
      },
      required: ['medicineId', 'quantity', 'channel'],
    },
  },
];

export function validateMedstockToolCall(name, argumentsValue) {
  if (!Object.hasOwn(toolSchemas, name)) {
    throw createToolError('LLM_UNKNOWN_TOOL', 'Assistant requested an unavailable tool');
  }

  const parsed = toolSchemas[name].safeParse(argumentsValue);
  if (!parsed.success) {
    throw createToolError('LLM_INVALID_TOOL_ARGUMENTS', 'Assistant returned invalid tool arguments');
  }

  return { name, arguments: parsed.data };
}

export async function executeMedstockTool(name, argumentsValue, userId) {
  const validated = validateMedstockToolCall(name, argumentsValue);
  return toolHandlers[validated.name](validated.arguments, userId);
}
