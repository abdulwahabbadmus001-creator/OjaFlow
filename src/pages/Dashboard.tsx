import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Circle,
  CircleAlert,
  HandCoins,
  Package,
  Plus,
  ReceiptText,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UserPlus,
  X
} from 'lucide-react';
import type {
  BusinessProfile,
  BusinessStore,
  InventoryPreferences,
  StoreData,
  StoreSelection,
  UserProfile
} from '../types';
import { api } from '../lib/api';
import { money } from '../lib/format';
import { getExpiryStatus, partitionInventoryAlerts } from '../lib/inventory';
import { businessSnapshot } from '../lib/localChat';
import { t } from '../lib/language';
import { computeMultiStoreComparison } from '../lib/stores';
import RouteFallback from '../components/RouteFallback';

const BusinessTrendChart = lazy(
  () => import('../components/BusinessTrendChart')
);

export default function Dashboard({
  profile,
  business,
  data,
  allStoresData,
  stores = [],
  defaultStoreId = '',
  activeStoreId = 'all',
  inventoryPrefs,
  onProfileChange,
  onSelectStore,
  onOpenStores,
  onOpenSales,
  onOpenInventory,
  onOpenDebts,
  onOpenTax,
  onOpenQuick,
  onOpenCustomers
}: {
  profile: UserProfile;
  business: BusinessProfile;
  data: StoreData;
  allStoresData?: StoreData;
  stores?: BusinessStore[];
  defaultStoreId?: string;
  activeStoreId?: StoreSelection;
  inventoryPrefs?: InventoryPreferences;
  onProfileChange?: (next: UserProfile) => void;
  onSelectStore?: (next: StoreSelection) => void;
  onOpenStores?: () => void;
  onOpenSales?: () => void;
  onOpenInventory?: () => void;
  onOpenDebts?: () => void;
  onOpenTax?: () => void;
  onOpenQuick?: () => void;
  onOpenCustomers?: () => void;
}) {
  const [firstVisitActive, setFirstVisitActive] = useState(
    () => profile.gettingStartedSeenAt === null
  );
  const [dismissed, setDismissed] = useState(false);
  const [onboardingSyncError, setOnboardingSyncError] = useState('');
  const lastSeenUidRef = useRef(profile.uid);
  const markAttemptedForUidRef = useRef<string | null>(null);

  useEffect(() => {
    if (lastSeenUidRef.current !== profile.uid) {
      lastSeenUidRef.current = profile.uid;
      markAttemptedForUidRef.current = null;
      setDismissed(false);
      setOnboardingSyncError('');
      setFirstVisitActive(profile.gettingStartedSeenAt === null);
    } else if (profile.gettingStartedSeenAt === null && !dismissed) {
      setFirstVisitActive(true);
    }
  }, [profile.uid, profile.gettingStartedSeenAt, dismissed]);

  async function persistGettingStartedSeen() {
    setOnboardingSyncError('');
    try {
      const result = await api.markGettingStartedSeen();
      onProfileChange?.(result.profile);
    } catch (err) {
      setOnboardingSyncError(
        err instanceof Error
          ? err.message
          : 'Could not save Getting Started status. Please retry.'
      );
    }
  }

  const hasFirstProduct = data.products.length > 0;
  const hasFirstSale = data.sales.length > 0;
  const hasFirstCustomer =
    data.customers.length > 0 ||
    data.sales.some(
      s =>
        Boolean(s.customer?.trim()) &&
        s.customer!.trim().toLowerCase() !== 'walk-in'
    ) ||
    data.debts.some(d => d.type === 'customer');

  const onboardingSteps = [
    {
      id: 'product',
      stepNumber: 1,
      title: 'Add your first product to inventory',
      description:
        'List what you sell with its stock count and selling price so OjaFlow can track your stock automatically.',
      completed: hasFirstProduct,
      ctaLabel: hasFirstProduct ? 'Product added' : 'Add first product',
      icon: Package,
      onAction: onOpenInventory
    },
    {
      id: 'sale',
      stepNumber: 2,
      title: 'Record your first sale',
      description:
        'Log a sale in seconds or use OjaChat voice input to generate your first WhatsApp & PNG receipt.',
      completed: hasFirstSale,
      ctaLabel: hasFirstSale ? 'Sale recorded' : 'Record first sale',
      icon: ReceiptText,
      onAction: onOpenSales
    },
    {
      id: 'customer',
      stepNumber: 3,
      title: 'Add your first customer',
      description:
        'Save a regular buyer’s name and phone number to send instant WhatsApp receipts and track loyalty.',
      completed: hasFirstCustomer,
      ctaLabel: hasFirstCustomer ? 'Customer added' : 'Add first customer',
      icon: UserPlus,
      onAction: onOpenCustomers || onOpenSales
    }
  ];

  const completedStepsCount = onboardingSteps.filter(s => s.completed).length;
  const pendingOnboardingSteps = onboardingSteps.filter(
    step => !step.completed
  );
  const showOnboardingChecklist =
    firstVisitActive && !dismissed && completedStepsCount < 3;

  useEffect(() => {
    if (
      showOnboardingChecklist &&
      profile.gettingStartedSeenAt === null &&
      markAttemptedForUidRef.current !== profile.uid
    ) {
      markAttemptedForUidRef.current = profile.uid;
      void persistGettingStartedSeen();
    }
  }, [showOnboardingChecklist, profile.gettingStartedSeenAt, profile.uid]);

  const snap = businessSnapshot(data);

  const recent = [...data.sales]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 5);

  const inventoryAlerts = partitionInventoryAlerts(data.products, inventoryPrefs);
  const lowStockProducts = inventoryAlerts.lowStock;
  const outOfStockProducts = inventoryAlerts.outOfStock;
  const stockAlerts = [...outOfStockProducts, ...lowStockProducts];
  const expiryAlerts = [...inventoryAlerts.expired, ...inventoryAlerts.expiringSoon];
  const totalUnitsInStock = data.products.reduce(
    (sum, product) => sum + Math.max(0, Number(product.stock) || 0),
    0
  );

  const hour = new Date().getHours();

  const greeting =
    hour < 12
      ? t(profile.preferredLanguage, 'greeting.morning')
      : hour < 17
        ? t(profile.preferredLanguage, 'greeting.afternoon')
        : t(profile.preferredLanguage, 'greeting.evening');

  const salesChange =
    snap.yesterdayRevenue === 0
      ? null
      : ((snap.revenue - snap.yesterdayRevenue) /
          snap.yesterdayRevenue) *
        100;

  return (
    <>
      {stockAlerts.length > 0 && (
        <section
          className="low-stock-alarm-banner"
          role="alert"
          aria-live="assertive"
        >
          <div className="low-stock-alarm-top">
            <div className="low-stock-alarm-icon-wrap">
              <span className="low-stock-alarm-beacon" />
              <BellRing size={22} className="low-stock-alarm-bell" />
            </div>

            <div className="low-stock-alarm-copy">
              <div className="low-stock-alarm-headline">
                <span className="low-stock-alarm-tag">
                  URGENT LOW-STOCK ALARM
                </span>
                <span className="low-stock-alarm-total">
                  Total shop stock: <strong>{totalUnitsInStock} units</strong> across{' '}
                  {data.products.length} item{data.products.length === 1 ? '' : 's'}
                </span>
              </div>

              <h2>
                {outOfStockProducts.length > 0 && lowStockProducts.length > 0
                  ? `${outOfStockProducts.length} item${
                      outOfStockProducts.length === 1 ? '' : 's'
                    } out of stock & ${lowStockProducts.length} running low!`
                  : outOfStockProducts.length > 0
                    ? `${outOfStockProducts.length} product${
                        outOfStockProducts.length === 1 ? '' : 's'
                      } completely out of stock (0 left)!`
                    : `${lowStockProducts.length} product${
                        lowStockProducts.length === 1 ? '' : 's'
                      } running dangerously low on stock!`}
              </h2>
            </div>

            <button
              type="button"
              className="low-stock-alarm-cta"
              onClick={onOpenInventory}
            >
              Restock Now <ArrowRight size={16} />
            </button>
          </div>

          <div className="low-stock-alarm-items">
            {stockAlerts.map(product => {
              const isOut = product.stock <= 0;
              return (
                <button
                  type="button"
                  key={product.id}
                  className={`low-stock-alarm-chip ${isOut ? 'out' : 'low'}`}
                  onClick={onOpenInventory}
                >
                  <span className="chip-dot" />
                  <strong>{product.name}</strong>
                  <span className="chip-count">
                    {isOut
                      ? '0 left • OUT OF STOCK'
                      : `${product.stock} left (min ${product.reorderLevel})`}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {expiryAlerts.length > 0 && (
        <section
          className={`panel attention-panel ${
            inventoryAlerts.expired.length > 0
              ? 'expiry-alert-panel expired'
              : 'expiry-alert-panel soon'
          }`}
          role="status"
        >
          <div className="panel-head">
            <div>
              <span className="eyebrow">EXPIRY WARNING</span>
              <h2>
                {inventoryAlerts.expired.length > 0 &&
                inventoryAlerts.expiringSoon.length > 0
                  ? `${inventoryAlerts.expired.length} expired & ${inventoryAlerts.expiringSoon.length} expiring soon`
                  : inventoryAlerts.expired.length > 0
                    ? `${inventoryAlerts.expired.length} product${
                        inventoryAlerts.expired.length === 1 ? '' : 's'
                      } expired`
                    : `${inventoryAlerts.expiringSoon.length} product${
                        inventoryAlerts.expiringSoon.length === 1 ? '' : 's'
                      } expiring within ${inventoryAlerts.warningDays} days`}
              </h2>
              <div className="expiry-chip-row">
                {expiryAlerts.slice(0, 6).map(product => {
                  const status = getExpiryStatus(
                    product.expiryDate,
                    inventoryAlerts.warningDays
                  );
                  return (
                    <button
                      type="button"
                      key={product.id}
                      className={`expiry-pill ${
                        status.kind === 'expired' ? 'expired' : 'soon'
                      }`}
                      onClick={onOpenInventory}
                    >
                      <CalendarClock size={12} aria-hidden="true" />
                      <strong>{product.name}</strong> · {status.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              className="secondary-btn compact"
              onClick={onOpenInventory}
            >
              Review Stock <ArrowRight size={15} />
            </button>
          </div>
        </section>
      )}

      <header className="page-head dashboard-head">
        <div>
          <span className="eyebrow">
            {t(profile.preferredLanguage, 'dashboard.eyebrow')}
          </span>

          <h1>
            {greeting}, {profile.firstName}.
          </h1>

          <p>
            {t(profile.preferredLanguage, 'dashboard.subtitle')}{' '}
            <strong>{business.businessName}</strong>.
          </p>
        </div>

        <div className="page-head-actions">
          <div className="date-chip">
            {new Intl.DateTimeFormat('en-NG', {
              weekday: 'short',
              day: 'numeric',
              month: 'short'
            }).format(new Date())}
          </div>
        </div>
      </header>

      {showOnboardingChecklist && (
        <section
          className="panel onboarding-checklist-panel"
          aria-label="First-time trader setup checklist"
          style={{
            marginBottom: '1.35rem',
            border: '1px solid rgba(11, 107, 69, 0.25)',
            background:
              'linear-gradient(145deg, rgba(11, 107, 69, 0.06), rgba(16, 185, 129, 0.02))'
          }}
        >
          <div
            className="panel-head"
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: '1rem',
              flexWrap: 'wrap'
            }}
          >
            <div>
              <span
                className="eyebrow"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  color: '#0b6b45',
                  fontWeight: 700
                }}
              >
                <Sparkles size={14} /> GETTING STARTED WITH OJAFLOW (
                {completedStepsCount}/3 COMPLETED)
              </span>
              <h2 style={{ marginTop: '0.25rem' }}>
                {completedStepsCount === 3
                  ? `🎉 ${business.businessName} is 100% set up and ready for business!`
                  : `Welcome to ${business.businessName}! Complete your 3-step shop setup`}
              </h2>
              <p>
                {completedStepsCount === 3
                  ? 'You have added your first product, recorded your first sale, and added your first customer.'
                  : 'Complete these 3 quick steps to unlock automated stock tracking, profit insights, and WhatsApp receipts.'}
              </p>
            </div>
            <button
              type="button"
              className="secondary-btn compact"
              aria-label="Dismiss Getting Started"
              onClick={() => {
                setDismissed(true);
                if (profile.gettingStartedSeenAt === null) {
                  void persistGettingStartedSeen();
                }
              }}
            >
              <X size={15} /> Dismiss
            </button>
          </div>

          {onboardingSyncError && (
            <div className="onboarding-sync-error" role="alert">
              <span>{onboardingSyncError}</span>
              <button
                type="button"
                className="secondary-btn compact"
                onClick={() => void persistGettingStartedSeen()}
              >
                Retry
              </button>
            </div>
          )}

          <div
            className="onboarding-progress-track"
            aria-hidden="true"
            style={{
              height: '8px',
              borderRadius: '999px',
              background: 'rgba(11, 107, 69, 0.12)',
              overflow: 'hidden',
              margin: '0.75rem 0 1.15rem'
            }}
          >
            <div
              style={{
                width: `${Math.round((completedStepsCount / 3) * 100)}%`,
                height: '100%',
                borderRadius: '999px',
                background: 'linear-gradient(90deg, #0b6b45, #10b981)',
                transition: 'width 0.35s ease'
              }}
            />
          </div>

          <div
            className="onboarding-steps-grid"
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
              gap: '0.85rem'
            }}
          >
            {pendingOnboardingSteps.map(step => {
              const StepIcon = step.icon;
              return (
                <div
                  key={step.id}
                  className={`onboarding-step-card ${
                    step.completed ? 'completed' : 'pending'
                  }`}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: '0.85rem',
                    padding: '1rem',
                    borderRadius: '14px',
                    border: step.completed
                      ? '1px solid rgba(16, 185, 129, 0.45)'
                      : '1px solid rgba(148, 163, 184, 0.25)',
                    background: step.completed
                      ? 'rgba(16, 185, 129, 0.08)'
                      : 'var(--surface, rgba(255, 255, 255, 0.7))'
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: '0.55rem'
                      }}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.4rem',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          color: step.completed ? '#059669' : '#64748b',
                          textTransform: 'uppercase',
                          letterSpacing: '0.04em'
                        }}
                      >
                        {step.completed ? (
                          <CheckCircle2 size={18} color="#059669" />
                        ) : (
                          <Circle size={18} color="#64748b" />
                        )}
                        Step {step.stepNumber} •{' '}
                        {step.completed ? 'Done' : 'Pending'}
                      </span>

                      <StepIcon
                        size={18}
                        style={{
                          opacity: step.completed ? 0.9 : 0.65,
                          color: step.completed ? '#059669' : 'inherit'
                        }}
                      />
                    </div>

                    <strong
                      style={{
                        display: 'block',
                        fontSize: '0.98rem',
                        marginBottom: '0.35rem',
                        textDecoration: step.completed ? 'line-through' : 'none',
                        opacity: step.completed ? 0.85 : 1
                      }}
                    >
                      {step.title}
                    </strong>

                    <p
                      style={{
                        margin: 0,
                        fontSize: '0.84rem',
                        lineHeight: 1.45,
                        opacity: 0.82
                      }}
                    >
                      {step.description}
                    </p>
                  </div>

                  <button
                    type="button"
                    className={
                      step.completed
                        ? 'secondary-btn compact'
                        : 'primary-btn compact'
                    }
                    onClick={step.onAction}
                    style={{
                      alignSelf: 'flex-start',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.4rem'
                    }}
                  >
                    {step.completed ? (
                      <>
                        <CheckCircle2 size={15} />
                        <span>{step.ctaLabel}</span>
                      </>
                    ) : (
                      <>
                        <span>{step.ctaLabel}</span>
                        <ArrowRight size={15} />
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {stockAlerts.length > 0 && (
        <section className="panel attention-panel">
          <div className="panel-head">
            <div>
              <span className="eyebrow">INVENTORY ALERT</span>

              <h2>
                {outOfStockProducts.length > 0
                  ? `${outOfStockProducts.length} product${
                      outOfStockProducts.length === 1 ? '' : 's'
                    } out of stock`
                  : `${lowStockProducts.length} product${
                      lowStockProducts.length === 1 ? '' : 's'
                    } running low`}
              </h2>

              <p>
                {outOfStockProducts.length > 0
                  ? 'Some products can no longer be sold until you restock them.'
                  : 'Some products have reached their reorder level and may need restocking soon.'}
              </p>
            </div>

            <CircleAlert size={24} />
          </div>

          <div className="list">
            {stockAlerts.slice(0, 5).map(product => {
              const isOut = product.stock <= 0;

              return (
                <div className="list-row" key={product.id}>
                  <div className="list-icon warning">
                    <CircleAlert size={18} />
                  </div>

                  <div className="grow">
                    <strong>{product.name}</strong>

                    <span>
                      {isOut
                        ? 'This product is out of stock'
                        : `Reorder level: ${product.reorderLevel}`}
                    </span>
                  </div>

                  <span className="status-badge amber">
                    {isOut ? 'Out of stock' : `${product.stock} left`}
                  </span>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            className="primary-btn"
            onClick={onOpenInventory}
          >
            Open inventory <ArrowRight size={17} />
          </button>
        </section>
      )}

      <section className="dashboard-hero">
        <div className="hero-main">
          <span className="hero-label">TODAY&apos;S CASH MOVEMENT</span>

          <strong>{money(snap.cashMovement)}</strong>

          <p>
            Recorded sales minus today&apos;s recorded expenses.
          </p>

          <div className="hero-inline-stats">
            <span>
              <small>
                {t(profile.preferredLanguage, 'dashboard.sales')}
              </small>
              <b>{money(snap.revenue)}</b>
            </span>

            <span>
              <small>
                {t(profile.preferredLanguage, 'dashboard.expenses')}
              </small>
              <b>{money(snap.expenses)}</b>
            </span>

            <span>
              <small>Gross profit estimate</small>
              <b>{money(snap.estimatedGrossProfit)}</b>
            </span>
          </div>
        </div>

        <div className="hero-side">
          <span className="hero-side-label">Sales vs yesterday</span>

          {salesChange === null ? (
            <strong className="neutral-change">
              No prior-day baseline
            </strong>
          ) : (
            <strong
              className={
                salesChange >= 0
                  ? 'positive-change'
                  : 'negative-change'
              }
            >
              {salesChange >= 0 ? (
                <TrendingUp size={20} />
              ) : (
                <TrendingDown size={20} />
              )}

              {Math.abs(salesChange).toFixed(1)}%
            </strong>
          )}

          <small>
            Yesterday: {money(snap.yesterdayRevenue)}
          </small>
        </div>
      </section>

      <Suspense fallback={<RouteFallback label="Loading performance chart…" />}>
        <BusinessTrendChart
          data={data}
          language={profile.preferredLanguage}
        />
      </Suspense>

      <section className="metric-grid refined">
        <Metric
          title="Outstanding customer debt"
          value={money(snap.outstandingCustomerDebt)}
          icon={<HandCoins />}
          note={`${
            data.debts.filter(
              debt =>
                debt.type === 'customer' &&
                debt.amount > debt.paid
            ).length
          } open records`}
          action="Review debts"
          onClick={onOpenDebts}
        />

        <Metric
          title="Inventory retail value"
          value={money(snap.inventoryRetailValue)}
          icon={<Package />}
          note={`${data.products.length} products tracked`}
          action="Open inventory"
          onClick={onOpenInventory}
        />

        <Metric
          title="Customers"
          value={String(data.customers.length)}
          icon={<ReceiptText />}
          note={`${data.invoices.length} invoice${
            data.invoices.length === 1 ? '' : 's'
          } created`}
          action="Open CRM"
          onClick={onOpenSales}
        />

        <Metric
          title="Low-stock items"
          value={String(stockAlerts.length)}
          icon={<CircleAlert />}
          note={
            stockAlerts.length
              ? 'Needs your attention'
              : 'Stock levels look healthy'
          }
          action="Check stock"
          onClick={onOpenInventory}
          warning={stockAlerts.length > 0}
        />
      </section>

      <section className="dashboard-grid polished">
        <article className="panel activity-panel">
          <div className="panel-head">
            <div>
              <span className="eyebrow">RECENT ACTIVITY</span>
              <h2>Latest sales</h2>
            </div>

            <button
              className="panel-link"
              onClick={onOpenSales}
            >
              View all <ArrowRight size={16} />
            </button>
          </div>

          {recent.length ? (
            <div className="list">
              {recent.map(sale => (
                <div className="list-row" key={sale.id}>
                  <div className="list-icon">
                    <ReceiptText size={18} />
                  </div>

                  <div className="grow">
                    <strong>{sale.itemName}</strong>

                    <span>
                      {sale.quantity} item
                      {sale.quantity === 1 ? '' : 's'} •{' '}
                      {sale.paymentMethod}
                    </span>
                  </div>

                  <strong>{money(sale.total)}</strong>
                </div>
              ))}
            </div>
          ) : (
            <Empty text="Your first recorded sale will appear here." />
          )}
        </article>

        <article className="panel attention-panel">
          <div className="panel-head">
            <div>
              <span className="eyebrow">ATTENTION</span>
              <h2>Stock watch</h2>
            </div>

            <button
              className="panel-link"
              onClick={onOpenInventory}
            >
              Inventory <ArrowRight size={16} />
            </button>
          </div>

          {stockAlerts.length ? (
            <div className="list">
              {stockAlerts.slice(0, 4).map(product => (
                <div className="list-row" key={product.id}>
                  <div className="list-icon warning">
                    <CircleAlert size={18} />
                  </div>

                  <div className="grow">
                    <strong>{product.name}</strong>

                    <span>
                      Reorder at {product.reorderLevel}
                    </span>
                  </div>

                  <span className="status-badge amber">
                    {product.stock <= 0
                      ? 'Out of stock'
                      : `${product.stock} left`}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <Empty text="No product is currently at its reorder level." />
          )}
        </article>
      </section>

      {activeStoreId === 'all' && stores.length > 1 && allStoresData && (
        <section className="panel tax-dashboard-card">
          <div className="panel-head">
            <div>
              <span className="eyebrow">CENTRALIZED MULTI-STORE MONITOR (30 DAYS)</span>
              <h2>Branch performance comparison</h2>
              <p>
                Consolidated across {stores.length} stores without double-counting transactions.
              </p>
            </div>
            {onOpenStores && (
              <button type="button" className="secondary-btn compact" onClick={onOpenStores}>
                Manage stores <ArrowRight size={15} />
              </button>
            )}
          </div>
          <div className="list">
            {computeMultiStoreComparison(
              allStoresData,
              stores,
              defaultStoreId,
              '30d',
              inventoryPrefs
            ).map(row => (
              <div className="list-row" key={row.store.id}>
                <div className="grow">
                  <strong>
                    {row.store.name} ({row.store.code})
                  </strong>
                  <span>
                    Sales: {money(row.salesRevenue)} • Cash: {money(row.cashReceived)} • Expenses: {money(row.expenses)}
                    {row.lowStockCount > 0 ? ` • ${row.lowStockCount} low stock` : ''}
                  </span>
                </div>
                {onSelectStore && (
                  <button
                    type="button"
                    className="secondary-btn compact"
                    onClick={() => onSelectStore(row.store.id)}
                  >
                    Open <ArrowRight size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {onOpenTax && (
        <section className="panel tax-dashboard-card">
          <div className="panel-head">
            <div>
              <span className="eyebrow">BUSINESS INTELLIGENCE &amp; TAX READINESS</span>
              <h2>Cash vs. credit &amp; 2026 Nigerian tax guidance</h2>
              <p>
                Review your period cash flow, recordkeeping gaps, and verified 2026 tax thresholds for {business.businessName}.
              </p>
            </div>
            <button type="button" className="secondary-btn" onClick={onOpenTax}>
              Open Tax &amp; BI <ArrowRight size={16} />
            </button>
          </div>
        </section>
      )}
    </>
  );
}

function Metric({
  title,
  value,
  note,
  icon,
  action,
  onClick,
  warning
}: {
  title: string;
  value: string;
  note: string;
  icon: React.ReactNode;
  action: string;
  onClick?: () => void;
  warning?: boolean;
}) {
  return (
    <article
      className={`metric-card refined-card ${
        warning ? 'warning-card' : ''
      }`}
    >
      <div className="metric-top">
        <span>{title}</span>
        <div className="metric-icon">{icon}</div>
      </div>

      <strong className="metric-value">{value}</strong>

      <small>{note}</small>

      <button
        className="metric-action"
        onClick={onClick}
        disabled={!onClick}
      >
        {action} <ArrowRight size={14} />
      </button>
    </article>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="empty-state">{text}</div>;
}