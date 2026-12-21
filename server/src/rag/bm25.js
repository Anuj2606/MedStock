import { levenshtein, tokenize } from './text.js';

/** In-memory BM25 index with typo-tolerant query expansion. */
export class Bm25Index {
  constructor(documents, { k1 = 1.4, b = 0.75 } = {}) {
    this.k1 = k1;
    this.b = b;
    this.docs = documents.map((document) => {
      const tokens = tokenize(document.text);
      const frequencies = new Map();
      for (const token of tokens) frequencies.set(token, (frequencies.get(token) || 0) + 1);
      return { id: document.id, length: tokens.length || 1, frequencies };
    });
    this.averageLength = this.docs.reduce((sum, doc) => sum + doc.length, 0) / (this.docs.length || 1);
    this.documentFrequency = new Map();
    for (const doc of this.docs) {
      for (const token of doc.frequencies.keys()) {
        this.documentFrequency.set(token, (this.documentFrequency.get(token) || 0) + 1);
      }
    }
    this.vocabulary = [...this.documentFrequency.keys()];
  }

  /** Map a query token to a known term, tolerating small typos. */
  resolve(token) {
    if (this.documentFrequency.has(token)) return token;
    if (token.length < 5) return null;
    const allowed = token.length >= 8 ? 2 : 1;
    let best = null;
    let bestDistance = allowed + 1;
    for (const term of this.vocabulary) {
      if (Math.abs(term.length - token.length) > allowed) continue;
      const distance = levenshtein(token, term);
      if (distance < bestDistance) {
        best = term;
        bestDistance = distance;
      }
    }
    return best;
  }

  search(query, limit = 10) {
    const terms = tokenize(query).map((token) => this.resolve(token)).filter(Boolean);
    if (terms.length === 0 || this.docs.length === 0) return [];
    const total = this.docs.length;
    const scored = [];
    for (const doc of this.docs) {
      let score = 0;
      let matched = 0;
      for (const term of terms) {
        const frequency = doc.frequencies.get(term);
        if (!frequency) continue;
        matched += 1;
        const df = this.documentFrequency.get(term);
        const idf = Math.log(1 + (total - df + 0.5) / (df + 0.5));
        const norm = frequency + this.k1 * (1 - this.b + (this.b * doc.length) / this.averageLength);
        score += idf * ((frequency * (this.k1 + 1)) / norm);
      }
      if (score > 0) scored.push({ id: doc.id, score, matched });
    }
    return scored.sort((first, second) => second.score - first.score).slice(0, limit);
  }
}
