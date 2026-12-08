import { useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import type {
  AiParsedRecordDraft,
  AiRecordCategory,
  LanguagePreference,
  Product
} from '../types';
import { api } from '../lib/api';
import { parseVoiceAction } from '../lib/voiceActions';
import VoiceTranscriptBar from './VoiceTranscriptBar';

export default function InlineVoiceFormFiller({
  category,
  language,
  products = [],
  customerNames = [],
  debtNames = [],
  placeholder,
  onPopulate
}: {
  category: AiRecordCategory;
  language: LanguagePreference;
  products?: Product[];
  customerNames?: string[];
  debtNames?: string[];
  placeholder: string;
  onPopulate: (draft: AiParsedRecordDraft) => void;
}) {
  const [transcript, setTranscript] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  async function handleFillFields() {
    const trimmed = transcript.trim();
    if (trimmed.length < 3 || busy) {
      setError('Speak or type a short description before filling fields.');
      return;
    }

    setError('');
    setStatus('');
    setBusy(true);

    try {
      if (navigator.onLine) {
        const draft = await api.parseAiRecord({
          category,
          text: trimmed,
          preferredLanguage: language,
          productNames: products.map(p => p.name).slice(0, 60),
          customerNames: customerNames.slice(0, 40),
          debtNames: debtNames.slice(0, 40)
        });
        onPopulate(draft);
        setStatus(
          draft.missingFields.length > 0
            ? `Fields filled — please complete: ${draft.missingFields.join(', ')}.`
            : 'Fields filled — review and save below.'
        );
        return;
      }
      throw new Error('offline');
    } catch (err) {
      // Graceful fallback to local Nigerian trader parser when offline or AI unavailable
      const local = parseVoiceAction(trimmed, products);
      if (
        local &&
        ((category === 'sale' && local.kind === 'sale') ||
          (category === 'expense' && local.kind === 'expense') ||
          (category === 'debt_payment' && local.kind === 'debt'))
      ) {
        if (local.kind === 'sale') {
          onPopulate({
            category: 'sale',
            itemName: local.itemName,
            quantity: local.quantity,
            unitPrice: local.unitPrice,
            computedTotal: local.total,
            paymentMethod: local.paymentMethod,
            customerName: local.customer || null,
            explicitFields: ['itemName', 'quantity', 'unitPrice'],
            inferredFields: ['paymentMethod'],
            missingFields: [],
            warnings: ['Parsed locally offline — please review all fields before saving.']
          });
        } else if (local.kind === 'expense') {
          onPopulate({
            category: 'expense',
            description: local.description,
            expenseCategory: 'Other',
            amount: local.amount,
            explicitFields: ['description', 'amount'],
            inferredFields: ['expenseCategory'],
            missingFields: ['transactionDate'],
            warnings: ['Parsed locally offline — please confirm category and date.']
          });
        } else if (local.kind === 'debt') {
          onPopulate({
            category: 'debt_payment',
            matchedDebtName: local.name,
            debtType: local.debtType,
            amount: local.amount,
            explicitFields: ['matchedDebtName', 'amount'],
            inferredFields: [],
            missingFields: [],
            warnings: ['Parsed locally offline — review before saving.']
          });
        }
        setStatus('Fields filled locally — review and confirm below.');
      } else {
        setError(
          err instanceof Error && err.message !== 'offline'
            ? err.message
            : 'Could not interpret that note automatically. You can edit the transcript or fill the fields below manually.'
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="inline-voice-box">
      <div className="inline-voice-head">
        <strong>Voice entry</strong>
        <VoiceTranscriptBar
          compact
          language={language}
          value={transcript}
          onChange={next => {
            setTranscript(next);
            setError('');
          }}
          buttonLabel="Speak"
        />
      </div>

      <div className="inline-voice-input-row">
        <input
          type="text"
          value={transcript}
          onChange={e => {
            setTranscript(e.target.value);
            setError('');
          }}
          placeholder={placeholder}
          aria-label="Voice transcript"
        />
        <button
          type="button"
          className="secondary-btn compact"
          disabled={busy || transcript.trim().length < 3}
          onClick={() => void handleFillFields()}
        >
          {busy ? (
            <>
              <Loader2 size={14} className="spin-icon" /> Filling…
            </>
          ) : (
            <>
              <Sparkles size={14} /> Fill fields
            </>
          )}
        </button>
      </div>

      {status && <small className="inline-voice-status">{status}</small>}
      {error && <div className="form-error">{error}</div>}
    </div>
  );
}
