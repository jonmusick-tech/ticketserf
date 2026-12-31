import jsQR from "jsqr";

type BarcodeDetectorLike = {
  detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>>;
};

function detector(): BarcodeDetectorLike | null {
  const Ctor = (globalThis as { BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
  if (!Ctor) return null;
  try {
    return new Ctor({ formats: ["qr_code"] });
  } catch {
    return null;
  }
}

export async function readQrFromVideo(video: HTMLVideoElement, canvas: HTMLCanvasElement): Promise<string | null> {
  if (video.readyState < 2 || video.videoWidth === 0) return null;
  const native = detector();
  if (native) {
    try {
      const codes = await native.detect(video);
      const value = codes.find((c) => c.rawValue)?.rawValue;
      if (value) return value;
    } catch {
      /* fall through to jsQR */
    }
  }
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const found = jsQR(image.data, image.width, image.height, { inversionAttempts: "dontInvert" });
  return found?.data || null;
}

export function feedback(ok: boolean) {
  try {
    navigator.vibrate?.(ok ? 40 : [70, 40, 70]);
  } catch {
    /* haptics are optional */
  }
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = ok ? 880 : 180;
    gain.gain.value = 0.05;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.12 : 0.22));
    osc.onended = () => void ctx.close();
  } catch {
    /* sound is optional */
  }
}

export async function captureFrame(video: HTMLVideoElement): Promise<string | null> {
  if (video.videoWidth === 0) return null;
  const canvas = document.createElement("canvas");
  const size = 240;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const side = Math.min(video.videoWidth, video.videoHeight);
  const sx = (video.videoWidth - side) / 2;
  const sy = (video.videoHeight - side) / 2;
  ctx.drawImage(video, sx, sy, side, side, 0, 0, size, size);
  return canvas.toDataURL("image/jpeg", 0.7);
}

const PHOTOS = "ticketserf.gate.photos.v1";

export function saveHolderPhoto(ticketId: string, dataUrl: string) {
  const photos = loadHolderPhotos();
  photos[ticketId] = dataUrl;
  localStorage.setItem(PHOTOS, JSON.stringify(photos));
}

export function loadHolderPhotos(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(PHOTOS) || "{}") as Record<string, string>;
  } catch {
    return {};
  }
}
