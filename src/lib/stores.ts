import type {
  BusinessStore,
  InventoryPreferences,
  StoreData,
  StoreSelection
} from '../types';
import { computeBusinessIntelligence, type BiPeriod } from './businessIntelligence';
import { partitionInventoryAlerts } from './inventory';

export interface StoreComparisonRow {
  store: BusinessStore;
  salesRevenue: number;
  cashReceived: number;
  creditSales: number;
  expenses: number;
  netCashFlow: number;
  outstandingCustomerDebt: number;
  inventoryRetailValue: number;
  inventoryCostValue: number;
  lowStockCount: number;
  expiryAlertCount: number;
  readinessGapCount: number;
  salesCount: number;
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

export function resolveRecordStoreId(
  recordStoreId: string | undefined,
  defaultStoreId: string | undefined
): string {
  const clean = (recordStoreId || '').trim();
  return clean || defaultStoreId || '';
}

export function resolveWritableStoreId(
  activeStoreId: StoreSelection,
  stores: BusinessStore[],
  defaultStoreId?: string
): string | undefined {
  if (activeStoreId && activeStoreId !== 'all') {
    const match = stores.find(s => s.id === activeStoreId && s.isActive);
    if (match) return match.id;
  }
  const activeDefault = stores.find(s => s.id === defaultStoreId && s.isActive);
  if (activeDefault) return activeDefault.id;
  const firstActive = stores.find(s => s.isActive);
  return firstActive?.id || defaultStoreId;
}

/**
 * Filters business-wide StoreData down to a single store or returns consolidated
 * deduplicated data when `activeStoreId === 'all'`.
 * Customers remain shared at the business level so identities are never duplicated.
 */
export function filterStoreDataByScope(
  data: StoreData,
  activeStoreId: StoreSelection,
  defaultStoreId?: string
): StoreData {
  if (!activeStoreId || activeStoreId === 'all') {
    return {
      products: uniqueById(data.products || []),
      sales: uniqueById(data.sales || []),
      expenses: uniqueById(data.expenses || []),
      debts: uniqueById(data.debts || []),
      customers: uniqueById(data.customers || []),
      invoices: uniqueById(data.invoices || [])
    };
  }

  const matches = (item: { storeId?: string }) =>
    resolveRecordStoreId(item.storeId, defaultStoreId) === activeStoreId;

  return {
    products: uniqueById((data.products || []).filter(matches)),
    sales: uniqueById((data.sales || []).filter(matches)),
    expenses: uniqueById((data.expenses || []).filter(matches)),
    debts: uniqueById((data.debts || []).filter(matches)),
    customers: uniqueById(data.customers || []),
    invoices: uniqueById((data.invoices || []).filter(matches))
  };
}

/**
 * Computes per-store financial, inventory, alert, and readiness comparison rows
 * without double-counting records across stores.
 */
export function computeMultiStoreComparison(
  data: StoreData,
  stores: BusinessStore[],
  defaultStoreId?: string,
  period: BiPeriod = '30d',
  inventoryPrefs?: InventoryPreferences,
  referenceDate: Date = new Date()
): StoreComparisonRow[] {
  return stores.map(store => {
    const scoped = filterStoreDataByScope(data, store.id, defaultStoreId);
    const bi = computeBusinessIntelligence(scoped, period, referenceDate);
    const alerts = partitionInventoryAlerts(scoped.products, inventoryPrefs, referenceDate);
    return {
      store,
      salesRevenue: bi.recordedSalesRevenue,
      cashReceived: bi.cashSalesReceived,
      creditSales: bi.creditSalesAmount,
      expenses: bi.recordedExpenses,
      netCashFlow: bi.netCashFlow,
      outstandingCustomerDebt: bi.outstandingCustomerDebt,
      inventoryRetailValue: bi.inventoryRetailValue,
      inventoryCostValue: bi.inventoryCostValue,
      lowStockCount: alerts.outOfStock.length + alerts.lowStock.length,
      expiryAlertCount: alerts.expired.length + alerts.expiringSoon.length,
      readinessGapCount: bi.readinessGaps.length,
      salesCount: bi.salesCount
    };
  });
}
