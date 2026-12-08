import { useEffect, useMemo, useState } from 'react';
import {
  Download,
  MessageCircle,
  Plus,
  Printer,
  Search,
  Share2,
  Sparkles
} from 'lucide-react';
import type {
  BusinessProfile,
  LanguagePreference,
  Sale,
  StoreData
} from '../types';
import { money, todayISO, uid } from '../lib/format';
import { createBrandingSnapshot } from '../lib/documents';
import AiRecordAssistant from '../components/AiRecordAssistant';
import InlineVoiceFormFiller from '../components/InlineVoiceFormFiller';
import Modal from '../components/Modal';
import { QUICK_MODAL_EVENT, QUICK_MODAL_STORAGE_KEY } from '../components/QuickAction';
import { useI18n } from '../lib/i18n';

export default function SalesPage({
  data,
  business,
  preferredLanguage,
  addSale
}: {
  data: StoreData;
  business: BusinessProfile;
  preferredLanguage: LanguagePreference;
  addSale: (item: Sale) => void;
}) {
  const { tr, locale } = useI18n();
  const [modal, setModal] = useState<null | 'sale' | 'ai'>(null);
  const [query, setQuery] = useState('');

  const [saleItem, setSaleItem] = useState('');
  const [saleQty, setSaleQty] = useState('1');
  const [saleUnitPrice, setSaleUnitPrice] = useState('');
  const [salePayment, setSalePayment] = useState<Sale['paymentMethod']>('Cash');
  const [saleCustomerId, setSaleCustomerId] = useState('');

  useEffect(() => {
    const consume = () => {
      if (sessionStorage.getItem(QUICK_MODAL_STORAGE_KEY) === 'sale') {
        sessionStorage.removeItem(QUICK_MODAL_STORAGE_KEY);
        setModal('sale');
      }
    };
    consume();
    window.addEventListener(QUICK_MODAL_EVENT, consume);
    return () => window.removeEventListener(QUICK_MODAL_EVENT, consume);
  }, []);

  const lower = query.toLowerCase();
  const filteredSales = useMemo(
    () =>
      data.sales.filter(item =>
        `${item.itemName} ${item.customer || ''} ${item.paymentMethod}`
          .toLowerCase()
          .includes(lower)
      ),
    [data.sales, lower]
  );

  const customerById = useMemo(
    () => new Map(data.customers.map(customer => [customer.id, customer])),
    [data.customers]
  );

  function receiptCustomer(sale: Sale) {
    if (sale.customerId) return customerById.get(sale.customerId);
    return data.customers.find(
      customer =>
        customer.name.toLowerCase() === (sale.customer || '').toLowerCase()
    );
  }

  async function openReceiptWhatsApp(sale: Sale) {
    const customer = receiptCustomer(sale);
    const { saleWhatsAppUrl } = await import('../lib/documents');
    const url = saleWhatsAppUrl(
      business,
      sale,
      customer?.phone,
      preferredLanguage
    );
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  function resetSaleForm() {
    setSaleItem('');
    setSaleQty('1');
    setSaleUnitPrice('');
    setSalePayment('Cash');
    setSaleCustomerId('');
  }

  return (
    <>
      <header className="page-head">
        <div>
          <span className="eyebrow">{tr('SALES & RECEIPTS')}</span>
          <h1>{tr('Sales')}</h1>
          <p>{tr('Record sales, track payments, and issue receipts.')}</p>
        </div>
        <div className="page-head-actions">
          <button
            type="button"
            className="secondary-btn"
            onClick={() => setModal('ai')}
          >
            <Sparkles size={17} /> {tr('Enter with AI')}
          </button>
          <button
            type="button"
            className="primary-btn"
            onClick={() => setModal('sale')}
          >
            <Plus size={18} /> {tr('Record sale')}
          </button>
        </div>
      </header>

      <div className="panel">
        <div className="table-toolbar">
          <div className="search">
            <Search size={18} />
            <input
              placeholder={tr('Search sales')}
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
          </div>
        </div>

        <div className="data-table">
          <div className="table-head five">
            <span>{tr('Item')}</span>
            <span>{tr('Customer')}</span>
            <span>{tr('Payment')}</span>
            <span className="right">{tr('Total')}</span>
            <span className="right">{tr('Receipt')}</span>
          </div>
          {filteredSales.map(sale => (
            <div className="table-row five" key={sale.id}>
              <span>
                <strong>{sale.itemName}</strong>
                <small>
                  {sale.quantity} × {money(sale.unitPrice)} •{' '}
                  {new Date(sale.createdAt).toLocaleDateString(locale)}
                </small>
              </span>
              <span>{sale.customer || tr('Walk-in')}</span>
              <span>{tr(sale.paymentMethod)}</span>
              <strong className="right positive">{money(sale.total)}</strong>
              <span className="row-actions">
                <button
                  type="button"
                  className="icon-action whatsapp"
                  title={tr('Share via WhatsApp')}
                  aria-label={tr('Share via WhatsApp')}
                  onClick={() => void openReceiptWhatsApp(sale)}
                >
                  <MessageCircle size={15} />
                </button>
                <button
                  type="button"
                  className="icon-action"
                  title={tr('Share receipt image')}
                  aria-label={tr('Share receipt image')}
                  onClick={() => {
                    void import('../lib/receiptImage').then(
                      ({ shareOrDownloadSaleReceiptImage }) =>
                        shareOrDownloadSaleReceiptImage(business, sale)
                    );
                  }}
                >
                  <Share2 size={15} />
                </button>
                <button
                  type="button"
                  className="icon-action"
                  title={tr('Print / PDF')}
                  aria-label={tr('Print / PDF')}
                  onClick={() => {
                    void import('../lib/documents').then(({ printReceipt }) =>
                      printReceipt(business, sale, preferredLanguage)
                    );
                  }}
                >
                  <Printer size={15} />
                </button>
                <button
                  type="button"
                  className="icon-action"
                  title={tr('Download')}
                  aria-label={tr('Download')}
                  onClick={() => {
                    void import('../lib/documents').then(({ downloadReceipt }) =>
                      downloadReceipt(business, sale, preferredLanguage)
                    );
                  }}
                >
                  <Download size={15} />
                </button>
              </span>
            </div>
          ))}
          {!filteredSales.length && (
            <div className="empty-state">{tr('No sales recorded yet.')}</div>
          )}
        </div>
      </div>

      {modal === 'sale' && (
        <Modal
          title={tr('Record sale')}
          onClose={() => {
            setModal(null);
            resetSaleForm();
          }}
        >
          <form
            className="form-stack"
            onSubmit={event => {
              event.preventDefault();
              const quantity = Number(saleQty);
              const unitPrice = Number(saleUnitPrice);
              const customer = data.customers.find(
                item => item.id === saleCustomerId
              );
              addSale({
                id: uid(),
                itemName: saleItem.trim(),
                quantity,
                unitPrice,
                total: Math.round(quantity * unitPrice * 100) / 100,
                paymentMethod: salePayment,
                customer: customer?.name || '',
                customerId: customer?.id,
                createdAt: todayISO(),
                brandingSnapshot: createBrandingSnapshot(business)
              });
              setModal(null);
              resetSaleForm();
            }}
          >
            <InlineVoiceFormFiller
              category="sale"
              language={preferredLanguage}
              products={data.products}
              customerNames={data.customers.map(c => c.name)}
              placeholder="e.g. Sold 3 bags of rice for 75000 each by transfer"
              onPopulate={draft => {
                if (draft.itemName) setSaleItem(draft.itemName);
                if (draft.quantity != null) setSaleQty(String(draft.quantity));
                if (draft.unitPrice != null) setSaleUnitPrice(String(draft.unitPrice));
                if (draft.paymentMethod) setSalePayment(draft.paymentMethod);
                if (draft.customerName) {
                  const match = data.customers.find(
                    c => c.name.toLowerCase() === draft.customerName!.toLowerCase()
                  );
                  if (match) setSaleCustomerId(match.id);
                }
              }}
            />
            <label>
              {tr('Item')}
              <input
                name="itemName"
                list="product-options"
                value={saleItem}
                onChange={e => setSaleItem(e.target.value)}
                required
              />
            </label>
            <datalist id="product-options">
              {data.products.map(product => (
                <option key={product.id} value={product.name} />
              ))}
            </datalist>
            <div className="two-col">
              <label>
                {tr('Quantity')}
                <input
                  name="quantity"
                  type="number"
                  min="1"
                  value={saleQty}
                  onChange={e => setSaleQty(e.target.value)}
                  required
                />
              </label>
              <label>
                {tr('Unit price')}
                <input
                  name="unitPrice"
                  type="number"
                  min="0"
                  value={saleUnitPrice}
                  onChange={e => setSaleUnitPrice(e.target.value)}
                  required
                />
              </label>
            </div>
            <label>
              {tr('Payment method')}
              <select
                name="paymentMethod"
                value={salePayment}
                onChange={e => setSalePayment(e.target.value as Sale['paymentMethod'])}
              >
                <option value="Cash">{tr('Cash')}</option>
                <option value="Transfer">{tr('Transfer')}</option>
                <option value="POS">POS</option>
                <option value="Credit">{tr('Credit')}</option>
              </select>
            </label>
            <label>
              {tr('Customer')} <span className="optional">{tr('Optional')}</span>
              <select
                name="customerId"
                value={saleCustomerId}
                onChange={e => setSaleCustomerId(e.target.value)}
              >
                <option value="">{tr('Walk-in customer')}</option>
                {data.customers.map(customer => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}
                  </option>
                ))}
              </select>
            </label>
            <button className="primary-btn full">
              {tr('Save sale & enable receipt')}
            </button>
          </form>
        </Modal>
      )}

      {modal === 'ai' && (
        <AiRecordAssistant
          initialCategory="sale"
          allowedCategories={['sale']}
          data={data}
          business={business}
          preferredLanguage={preferredLanguage}
          onSaveSale={addSale}
          onFallbackManual={() => setModal('sale')}
          onClose={() => setModal(null)}
        />
      )}
    </>
  );
}
