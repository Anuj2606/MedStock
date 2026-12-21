const MESSAGES = {
  INSUFFICIENT_STOCK: 'Not enough stock for this sale.',
  EXPIRED_BATCH: 'This batch has expired and cannot be sold.',
  PAST_EXPIRY_DATE: 'The expiry date cannot be in the past.',
  DUPLICATE_BATCH: 'A batch with this name and batch number already exists.',
  SALE_ALREADY_RETURNED: 'This sale has already been returned.',
  MEDICINE_BATCH_NOT_FOUND: 'A batch from this sale no longer exists, so stock could not be restored.',
  ORDER_ALREADY_DISPATCHED: 'This order has already been dispatched and can no longer change.',
  ORDER_NOT_DRAFTED: 'Only draft orders can be changed. This order has already moved on.',
  INVALID_ORDER_STATUS: 'This order cannot move to that status.',
  SUPPLIER_PHONE_REQUIRED: 'Add a phone number for this supplier before using WhatsApp.',
  INVALID_SUPPLIER_PHONE: 'The supplier phone number looks wrong. It needs 8 to 15 digits.',
  SUPPLIER_EMAIL_REQUIRED: 'Add an email address for this supplier before sending by email.',
  INVALID_SEND_CONFIRMATION: 'That confirmation only applies to WhatsApp drafts.',
  SMTP_NOT_CONFIGURED: 'Email sending is not set up on the server yet.',
  EMAIL_SEND_FAILED: 'The email could not be delivered. Nothing was marked as sent.',
  SUPPLIER_ORDER_NOT_FOUND: 'This order is unavailable. The link may be invalid or expired.',
  UNAUTHORIZED: 'Your session has ended. Please sign in again.',
  INVALID_CREDENTIALS: 'The email or password is incorrect.',
  EMAIL_ALREADY_EXISTS: 'An account with this email already exists.',
  ACCOUNT_NOT_FOUND: 'No account found for this email. Please sign up first.',
  INVALID_OR_EXPIRED_RESET_TOKEN: 'This password reset link is invalid or has expired.',
  INVALID_CURRENT_PASSWORD: 'Your current password is incorrect.',
  VALIDATION_ERROR: 'Please check the details you entered.',
  LLM_NOT_CONFIGURED: 'The assistant is not set up on the server yet.',
  LLM_EMPTY_RESPONSE: 'The assistant did not reply. Please try again.',
  LLM_PROVIDER_ERROR: 'The assistant ran into a problem. Please try again.',
  LLM_PROVIDER_UNAVAILABLE: 'The assistant is unavailable right now. Please try again later.',
  NOT_FOUND: 'This item is unavailable or you do not have access to it.',
  NETWORK_ERROR: 'Cannot reach the server. Check your connection and try again.',
  BAD_RESPONSE: 'The server sent an unexpected response. Please try again.',
  INTERNAL_SERVER_ERROR: 'Something went wrong on the server. Please try again.',
};

const FALLBACK = 'Something went wrong. Please try again.';

function looksLikeRawJson(text) {
  return /^\s*[{[]/.test(text);
}

/** Plain-language text for an ApiError (or any error). Never returns raw JSON. */
export function friendlyMessage(error) {
  if (!error) return FALLBACK;
  if (error.code && MESSAGES[error.code]) return MESSAGES[error.code];
  const text = typeof error === 'string' ? error : error.message;
  if (typeof text === 'string' && text.trim() && !looksLikeRawJson(text)) return text;
  return FALLBACK;
}
