"""
Verified Nigerian Tax Rule Registry (Version NG-2026.1)
Effective 1 January 2026 under the Nigeria Tax Act 2025,
Nigeria Tax Administration Act 2025, Nigeria Revenue Service (Establishment) Act 2025,
and Deduction at Source (Withholding Tax) Regulations.

Every rule records its jurisdiction, authority, effective date, source URL,
checked date, and known ambiguities.
"""

from typing import Any

TAX_RULE_VERSION = "NG-2026.1"
TAX_EFFECTIVE_DATE = "2026-01-01"
TAX_SOURCE_CHECKED_DATE = "2026-12-01"

PIT_BANDS_2026: list[dict[str, Any]] = [
    {"label": "First ₦800,000", "limit": 800_000, "rate": 0.00},
    {"label": "Next ₦2,200,000 (₦800,001 – ₦3,000,000)", "limit": 2_200_000, "rate": 0.15},
    {"label": "Next ₦9,000,000 (₦3,000,001 – ₦12,000,000)", "limit": 9_000_000, "rate": 0.18},
    {"label": "Next ₦13,000,000 (₦12,000,001 – ₦25,000,000)", "limit": 13_000_000, "rate": 0.21},
    {"label": "Next ₦25,000,000 (₦25,000,001 – ₦50,000,000)", "limit": 25_000_000, "rate": 0.23},
    {"label": "Above ₦50,000,000", "limit": None, "rate": 0.25},
]

VERIFIED_TAX_RULES: list[dict[str, Any]] = [
    {
        "id": "pit_2026",
        "name": "Personal Income Tax (PIT) — Individuals & Sole Proprietors",
        "taxpayerTypes": ["sole_proprietor", "unregistered"],
        "jurisdiction": "State of Residence (State Internal Revenue Service / FCT-IRS)",
        "authority": "Relevant State Internal Revenue Service (coordinated via Joint Revenue Board)",
        "effectiveDate": "2026-01-01",
        "sourceTitle": "Nigeria Tax Act 2025 (Section 58 / Fourth Schedule) & Joint Revenue Board",
        "sourceUrl": "https://www.jrb.gov.ng",
        "checkedDate": TAX_SOURCE_CHECKED_DATE,
        "summary": "Applies to individual traders and unregistered/sole-proprietor business profits. The first ₦800,000 of annual chargeable income is taxed at 0%, followed by progressive bands from 15% to 25%. Consolidated Relief Allowance was replaced by targeted reliefs such as Rent Relief (20% of annual residential rent paid, capped at ₦500,000).",
        "filingDeadline": "31 March of the year following the year of assessment (self-assessment).",
        "recordsNeeded": [
            "Dated sales receipts and daily sales log",
            "Business expense receipts with clear descriptions and dates",
            "Residential lease agreement and rent receipts (if claiming Rent Relief)",
            "Bank statements separating business and personal transfers",
        ],
        "ambiguities": [
            "Accounting profit in OjaFlow is not automatically equal to taxable income because not all recorded expenses are tax-deductible.",
            "State-level levies or presumptive tax assessments for micro-traders may vary by state.",
        ],
    },
    {
        "id": "cit_2026",
        "name": "Companies Income Tax (CIT) — Small Company Exemption",
        "taxpayerTypes": ["limited_company"],
        "jurisdiction": "Federal (Nigeria)",
        "authority": "Nigeria Revenue Service (NRS, formerly FIRS)",
        "effectiveDate": "2026-01-01",
        "sourceTitle": "Nigeria Revenue Service (NRS) — Nigeria Tax Act 2025 & NTAA 2025",
        "sourceUrl": "https://www.nrs.gov.ng",
        "checkedDate": TAX_SOURCE_CHECKED_DATE,
        "summary": "Incorporated companies with annual gross turnover of ₦50,000,000 or less and total fixed assets of ₦250,000,000 or less qualify for 0% CIT, provided they do not provide excluded professional services. Annual self-assessment filing with NRS is still required even when CIT is 0%.",
        "filingDeadline": "6 months after the company's accounting year-end.",
        "recordsNeeded": [
            "CAC incorporation certificate & Tax ID",
            "Annual turnover records and audited/certified financial statements",
            "Fixed asset register confirming asset value",
        ],
        "ambiguities": [
            "Statutory overlap exists between NTA 2025 (₦50M small-company threshold) and NTAA 2025 (₦100M small-business reference). Companies between ₦50M and ₦100M turnover should confirm their exact classification with NRS or a tax professional.",
            "Professional service firms (legal, accounting, consulting, medical, engineering) are excluded regardless of turnover.",
        ],
    },
    {
        "id": "vat_2026",
        "name": "Value Added Tax (VAT) — 7.5% Standard Rate & Small-Business Exemption",
        "taxpayerTypes": ["sole_proprietor", "limited_company", "unregistered"],
        "jurisdiction": "Federal (Nigeria)",
        "authority": "Nigeria Revenue Service (NRS)",
        "effectiveDate": "2026-01-01",
        "sourceTitle": "Nigeria Revenue Service (NRS) — VAT Rules under Nigeria Tax Act 2025",
        "sourceUrl": "https://www.nrs.gov.ng",
        "checkedDate": TAX_SOURCE_CHECKED_DATE,
        "summary": "Standard VAT rate is 7.5%, while essential items such as basic food, educational materials, and medical supplies carry zero-rated/exempt treatment. Businesses with annual turnover of ₦100,000,000 or less AND fixed assets of ₦250,000,000 or less (excluding professional services) are exempt from mandatory VAT registration and monthly charging/filing unless they opt in.",
        "filingDeadline": "21st day of the month following the transaction month (when registered/liable).",
        "recordsNeeded": [
            "Annual gross turnover tracking",
            "Itemized sales separating standard-rated goods from basic food/exempt goods",
            "Tax invoices showing VAT charged and input VAT paid (if registered)",
        ],
        "ambiguities": [
            "Not all products in a trader's shop are subject to the same VAT rate (e.g., basic food items vs general merchandise).",
        ],
    },
    {
        "id": "wht_2026",
        "name": "Withholding Tax (WHT) — Deduction at Source",
        "taxpayerTypes": ["sole_proprietor", "limited_company"],
        "jurisdiction": "Federal / State (depending on recipient)",
        "authority": "Nigeria Revenue Service (NRS) / State Internal Revenue Service",
        "effectiveDate": "2026-01-01",
        "sourceTitle": "Deduction at Source (Withholding Tax) Regulations & NRS Guidance",
        "sourceUrl": "https://www.nrs.gov.ng",
        "checkedDate": TAX_SOURCE_CHECKED_DATE,
        "summary": "WHT is an advance deduction on qualifying payments (contracts, supplies, professional services) that acts as a tax credit for resident recipients. Small companies and unincorporated entities with annual turnover below ₦25,000,000 are exempt from deducting WHT when the supplier has a valid Tax ID and the monthly transaction value is ₦2,000,000 or less.",
        "filingDeadline": "21st day of the month following deduction.",
        "recordsNeeded": [
            "Supplier Tax IDs",
            "WHT credit receipts received from corporate customers",
            "Monthly supplier payment totals",
        ],
        "ambiguities": [
            "Applicable WHT rates depend on the exact transaction schedule (supply of goods vs technical/professional service) and recipient residency.",
        ],
    },
    {
        "id": "registration_records_2026",
        "name": "Tax ID, Recordkeeping & State Obligations",
        "taxpayerTypes": ["sole_proprietor", "limited_company", "unregistered"],
        "jurisdiction": "Federal & State of Operation",
        "authority": "Nigeria Revenue Service (NRS) & State Internal Revenue Service",
        "effectiveDate": "2026-01-01",
        "sourceTitle": "NRS Tax ID Portal & Joint Revenue Board",
        "sourceUrl": "https://taxid.nrs.gov.ng",
        "checkedDate": TAX_SOURCE_CHECKED_DATE,
        "summary": "Businesses and individuals can retrieve or verify their Tax ID using NIN (for individuals) or CAC registration details (for companies). Keeping dated sales, expenses, invoices, and stock records supports accurate self-assessment and protects against estimated assessments.",
        "filingDeadline": "Ongoing recordkeeping; annual returns vary by taxpayer type.",
        "recordsNeeded": [
            "NIN / CAC registration number and Tax ID",
            "Complete sales, expense, invoice, and inventory records",
        ],
        "ambiguities": [
            "Local government trade permits, signage fees, and market levies vary by state and LGA and are not calculated inside OjaFlow.",
        ],
    },
]


def calculate_pit_2026(chargeable_income: float) -> dict[str, Any]:
    """Deterministic 2026 Nigerian PIT progressive band calculation."""
    remaining = max(0.0, round(float(chargeable_income), 2))
    breakdown: list[dict[str, Any]] = []
    total_tax = 0.0

    for band in PIT_BANDS_2026:
        if remaining <= 0:
            break
        limit = band["limit"]
        taxable_slice = remaining if limit is None else min(remaining, float(limit))
        tax_for_band = round(taxable_slice * float(band["rate"]), 2)
        total_tax += tax_for_band
        breakdown.append(
            {
                "label": band["label"],
                "rate": band["rate"],
                "taxableAmount": round(taxable_slice, 2),
                "tax": tax_for_band,
            }
        )
        remaining = round(remaining - taxable_slice, 2)

    total_tax = round(total_tax, 2)
    effective_rate = (
        round((total_tax / chargeable_income) * 100, 2)
        if chargeable_income > 0
        else 0.0
    )
    return {
        "ruleVersion": TAX_RULE_VERSION,
        "effectiveDate": TAX_EFFECTIVE_DATE,
        "chargeableIncome": round(max(0.0, float(chargeable_income)), 2),
        "estimatedTax": total_tax,
        "effectiveRatePercent": effective_rate,
        "breakdown": breakdown,
    }
