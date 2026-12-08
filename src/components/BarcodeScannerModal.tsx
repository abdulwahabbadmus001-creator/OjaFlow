import { useEffect, useRef, useState } from 'react';
import { Camera, CircleAlert, Keyboard, ScanBarcode } from 'lucide-react';
import Modal from './Modal';
import { normalizeBarcode } from '../lib/aiRecords';

type DetectedBarcode = { rawValue?: string };
type BarcodeDetectorLike = {
  detect: (source: ImageBitmapSource) => Promise<DetectedBarcode[]>;
};

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

export default function BarcodeScannerModal({
  initialValue = '',
  onDetected,
  onClose
}: {
  initialValue?: string;
  onDetected: (barcode: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [manualValue, setManualValue] = useState(initialValue);
  const [cameraState, setCameraState] = useState<
    'starting' | 'scanning' | 'unavailable' | 'denied' | 'error'
  >('starting');
  const [statusMessage, setStatusMessage] = useState('');
  const [manualError, setManualError] = useState('');

  useEffect(() => {
    let active = true;
    let rafId = 0;

    function stopCamera() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
    }

    async function startScanner() {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        if (!active) return;
        setCameraState('unavailable');
        setStatusMessage(
          'Camera access is unavailable in this browser. Enter the barcode digits manually below.'
        );
        return;
      }

      if (typeof window.BarcodeDetector !== 'function') {
        if (!active) return;
        setCameraState('unavailable');
        setStatusMessage(
          'Live camera barcode decoding is not supported by this browser. Enter the barcode manually below.'
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false
        });
        if (!active) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const detector = new window.BarcodeDetector({
          formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code']
        });

        setCameraState('scanning');
        setStatusMessage('Point your camera steady at the product barcode.');

        const scanFrame = async () => {
          if (!active || !videoRef.current) return;
          try {
            if (videoRef.current.readyState >= 2) {
              const results = await detector.detect(videoRef.current);
              const found = results.find(item => item.rawValue && item.rawValue.trim());
              if (found?.rawValue) {
                const check = normalizeBarcode(found.rawValue);
                if (check.valid && check.normalized) {
                  stopCamera();
                  onDetected(check.normalized);
                  return;
                }
              }
            }
          } catch {
            // Keep scanning on transient frame decode errors
          }
          if (active) {
            rafId = window.requestAnimationFrame(() => {
              void scanFrame();
            });
          }
        };

        rafId = window.requestAnimationFrame(() => {
          void scanFrame();
        });
      } catch (err) {
        if (!active) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraState('denied');
          setStatusMessage(
            'Camera permission was denied. Allow camera access in your browser settings or type the barcode below.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraState('unavailable');
          setStatusMessage(
            'No camera was detected on this device. Enter the barcode manually below.'
          );
        } else {
          setCameraState('error');
          setStatusMessage(
            'Could not start camera scanner. Enter the barcode manually below.'
          );
        }
      }
    }

    void startScanner();

    return () => {
      active = false;
      stopCamera();
    };
  }, [onDetected]);

  function handleManualSubmit(event: React.FormEvent) {
    event.preventDefault();
    const check = normalizeBarcode(manualValue);
    if (!check.valid || !check.normalized) {
      setManualError(check.error || 'Enter a valid barcode (at least 3 characters).');
      return;
    }
    setManualError('');
    onDetected(check.normalized);
  }

  return (
    <Modal title="Scan product barcode" onClose={onClose}>
      <div className="barcode-scanner-stack">
        {cameraState === 'scanning' || cameraState === 'starting' ? (
          <div className="barcode-viewport">
            <video
              ref={videoRef}
              className="barcode-video"
              muted
              playsInline
              aria-label="Live camera barcode scanner"
            />
            <div className="barcode-guide" aria-hidden="true" />
            <span className="barcode-status-pill">
              <Camera size={14} />{' '}
              {cameraState === 'starting' ? 'Starting camera…' : 'Scanning…'}
            </span>
          </div>
        ) : (
          <div className="barcode-fallback-notice" role="status">
            <CircleAlert size={18} />
            <div>
              <strong>Camera scanning unavailable</strong>
              <p>{statusMessage}</p>
            </div>
          </div>
        )}

        <form className="form-stack" onSubmit={handleManualSubmit}>
          <label>
            <span className="inline-label">
              <Keyboard size={15} /> Enter barcode manually
            </span>
            <input
              name="manualBarcode"
              value={manualValue}
              onChange={event => {
                setManualValue(event.target.value);
                setManualError('');
              }}
              placeholder="e.g. 6151100012345"
              autoFocus
            />
          </label>
          {manualError && <div className="form-error">{manualError}</div>}
          <div className="barcode-modal-actions">
            <button type="button" className="secondary-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="primary-btn">
              <ScanBarcode size={16} /> Use barcode
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
