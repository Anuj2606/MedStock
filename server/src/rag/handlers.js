import { Medicine } from '../models/Medicine.js';
import { addDaysToDateOnly } from '../utils/date.js';
import { createRestockDraft } from '../services/restockService.js';
import { daysPhrase, formatDay, money, plural } from './format.js';

/*
 * Replies are written the way a helpful shop assistant would say them:
 * answer first, plain words, only the detail that was asked for.
 */

const DEFAULT_SALES_DAYS = 30;
const lastDaysRange = (today, days) => ({
  from: addDaysToDateOnly(today, -(days - 1)),
  to: today,
  label: `the last ${days} days`,
});

const units = (count) => plural(count, 'unit');
const bullets = (lines, limit = 6) => {
  const shown = lines.slice(0, limit).map((line) => `• ${line}`);
  if (lines.length > limit) shown.push(`…and ${lines.length - limit} more`);
  return shown.join('\n');
};
const joinNames = (names) => (names.length <= 1
  ? names.join('')
  : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const channelWord = (channel) => (channel === 'whatsapp' ? 'WhatsApp' : 'email');

const batchSource = (batch) => ({ type: 'medicine', id: batch.id, label: `${batch.name} · ${batch.batchNo}` });
const saleSource = (sale) => ({ type: 'sale', id: sale.id, label: `${sale.name} · ${formatDay(sale.day)}` });

/** Medicine name, with the batch number only when the same name appears twice in a list. */
function namer(rows) {
  const seen = new Map();
  for (const row of rows) seen.set(row.name, (seen.get(row.name) || 0) + 1);
  return (batch) => (seen.get(batch.name) > 1 ? `${batch.name} (${batch.batchNo})` : batch.name);
}

function when(batch) {
  if (batch.daysLeft < 0) return `expired ${plural(-batch.daysLeft, 'day')} ago`;
  if (batch.daysLeft === 0) return 'expires today';
  if (batch.daysLeft === 1) return 'expires tomorrow';
  return `expires in ${batch.daysLeft} days (${formatDay(batch.expiry)})`;
}

const lastSaleHint = (s) => {
  const last = s.sales.find((sale) => sale.status === 'sold');
  return last ? ` Your last sale was on ${formatDay(last.day)}.` : '';
};

const salesInRange = (s, range) => s.sales.filter((sale) => sale.day >= range.from && sale.day <= range.to);

function unitsByName(sales) {
  const totals = new Map();
  for (const sale of sales) {
    if (sale.status !== 'sold') continue;
    totals.set(sale.name, (totals.get(sale.name) || 0) + sale.quantity);
  }
  return [...totals.entries()].sort((first, second) => second[1] - first[1]);
}

const sellableStock = (group) => group.batches.filter((batch) => !batch.expired).reduce((sum, batch) => sum + batch.quantity, 0);

/** Learned from sales: medicines that are low or will run out within two weeks. */
export function reorderCandidates(s) {
  const rows = [];
  for (const group of s.byName.values()) {
    const stock = sellableStock(group);
    const daily = s.dailyVelocity(group.name);
    const reorderLevel = Math.max(...group.batches.map((batch) => batch.reorderLevel));
    const cover = daily > 0 ? stock / daily : Infinity;
    const isLow = stock <= reorderLevel;
    if (!isLow && cover > 14) continue;
    const target = Math.max(daily > 0 ? Math.ceil(daily * 30) : 0, reorderLevel * 2);
    rows.push({ group, stock, daily, cover, suggested: Math.max(target - stock, 1), isLow });
  }
  return rows.sort((first, second) => first.cover - second.cover || first.stock - second.stock);
}

const notFound = {
  text: "I couldn't find that medicine in your stock. Could you check the spelling?",
  sources: [],
  followUps: ['Which medicines are low on stock?'],
};

export const HANDLERS = {
  greeting: () => ({
    text: 'Hi! What would you like to know about your stock today?',
    sources: [],
    followUps: ['What is expiring soon?', 'What should I reorder?'],
  }),

  smalltalk: () => ({
    text: "You're welcome! Let me know if you need anything else.",
    sources: [],
    followUps: ['What is expiring soon?', 'What should I reorder?'],
  }),

  medical_advice: () => ({
    text: "I can't advise on medical questions like doses or side effects, so please check with a pharmacist or doctor. I'm happy to help with your stock, expiry, sales and restocks.",
    sources: [],
    followUps: ['What is expiring soon?', 'Which medicines are low on stock?'],
  }),

  no_medicines: () => ({
    text: "You haven't added any medicines yet. Add some on the Medicines page and I can help with stock, expiry, sales and restocks.",
    sources: [],
    followUps: [],
  }),

  unavailable: ({ reason }) => ({
    text: `${reason} I can still help with your stock, expiry, sales and orders.`,
    sources: [],
    followUps: ['What is expiring soon?', 'Which medicines are low on stock?'],
  }),

  help: () => ({
    text: 'I can tell you what is expiring or running low, how your sales are going, what to reorder and where your orders stand. I can also draft a restock for you. Just ask in your own words.',
    sources: [],
    followUps: ['What is expiring soon?', 'What should I reorder?'],
  }),

  expiring_soon: ({ s, slots }) => {
    const days = slots.days || 30;
    const rows = s.batches
      .filter((batch) => !batch.expired && batch.quantity > 0 && batch.daysLeft <= days)
      .sort((first, second) => first.daysLeft - second.daysLeft || first.name.localeCompare(second.name));
    if (rows.length === 0) {
      return { text: `Nothing expires in the next ${plural(days, 'day')}.`, sources: [], followUps: ['What should I reorder?'] };
    }
    const name = namer(rows);
    const intro = rows.length === 1 ? `One batch expires in the next ${plural(days, 'day')}:` : `${rows.length} batches expire in the next ${plural(days, 'day')}:`;
    return {
      text: `${intro}\n${bullets(rows.map((batch) => `${name(batch)}: ${units(batch.quantity)}, ${when(batch)}`))}`,
      sources: rows.slice(0, 5).map(batchSource),
      followUps: ['Which batch should I sell first?'],
    };
  },

  expired_stock: ({ s }) => {
    const rows = s.batches.filter((batch) => batch.expired && batch.quantity > 0).sort((first, second) => second.daysLeft - first.daysLeft);
    if (rows.length === 0) return { text: "Nothing has expired, you're all clear.", sources: [], followUps: ['What is expiring soon?'] };
    const name = namer(rows);
    return {
      text: `${rows.length === 1 ? 'One batch has' : `${rows.length} batches have`} expired and can't be sold:\n${bullets(rows.map((batch) => `${name(batch)}: ${units(batch.quantity)}, ${when(batch)}`))}`,
      sources: rows.slice(0, 5).map(batchSource),
      followUps: ['What is the expiry loss?'],
    };
  },

  expiry_loss: ({ s }) => {
    const rows = s.batches.filter((batch) => batch.expired && batch.quantity > 0);
    if (rows.length === 0) return { text: 'No loss so far. Nothing has expired.', sources: [], followUps: ['What is expiring soon?'] };
    const priced = rows.filter((batch) => batch.price > 0);
    const total = priced.reduce((sum, batch) => sum + batch.quantity * batch.price, 0);
    const missing = rows.filter((batch) => !(batch.price > 0));
    const name = namer(rows);
    const detail = priced.length > 0 ? `\n${bullets(priced.map((batch) => `${name(batch)}: ${units(batch.quantity)} at ${money(batch.price)} = ${money(batch.quantity * batch.price)}`))}` : '';
    const note = missing.length ? `\nNo price is saved for ${joinNames(missing.map(name))}, so ${missing.length === 1 ? 'it is' : 'they are'} not counted.` : '';
    return {
      text: `Your expired stock is worth about ${money(total)}.${detail}${note}`,
      sources: rows.slice(0, 5).map(batchSource),
      followUps: ['Which batches have expired?'],
    };
  },

  low_stock: ({ s }) => {
    const rows = s.batches.filter((batch) => batch.low && !batch.expired).sort((first, second) => first.quantity - second.quantity || first.name.localeCompare(second.name));
    if (rows.length === 0) return { text: 'Nothing is running low right now. All good.', sources: [], followUps: ['Give me a stock summary'] };
    const name = namer(rows);
    const lines = rows.map((batch) => (batch.quantity === 0 ? `${name(batch)}: none left` : `${name(batch)}: only ${batch.quantity} left`));
    return {
      text: `${rows.length === 1 ? 'One item is' : `${rows.length} items are`} running low:\n${bullets(lines)}`,
      sources: rows.slice(0, 5).map(batchSource),
      followUps: ['What should I reorder?'],
    };
  },

  out_of_stock: ({ s }) => {
    const rows = s.batches.filter((batch) => batch.quantity === 0);
    if (rows.length === 0) return { text: 'Nothing is out of stock.', sources: [], followUps: ['Which medicines are low on stock?'] };
    const name = namer(rows);
    return {
      text: rows.length <= 4 ? `You're out of ${joinNames(rows.map(name))}.` : `You're out of ${rows.length} items:\n${bullets(rows.map(name), 8)}`,
      sources: rows.slice(0, 5).map(batchSource),
      followUps: ['What should I reorder?'],
    };
  },

  medicine_lookup: ({ s, slots }) => {
    const sections = [];
    const sources = [];
    for (const wanted of (slots.names || []).slice(0, 3)) {
      const group = s.byName.get(wanted.toLowerCase());
      if (!group) continue;
      const batches = [...group.batches].sort((first, second) => first.expiry.localeCompare(second.expiry));
      const total = batches.reduce((sum, batch) => sum + batch.quantity, 0);
      const sellable = sellableStock(group);
      sources.push(...batches.slice(0, 3).map(batchSource));
      if (total === 0) {
        sections.push(`You're out of ${group.name}.`);
        continue;
      }
      if (batches.length === 1) {
        const [batch] = batches;
        const state = batch.expired ? " It has expired, so it can't be sold." : batch.low ? " That's running low." : '';
        sections.push(`You have ${units(batch.quantity)} of ${group.name} (batch ${batch.batchNo}), and it ${when(batch)}.${state}`);
      } else {
        const only = sellable < total ? ` Only ${sellable} can be sold; the rest has expired.` : '';
        sections.push(`You have ${units(total)} of ${group.name} across ${batches.length} batches.${only}\n${bullets(batches.map((batch) => `${batch.batchNo}: ${units(batch.quantity)}, ${when(batch)}`))}`);
      }
    }
    if (sections.length === 0) return notFound;
    const lead = slots.names[0];
    return { text: sections.join('\n\n'), sources: sources.slice(0, 5), followUps: [`Draft a restock for ${lead}`] };
  },

  batch_lookup: ({ slots }) => {
    const batches = slots.batches || [];
    return {
      text: batches.map((batch) => `Batch ${batch.batchNo} is ${batch.name}: ${units(batch.quantity)}, and it ${when(batch)}.`).join('\n'),
      sources: batches.slice(0, 5).map(batchSource),
      followUps: ['What is expiring soon?'],
    };
  },

  medicine_price: ({ s, slots }) => {
    const names = slots.names || [];
    if (names.length === 0) {
      return { text: "Which medicine's price do you want? For example: \"What is the price of Paracetamol?\"", sources: [], followUps: [] };
    }
    const lines = [];
    const sources = [];
    for (const wanted of names.slice(0, 3)) {
      const group = s.byName.get(wanted.toLowerCase());
      if (!group) continue;
      const prices = [...new Set(group.batches.filter((batch) => batch.price > 0).map((batch) => batch.price))];
      sources.push(...group.batches.slice(0, 2).map(batchSource));
      if (prices.length === 0) lines.push(`No price is saved for ${group.name} yet.`);
      else if (prices.length === 1) lines.push(`${group.name} is priced at ${money(prices[0])} per unit.`);
      else lines.push(`${group.name} has different prices by batch:\n${bullets(group.batches.filter((batch) => batch.price > 0).map((batch) => `${batch.batchNo}: ${money(batch.price)} per unit`))}`);
    }
    if (lines.length === 0) return notFound;
    return { text: lines.join('\n'), sources: sources.slice(0, 4), followUps: [`How much ${names[0]} do we have?`] };
  },

  list_medicines: ({ s }) => {
    const groups = [...s.byName.values()].sort((first, second) => first.name.localeCompare(second.name));
    const lines = groups.map((group) => {
      const total = group.batches.reduce((sum, batch) => sum + batch.quantity, 0);
      const sellable = sellableStock(group);
      if (total === 0) return `${group.name}: out of stock`;
      if (sellable === 0) return `${group.name}: ${units(total)}, all expired`;
      return `${group.name}: ${units(sellable)}`;
    });
    return {
      text: `You have ${plural(groups.length, 'medicine')} in your stock:\n${bullets(lines, 15)}`,
      sources: [],
      followUps: ['Which medicines are low on stock?', 'What is expiring soon?'],
    };
  },

  stock_overview: ({ s }) => {
    const live = s.batches.filter((batch) => !batch.expired);
    const sellable = live.reduce((sum, batch) => sum + batch.quantity, 0);
    const expired = s.batches.filter((batch) => batch.expired && batch.quantity > 0).length;
    const expiring = live.filter((batch) => batch.quantity > 0 && batch.daysLeft <= 30).length;
    const low = live.filter((batch) => batch.low).length;
    const empty = s.batches.filter((batch) => batch.quantity === 0).length;
    const issues = [
      expired && `${expired} expired`,
      expiring && `${expiring} expiring within 30 days`,
      low && `${low} running low`,
      empty && `${empty} out of stock`,
    ].filter(Boolean);
    return {
      text: `You have ${plural(s.byName.size, 'medicine')} with ${units(sellable)} ready to sell. ${issues.length ? `Worth a look: ${joinNames(issues)}.` : 'Everything looks healthy.'}`,
      sources: [],
      followUps: ['What is expiring soon?', 'What should I reorder?'],
    };
  },

  inventory_value: ({ s }) => {
    const live = s.batches.filter((batch) => !batch.expired && batch.quantity > 0);
    const priced = live.filter((batch) => batch.price > 0);
    const value = priced.reduce((sum, batch) => sum + batch.quantity * batch.price, 0);
    const unpriced = live.length - priced.length;
    return {
      text: `Your sellable stock is worth about ${money(value)}.${unpriced ? ` ${plural(unpriced, 'batch', 'batches')} ${unpriced === 1 ? 'has' : 'have'} no price saved, so ${unpriced === 1 ? 'it is' : 'they are'} not counted.` : ''}`,
      sources: [],
      followUps: ['What is the expiry loss?'],
    };
  },

  sales_summary: ({ s, slots }) => {
    const range = slots.range || lastDaysRange(s.today, DEFAULT_SALES_DAYS);
    const sales = salesInRange(s, range);
    if (sales.length === 0) return { text: `There are no sales recorded for ${range.label}.${lastSaleHint(s)}`, sources: [], followUps: ['Show my recent sales'] };
    const sold = sales.filter((sale) => sale.status === 'sold');
    const returned = sales.filter((sale) => sale.status === 'returned');
    const total = sold.reduce((sum, sale) => sum + sale.quantity, 0);
    const [top] = unitsByName(sold);
    return {
      text: `For ${range.label} you made ${plural(sold.length, 'sale')} and sold ${units(total)}.${top ? ` ${top[0]} sold the most (${top[1]}).` : ''}${returned.length ? ` ${plural(returned.length, 'sale')} ${returned.length === 1 ? 'was' : 'were'} returned.` : ''}`,
      sources: sold.slice(0, 3).map(saleSource),
      followUps: ['What sells best?'],
    };
  },

  top_sellers: ({ s, slots }) => {
    const range = slots.range || lastDaysRange(s.today, DEFAULT_SALES_DAYS);
    const top = unitsByName(salesInRange(s, range)).slice(0, 3);
    if (top.length === 0) return { text: `There are no sales recorded for ${range.label}.${lastSaleHint(s)}`, sources: [], followUps: ['Show my recent sales'] };
    const [first, ...others] = top;
    return {
      text: `For ${range.label}, ${first[0]} is your best seller with ${units(first[1])}${others.length ? `, followed by ${joinNames(others.map(([name, quantity]) => `${name} (${quantity})`))}` : ''}.`,
      sources: [],
      followUps: ['Which medicines are not selling?'],
    };
  },

  slow_movers: ({ s }) => {
    const cutoff = addDaysToDateOnly(s.today, -60);
    const recent = new Set(s.sales.filter((sale) => sale.status === 'sold' && sale.day >= cutoff).map((sale) => sale.name.toLowerCase()));
    const rows = [...s.byName.values()].filter((group) => sellableStock(group) > 0 && !recent.has(group.name.toLowerCase()));
    if (rows.length === 0) return { text: 'Everything you have in stock has sold in the last 60 days.', sources: [], followUps: ['What sells best?'] };
    return {
      text: `These have stock but haven't sold in 60 days:\n${bullets(rows.map((group) => `${group.name}: ${units(sellableStock(group))}`))}`,
      sources: rows.slice(0, 5).flatMap((group) => group.batches.slice(0, 1).map(batchSource)),
      followUps: ['What is expiring soon?'],
    };
  },

  medicine_sales: ({ s, slots }) => {
    const range = slots.range || lastDaysRange(s.today, DEFAULT_SALES_DAYS);
    const names = (slots.names || []).map((name) => name.toLowerCase());
    const label = slots.names[0];
    const sold = salesInRange(s, range).filter((sale) => names.includes(sale.name.toLowerCase()) && sale.status === 'sold');
    if (sold.length === 0) return { text: `You haven't sold any ${label} during ${range.label}.`, sources: [], followUps: [`How much ${label} do we have?`] };
    const total = sold.reduce((sum, sale) => sum + sale.quantity, 0);
    return {
      text: `You sold ${units(total)} of ${label} during ${range.label} (${plural(sold.length, 'sale')}). The latest was on ${formatDay(sold[0].day)}.`,
      sources: sold.slice(0, 3).map(saleSource),
      followUps: [`How much ${label} do we have?`],
    };
  },

  recent_sales: ({ s }) => {
    const rows = s.sales.slice(0, 5);
    if (rows.length === 0) return { text: "There are no sales yet.", sources: [], followUps: [] };
    return {
      text: `Your latest sales:\n${bullets(rows.map((sale) => `${formatDay(sale.day)}: ${units(sale.quantity)} of ${sale.name}${sale.status === 'returned' ? ' (returned)' : ''}`))}`,
      sources: rows.slice(0, 3).map(saleSource),
      followUps: ['How were sales this week?'],
    };
  },

  returns_summary: ({ s, slots }) => {
    const range = slots.range || lastDaysRange(s.today, DEFAULT_SALES_DAYS);
    const returned = salesInRange(s, range).filter((sale) => sale.status === 'returned');
    if (returned.length === 0) return { text: `No sales were returned during ${range.label}.`, sources: [], followUps: ['How were sales this week?'] };
    return {
      text: `${plural(returned.length, 'sale')} ${returned.length === 1 ? 'was' : 'were'} returned during ${range.label}:\n${bullets(returned.map((sale) => `${formatDay(sale.day)}: ${units(sale.quantity)} of ${sale.name}`))}`,
      sources: returned.slice(0, 3).map(saleSource),
      followUps: [],
    };
  },

  orders_status: ({ s, slots }) => {
    const wanted = slots.orderStatus;
    const followUps = ['What should I reorder?'];
    if (s.orders.length === 0) return { text: "You haven't made any restock orders yet.", sources: [], followUps };
    const only = (status) => s.orders.filter((order) => order.status === status);

    const collapse = (orders) => {
      const groups = new Map();
      for (const order of orders) {
        const key = `${order.supplierName}|${order.lines.map((line) => line.medicineName).join(',')}`;
        const entry = groups.get(key) || { order, times: 0, total: 0 };
        entry.times += 1;
        entry.total += order.lines.reduce((sum, line) => sum + line.quantity, 0);
        groups.set(key, entry);
      }
      return [...groups.values()].map(({ order, times, total }) => {
        const medicines = joinNames(order.lines.map((line) => line.medicineName));
        if (times > 1) return `${medicines} from ${order.supplierName}: ${times} orders, ${units(total)} in all`;
        const day = order.dispatchedDay || order.sentDay || order.createdDay;
        return `${total} ${medicines} from ${order.supplierName}${day ? ` (${formatDay(day)})` : ''}`;
      });
    };

    const parts = [];
    const sources = [];
    const section = (intro, orders, limit = 4) => {
      if (orders.length === 0) return;
      parts.push(`${intro}\n${bullets(collapse(orders), limit)}`);
      sources.push(...orders.slice(0, 2).map((order) => ({ type: 'order', id: order.id, label: `${order.lines[0]?.medicineName || 'Order'} · ${order.supplierName}` })));
    };
    const sent = only('sent');
    const drafted = only('drafted');
    const dispatched = only('dispatched');
    const cancelled = only('cancelled');
    const count = (list, singular, pluralWord) => (list.length === 1 ? `1 ${singular}` : `${list.length} ${pluralWord}`);

    if (!wanted || wanted === 'pending') {
      section(`${count(sent, 'order is', 'orders are')} with suppliers, waiting to be dispatched:`, sent);
      section(`${count(drafted, 'draft is', 'drafts are')} saved but not sent yet:`, drafted, 3);
      if (!wanted) section(`${count(dispatched, 'order has', 'orders have')} been dispatched:`, dispatched, 3);
      if (parts.length === 0) return { text: wanted ? 'No orders are waiting right now.' : "You haven't made any restock orders yet.", sources: [], followUps };
    } else if (wanted === 'sent') {
      section(`${count(sent, 'order is', 'orders are')} with suppliers, waiting to be dispatched:`, sent);
    } else if (wanted === 'drafted') {
      section(`${count(drafted, 'draft is', 'drafts are')} saved but not sent yet:`, drafted);
    } else if (wanted === 'dispatched') {
      section(`${count(dispatched, 'order has', 'orders have')} been dispatched:`, dispatched);
    } else {
      section(`${count(cancelled, 'order was', 'orders were')} cancelled:`, cancelled);
    }
    if (parts.length === 0) return { text: `No orders match that right now.`, sources: [], followUps };
    return { text: parts.join('\n\n'), sources: sources.slice(0, 4), followUps };
  },

  supplier_info: ({ s, slots }) => {
    const names = (slots.names || []).map((name) => name.toLowerCase());
    if (names.length > 0) {
      const suppliers = new Set();
      for (const name of names) for (const batch of s.byName.get(name)?.batches || []) if (batch.supplierName) suppliers.add(batch.supplierName);
      if (suppliers.size === 0) return { text: `No supplier is saved for ${slots.names[0]}.`, sources: [], followUps: [] };
      return { text: `${slots.names[0]} comes from ${joinNames([...suppliers])}.`, sources: [], followUps: [`Draft a restock for ${slots.names[0]}`] };
    }
    const bySupplier = new Map();
    for (const group of s.byName.values()) {
      for (const supplier of new Set(group.batches.map((batch) => batch.supplierName).filter(Boolean))) {
        if (!bySupplier.has(supplier)) bySupplier.set(supplier, new Set());
        bySupplier.get(supplier).add(group.name);
      }
    }
    if (bySupplier.size === 0) return { text: "You haven't saved any suppliers yet.", sources: [], followUps: [] };
    return {
      text: `You buy from ${plural(bySupplier.size, 'supplier')}:\n${bullets([...bySupplier.entries()].map(([supplier, meds]) => `${supplier}: ${[...meds].slice(0, 3).join(', ')}${meds.size > 3 ? ` and ${meds.size - 3} more` : ''}`))}`,
      sources: [],
      followUps: ['Which orders are pending?'],
    };
  },

  reorder_suggestions: ({ s }) => {
    const rows = reorderCandidates(s);
    if (rows.length === 0) {
      return { text: "Nothing needs reordering right now. Everything has enough stock for at least two weeks.", sources: [], followUps: ['What is expiring soon?'] };
    }
    const lines = rows.slice(0, 6).map(({ group, stock, suggested }) => `${group.name}: ${stock} left, order about ${suggested}`);
    return {
      text: `I'd reorder ${rows.length === 1 ? 'this' : 'these'}:\n${bullets(lines, 6)}\nWant me to draft ${rows.length === 1 ? 'it' : 'one'}?`,
      sources: rows.slice(0, 5).flatMap(({ group }) => group.batches.slice(0, 1).map(batchSource)),
      followUps: [`Draft a restock for ${rows[0].group.name}, ${rows[0].suggested} units`],
    };
  },

  fefo_next: ({ s, slots }) => {
    const names = slots.names || [];
    if (names.length === 0) {
      return { text: 'Which medicine do you mean? For example: "Which Paracetamol batch should I sell first?"', sources: [], followUps: [] };
    }
    const group = s.byName.get(names[0].toLowerCase());
    const sellable = (group?.batches || []).filter((batch) => !batch.expired && batch.quantity > 0).sort((first, second) => first.expiry.localeCompare(second.expiry));
    const [next, later] = sellable;
    if (!next) return { text: `You have no sellable ${names[0]} right now.`, sources: [], followUps: [`Draft a restock for ${names[0]}`] };
    return {
      text: `Sell batch ${next.batchNo} of ${next.name} first. It has ${units(next.quantity)} and ${when(next)}${later ? ', sooner than your other batches' : ''}.`,
      sources: [batchSource(next)],
      followUps: [],
    };
  },

  stock_filter: ({ s, slots }) => {
    const filter = slots.comparison;
    const isPrice = filter.field === 'price';
    const opText = { gt: 'more than', gte: 'at least', lt: 'fewer than', lte: 'at most', eq: 'exactly' }[filter.op];
    const test = (value) => ({ gt: value > filter.value, gte: value >= filter.value, lt: value < filter.value, lte: value <= filter.value, eq: value === filter.value }[filter.op]);
    const rows = s.batches
      .filter((batch) => !batch.expired && test(isPrice ? batch.price : batch.quantity))
      .sort((first, second) => (isPrice ? second.price - first.price : second.quantity - first.quantity));
    const what = isPrice ? `a price of ${opText.replace('fewer', 'less')} ${money(filter.value)}` : `${opText} ${units(filter.value)}`;
    if (rows.length === 0) return { text: `Nothing in stock has ${what}.`, sources: [], followUps: [] };
    const name = namer(rows);
    return {
      text: `${rows.length === 1 ? 'One batch has' : `${rows.length} batches have`} ${what}:\n${bullets(rows.map((batch) => `${name(batch)}: ${units(batch.quantity)}${isPrice ? `, ${money(batch.price)} each` : ''}`), 8)}`,
      sources: rows.slice(0, 5).map(batchSource),
      followUps: [],
    };
  },

  draft_restock: async ({ s, slots, userId }) => {
    const name = slots.names?.[0];
    const note = slots.channel || slots.quantity
      ? ` (${[slots.quantity ? `${slots.quantity} units` : '', slots.channel ? channelWord(slots.channel) : ''].filter(Boolean).join(', ')})`
      : '';
    if (!name) {
      const suggestions = reorderCandidates(s).slice(0, 3);
      const hint = suggestions.length
        ? `\nThese are running low:\n${bullets(suggestions.map(({ group, stock, suggested }) => `${group.name}: ${stock} left, suggest ${suggested}`))}`
        : '';
      return {
        text: `Which medicine should I draft a restock for?${note}${hint}`,
        sources: [],
        followUps: suggestions.slice(0, 2).map(({ group, suggested }) => `Draft a restock for ${group.name}, ${suggested} units`),
      };
    }
    const group = s.byName.get(name.toLowerCase());
    if (!group) return notFound;
    const quantity = slots.quantity;
    if (!quantity || quantity < 1) {
      const suggestion = reorderCandidates(s).find((row) => row.group.name === group.name);
      return {
        text: `How many units of ${group.name} should I request?${slots.channel ? ` (${channelWord(slots.channel)})` : ''}${suggestion ? ` I'd suggest ${suggestion.suggested}.` : ''}`,
        sources: [],
        followUps: suggestion ? [`${suggestion.suggested} units by email`] : [],
      };
    }
    // Restock drafts are per batch: use the freshest sellable batch, else the latest one.
    const candidate = [...group.batches].sort((first, second) => second.expiry.localeCompare(first.expiry)).find((batch) => !batch.expired) || group.batches[0];
    const contacts = await Medicine.findOne({ _id: candidate.id, userId }).select('supplierEmail supplierPhone').lean();
    const channel = slots.channel || (contacts?.supplierEmail ? 'email' : contacts?.supplierPhone ? 'whatsapp' : null);
    if (!channel) {
      return {
        text: `Should I draft the ${group.name} restock (${quantity} units) for email or WhatsApp? No supplier contact is saved for it.`,
        sources: [],
        followUps: ['By email', 'By WhatsApp'],
      };
    }
    const draft = await createRestockDraft({ medicineId: candidate.id, quantity, channel }, userId);
    return {
      text: `Done. I saved a draft for ${units(quantity)} of ${group.name} by ${channelWord(channel)}. Nothing has been sent. Review it in Restock first.`,
      sources: [batchSource(candidate)],
      followUps: [],
      createdDrafts: [{
        draftId: draft._id.toString(),
        medicineId: draft.medicineId.toString(),
        quantity: draft.quantity,
        channel: draft.channel,
        status: draft.status,
      }],
    };
  },
};
