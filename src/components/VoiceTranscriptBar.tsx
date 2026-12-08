import { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Mic, Square, X } from 'lucide-react';
import type { LanguagePreference } from '../types';
import { SPEECH_LANG_LABELS, useSpeechToText } from '../lib/useSpeechToText';

const LANG_OPTIONS: LanguagePreference[] = ['en', 'pcm', 'yo', 'ha', 'ig'];

export default function VoiceTranscriptBar({
  language,
  value,
  onChange,
  buttonLabel = 'Speak',
  compact = false
}: {
  language: LanguagePreference;
  value: string;
  onChange: (next: string) => void;
  buttonLabel?: string;
  compact?: boolean;
}) {
  const {
    isSupported,
    status,
    isListening,
    isTranscribing,
    interimTranscript,
    lowConfidenceWarning,
    selectedLanguage,
    setSelectedLanguage,
    listeningTitle,
    listeningHint,
    toast,
    clearToast,
    stopListening,
    cancelListening,
    toggleListening
  } = useSpeechToText({
    language,
    onTranscriptChange: nextText => {
      onChange(nextText);
    }
  });

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  const isActive = status === 'initializing' || isListening;

  return (
    <div className={`voice-bar${compact ? ' compact' : ''}`}>
      <div className="voice-bar-controls">
        <button
          type="button"
          className={`voice-mic-btn${isActive ? ' listening' : ''}`}
          aria-pressed={isActive}
          aria-label={isActive ? 'Stop voice recording and keep transcript' : buttonLabel}
          title={
            isSupported
              ? isActive
                ? 'Tap Done to stop listening and keep transcript'
                : 'Tap to speak'
              : 'Voice input unavailable in this browser'
          }
          onClick={() => toggleListening(value)}
        >
          {status === 'initializing' ? (
            <Loader2 size={15} className="spin-icon" />
          ) : isListening ? (
            <Square size={15} />
          ) : (
            <Mic size={16} />
          )}
          <span>
            {status === 'initializing'
              ? 'Starting…'
              : isListening
                ? 'Done'
                : buttonLabel}
          </span>
        </button>

        {isActive && (
          <button
            type="button"
            className="voice-cancel-btn"
            aria-label="Cancel voice recording and discard speech"
            onClick={cancelListening}
          >
            <X size={14} /> Cancel
          </button>
        )}

        {isSupported && !isActive && (
          <select
            className="voice-lang-select"
            aria-label="Voice recognition language"
            value={selectedLanguage}
            onChange={e => setSelectedLanguage(e.target.value as LanguagePreference)}
          >
            {LANG_OPTIONS.map(opt => (
              <option key={opt} value={opt}>
                {SPEECH_LANG_LABELS[opt]}
              </option>
            ))}
          </select>
        )}

        {(isActive || isTranscribing) && (
          <div className="voice-listening-pill" role="status" aria-live="polite">
            <span className="voice-pulse-dot" aria-hidden="true" />
            <div>
              <strong>{listeningTitle}</strong>
              <small>{interimTranscript || listeningHint}</small>
            </div>
          </div>
        )}

        {!isActive && status === 'completed' && value.trim() && (
          <span className="voice-completed-pill" role="status">
            <CheckCircle2 size={14} /> Transcript ready — review before saving
          </span>
        )}
      </div>

      {lowConfidenceWarning && value.trim() && (
        <div className="voice-confidence-note" role="status">
          <AlertTriangle size={14} />
          <span>
            Some words had lower recognition confidence (background noise or accent). Check numbers and names before saving.
          </span>
        </div>
      )}

      {toast && (
        <div className="voice-toast-inline" role="alert">
          <div>
            <strong>{toast.title}</strong>
            <p>{toast.message}</p>
          </div>
          <button
            type="button"
            className="voice-toast-close"
            aria-label="Dismiss microphone notice"
            onClick={clearToast}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
