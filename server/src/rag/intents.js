import { HANDLERS } from './handlers.js';

/**
 * Predefined queries. `rules` are matched against the normalized message; the
 * summed weight of the matching rules is the intent score. `must` must also match.
 */
export const INTENTS = [
  { id: 'stock_filter', label: 'Filter by units', query: 'Which medicines have more than 30 units?', priority: 5, must: /\d/, rules: [[/\b(more|above|over|greater|higher|less|below|under|fewer|lower|at least|at most|exceed\w*)\b(?: than)?\s*\d+/, 5], [/\b\d+\s*(units?|pcs|pieces)?\s*(and|or|&)?\s*(above|more|plus|over|less|below|under)\b/, 5], [/\b(with|having|has|have|exactly)\s+\d+\s*(units?|pcs|pieces|left|in stock)\b/, 5]] },
  { id: 'greeting', label: 'Greeting', query: 'Hello', priority: 0, rules: [[/^(hi|hello|hey|hii|hiya|namaste|good (morning|afternoon|evening))( doosey)?$/, 4]] },
  { id: 'help', label: 'What can you do?', query: 'What can you do?', priority: 0, rules: [[/\b(help|what can you do|what do you do|capabilit\w*|how do i use|how can you help)\b/, 3]] },
  { id: 'expiring_soon', label: 'Expiring soon', query: 'What is expiring in the next 30 days?', priority: 2, rules: [[/\bexpir(ing|es|e|y)\b/, 2], [/\b(going bad|about to (expire|go bad)|shelf life|near(ing)? expiry|use by|best before|short dated|short expiry)\b/, 3], [/\b(soon|next|within|coming|upcoming)\b/, 1]] },
  { id: 'expired_stock', label: 'Expired batches', query: 'Which batches have expired?', priority: 2, rules: [[/\bexpired\b|\bout of date\b|\bpast (its |their )?(expiry|date)\b|\bgone bad\b/, 3]] },
  { id: 'expiry_loss', label: 'Expiry loss', query: 'What is the expiry loss?', priority: 4, must: /\bexpir/, rules: [[/\b(loss|losses|lost|waste|wastage|wasted|written off|write off)\b/, 3], [/\b(value|worth|cost|money|rupees?|amount)\b/, 3], [/\bexpir/, 1]] },
  { id: 'low_stock', label: 'Low stock', query: 'Which medicines are low on stock?', priority: 3, rules: [[/\b(low stock|low on|(nearly|almost|about to) (out|finished|over|empty|gone)|running (low|out|short)|runs out|shortage|short of|below (the )?(reorder|minimum|threshold)|reorder level|need(s)? (to )?(re)?stock|stock up)\b/, 3], [/\bre-?order\b/, 1]] },
  { id: 'out_of_stock', label: 'Out of stock', query: 'What is out of stock?', priority: 3, rules: [[/\b(out of stock|zero stock|no stock|stockout|stock out|nothing left|sold out|finished|ran out|run out|used up)\b/, 3]] },
  { id: 'reorder_suggestions', label: 'What to reorder', query: 'What should I reorder?', priority: 5, rules: [[/\b(what|which|how (much|many))\b.*\b(reorder(?!\s+(level|point|status))|re-order|order(?!s)|restock(?!\s+(orders?|status))|buy|purchase)\b/, 4], [/\b(suggest|recommend|plan|advice)\w*\b.*\b(reorder|order|restock|purchase)\b/, 4], [/\b(shopping|purchase|order) list\b/, 4], [/\b(reorder|re-order|restock|ordering) (suggestions?|advice|recommendations?|plan|help)\b/, 5], [/\bwhat to (reorder|order|buy|restock)\b/, 5], [/\bwhat (should|do) i (order|buy|reorder|restock)\b/, 5]] },
  { id: 'stock_overview', label: 'Stock summary', query: 'Give me a stock summary', priority: 1, rules: [[/\b(overview|summary|snapshot|status|health|dashboard|big picture)\b/, 2], [/\b(how is|hows|how are|whats) (my |the |our )?(stock|inventory|shop|pharmacy|store)\b/, 3], [/\b(total|all) (stock|medicines|inventory|batches|items)\b/, 2], [/\binventory\b/, 1]] },
  { id: 'list_medicines', label: 'All medicines', query: 'What medicines do I have?', priority: 3, rules: [[/\b(medic\w*|drugs?|items|products|stock)\b.{0,20}\b(available|in stock|do (we|i) have|we have|i have|there)\b/, 5], [/\b(what|which|list|show|give)\b.{0,25}\b(all|every|available)\b.{0,15}\b(medic\w*|drugs?|items|products)\b/, 5], [/\b(list|show|give)( me)?( of)?( all)?( my| our)? (medicines?|drugs?|items|products|inventory)\b/, 5], [/\bwhat do (we|i) (have|stock|carry)\b/, 5], [/\b(medicines?|drugs?) (list|catalog(ue)?)\b/, 5]] },
  { id: 'medicine_price', label: 'Medicine price', query: 'What is the price of ', priority: 3, rules: [[/\b(price|prices|pricing|cost|costs|rate|mrp)\b/, 4]] },
  { id: 'inventory_value', label: 'Stock value', query: 'What is my stock worth?', priority: 4, must: /\b(stock|inventory|medicines?|shop|worth)\b/, rules: [[/\b(value|worth|valuation|investment|capital|money|rupees?|rs|amount of money)\b/, 3]] },
  { id: 'top_sellers', label: 'Best sellers', query: 'What sells best this month?', priority: 5, rules: [[/\b(best|top|most|fast|highest)\b.*\b(sell(ing|ers?)?|sells|sold|moving|popular)\b/, 5], [/\b(fast[- ]moving|bestsell\w*|popular)\b/, 4], [/\bmost (sold|popular|demanded)\b/, 5], [/\b(sell|sells|selling|sold|moving)\b.*\b(best|most|fastest|top|highest)\b/, 5]] },
  { id: 'slow_movers', label: 'Slow movers', query: 'Which medicines are not selling?', priority: 5, rules: [[/\b(slow[- ]moving|slow movers?|dead stock|not (selling|moving|sold)|unsold|no sales|stagnant|idle|isnt selling|arent selling)\b/, 5]] },
  { id: 'recent_sales', label: 'Recent sales', query: 'Show my recent sales', priority: 5, rules: [[/\b(recent|latest|last|previous) (few |5 |five |10 |ten )?(sales?|transactions?)\b/, 5], [/\bsales? (history|log|list)\b/, 4]] },
  { id: 'returns_summary', label: 'Returns', query: 'Which sales were returned?', priority: 4, rules: [[/\b(returned sales?|sales? returned|returns?|refunds?)\b/, 3]] },
  { id: 'sales_summary', label: 'Sales summary', query: 'How were sales this week?', priority: 2, rules: [[/\b(sales|sale|sell|sells|selling|sold|revenue|turnover|business|earned|earnings|income|transactions)\b/, 2], [/\b(today|todays|yesterday|this week|last week|this month|last month)\b/, 1]] },
  { id: 'orders_status', label: 'Restock orders', query: 'Which restock orders are pending?', priority: 3, rules: [[/\b(orders|shipments?|deliver(y|ies)|dispatch(ed)?|restock (status|orders?))\b/, 3], [/\b(pending|awaiting|sent|waiting|outstanding|in transit|cancelled|canceled|drafts?)\b/, 2]] },
  { id: 'supplier_info', label: 'Suppliers', query: 'Who are my suppliers?', priority: 4, rules: [[/\b(suppliers?|vendors?|distributors?|who supplies|supplied by|buy from)\b/, 4]] },
  { id: 'fefo_next', label: 'Batch to sell first', query: 'Which batch should I sell first?', priority: 5, rules: [[/\b(fefo|sell first|which batch|oldest batch|earliest (expiry|batch)|first expir\w*|use first|batch to (sell|use|dispense))\b/, 5]] },
  { id: 'draft_restock', label: 'Draft a restock', query: 'Draft a restock for ', priority: 6, rules: [[/\b(draft|create|prepare|make|write|raise|place|start|generate|compose)\b.{0,40}\b(restock|re-?order|order|purchase)\b/, 6], [/\b(restock|reorder|order)\b.{0,30}\bdraft\b/, 6], [/\b(order|restock|reorder)\b.{0,40}\b\d+\s*(units?|strips?|boxes|packs?|pcs|pieces)\b/, 6], [/^(please )?(order|restock|reorder)\b(?!\s+(suggest\w*|levels?|points?|lists?|status|orders?|history))/, 4]] },
];

export { HANDLERS };

/** Predefined quick queries shown as chips in the chat. */
export const PREDEFINED_QUERIES = INTENTS
  .filter((intent) => !['help', 'greeting', 'draft_restock', 'list_medicines', 'medicine_price', 'inventory_value', 'returns_summary'].includes(intent.id))
  .map(({ id, label, query }) => ({ id, label, query }));
