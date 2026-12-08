import { useEffect, useState } from 'react';
import { HandCoins, Plus, Phone, Building2, Share2, Sparkles, UserRound } from 'lucide-react';
import type { BusinessProfile, Debt, LanguagePreference, StoreData } from '../types';
import { money, todayISO, uid } from '../lib/format';
import AiRecordAssistant from '../components/AiRecordAssistant';
import InlineVoiceFormFiller from '../components/InlineVoiceFormFiller';
import Modal from '../components/Modal';
import { QUICK_MODAL_EVENT, QUICK_MODAL_STORAGE_KEY } from '../components/QuickAction';
import { useI18n } from '../lib/i18n';

export default function DebtsPage({
  data,
  business,
  preferredLanguage = 'en',
  addDebt,
  updateDebtPaid
}: {
  data: StoreData;
  business: BusinessProfile;
  preferredLanguage?: LanguagePreference;
  addDebt: (debt: Debt) => void;
  updateDebtPaid: (id: string, paid: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [debtType, setDebtType] = useState<Debt['type']>('customer');
  const [debtName, setDebtName] = useState('');
  const [debtAmount, setDebtAmount] = useState('');
  const [debtPaid, setDebtPaid] = useState('0');
  const { tr } = useI18n();

  useEffect(() => {
    const consume = () => {
      if (sessionStorage.getItem(QUICK_MODAL_STORAGE_KEY) === 'debt') {
        sessionStorage.removeItem(QUICK_MODAL_STORAGE_KEY);
        setOpen(true);
      }
    };
    consume();
    window.addEventListener(QUICK_MODAL_EVENT, consume);
    return () => window.removeEventListener(QUICK_MODAL_EVENT, consume);
  }, []);
  const outstanding = data.debts.reduce((total, debt) => total + Math.max(0, debt.amount - debt.paid), 0);
  const openCount = data.debts.filter(debt => debt.amount > debt.paid).length;

  return (
    <>
      <header className="page-head">
        <div>
          <span className="eyebrow">{tr('CREDIT CONTROL')}</span>
          <h1>{tr('Debts & credit')}</h1>
          <p>{tr('Track who owes you and what you owe suppliers.')}</p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="secondary-btn" onClick={() => setAiOpen(true)}>
            <Sparkles size={17} /> {tr('Enter with AI')}
          </button>
          <button className="primary-btn" onClick={() => setOpen(true)}>
            <Plus size={18} /> {tr('Add debt')}
          </button>
        </div>
      </header>

      <section className="hero-stat">
        <div>
          <span className="eyebrow light">{tr('TOTAL OPEN BALANCE')}</span>
          <strong>{money(outstanding)}</strong>
          <small>{tr('Across {count} open records', { count: openCount })}</small>
        </div>
        <HandCoins size={52} />
      </section>

      <div className="card-grid">
        {data.debts.map(debt => {
          const remaining = Math.max(0, debt.amount - debt.paid);
          return (
            <article className="debt-card" key={debt.id}>
              <div className="debt-head">
                <div className="list-icon">{debt.type === 'customer' ? <UserRound /> : <Building2 />}</div>
                <div className="grow">
                  <strong>{debt.name}</strong>
                  <span>{debt.type === 'customer' ? tr('Customer owes you') : tr('You owe supplier')}</span>
                </div>
                <span className={`status-badge ${remaining ? 'amber' : ''}`}>{remaining ? tr('Open') : tr('Paid')}</span>
              </div>

              <div className="debt-money"><span>{tr('Remaining')}</span><strong>{money(remaining)}</strong></div>
              <div className="progress"><span style={{ width: `${Math.min(100, (debt.paid / debt.amount) * 100) || 0}%` }} /></div>
              <div className="debt-foot">
                <small>{tr('{paid} paid of {total}', { paid: money(debt.paid), total: money(debt.amount) })}</small>
                {debt.phone && <a href={`tel:${debt.phone}`}><Phone size={15} /> {tr('Call')}</a>}
              </div>

              {remaining > 0 && (
                <div className="crm-actions">
                  <button
                    className="secondary-btn full"
                    onClick={() => {
                      const value = prompt(tr('Total amount paid so far'), String(debt.paid));
                      if (value !== null) updateDebtPaid(debt.id, Number(value) || 0);
                    }}
                  >
                    {tr('Record payment')}
                  </button>
                  {debt.type === 'customer' && (
                    <button
                      type="button"
                      className="secondary-btn full"
                      onClick={() => {
                        void import('../lib/receiptImage').then(
                          ({ shareOrDownloadDebtReminderImage }) =>
                            shareOrDownloadDebtReminderImage(business, debt)
                        );
                      }}
                    >
                      <Share2 size={15} /> {tr('Share Reminder Card')}
                    </button>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {open && (
        <Modal
          title={tr('Add debt or credit')}
          onClose={() => {
            setOpen(false);
            setDebtType('customer');
            setDebtName('');
            setDebtAmount('');
            setDebtPaid('0');
          }}
        >
          <form
            className="form-stack"
            onSubmit={event => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              addDebt({
                id: uid(),
                type: debtType,
                name: debtName.trim(),
                phone: String(form.get('phone') || ''),
                amount: Number(debtAmount),
                paid: Number(debtPaid || 0),
                dueDate: String(form.get('dueDate') || ''),
                createdAt: todayISO()
              });
              setOpen(false);
              setDebtType('customer');
              setDebtName('');
              setDebtAmount('');
              setDebtPaid('0');
            }}
          >
            <InlineVoiceFormFiller
              category="debt_payment"
              language={preferredLanguage}
              debtNames={data.debts.map(d => d.name)}
              placeholder="e.g. Amina owes me 12000 naira"
              onPopulate={draft => {
                if (draft.debtType) setDebtType(draft.debtType);
                if (draft.matchedDebtName || draft.customerName) {
                  setDebtName(draft.matchedDebtName || draft.customerName || '');
                }
                if (draft.amount != null) setDebtAmount(String(draft.amount));
              }}
            />
            <label>
              {tr('Type')}
              <select
                name="type"
                value={debtType}
                onChange={e => setDebtType(e.target.value as Debt['type'])}
              >
                <option value="customer">{tr('Customer owes me')}</option>
                <option value="supplier">{tr('I owe a supplier')}</option>
              </select>
            </label>
            <label>
              {tr('Name')}
              <input
                name="name"
                value={debtName}
                onChange={e => setDebtName(e.target.value)}
                required
              />
            </label>
            <label>{tr('Phone')} <span className="optional">{tr('Optional')}</span><input name="phone" /></label>
            <div className="two-col">
              <label>
                {tr('Total amount')}
                <input
                  name="amount"
                  type="number"
                  min="0"
                  value={debtAmount}
                  onChange={e => setDebtAmount(e.target.value)}
                  required
                />
              </label>
              <label>
                {tr('Already paid')}
                <input
                  name="paid"
                  type="number"
                  min="0"
                  value={debtPaid}
                  onChange={e => setDebtPaid(e.target.value)}
                />
              </label>
            </div>
            <label>{tr('Due date')} <span className="optional">{tr('Optional')}</span><input name="dueDate" type="date" /></label>
            <button className="primary-btn full">{tr('Save debt')}</button>
          </form>
        </Modal>
      )}
      {aiOpen && (
        <AiRecordAssistant
          initialCategory="debt_payment"
          allowedCategories={['debt_payment']}
          data={data}
          business={business}
          preferredLanguage={preferredLanguage}
          onAddDebt={addDebt}
          onUpdateDebtPaid={updateDebtPaid}
          onFallbackManual={() => setOpen(true)}
          onClose={() => setAiOpen(false)}
        />
      )}
    </>
  );
}
