import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Pencil,
  Plus,
  ShieldCheck,
  Store,
  Trash2,
  Users
} from 'lucide-react';
import type {
  BusinessStore,
  InventoryPreferences,
  StoreData,
  StoreMember,
  StoreSelection
} from '../types';
import { api } from '../lib/api';
import { type BiPeriod } from '../lib/businessIntelligence';
import { money } from '../lib/format';
import { computeMultiStoreComparison } from '../lib/stores';
import Modal from '../components/Modal';

export default function StoresPage({
  stores,
  defaultStoreId,
  activeStoreId,
  allStoresData,
  inventoryPrefs,
  onSelectStore,
  onRefreshStores
}: {
  stores: BusinessStore[];
  defaultStoreId: string;
  activeStoreId: StoreSelection;
  allStoresData: StoreData;
  inventoryPrefs?: InventoryPreferences;
  onSelectStore: (storeId: StoreSelection) => void;
  onRefreshStores: () => Promise<void>;
}) {
  const [period, setPeriod] = useState<BiPeriod>('30d');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<BusinessStore | null>(null);
  const [managingMembers, setManagingMembers] = useState<BusinessStore | null>(null);
  const [members, setMembers] = useState<StoreMember[]>([]);
  const [memberIdentifier, setMemberIdentifier] = useState('');
  const [memberPerms, setMemberPerms] = useState({
    sales: true,
    expenses: true,
    inventory: true,
    debts: false,
    reports: false,
    settings: false
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Create / Edit form fields
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [isActive, setIsActive] = useState(true);

  const comparison = useMemo(
    () =>
      computeMultiStoreComparison(
        allStoresData,
        stores,
        defaultStoreId,
        period,
        inventoryPrefs
      ),
    [allStoresData, stores, defaultStoreId, period, inventoryPrefs]
  );

  function openCreate() {
    setName('');
    setCode('');
    setAddress('');
    setPhone('');
    setError('');
    setCreateOpen(true);
  }

  function openEdit(store: BusinessStore) {
    setEditing(store);
    setName(store.name);
    setAddress(store.address || '');
    setPhone(store.phone || '');
    setIsActive(store.isActive);
    setError('');
  }

  async function openManagers(store: BusinessStore) {
    setManagingMembers(store);
    setMembers([]);
    setMemberIdentifier('');
    setError('');
    try {
      const res = await api.listStoreMembers(store.id);
      setMembers(res.members || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load store managers.');
    }
  }

  async function handleCreate(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.createStore({
        name: name.trim(),
        code: code.trim() || undefined,
        address: address.trim(),
        phone: phone.trim()
      });
      await onRefreshStores();
      setCreateOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create store.');
    } finally {
      setBusy(false);
    }
  }

  async function handleEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!editing || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.updateStore(editing.id, {
        name: name.trim(),
        address: address.trim(),
        phone: phone.trim(),
        isActive
      });
      await onRefreshStores();
      setEditing(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update store.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAddMember(event: React.FormEvent) {
    event.preventDefault();
    if (!managingMembers || busy || !memberIdentifier.trim()) return;
    setBusy(true);
    setError('');
    try {
      await api.addStoreMember(managingMembers.id, {
        identifier: memberIdentifier.trim(),
        permissions: { view: true, ...memberPerms }
      });
      const res = await api.listStoreMembers(managingMembers.id);
      setMembers(res.members || []);
      setMemberIdentifier('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not assign store manager.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeMember(memberId: string) {
    if (!managingMembers || busy) return;
    setBusy(true);
    setError('');
    try {
      await api.revokeStoreMember(managingMembers.id, memberId);
      setMembers(prev => prev.filter(m => m.id !== memberId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke access.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <span className="eyebrow">MULTI-STORE CONTROL</span>
          <h1>Stores &amp; Branches</h1>
          <p>
            Manage your shops, compare branch performance, and control manager access from one OjaFlow account.
          </p>
        </div>
        <div className="page-head-actions">
          <button
            type="button"
            className="secondary-btn"
            onClick={() => onSelectStore('all')}
          >
            <Building2 size={16} /> Consolidated view
          </button>
          <button type="button" className="primary-btn" onClick={openCreate}>
            <Plus size={18} /> Add store
          </button>
        </div>
      </header>

      <div className="bi-period-bar" style={{ marginBottom: '1rem' }}>
        <span>
          Showing <strong>{stores.length}</strong> {stores.length === 1 ? 'store' : 'stores'}
        </span>
        <select
          aria-label="Comparison period"
          value={period}
          onChange={e => setPeriod(e.target.value as BiPeriod)}
        >
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="90d">Last 90 days</option>
          <option value="ytd">Year to date</option>
          <option value="all">All recorded history</option>
        </select>
      </div>

      <div className="card-grid">
        {comparison.map(row => {
          const isSelected = activeStoreId === row.store.id;
          return (
            <article className="panel store-card" key={row.store.id}>
              <div className="store-card-head">
                <div className="list-icon">
                  <Store size={19} />
                </div>
                <div className="grow">
                  <strong>
                    {row.store.name}{' '}
                    <small className="store-code-tag">{row.store.code}</small>
                  </strong>
                  <span>
                    {row.store.address || 'No address added'}
                    {row.store.phone ? ` • ${row.store.phone}` : ''}
                  </span>
                </div>
                <span className={`status-badge ${row.store.isActive ? '' : 'amber'}`}>
                  {row.store.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>

              <div className="detail-list">
                <div>
                  <span>Recorded sales ({row.salesCount})</span>
                  <strong>{money(row.salesRevenue)}</strong>
                </div>
                <div>
                  <span>Cash / Transfer / POS</span>
                  <strong>{money(row.cashReceived)}</strong>
                </div>
                <div>
                  <span>Expenses</span>
                  <strong>{money(row.expenses)}</strong>
                </div>
                <div>
                  <span>Outstanding customer debt</span>
                  <strong>{money(row.outstandingCustomerDebt)}</strong>
                </div>
                <div>
                  <span>Inventory (retail value)</span>
                  <strong>{money(row.inventoryRetailValue)}</strong>
                </div>
              </div>

              {(row.lowStockCount > 0 || row.expiryAlertCount > 0) && (
                <div className="store-alert-strip">
                  <AlertTriangle size={14} />
                  <span>
                    {row.lowStockCount > 0 ? `${row.lowStockCount} low/out-of-stock` : ''}
                    {row.lowStockCount > 0 && row.expiryAlertCount > 0 ? ' • ' : ''}
                    {row.expiryAlertCount > 0 ? `${row.expiryAlertCount} expiry alerts` : ''}
                  </span>
                </div>
              )}

              <div className="store-card-actions">
                <button
                  type="button"
                  className={isSelected ? 'secondary-btn compact' : 'primary-btn compact'}
                  onClick={() => onSelectStore(row.store.id)}
                >
                  {isSelected ? (
                    <>
                      <CheckCircle2 size={14} /> Active store
                    </>
                  ) : (
                    <>
                      Open store <ArrowRight size={14} />
                    </>
                  )}
                </button>
                {row.store.role === 'owner' && (
                  <>
                    <button
                      type="button"
                      className="secondary-btn compact"
                      onClick={() => openEdit(row.store)}
                    >
                      <Pencil size={14} /> Edit
                    </button>
                    <button
                      type="button"
                      className="secondary-btn compact"
                      onClick={() => void openManagers(row.store)}
                    >
                      <Users size={14} /> Managers
                    </button>
                  </>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {createOpen && (
        <Modal title="Add new store" onClose={() => setCreateOpen(false)}>
          <form className="form-stack" onSubmit={e => void handleCreate(e)}>
            <label>
              Store name
              <input
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="e.g. Ikeja Branch"
                required
              />
            </label>
            <label>
              Store code <small className="optional">(optional, e.g. IKEJA-01)</small>
              <input
                value={code}
                onChange={e => setCode(e.target.value.toUpperCase())}
                placeholder="Auto-generated if blank"
              />
            </label>
            <label>
              Location / market address <small className="optional">(optional)</small>
              <input
                value={address}
                onChange={e => setAddress(e.target.value)}
                placeholder="e.g. Shop 14, Computer Village"
              />
            </label>
            <label>
              Store contact phone <small className="optional">(optional)</small>
              <input
                value={phone}
                onChange={e => setPhone(e.target.value)}
                placeholder="e.g. 0803..."
              />
            </label>
            {error && <div className="form-error">{error}</div>}
            <button type="submit" className="primary-btn full" disabled={busy}>
              {busy ? 'Creating…' : 'Create store'}
            </button>
          </form>
        </Modal>
      )}

      {editing && (
        <Modal title={`Edit ${editing.name}`} onClose={() => setEditing(null)}>
          <form className="form-stack" onSubmit={e => void handleEdit(e)}>
            <label>
              Store name
              <input
                value={name}
                onChange={e => setName(e.target.value)}
                required
              />
            </label>
            <label>
              Location / address
              <input value={address} onChange={e => setAddress(e.target.value)} />
            </label>
            <label>
              Contact phone
              <input value={phone} onChange={e => setPhone(e.target.value)} />
            </label>
            <label className="check-row">
              <input
                type="checkbox"
                checked={isActive}
                onChange={e => setIsActive(e.target.checked)}
              />
              <span>
                Store is active (deactivating hides new entries without deleting historical records)
              </span>
            </label>
            {error && <div className="form-error">{error}</div>}
            <button type="submit" className="primary-btn full" disabled={busy}>
              {busy ? 'Saving…' : 'Save store changes'}
            </button>
          </form>
        </Modal>
      )}

      {managingMembers && (
        <Modal
          title={`Managers — ${managingMembers.name}`}
          onClose={() => setManagingMembers(null)}
        >
          <div className="form-stack">
            <p className="field-help">
              Assign an existing OjaFlow user by their OjaTag or phone number. Managers only see this store with the permissions you enable.
            </p>
            <form className="form-stack" onSubmit={e => void handleAddMember(e)}>
              <label>
                Manager OjaTag or phone
                <input
                  value={memberIdentifier}
                  onChange={e => setMemberIdentifier(e.target.value)}
                  placeholder="e.g. oja-ada123 or +23480..."
                  required
                />
              </label>
              <div className="manager-perm-grid">
                {(['sales', 'expenses', 'inventory', 'debts', 'reports'] as const).map(perm => (
                  <label className="check-row" key={perm}>
                    <input
                      type="checkbox"
                      checked={memberPerms[perm]}
                      onChange={e =>
                        setMemberPerms(prev => ({ ...prev, [perm]: e.target.checked }))
                      }
                    />
                    <span>Allow {perm}</span>
                  </label>
                ))}
              </div>
              {error && <div className="form-error">{error}</div>}
              <button type="submit" className="primary-btn" disabled={busy}>
                <ShieldCheck size={16} /> Assign store manager
              </button>
            </form>

            {members.length > 0 && (
              <div className="list">
                {members.map(m => (
                  <div className="list-row" key={m.id}>
                    <div className="grow">
                      <strong>{m.memberName}</strong>
                      <span>{m.memberOjaTag || 'OjaFlow member'} • {m.role}</span>
                    </div>
                    <button
                      type="button"
                      className="secondary-btn compact danger-text"
                      disabled={busy}
                      onClick={() => void handleRevokeMember(m.id)}
                    >
                      <Trash2 size={14} /> Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
