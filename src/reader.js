// Temporary rule-based order reader. Replace with Gemini later, keeping the same return shape.
export function readOrder(text, products) {
  const lower = text.toLowerCase();
  const product = products.find((p) =>
    [p.name, ...(p.aliases ?? [])].some((n) => lower.includes(n.toLowerCase())));
  const qty = lower.match(/(\d+(?:\.\d+)?)\s*(kg|pcs|pieces?)\b/);
  if (!product || !qty) return null;
  const unit = qty[2] === 'kg' ? 'kg' : 'pcs';
  // Price is only worked out when the message unit matches the product unit.
  const price = unit === product.unit && product.base_price != null ? Number(product.base_price) : null;
  return { product, quantity: Number(qty[1]), unit, unitPrice: price };
}
