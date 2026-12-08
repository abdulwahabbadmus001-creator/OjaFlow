import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpenCheck,
  Calculator,
  CheckCircle2,
  ExternalLink,
  History,
  Info,
  Loader2,
  Scale,
  ShieldAlert,
  Sparkles
} from 'lucide-react';
import type {
  BusinessProfile,
  LanguagePreference,
  StoreData,
  UserProfile
} from '../types';
import { api } from '../lib/api';
import {
  computeBusinessIntelligence,
  type BiPeriod
} from '../lib/businessIntelligence';
import { money, uid } from '../lib/format';
import {
  calculatePit2026,
  calculateRentRelief2026,
  evaluateThresholds2026,
  loadSavedTaxEstimates,
  saveTaxEstimateSnapshot,
  TAX_EFFECTIVE_DATE,
  TAX_RULE_VERSION,
  TAX_SOURCE_CHECKED_DATE,
  VERIFIED_TAX_RULES,
  type SavedTaxEstimateSnapshot,
  type TaxProfileInputs,
  type TaxpayerStructure,
  type TriStateAnswer
} from '../lib/taxRules';

type TaxTab = 'bi' | 'guidance' | 'estimator';

const NIGERIAN_STATES = [
  'Lagos',
  'FCT (Abuja)',
  'Ogun',
  'Oyo',
  'Rivers',
  'Kano',
  'Kaduna',
  'Anambra',
  'Enugu',
  'Delta',
  'Edo',
  'Other / Not sure'
];

export default function TaxGuidancePage({
  profile,
  business,
  data,
  allStoresData
}: {
  profile: UserProfile;
  business: BusinessProfile;
  data: StoreData;
  allStoresData?: StoreData;
}) {
  const [tab, setTab] = useState<TaxTab>('bi');
  const [period, setPeriod] = useState<BiPeriod>('30d');

  // Context-sensitive taxpayer profile inputs (never inferred silently)
  const [structure, setStructure] = useState<TaxpayerStructure>('unknown');
  const [state, setState] = useState('Other / Not sure');
  const [isProfessionalService, setIsProfessionalService] =
    useState<TriStateAnswer>('unknown');
  const [fixedAssetsUnder250m, setFixedAssetsUnder250m] =
    useState<TriStateAnswer>('unknown');
  const [annualTurnoverInput, setAnnualTurnoverInput] = useState('');
  const [isResidentialTenant, setIsResidentialTenant] =
    useState<TriStateAnswer>('unknown');
  const [annualRentInput, setAnnualRentInput] = useState('');
  const [confirmedExpensesInput, setConfirmedExpensesInput] = useState('');

  // Optional AI plain-language explainer state
  const [explainingRuleId, setExplainingRuleId] = useState<string | null>(null);
  const [aiExplanations, setAiExplanations] = useState<
    Record<string, { text: string; error?: string }>
  >({});

  // Saved historical estimate snapshots
  const [savedEstimates, setSavedEstimates] = useState<SavedTaxEstimateSnapshot[]>(
    () => loadSavedTaxEstimates(profile.uid)
  );

  const bi = useMemo(
    () => computeBusinessIntelligence(data, period),
    [data, period]
  );

  // Statutory tax estimates operate at the business/taxpayer level (all stores combined)
  const allTimeBi = useMemo(
    () => computeBusinessIntelligence(allStoresData || data, 'all'),
    [allStoresData, data]
  );

  const parsedTurnover = useMemo(() => {
    if (annualTurnoverInput.trim() !== '') {
      const n = Number(annualTurnoverInput);
      return Number.isFinite(n) && n >= 0 ? n : null;
    }
    return null;
  }, [annualTurnoverInput]);

  const taxInputs: TaxProfileInputs = useMemo(
    () => ({
      structure,
      state,
      isProfessionalService,
      fixedAssetsUnder250m,
      annualTurnoverEstimate: parsedTurnover,
      annualRentPaid:
        annualRentInput.trim() !== '' && Number.isFinite(Number(annualRentInput))
          ? Math.max(0, Number(annualRentInput))
          : null,
      isResidentialTenant,
      confirmedDeductibleExpenses:
        confirmedExpensesInput.trim() !== '' &&
        Number.isFinite(Number(confirmedExpensesInput))
          ? Math.max(0, Number(confirmedExpensesInput))
          : null
    }),
    [
      structure,
      state,
      isProfessionalService,
      fixedAssetsUnder250m,
      parsedTurnover,
      annualRentInput,
      isResidentialTenant,
      confirmedExpensesInput
    ]
  );

  const thresholdEval = useMemo(
    () => evaluateThresholds2026(taxInputs),
    [taxInputs]
  );

  const rentRelief = useMemo(
    () =>
      calculateRentRelief2026(
        taxInputs.annualRentPaid || 0,
        taxInputs.isResidentialTenant
      ),
    [taxInputs.annualRentPaid, taxInputs.isResidentialTenant]
  );

  const pitEstimation = useMemo(() => {
    if (parsedTurnover === null) return null;
    const deductible = taxInputs.confirmedDeductibleExpenses ?? 0;
    const chargeable = Math.max(0, parsedTurnover - deductible - rentRelief);
    return calculatePit2026(chargeable, rentRelief);
  }, [parsedTurnover, taxInputs.confirmedDeductibleExpenses, rentRelief]);

  const relevantRules = useMemo(() => {
    if (structure === 'unknown') return VERIFIED_TAX_RULES;
    return VERIFIED_TAX_RULES.filter(rule =>
      rule.taxpayerTypes.includes(structure)
    );
  }, [structure]);

  async function handleExplainRule(ruleId: string, ruleName: string) {
    if (explainingRuleId) return;
    if (!navigator.onLine) {
      setAiExplanations(prev => ({
        ...prev,
        [ruleId]: {
          text: '',
          error:
            'You are offline. The verified rule summary and official source link above work offline.'
        }
      }));
      return;
    }
    setExplainingRuleId(ruleId);
    try {
      const res = await api.explainTaxRule({
        ruleId,
        question: `Explain "${ruleName}" in simple practical terms for a Nigerian trader.`,
        preferredLanguage: (profile.preferredLanguage || 'en') as LanguagePreference
      });
      setAiExplanations(prev => ({
        ...prev,
        [ruleId]: { text: res.explanation }
      }));
    } catch (err) {
      setAiExplanations(prev => ({
        ...prev,
        [ruleId]: {
          text: '',
          error:
            err instanceof Error
              ? err.message
              : 'AI explanation unavailable right now.'
        }
      }));
    } finally {
      setExplainingRuleId(null);
    }
  }

  function handleSaveEstimate() {
    if (parsedTurnover === null) return;
    const assumptions = [
      `Rule version ${TAX_RULE_VERSION} (effective ${TAX_EFFECTIVE_DATE})`,
      parsedTurnover === allTimeBi.recordedSalesRevenue
        ? 'Annual turnover taken from OjaFlow recorded sales.'
        : 'Annual turnover entered manually by trader.',
      taxInputs.confirmedDeductibleExpenses !== null
        ? `User-confirmed deductible expenses: ${money(taxInputs.confirmedDeductibleExpenses)}.`
        : 'No confirmed deductible expenses deducted (0 assumed unless confirmed).',
      rentRelief > 0
        ? `2026 Rent Relief applied: ${money(rentRelief)} (20% of rent, capped at ₦500,000).`
        : 'No Rent Relief applied.'
    ];
    const snapshot: SavedTaxEstimateSnapshot = {
      id: uid(),
      ruleVersion: TAX_RULE_VERSION,
      effectiveDate: TAX_EFFECTIVE_DATE,
      computedAt: new Date().toISOString(),
      periodLabel: 'Annual estimate',
      inputs: taxInputs,
      turnoverFromRecords: allTimeBi.recordedSalesRevenue,
      expensesFromRecords: allTimeBi.recordedExpenses,
      pitResult: structure === 'limited_company' ? null : pitEstimation,
      vatStatus: thresholdEval.vatStatus,
      citStatus: thresholdEval.citStatus,
      assumptions
    };
    setSavedEstimates(saveTaxEstimateSnapshot(profile.uid, snapshot));
  }

  return (
    <>
      <header className="page-head">
        <div>
          <span className="eyebrow">INTELLIGENCE &amp; COMPLIANCE READINESS</span>
          <h1>Tax Guidance &amp; Business Intelligence</h1>
          <p>
            Understand your cash flow, recordkeeping gaps, and verified 2026 Nigerian tax rules for{' '}
            <strong>{business.businessName}</strong>.
          </p>
        </div>
        <div className="tax-version-pill" title={`Sources checked ${TAX_SOURCE_CHECKED_DATE}`}>
          <Scale size={15} /> Rules {TAX_RULE_VERSION} (eff. {TAX_EFFECTIVE_DATE})
        </div>
      </header>

      <div className="tax-disclaimer-banner" role="note">
        <ShieldAlert size={18} />
        <div>
          <strong>Educational guidance &amp; estimates only</strong>
          <p>
            OjaFlow does not submit tax returns, calculate binding final assessments, or replace a qualified tax professional, the{' '}
            <a href="https://www.nrs.gov.ng" target="_blank" rel="noreferrer">
              Nigeria Revenue Service (NRS)
            </a>
            , or your State Internal Revenue Service.
          </p>
        </div>
      </div>

      <div className="segmented sales-segmented" role="tablist" aria-label="Tax and Business Intelligence sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'bi'}
          className={tab === 'bi' ? 'active' : ''}
          onClick={() => setTab('bi')}
        >
          <BarChart3 size={16} /> Business Intelligence
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'guidance'}
          className={tab === 'guidance' ? 'active' : ''}
          onClick={() => setTab('guidance')}
        >
          <BookOpenCheck size={16} /> Tax Guidance
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'estimator'}
          className={tab === 'estimator' ? 'active' : ''}
          onClick={() => setTab('estimator')}
        >
          <Calculator size={16} /> Tax Estimator
        </button>
      </div>

      {tab === 'bi' && (
        <div className="tax-tab-stack">
          <div className="bi-period-bar">
            <span>
              Reporting period: <strong>{bi.periodLabel}</strong> ({bi.salesCount} sales, {bi.expenseCount} expenses)
            </span>
            <select
              aria-label="Select reporting period"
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

          <section className="bi-kpi-grid">
            <article className="panel bi-kpi-card">
              <span className="eyebrow">RECORDED SALES (ACCRUAL)</span>
              <strong>{money(bi.recordedSalesRevenue)}</strong>
              <small>
                {bi.salesGrowthPercent !== null
                  ? `${bi.salesGrowthPercent >= 0 ? '+' : ''}${bi.salesGrowthPercent}% vs prior period`
                  : 'No prior-period baseline'}
              </small>
            </article>
            <article className="panel bi-kpi-card">
              <span className="eyebrow">CASH / TRANSFER / POS RECEIVED</span>
              <strong>{money(bi.cashSalesReceived)}</strong>
              <small>Excludes {money(bi.creditSalesAmount)} in Credit sales</small>
            </article>
            <article className="panel bi-kpi-card">
              <span className="eyebrow">RECORDED EXPENSES</span>
              <strong>{money(bi.recordedExpenses)}</strong>
              <small>Net cash movement: {money(bi.netCashFlow)}</small>
            </article>
            <article className="panel bi-kpi-card">
              <span className="eyebrow">GROSS PROFIT ESTIMATE</span>
              <strong>{bi.grossProfit !== null ? money(bi.grossProfit) : 'No sales'}</strong>
              <small>
                {bi.grossProfitReliable
                  ? 'Matched to inventory cost prices'
                  : `${bi.unmatchedSalesForCost} sale(s) lack matching inventory cost`}
              </small>
            </article>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">BALANCES &amp; STOCK</span>
                <h2>Working capital snapshot</h2>
              </div>
            </div>
            <div className="detail-list">
              <div>
                <span>Customer debts owed to you</span>
                <strong>{money(bi.outstandingCustomerDebt)}</strong>
              </div>
              <div>
                <span>Supplier debts you owe</span>
                <strong>{money(bi.outstandingSupplierDebt)}</strong>
              </div>
              <div>
                <span>Unpaid / draft invoices</span>
                <strong>{money(bi.unpaidInvoicesTotal)}</strong>
              </div>
              <div>
                <span>Inventory value (at cost / at retail)</span>
                <strong>
                  {money(bi.inventoryCostValue)} / {money(bi.inventoryRetailValue)}
                </strong>
              </div>
            </div>
            <ul className="bi-exclusions-list">
              {bi.exclusions.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">TAX-READINESS CHECK</span>
                <h2>Recordkeeping gaps to review</h2>
                <p>
                  Preparing clean records helps you or an accountant review obligations accurately.
                </p>
              </div>
            </div>
            {bi.readinessGaps.length === 0 ? (
              <div className="inline-status">
                <CheckCircle2 size={16} /> No obvious recordkeeping gaps detected in your current records.
              </div>
            ) : (
              <div className="list">
                {bi.readinessGaps.map(gap => (
                  <div className="list-row" key={gap.id}>
                    <div className={`list-icon ${gap.severity === 'warning' ? 'warning' : ''}`}>
                      <AlertTriangle size={17} />
                    </div>
                    <div className="grow">
                      <strong>{gap.title}</strong>
                      <span>{gap.detail}</span>
                    </div>
                    <span className={`status-badge ${gap.severity === 'warning' ? 'amber' : ''}`}>
                      {gap.count}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'guidance' && (
        <div className="tax-tab-stack">
          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">YOUR BUSINESS CONTEXT</span>
                <h2>Tell us about your setup</h2>
                <p>
                  OjaFlow never guesses your legal structure from your shop name or sales alone. Select “I don’t know” if unsure.
                </p>
              </div>
            </div>
            <div className="tax-context-grid">
              <label>
                Business legal structure
                <select
                  value={structure}
                  onChange={e => setStructure(e.target.value as TaxpayerStructure)}
                >
                  <option value="unknown">I don’t know / show all topics</option>
                  <option value="unregistered">Unregistered / informal trader</option>
                  <option value="sole_proprietor">Registered Business Name (Sole Proprietor)</option>
                  <option value="limited_company">Incorporated Limited Company (Ltd)</option>
                </select>
                <small className="field-help">
                  Determines whether Personal Income Tax (State IRS) or Companies Income Tax (NRS) applies.
                </small>
              </label>

              <label>
                State of residence / operation
                <select value={state} onChange={e => setState(e.target.value)}>
                  {NIGERIAN_STATES.map(s => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
                <small className="field-help">
                  Individual PIT is administered by your state’s Internal Revenue Service.
                </small>
              </label>

              <label>
                Do you provide excluded professional services?
                <select
                  value={isProfessionalService}
                  onChange={e => setIsProfessionalService(e.target.value as TriStateAnswer)}
                >
                  <option value="unknown">I don’t know</option>
                  <option value="no">No (retail, trading, food, crafts, etc.)</option>
                  <option value="yes">Yes (legal, accounting, consulting, medical, etc.)</option>
                </select>
                <small className="field-help">
                  Under 2026 rules, professional services are excluded from small-business CIT &amp; VAT exemptions.
                </small>
              </label>

              <label>
                Are total fixed assets ₦250 million or less?
                <select
                  value={fixedAssetsUnder250m}
                  onChange={e => setFixedAssetsUnder250m(e.target.value as TriStateAnswer)}
                >
                  <option value="unknown">I don’t know</option>
                  <option value="yes">Yes (₦250M or less)</option>
                  <option value="no">No (above ₦250M)</option>
                </select>
                <small className="field-help">
                  Both turnover and fixed-asset limits must be met for small-company CIT &amp; VAT exemptions.
                </small>
              </label>
            </div>
          </section>

          {relevantRules.map(rule => {
            const aiState = aiExplanations[rule.id];
            return (
              <article className="panel tax-rule-card" key={rule.id}>
                <div className="tax-rule-head">
                  <div>
                    <span className="eyebrow">
                      EFFECTIVE {rule.effectiveDate} • {rule.jurisdiction}
                    </span>
                    <h2>{rule.name}</h2>
                  </div>
                  <a
                    className="secondary-btn compact"
                    href={rule.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Official source <ExternalLink size={14} />
                  </a>
                </div>

                <p className="tax-rule-summary">{rule.summary}</p>

                <div className="tax-rule-meta">
                  <div>
                    <strong>Authority:</strong> {rule.authority}
                  </div>
                  <div>
                    <strong>Deadline:</strong> {rule.filingDeadline}
                  </div>
                  <div>
                    <strong>Source:</strong> {rule.sourceTitle} (checked {rule.checkedDate})
                  </div>
                </div>

                <div className="tax-rule-columns">
                  <div>
                    <strong>Records to keep:</strong>
                    <ul>
                      {rule.recordsNeeded.map((rec, i) => (
                        <li key={i}>{rec}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <strong>Important limitations &amp; uncertainties:</strong>
                    <ul>
                      {rule.ambiguities.map((amb, i) => (
                        <li key={i}>{amb}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="tax-rule-actions">
                  <button
                    type="button"
                    className="secondary-btn compact"
                    disabled={explainingRuleId === rule.id}
                    onClick={() => void handleExplainRule(rule.id, rule.name)}
                  >
                    {explainingRuleId === rule.id ? (
                      <>
                        <Loader2 size={14} className="spin-icon" /> Explaining…
                      </>
                    ) : (
                      <>
                        <Sparkles size={14} /> Explain simply with AI
                      </>
                    )}
                  </button>
                </div>

                {aiState?.error && <div className="form-error">{aiState.error}</div>}
                {aiState?.text && (
                  <div className="tax-ai-box">
                    <strong>AI plain-language explanation (non-authoritative):</strong>
                    <p>{aiState.text}</p>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {tab === 'estimator' && (
        <div className="tax-tab-stack">
          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">TRANSPARENT CALCULATOR • {TAX_RULE_VERSION}</span>
                <h2>2026 Tax Threshold &amp; PIT Estimator</h2>
                <p>
                  Deterministic calculation using verified 2026 bands. Recorded OjaFlow sales ({money(allTimeBi.recordedSalesRevenue)}) are shown for reference, never forced as your annual turnover.
                </p>
              </div>
              {allTimeBi.recordedSalesRevenue > 0 && (
                <button
                  type="button"
                  className="secondary-btn compact"
                  onClick={() =>
                    setAnnualTurnoverInput(String(allTimeBi.recordedSalesRevenue))
                  }
                >
                  Use OjaFlow sales ({money(allTimeBi.recordedSalesRevenue)})
                </button>
              )}
            </div>

            <div className="tax-context-grid">
              <label>
                Estimated annual gross turnover (₦)
                <input
                  type="number"
                  min="0"
                  step="100"
                  placeholder="Enter annual turnover"
                  value={annualTurnoverInput}
                  onChange={e => setAnnualTurnoverInput(e.target.value)}
                />
              </label>

              <label>
                Confirmed tax-deductible expenses (₦)
                <input
                  type="number"
                  min="0"
                  step="100"
                  placeholder={`Recorded expenses: ${allTimeBi.recordedExpenses}`}
                  value={confirmedExpensesInput}
                  onChange={e => setConfirmedExpensesInput(e.target.value)}
                />
                <small className="field-help">
                  Only include expenses you confirm are wholly business-related and receipted.
                </small>
              </label>

              <label>
                Are you a residential tenant? (for 2026 Rent Relief)
                <select
                  value={isResidentialTenant}
                  onChange={e => setIsResidentialTenant(e.target.value as TriStateAnswer)}
                >
                  <option value="unknown">I don’t know / No</option>
                  <option value="yes">Yes (have lease/rent receipts)</option>
                  <option value="no">No (homeowner / not applicable)</option>
                </select>
              </label>

              <label>
                Annual residential rent paid (₦)
                <input
                  type="number"
                  min="0"
                  step="100"
                  disabled={isResidentialTenant !== 'yes'}
                  placeholder="20% capped at ₦500,000"
                  value={annualRentInput}
                  onChange={e => setAnnualRentInput(e.target.value)}
                />
              </label>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <span className="eyebrow">THRESHOLD EVALUATION</span>
                <h2>VAT, CIT &amp; WHT status check</h2>
              </div>
            </div>
            {thresholdEval.missingQuestions.length > 0 && (
              <div className="ai-review-banner" role="status">
                <Info size={17} />
                <div>
                  <strong>Missing context:</strong>{' '}
                  {thresholdEval.missingQuestions.join(', ')}. Answer in Tax Guidance or above for a clearer check.
                </div>
              </div>
            )}
            <div className="detail-list">
              <div>
                <span>VAT status</span>
                <strong>{thresholdEval.vatStatus}</strong>
              </div>
              <div>
                <span>CIT status</span>
                <strong>{thresholdEval.citStatus}</strong>
              </div>
              <div>
                <span>WHT deduction exemption</span>
                <strong>{thresholdEval.whtStatus}</strong>
              </div>
            </div>
          </section>

          {structure !== 'limited_company' && pitEstimation && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <span className="eyebrow">2026 PERSONAL INCOME TAX (ILLUSTRATIVE ESTIMATE)</span>
                  <h2>{money(pitEstimation.estimatedTax)} estimated annual PIT</h2>
                  <p>
                    Chargeable income: {money(pitEstimation.chargeableIncome)} • Rent Relief applied: {money(pitEstimation.rentReliefApplied)} • Effective rate: {pitEstimation.effectiveRatePercent}%
                  </p>
                </div>
                <button
                  type="button"
                  className="primary-btn compact"
                  onClick={handleSaveEstimate}
                >
                  Save estimate snapshot
                </button>
              </div>

              <div className="tax-band-table">
                {pitEstimation.breakdown.map(row => (
                  <div className="tax-band-row" key={row.label}>
                    <span>{row.label}</span>
                    <span>{Math.round(row.rate * 100)}%</span>
                    <span>{money(row.taxableAmount)}</span>
                    <strong>{money(row.tax)}</strong>
                  </div>
                ))}
              </div>
            </section>
          )}

          {savedEstimates.length > 0 && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <span className="eyebrow">SAVED ESTIMATE SNAPSHOTS</span>
                  <h2>Historical calculations</h2>
                  <p>Each saved estimate retains the rule version and assumptions used at that time.</p>
                </div>
                <History size={20} />
              </div>
              <div className="list">
                {savedEstimates.map(snap => (
                  <div className="list-row" key={snap.id}>
                    <div className="grow">
                      <strong>
                        {snap.ruleVersion} •{' '}
                        {snap.pitResult
                          ? `${money(snap.pitResult.estimatedTax)} PIT est.`
                          : 'Company threshold check'}
                      </strong>
                      <span>
                        {new Date(snap.computedAt).toLocaleString('en-NG')} — {snap.assumptions[0]}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );
}
