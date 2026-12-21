export const ORDER_STATUS_LABEL = {
  drafted: 'Drafted',
  sent: 'Sent',
  dispatched: 'Dispatched',
  cancelled: 'Cancelled',
};

export function orderBadgeVariant(status) {
  if (status === 'cancelled') return 'neutral';
  if (status === 'drafted') return 'expiring';
  return 'healthy';
}

export const EVENT_LABEL = {
  created: 'Draft created',
  sent: 'Sent to supplier',
  dispatched: 'Dispatched by supplier',
  cancelled: 'Cancelled',
};

export const EVENT_ACTOR_LABEL = {
  owner: 'by you',
  supplier: 'by supplier',
  system: 'by system',
};
