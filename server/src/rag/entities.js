import { addDaysToDateOnly } from '../utils/date.js';
import { levenshtein, normalize, trigramSimilarity, wordToNumber } from './text.js';

const NOT_NAMES = new Set([
  'stock', 'stocks', 'sales', 'sale', 'sold', 'batch', 'batches', 'expire', 'expiry', 'expiring', 'expired',
  'order', 'orders', 'low', 'month', 'week', 'today', 'yesterday', 'supplier', 'suppliers', 'medicine',
  'medicines', 'draft', 'restock', 'reorder', 'email', 'whatsapp', 'units', 'unit', 'days', 'day',
  'much', 'many', 'left', 'have', 'about', 'details', 'summary', 'return', 'returns', 'returned',
  'inventory', 'value', 'loss', 'first', 'which', 'what', 'tablet', 'tablets', 'capsule', 'capsules',
]);

/** 'Paracetamol 500 mg' -> 'paracetamol' (dose and unit words removed). */
function coreName(name) {
  return normalize(name)
    .replace(/\d+(\.\d+)?\s*(mg|ml|g|mcg|iu|%)?/g, ' ')
    .replace(/\b(mg|ml|mcg|tablet|tablets|capsule|capsules|syrup|sachet|strip)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function ngrams(words, maxLength = 3) {
  const grams = [];
  for (let size = 1; size <= maxLength; size += 1) {
    for (let start = 0; start + size <= words.length; start += 1) {
      const slice = words.slice(start, start + size);
      if (slice.every((word) => NOT_NAMES.has(word) || /^\d+$/.test(word))) continue;
      grams.push(slice.join(' '));
    }
  }
  return grams;
}

/** Sound-alike key: "amoksisilin" and "amoxicillin", "pairasitamol" and "paracetamol" collide. */
function phoneticKey(value) {
  return value
    .replace(/ph/g, 'f').replace(/x/g, 'ks').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/q/g, 'k').replace(/z/g, 's')
    .replace(/(.)\1+/g, '$1').replace(/[aeiouy]+/g, 'a').replace(/\s+/g, '');
}

function similarity(gram, target) {
  if (gram === target) return 1;
  let best = trigramSimilarity(gram, target);
  if (gram.length >= 5 && target.length >= 5) {
    const ratio = 1 - levenshtein(gram, target) / Math.max(gram.length, target.length);
    best = Math.max(best, ratio);
    const first = phoneticKey(gram);
    const second = phoneticKey(target);
    if (first.length >= 4 && second.length >= 4) {
      best = Math.max(best, (1 - levenshtein(first, second) / Math.max(first.length, second.length)) * 0.93);
    }
  }
  return best;
}

/** Entity linking: which medicine names does the query refer to (typo tolerant)? */
export function findMedicines(query, snapshot) {
  const normalized = normalize(query);
  const words = normalized.split(' ').filter(Boolean);
  const grams = ngrams(words);
  const doses = [...normalized.matchAll(/(\d+(?:\.\d+)?)\s*(?:mg|ml|g|mcg|iu)\b/g)].map((match) => match[1]);
  const found = [];

  for (const { name } of snapshot.byName.values()) {
    const core = coreName(name);
    if (!core) continue;
    let score = 0;
    if (` ${normalized} `.includes(` ${core} `)) score = 1;
    else {
      for (const gram of grams) score = Math.max(score, similarity(gram, core));
      for (const part of core.split(' ').filter((word) => word.length >= 4)) {
        for (const word of words) {
          if (NOT_NAMES.has(word)) continue;
          score = Math.max(score, similarity(word, part) * 0.95);
        }
      }
    }
    if (score >= 0.72) {
      const doseMatch = doses.length > 0 && doses.some((dose) => normalize(name).includes(dose));
      found.push({ name, core, score: doseMatch ? score + 0.05 : score });
    }
  }

  found.sort((first, second) => second.score - first.score);
  if (found.length === 0) return [];
  // Keep only names that score close to the best one (several doses of one medicine are kept).
  const best = found[0].score;
  let kept = found.filter((entry) => entry.score >= best - 0.08);
  const bareNumbers = normalized.match(/\b\d+(?:\.\d+)?\b/g) || [];
  const strengths = [...new Set([...doses, ...bareNumbers])];
  const doseFiltered = kept.filter((entry) => strengths.some((dose) => new RegExp(`\\b${dose.replace('.', '\\.')}\\b`).test(normalize(entry.name))));
  if (doseFiltered.length > 0) kept = doseFiltered;
  return kept.map(({ name, score }) => ({ name, score }));
}

export function findBatchNumbers(query, snapshot) {
  const normalized = normalize(query);
  return snapshot.batches.filter((batch) => normalized.includes(batch.batchNo.toLowerCase()));
}

export function parseDays(normalized) {
  const match = normalized.match(/\b(\d+|[a-z]+)\s*(day|days|d|week|weeks|wk|wks|month|months|year|years)\b/);
  if (match) {
    const count = wordToNumber(match[1]);
    if (count !== null) {
      const unit = match[2];
      const factor = unit.startsWith('w') ? 7 : unit.startsWith('m') ? 30 : unit.startsWith('y') ? 365 : 1;
      return Math.min(365, Math.max(1, count * factor));
    }
  }
  if (/\b(next|coming)\s+week\b/.test(normalized)) return 7;
  if (/\b(next|this|coming)\s+month\b/.test(normalized)) return 30;
  if (/\btomorrow\b/.test(normalized)) return 1;
  if (/\bthis year\b/.test(normalized)) return 365;
  return null;
}

function weekday(iso) {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

/** Date range phrases -> { from, to, label } as IST YYYY-MM-DD, inclusive. */
export function parseRange(normalized, today) {
  if (/\byesterday\b/.test(normalized)) {
    const day = addDaysToDateOnly(today, -1);
    return { from: day, to: day, label: 'yesterday' };
  }
  if (/\btoday\b|\btodays\b/.test(normalized)) return { from: today, to: today, label: 'today' };
  if (/\blast week\b|\bprevious week\b/.test(normalized)) {
    const sinceMonday = (weekday(today) + 6) % 7;
    const thisMonday = addDaysToDateOnly(today, -sinceMonday);
    return { from: addDaysToDateOnly(thisMonday, -7), to: addDaysToDateOnly(thisMonday, -1), label: 'last week' };
  }
  if (/\bthis week\b/.test(normalized)) {
    const sinceMonday = (weekday(today) + 6) % 7;
    return { from: addDaysToDateOnly(today, -sinceMonday), to: today, label: 'this week' };
  }
  if (/\blast month\b|\bprevious month\b/.test(normalized)) {
    const [year, month] = today.split('-').map(Number);
    const firstThis = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastPrev = addDaysToDateOnly(firstThis, -1);
    return { from: `${lastPrev.slice(0, 8)}01`, to: lastPrev, label: 'last month' };
  }
  if (/\bthis month\b|\bmonth to date\b/.test(normalized)) {
    return { from: `${today.slice(0, 8)}01`, to: today, label: 'this month' };
  }
  const match = normalized.match(/\b(?:last|past|previous)\s+(\d+|[a-z]+)\s*(day|days|week|weeks|month|months)\b/);
  if (match) {
    const count = wordToNumber(match[1]);
    if (count !== null) {
      const factor = match[2].startsWith('w') ? 7 : match[2].startsWith('m') ? 30 : 1;
      const days = Math.min(180, count * factor);
      return { from: addDaysToDateOnly(today, -(days - 1)), to: today, label: `the last ${days} days` };
    }
  }
  if (/\blast (?:7|seven) days\b/.test(normalized)) {
    return { from: addDaysToDateOnly(today, -6), to: today, label: 'the last 7 days' };
  }
  return null;
}

export function parseQuantity(normalized) {
  const stripped = normalized
    .replace(/\d+(\.\d+)?\s*(mg|ml|g|mcg|iu|%)/g, ' ')
    .replace(/\b[a-z]{2,6}-[a-z0-9-]*\d[a-z0-9-]*\b/g, ' ')
    .replace(/\d+\s*(days?|weeks?|months?)\b/g, ' ');
  const withUnit = stripped.match(/\b(\d{1,6})\s*(units?|pcs|pieces?|strips?|boxes|box|packs?|tablets?|bottles?)\b/);
  if (withUnit) return Number(withUnit[1]);
  const bare = stripped.match(/\b(\d{1,6})\b/);
  return bare ? Number(bare[1]) : null;
}

export function parseChannel(normalized) {
  if (/\bwhats ?app\b|\bwa\b/.test(normalized)) return 'whatsapp';
  if (/\be-?mail\b|\bmail\b/.test(normalized)) return 'email';
  return null;
}

export function parseOrderStatus(normalized) {
  if (/\bdispatched|shipped|delivered|on the way|in transit\b/.test(normalized)) return 'dispatched';
  if (/\bcancel(l)?ed\b/.test(normalized)) return 'cancelled';
  if (/\bdraft(s|ed)?\b|\bnot sent\b|\bunsent\b/.test(normalized)) return 'drafted';
  if (/\bpending\b|\boutstanding\b/.test(normalized)) return 'pending';
  if (/\bsent\b|\bawaiting\b|\bwaiting\b/.test(normalized)) return 'sent';
  return null;
}

const UP = '(?:more|above|over|greater|higher|exceed\\w*|plus|at least|min(?:imum)?)';
const DOWN = '(?:less|below|under|fewer|lower|at most|max(?:imum)?|up to|within)';

/** "more than 30 units", "22 and above", "under 10", "with 30 units" -> { op, value, field } */
export function parseComparison(normalized) {
  const field = /\b(price|cost|rate|rupees?|mrp)\b/.test(normalized) ? 'price' : 'quantity';
  let match = normalized.match(new RegExp(`\\b${UP}(?: than| to| of)?\\s*(\\d+(?:\\.\\d+)?)`));
  if (match) return { op: /at least|min/.test(match[0]) ? 'gte' : 'gt', value: Number(match[1]), field };
  match = normalized.match(new RegExp(`\\b${DOWN}(?: than| to| of)?\\s*(\\d+(?:\\.\\d+)?)`));
  if (match) return { op: /at most|max|up to|within/.test(match[0]) ? 'lte' : 'lt', value: Number(match[1]), field };
  match = normalized.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:units?|pcs|pieces)?\\s*(?:and|or|&)?\\s*${UP}\\b`));
  if (match) return { op: 'gte', value: Number(match[1]), field };
  match = normalized.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:units?|pcs|pieces)?\\s*(?:and|or|&)?\\s*${DOWN}\\b`));
  if (match) return { op: 'lte', value: Number(match[1]), field };
  match = normalized.match(/\b(?:with|having|has|have|exactly|equal to)\s+(\d+(?:\.\d+)?)\s*(?:units?|pcs|pieces|left|in stock)\b/);
  if (match) return { op: 'eq', value: Number(match[1]), field };
  return null;
}
