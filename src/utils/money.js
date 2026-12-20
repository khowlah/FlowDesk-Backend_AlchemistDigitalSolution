/**
 * Decimal-safe monetary arithmetic utilities using scaled integer math.
 * Avoids IEEE-754 floating-point rounding errors across quantities, unit prices,
 * subtotals, tax amounts, and totals.
 */

const SCALE_CENTS = 2;

/**
 * Parses a non-negative number or numeric string into a scaled integer.
 * @param {number|string} value
 * @param {number} scale - Number of decimal places to scale to.
 * @returns {number}
 */
export function toScaledInt(value, scale = SCALE_CENTS) {
  const num = typeof value === 'string' ? value.trim() : String(value);
  if (!/^-?\d+(\.\d+)?$/.test(num)) {
    throw new Error(`Invalid numeric value: ${value}`);
  }
  const negative = num.startsWith('-');
  const unsigned = negative ? num.slice(1) : num;
  const [intPart, fracPart = ''] = unsigned.split('.');
  const paddedFrac = (fracPart + '0'.repeat(scale + 1)).slice(0, scale + 1);
  const baseDigits = intPart + paddedFrac.slice(0, scale);
  const roundDigit = Number(paddedFrac[scale] || '0');
  let scaled = Number(baseDigits);
  if (roundDigit >= 5) {
    scaled += 1;
  }
  return negative ? -scaled : scaled;
}

/**
 * Rounds an integer scaled by `fromScale` to `toScale` using half-up rounding.
 * @param {number} scaledValue
 * @param {number} factor - Power of 10 difference (e.g., 100 for 2 extra decimals).
 * @returns {number}
 */
function roundHalfUpDivide(scaledValue, factor) {
  if (scaledValue >= 0) {
    return Math.floor((scaledValue + Math.floor(factor / 2)) / factor);
  }
  return -Math.floor((-scaledValue + Math.floor(factor / 2)) / factor);
}

/**
 * Converts integer cents back to a 2-decimal number (e.g., 12345 -> 123.45).
 * @param {number} cents
 * @returns {number}
 */
export function centsToNumber(cents) {
  return Number((cents / 100).toFixed(2));
}

/**
 * Converts a monetary number to exact integer cents.
 * @param {number|string} amount
 * @returns {number}
 */
export function toCents(amount) {
  return toScaledInt(amount, SCALE_CENTS);
}

/**
 * Calculates a line item's monetary total in cents and numeric form.
 * Supports up to 2 decimal places on quantity and unitPrice.
 * @param {number|string} quantity
 * @param {number|string} unitPrice
 * @returns {{ quantity: number, unitPrice: number, lineTotalCents: number, lineTotal: number }}
 */
export function calculateLineItem(quantity, unitPrice) {
  const qtyScaled = toScaledInt(quantity, 2); // scale 10^2
  const priceCents = toScaledInt(unitPrice, 2); // scale 10^2
  const rawProduct = qtyScaled * priceCents; // scale 10^4
  const lineTotalCents = roundHalfUpDivide(rawProduct, 100);

  return {
    quantity: Number((qtyScaled / 100).toFixed(2)),
    unitPrice: centsToNumber(priceCents),
    lineTotalCents,
    lineTotal: centsToNumber(lineTotalCents)
  };
}

/**
 * Calculates full invoice totals server-side from raw line items and a tax rate.
 * @param {Array<{ description: string, quantity: number|string, unit_price: number|string }>} items
 * @param {number|string} taxRate - Fractional tax rate (e.g., 0.10 for 10%).
 * @returns {{
 *   items: Array<{ description: string, quantity: number, unit_price: number, line_total: number }>,
 *   subtotal: number,
 *   tax_amount: number,
 *   total_amount: number
 * }}
 */
export function calculateInvoiceTotals(items, taxRate) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Invoice must contain at least one item');
  }

  const taxRateScaled = toScaledInt(taxRate, 4); // supports up to 4 decimal places e.g. 0.0825
  if (taxRateScaled < 0 || taxRateScaled > 10000) {
    throw new Error('Tax rate must be between 0 and 1');
  }

  let subtotalCents = 0;
  const computedItems = items.map((item) => {
    const computed = calculateLineItem(item.quantity, item.unit_price);
    if (computed.quantity <= 0) {
      throw new Error('Item quantity must be greater than 0');
    }
    if (computed.unitPrice < 0) {
      throw new Error('Item unit_price cannot be negative');
    }
    subtotalCents += computed.lineTotalCents;
    return {
      description: String(item.description).trim(),
      quantity: computed.quantity,
      unit_price: computed.unitPrice,
      line_total: computed.lineTotal
    };
  });

  // subtotalCents (scale 10^2) * taxRateScaled (scale 10^4) => scale 10^6; divide by 10^4 => cents
  const taxCents = roundHalfUpDivide(subtotalCents * taxRateScaled, 10000);
  const totalCents = subtotalCents + taxCents;

  return {
    items: computedItems,
    subtotal: centsToNumber(subtotalCents),
    tax_amount: centsToNumber(taxCents),
    total_amount: centsToNumber(totalCents)
  };
}
