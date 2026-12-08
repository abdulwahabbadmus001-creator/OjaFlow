import type { InventoryPreferences, Product } from '../types';

export const DEFAULT_EXPIRY_WARNING_DAYS = 7;
export const MIN_EXPIRY_WARNING_DAYS = 1;
export const MAX_EXPIRY_WARNING_DAYS = 365;

export const MAX_PRODUCT_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
export const ALLOWED_PRODUCT_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp'
]);

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function normalizeExpiryWarningDays(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_EXPIRY_WARNING_DAYS;
  const rounded = Math.round(num);
  if (rounded < MIN_EXPIRY_WARNING_DAYS) return MIN_EXPIRY_WARNING_DAYS;
  if (rounded > MAX_EXPIRY_WARNING_DAYS) return MAX_EXPIRY_WARNING_DAYS;
  return rounded;
}

export function validateExpiryWarningDays(
  value: unknown
): { valid: boolean; value: number; error?: string } {
  const raw = typeof value === 'string' ? value.trim() : value;
  const num = Number(raw);
  if (
    raw === '' ||
    raw === null ||
    raw === undefined ||
    !Number.isFinite(num) ||
    !Number.isInteger(num)
  ) {
    return {
      valid: false,
      value: DEFAULT_EXPIRY_WARNING_DAYS,
      error: `Enter a whole number between ${MIN_EXPIRY_WARNING_DAYS} and ${MAX_EXPIRY_WARNING_DAYS} days.`
    };
  }
  if (num < MIN_EXPIRY_WARNING_DAYS || num > MAX_EXPIRY_WARNING_DAYS) {
    return {
      valid: false,
      value: DEFAULT_EXPIRY_WARNING_DAYS,
      error: `Warning period must be between ${MIN_EXPIRY_WARNING_DAYS} and ${MAX_EXPIRY_WARNING_DAYS} days.`
    };
  }
  return { valid: true, value: num };
}

/**
 * Validates an optional YYYY-MM-DD calendar date without silently substituting today's date.
 */
export function validateExpiryDate(
  raw: string | undefined | null
): { valid: boolean; normalized?: string; error?: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: true, normalized: undefined };
  }

  const match = ISO_DATE_RE.exec(trimmed);
  if (!match) {
    return {
      valid: false,
      error: 'Enter a valid calendar date in YYYY-MM-DD format.'
    };
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return { valid: false, error: 'Invalid calendar month or day.' };
  }

  const parsed = new Date(year, month - 1, day);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return {
      valid: false,
      error: 'That calendar date does not exist.'
    };
  }

  return { valid: true, normalized: trimmed };
}

export type ExpiryStatusKind = 'none' | 'expired' | 'expiring_soon' | 'ok';

export interface ExpiryStatus {
  kind: ExpiryStatusKind;
  daysRemaining: number | null;
  label: string;
}

function toLocalMidnight(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/**
 * Computes expiry status using local calendar dates consistently.
 * Items without an expiry date return 'none' and never trigger expiry warnings.
 */
export function getExpiryStatus(
  expiryDate: string | undefined,
  warningDays: number = DEFAULT_EXPIRY_WARNING_DAYS,
  referenceDate: Date = new Date()
): ExpiryStatus {
  const check = validateExpiryDate(expiryDate);
  if (!check.valid || !check.normalized) {
    return { kind: 'none', daysRemaining: null, label: '' };
  }

  const [y, m, d] = check.normalized.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const today = toLocalMidnight(referenceDate);
  const diffDays = Math.round(
    (target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
  );
  const threshold = normalizeExpiryWarningDays(warningDays);

  if (diffDays < 0) {
    const overdue = Math.abs(diffDays);
    return {
      kind: 'expired',
      daysRemaining: diffDays,
      label: overdue === 1 ? 'Expired 1 day ago' : `Expired ${overdue} days ago`
    };
  }

  if (diffDays === 0) {
    return {
      kind: 'expiring_soon',
      daysRemaining: 0,
      label: 'Expires today'
    };
  }

  if (diffDays <= threshold) {
    return {
      kind: 'expiring_soon',
      daysRemaining: diffDays,
      label:
        diffDays === 1
          ? 'Expires in 1 day'
          : `Expires in ${diffDays} days`
    };
  }

  return {
    kind: 'ok',
    daysRemaining: diffDays,
    label: `Exp ${check.normalized}`
  };
}

export function partitionInventoryAlerts(
  products: Product[],
  prefs?: Partial<InventoryPreferences>,
  referenceDate: Date = new Date()
) {
  const warningDays = normalizeExpiryWarningDays(prefs?.expiryWarningDays);
  const outOfStock: Product[] = [];
  const lowStock: Product[] = [];
  const expired: Product[] = [];
  const expiringSoon: Product[] = [];

  for (const product of products) {
    if (product.stock <= 0) {
      outOfStock.push(product);
    } else if (product.stock <= product.reorderLevel) {
      lowStock.push(product);
    }

    const expiry = getExpiryStatus(product.expiryDate, warningDays, referenceDate);
    if (expiry.kind === 'expired') {
      expired.push(product);
    } else if (expiry.kind === 'expiring_soon') {
      expiringSoon.push(product);
    }
  }

  return {
    warningDays,
    outOfStock,
    lowStock,
    expired,
    expiringSoon
  };
}

export function validateProductImageFile(
  file: File
): { valid: boolean; error?: string } {
  if (!file) {
    return { valid: false, error: 'No image file selected.' };
  }
  if (!ALLOWED_PRODUCT_IMAGE_TYPES.has(file.type)) {
    return {
      valid: false,
      error: 'Unsupported image format. Please upload a JPEG, PNG, or WebP image.'
    };
  }
  if (file.size <= 0) {
    return { valid: false, error: 'The selected image file is empty.' };
  }
  if (file.size > MAX_PRODUCT_IMAGE_BYTES) {
    return {
      valid: false,
      error: 'Image is too large. Maximum allowed size is 2 MB.'
    };
  }
  return { valid: true };
}
