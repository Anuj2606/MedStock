import { INTENTS } from './intents.js';
import { findBatchNumbers, parseComparison, findMedicines, parseChannel, parseDays, parseOrderStatus, parseQuantity, parseRange } from './entities.js';
import { Bm25Index } from './bm25.js';
import { translateHindi } from './hindi.js';
import { normalize } from './text.js';

/** Extra phrasings per intent. Used as a similarity fallback when no rule fires. */
const EXAMPLES = {
  expiring_soon: ['which medicines are going to expire', 'what will expire soon', 'near expiry medicines', 'medicines close to expiry date', 'stock about to expire'],
  expired_stock: ['medicines past expiry date', 'expired items on shelf', 'what is already expired', 'out of date stock'],
  expiry_loss: ['how much did we lose to expiry', 'loss from expired medicines', 'wastage value of expiry'],
  low_stock: ['which medicines are running low', 'items almost finished', 'stock below minimum', 'what is nearly out'],
  out_of_stock: ['which medicines have zero stock', 'items we ran out of', 'nothing left in stock'],
  reorder_suggestions: ['what do I need to order', 'what should I buy from suppliers', 'suggest what to restock', 'which medicines need ordering'],
  stock_overview: ['how is my pharmacy doing', 'overall stock status', 'give me the big picture', 'inventory summary report'],
  inventory_value: ['total value of my stock', 'how much is my inventory worth', 'stock valuation'],
  top_sellers: ['which medicines sell the most', 'most popular medicines', 'fastest moving items', 'what are people buying most'],
  slow_movers: ['which medicines are not moving', 'items that never sell', 'slow selling stock', 'unsold medicines'],
  recent_sales: ['what did I sell recently', 'last few sales', 'latest sales history'],
  sales_summary: ['how is business going', 'total sales summary', 'revenue and units sold', 'how many units did we sell'],
  returns_summary: ['which sales were returned', 'medicines customers returned', 'refund history'],
  orders_status: ['status of my restock orders', 'have suppliers dispatched my orders', 'which orders are waiting', 'orders I sent to suppliers'],
  supplier_info: ['who do I buy from', 'list my suppliers', 'which supplier provides this'],
  fefo_next: ['which batch should I sell first', 'earliest expiring batch to sell', 'what to dispense first'],
};
let exampleIndex;
function similarIntent(normalized) {
  if (!exampleIndex) {
    exampleIndex = new Bm25Index(INTENTS.filter((intent) => EXAMPLES[intent.id]).map((intent) => ({
      id: intent.id,
      text: [intent.query, intent.label, ...EXAMPLES[intent.id]].join(' '),
    })));
  }
  const [best, second] = exampleIndex.search(normalized, 2);
  if (!best || best.score < 3.5 || best.matched < 2) return null;
  if (second && best.score < second.score * 1.25) return null;
  return best.id;
}

const MIN_SCORE = 2;
const MEDICAL = /\b(used for|uses of|what is [a-z0-9 ]{1,40} for$|side effects?|dosage|doses?|overdose|interactions?|interact|safe (to|for)|pregnan\w*|breastfeed\w*|prescri\w+|symptoms?|contraindicat\w*|(can|should) i take|how to take|cure|diagnos\w*)\b/;
const SMALLTALK = /^(thanks|thank you|thx|ok|okay|cool|great|got it|bye|nice|fine|alright|good|perfect|awesome|done)( doosey| a lot| so much)?$/;
const LIST_INTENTS = new Set(['expiring_soon', 'low_stock', 'out_of_stock', 'stock_overview', 'expired_stock', 'inventory_value']);

function scoreIntents(normalized) {
  const scores = [];
  for (const intent of INTENTS) {
    if (intent.must && !intent.must.test(normalized)) continue;
    let score = 0;
    for (const [pattern, weight] of intent.rules) if (pattern.test(normalized)) score += weight;
    if (score > 0) scores.push({ id: intent.id, score, rank: score * 10 + intent.priority });
  }
  return scores.sort((first, second) => second.rank - first.rank);
}

/** Recover an unfinished draft request from the previous assistant reply (stateless follow-ups). */
function pendingFrom(history) {
  const last = [...history].reverse().find((message) => message.role === 'assistant');
  if (!last) return null;
  let match = last.content.match(/^How many units of (.+?) should I request\?(?: \((email|whatsapp)\))?/i);
  if (match) return { intent: 'draft_restock', names: [match[1]], channel: match[2]?.toLowerCase() || null };
  match = last.content.match(/^Should I draft the (.+?) restock \((\d+) units\) for email or WhatsApp\?/);
  if (match) return { intent: 'draft_restock', names: [match[1]], quantity: Number(match[2]) };
  match = last.content.match(/^Which medicine should I draft a restock for\?(?: \((?:(\d+) units)?(?:, )?(email|whatsapp)?\))?/i);
  if (match) return { intent: 'draft_restock', names: [], quantity: match[1] ? Number(match[1]) : null, channel: match[2]?.toLowerCase() || null };
  if (/^Which medicine do you want the next batch for\?/.test(last.content)) return { intent: 'fefo_next', names: [] };
  return null;
}

/**
 * Route a message to an intent with filled slots, or return null so the LLM can handle it.
 * Order: pending follow-up -> entity linking -> weighted intent rules.
 */
export function route(rawMessage, history, snapshot) {
  const message = translateHindi(rawMessage).replace(/\b(draught|draugt|draf|drfat)(s?)\b/gi, 'draft$2');
  const normalized = normalize(message);
  const names = findMedicines(message, snapshot).map((entry) => entry.name);
  const batches = findBatchNumbers(message, snapshot);
  const channel = parseChannel(normalized);
  // Strengths such as "650" in "Paracetamol 650 mg" belong to the name, not the quantity.
  let quantityText = normalized;
  for (const name of names) {
    for (const number of normalize(name).match(/\d+(\.\d+)?/g) || []) {
      quantityText = quantityText.replace(new RegExp(`\\b${number.replace('.', '\\.')}\\s*(mg|ml|g|mcg|iu)?\\b`, 'g'), ' ');
    }
  }
  const quantity = parseQuantity(quantityText);
  const scores = scoreIntents(normalized);
  const top = scores[0];

  if (!/\p{L}/u.test(rawMessage) && !pendingFrom(history)) return { intent: 'help', slots: {}, confidence: 'rule' };
  if (!/[a-z]/.test(normalized) && !pendingFrom(history)) return null; // non-Latin text: let the model handle it
  if (normalized.length < 2) return { intent: 'help', slots: {}, confidence: 'rule' };
  if (SMALLTALK.test(normalized)) return { intent: 'smalltalk', slots: {}, confidence: 'rule' };
  if (MEDICAL.test(normalized)) return { intent: 'medical_advice', slots: {}, confidence: 'rule' };

  const pending = pendingFrom(history);
  const switchedTopic = Boolean(top && top.score >= 4 && top.id !== 'draft_restock' && names.length === 0);
  if (pending && !switchedTopic) {
    const merged = {
      names: names.length ? names : pending.names,
      quantity: quantity ?? pending.quantity ?? null,
      channel: channel ?? pending.channel ?? null,
    };
    // A bare reply such as "40 units by email" or a medicine name continues the open request.
    if ((names.length || quantity !== null || channel) && normalized.split(' ').length <= 8) {
      return { intent: pending.intent, slots: merged, confidence: 'pending' };
    }
  }

  const slots = {
    names,
    batches,
    days: parseDays(normalized),
    range: parseRange(normalized, snapshot.today),
    quantity,
    channel,
    orderStatus: parseOrderStatus(normalized),
    comparison: parseComparison(normalized),
  };

  if (!top || top.score < MIN_SCORE) {
    const similar = names.length === 0 && batches.length === 0 ? similarIntent(normalized) : null;
    if (similar) return { intent: similar, slots, confidence: 'similar' };
    if (batches.length > 0) return { intent: 'batch_lookup', slots, confidence: 'entity' };
    if (names.length > 0 && normalized.split(' ').length <= 8) return { intent: 'medicine_lookup', slots, confidence: 'entity' };
    return null;
  }

  let intent = top.id;
  if (intent === 'stock_filter') {
    if (/\d+\s*(days?|weeks?|months?)\b/.test(normalized)) intent = 'expiring_soon';
    else if (!slots.comparison) return null;
  }
  if (batches.length > 0 && (LIST_INTENTS.has(intent) || intent === 'expiring_soon')) intent = 'batch_lookup';
  else if (names.length > 0) {
    if (LIST_INTENTS.has(intent)) intent = 'medicine_lookup';
    else if (['sales_summary', 'top_sellers', 'recent_sales'].includes(intent)) intent = 'medicine_sales';
  }
  if (intent === 'draft_restock' && names.length === 0 && batches.length > 0) slots.names = [batches[0].name];
  if (intent === 'draft_restock' || intent === 'fefo_next') return { intent, slots, confidence: 'rule' };

  // Without a medicine name, "sell first" style questions need one; everything else answers directly.
  return { intent, slots, confidence: top.score >= 4 ? 'rule' : 'weak' };
}

