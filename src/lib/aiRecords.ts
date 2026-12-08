import type { Product } from '../types';
import { validateExpiryDate } from './inventory';

const BARCODE_ALLOWED_RE = /^[A-Za-z0-9._-]{3,64}$/;

/**
 * Validates and normalizes a product barcode (EAN/UPC/Code128/QR SKU).
 * Empty string is allowed because barcode is optional.
 */
export function normalizeBarcode(
  raw: string | undefined | null
): { valid: boolean; normalized?: string; error?: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: true, normalized: undefined };
  }
  if (!BARCODE_ALLOWED_RE.test(trimmed)) {
    return {
      valid: false,
      error:
        'Barcode must be 3 to 64 characters using letters, numbers, dots, underscores, or hyphens.'
    };
  }
  return { valid: true, normalized: trimmed };
}

/**
 * Finds an existing inventory product matching the given barcode, case-insensitively.
 */
export function findProductByBarcode(
  products: Product[],
  barcode: string | undefined | null,
  excludeProductId?: string
): Product | undefined {
  const target = (barcode || '').trim().toLowerCase();
  if (!target) return undefined;
  return products.find(
    p =>
      p.id !== excludeProductId &&
      (p.barcode || '').trim().toLowerCase() === target
  );
}

/**
 * Finds an existing product by exact or close case-insensitive name match.
 */
export function findMatchingProductByName(
  products: Product[],
  name: string | undefined | null
): Product | undefined {
  const needle = (name || '').trim().toLowerCase();
  if (!needle) return undefined;
  const exact = products.find(p => p.name.trim().toLowerCase() === needle);
  if (exact) return exact;
  return products.find(
    p =>
      p.name.trim().toLowerCase().includes(needle) ||
      needle.includes(p.name.trim().toLowerCase())
  );
}

/**
 * Trusted application-side calculation of sale total; never trusts AI arithmetic.
 */
export function computeTrustedSaleTotal(
  quantity: number,
  unitPrice: number
): number {
  if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice)) return 0;
  if (quantity <= 0 || unitPrice < 0) return 0;
  return Math.round(quantity * unitPrice * 100) / 100;
}

export function validateCalendarDateRequired(
  raw: string | undefined | null
): { valid: boolean; normalized?: string; error?: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      error: 'Please enter the transaction date (YYYY-MM-DD).'
    };
  }
  return validateExpiryDate(trimmed);
}
