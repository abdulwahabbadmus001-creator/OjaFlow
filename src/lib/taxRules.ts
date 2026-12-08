export const TAX_RULE_VERSION = 'NG-2026.1';
export const TAX_EFFECTIVE_DATE = '2026-01-01';
export const TAX_SOURCE_CHECKED_DATE = '2026-12-01';

export type TaxpayerStructure =
  | 'sole_proprietor'
  | 'limited_company'
  | 'unregistered'
  | 'unknown';

export type TriStateAnswer = 'yes' | 'no' | 'unknown';

export interface TaxProfileInputs {
  structure: TaxpayerStructure;
  state: string;
  isProfessionalService: TriStateAnswer;
  fixedAssetsUnder250m: TriStateAnswer;
  annualTurnoverEstimate: number | null;
  annualRentPaid: number | null;
  isResidentialTenant: TriStateAnswer;
  confirmedDeductibleExpenses: number | null;
}

export interface PitBandRow {
  label: string;
  rate: number;
  taxableAmount: number;
  tax: number;
}

export interface PitCalculationResult {
  ruleVersion: string;
  effectiveDate: string;
  chargeableIncome: number;
  rentReliefApplied: number;
  estimatedTax: number;
  effectiveRatePercent: number;
  breakdown: PitBandRow[];
}

export interface VerifiedTaxRule {
  id: string;
  name: string;
  taxpayerTypes: Array<'sole_proprietor' | 'limited_company' | 'unregistered'>;
  jurisdiction: string;
  authority: string;
  effectiveDate: string;
  sourceTitle: string;
  sourceUrl: string;
  checkedDate: string;
  summary: string;
  filingDeadline: string;
  recordsNeeded: string[];
  ambiguities: string[];
}

export interface SavedTaxEstimateSnapshot {
  id: string;
  ruleVersion: string;
  effectiveDate: string;
  computedAt: string;
  periodLabel: string;
  inputs: TaxProfileInputs;
  turnoverFromRecords: number;
  expensesFromRecords: number;
  pitResult: PitCalculationResult | null;
  vatStatus: string;
  citStatus: string;
  assumptions: string[];
}

export const PIT_BANDS_2026: Array<{
  label: string;
  limit: number | null;
  rate: number;
}> = [
  { label: 'First ₦800,000', limit: 800_000, rate: 0 },
  { label: 'Next ₦2,200,000 (₦800,001 – ₦3,000,000)', limit: 2_200_000, rate: 0.15 },
  { label: 'Next ₦9,000,000 (₦3,000,001 – ₦12,000,000)', limit: 9_000_000, rate: 0.18 },
  { label: 'Next ₦13,000,000 (₦12,000,001 – ₦25,000,000)', limit: 13_000_000, rate: 0.21 },
  { label: 'Next ₦25,000,000 (₦25,000,001 – ₦50,000,000)', limit: 25_000_000, rate: 0.23 },
  { label: 'Above ₦50,000,000', limit: null, rate: 0.25 }
];

export const VERIFIED_TAX_RULES: VerifiedTaxRule[] = [
  {
    id: 'pit_2026',
    name: 'Personal Income Tax (PIT) — Individuals & Sole Proprietors',
    taxpayerTypes: ['sole_proprietor', 'unregistered'],
    jurisdiction: 'State of Residence (State Internal Revenue Service / FCT-IRS)',
    authority: 'Relevant State Internal Revenue Service (coordinated via Joint Revenue Board)',
    effectiveDate: '2026-01-01',
    sourceTitle: 'Nigeria Tax Act 2025 (Section 58 / Fourth Schedule) & Joint Revenue Board',
    sourceUrl: 'https://www.jrb.gov.ng',
    checkedDate: TAX_SOURCE_CHECKED_DATE,
    summary:
      'Applies to individual traders and unregistered/sole-proprietor business profits. The first ₦800,000 of annual chargeable income is taxed at 0%, followed by progressive bands from 15% to 25%. Consolidated Relief Allowance was replaced by targeted reliefs such as Rent Relief (20% of annual residential rent paid, capped at ₦500,000).',
    filingDeadline: '31 March of the year following the year of assessment (self-assessment).',
    recordsNeeded: [
      'Dated sales receipts and daily sales log',
      'Business expense receipts with clear descriptions and dates',
      'Residential lease agreement and rent receipts (if claiming Rent Relief)',
      'Bank statements separating business and personal transfers'
    ],
    ambiguities: [
      'Accounting profit in OjaFlow is not automatically equal to taxable income because not all recorded expenses are tax-deductible.',
      'State-level levies or presumptive tax assessments for micro-traders may vary by state.'
    ]
  },
  {
    id: 'cit_2026',
    name: 'Companies Income Tax (CIT) — Small Company Exemption',
    taxpayerTypes: ['limited_company'],
    jurisdiction: 'Federal (Nigeria)',
    authority: 'Nigeria Revenue Service (NRS, formerly FIRS)',
    effectiveDate: '2026-01-01',
    sourceTitle: 'Nigeria Revenue Service (NRS) — Nigeria Tax Act 2025 & NTAA 2025',
    sourceUrl: 'https://www.nrs.gov.ng',
    checkedDate: TAX_SOURCE_CHECKED_DATE,
    summary:
      'Incorporated companies with annual gross turnover of ₦50,000,000 or less and total fixed assets of ₦250,000,000 or less qualify for 0% CIT, provided they do not provide excluded professional services. Annual self-assessment filing with NRS is still required even when CIT is 0%.',
    filingDeadline: "6 months after the company's accounting year-end.",
    recordsNeeded: [
      'CAC incorporation certificate & Tax ID',
      'Annual turnover records and audited/certified financial statements',
      'Fixed asset register confirming asset value'
    ],
    ambiguities: [
      'Statutory overlap exists between NTA 2025 (₦50M small-company threshold) and NTAA 2025 (₦100M small-business reference). Companies between ₦50M and ₦100M turnover should confirm their exact classification with NRS or a tax professional.',
      'Professional service firms (legal, accounting, consulting, medical, engineering) are excluded regardless of turnover.'
    ]
  },
  {
    id: 'vat_2026',
    name: 'Value Added Tax (VAT) — 7.5% Standard Rate & Small-Business Exemption',
    taxpayerTypes: ['sole_proprietor', 'limited_company', 'unregistered'],
    jurisdiction: 'Federal (Nigeria)',
    authority: 'Nigeria Revenue Service (NRS)',
    effectiveDate: '2026-01-01',
    sourceTitle: 'Nigeria Revenue Service (NRS) — VAT Rules under Nigeria Tax Act 2025',
    sourceUrl: 'https://www.nrs.gov.ng',
    checkedDate: TAX_SOURCE_CHECKED_DATE,
    summary:
      'Standard VAT rate is 7.5%, while essential items such as basic food, educational materials, and medical supplies carry zero-rated/exempt treatment. Businesses with annual turnover of ₦100,000,000 or less AND fixed assets of ₦250,000,000 or less (excluding professional services) are exempt from mandatory VAT registration and monthly charging/filing unless they opt in.',
    filingDeadline: '21st day of the month following the transaction month (when registered/liable).',
    recordsNeeded: [
      'Annual gross turnover tracking',
      'Itemized sales separating standard-rated goods from basic food/exempt goods',
      'Tax invoices showing VAT charged and input VAT paid (if registered)'
    ],
    ambiguities: [
      'Not all products in a trader’s shop are subject to the same VAT rate (e.g., basic food items vs general merchandise).'
    ]
  },
  {
    id: 'wht_2026',
    name: 'Withholding Tax (WHT) — Deduction at Source',
    taxpayerTypes: ['sole_proprietor', 'limited_company'],
    jurisdiction: 'Federal / State (depending on recipient)',
    authority: 'Nigeria Revenue Service (NRS) / State Internal Revenue Service',
    effectiveDate: '2026-01-01',
    sourceTitle: 'Deduction at Source (Withholding Tax) Regulations & NRS Guidance',
    sourceUrl: 'https://www.nrs.gov.ng',
    checkedDate: TAX_SOURCE_CHECKED_DATE,
    summary:
      'WHT is an advance deduction on qualifying payments (contracts, supplies, professional services) that acts as a tax credit for resident recipients. Small companies and unincorporated entities with annual turnover below ₦25,000,000 are exempt from deducting WHT when the supplier has a valid Tax ID and the monthly transaction value is ₦2,000,000 or less.',
    filingDeadline: '21st day of the month following deduction.',
    recordsNeeded: [
      'Supplier Tax IDs',
      'WHT credit receipts received from corporate customers',
      'Monthly supplier payment totals'
    ],
    ambiguities: [
      'Applicable WHT rates depend on the exact transaction schedule (supply of goods vs technical/professional service) and recipient residency.'
    ]
  },
  {
    id: 'registration_records_2026',
    name: 'Tax ID, Recordkeeping & State Obligations',
    taxpayerTypes: ['sole_proprietor', 'limited_company', 'unregistered'],
    jurisdiction: 'Federal & State of Operation',
    authority: 'Nigeria Revenue Service (NRS) & State Internal Revenue Service',
    effectiveDate: '2026-01-01',
    sourceTitle: 'NRS Tax ID Portal & Joint Revenue Board',
    sourceUrl: 'https://taxid.nrs.gov.ng',
    checkedDate: TAX_SOURCE_CHECKED_DATE,
    summary:
      'Businesses and individuals can retrieve or verify their Tax ID using NIN (for individuals) or CAC registration details (for companies). Keeping dated sales, expenses, invoices, and stock records supports accurate self-assessment and protects against estimated assessments.',
    filingDeadline: 'Ongoing recordkeeping; annual returns vary by taxpayer type.',
    recordsNeeded: [
      'NIN / CAC registration number and Tax ID',
      'Complete sales, expense, invoice, and inventory records'
    ],
    ambiguities: [
      'Local government trade permits, signage fees, and market levies vary by state and LGA and are not calculated inside OjaFlow.'
    ]
  }
];

export function calculateRentRelief2026(
  annualRentPaid: number,
  isResidentialTenant: TriStateAnswer
): number {
  if (isResidentialTenant !== 'yes') return 0;
  if (!Number.isFinite(annualRentPaid) || annualRentPaid <= 0) return 0;
  return Math.min(500_000, Math.round(annualRentPaid * 0.2 * 100) / 100);
}

export function calculatePit2026(
  chargeableIncome: number,
  rentReliefApplied: number = 0
): PitCalculationResult {
  const safeIncome = Math.max(0, Math.round(chargeableIncome * 100) / 100);
  let remaining = safeIncome;
  const breakdown: PitBandRow[] = [];
  let totalTax = 0;

  for (const band of PIT_BANDS_2026) {
    if (remaining <= 0) break;
    const slice = band.limit === null ? remaining : Math.min(remaining, band.limit);
    const tax = Math.round(slice * band.rate * 100) / 100;
    totalTax += tax;
    breakdown.push({
      label: band.label,
      rate: band.rate,
      taxableAmount: Math.round(slice * 100) / 100,
      tax
    });
    remaining = Math.round((remaining - slice) * 100) / 100;
  }

  totalTax = Math.round(totalTax * 100) / 100;
  const effectiveRatePercent =
    safeIncome > 0 ? Math.round((totalTax / safeIncome) * 10000) / 100 : 0;

  return {
    ruleVersion: TAX_RULE_VERSION,
    effectiveDate: TAX_EFFECTIVE_DATE,
    chargeableIncome: safeIncome,
    rentReliefApplied,
    estimatedTax: totalTax,
    effectiveRatePercent,
    breakdown
  };
}

export function evaluateThresholds2026(inputs: TaxProfileInputs): {
  vatStatus: string;
  citStatus: string;
  whtStatus: string;
  missingQuestions: string[];
} {
  const missingQuestions: string[] = [];
  if (inputs.structure === 'unknown') missingQuestions.push('Business legal structure');
  if (inputs.isProfessionalService === 'unknown') {
    missingQuestions.push('Whether business provides excluded professional services');
  }
  if (inputs.fixedAssetsUnder250m === 'unknown') {
    missingQuestions.push('Whether total fixed assets are ₦250M or less');
  }
  if (inputs.annualTurnoverEstimate === null) {
    missingQuestions.push('Estimated annual gross turnover');
  }

  const turnover = inputs.annualTurnoverEstimate;

  let vatStatus = 'Insufficient details to assess VAT registration threshold.';
  if (inputs.isProfessionalService === 'yes') {
    vatStatus =
      'Professional service providers are excluded from the small-business VAT exemption and generally must register and charge VAT.';
  } else if (
    turnover !== null &&
    inputs.fixedAssetsUnder250m === 'yes' &&
    inputs.isProfessionalService === 'no'
  ) {
    vatStatus =
      turnover <= 100_000_000
        ? 'Likely exempt from mandatory VAT registration (annual turnover ≤ ₦100M, fixed assets ≤ ₦250M, non-professional service), unless voluntarily opted in.'
        : 'Above the ₦100M small-business turnover threshold — mandatory VAT registration and monthly returns (7.5% standard / zero-rated food & essentials) likely apply.';
  } else if (turnover !== null && turnover > 100_000_000) {
    vatStatus =
      'Estimated annual turnover exceeds ₦100M — mandatory VAT registration likely applies.';
  }

  let citStatus = 'Not applicable (CIT applies only to incorporated limited companies).';
  if (inputs.structure === 'unknown') {
    citStatus = 'Select your business structure to check whether CIT or PIT applies.';
  } else if (inputs.structure === 'limited_company') {
    if (inputs.isProfessionalService === 'yes') {
      citStatus =
        'Professional service companies are excluded from the 0% small-company CIT exemption.';
    } else if (
      turnover !== null &&
      inputs.fixedAssetsUnder250m === 'yes' &&
      inputs.isProfessionalService === 'no'
    ) {
      if (turnover <= 50_000_000) {
        citStatus =
          'Likely qualifies for 0% Small Company CIT (turnover ≤ ₦50M and fixed assets ≤ ₦250M), though annual NRS filing is still required.';
      } else if (turnover <= 100_000_000) {
        citStatus =
          'Turnover sits between ₦50M and ₦100M where NTA 2025 and NTAA 2025 definitions overlap. Confirm classification with NRS or a tax advisor.';
      } else {
        citStatus =
          'Above small-company turnover thresholds; standard company tax assessment and annual NRS filing apply.';
      }
    } else {
      citStatus =
        'Confirm fixed assets (≤ ₦250M), turnover, and professional-service status to evaluate small-company CIT.';
    }
  }

  let whtStatus = 'Provide annual turnover to check small-business WHT deduction exemption.';
  if (turnover !== null) {
    whtStatus =
      turnover < 25_000_000
        ? 'Turnover is below ₦25M: exempt from deducting WHT on supplier transactions ≤ ₦2M/month when the supplier provides a valid Tax ID.'
        : 'Turnover is ₦25M or above: WHT deduction-at-source rules may apply on qualifying supplier/contractor payments.';
  }

  return { vatStatus, citStatus, whtStatus, missingQuestions };
}

const TAX_ESTIMATES_KEY_PREFIX = 'ojaflow:tax-estimates:';

export function loadSavedTaxEstimates(uid: string): SavedTaxEstimateSnapshot[] {
  if (typeof window === 'undefined' || !uid) return [];
  try {
    const raw = window.localStorage.getItem(`${TAX_ESTIMATES_KEY_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveTaxEstimateSnapshot(
  uid: string,
  snapshot: SavedTaxEstimateSnapshot
): SavedTaxEstimateSnapshot[] {
  const existing = loadSavedTaxEstimates(uid);
  const next = [snapshot, ...existing].slice(0, 20);
  if (typeof window !== 'undefined' && uid) {
    try {
      window.localStorage.setItem(
        `${TAX_ESTIMATES_KEY_PREFIX}${uid}`,
        JSON.stringify(next)
      );
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}
