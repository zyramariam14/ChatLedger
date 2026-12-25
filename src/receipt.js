// Picks the amount, UTR, date and payer name out of screenshot text.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function parseReceipt(text) {
  // Amount: a labelled figure, or one written after Rs / INR / ₹
  const amountText = text.match(/(?:amount|paid|₹|\brs\.?|\binr)\s*[:\-]?\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)/i)?.[1];
  const amount = amountText ? Number(amountText.replaceAll(',', '')) : null;
  const utr = text.match(/(?<!\d)\d{12}(?!\d)/)?.[0] ?? null;

  let paidAt = null;
  const date = text.match(/\b(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(\d{4})/);
  const time = text.match(/\b(\d{1,2}):(\d{2})\s*([ap])\.?m/i);
  const month = date ? MONTHS.indexOf(date[2].slice(0, 3).toLowerCase()) : -1;
  if (month >= 0) {
    let hour = time ? Number(time[1]) % 12 : 12;
    if (time && time[3].toLowerCase() === 'p') hour += 12;
    const pad = (n) => String(n).padStart(2, '0');
    const iso = `${date[3]}-${pad(month + 1)}-${pad(date[1])}T${pad(hour)}:${time ? time[2] : '00'}:00+05:30`;
    if (!Number.isNaN(Date.parse(iso))) paidAt = iso;
  }
  const payer = text.match(/\b(?:from|paid by|payer)\s*[:\-]?\s*([A-Za-z][A-Za-z .]{1,60})/i)?.[1].trim() ?? null;
  return { amount: amount > 0 && amount < 1e7 ? amount : null, utr, paidAt, payer };
}

// Score out of 100, as in the design document
export function scoreOrder(receipt, order, customerName, openOrders) {
  let score = 0;
  if (receipt.amount !== null && Number(order.total_amount) === receipt.amount) score += 50;
  const words = (s) => (s ?? '').toLowerCase().split(/\W+/).filter((w) => w.length > 2);
  if (words(receipt.payer).some((w) => words(customerName).includes(w))) score += 25;
  if (receipt.paidAt) {
    const gap = Date.parse(receipt.paidAt) - new Date(order.created_at).getTime();
    if (gap > -3600000 && gap < 48 * 3600000) score += 15;
  }
  if (openOrders === 1) score += 10;
  return score;
}
