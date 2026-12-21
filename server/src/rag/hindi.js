/*
 * Hindi / Hinglish understanding without any model call: Devanagari digits, common
 * words and phrases are mapped to the English words the router already understands,
 * and leftover Devanagari (usually medicine names) is transliterated to Latin so the
 * fuzzy name matcher can find it.
 */

const DEVANAGARI = /[\u0900-\u097F]/;

const PHRASES = [
  ['कौन सी', 'which'], ['कौन सा', 'which'], ['कौन से', 'which'], ['कौन कौन', 'which'],
  ['ऑर्डर पेंडिंग', 'orders pending'], ['पेंडिंग ऑर्डर', 'pending orders'], ['kaun se order', 'which orders'],
  // Devanagari
  ['पिछले हफ्ते', 'last week'], ['पिछले हफ़्ते', 'last week'], ['पिछले सप्ताह', 'last week'],
  ['इस हफ्ते', 'this week'], ['इस हफ़्ते', 'this week'], ['इस सप्ताह', 'this week'],
  ['पिछले महीने', 'last month'], ['इस महीने', 'this month'],
  ['सबसे ज्यादा', 'most'], ['सबसे ज़्यादा', 'most'], ['सबसे अधिक', 'most'], ['सबसे अच्छा', 'best'], ['सबसे ज्यादा बिकने', 'best selling'],
  ['स्टॉक में नहीं', 'out of stock'], ['स्टॉक खत्म', 'out of stock'],
  ['खत्म हो रही', 'running low'], ['खत्म होने वाली', 'running low'], ['खत्म होने वाला', 'running low'], ['कम बची', 'running low'], ['कम बचा', 'running low'], ['कम स्टॉक', 'low stock'],
  ['कुल कीमत', 'worth'], ['कुल मूल्य', 'worth'],
  ['एक्सपायर होने वाली', 'expiring'], ['एक्सपायर होने वाला', 'expiring'], ['एक्सपायर हो रही', 'expiring'],
  ['ऑर्डर करो', 'order'], ['ऑर्डर करना', 'order'],
  // Hinglish
  ['sabse zyada', 'most'], ['sabse jyada', 'most'], ['sabse acha', 'best'], ['sabse accha', 'best'],
  ['pichle hafte', 'last week'], ['pichhle hafte', 'last week'], ['is hafte', 'this week'],
  ['pichle mahine', 'last month'], ['is mahine', 'this month'],
  ['stock mein nahi', 'out of stock'], ['stock me nahi', 'out of stock'], ['stock mein nahin', 'out of stock'],
  ['expire hone wali', 'expiring'], ['expire hone wala', 'expiring'], ['expire hone wale', 'expiring'], ['expire ho rahi', 'expiring'], ['expire ho rahe', 'expiring'],
  ['kam bachi', 'running low'], ['kam bacha', 'running low'], ['kam bache', 'running low'], ['khatam hone wali', 'running low'], ['khatam hone wale', 'running low'],
  ['sabse pehle', 'first'], ['kitne ki', 'worth'], ['kul keemat', 'worth'], ['kul kimat', 'worth'],
];

const WORDS = {
  // Devanagari
  'कितना': 'how much', 'कितनी': 'how much', 'कितने': 'how many',
  'दवाई': 'medicine', 'दवाइयां': 'medicines', 'दवाइयाँ': 'medicines', 'दवाईयां': 'medicines', 'दवा': 'medicine', 'दवाएं': 'medicines', 'दवाये': 'medicines',
  'स्टॉक': 'stock', 'बिक्री': 'sales', 'बिकी': 'sold', 'बिका': 'sold', 'बिके': 'sold', 'बेची': 'sold', 'बेचा': 'sold',
  'सप्लायर': 'supplier', 'आपूर्तिकर्ता': 'supplier', 'ऑर्डर': 'order', 'आर्डर': 'order', 'ऑर्डर्स': 'orders',
  'मंगाना': 'order', 'मंगवाना': 'order', 'मंगाओ': 'order', 'मंगवाओ': 'order',
  'ड्राफ्ट': 'draft', 'रीस्टॉक': 'restock', 'रिस्टॉक': 'restock', 'रीऑर्डर': 'reorder',
  'एक्सपायर': 'expire', 'एक्सपायरी': 'expiry', 'एक्सपायर्ड': 'expired', 'खत्म': 'finished',
  'बताओ': 'show', 'बताइए': 'show', 'बताएं': 'show', 'दिखाओ': 'show', 'दिखाइए': 'show', 'दिखाएं': 'show', 'बताइये': 'show',
  'क्या': 'what', 'कौन': 'which', 'कौनसी': 'which', 'कौनसा': 'which', 'कौन': 'which', 'कौनसे': 'which',
  'कीमत': 'price', 'दाम': 'price', 'मूल्य': 'price', 'नुकसान': 'loss',
  'ज्यादा': 'more than', 'ज़्यादा': 'more than', 'अधिक': 'more than', 'कम': 'low',
  'मदद': 'help', 'नमस्ते': 'hello', 'नमस्कार': 'hello', 'हैलो': 'hello', 'धन्यवाद': 'thanks', 'शुक्रिया': 'thanks',
  'दिन': 'days', 'दिनों': 'days', 'हफ्ते': 'week', 'हफ़्ते': 'week', 'सप्ताह': 'week', 'महीने': 'month', 'महीना': 'month',
  'बैच': 'batch', 'पहले': 'first', 'बेचना': 'sell', 'वापसी': 'returns', 'वापस': 'return', 'सारांश': 'summary', 'हाल': 'status',
  'आज': 'today', 'कल': 'yesterday', 'बचा': 'left', 'बची': 'left', 'बचे': 'left',
  'पेंडिंग': 'pending', 'लंबित': 'pending', 'बिक': 'sold', 'यूनिट': 'units', 'यूनिट्स': 'units', 'पैकेट': 'units', 'नहीं': 'no',
  // Hinglish
  kitna: 'how much', kitni: 'how much', kitne: 'how many',
  dawai: 'medicine', dawa: 'medicine', davai: 'medicine', dawaai: 'medicine', dawaiyan: 'medicines', dawayein: 'medicines', davaiyan: 'medicines',
  kam: 'low', khatam: 'finished', bika: 'sold', bike: 'sold', biki: 'sold', bechi: 'sold', becha: 'sold', bikri: 'sales',
  zyada: 'more than', jyada: 'more than', aaj: 'today', kal: 'yesterday',
  hafte: 'week', hafta: 'week', mahine: 'month', mahina: 'month', din: 'days',
  batao: 'show', bataiye: 'show', dikhao: 'show', dikhaiye: 'show',
  kya: 'what', kaun: 'which', kaunsi: 'which', kaunsa: 'which', kaunse: 'which',
  namaste: 'hello', shukriya: 'thanks', dhanyavad: 'thanks', madad: 'help',
  kimat: 'price', keemat: 'price', daam: 'price', nuksan: 'loss',
  mangao: 'order', mangwao: 'order', mangwana: 'order', mangana: 'order', pehle: 'first', bechna: 'sell',
  bik: 'sold', pending: 'pending', bacha: 'left', bachi: 'left', bache: 'left', nahi: 'no', nahin: 'no',
};

/** Filler words dropped once a message is recognised as Hindi or Hinglish. */
const FILLER = new Set([
  'है', 'हैं', 'हो', 'का', 'की', 'के', 'में', 'से', 'को', 'और', 'मेरे', 'मेरी', 'मेरा', 'हमारे', 'हमारी', 'हमारा',
  'मुझे', 'मुझको', 'कृपया', 'जी', 'पर', 'ने', 'भी', 'तो', 'वाली', 'वाला', 'वाले', 'रही', 'रहा', 'रहे', 'करो', 'दो', 'ज़रा', 'चाहिए', 'चाहिये',
  'hai', 'hain', 'ho', 'ka', 'ki', 'ke', 'mein', 'me', 'se', 'ko', 'aur', 'mujhe', 'mere', 'meri', 'mera', 'hamare', 'hamari',
  'kripya', 'ji', 'wali', 'wala', 'wale', 'vali', 'rahi', 'rahe', 'raha', 'hone', 'karo', 'do', 'zara', 'chahie', 'chahiye', 'chahiye', 'ye', 'yeh', 'woh', 'toh', 'bhi',
]);

/** Words that, in Latin script, show the message is Hinglish rather than English. */
const HINGLISH_MARKERS = new Set([
  'kitna', 'kitni', 'kitne', 'dawai', 'dawa', 'davai', 'batao', 'bataiye', 'dikhao', 'dikhaiye', 'kaun', 'kaunsi', 'kaunsa', 'kaunse',
  'mujhe', 'hafte', 'mahine', 'nahi', 'nahin', 'aaj', 'sabse', 'zyada', 'jyada', 'khatam', 'bikri', 'namaste', 'shukriya',
  'dhanyavad', 'madad', 'kimat', 'keemat', 'nuksan', 'mangao', 'mangwao', 'kya', 'bacha', 'bachi', 'bache', 'dawaai',
]);

const CONSONANTS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh',
  'स': 's', 'ह': 'h', 'ळ': 'l', 'क़': 'k', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'ड़': 'r', 'ढ़': 'rh', 'फ़': 'f',
};
const VOWELS = {
  'अ': 'a', 'आ': 'a', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o', 'ऋ': 'ri',
};
const MATRAS = {
  'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ृ': 'ri',
};

/** Rough Devanagari -> Latin, good enough for fuzzy matching medicine names. */
export function transliterate(word) {
  const chars = [...word.normalize('NFC')];
  let out = '';
  for (let index = 0; index < chars.length; index += 1) {
    let char = chars[index];
    if (chars[index + 1] === '़') { // nukta
      char += '़';
      index += 1;
    }
    if (CONSONANTS[char]) {
      out += CONSONANTS[char];
      const next = chars[index + 1];
      if (next && (MATRAS[next] || next === '्')) {
        // vowel sign or virama follows: no inherent "a"
      } else if (next && DEVANAGARI.test(next) && next !== 'ं' && next !== 'ँ' && next !== 'ः') {
        out += 'a';
      }
    } else if (VOWELS[char]) out += VOWELS[char];
    else if (MATRAS[char]) out += MATRAS[char];
    else if (char === 'ं' || char === 'ँ') out += 'n';
    else if (char === 'ः') out += 'h';
    else if (char === '्' || char === '़') continue;
    else if (/[\u0966-\u096F]/.test(char)) out += String(char.charCodeAt(0) - 0x0966);
    else out += char;
  }
  return out.replace(/ks/g, 'x');
}

const stripPunctuation = (token) => token.replace(/^[?!.,।"'()]+|[?!.,।"'()]+$/g, '');

/** Returns the message with Hindi/Hinglish rewritten as simple English, or unchanged text. */
export function translateHindi(message) {
  let text = String(message ?? '').normalize('NFC');
  text = text.replace(/[\u0966-\u096F]/g, (digit) => String(digit.charCodeAt(0) - 0x0966));
  const lower = text.toLowerCase();
  const hasDevanagari = DEVANAGARI.test(lower);
  const hasHinglish = !hasDevanagari && lower.split(/\s+/).some((token) => HINGLISH_MARKERS.has(stripPunctuation(token)));
  if (!hasDevanagari && !hasHinglish) return text;

  let working = lower;
  for (const [phrase, english] of PHRASES) working = working.split(phrase).join(` ${english} `);
  const tokens = working.split(/\s+/).map(stripPunctuation).filter(Boolean);
  const output = [];
  for (const token of tokens) {
    if (Object.hasOwn(WORDS, token)) output.push(WORDS[token]);
    else if (FILLER.has(token)) continue;
    else if (DEVANAGARI.test(token)) output.push(transliterate(token));
    else output.push(token);
  }
  return output.join(' ');
}
