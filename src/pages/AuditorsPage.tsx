import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  History,
  Lock,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react';
import type {
  AccessAuditEvent,
  AuditorAccessGrant,
  AuditorScopeType,
  AuditorWorkspacePayload,
  BusinessStore
} from '../types';
import { api } from '../lib/api';
import { computeBusinessIntelligence, type BiPeriod } from '../lib/businessIntelligence';
import { money } from '../lib/format';
import Modal from '../components/Modal';

type AuditorTab = 'owner' | 'workspace';

export default function AuditorsPage({
  stores
}: {
  stores: BusinessStore[];
}) {
  const ownedStores = useMemo(
    () => stores.filter(s => s.role === 'owner'),
    [stores]
  );
  const [tab, setTab] = useState<AuditorTab>('owner');
  const [grants, setGrants] = useState<AuditorAccessGrant[]>([]);
  const [auditEvents, setAuditEvents] = useState<AccessAuditEvent[]>([]);
  const [engagements, setEngagements] = useState<AuditorAccessGrant[]>([]);
  const [workspace, setWorkspace] = useState<AuditorWorkspacePayload | null>(null);
  const [workspaceStoreFilter, setWorkspaceStoreFilter] = useState<string>('all');
  const [workspacePeriod, setWorkspacePeriod] = useState<BiPeriod>('30d');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Invite & Edit scope modals
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editingGrant, setEditingGrant] = useState<AuditorAccessGrant | null>(null);
  const [revokingGrant, setRevokingGrant] = useState<AuditorAccessGrant | null>(null);
  const [identifier, setIdentifier] = useState('');
  const [scopeType, setScopeType] = useState<AuditorScopeType>('stores');
  const [selectedStoreIds, setSelectedStoreIds] = useState<string[]>([]);
  const [allowExports, setAllowExports] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [ownerGrants, ownerLogs, myEngagements] = await Promise.all([
        api.listAuditorGrants(),
        api.listAuditorAuditLog(),
        api.listMyAuditorEngagements()
      ]);
      setGrants(ownerGrants.grants || []);
      setAuditEvents(ownerLogs.events || []);
      setEngagements(myEngagements.engagements || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load auditor settings.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  const workspaceBi = useMemo(
    () =>
      workspace
        ? computeBusinessIntelligence(workspace.data, workspacePeriod)
        : null,
    [workspace, workspacePeriod]
  );

  function toggleStoreId(id: string) {
    setSelectedStoreIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  }

  function openInvite() {
    setIdentifier('');
    setScopeType('stores');
    setSelectedStoreIds(ownedStores[0] ? [ownedStores[0].id] : []);
    setAllowExports(false);
    setError('');
    setInviteOpen(true);
  }

  function openEdit(grant: AuditorAccessGrant) {
    setEditingGrant(grant);
    setScopeType(grant.scopeType);
    setSelectedStoreIds(grant.storeIds || []);
    setAllowExports(grant.allowExports);
    setError('');
  }

  async function handleInvite(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      await api.inviteAuditor({
        identifier: identifier.trim(),
        scopeType,
        storeIds: scopeType === 'stores' ? selectedStoreIds : [],
        allowExports
      });
      setInviteOpen(false);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send auditor invitation.');
    } finally {
      setLoading(false);
    }
  }

  async function handleUpdateScope(event: React.FormEvent) {
    event.preventDefault();
    if (!editingGrant) return;
    setLoading(true);
    setError('');
    try {
      await api.updateAuditorGrant(editingGrant.id, {
        scopeType,
        storeIds: scopeType === 'stores' ? selectedStoreIds : [],
        allowExports
      });
      setEditingGrant(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update auditor scope.');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmRevoke() {
    if (!revokingGrant) return;
    setLoading(true);
    setError('');
    try {
      await api.revokeAuditorGrant(revokingGrant.id);
      setRevokingGrant(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not revoke auditor access.');
    } finally {
      setLoading(false);
    }
  }

  async function handleOpenWorkspace(grantId: string, storeId = 'all') {
    setLoading(true);
    setError('');
    try {
      const data = await api.readAuditorWorkspace(grantId, storeId);
      setWorkspace(data);
      setWorkspaceStoreFilter(storeId);
      setTab('workspace');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open read-only workspace.');
    } finally {
      setLoading(false);
    }
  }

  async function handleExportScopedJson() {
    if (!workspace) return;
    setError('');
    try {
      const payload = await api.exportAuditorWorkspaceJson(
        workspace.grant.id,
        workspaceStoreFilter
      );
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8'
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ojaflow-audit-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scoped export failed.');
    }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <span className="eyebrow">READ-ONLY FINANCIAL OVERSIGHT</span>
          <h1>Auditor Access</h1>
          <p>
            Invite external auditors with strict read-only permissions, review access logs, or inspect businesses that invited you.
          </p>
        </div>
        {tab === 'owner' && (
          <button type="button" className="primary-btn" onClick={openInvite}>
            <Plus size={18} /> Invite auditor
          </button>
        )}
      </header>

      <div className="segmented sales-segmented" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'owner'}
          className={tab === 'owner' ? 'active' : ''}
          onClick={() => setTab('owner')}
        >
          <ShieldCheck size={16} /> Manage Auditors ({grants.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'workspace'}
          className={tab === 'workspace' ? 'active' : ''}
          onClick={() => setTab('workspace')}
        >
          <Eye size={16} /> Auditor Workspace ({engagements.length})
        </button>
      </div>

      {error && (
        <div className="form-error" style={{ marginTop: '0.75rem' }}>
          {error}
        </div>
      )}

      {tab === 'owner' && (
        <div className="tax-tab-stack">
          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">AUTHORIZED AUDITORS</span>
                <h2>Active, pending &amp; revoked grants</h2>
                <p>
                  Auditors can never create, edit, or delete business records. Scope changes and revocations apply immediately.
                </p>
              </div>
            </div>

            {grants.length === 0 ? (
              <div className="empty-state">
                No auditors invited yet. Tap <strong>Invite auditor</strong> to grant scoped read-only access.
              </div>
            ) : (
              <div className="list">
                {grants.map(grant => (
                  <div className="list-row" key={grant.id}>
                    <div className="grow">
                      <strong>
                        {grant.auditorName} ({grant.auditorOjaTag || 'OjaFlow user'})
                      </strong>
                      <span>
                        Scope:{' '}
                        {grant.scopeType === 'business'
                          ? 'Whole business (explicit)'
                          : grant.authorizedStores.map(s => s.name).join(', ') || 'Selected stores'}{' '}
                        • Exports: {grant.allowExports ? 'Allowed (scoped)' : 'Blocked'}
                      </span>
                    </div>
                    <span
                      className={`status-badge ${
                        grant.status === 'active'
                          ? ''
                          : grant.status === 'pending'
                            ? 'amber'
                            : 'danger'
                      }`}
                    >
                      {grant.status}
                    </span>
                    {grant.status !== 'revoked' && (
                      <div className="row-actions">
                        <button
                          type="button"
                          className="secondary-btn compact"
                          onClick={() => openEdit(grant)}
                        >
                          <Pencil size={14} /> Scope
                        </button>
                        <button
                          type="button"
                          className="secondary-btn compact danger-text"
                          onClick={() => setRevokingGrant(grant)}
                        >
                          <Trash2 size={14} /> Revoke
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">SECURITY AUDIT TRAIL</span>
                <h2>Access &amp; authorization log</h2>
                <p>Append-only log of invitations, scope updates, revocations, views, exports, and blocked attempts.</p>
              </div>
              <History size={20} />
            </div>
            {auditEvents.length === 0 ? (
              <div className="empty-state">No auditor access events recorded yet.</div>
            ) : (
              <div className="list">
                {auditEvents.slice(0, 20).map(ev => (
                  <div className="list-row" key={ev.id}>
                    <div className="grow">
                      <strong>{ev.eventType.replace(/_/g, ' ')}</strong>
                      <span>
                        {ev.scopeSummary} •{' '}
                        {ev.createdAt ? new Date(ev.createdAt).toLocaleString('en-NG') : ''}
                      </span>
                    </div>
                    <span className={`status-badge ${ev.outcome === 'denied' ? 'amber' : ''}`}>
                      {ev.outcome}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'workspace' && (
        <div className="tax-tab-stack">
          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">YOUR AUDIT ENGAGEMENTS</span>
                <h2>Businesses granting you read-only oversight</h2>
              </div>
            </div>

            {engagements.length === 0 ? (
              <div className="empty-state">
                No business has invited you as an auditor yet.
              </div>
            ) : (
              <div className="list">
                {engagements.map(eng => (
                  <div className="list-row" key={eng.id}>
                    <div className="grow">
                      <strong>{eng.businessName}</strong>
                      <span>
                        {eng.scopeType === 'business'
                          ? 'Whole business (read-only)'
                          : `Stores: ${eng.authorizedStores.map(s => s.name).join(', ')}`}
                      </span>
                    </div>
                    {eng.status === 'pending' ? (
                      <div className="row-actions">
                        <button
                          type="button"
                          className="primary-btn compact"
                          disabled={loading}
                          onClick={() =>
                            void api.acceptAuditorInvitation(eng.id).then(() => loadAll())
                          }
                        >
                          <Check size={14} /> Accept
                        </button>
                        <button
                          type="button"
                          className="secondary-btn compact"
                          disabled={loading}
                          onClick={() =>
                            void api.declineAuditorInvitation(eng.id).then(() => loadAll())
                          }
                        >
                          <X size={14} /> Decline
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="primary-btn compact"
                        disabled={loading}
                        onClick={() => void handleOpenWorkspace(eng.id, 'all')}
                      >
                        <Eye size={14} /> Open read-only
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {workspace && workspaceBi && (
            <>
              <div className="auditor-readonly-banner" role="status">
                <Lock size={18} />
                <div className="grow">
                  <strong>
                    READ-ONLY AUDITOR MODE — {workspace.business?.businessName || workspace.grant.businessName}
                  </strong>
                  <p>
                    Authorized scope:{' '}
                    {workspace.grant.scopeType === 'business'
                      ? 'Whole business'
                      : workspace.authorizedStores.map(s => s.name).join(', ')}
                    . Editing, creating, or deleting records is disabled and blocked on the server.
                  </p>
                </div>
                {workspace.grant.allowExports ? (
                  <button
                    type="button"
                    className="secondary-btn compact"
                    onClick={() => void handleExportScopedJson()}
                  >
                    <Download size={14} /> Scoped JSON Export
                  </button>
                ) : (
                  <span className="status-badge amber">Exports disabled</span>
                )}
              </div>

              <div className="bi-period-bar">
                <select
                  aria-label="Filter authorized store"
                  value={workspaceStoreFilter}
                  onChange={e =>
                    void handleOpenWorkspace(workspace.grant.id, e.target.value)
                  }
                >
                  {workspace.authorizedStores.length > 1 && (
                    <option value="all">All authorized stores</option>
                  )}
                  {workspace.authorizedStores.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Audit reporting period"
                  value={workspacePeriod}
                  onChange={e => setWorkspacePeriod(e.target.value as BiPeriod)}
                >
                  <option value="7d">Last 7 days</option>
                  <option value="30d">Last 30 days</option>
                  <option value="90d">Last 90 days</option>
                  <option value="ytd">Year to date</option>
                  <option value="all">All recorded history</option>
                </select>
              </div>

              <section className="bi-kpi-grid">
                <article className="panel bi-kpi-card">
                  <span className="eyebrow">RECORDED SALES</span>
                  <strong>{money(workspaceBi.recordedSalesRevenue)}</strong>
                  <small>{workspaceBi.salesCount} sales in period</small>
                </article>
                <article className="panel bi-kpi-card">
                  <span className="eyebrow">CASH / TRANSFER / POS</span>
                  <strong>{money(workspaceBi.cashSalesReceived)}</strong>
                  <small>Credit sales: {money(workspaceBi.creditSalesAmount)}</small>
                </article>
                <article className="panel bi-kpi-card">
                  <span className="eyebrow">EXPENSES</span>
                  <strong>{money(workspaceBi.recordedExpenses)}</strong>
                  <small>{workspaceBi.expenseCount} expenses</small>
                </article>
                <article className="panel bi-kpi-card">
                  <span className="eyebrow">CUSTOMER DEBT / INVENTORY</span>
                  <strong>{money(workspaceBi.outstandingCustomerDebt)}</strong>
                  <small>Inventory retail: {money(workspaceBi.inventoryRetailValue)}</small>
                </article>
              </section>

              <section className="panel">
                <div className="panel-head">
                  <div>
                    <span className="eyebrow">READ-ONLY RECORDS SNAPSHOT</span>
                    <h2>
                      Sales ({workspace.data.sales.length}) • Expenses ({workspace.data.expenses.length}) • Products ({workspace.data.products.length}) • Debts ({workspace.data.debts.length}) • Invoices ({workspace.data.invoices.length})
                    </h2>
                  </div>
                </div>
                <div className="list">
                  {workspace.data.sales.slice(0, 10).map(sale => (
                    <div className="list-row" key={sale.id}>
                      <div className="grow">
                        <strong>{sale.itemName}</strong>
                        <span>
                          Qty {sale.quantity} • {sale.paymentMethod} • {sale.createdAt.slice(0, 10)}
                        </span>
                      </div>
                      <strong>{money(sale.total)}</strong>
                    </div>
                  ))}
                  {workspace.data.sales.length === 0 && (
                    <div className="empty-state">No sales recorded in the authorized scope.</div>
                  )}
                </div>
              </section>
            </>
          )}
        </div>
      )}

      {inviteOpen && (
        <Modal title="Invite read-only auditor" onClose={() => setInviteOpen(false)}>
          <form className="form-stack" onSubmit={e => void handleInvite(e)}>
            <label>
              Auditor OjaTag or phone number
              <input
                value={identifier}
                onChange={e => setIdentifier(e.target.value)}
                placeholder="e.g. oja-auditor1 or +23480..."
                required
              />
            </label>
            <label>
              Access scope
              <select
                value={scopeType}
                onChange={e => setScopeType(e.target.value as AuditorScopeType)}
              >
                <option value="stores">Selected stores only (Recommended)</option>
                <option value="business">Whole business (Explicit business-wide access)</option>
              </select>
            </label>
            {scopeType === 'stores' && (
              <div className="manager-perm-grid">
                {ownedStores.map(store => (
                  <label className="check-row" key={store.id}>
                    <input
                      type="checkbox"
                      checked={selectedStoreIds.includes(store.id)}
                      onChange={() => toggleStoreId(store.id)}
                    />
                    <span>
                      {store.name} ({store.code})
                    </span>
                  </label>
                ))}
              </div>
            )}
            <label className="check-row">
              <input
                type="checkbox"
                checked={allowExports}
                onChange={e => setAllowExports(e.target.checked)}
              />
              <span>Allow scoped JSON/CSV exports (separate permission, OFF by default)</span>
            </label>
            {error && <div className="form-error">{error}</div>}
            <button type="submit" className="primary-btn full" disabled={loading}>
              {loading ? 'Sending…' : 'Send read-only invitation'}
            </button>
          </form>
        </Modal>
      )}

      {editingGrant && (
        <Modal title={`Edit scope — ${editingGrant.auditorName}`} onClose={() => setEditingGrant(null)}>
          <form className="form-stack" onSubmit={e => void handleUpdateScope(e)}>
            <label>
              Access scope
              <select
                value={scopeType}
                onChange={e => setScopeType(e.target.value as AuditorScopeType)}
              >
                <option value="stores">Selected stores only</option>
                <option value="business">Whole business (Explicit)</option>
              </select>
            </label>
            {scopeType === 'stores' && (
              <div className="manager-perm-grid">
                {ownedStores.map(store => (
                  <label className="check-row" key={store.id}>
                    <input
                      type="checkbox"
                      checked={selectedStoreIds.includes(store.id)}
                      onChange={() => toggleStoreId(store.id)}
                    />
                    <span>
                      {store.name} ({store.code})
                    </span>
                  </label>
                ))}
              </div>
            )}
            <label className="check-row">
              <input
                type="checkbox"
                checked={allowExports}
                onChange={e => setAllowExports(e.target.checked)}
              />
              <span>Allow scoped exports</span>
            </label>
            {error && <div className="form-error">{error}</div>}
            <button type="submit" className="primary-btn full" disabled={loading}>
              {loading ? 'Saving…' : 'Save updated scope'}
            </button>
          </form>
        </Modal>
      )}

      {revokingGrant && (
        <Modal title="Revoke auditor access?" onClose={() => setRevokingGrant(null)}>
          <div className="form-stack">
            <p>
              Revoking <strong>{revokingGrant.auditorName}</strong> immediately terminates their read-only access and scoped exports on the next request.
            </p>
            <div className="ai-modal-actions">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setRevokingGrant(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary-btn"
                disabled={loading}
                onClick={() => void handleConfirmRevoke()}
              >
                Confirm revoke
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
