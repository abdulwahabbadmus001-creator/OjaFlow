import { useEffect } from 'react';
import {
  HandCoins,
  PackagePlus,
  ReceiptText,
  UserPlus,
  WalletCards,
  X
} from 'lucide-react';
import type { AppSection } from '../types';
import { useI18n } from '../lib/i18n';

export const QUICK_MODAL_STORAGE_KEY = 'ojaflow:open-modal';
export const QUICK_MODAL_EVENT = 'ojaflow:open-modal';

export type QuickActionKind = 'sale' | 'expense' | 'product' | 'debt' | 'customer';

export const DASHBOARD_QUICK_ACTIONS: Array<{
  kind: QuickActionKind;
  label: string;
  subtitle: string;
  targetSection: AppSection;
}> = [
  {
    kind: 'sale',
    label: 'Add Sale',
    subtitle: 'Record a new sale',
    targetSection: 'sales'
  },
  {
    kind: 'expense',
    label: 'Add Expense',
    subtitle: 'Log shop spending',
    targetSection: 'expenses'
  },
  {
    kind: 'product',
    label: 'Add Product',
    subtitle: 'Update stock inventory',
    targetSection: 'inventory'
  },
  {
    kind: 'debt',
    label: 'Add Debt',
    subtitle: 'Track credit or owed balance',
    targetSection: 'debts'
  },
  {
    kind: 'customer',
    label: 'Add Customer',
    subtitle: 'Save customer contact & CRM',
    targetSection: 'customers'
  }
];

const ICONS: Record<QuickActionKind, typeof ReceiptText> = {
  sale: ReceiptText,
  expense: WalletCards,
  product: PackagePlus,
  debt: HandCoins,
  customer: UserPlus
};

export default function QuickAction({
  onClose,
  onNavigate
}: {
  onClose: () => void;
  onNavigate: (section: AppSection) => void;
}) {
  const { tr } = useI18n();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  function handleSelect(kind: QuickActionKind, targetSection: AppSection) {
    sessionStorage.setItem(QUICK_MODAL_STORAGE_KEY, kind);
    onNavigate(targetSection);
    window.dispatchEvent(new CustomEvent(QUICK_MODAL_EVENT, { detail: kind }));
    onClose();
  }

  return (
    <div
      className="quick-sheet-backdrop"
      role="presentation"
      onMouseDown={event => event.currentTarget === event.target && onClose()}
    >
      <div
        className="quick-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={tr('Quick action')}
      >
        <div className="modal-head">
          <div>
            <span className="eyebrow">{tr('Quick action').toUpperCase()}</span>
            <h2>{tr('What do you want to record?')}</h2>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={tr('Close')}
          >
            <X />
          </button>
        </div>

        <div className="quick-grid">
          {DASHBOARD_QUICK_ACTIONS.map(action => {
            const Icon = ICONS[action.kind];
            return (
              <button
                key={action.kind}
                type="button"
                onClick={() => handleSelect(action.kind, action.targetSection)}
              >
                <span>
                  <Icon size={19} />
                </span>
                <strong>{tr(action.label)}</strong>
                <small>{tr(action.subtitle)}</small>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
