import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Sparkles,
  WifiOff
} from 'lucide-react';
import type {
  AiParsedRecordDraft,
  AiRecordCategory,
  BusinessProfile,
  Debt,
  Expense,
  LanguagePreference,
  Product,
  Sale,
  StoreData
} from '../types';
import { api } from '../lib/api';
import {
  computeTrustedSaleTotal,
  findMatchingProductByName,
  validateCalendarDateRequired
} from '../lib/aiRecords';
import { createBrandingSnapshot } from '../lib/documents';
import { money, todayISO, uid } from '../lib/format';
import { validateExpiryDate } from '../lib/inventory';
import Modal from './Modal';
import VoiceTranscriptBar from './VoiceTranscriptBar';

const CATEGORY_LABELS: Record<AiRecordCategory, string> = {
  sale: 'Sale',
  expense: 'Expense',
  inventory: 'Inventory / Stock',
  debt_payment: 'Debt Payment'
};

const CATEGORY_EXAMPLES: Record<AiRecordCategory, string> = {
  sale: 'e.g. "I sold 3 bags of rice for ₦75,000 each and received cash."',
  expense: 'e.g. "I spent ₦8,500 on transport today."',
  inventory: 'e.g. "I bought 20 bottles of oil at ₦4,200 each."',
  debt_payment: 'e.g. "A customer paid ₦15,000 toward an outstanding debt."'
};

const EXPENSE_CATEGORIES = [
  'Transport',
  'Supplies',
  'Rent',
  'Utilities',
  'Salary',
  'Other'
] as const;

export default function AiRecordAssistant({
  initialCategory,
  allowedCategories = ['sale', 'expense', 'inventory', 'debt_payment'],
  data,
  business,
  preferredLanguage,
  onSaveSale,
  onSaveExpense,
  onAddProduct,
  onUpdateProduct,
  onUpdateDebtPaid,
  onAddDebt,
  onFallbackManual,
  onClose
}: {
  initialCategory: AiRecordCategory;
  allowedCategories?: AiRecordCategory[];
  data: StoreData;
  business: BusinessProfile;
  preferredLanguage: LanguagePreference;
  onSaveSale?: (sale: Sale) => void;
  onSaveExpense?: (expense: Expense) => void;
  onAddProduct?: (product: Product) => void;
  onUpdateProduct?: (product: Product) => void;
  onUpdateDebtPaid?: (id: string, paid: number) => void;
  onAddDebt?: (debt: Debt) => void;
  onFallbackManual?: (category: AiRecordCategory) => void;
  onClose: () => void;
}) {
  const [category, setCategory] = useState<AiRecordCategory>(initialCategory);
  const [descriptionText, setDescriptionText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<AiParsedRecordDraft | null>(null);
  const [reviewError, setReviewError] = useState('');
  const savingLockRef = useRef(false);

  // Editable review state
  const [itemName, setItemName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<string>('');
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [expenseDesc, setExpenseDesc] = useState('');
  const [expenseCategory, setExpenseCategory] = useState<string>('');
  const [amount, setAmount] = useState('');
  const [txDate, setTxDate] = useState('');
  const [inventoryAction, setInventoryAction] = useState<
    'add_product' | 'restock' | 'adjust_stock'
  >('add_product');
  const [matchedProductId, setMatchedProductId] = useState('');
  const [productCategory, setProductCategory] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [stockDelta, setStockDelta] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [matchedDebtId, setMatchedDebtId] = useState('');
  const [newDebtName, setNewDebtName] = useState('');

  const trustedSaleTotal = useMemo(
    () => computeTrustedSaleTotal(Number(quantity), Number(unitPrice)),
    [quantity, unitPrice]
  );

  function populateReviewState(parsed: AiParsedRecordDraft) {
    setDraft(parsed);
    setReviewError('');
    setItemName(parsed.itemName || '');
    setQuantity(parsed.quantity != null ? String(parsed.quantity) : '');
    setUnitPrice(parsed.unitPrice != null ? String(parsed.unitPrice) : '');
    setPaymentMethod(parsed.paymentMethod || '');

    const matchedCustomer = parsed.customerName
      ? data.customers.find(
          c => c.name.trim().toLowerCase() === parsed.customerName!.trim().toLowerCase()
        )
      : undefined;
    setCustomerId(matchedCustomer?.id || '');
    setCustomerName(matchedCustomer?.name || parsed.customerName || '');

    setExpenseDesc(parsed.description || '');
    setExpenseCategory(parsed.expenseCategory || '');
    setAmount(parsed.amount != null ? String(parsed.amount) : '');
    setTxDate(parsed.transactionDate || '');

    const prodMatch = findMatchingProductByName(
      data.products,
      parsed.matchedProductName || parsed.itemName
    );
    setMatchedProductId(prodMatch?.id || '');
    setInventoryAction(
      parsed.inventoryAction || (prodMatch ? 'restock' : 'add_product')
    );
    setProductCategory(parsed.productCategory || prodMatch?.category || '');
    setCostPrice(
      parsed.costPrice != null
        ? String(parsed.costPrice)
        : prodMatch
          ? String(prodMatch.costPrice)
          : ''
    );
    setSellingPrice(
      parsed.sellingPrice != null
        ? String(parsed.sellingPrice)
        : prodMatch
          ? String(prodMatch.sellingPrice)
          : ''
    );
    setStockDelta(parsed.stockDelta != null ? String(parsed.stockDelta) : '');
    setExpiryDate('');

    const debtMatch = parsed.matchedDebtName
      ? data.debts.find(
          d =>
            d.name.trim().toLowerCase() === parsed.matchedDebtName!.trim().toLowerCase() ||
            d.name.trim().toLowerCase().includes(parsed.matchedDebtName!.trim().toLowerCase())
        )
      : undefined;
    setMatchedDebtId(debtMatch?.id || '');
    setNewDebtName(parsed.matchedDebtName || parsed.customerName || '');
  }

  async function handleParse(event: React.FormEvent) {
    event.preventDefault();
    if (loading) return;
    const trimmed = descriptionText.trim();
    if (trimmed.length < 3) {
      setError('Please describe the transaction in a few words first.');
      return;
    }
    if (!navigator.onLine) {
      setError(
        'You appear to be offline. AI parsing needs an internet connection — switch to manual entry to record offline.'
      );
      return;
    }

    setError('');
    setLoading(true);
    try {
      const parsed = await api.parseAiRecord({
        category,
        text: trimmed,
        preferredLanguage,
        productNames: data.products.map(p => p.name).slice(0, 60),
        customerNames: data.customers.map(c => c.name).slice(0, 40),
        debtNames: data.debts.map(d => d.name).slice(0, 40)
      });
      populateReviewState(parsed);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not prepare this record right now. Please try again or enter manually.'
      );
    } finally {
      setLoading(false);
    }
  }

  function handleConfirmSave(event: React.FormEvent) {
    event.preventDefault();
    if (!draft || savingLockRef.current) return;
    setReviewError('');

    if (draft.category === 'sale') {
      const cleanItem = itemName.trim();
      const numQty = Number(quantity);
      const numPrice = Number(unitPrice);
      if (!cleanItem) {
        setReviewError('Item name is required.');
        return;
      }
      if (!Number.isFinite(numQty) || numQty <= 0) {
        setReviewError('Quantity must be greater than 0.');
        return;
      }
      if (!Number.isFinite(numPrice) || numPrice < 0) {
        setReviewError('Unit price must be 0 or greater.');
        return;
      }
      if (!['Cash', 'Transfer', 'POS', 'Credit'].includes(paymentMethod)) {
        setReviewError('Select how the sale was paid (Cash, Transfer, POS, or Credit).');
        return;
      }
      const dateCheck = validateCalendarDateRequired(txDate || todayISO());
      if (!dateCheck.valid || !dateCheck.normalized) {
        setReviewError(dateCheck.error || 'Enter a valid sale date.');
        return;
      }

      const selectedCustomer = data.customers.find(c => c.id === customerId);
      savingLockRef.current = true;
      onSaveSale?.({
        id: uid(),
        itemName: cleanItem,
        quantity: numQty,
        unitPrice: numPrice,
        total: computeTrustedSaleTotal(numQty, numPrice),
        paymentMethod: paymentMethod as Sale['paymentMethod'],
        customer: selectedCustomer?.name || customerName.trim(),
        customerId: selectedCustomer?.id,
        createdAt: dateCheck.normalized,
        brandingSnapshot: createBrandingSnapshot(business)
      });
      onClose();
      return;
    }

    if (draft.category === 'expense') {
      const cleanDesc = expenseDesc.trim();
      const numAmount = Number(amount);
      if (!cleanDesc) {
        setReviewError('Expense description is required.');
        return;
      }
      if (!expenseCategory) {
        setReviewError('Please choose an expense category.');
        return;
      }
      if (!Number.isFinite(numAmount) || numAmount <= 0) {
        setReviewError('Expense amount must be greater than 0.');
        return;
      }
      const dateCheck = validateCalendarDateRequired(txDate);
      if (!dateCheck.valid || !dateCheck.normalized) {
        setReviewError(dateCheck.error || 'Please confirm the expense date.');
        return;
      }

      savingLockRef.current = true;
      onSaveExpense?.({
        id: uid(),
        category: expenseCategory,
        description: cleanDesc,
        amount: Math.round(numAmount * 100) / 100,
        createdAt: dateCheck.normalized
      });
      onClose();
      return;
    }

    if (draft.category === 'inventory') {
      const numDelta = Number(stockDelta);
      if (!Number.isFinite(numDelta) || numDelta === 0) {
        setReviewError('Enter a non-zero stock quantity.');
        return;
      }
      const existing = data.products.find(p => p.id === matchedProductId);
      if (existing && (inventoryAction === 'restock' || inventoryAction === 'adjust_stock')) {
        const nextStock = Math.max(0, existing.stock + numDelta);
        const numCost = costPrice.trim() ? Number(costPrice) : existing.costPrice;
        const numSell = sellingPrice.trim() ? Number(sellingPrice) : existing.sellingPrice;
        if (!Number.isFinite(numCost) || numCost < 0 || !Number.isFinite(numSell) || numSell < 0) {
          setReviewError('Cost price and selling price must be 0 or greater.');
          return;
        }
        savingLockRef.current = true;
        onUpdateProduct?.({
          ...existing,
          stock: nextStock,
          costPrice: numCost,
          sellingPrice: numSell,
          updatedAt: new Date().toISOString()
        });
        onClose();
        return;
      }

      const cleanName = itemName.trim();
      const cleanCat = productCategory.trim();
      const numCost = Number(costPrice);
      const numSell = Number(sellingPrice);
      if (!cleanName || !cleanCat) {
        setReviewError('Product name and category are required for a new product.');
        return;
      }
      if (numDelta < 0) {
        setReviewError('Initial stock for a new product cannot be negative.');
        return;
      }
      if (!Number.isFinite(numCost) || numCost < 0 || !Number.isFinite(numSell) || numSell < 0) {
        setReviewError('Cost price and selling price must be 0 or greater.');
        return;
      }
      const expiryCheck = validateExpiryDate(expiryDate);
      if (!expiryCheck.valid) {
        setReviewError(expiryCheck.error || 'Enter a valid expiry date.');
        return;
      }
      savingLockRef.current = true;
      onAddProduct?.({
        id: uid(),
        name: cleanName,
        category: cleanCat,
        costPrice: numCost,
        sellingPrice: numSell,
        stock: numDelta,
        reorderLevel: 5,
        expiryDate: expiryCheck.normalized,
        createdAt: todayISO(),
        updatedAt: new Date().toISOString()
      });
      onClose();
      return;
    }

    if (draft.category === 'debt_payment') {
      const numPay = Number(amount);
      if (!Number.isFinite(numPay) || numPay <= 0) {
        setReviewError('Payment amount must be greater than 0.');
        return;
      }
      const existingDebt = data.debts.find(d => d.id === matchedDebtId);
      if (existingDebt) {
        savingLockRef.current = true;
        onUpdateDebtPaid?.(existingDebt.id, existingDebt.paid + numPay);
        onClose();
        return;
      }
      const cleanName = newDebtName.trim();
      if (!cleanName) {
        setReviewError('Select an existing debt record or enter the customer name.');
        return;
      }
      savingLockRef.current = true;
      onAddDebt?.({
        id: uid(),
        type: 'customer',
        name: cleanName,
        amount: numPay,
        paid: numPay,
        createdAt: todayISO()
      });
      onClose();
    }
  }

  return (
    <Modal
      title={draft ? 'Review before saving' : 'Describe a transaction'}
      onClose={onClose}
    >
      {!draft ? (
        <form className="form-stack" onSubmit={handleParse}>
          {allowedCategories.length > 1 && (
            <label>
              Record type
              <select
                value={category}
                onChange={e => setCategory(e.target.value as AiRecordCategory)}
              >
                {allowedCategories.map(cat => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label>
            Describe what happened
            <textarea
              rows={3}
              value={descriptionText}
              onChange={e => {
                setDescriptionText(e.target.value);
                setError('');
              }}
              placeholder={CATEGORY_EXAMPLES[category]}
              required
            />
          </label>

          <VoiceTranscriptBar
            language={preferredLanguage}
            value={descriptionText}
            onChange={next => {
              setDescriptionText(next);
              setError('');
            }}
            buttonLabel="Speak transaction"
          />

          <p className="field-help">
            OjaFlow AI prepares a structured draft for you to review. Nothing is saved until you click <strong>Confirm and save</strong>.
          </p>

          {error && (
            <div className="ai-error-box" role="alert">
              {!navigator.onLine ? <WifiOff size={16} /> : <AlertTriangle size={16} />}
              <div>
                <span>{error}</span>
                {onFallbackManual && (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      onClose();
                      onFallbackManual(category);
                    }}
                  >
                    Switch to manual entry
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="ai-modal-actions">
            {onFallbackManual && (
              <button
                type="button"
                className="secondary-btn"
                onClick={() => {
                  onClose();
                  onFallbackManual(category);
                }}
              >
                Enter manually
              </button>
            )}
            <button type="submit" className="primary-btn" disabled={loading}>
              {loading ? (
                <>
                  <Loader2 size={16} className="spin-icon" /> Preparing draft…
                </>
              ) : (
                <>
                  <Sparkles size={16} /> Prepare for review
                </>
              )}
            </button>
          </div>
        </form>
      ) : (
        <form className="form-stack" onSubmit={handleConfirmSave}>
          <div className="ai-source-quote">
            <span>Original note:</span>
            <em>“{descriptionText}”</em>
          </div>

          {(draft.missingFields.length > 0 || draft.warnings.length > 0) && (
            <div className="ai-review-banner" role="status">
              <AlertTriangle size={17} />
              <div>
                {draft.missingFields.length > 0 && (
                  <strong>
                    Please confirm missing fields: {draft.missingFields.join(', ')}
                  </strong>
                )}
                {draft.warnings.map((warn, idx) => (
                  <p key={idx}>{warn}</p>
                ))}
              </div>
            </div>
          )}

          {draft.category === 'sale' && (
            <>
              <label>
                Item sold
                <input
                  value={itemName}
                  list="ai-sale-products"
                  onChange={e => setItemName(e.target.value)}
                  required
                />
                <datalist id="ai-sale-products">
                  {data.products.map(p => (
                    <option key={p.id} value={p.name} />
                  ))}
                </datalist>
              </label>
              <div className="two-col">
                <label>
                  Quantity
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    value={quantity}
                    onChange={e => setQuantity(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Unit price (₦)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={unitPrice}
                    onChange={e => setUnitPrice(e.target.value)}
                    required
                  />
                </label>
              </div>
              <div className="ai-calculated-total">
                <span>Calculated total (verified by OjaFlow)</span>
                <strong>{money(trustedSaleTotal)}</strong>
              </div>
              <label>
                Payment method{' '}
                {draft.missingFields.includes('paymentMethod') && (
                  <small className="missing-badge">Required</small>
                )}
                <select
                  value={paymentMethod}
                  onChange={e => setPaymentMethod(e.target.value)}
                  required
                >
                  <option value="">Select payment method…</option>
                  <option value="Cash">Cash</option>
                  <option value="Transfer">Transfer</option>
                  <option value="POS">POS</option>
                  <option value="Credit">Credit</option>
                </select>
              </label>
              <label>
                Customer <span className="optional">(optional)</span>
                <select
                  value={customerId}
                  onChange={e => {
                    setCustomerId(e.target.value);
                    const found = data.customers.find(c => c.id === e.target.value);
                    if (found) setCustomerName(found.name);
                  }}
                >
                  <option value="">Walk-in / unlisted customer</option>
                  {data.customers.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Sale date
                <input
                  type="date"
                  value={txDate || todayISO()}
                  onChange={e => setTxDate(e.target.value)}
                  required
                />
              </label>
            </>
          )}

          {draft.category === 'expense' && (
            <>
              <label>
                Description
                <input
                  value={expenseDesc}
                  onChange={e => setExpenseDesc(e.target.value)}
                  required
                />
              </label>
              <label>
                Category{' '}
                {draft.missingFields.includes('expenseCategory') && (
                  <small className="missing-badge">Required</small>
                )}
                <select
                  value={expenseCategory}
                  onChange={e => setExpenseCategory(e.target.value)}
                  required
                >
                  <option value="">Select category…</option>
                  {EXPENSE_CATEGORIES.map(cat => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>
              <div className="two-col">
                <label>
                  Amount (₦)
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={amount}
                    onChange={e => setAmount(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Expense date{' '}
                  {draft.missingFields.includes('transactionDate') && (
                    <small className="missing-badge">Required</small>
                  )}
                  <input
                    type="date"
                    value={txDate}
                    onChange={e => setTxDate(e.target.value)}
                    required
                  />
                </label>
              </div>
            </>
          )}

          {draft.category === 'inventory' && (
            <>
              <label>
                Existing product match
                <select
                  value={matchedProductId}
                  onChange={e => {
                    const id = e.target.value;
                    setMatchedProductId(id);
                    const found = data.products.find(p => p.id === id);
                    if (found) {
                      setInventoryAction('restock');
                      setItemName(found.name);
                      setProductCategory(found.category);
                      setCostPrice(String(found.costPrice));
                      setSellingPrice(String(found.sellingPrice));
                    } else {
                      setInventoryAction('add_product');
                    }
                  }}
                >
                  <option value="">Create as a new product</option>
                  {data.products.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.name} (Current stock: {p.stock})
                    </option>
                  ))}
                </select>
              </label>
              {!matchedProductId && (
                <>
                  <label>
                    Product name
                    <input
                      value={itemName}
                      onChange={e => setItemName(e.target.value)}
                      required
                    />
                  </label>
                  <label>
                    Category{' '}
                    {draft.missingFields.includes('productCategory') && (
                      <small className="missing-badge">Required</small>
                    )}
                    <input
                      value={productCategory}
                      onChange={e => setProductCategory(e.target.value)}
                      required
                    />
                  </label>
                </>
              )}
              <div className="two-col">
                <label>
                  {matchedProductId ? 'Stock change (+/-)' : 'Initial stock'}
                  <input
                    type="number"
                    step="1"
                    value={stockDelta}
                    onChange={e => setStockDelta(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Cost price (₦)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={costPrice}
                    onChange={e => setCostPrice(e.target.value)}
                    required={!matchedProductId}
                  />
                </label>
              </div>
              <div className="two-col">
                <label>
                  Selling price (₦)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={sellingPrice}
                    onChange={e => setSellingPrice(e.target.value)}
                    required={!matchedProductId}
                  />
                </label>
                {!matchedProductId && (
                  <label>
                    Expiry date <small className="optional">(optional)</small>
                    <input
                      type="date"
                      value={expiryDate}
                      onChange={e => setExpiryDate(e.target.value)}
                    />
                  </label>
                )}
              </div>
            </>
          )}

          {draft.category === 'debt_payment' && (
            <>
              <label>
                Matching debt record
                <select
                  value={matchedDebtId}
                  onChange={e => setMatchedDebtId(e.target.value)}
                >
                  <option value="">Select existing debt…</option>
                  {data.debts
                    .filter(d => d.amount - d.paid > 0)
                    .map(d => (
                      <option key={d.id} value={d.id}>
                        {d.name} (Balance: {money(d.amount - d.paid)})
                      </option>
                    ))}
                </select>
              </label>
              {!matchedDebtId && (
                <label>
                  Customer name
                  <input
                    value={newDebtName}
                    onChange={e => setNewDebtName(e.target.value)}
                    required
                  />
                </label>
              )}
              <label>
                Payment amount (₦)
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={e => setAmount(e.target.value)}
                  required
                />
              </label>
            </>
          )}

          {reviewError && <div className="form-error">{reviewError}</div>}

          <div className="ai-modal-actions">
            <button
              type="button"
              className="secondary-btn"
              onClick={() => {
                setDraft(null);
                setReviewError('');
              }}
            >
              <ArrowLeft size={16} /> Edit note
            </button>
            <button type="submit" className="primary-btn">
              <CheckCircle2 size={16} /> Confirm and save
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
