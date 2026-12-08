import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import type {
  AppSection,
  BusinessProfile,
  BusinessStore,
  Customer,
  Debt,
  Expense,
  InventoryPreferences,
  Invoice,
  Product,
  Sale,
  StoreData,
  StoreSelection,
  SyncStatus,
  ThemePreference,
  UserProfile
} from './types';
import RouteFallback, { AppShellFallback } from './components/RouteFallback';
import {
  navigateToDashboardHash,
  navigateToLoginHash,
  useAuth
} from './context/AuthContext';

// Lazy-loaded route views (Route-Based Code Splitting)
export const DashboardRoute = lazy(() => import('./pages/Dashboard'));
export const SalesRoute = lazy(() => import('./pages/SalesPage'));
export const StockRoute = lazy(() => import('./pages/InventoryPage'));
export const ExpensesRoute = lazy(() => import('./pages/ExpensesPage'));
export const CustomersRoute = lazy(() => import('./pages/CustomersPage'));
export const InvoicesRoute = lazy(() => import('./pages/InvoicesPage'));
export const DebtsRoute = lazy(() => import('./pages/DebtsPage'));
export const TaxGuidanceRoute = lazy(() => import('./pages/TaxGuidancePage'));
export const StoresRoute = lazy(() => import('./pages/StoresPage'));
export const AuditorsRoute = lazy(() => import('./pages/AuditorsPage'));
export const SettingsRoute = lazy(() => import('./pages/SettingsPage'));

// Lazy-loaded onboarding, auth, admin & modal views
export const AuthRoute = lazy(() => import('./pages/AuthPage'));
export const BusinessSetupRoute = lazy(() => import('./pages/BusinessSetup'));
export const AdminRoute = lazy(() => import('./pages/AdminPage'));
export const OjaChatDrawer = lazy(() => import('./components/OjaChat'));
export const QuickActionSheet = lazy(() => import('./components/QuickAction'));
export const LegalPagesModal = lazy(() => import('./components/LegalPages'));

export type RoutePreloadTarget =
  | AppSection
  | 'expenses'
  | 'customers'
  | 'invoices'
  | 'chat'
  | 'quick';

const routePreloaders: Record<RoutePreloadTarget, () => Promise<unknown>> = {
  home: () => import('./pages/Dashboard'),
  sales: () => import('./pages/SalesPage'),
  inventory: () => import('./pages/InventoryPage'),
  expenses: () => import('./pages/ExpensesPage'),
  customers: () => import('./pages/CustomersPage'),
  invoices: () => import('./pages/InvoicesPage'),
  debts: () => import('./pages/DebtsPage'),
  tax: () => import('./pages/TaxGuidancePage'),
  stores: () => import('./pages/StoresPage'),
  auditors: () => import('./pages/AuditorsPage'),
  more: () => import('./pages/SettingsPage'),
  chat: () => import('./components/OjaChat'),
  quick: () => import('./components/QuickAction')
};

export function preloadRoute(target: RoutePreloadTarget): void {
  const loader = routePreloaders[target];
  if (loader) {
    void loader().catch(() => undefined);
  }
}

export function sectionToHash(section: AppSection): string {
  switch (section) {
    case 'home':
      return '#/dashboard';
    case 'sales':
      return '#/sales';
    case 'expenses':
      return '#/expenses';
    case 'inventory':
      return '#/stock';
    case 'debts':
      return '#/debts';
    case 'customers':
      return '#/customers';
    case 'invoices':
      return '#/invoices';
    case 'tax':
      return '#/tax';
    case 'stores':
      return '#/stores';
    case 'auditors':
      return '#/auditors';
    case 'more':
      return '#/settings';
    default:
      return '#/dashboard';
  }
}

export function syncSectionHash(section: AppSection): void {
  if (typeof window === 'undefined') return;
  const targetHash = sectionToHash(section);
  if (window.location.hash !== targetHash) {
    window.history.replaceState(null, '', targetHash);
  }
}

export function resolveInitialSection(): AppSection {
  if (typeof window === 'undefined') return 'home';
  const slug = window.location.hash
    .replace(/^#\/?/, '')
    .trim()
    .toLowerCase();

  switch (slug) {
    case 'dashboard':
    case 'home':
      return 'home';
    case 'sales':
      return 'sales';
    case 'expenses':
      return 'expenses';
    case 'customers':
      return 'customers';
    case 'invoices':
      return 'invoices';
    case 'stock':
    case 'inventory':
      return 'inventory';
    case 'debts':
      return 'debts';
    case 'tax':
      return 'tax';
    case 'stores':
      return 'stores';
    case 'auditors':
      return 'auditors';
    case 'settings':
    case 'more':
      return 'more';
    default:
      return 'home';
  }
}

/**
 * Router Guard: Ensures only authenticated users can access protected dashboard routes.
 * Unauthenticated visitors are automatically redirected back to `#/login`.
 */
export function ProtectedRoute({
  children,
  fallback
}: {
  children: ReactNode;
  fallback: ReactNode;
}) {
  const { isAuthenticated, isInitializing } = useAuth();

  useEffect(() => {
    if (!isInitializing && !isAuthenticated) {
      const publicAuthRoute = window.location.hash
        .replace(/^#\/?/, '')
        .trim()
        .toLowerCase();
      if (!['login', 'register', 'forgot', 'auth'].includes(publicAuthRoute)) {
        navigateToLoginHash();
      }
    }
  }, [isAuthenticated, isInitializing]);

  if (isInitializing) {
    return <AppShellFallback />;
  }

  if (!isAuthenticated) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
}

/**
 * Router Guard: Ensures authenticated users visiting `#/login` are automatically
 * routed straight to `#/dashboard`, bypassing the login screen entirely.
 */
export function PublicOnlyRoute({
  children,
  fallback = null
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { isAuthenticated, isInitializing } = useAuth();

  useEffect(() => {
    if (!isInitializing && isAuthenticated) {
      navigateToDashboardHash();
    }
  }, [isAuthenticated, isInitializing]);

  if (isInitializing) {
    return <AppShellFallback />;
  }

  if (isAuthenticated) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
}

export interface AppRouterProps {
  section: AppSection;
  setSection: (section: AppSection) => void;
  profile: UserProfile;
  business: BusinessProfile;
  data: StoreData;
  allStoresData: StoreData;
  stores: BusinessStore[];
  defaultStoreId: string;
  activeStoreId: StoreSelection;
  onSelectStore: (next: StoreSelection) => void;
  onRefreshStores: () => Promise<void>;
  onOpenQuick?: () => void;
  actions: {
    addProduct: (item: Product) => void;
    updateProduct: (item: Product) => void;
    addSale: (item: Sale) => void;
    addExpense: (item: Expense) => void;
    addDebt: (item: Debt) => void;
    addCustomer: (item: Customer) => void;
    updateCustomer: (item: Customer) => void;
    addInvoice: (item: Invoice) => void;
    updateInvoice: (item: Invoice) => void;
    updateDebtPaid: (id: string, paid: number) => void;
    setProfile: (next: UserProfile) => void;
    setBusiness: (next: BusinessProfile) => void;
    syncNow: () => Promise<void>;
  };
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
  inventoryPrefs: InventoryPreferences;
  onInventoryPrefsChange: (prefs: InventoryPreferences) => void;
  syncStatus: SyncStatus;
  lastSync: string | null;
  onProfileChange: (next: UserProfile) => void;
  onLogout: () => void;
  onDelete: () => void;
  setLegalPage: (page: 'terms' | 'privacy' | 'faq') => void;
}

export function AppRouter({
  section,
  setSection,
  profile,
  business,
  data,
  allStoresData,
  stores,
  defaultStoreId,
  activeStoreId,
  onSelectStore,
  onRefreshStores,
  onOpenQuick,
  actions,
  theme,
  setTheme,
  inventoryPrefs,
  onInventoryPrefsChange,
  syncStatus,
  lastSync,
  onProfileChange,
  onLogout,
  onDelete,
  setLegalPage
}: AppRouterProps) {
  return (
    <Suspense fallback={<RouteFallback />}>
      {section === 'home' && (
        <DashboardRoute
          profile={profile}
          business={business}
          data={data}
          allStoresData={allStoresData}
          stores={stores}
          defaultStoreId={defaultStoreId}
          activeStoreId={activeStoreId}
          inventoryPrefs={inventoryPrefs}
          onProfileChange={onProfileChange}
          onSelectStore={onSelectStore}
          onOpenStores={() => setSection('stores')}
          onOpenSales={() => setSection('sales')}
          onOpenInventory={() => setSection('inventory')}
          onOpenDebts={() => setSection('debts')}
          onOpenTax={() => setSection('tax')}
          onOpenQuick={onOpenQuick}
          onOpenCustomers={() => setSection('customers')}
        />
      )}

      {section === 'sales' && (
        <SalesRoute
          key={`sales-${activeStoreId}`}
          data={data}
          business={business}
          preferredLanguage={profile.preferredLanguage}
          addSale={actions.addSale}
        />
      )}

      {section === 'expenses' && (
        <ExpensesRoute
          key={`expenses-${activeStoreId}`}
          data={data}
          business={business}
          preferredLanguage={profile.preferredLanguage}
          addExpense={actions.addExpense}
        />
      )}

      {section === 'customers' && (
        <CustomersRoute
          key={`customers-${activeStoreId}`}
          data={data}
          business={business}
          language={profile.preferredLanguage}
          addCustomer={actions.addCustomer}
          updateCustomer={actions.updateCustomer}
          onInvoice={customer => {
            sessionStorage.setItem('ojaflow:invoice-customer', customer.id);
            setSection('invoices');
          }}
        />
      )}

      {section === 'invoices' && (
        <InvoicesRoute
          key={`invoices-${activeStoreId}`}
          data={data}
          business={business}
          language={profile.preferredLanguage}
          addInvoice={actions.addInvoice}
          onUpdate={actions.updateInvoice}
        />
      )}

      {section === 'inventory' && (
        <StockRoute
          key={`inventory-${activeStoreId}`}
          data={data}
          business={business}
          preferredLanguage={profile.preferredLanguage}
          inventoryPrefs={inventoryPrefs}
          addProduct={actions.addProduct}
          updateProduct={actions.updateProduct}
        />
      )}

      {section === 'debts' && (
        <DebtsRoute
          key={`debts-${activeStoreId}`}
          data={data}
          business={business}
          preferredLanguage={profile.preferredLanguage}
          addDebt={actions.addDebt}
          updateDebtPaid={actions.updateDebtPaid}
        />
      )}

      {section === 'tax' && (
        <TaxGuidanceRoute
          profile={profile}
          business={business}
          data={data}
          allStoresData={allStoresData}
        />
      )}

      {section === 'stores' && (
        <StoresRoute
          stores={stores}
          defaultStoreId={defaultStoreId}
          activeStoreId={activeStoreId}
          allStoresData={allStoresData}
          inventoryPrefs={inventoryPrefs}
          onSelectStore={next => {
            onSelectStore(next);
            setSection('home');
          }}
          onRefreshStores={onRefreshStores}
        />
      )}

      {section === 'auditors' && <AuditorsRoute stores={stores} />}

      {section === 'more' && (
        <SettingsRoute
          uid={profile.uid}
          profile={profile}
          business={business}
          data={data}
          onProfile={onProfileChange}
          onBusiness={actions.setBusiness}
          onLogout={onLogout}
          onDelete={onDelete}
          theme={theme}
          setTheme={setTheme}
          inventoryPrefs={inventoryPrefs}
          onInventoryPrefsChange={onInventoryPrefsChange}
          syncStatus={syncStatus}
          lastSync={lastSync}
          onSyncNow={actions.syncNow}
          setLegalPage={setLegalPage}
        />
      )}
    </Suspense>
  );
}
