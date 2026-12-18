export function formatINR(value) {
  const num = Number(value || 0);
  return (
    '₹' +
    num.toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

export function createNonce() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export function formatTokenLines(token) {
  if (!token) return '';
  return [
    `1. Denomination: ${token.denomination || '-'}`,
    `2. Serial: ${token.serial || '-'}`,
    `3. Holder: ${token.holder || token.name || '-'}`,
    `4. Mobile: ${token.mobile || '-'}`,
    `5. City: ${token.city || '-'}`,
    `6. Amount: ${token.amount || '-'}`,
    `7. Remarks: ${token.remarks || '-'}`,
  ].join('\n');
}

export function shareViaWhatsApp(text, title = 'SSTT Token') {
  const msg = `${title}\n${text}`;
  window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
}

export function phaseTone(phase) {
  switch (phase) {
    case 'Settled':
      return 'badge-open';
    case 'Cancelled':
      return 'badge-closed';
    case 'Quoted':
    case 'Token issued':
    case 'Payment confirmed':
      return 'badge-warn';
    default:
      return 'badge-info';
  }
}
