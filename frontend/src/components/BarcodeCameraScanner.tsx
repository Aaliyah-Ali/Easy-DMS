import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, CameraOff, RefreshCw, AlertTriangle } from 'lucide-react';
import { Button } from './ui';

interface BarcodeCameraScannerProps {
  onDetected: (code: string) => void;
}

export const BarcodeCameraScanner: React.FC<BarcodeCameraScannerProps> = ({ onDetected }) => {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const containerId = `dms-qr-reader-${reactId}`;

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScannedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const onDetectedRef = useRef(onDetected);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  const [cameras, setCameras] = useState<{ id: string; label: string }[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [isScanning, setIsScanning] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const stopCamera = async () => {
    const inst = scannerRef.current;
    if (inst) {
      try {
        if (inst.isScanning) {
          await inst.stop();
        }
        inst.clear();
      } catch {
        // Ignore cleanup errors if stream was already closed
      }
      scannerRef.current = null;
    }
    setIsScanning(false);
  };

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, []);

  const handleDecoded = (decodedText: string) => {
    const clean = decodedText.trim();
    if (!clean) return;
    const now = Date.now();
    // Prevent duplicate rapid triggers of the exact same code within 2 seconds
    if (lastScannedRef.current.code === clean && now - lastScannedRef.current.at < 2000) {
      return;
    }
    lastScannedRef.current = { code: clean, at: now };
    onDetectedRef.current(clean);
  };

  const startCamera = async (preferredId?: string) => {
    setCameraError(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera API is unavailable in this browser context. Use HTTPS or localhost, or enter the barcode manually below.'
      );
      return;
    }

    setIsStarting(true);
    try {
      await stopCamera();

      // Request camera permission first so browser prompts cleanly and enumerates labels
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      stream.getTracks().forEach((t) => t.stop());

      const devices = await Html5Qrcode.getCameras();
      setCameras(devices);

      if (!devices.length) {
        setCameraError('No camera device was detected on this device. Please use manual barcode entry.');
        setIsStarting(false);
        return;
      }

      const backCam = devices.find((d) => /back|rear|environment/i.test(d.label));
      const camId = preferredId || selectedCameraId || backCam?.id || devices[0].id;
      setSelectedCameraId(camId);

      const html5QrCode = new Html5Qrcode(containerId, { verbose: false });
      scannerRef.current = html5QrCode;

      await html5QrCode.start(
        camId,
        {
          fps: 10,
          qrbox: { width: 240, height: 140 },
          aspectRatio: 1.5,
        },
        (decodedText) => handleDecoded(decodedText),
        () => {
          // Ignore per-frame "no barcode in frame" messages
        }
      );

      setIsScanning(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/Permission|NotAllowed|denied/i.test(msg)) {
        setCameraError('Camera permission was denied. Allow camera access in browser settings or use manual entry.');
      } else if (/NotFound|Requested device not found|no camera/i.test(msg)) {
        setCameraError('No working camera found on this device. Use manual entry or a USB barcode scanner.');
      } else {
        setCameraError(`Could not start camera: ${msg}`);
      }
      await stopCamera();
    } finally {
      setIsStarting(false);
    }
  };

  const handleSwitchCamera = async (newId: string) => {
    setSelectedCameraId(newId);
    if (isScanning) {
      await startCamera(newId);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {!isScanning ? (
            <Button
              type="button"
              variant="success"
              onClick={() => void startCamera()}
              disabled={isStarting}
            >
              <Camera className="w-4 h-4" />
              {isStarting ? 'Opening Camera...' : 'Open Camera'}
            </Button>
          ) : (
            <Button type="button" variant="danger" onClick={() => void stopCamera()}>
              <CameraOff className="w-4 h-4" />
              Close Camera
            </Button>
          )}

          {cameras.length > 1 && (
            <select
              value={selectedCameraId}
              onChange={(e) => void handleSwitchCamera(e.target.value)}
              aria-label="Select Camera"
              className="min-h-[40px] px-3 py-1.5 text-sm bg-white border-2 border-slate-300 rounded-xl text-slate-900"
            >
              {cameras.map((cam, idx) => (
                <option key={cam.id} value={cam.id}>
                  {cam.label || `Camera ${idx + 1}`}
                </option>
              ))}
            </select>
          )}
        </div>

        {isScanning && (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            Live camera active — hold barcode in frame
          </span>
        )}
      </div>

      {cameraError && (
        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border-2 border-amber-300 text-amber-950 text-sm">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Camera Unavailable</p>
            <p className="mt-0.5">{cameraError}</p>
          </div>
        </div>
      )}

      <div
        className={`relative rounded-xl overflow-hidden border-2 ${
          isScanning ? 'border-emerald-500 bg-slate-950' : 'border-dashed border-slate-300 bg-slate-50'
        }`}
      >
        <div id={containerId} className={isScanning ? 'w-full min-h-[210px]' : 'hidden'} />
        {!isScanning && (
          <div className="py-5 px-4 text-center text-sm text-slate-600 space-y-1">
            <Camera className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="font-semibold text-slate-800">Camera scanner is ready</p>
            <p className="text-xs sm:text-sm">
              Click &ldquo;Open Camera&rdquo; to scan barcodes or QR codes directly.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
