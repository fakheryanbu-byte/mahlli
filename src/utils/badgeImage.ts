import type { CardBadgeShape } from '../types/guest';

export const CARD_BADGE_MAX_DATA_URL_LENGTH = 120_000;
const CARD_BADGE_MAX_SOURCE_EDGE = 440;

const VALID_BADGE_SHAPES: ReadonlySet<CardBadgeShape> = new Set([
  'circle',
  'square',
  'rectangle',
]);

export function normalizeCardBadgeShape(raw: unknown): CardBadgeShape | null {
  if (typeof raw === 'string' && VALID_BADGE_SHAPES.has(raw as CardBadgeShape)) {
    return raw as CardBadgeShape;
  }
  return null;
}

export function sanitizeCardBadgeDataUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/.test(trimmed)) {
    return null;
  }
  if (trimmed.length > CARD_BADGE_MAX_DATA_URL_LENGTH) {
    return null;
  }
  return trimmed;
}

export interface CoverCropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Computes exact source crop coordinates to draw an image inside a target box
 * using center-aligned "object-cover" framing with zero stretching or distortion.
 */
export function computeCoverCropRect(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number
): CoverCropRect {
  const swSafe = Math.max(1, sourceWidth);
  const shSafe = Math.max(1, sourceHeight);
  const twSafe = Math.max(1, targetWidth);
  const thSafe = Math.max(1, targetHeight);

  const sourceRatio = swSafe / shSafe;
  const targetRatio = twSafe / thSafe;

  if (sourceRatio > targetRatio) {
    // Source is wider than target: crop left & right evenly
    const cropW = shSafe * targetRatio;
    return {
      sx: (swSafe - cropW) / 2,
      sy: 0,
      sw: cropW,
      sh: shSafe,
    };
  }

  // Source is taller than target: crop top & bottom evenly
  const cropH = swSafe / targetRatio;
  return {
    sx: 0,
    sy: (shSafe - cropH) / 2,
    sw: swSafe,
    sh: cropH,
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read image file.'));
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = dataUrl;
  });
}

/**
 * Resizes and optimizes an uploaded badge/event/trend image into a compact
 * high-DPI data URL (< 120 KB) while preserving its natural aspect ratio so
 * reception can switch freely between circle, square, and rounded-rectangle frames.
 */
export async function processCardBadgeFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, or WebP).');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImageElement(rawDataUrl);

  const naturalW = Math.max(1, img.naturalWidth || img.width);
  const naturalH = Math.max(1, img.naturalHeight || img.height);
  const scale = Math.min(1, CARD_BADGE_MAX_SOURCE_EDGE / Math.max(naturalW, naturalH));
  let targetW = Math.max(1, Math.round(naturalW * scale));
  let targetH = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize image canvas.');
  }

  const isPng = file.type === 'image/png';

  // Try preserving PNG transparency first for logos if it fits within budget
  if (isPng) {
    canvas.width = targetW;
    canvas.height = targetH;
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
    const pngUrl = canvas.toDataURL('image/png');
    if (pngUrl.length <= CARD_BADGE_MAX_DATA_URL_LENGTH) {
      return pngUrl;
    }
  }

  // Try WebP (preserves alpha & compresses dramatically better than PNG)
  canvas.width = targetW;
  canvas.height = targetH;
  ctx.clearRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);
  for (const quality of [0.86, 0.74, 0.62]) {
    const webpUrl = canvas.toDataURL('image/webp', quality);
    if (
      webpUrl.startsWith('data:image/webp') &&
      webpUrl.length <= CARD_BADGE_MAX_DATA_URL_LENGTH
    ) {
      return webpUrl;
    }
  }

  // Fallback to crisp JPEG on warm-white background (with progressive downscale if needed)
  for (const dimFactor of [1, 0.75, 0.55]) {
    targetW = Math.max(80, Math.round(naturalW * scale * dimFactor));
    targetH = Math.max(80, Math.round(naturalH * scale * dimFactor));
    canvas.width = targetW;
    canvas.height = targetH;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    for (const quality of [0.86, 0.72, 0.58]) {
      const jpegUrl = canvas.toDataURL('image/jpeg', quality);
      if (jpegUrl.length <= CARD_BADGE_MAX_DATA_URL_LENGTH) {
        return jpegUrl;
      }
    }
  }

  throw new Error('Image is too large even after compression. Please pick a smaller image.');
}
