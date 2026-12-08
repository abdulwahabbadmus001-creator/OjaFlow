import type { Debt, Expense, Invoice, Product, Sale, StoreData } from '../types';

export type BiPeriod = '7d' | '30d' | '90d' | 'ytd' | 'all';

export interface BiReadinessGap {
  id: string;
  severity: 'info' | 'warning';
  title: string;
  detail: string;
  count: number;
}

export interface BusinessIntelligenceReport {
  period: BiPeriod;
  periodLabel: string;
  startDate: string | null;
  endDate: string;
  salesCount: number;
  expenseCount: number;
  recordedSalesRevenue: number;
  cashSalesReceived: number;
  creditSalesAmount: number;
  recordedExpenses: number;
  grossProfit: number | null;
  grossProfitReliable: boolean;
  unmatchedSalesForCost: number;
  netCashFlow: number;
  outstandingCustomerDebt: number;
  outstandingSupplierDebt: number;
  unpaidInvoicesTotal: number;
  inventoryRetailValue: number;
  inventoryCostValue: number;
  priorPeriodSales: number | null;
  salesGrowthPercent: number | null;
  topExpenseCategories: Array<{ category: string; amount: number }>;
  readinessGaps: BiReadinessGap[];
  exclusions: string[];
}

function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (!item?.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

function isoDatePrefix(raw: string | undefined): string {
  return (raw || '').trim().slice(0, 10);
}

function isValidIsoDate(raw: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(raw);
}

function formatLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getPeriodBounds(
  period: BiPeriod,
  referenceDate: Date = new Date()
): { startDate: string | null; priorStartDate: string | null; endDate: string; label: string } {
  const end = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const endDate = formatLocalIsoDate(end);

  if (period === 'all') {
    return { startDate: null, priorStartDate: null, endDate, label: 'All recorded history' };
  }
  if (period === 'ytd') {
    const start = new Date(end.getFullYear(), 0, 1);
    return {
      startDate: formatLocalIsoDate(start),
      priorStartDate: null,
      endDate,
      label: `Year to date (${end.getFullYear()})`
    };
  }

  const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
  const start = new Date(end);
  start.setDate(start.getDate() - (days - 1));
  const priorStart = new Date(start);
  priorStart.setDate(priorStart.getDate() - days);

  return {
    startDate: formatLocalIsoDate(start),
    priorStartDate: formatLocalIsoDate(priorStart),
    endDate,
    label: `Last ${days} days`
  };
}

export function computeBusinessIntelligence(
  data: StoreData,
  period: BiPeriod = '30d',
  referenceDate: Date = new Date()
): BusinessIntelligenceReport {
  const sales = uniqueById<Sale>(data.sales || []);
  const expenses = uniqueById<Expense>(data.expenses || []);
  const products = uniqueById<Product>(data.products || []);
  const debts = uniqueById<Debt>(data.debts || []);
  const invoices = uniqueById<Invoice>(data.invoices || []);

  const bounds = getPeriodBounds(period, referenceDate);

  const inRange = (dateStr: string | undefined) => {
    const d = isoDatePrefix(dateStr);
    if (!isValidIsoDate(d)) return period === 'all';
    if (d > bounds.endDate) return false;
    if (bounds.startDate && d < bounds.startDate) return false;
    return true;
  };

  const periodSales = sales.filter(s => inRange(s.createdAt));
  const periodExpenses = expenses.filter(e => inRange(e.createdAt));

  let recordedSalesRevenue = 0;
  let cashSalesReceived = 0;
  let creditSalesAmount = 0;

  for (const s of periodSales) {
    const total = Number.isFinite(s.total) ? s.total : 0;
    recordedSalesRevenue += total;
    if (s.paymentMethod === 'Credit') {
      creditSalesAmount += total;
    } else {
      cashSalesReceived += total;
    }
  }

  const recordedExpenses = periodExpenses.reduce(
    (sum, e) => sum + (Number.isFinite(e.amount) ? e.amount : 0),
    0
  );

  // Cost of Goods Sold & Gross Profit reliability check
  const productByName = new Map(
    products.map(p => [p.name.trim().toLowerCase(), p])
  );
  let grossProfitAccum = 0;
  let unmatchedSalesForCost = 0;
  for (const s of periodSales) {
    const prod = productByName.get((s.itemName || '').trim().toLowerCase());
    if (!prod || !Number.isFinite(prod.costPrice)) {
      unmatchedSalesForCost += 1;
    } else {
      grossProfitAccum += (s.unitPrice - prod.costPrice) * s.quantity;
    }
  }
  const grossProfitReliable = periodSales.length > 0 && unmatchedSalesForCost === 0;
  const grossProfit = periodSales.length > 0 ? Math.round(grossProfitAccum * 100) / 100 : null;

  // Prior period comparison (only if priorStartDate exists and prior records exist)
  let priorPeriodSales: number | null = null;
  let salesGrowthPercent: number | null = null;
  if (bounds.priorStartDate && bounds.startDate) {
    const priorMatches = sales.filter(s => {
      const d = isoDatePrefix(s.createdAt);
      return isValidIsoDate(d) && d >= bounds.priorStartDate! && d < bounds.startDate!;
    });
    if (priorMatches.length > 0) {
      priorPeriodSales = priorMatches.reduce((sum, s) => sum + s.total, 0);
      if (priorPeriodSales > 0) {
        salesGrowthPercent =
          Math.round(((recordedSalesRevenue - priorPeriodSales) / priorPeriodSales) * 1000) / 10;
      }
    }
  }

  const outstandingCustomerDebt = debts
    .filter(d => d.type === 'customer')
    .reduce((sum, d) => sum + Math.max(0, d.amount - d.paid), 0);

  const outstandingSupplierDebt = debts
    .filter(d => d.type === 'supplier')
    .reduce((sum, d) => sum + Math.max(0, d.amount - d.paid), 0);

  const unpaidInvoices = invoices.filter(inv => inv.status !== 'paid');
  const unpaidInvoicesTotal = unpaidInvoices.reduce((sum, inv) => sum + inv.total, 0);

  const inventoryRetailValue = products.reduce(
    (sum, p) => sum + Math.max(0, p.sellingPrice) * Math.max(0, p.stock),
    0
  );
  const inventoryCostValue = products.reduce(
    (sum, p) => sum + Math.max(0, p.costPrice) * Math.max(0, p.stock),
    0
  );

  // Top expense categories
  const categoryMap = new Map<string, number>();
  for (const e of periodExpenses) {
    const cat = (e.category || 'Other').trim() || 'Other';
    categoryMap.set(cat, (categoryMap.get(cat) || 0) + e.amount);
  }
  const topExpenseCategories = [...categoryMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([category, amount]) => ({ category, amount }));

  // Practical Tax-Readiness / Recordkeeping Gaps
  const readinessGaps: BiReadinessGap[] = [];
  const missingCostProducts = products.filter(p => !Number.isFinite(p.costPrice) || p.costPrice <= 0);
  if (missingCostProducts.length > 0) {
    readinessGaps.push({
      id: 'missing-product-cost',
      severity: 'warning',
      title: 'Products missing purchase cost',
      detail: 'Add cost prices in Inventory so gross profit estimates are reliable.',
      count: missingCostProducts.length
    });
  }
  if (unmatchedSalesForCost > 0) {
    readinessGaps.push({
      id: 'unmatched-sales-cost',
      severity: 'info',
      title: 'Sales not linked to an inventory item with cost price',
      detail: 'Some sales items could not be matched to Inventory cost prices, so gross profit excludes their cost.',
      count: unmatchedSalesForCost
    });
  }
  const vagueExpenses = expenses.filter(
    e => !(e.description || '').trim() || !isValidIsoDate(isoDatePrefix(e.createdAt))
  );
  if (vagueExpenses.length > 0) {
    readinessGaps.push({
      id: 'incomplete-expenses',
      severity: 'warning',
      title: 'Expenses missing description or valid date',
      detail: 'Clear descriptions and dates help when preparing records for a tax advisor.',
      count: vagueExpenses.length
    });
  }
  if (unpaidInvoices.length > 0) {
    readinessGaps.push({
      id: 'unpaid-invoices',
      severity: 'info',
      title: 'Open or draft invoices',
      detail: 'Unpaid invoices are excluded from cash received until marked paid.',
      count: unpaidInvoices.length
    });
  }

  return {
    period,
    periodLabel: bounds.label,
    startDate: bounds.startDate,
    endDate: bounds.endDate,
    salesCount: periodSales.length,
    expenseCount: periodExpenses.length,
    recordedSalesRevenue: Math.round(recordedSalesRevenue * 100) / 100,
    cashSalesReceived: Math.round(cashSalesReceived * 100) / 100,
    creditSalesAmount: Math.round(creditSalesAmount * 100) / 100,
    recordedExpenses: Math.round(recordedExpenses * 100) / 100,
    grossProfit,
    grossProfitReliable,
    unmatchedSalesForCost,
    netCashFlow: Math.round((cashSalesReceived - recordedExpenses) * 100) / 100,
    outstandingCustomerDebt: Math.round(outstandingCustomerDebt * 100) / 100,
    outstandingSupplierDebt: Math.round(outstandingSupplierDebt * 100) / 100,
    unpaidInvoicesTotal: Math.round(unpaidInvoicesTotal * 100) / 100,
    inventoryRetailValue: Math.round(inventoryRetailValue * 100) / 100,
    inventoryCostValue: Math.round(inventoryCostValue * 100) / 100,
    priorPeriodSales,
    salesGrowthPercent,
    topExpenseCategories,
    readinessGaps,
    exclusions: [
      'Credit sales are excluded from Cash Received until collected.',
      'Recorded expenses are not automatically treated as tax-deductible.',
      'Unpaid invoices are tracked separately from recorded sales cash.'
    ]
  };
}
