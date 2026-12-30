import { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, X } from 'lucide-react';

interface CameraCaptureProps {
  onCapture: (blob: Blob) => void;
  onCancel: () => void;
}

/** The long side of the live preview, in pixels. */
const PREVIEW_MAX = 1280;

export function CameraCapture({ onCapture, onCancel }: CameraCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  /** The camera's own shape, so the frame shows the whole picture the photo will hold. */
  const [ratio, setRatio] = useState<number | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const readShape = () => {
    const video = videoRef.current;
    if (video?.videoWidth && video.videoHeight) setRatio(video.videoWidth / video.videoHeight);
  };
  // The picture is drawn here instead of showing the video itself. An iPhone's camera is sideways
  // inside, and for the first moments Safari lays the video out sideways and then turns it, so an
  // upright picture showed small, with black all around, before it filled the frame.
  const previewRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let next = 0;
    const draw = () => {
      next = requestAnimationFrame(draw);
      const video = videoRef.current;
      const canvas = previewRef.current;
      if (!video?.videoWidth || !video.videoHeight || video.readyState < 2 || !canvas) return;
      // Sharp enough for the frame on a phone, and light enough to draw every time.
      const scale = Math.min(1, PREVIEW_MAX / Math.max(video.videoWidth, video.videoHeight));
      const w = Math.round(video.videoWidth * scale);
      const h = Math.round(video.videoHeight * scale);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      canvas.getContext('2d')?.drawImage(video, 0, 0, w, h);
    };
    next = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(next);
  }, []);

  // An upright picture is tall: bring the shutter button onto the screen.
  useEffect(() => {
    if (ready) frameRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [ready, ratio]);

  useEffect(() => {
    let active = true;

    async function start() {
      setError(null);
      setReady(false);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('Live camera is unavailable in this browser. Use Upload Photo instead.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 960 },
          },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setReady(true);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Camera permission denied.';
        setError(`Could not open camera (${msg}). You can still upload or paste a photo.`);
      }
    }

    start();

    return () => {
      active = false;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [facingMode]);

  const handleShutter = () => {
    const video = videoRef.current;
    if (!video || !ready) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 800;
    canvas.height = video.videoHeight || 600;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (blob) {
          onCapture(blob);
        }
      },
      'image/jpeg',
      0.9
    );
  };

  if (error) {
    return (
      <div className="stack-sm">
        <div className="alert-banner warn">
          <Camera size={18} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>{error}</div>
        </div>
        <button className="btn btn-secondary btn-sm" onClick={onCancel} style={{ alignSelf: 'flex-start' }}>
          Close camera
        </button>
      </div>
    );
  }

  return (
    <div ref={frameRef} className="camera-frame" style={ratio ? { aspectRatio: String(ratio) } : undefined}>
      {/* A phone turned on its side changes the picture's shape: that's the resize. */}
      <video ref={videoRef} playsInline muted autoPlay onLoadedMetadata={readShape} onResize={readShape} />
      <canvas ref={previewRef} role="img" aria-label="Live camera" />
      <div className="camera-controls">
        <button
          type="button"
          className="camera-side-btn"
          onClick={onCancel}
          aria-label="Cancel camera"
        >
          <X size={20} />
        </button>
        <button
          type="button"
          className="shutter-btn"
          onClick={handleShutter}
          disabled={!ready}
          aria-label="Take photo"
        />
        <button
          type="button"
          className="camera-side-btn"
          onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
          aria-label="Switch camera"
        >
          <RefreshCw size={18} />
        </button>
      </div>
    </div>
  );
}
