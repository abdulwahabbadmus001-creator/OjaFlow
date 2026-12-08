import { useEffect, useState } from 'react';
import { Plus, Search, Sparkles } from 'lucide-react';
import type {
  BusinessProfile,
  Expense,
  LanguagePreference,
  StoreData
} from '../types';
import { money, todayISO, uid } from '../lib/format';
import AiRecordAssistant from '../components/AiRecordAssistant';
import InlineVoiceFormFiller from '../components/InlineVoiceFormFiller';
import Modal from '../components/Modal';
import { QUICK_MODAL_EVENT, QUICK_MODAL_STORAGE_KEY } from '../components/QuickAction';
import { useI18n } from '../lib/i18n';

export function ExpensesTable({
  expenses,
  query = ''
}: {
  expenses: Expense[];
  query?: string;
}) {
  const { tr, locale } = useI18n();
  const lower = query.toLowerCase();
  const filtered = expenses.filter(item =>
    `${item.description} ${item.category}`.toLowerCase().includes(lower)
  );

  return (
    <div className="data-table">
      <div className="table-head">
        <span>{tr('Description')}</span>
        <span>{tr('Category')}</span>
        <span>{tr('Date')}</span>
        <span className="right">{tr('Amount')}</span>
      </div>
      {filtered.map(expense => (
        <div className="table-row" key={expense.id}>
          <span>
            <strong>{expense.description}</strong>
          </span>
          <span>{tr(expense.category)}</span>
          <span>{new Date(expense.createdAt).toLocaleDateString(locale)}</span>
          <strong className="right negative">−{money(expense.amount)}</strong>
        </div>
      ))}
      {!filtered.length && (
        <div className="empty-state">{tr('No expenses recorded yet.')}</div>
      )}
    </div>
  );
}

export default function ExpensesPage({
  data,
  business,
  preferredLanguage = 'en',
  addExpense,
  embedded = false,
  query: externalQuery
}: {
  data: StoreData;
  business?: BusinessProfile;
  preferredLanguage?: LanguagePreference;
  addExpense: (item: Expense) => void;
  embedded?: boolean;
  query?: string;
}) {
  const { tr } = useI18n();
  const [open, setOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [internalQuery, setInternalQuery] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expCategory, setExpCategory] = useState('Transport');
  const [expAmount, setExpAmount] = useState('');

  useEffect(() => {
    if (embedded) return;
    const consume = () => {
      if (sessionStorage.getItem(QUICK_MODAL_STORAGE_KEY) === 'expense') {
        sessionStorage.removeItem(QUICK_MODAL_STORAGE_KEY);
        setOpen(true);
      }
    };
    consume();
    window.addEventListener(QUICK_MODAL_EVENT, consume);
    return () => window.removeEventListener(QUICK_MODAL_EVENT, consume);
  }, [embedded]);

  if (embedded) {
    return <ExpensesTable expenses={data.expenses} query={externalQuery || ''} />;
  }

  const totalExpenses = data.expenses.reduce((sum, item) => sum + item.amount, 0);

  return (
    <>
      <header className="page-head">
        <div>
          <span className="eyebrow">{tr('COST TRACKING')}</span>
          <h1>{tr('Expenses')}</h1>
          <p>{tr('Track shop operating costs, transport, supplies and utilities.')}</p>
        </div>
        <div className="page-head-actions">
          <button
            type="button"
            className="secondary-btn"
            onClick={() => setAiOpen(true)}
          >
            <Sparkles size={17} /> {tr('Enter with AI')}
          </button>
          <button
            type="button"
            className="primary-btn"
            onClick={() => setOpen(true)}
          >
            <Plus size={18} />
            {tr('Add expense')}
          </button>
        </div>
      </header>

      <div className="panel">
        <div className="table-toolbar">
          <div className="search">
            <Search size={18} />
            <input
              placeholder={tr('Search expenses')}
              value={internalQuery}
              onChange={event => setInternalQuery(event.target.value)}
            />
          </div>
          <strong>
            {tr('Total')}: {money(totalExpenses)}
          </strong>
        </div>
        <ExpensesTable expenses={data.expenses} query={internalQuery} />
      </div>

      {open && (
        <Modal
          title={tr('Record an expense')}
          onClose={() => {
            setOpen(false);
            setExpDesc('');
            setExpCategory('Transport');
            setExpAmount('');
          }}
        >
          <form
            className="form-stack"
            onSubmit={event => {
              event.preventDefault();
              addExpense({
                id: uid(),
                category: expCategory,
                description: expDesc.trim(),
                amount: Number(expAmount),
                createdAt: todayISO()
              });
              setOpen(false);
              setExpDesc('');
              setExpCategory('Transport');
              setExpAmount('');
            }}
          >
            <InlineVoiceFormFiller
              category="expense"
              language={preferredLanguage}
              placeholder="e.g. Spent 5000 on transport today"
              onPopulate={draft => {
                if (draft.description) setExpDesc(draft.description);
                if (draft.expenseCategory) setExpCategory(draft.expenseCategory);
                if (draft.amount != null) setExpAmount(String(draft.amount));
              }}
            />
            <label>
              {tr('Description')}
              <input
                name="description"
                value={expDesc}
                onChange={e => setExpDesc(e.target.value)}
                required
              />
            </label>
            <label>
              {tr('Category')}
              <select
                name="category"
                value={expCategory}
                onChange={e => setExpCategory(e.target.value)}
              >
                <option value="Transport">{tr('Transport')}</option>
                <option value="Supplies">{tr('Supplies')}</option>
                <option value="Rent">{tr('Rent')}</option>
                <option value="Utilities">{tr('Utilities')}</option>
                <option value="Salary">{tr('Salary')}</option>
                <option value="Other">{tr('Other')}</option>
              </select>
            </label>
            <label>
              {tr('Amount')}
              <input
                name="amount"
                type="number"
                min="0"
                value={expAmount}
                onChange={e => setExpAmount(e.target.value)}
                required
              />
            </label>
            <button className="primary-btn full">{tr('Save expense')}</button>
          </form>
        </Modal>
      )}

      {aiOpen && (
        <AiRecordAssistant
          initialCategory="expense"
          allowedCategories={['expense']}
          data={data}
          business={
            business || {
              businessName: 'My Shop',
              category: '',
              phone: '',
              address: '',
              currency: 'NGN'
            }
          }
          preferredLanguage={preferredLanguage}
          onSaveExpense={addExpense}
          onFallbackManual={() => setOpen(true)}
          onClose={() => setAiOpen(false)}
        />
      )}
    </>
  );
}
