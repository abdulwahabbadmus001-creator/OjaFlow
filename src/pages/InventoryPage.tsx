import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  Camera,
  CircleAlert,
  ImagePlus,
  Loader2,
  Package,
  Pencil,
  Plus,
  ScanBarcode,
  Search,
  Sparkles,
  Trash2,
  TriangleAlert,
  X
} from 'lucide-react';
import type {
  AiProductRecognitionDraft,
  BusinessProfile,
  InventoryPreferences,
  LanguagePreference,
  Product,
  StoreData
} from '../types';
import { api } from '../lib/api';
import {
  findMatchingProductByName,
  findProductByBarcode,
  normalizeBarcode
} from '../lib/aiRecords';
import { money, todayISO, uid } from '../lib/format';
import {
  getExpiryStatus,
  partitionInventoryAlerts,
  validateExpiryDate,
  validateProductImageFile
} from '../lib/inventory';
import AiRecordAssistant from '../components/AiRecordAssistant';
import BarcodeScannerModal from '../components/BarcodeScannerModal';
import InlineVoiceFormFiller from '../components/InlineVoiceFormFiller';
import Modal from '../components/Modal';
import { QUICK_MODAL_EVENT, QUICK_MODAL_STORAGE_KEY } from '../components/QuickAction';

function ProductThumb({
  imageUrl,
  name
}: {
  imageUrl?: string;
  name: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!imageUrl || failed) {
    return (
      <span className="inventory-thumb inventory-thumb-fallback" aria-hidden="true">
        <Package size={18} />
      </span>
    );
  }

  return (
    <img
      src={imageUrl}
      alt={name}
      className="inventory-thumb"
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

export default function InventoryPage({
  data,
  business,
  preferredLanguage = 'en',
  inventoryPrefs,
  addProduct,
  updateProduct
}: {
  data: StoreData;
  business?: BusinessProfile;
  preferredLanguage?: LanguagePreference;
  inventoryPrefs?: InventoryPreferences;
  addProduct: (product: Product) => void;
  updateProduct: (product: Product) => void;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [query, setQuery] = useState('');

  // Form state for create/edit modal
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [barcode, setBarcode] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [stock, setStock] = useState('');
  const [reorderLevel, setReorderLevel] = useState('5');
  const [expiryDate, setExpiryDate] = useState('');
  const [imageUrl, setImageUrl] = useState<string | undefined>(undefined);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [recognizingPhoto, setRecognizingPhoto] = useState(false);
  const [recognitionResult, setRecognitionResult] =
    useState<AiProductRecognitionDraft | null>(null);
  const [recognitionError, setRecognitionError] = useState('');
  const [formError, setFormError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognizeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const consume = () => {
      if (sessionStorage.getItem(QUICK_MODAL_STORAGE_KEY) === 'product') {
        sessionStorage.removeItem(QUICK_MODAL_STORAGE_KEY);
        setEditing(null);
        setModalOpen(true);
      }
    };
    consume();
    window.addEventListener(QUICK_MODAL_EVENT, consume);
    return () => window.removeEventListener(QUICK_MODAL_EVENT, consume);
  }, []);

  const filtered = useMemo(
    () =>
      data.products.filter(product =>
        `${product.name} ${product.category} ${product.barcode || ''}`
          .toLowerCase()
          .includes(query.toLowerCase())
      ),
    [data.products, query]
  );

  const duplicateBarcodeMatch = useMemo(
    () => findProductByBarcode(data.products, barcode, editing?.id),
    [data.products, barcode, editing?.id]
  );

  const recognizedMatch = useMemo(
    () =>
      recognitionResult?.possibleMatchName
        ? findMatchingProductByName(data.products, recognitionResult.possibleMatchName)
        : undefined,
    [data.products, recognitionResult?.possibleMatchName]
  );

  const alerts = useMemo(
    () => partitionInventoryAlerts(data.products, inventoryPrefs),
    [data.products, inventoryPrefs]
  );

  const stockAttentionCount =
    alerts.lowStock.length + alerts.outOfStock.length;
  const expiryAttentionCount =
    alerts.expired.length + alerts.expiringSoon.length;

  const retailValue = data.products.reduce(
    (total, product) =>
      total + product.sellingPrice * product.stock,
    0
  );

  function openCreateModal() {
    setEditing(null);
    setName('');
    setCategory('');
    setBarcode('');
    setCostPrice('');
    setSellingPrice('');
    setStock('');
    setReorderLevel('5');
    setExpiryDate('');
    setImageUrl(undefined);
    setRecognitionResult(null);
    setRecognitionError('');
    setFormError('');
    setModalOpen(true);
  }

  function openEditModal(product: Product) {
    setEditing(product);
    setName(product.name);
    setCategory(product.category);
    setBarcode(product.barcode || '');
    setCostPrice(String(product.costPrice));
    setSellingPrice(String(product.sellingPrice));
    setStock(String(product.stock));
    setReorderLevel(String(product.reorderLevel));
    setExpiryDate(product.expiryDate || '');
    setImageUrl(product.imageUrl);
    setRecognitionResult(null);
    setRecognitionError('');
    setFormError('');
    setModalOpen(true);
  }

  function closeModal() {
    if (uploadingImage || recognizingPhoto) return;
    setModalOpen(false);
    setEditing(null);
    setFormError('');
    setRecognitionError('');
  }

  async function handleRecognizePhoto(file: File | undefined) {
    if (!file) return;
    const validation = validateProductImageFile(file);
    if (!validation.valid) {
      setRecognitionError(validation.error || 'Invalid image file.');
      if (recognizeInputRef.current) recognizeInputRef.current.value = '';
      return;
    }
    if (!navigator.onLine) {
      setRecognitionError(
        'Photo recognition requires an internet connection. Please fill in the product fields manually.'
      );
      if (recognizeInputRef.current) recognizeInputRef.current.value = '';
      return;
    }

    setRecognitionError('');
    setRecognizingPhoto(true);
    try {
      const result = await api.recognizeProductPhoto(
        file,
        data.products.map(p => p.name)
      );
      setRecognitionResult(result);
      if (result.productName && !name.trim()) {
        setName(result.productName);
      }
      if (result.category && !category.trim()) {
        setCategory(result.category);
      }
    } catch (error) {
      setRecognitionError(
        error instanceof Error
          ? error.message
          : 'Could not identify this product photo. Please enter the details manually.'
      );
    } finally {
      setRecognizingPhoto(false);
      if (recognizeInputRef.current) recognizeInputRef.current.value = '';
    }
  }

  async function handleImageSelected(file: File | undefined) {
    if (!file) return;
    const validation = validateProductImageFile(file);
    if (!validation.valid) {
      setFormError(validation.error || 'Invalid product image.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setFormError('');
    setUploadingImage(true);
    try {
      const uploaded = await api.uploadProductImage(file);
      setImageUrl(uploaded.imageUrl);
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : 'Could not upload product image. Please try again.'
      );
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  function handleSaveProduct(event: React.FormEvent) {
    event.preventDefault();
    if (uploadingImage) return;

    const cleanName = name.trim();
    const cleanCategory = category.trim();
    const numCost = Number(costPrice);
    const numSell = Number(sellingPrice);
    const numStock = Number(stock);
    const numReorder = Number(reorderLevel);

    if (!cleanName || !cleanCategory) {
      setFormError('Product name and category are required.');
      return;
    }
    if (
      !Number.isFinite(numCost) ||
      numCost < 0 ||
      !Number.isFinite(numSell) ||
      numSell < 0 ||
      !Number.isFinite(numStock) ||
      numStock < 0 ||
      !Number.isFinite(numReorder) ||
      numReorder < 0
    ) {
      setFormError('Prices, stock, and reorder level must be 0 or greater.');
      return;
    }

    const expiryCheck = validateExpiryDate(expiryDate);
    if (!expiryCheck.valid) {
      setFormError(expiryCheck.error || 'Enter a valid expiry date.');
      return;
    }

    const barcodeCheck = normalizeBarcode(barcode);
    if (!barcodeCheck.valid) {
      setFormError(barcodeCheck.error || 'Enter a valid barcode.');
      return;
    }
    if (barcodeCheck.normalized && duplicateBarcodeMatch) {
      setFormError(
        `Barcode ${barcodeCheck.normalized} is already assigned to "${duplicateBarcodeMatch.name}". Open that product to update it instead.`
      );
      return;
    }

    const previousImageUrl = editing?.imageUrl;
    if (
      previousImageUrl &&
      previousImageUrl !== imageUrl &&
      previousImageUrl.startsWith('/api/media/products/')
    ) {
      void api.deleteProductImage(previousImageUrl).catch(() => undefined);
    }

    const nowIso = new Date().toISOString();
    if (editing) {
      updateProduct({
        ...editing,
        name: cleanName,
        category: cleanCategory,
        barcode: barcodeCheck.normalized,
        costPrice: numCost,
        sellingPrice: numSell,
        stock: numStock,
        reorderLevel: numReorder,
        expiryDate: expiryCheck.normalized,
        imageUrl: imageUrl || undefined,
        updatedAt: nowIso
      });
    } else {
      addProduct({
        id: uid(),
        name: cleanName,
        category: cleanCategory,
        barcode: barcodeCheck.normalized,
        costPrice: numCost,
        sellingPrice: numSell,
        stock: numStock,
        reorderLevel: numReorder,
        expiryDate: expiryCheck.normalized,
        imageUrl: imageUrl || undefined,
        createdAt: todayISO(),
        updatedAt: nowIso
      });
    }

    setModalOpen(false);
    setEditing(null);
    setFormError('');
  }

  return (
    <>
      <header className="page-head">
        <div>
          <span className="eyebrow">STOCK CONTROL</span>

          <h1>Inventory</h1>

          <p>
            Know what you have, what it is worth, and what needs restocking or
            attention before expiry.
          </p>
        </div>

        <div className="page-head-actions">
          <button
            type="button"
            className="secondary-btn"
            onClick={() => setAiOpen(true)}
          >
            <Sparkles size={17} />
            Enter with AI
          </button>
          <button
            type="button"
            className="primary-btn"
            onClick={openCreateModal}
          >
            <Plus size={18} />
            Add product
          </button>
        </div>
      </header>

      {stockAttentionCount > 0 && (
        <section className="panel attention-panel" role="status">
          <div className="panel-head">
            <div>
              <span className="eyebrow">LOW-STOCK ALERT</span>

              <h2>
                {stockAttentionCount} product
                {stockAttentionCount === 1 ? '' : 's'} need restocking
              </h2>

              <p>
                {alerts.outOfStock.length > 0 &&
                  `${alerts.outOfStock.length} out of stock. `}
                {alerts.lowStock.length > 0 &&
                  `${alerts.lowStock.length} at or below their reorder level.`}
              </p>
            </div>

            <CircleAlert size={24} />
          </div>
        </section>
      )}

      {expiryAttentionCount > 0 && (
        <section
          className={`panel attention-panel ${
            alerts.expired.length > 0
              ? 'expiry-alert-panel expired'
              : 'expiry-alert-panel soon'
          }`}
          role="status"
        >
          <div className="panel-head">
            <div>
              <span className="eyebrow">EXPIRY ALERT</span>

              <h2>
                {expiryAttentionCount} product
                {expiryAttentionCount === 1 ? '' : 's'} with expiry attention
              </h2>

              <p>
                {alerts.expired.length > 0 &&
                  `${alerts.expired.length} expired. `}
                {alerts.expiringSoon.length > 0 &&
                  `${alerts.expiringSoon.length} expiring within ${alerts.warningDays} days.`}
              </p>
            </div>

            <CalendarClock size={24} />
          </div>
        </section>
      )}

      <section className="mini-stat-row">
        <div>
          <Package />

          <span>
            <small>Products</small>
            <strong>{data.products.length}</strong>
          </span>
        </div>

        <div>
          <TriangleAlert />

          <span>
            <small>Low stock</small>
            <strong>{alerts.lowStock.length}</strong>
          </span>
        </div>

        <div>
          <CircleAlert />

          <span>
            <small>Out of stock</small>
            <strong>{alerts.outOfStock.length}</strong>
          </span>
        </div>

        <div>
          <span>
            <small>Retail stock value</small>
            <strong>{money(retailValue)}</strong>
          </span>
        </div>
      </section>

      <div className="panel">
        <div className="table-toolbar">
          <div className="search">
            <Search size={18} />

            <input
              placeholder="Search inventory"
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
          </div>
        </div>

        <div className="data-table inventory">
          <div className="table-head">
            <span>Product</span>
            <span>Stock</span>
            <span>Cost</span>
            <span>Sell</span>
            <span className="right">Margin &amp; Action</span>
          </div>

          {filtered.map(product => {
            const isOut = product.stock <= 0;
            const isLow = !isOut && product.stock <= product.reorderLevel;
            const expiry = getExpiryStatus(
              product.expiryDate,
              alerts.warningDays
            );

            return (
              <div className="table-row" key={product.id}>
                <span className="inventory-product-cell">
                  <ProductThumb
                    imageUrl={product.imageUrl}
                    name={product.name}
                  />
                  <span className="inventory-product-meta">
                    <strong>{product.name}</strong>
                    <small>{product.category}</small>
                    {expiry.kind !== 'none' && (
                      <span
                        className={`expiry-pill ${
                          expiry.kind === 'expired'
                            ? 'expired'
                            : expiry.kind === 'expiring_soon'
                              ? 'soon'
                              : 'ok'
                        }`}
                      >
                        <CalendarClock size={12} aria-hidden="true" />
                        {expiry.label}
                      </span>
                    )}
                  </span>
                </span>

                <span>
                  {isOut ? (
                    <span className="status-badge amber">Out of stock</span>
                  ) : isLow ? (
                    <span className="status-badge amber">
                      Low stock · {product.stock}
                    </span>
                  ) : (
                    <span className="status-badge">
                      {product.stock} units
                    </span>
                  )}
                </span>

                <span>{money(product.costPrice)}</span>

                <span>{money(product.sellingPrice)}</span>

                <span className="inventory-action-cell">
                  <strong className="positive">
                    {money(product.sellingPrice - product.costPrice)}
                  </strong>
                  <button
                    type="button"
                    className="icon-action"
                    aria-label={`Edit ${product.name}`}
                    title={`Edit ${product.name}`}
                    onClick={() => openEditModal(product)}
                  >
                    <Pencil size={15} />
                  </button>
                </span>
              </div>
            );
          })}

          {!filtered.length && (
            <div className="empty-state">
              No inventory products match your search.
            </div>
          )}
        </div>
      </div>

      {modalOpen && (
        <Modal
          title={editing ? 'Edit product' : 'Add product'}
          onClose={closeModal}
        >
          <form className="form-stack" onSubmit={handleSaveProduct}>
            <InlineVoiceFormFiller
              category="inventory"
              language={preferredLanguage}
              products={data.products}
              placeholder="e.g. Add 20 cartons of noodles to my stock"
              onPopulate={draft => {
                if (draft.itemName && !name.trim()) setName(draft.itemName);
                if (draft.productCategory && !category.trim()) setCategory(draft.productCategory);
                if (draft.costPrice != null) setCostPrice(String(draft.costPrice));
                if (draft.sellingPrice != null) setSellingPrice(String(draft.sellingPrice));
                if (draft.stockDelta != null && draft.stockDelta > 0) {
                  setStock(String(draft.stockDelta));
                }
              }}
            />

            <div className="inventory-image-field">
              <span className="inventory-image-label">
                Product photo <small className="optional">(optional · max 2 MB)</small>
              </span>

              <div className="inventory-image-row">
                <div className="inventory-image-preview-box">
                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt={name || 'Product preview'}
                      className="inventory-image-preview"
                    />
                  ) : (
                    <Package size={24} aria-hidden="true" />
                  )}
                </div>

                <div className="inventory-image-controls">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    id="inventory-product-image-input"
                    onChange={event =>
                      void handleImageSelected(event.target.files?.[0])
                    }
                  />
                  <button
                    type="button"
                    className="secondary-btn compact"
                    disabled={uploadingImage}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <ImagePlus size={15} />
                    {uploadingImage
                      ? 'Uploading…'
                      : imageUrl
                        ? 'Replace photo'
                        : 'Upload photo'}
                  </button>
                  <input
                    ref={recognizeInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    capture="environment"
                    className="sr-only"
                    id="inventory-recognize-photo-input"
                    onChange={event =>
                      void handleRecognizePhoto(event.target.files?.[0])
                    }
                  />
                  <button
                    type="button"
                    className="secondary-btn compact"
                    disabled={recognizingPhoto || uploadingImage}
                    onClick={() => recognizeInputRef.current?.click()}
                  >
                    {recognizingPhoto ? (
                      <Loader2 size={15} className="spin-icon" />
                    ) : (
                      <Camera size={15} />
                    )}
                    {recognizingPhoto ? 'Identifying…' : 'Identify from photo'}
                  </button>
                  {imageUrl && (
                    <button
                      type="button"
                      className="secondary-btn compact danger-text"
                      disabled={uploadingImage}
                      onClick={() => setImageUrl(undefined)}
                    >
                      <Trash2 size={15} />
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </div>

            {recognitionError && (
              <div className="form-error">{recognitionError}</div>
            )}

            {recognitionResult && (
              <div className="ai-review-banner" role="status">
                <Sparkles size={17} />
                <div>
                  <strong>
                    Review before saving (Photo confidence: {recognitionResult.confidence})
                  </strong>
                  {recognitionResult.brandOrText && (
                    <p>Packaging text: {recognitionResult.brandOrText}</p>
                  )}
                  {recognitionResult.packageSize && (
                    <p>Visible size: {recognitionResult.packageSize}</p>
                  )}
                  {recognitionResult.uncertainFields.length > 0 && (
                    <p>
                      Uncertain fields: {recognitionResult.uncertainFields.join(', ')}
                    </p>
                  )}
                  {recognitionResult.notes.map((note, idx) => (
                    <p key={idx}>{note}</p>
                  ))}
                  {recognizedMatch && (!editing || editing.id !== recognizedMatch.id) && (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => openEditModal(recognizedMatch)}
                    >
                      Possible match: open “{recognizedMatch.name}” instead
                    </button>
                  )}
                </div>
              </div>
            )}

            <label>
              Product name
              <input
                name="name"
                value={name}
                onChange={event => setName(event.target.value)}
                required
              />
            </label>

            <label>
              Category
              <input
                name="category"
                value={category}
                onChange={event => setCategory(event.target.value)}
                required
              />
            </label>

            <label>
              <span>
                Barcode <small className="optional">(optional)</small>
              </span>
              <div className="inventory-date-row">
                <input
                  name="barcode"
                  value={barcode}
                  placeholder="Scan or type barcode"
                  onChange={event => {
                    setBarcode(event.target.value);
                    setFormError('');
                  }}
                />
                <button
                  type="button"
                  className="secondary-btn compact"
                  onClick={() => setScannerOpen(true)}
                >
                  <ScanBarcode size={15} /> Scan barcode
                </button>
              </div>
            </label>

            {duplicateBarcodeMatch && (
              <div className="ai-review-banner" role="status">
                <TriangleAlert size={17} />
                <div>
                  <strong>
                    Barcode already matches “{duplicateBarcodeMatch.name}”
                  </strong>
                  <p>
                    Current stock: {duplicateBarcodeMatch.stock}. Open the existing item instead of creating a duplicate.
                  </p>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => openEditModal(duplicateBarcodeMatch)}
                  >
                    Open “{duplicateBarcodeMatch.name}”
                  </button>
                </div>
              </div>
            )}

            <div className="two-col">
              <label>
                Cost price
                <input
                  name="costPrice"
                  type="number"
                  min="0"
                  step="0.01"
                  value={costPrice}
                  onChange={event => setCostPrice(event.target.value)}
                  required
                />
              </label>

              <label>
                Selling price
                <input
                  name="sellingPrice"
                  type="number"
                  min="0"
                  step="0.01"
                  value={sellingPrice}
                  onChange={event => setSellingPrice(event.target.value)}
                  required
                />
              </label>
            </div>

            <div className="two-col">
              <label>
                Current stock
                <input
                  name="stock"
                  type="number"
                  min="0"
                  value={stock}
                  onChange={event => setStock(event.target.value)}
                  required
                />
              </label>

              <label>
                Low-stock level
                <input
                  name="reorderLevel"
                  type="number"
                  min="0"
                  value={reorderLevel}
                  onChange={event => setReorderLevel(event.target.value)}
                  required
                />
              </label>
            </div>

            <div className="inventory-expiry-field">
              <label>
                <span>
                  Expiry date{' '}
                  <small className="optional">(optional)</small>
                </span>
                <div className="inventory-date-row">
                  <input
                    name="expiryDate"
                    type="date"
                    value={expiryDate}
                    onChange={event => {
                      setExpiryDate(event.target.value);
                      setFormError('');
                    }}
                  />
                  {expiryDate && (
                    <button
                      type="button"
                      className="secondary-btn compact"
                      aria-label="Clear expiry date"
                      onClick={() => setExpiryDate('')}
                    >
                      <X size={14} /> Clear
                    </button>
                  )}
                </div>
              </label>
            </div>

            {formError && <div className="form-error">{formError}</div>}

            <button
              type="submit"
              className="primary-btn full"
              disabled={uploadingImage}
            >
              {editing ? 'Save changes' : 'Save product'}
            </button>
          </form>
        </Modal>
      )}
      {scannerOpen && (
        <BarcodeScannerModal
          initialValue={barcode}
          onDetected={code => {
            setBarcode(code);
            setScannerOpen(false);
            setFormError('');
          }}
          onClose={() => setScannerOpen(false)}
        />
      )}

      {aiOpen && (
        <AiRecordAssistant
          initialCategory="inventory"
          allowedCategories={['inventory']}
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
          onAddProduct={addProduct}
          onUpdateProduct={updateProduct}
          onFallbackManual={() => openCreateModal()}
          onClose={() => setAiOpen(false)}
        />
      )}
    </>
  );
}
