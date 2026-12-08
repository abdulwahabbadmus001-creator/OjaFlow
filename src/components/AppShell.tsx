import { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  CircleUserRound,
  FileText,
  HandCoins,
  Home,
  LayoutGrid,
  MessageCircleMore,
  Package,
  Plus,
  ReceiptText,
  Scale,
  Settings,
  ShieldCheck,
  Store,
  Users,
  WalletCards,
  Wifi,
  WifiOff,
  X
} from 'lucide-react';
import type {
  AppSection,
  BusinessProfile,
  BusinessStore,
  StoreSelection,
  SyncStatus,
  UserNotificationItem,
  UserProfile
} from '../types';
import type { ReactNode } from 'react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { scheduleDeferredTask } from '../lib/storage';
import { preloadRoute } from '../router';
import MaintenanceBanner from './MaintenanceBanner';
import PwaInstallBanner from './PwaInstallBanner';
import BrandLogo from './BrandLogo';

const primaryBottomNav: Array<{
  id: 'home' | 'sales' | 'expenses' | 'inventory' | 'debts';
  key: 'nav.home' | 'nav.sales' | 'nav.expenses' | 'nav.inventory' | 'nav.debts';
  icon: typeof Home;
}> = [
  { id: 'home', key: 'nav.home', icon: Home },
  { id: 'sales', key: 'nav.sales', icon: ReceiptText },
  { id: 'expenses', key: 'nav.expenses', icon: WalletCards },
  { id: 'inventory', key: 'nav.inventory', icon: Package },
  { id: 'debts', key: 'nav.debts', icon: HandCoins }
];

export default function AppShell({
  section,
  setSection,
  profile,
  business,
  stores = [],
  activeStoreId = 'all',
  onSelectStore,
  children,
  onQuick,
  onChat,
  syncStatus,
  pendingOfflineCount = 0,
  syncToast = null,
  onDismissSyncToast
}: {
  section: AppSection;
  setSection: (section: AppSection) => void;
  profile: UserProfile;
  business: BusinessProfile;
  stores?: BusinessStore[];
  activeStoreId?: StoreSelection;
  onSelectStore?: (next: StoreSelection) => void;
  children: ReactNode;
  onQuick: () => void;
  onChat: () => void;
  syncStatus: SyncStatus;
  pendingOfflineCount?: number;
  syncToast?: string | null;
  onDismissSyncToast?: () => void;
}) {
  const { tr } = useI18n();
  const [moreOpen, setMoreOpen] = useState(false);
  const [notifications, setNotifications] = useState<UserNotificationItem[]>(
    []
  );

  useEffect(() => {
    if (!moreOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMoreOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [moreOpen]);

  useEffect(() => {
    let active = true;

    async function fetchNotifications() {
      if (!navigator.onLine) return;
      try {
        const res = await api.myNotifications();
        if (active) {
          setNotifications(
            (res.notifications || []).filter(item => !item.isRead)
          );
        }
      } catch {
        /* ignore background polling errors */
      }
    }

    const cancelInitial = scheduleDeferredTask(() => {
      void fetchNotifications();
    }, 800);
    const timer = window.setInterval(() => {
      void fetchNotifications();
    }, 10000);

    return () => {
      active = false;
      cancelInitial();
      window.clearInterval(timer);
    };
  }, [profile.uid]);

  async function dismissNotification(id: string) {
    setNotifications(current => current.filter(item => item.id !== id));
    try {
      await api.markNotificationRead(id);
    } catch {
      /* ignore */
    }
  }

  async function dismissAllNotifications() {
    setNotifications([]);
    try {
      await api.markAllNotificationsRead();
    } catch {
      /* ignore */
    }
  }

  const initials = `${profile.firstName?.[0] || ''}${
    profile.lastName?.[0] || ''
  }`.toUpperCase();

  const online = syncStatus !== 'offline' && syncStatus !== 'error';

  const statusLabel =
    syncStatus === 'syncing'
      ? pendingOfflineCount > 0
        ? `${tr('Syncing')} (${pendingOfflineCount})`
        : tr('Syncing')
      : syncStatus === 'synced'
        ? tr('Synced')
        : syncStatus === 'offline'
          ? pendingOfflineCount > 0
            ? `${tr('Offline')} • ${pendingOfflineCount} ${tr('queued')}`
            : tr('Offline')
          : syncStatus === 'error'
            ? pendingOfflineCount > 0
              ? `${tr('Offline queue')} (${pendingOfflineCount})`
              : tr('Sync issue')
            : tr('Ready');

  function navigate(target: AppSection) {
    setSection(target);
    setMoreOpen(false);
  }

  const isMoreActive =
    section === 'customers' ||
    section === 'invoices' ||
    section === 'tax' ||
    section === 'stores' ||
    section === 'auditors' ||
    section === 'more';

  return (
    <div className="premium-shell">
      <header className="premium-topbar">
        <div className="topbar-inner">
          <BrandLogo compact subtitle={business.businessName} />

          {stores.length > 0 && onSelectStore && (
            <div className="topbar-store-switcher">
              <Store size={15} aria-hidden="true" />
              <select
                className="topbar-store-select"
                aria-label="Select active store"
                value={activeStoreId}
                onChange={e => {
                  const val = e.target.value;
                  if (val === '__manage__') {
                    navigate('stores');
                  } else {
                    onSelectStore(val);
                  }
                }}
              >
                {stores.length > 1 && (
                  <option value="all">All stores (Consolidated)</option>
                )}
                {stores.map(store => (
                  <option key={store.id} value={store.id}>
                    {store.name} ({store.code}){!store.isActive ? ' — Inactive' : ''}
                  </option>
                ))}
                <option value="__manage__">+ Manage stores…</option>
              </select>
            </div>
          )}

          <div className="topbar-actions">
            <div className={`topbar-sync ${syncStatus}`} title={statusLabel}>
              {online ? <Wifi size={15} /> : <WifiOff size={15} />}
              <span>{statusLabel}</span>
            </div>

            <div
              className="topbar-user"
              title={`OjaTag: ${profile.ojaTag}`}
            >
              <div className="avatar">
                {initials || <CircleUserRound size={18} />}
              </div>

              <div>
                <strong>
                  {profile.firstName} {profile.lastName}
                </strong>
                <small>{profile.ojaTag || tr('Business owner')}</small>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="premium-main">
        {syncToast && (
          <div
            className="offline-sync-toast"
            role="status"
            aria-live="polite"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem',
              padding: '0.75rem 1rem',
              marginBottom: '1rem',
              borderRadius: '14px',
              background: 'linear-gradient(135deg, #065f46, #047857)',
              color: '#ffffff',
              boxShadow: '0 10px 25px rgba(4, 120, 87, 0.24)',
              fontWeight: 600,
              fontSize: '0.92rem'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <Check size={18} />
              <span>{syncToast}</span>
            </div>
            {onDismissSyncToast && (
              <button
                type="button"
                onClick={onDismissSyncToast}
                aria-label={tr('Dismiss')}
                style={{
                  background: 'rgba(255,255,255,0.16)',
                  border: 0,
                  color: '#ffffff',
                  borderRadius: '8px',
                  padding: '0.25rem 0.45rem',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center'
                }}
              >
                <X size={15} />
              </button>
            )}
          </div>
        )}
        <PwaInstallBanner />
        <MaintenanceBanner />

        {notifications.length > 0 && (
          <section
            className="user-support-banner-stack"
            aria-live="polite"
          >
            {notifications.map(item => (
              <div
                key={item.id}
                className="user-support-notification-banner"
              >
                <div className="user-support-banner-icon">
                  <Bell size={19} />
                </div>

                <div className="user-support-banner-body">
                  <div className="user-support-banner-head">
                    <span className="user-support-badge">
                      {item.kind === 'support_reply'
                        ? tr('SUPPORT REPLY')
                        : tr('ACCOUNT NOTICE')}
                    </span>
                    {item.createdAt && (
                      <small>
                        {new Date(item.createdAt).toLocaleString()}
                      </small>
                    )}
                  </div>

                  <strong>{item.title}</strong>
                  <p>{item.message}</p>
                </div>

                <button
                  type="button"
                  className="user-support-dismiss-btn"
                  onClick={() => void dismissNotification(item.id)}
                >
                  <Check size={16} />
                  <span>{tr('Got it')}</span>
                </button>
              </div>
            ))}

            {notifications.length > 1 && (
              <div className="user-support-dismiss-all">
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => void dismissAllNotifications()}
                >
                  {tr('Mark all notifications as read')}
                </button>
              </div>
            )}
          </section>
        )}

        <div className="content">{children}</div>

        <div className="floating-actions">
          <button
            className="chat-fab"
            onMouseEnter={() => preloadRoute('chat')}
            onFocus={() => preloadRoute('chat')}
            onClick={onChat}
            aria-label={tr('Open OjaChat')}
          >
            <MessageCircleMore size={20} />
            <span>OjaChat</span>
          </button>

          <button
            className="quick-fab"
            onMouseEnter={() => preloadRoute('quick')}
            onFocus={() => preloadRoute('quick')}
            onClick={onQuick}
            aria-label={tr('Quick action')}
          >
            <Plus size={24} />
          </button>
        </div>
      </main>

      {moreOpen && (
        <div
          className="more-nav-backdrop"
          role="presentation"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="more-nav-sheet"
            role="dialog"
            aria-label={tr('More navigation options')}
            onClick={e => e.stopPropagation()}
          >
            <div className="more-nav-header">
              <div>
                <strong>{business.businessName}</strong>
                <small>{profile.ojaTag || tr('Workspace & tools')}</small>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label={tr('Close')}
                onClick={() => setMoreOpen(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="more-nav-grid">
              <button
                type="button"
                className={`more-nav-link${section === 'customers' ? ' active' : ''}`}
                onMouseEnter={() => preloadRoute('customers')}
                onClick={() => navigate('customers')}
              >
                <Users size={18} />
                <span>{tr('Customers')}</span>
              </button>
              <button
                type="button"
                className={`more-nav-link${section === 'invoices' ? ' active' : ''}`}
                onMouseEnter={() => preloadRoute('invoices')}
                onClick={() => navigate('invoices')}
              >
                <FileText size={18} />
                <span>{tr('Invoices')}</span>
              </button>
              <button
                type="button"
                className={`more-nav-link${section === 'stores' ? ' active' : ''}`}
                onMouseEnter={() => preloadRoute('stores')}
                onClick={() => navigate('stores')}
              >
                <Store size={18} />
                <span>Stores ({stores.length || 1})</span>
              </button>
              <button
                type="button"
                className={`more-nav-link${section === 'auditors' ? ' active' : ''}`}
                onMouseEnter={() => preloadRoute('auditors')}
                onClick={() => navigate('auditors')}
              >
                <ShieldCheck size={18} />
                <span>Auditors</span>
              </button>
              <button
                type="button"
                className={`more-nav-link${section === 'tax' ? ' active' : ''}`}
                onMouseEnter={() => preloadRoute('tax')}
                onClick={() => navigate('tax')}
              >
                <Scale size={18} />
                <span>{tr('nav.tax')}</span>
              </button>
              <button
                type="button"
                className={`more-nav-link${section === 'more' ? ' active' : ''}`}
                onMouseEnter={() => preloadRoute('more')}
                onClick={() => navigate('more')}
              >
                <Settings size={18} />
                <span>{tr('nav.settings')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <nav className="app-bottom-nav" aria-label={tr('Primary navigation')}>
        {primaryBottomNav.map(item => {
          const Icon = item.icon;
          const isActive = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`app-bottom-nav-item${isActive ? ' active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onMouseEnter={() => preloadRoute(item.id)}
              onFocus={() => preloadRoute(item.id)}
              onClick={() => navigate(item.id)}
            >
              <Icon size={18} />
              <span>{tr(item.key)}</span>
            </button>
          );
        })}
        <button
          type="button"
          className={`app-bottom-nav-item${isMoreActive || moreOpen ? ' active' : ''}`}
          aria-expanded={moreOpen}
          aria-haspopup="dialog"
          onClick={() => setMoreOpen(prev => !prev)}
        >
          <LayoutGrid size={18} />
          <span>{tr('More')}</span>
        </button>
      </nav>
    </div>
  );
}
