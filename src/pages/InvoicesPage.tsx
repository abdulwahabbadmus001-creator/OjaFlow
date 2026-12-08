import { useEffect, useState } from 'react';
import { CheckCircle2, Download, Plus, Printer, Search, Send } from 'lucide-react';
import type {
  BusinessProfile,
  Customer,
  Invoice,
  InvoiceLine,
  LanguagePreference,
  StoreData
} from '../types';
import { money, todayISO, uid } from '../lib/format';
import { createBrandingSnapshot } from '../lib/documents';
import Modal from '../components/Modal';
import { useI18n } from '../lib/i18n';

export function InvoiceForm({
  business,
  customers,
  initialCustomerId,
  onCreate
}: {
  business?: BusinessProfile;
  customers: Customer[];
  initialCustomerId: string;
  onCreate: (invoice: Invoice) => void;
}) {
  const { tr } = useI18n();
  const [customerId, setCustomerId] = useState(initialCustomerId);
  const [lines, setLines] = useState<InvoiceLine[]>([
    { id: uid(), description: '', quantity: 1, unitPrice: 0 }
  ]);
  const customer = customers.find(item => item.id === customerId);
  const total = lines.reduce(
    (sum, line) => sum + line.quantity * line.unitPrice,
    0
  );

  function changeLine(id: string, patch: Partial<InvoiceLine>) {
    setLines(current =>
      current.map(line => (line.id === id ? { ...line, ...patch } : line))
    );
  }

  return (
    <form
      className="form-stack"
      onSubmit={event => {
        event.preventDefault();
        if (!customer) return;
        const form = new FormData(event.currentTarget);
        const invoice: Invoice = {
          id: uid(),
          invoiceNumber: `INV-${Date.now().toString().slice(-8)}`,
          customerId: customer.id,
          customerName: customer.name,
          customerPhone: customer.phone,
          items: lines,
          subtotal: total,
          total,
          status: 'draft',
          dueDate: String(form.get('dueDate') || '') || undefined,
          note: String(form.get('note') || '').trim() || undefined,
          createdAt: todayISO(),
          brandingSnapshot: business ? createBrandingSnapshot(business) : undefined
        };
        onCreate(invoice);
      }}
    >
      <label>
        {tr('Customer')}
        <select
          value={customerId}
          onChange={event => setCustomerId(event.target.value)}
          required
        >
          <option value="">{tr('Select customer')}</option>
          {customers.map(item => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <div className="invoice-lines">
        {lines.map((line, index) => (
          <div className="invoice-line" key={line.id}>
            <label className="invoice-description">
              {tr('Item / service')}
              <input
                value={line.description}
                onChange={event =>
                  changeLine(line.id, { description: event.target.value })
                }
                required
              />
            </label>
            <label>
              {tr('Qty')}
              <input
                type="number"
                min="1"
                value={line.quantity}
                onChange={event =>
                  changeLine(line.id, { quantity: Number(event.target.value) })
                }
                required
              />
            </label>
            <label>
              {tr('Unit price')}
              <input
                type="number"
                min="0"
                value={line.unitPrice}
                onChange={event =>
                  changeLine(line.id, { unitPrice: Number(event.target.value) })
                }
                required
              />
            </label>
            {index > 0 && (
              <button
                type="button"
                className="text-btn danger-text"
                onClick={() =>
                  setLines(current =>
                    current.filter(item => item.id !== line.id)
                  )
                }
              >
                {tr('Remove')}
              </button>
            )}
          </div>
        ))}
      </div>
      <button
        type="button"
        className="secondary-btn"
        onClick={() =>
          setLines(current => [
            ...current,
            { id: uid(), description: '', quantity: 1, unitPrice: 0 }
          ])
        }
      >
        <Plus size={16} /> {tr('Add line')}
      </button>
      <div className="two-col">
        <label>
          {tr('Due date')} <span className="optional">{tr('Optional')}</span>
          <input name="dueDate" type="date" />
        </label>
        <label>
          {tr('Invoice total')}
          <input value={money(total)} disabled />
        </label>
      </div>
      <label>
        {tr('Note')} <span className="optional">{tr('Optional')}</span>
        <textarea
          name="note"
          rows={3}
          placeholder={tr('Payment instructions or customer note')}
        />
      </label>
      <button
        className="primary-btn full"
        disabled={
          !customer || !lines.length || lines.some(line => !line.description.trim())
        }
      >
        {tr('Create & open invoice')}
      </button>
    </form>
  );
}

export default function InvoicesPage({
  invoices,
  data,
  business,
  language,
  addInvoice,
  onUpdate
}: {
  invoices?: Invoice[];
  data?: StoreData;
  business: BusinessProfile;
  language: LanguagePreference;
  addInvoice?: (invoice: Invoice) => void;
  onUpdate: (invoice: Invoice) => void;
}) {
  const { tr, locale } = useI18n();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [initialCustomerId, setInitialCustomerId] = useState('');

  useEffect(() => {
    const requestedCustomer = sessionStorage.getItem('ojaflow:invoice-customer');
    if (requestedCustomer) {
      sessionStorage.removeItem('ojaflow:invoice-customer');
      setInitialCustomerId(requestedCustomer);
      setCreating(true);
    }
  }, []);

  const list = invoices || data?.invoices || [];
  const lower = query.toLowerCase();
  const filtered = list.filter(inv =>
    `${inv.invoiceNumber} ${inv.customerName}`.toLowerCase().includes(lower)
  );

  return (
    <>
      <header className="page-head">
        <div>
          <span className="eyebrow">{tr('BILLING & DOCUMENTS')}</span>
          <h1>{tr('Invoices')}</h1>
          <p>{tr('Create, share, print, and track customer invoices.')}</p>
        </div>
        {addInvoice && data && (
          <button
            type="button"
            className="primary-btn"
            onClick={() => {
              setInitialCustomerId('');
              setCreating(true);
            }}
          >
            <Plus size={18} /> {tr('Create invoice')}
          </button>
        )}
      </header>

      <div className="panel">
        <div className="table-toolbar">
          <div className="search">
            <Search size={18} />
            <input
              placeholder={tr('Search invoices')}
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </div>
        </div>

        {!filtered.length ? (
          <div className="empty-state">
            {tr('Create an invoice for a customer and it will appear here.')}
          </div>
        ) : (
          <div className="invoice-list">
            {filtered.map(invoice => (
              <article className="invoice-card" key={invoice.id}>
                <div className="invoice-card-top">
                  <div>
                    <span className="eyebrow">{invoice.invoiceNumber}</span>
                    <h3>{invoice.customerName}</h3>
                    <small>
                      {new Date(invoice.createdAt).toLocaleDateString(locale)}
                    </small>
                  </div>
                  <span className={`invoice-status ${invoice.status}`}>
                    {tr(invoice.status)}
                  </span>
                </div>
                <strong className="invoice-total">{money(invoice.total)}</strong>
                <div className="invoice-actions">
                  <button
                    className="secondary-btn compact whatsapp-btn"
                    onClick={() => {
                      void import('../lib/documents').then(({ invoiceWhatsAppUrl }) => {
                        window.open(
                          invoiceWhatsAppUrl(invoice, business, language),
                          '_blank',
                          'noopener,noreferrer'
                        );
                      });
                    }}
                  >
                    <Send size={16} /> {tr('Share via WhatsApp')}
                  </button>
                  <button
                    className="secondary-btn compact"
                    onClick={() => {
                      void import('../lib/documents').then(({ printInvoice }) => {
                        printInvoice(business, invoice, language);
                      });
                    }}
                  >
                    <Printer size={16} /> {tr('Print / PDF')}
                  </button>
                  <button
                    className="secondary-btn compact"
                    onClick={() => {
                      void import('../lib/documents').then(({ downloadInvoice }) => {
                        downloadInvoice(business, invoice, language);
                      });
                    }}
                  >
                    <Download size={16} /> {tr('Download')}
                  </button>
                  {invoice.status !== 'paid' && (
                    <button
                      className="primary-btn compact"
                      onClick={() => onUpdate({ ...invoice, status: 'paid' })}
                    >
                      <CheckCircle2 size={16} /> {tr('Mark paid')}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {creating && addInvoice && data && (
        <Modal
          title={tr('Create professional invoice')}
          onClose={() => setCreating(false)}
        >
          <InvoiceForm
            business={business}
            customers={data.customers}
            initialCustomerId={initialCustomerId}
            onCreate={invoice => {
              addInvoice(invoice);
              setCreating(false);
              void import('../lib/documents').then(({ printInvoice }) => {
                printInvoice(business, invoice, language);
              });
            }}
          />
        </Modal>
      )}
    </>
  );
}
