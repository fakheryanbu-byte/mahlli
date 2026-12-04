import type { CardBadgeShape, GuestCardOccasion, Language } from '../types/guest';
import { computeCoverCropRect, normalizeCardBadgeShape } from './badgeImage';
import { formatCurrencyPrice, toAsciiDigits } from './documentRules';

export interface ApprovalStayRule {
  icon: 'lock' | 'no_smoking' | 'exit';
  text: string;
}

export interface ApprovalImageParams {
  hotelName: string;
  guestName: string;
  roomNumber: string;
  welcomeMessage: string;
  guestVisiblePrice: number | null;
  breakfastIncluded?: boolean | null;
  cardOccasion?: GuestCardOccasion | null;
  giftNote?: string | null;
  cardBadgeImage?: string | null;
  cardBadgeShape?: CardBadgeShape | null;
  loyaltyCard?: {
    title: string;
    code: string;
    capLine: string;
    rulesLine: string;
  } | null;
  stayRules?: ApprovalStayRule[];
  sessionId: string;
  approvedAt: Date | null;
  lang: Language;
  labels: {
    approvedTitle: string;
    approvedRoomLabel: string;
    approvedPriceLabel: string;
    approvedBreakfastLabel?: string;
    breakfastIncludedText?: string;
    breakfastNotIncludedText?: string;
    approvedWelcomeLabel: string;
    guestLabel: string;
    sessionLabel: string;
    stampLabel?: string;
    giftNoteLabel?: string;
    occasionSubtitle?: string;
    keepsakeGuestTitle?: string;
    keepsakeFooterLine?: string;
  };
}

export interface KeepsakePostcardParams {
  hotelName: string;
  guestName: string;
  welcomeMessage: string;
  cardOccasion?: GuestCardOccasion | null;
  giftNote?: string | null;
  cardBadgeImage?: string | null;
  cardBadgeShape?: CardBadgeShape | null;
  sessionId: string;
  approvedAt: Date | null;
  lang: Language;
  labels: {
    title: string;
    stampLabel: string;
    guestTitle: string;
    occasionSubtitle: string;
    giftNoteLabel: string;
    footerLine: string;
  };
}

interface OccasionThemePalette {
  outerBgTop: string;
  outerBgBottom: string;
  cardBg: string;
  cardBorder: string;
  accent: string;
  accentSoft: string;
  accentBorder: string;
  stampInk: string;
  textPrimary: string;
  textMuted: string;
  gold: string;
}

export const STORY_CANVAS_LOGICAL_WIDTH = 540;
export const STORY_CANVAS_LOGICAL_HEIGHT = 960;
export const STORY_CANVAS_SCALE = 2; // Output: 1080 x 1920 (exact 9:16 Full HD vertical)

const OCCASION_PALETTES: Record<GuestCardOccasion, OccasionThemePalette> = {
  classic: {
    outerBgTop: '#F5EFE7',
    outerBgBottom: '#E9DDD0',
    cardBg: '#FAF7F2',
    cardBorder: 'rgba(140, 83, 56, 0.34)',
    accent: '#8C5338',
    accentSoft: 'rgba(197, 139, 109, 0.14)',
    accentBorder: 'rgba(197, 139, 109, 0.38)',
    stampInk: '#8C5338',
    textPrimary: '#2C2C2C',
    textMuted: '#685F58',
    gold: '#C58B6D',
  },
  family: {
    outerBgTop: '#EEF4EF',
    outerBgBottom: '#DFEADF',
    cardBg: '#FAF9F5',
    cardBorder: 'rgba(46, 107, 71, 0.34)',
    accent: '#2E6B47',
    accentSoft: 'rgba(46, 107, 71, 0.11)',
    accentBorder: 'rgba(46, 107, 71, 0.32)',
    stampInk: '#2E6B47',
    textPrimary: '#243028',
    textMuted: '#5B675E',
    gold: '#B6895B',
  },
  honeymoon: {
    outerBgTop: '#F7EFEF',
    outerBgBottom: '#ECDFDF',
    cardBg: '#FDF9F8',
    cardBorder: 'rgba(154, 79, 88, 0.34)',
    accent: '#9A4F58',
    accentSoft: 'rgba(154, 79, 88, 0.10)',
    accentBorder: 'rgba(154, 79, 88, 0.30)',
    stampInk: '#9A4F58',
    textPrimary: '#2E2326',
    textMuted: '#6F5D61',
    gold: '#C59272',
  },
  business: {
    outerBgTop: '#ECEFF3',
    outerBgBottom: '#DFE4EB',
    cardBg: '#FAF9F7',
    cardBorder: 'rgba(47, 72, 88, 0.34)',
    accent: '#2F4858',
    accentSoft: 'rgba(47, 72, 88, 0.10)',
    accentBorder: 'rgba(47, 72, 88, 0.28)',
    stampInk: '#2F4858',
    textPrimary: '#202A32',
    textMuted: '#5C6770',
    gold: '#B78C61',
  },
  celebration: {
    outerBgTop: '#F7F1E3',
    outerBgBottom: '#ECE0C6',
    cardBg: '#FCF9F1',
    cardBorder: 'rgba(162, 114, 48, 0.38)',
    accent: '#9B6B28',
    accentSoft: 'rgba(181, 134, 62, 0.14)',
    accentBorder: 'rgba(181, 134, 62, 0.36)',
    stampInk: '#9B6B28',
    textPrimary: '#2B241A',
    textMuted: '#6C5E4D',
    gold: '#C79645',
  },
};

export function getOccasionPalette(occasion?: GuestCardOccasion | null): OccasionThemePalette {
  if (occasion && occasion in OCCASION_PALETTES) {
    return OCCASION_PALETTES[occasion];
  }
  return OCCASION_PALETTES.classic;
}

export function buildApprovalImageFilename(roomNumber: string, sessionId: string): string {
  const cleanRoom = toAsciiDigits(roomNumber)
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  const shortId = sessionId
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 8);
  const parts = ['checkin-approval'];
  if (cleanRoom) parts.push(`room-${cleanRoom}`);
  if (shortId) parts.push(shortId);
  return `${parts.join('-')}.png`;
}

export function buildKeepsakeImageFilename(sessionId: string): string {
  const shortId = sessionId
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 8);
  return shortId ? `keepsake-memory-${shortId}.png` : 'keepsake-memory.png';
}

export function wrapTextToLines(
  text: string,
  maxWidth: number,
  measureWidth: (candidate: string) => number
): string[] {
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    const trimmed = paragraph.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }

    const words = trimmed.split(/\s+/);
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (measureWidth(candidate) <= maxWidth) {
        currentLine = candidate;
      } else {
        if (currentLine) {
          lines.push(currentLine);
          currentLine = '';
        }
        // Handle extremely long unbroken token by character slicing
        if (measureWidth(word) > maxWidth) {
          let chunk = '';
          for (const ch of word) {
            const nextChunk = chunk + ch;
            if (measureWidth(nextChunk) > maxWidth && chunk) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk = nextChunk;
            }
          }
          currentLine = chunk;
        } else {
          currentLine = word;
        }
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }
  }

  return lines.length > 0 ? lines : [''];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function formatStampDate(dateObj: Date, lang: Language): string {
  return dateObj.toLocaleDateString(
    lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-US',
    {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }
  );
}

function drawHospitalityStamp(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  options: {
    stampLabel: string;
    dateText: string;
    hotelShort: string;
    inkColor: string;
    fontFamily: string;
    lang: Language;
    tiltRadians?: number;
  }
) {
  const tilt = options.tiltRadians ?? -0.14;
  ctx.save?.();
  if (typeof ctx.translate === 'function' && typeof ctx.rotate === 'function') {
    ctx.translate(cx, cy);
    ctx.rotate(tilt);
  } else {
    // Fallback if mock context omits transform methods
    return;
  }

  // Subtle stamp wash fill
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(250, 247, 242, 0.82)';
  ctx.fill();

  // Outer solid ring
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = options.inkColor;
  ctx.stroke();

  // Inner dashed ring
  ctx.beginPath();
  ctx.arc(0, 0, radius - 6, 0, Math.PI * 2);
  ctx.lineWidth = 1.1;
  ctx.setLineDash?.([3.5, 3]);
  ctx.strokeStyle = options.inkColor;
  ctx.stroke();
  ctx.setLineDash?.([]);

  // Center banner lines
  const innerLineHalf = radius - 14;
  ctx.beginPath();
  ctx.moveTo(-innerLineHalf, -11);
  ctx.lineTo(innerLineHalf, -11);
  ctx.moveTo(-innerLineHalf, 12);
  ctx.lineTo(innerLineHalf, 12);
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = options.inkColor;
  ctx.stroke();

  // Top & bottom ornamental diamond dots
  const drawDiamond = (dx: number, dy: number, s: number) => {
    ctx.beginPath();
    ctx.moveTo(dx, dy - s);
    ctx.lineTo(dx + s, dy);
    ctx.lineTo(dx, dy + s);
    ctx.lineTo(dx - s, dy);
    ctx.closePath();
    ctx.fillStyle = options.inkColor;
    ctx.fill();
  };
  drawDiamond(0, -(radius - 13), 2.8);
  drawDiamond(0, radius - 13, 2.8);

  // Stamp texts
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = options.lang === 'ar' ? 'rtl' : 'ltr';
  ctx.fillStyle = options.inkColor;

  ctx.font = `700 ${Math.max(8, Math.round(radius * 0.21))}px ${options.fontFamily}`;
  ctx.fillText(options.stampLabel, 0, -20, radius * 1.45);

  ctx.font = `700 ${Math.max(9, Math.round(radius * 0.22))}px ${options.fontFamily}`;
  ctx.fillText(options.dateText, 0, 1, radius * 1.65);

  ctx.font = `600 ${Math.max(7.5, Math.round(radius * 0.175))}px ${options.fontFamily}`;
  ctx.fillText(options.hotelShort, 0, 21, radius * 1.38);

  ctx.restore?.();
}

function drawCornerOrnaments(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  color: string
) {
  const len = 22;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Top-left
  ctx.beginPath();
  ctx.moveTo(x, y + len);
  ctx.lineTo(x, y);
  ctx.lineTo(x + len, y);
  ctx.stroke();

  // Top-right
  ctx.beginPath();
  ctx.moveTo(x + width - len, y);
  ctx.lineTo(x + width, y);
  ctx.lineTo(x + width, y + len);
  ctx.stroke();

  // Bottom-left
  ctx.beginPath();
  ctx.moveTo(x, y + height - len);
  ctx.lineTo(x, y + height);
  ctx.lineTo(x + len, y + height);
  ctx.stroke();

  // Bottom-right
  ctx.beginPath();
  ctx.moveTo(x + width - len, y + height);
  ctx.lineTo(x + width, y + height);
  ctx.lineTo(x + width, y + height - len);
  ctx.stroke();
}

function drawSteamingCupIcon(
  ctx: CanvasRenderingContext2D,
  icx: number,
  icy: number,
  color: string,
  scaleFactor = 1
) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.8 * scaleFactor;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  drawRoundedRect(
    ctx,
    icx - 6 * scaleFactor,
    icy - 4 * scaleFactor,
    11 * scaleFactor,
    9 * scaleFactor,
    2.5 * scaleFactor
  );
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(
    icx + 5.5 * scaleFactor,
    icy + 0.5 * scaleFactor,
    2.6 * scaleFactor,
    -Math.PI / 2,
    Math.PI / 2
  );
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(icx - 2.8 * scaleFactor, icy - 7.8 * scaleFactor);
  ctx.lineTo(icx - 2.8 * scaleFactor, icy - 6 * scaleFactor);
  ctx.moveTo(icx + 0.8 * scaleFactor, icy - 7.8 * scaleFactor);
  ctx.lineTo(icx + 0.8 * scaleFactor, icy - 6 * scaleFactor);
  ctx.stroke();
}

function loadBadgeHtmlImage(src: string | null | undefined): Promise<HTMLImageElement | null> {
  const trimmed = (src ?? '').trim();
  if (!trimmed || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = trimmed;
  });
}

function getBadgeDimensionsForHeight(
  height: number,
  shape: CardBadgeShape
): { width: number; height: number } {
  if (shape === 'rectangle') {
    return { width: Math.round(height * 1.72), height };
  }
  return { width: height, height };
}

function drawFramedBadgeImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
  shape: CardBadgeShape,
  borderColor: string
) {
  if (typeof ctx.drawImage !== 'function') return;

  const srcW = Math.max(1, img.naturalWidth || img.width || width);
  const srcH = Math.max(1, img.naturalHeight || img.height || height);
  const crop = computeCoverCropRect(srcW, srcH, width, height);

  const traceShapePath = () => {
    if (shape === 'circle') {
      const r = Math.min(width, height) / 2;
      ctx.beginPath();
      ctx.arc(x + width / 2, y + height / 2, r, 0, Math.PI * 2);
      ctx.closePath();
    } else {
      drawRoundedRect(ctx, x, y, width, height, 14);
    }
  };

  ctx.save?.();
  traceShapePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.clip?.();
  ctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, x, y, width, height);
  ctx.restore?.();

  // Crisp subtle outer frame border
  traceShapePath();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = borderColor;
  ctx.stroke();
}

function createStoryCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = STORY_CANVAS_LOGICAL_WIDTH * STORY_CANVAS_SCALE;
  canvas.height = STORY_CANVAS_LOGICAL_HEIGHT * STORY_CANVAS_SCALE;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas context.');
  }
  ctx.scale(STORY_CANVAS_SCALE, STORY_CANVAS_SCALE);
  return { canvas, ctx };
}

function paintStoryBackground(
  ctx: CanvasRenderingContext2D,
  palette: OccasionThemePalette
) {
  const W = STORY_CANVAS_LOGICAL_WIDTH;
  const H = STORY_CANVAS_LOGICAL_HEIGHT;
  if (typeof ctx.createLinearGradient === 'function') {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, palette.outerBgTop);
    grad.addColorStop(1, palette.outerBgBottom);
    ctx.fillStyle = grad;
  } else {
    ctx.fillStyle = palette.outerBgTop;
  }
  ctx.fillRect(0, 0, W, H);
}

export async function renderApprovalCardPng(
  params: ApprovalImageParams
): Promise<Blob> {
  if (typeof document === 'undefined') {
    throw new Error('Canvas rendering requires a browser environment.');
  }

  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const fontFamily =
    params.lang === 'ar'
      ? '"Tajawal", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
      : '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

  const palette = getOccasionPalette(params.cardOccasion);
  const { canvas, ctx } = createStoryCanvas();

  const W = STORY_CANVAS_LOGICAL_WIDTH;
  const H = STORY_CANVAS_LOGICAL_HEIGHT;
  const outerPadX = 24;
  const outerPadY = 28;
  const cardX = outerPadX;
  const cardY = outerPadY;
  const cardW = W - outerPadX * 2; // 492
  const cardH = H - outerPadY * 2; // 904
  const cardPadX = 28;
  const innerW = cardW - cardPadX * 2; // 436
  const innerLeft = cardX + cardPadX;
  const centerX = W / 2;
  const isRtl = params.lang === 'ar';

  paintStoryBackground(ctx, palette);

  // Main luxury card surface (9:16 vertical container)
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = palette.cardBorder;
  ctx.stroke();

  // Subtle inset ornamental corners
  drawCornerOrnaments(ctx, cardX + 14, cardY + 14, cardW - 28, cardH - 28, palette.gold);

  const dateObj = params.approvedAt ?? new Date();
  const stampDateText = formatStampDate(dateObj, params.lang);
  const stampLabel =
    params.labels.stampLabel ?? (params.lang === 'ar' ? 'ختم الضيافة' : 'HOSPITALITY SEAL');

  // Hospitality Stamp restored to the top-left corner aligned with the top emblem
  const topStampRadius = 38;
  drawHospitalityStamp(ctx, cardX + 66, cardY + 62, topStampRadius, {
    stampLabel,
    dateText: stampDateText,
    hotelShort: params.hotelName.trim().slice(0, 18),
    inkColor: palette.stampInk,
    fontFamily,
    lang: params.lang,
    tiltRadians: -0.14,
  });

  let y = cardY + 34;

  // Checkmark emblem badge
  drawRoundedRect(ctx, centerX - 28, y, 56, 56, 16);
  ctx.fillStyle = 'rgba(46, 107, 71, 0.12)';
  ctx.fill();
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = 'rgba(46, 107, 71, 0.28)';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(centerX, y + 28, 15, 0, Math.PI * 2);
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = '#2E6B47';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(centerX - 6.5, y + 28);
  ctx.lineTo(centerX - 1.5, y + 33);
  ctx.lineTo(centerX + 7.5, y + 23);
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#2E6B47';
  ctx.stroke();

  y += 72;

  // Approved title
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = isRtl ? 'rtl' : 'ltr';
  ctx.fillStyle = '#2E6B47';
  ctx.font = `700 15px ${fontFamily}`;
  ctx.fillText(params.labels.approvedTitle, centerX, y, innerW - 36);
  y += 28;

  // Hotel Name
  if (params.hotelName.trim()) {
    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 22px ${fontFamily}`;
    ctx.fillText(params.hotelName.trim(), centerX, y, innerW);
    y += 28;
  }

  // Guest Name
  if (params.guestName.trim()) {
    ctx.fillStyle = palette.textMuted;
    ctx.font = `600 14.5px ${fontFamily}`;
    ctx.fillText(
      `${params.labels.guestLabel}: ${params.guestName.trim()}`,
      centerX,
      y,
      innerW
    );
    y += 26;
  }

  // Optional Occasion Subtitle accent
  if (params.labels.occasionSubtitle && params.cardOccasion && params.cardOccasion !== 'classic') {
    ctx.fillStyle = palette.accent;
    ctx.font = `700 13px ${fontFamily}`;
    ctx.fillText(`✦  ${params.labels.occasionSubtitle}  ✦`, centerX, y, innerW);
    y += 22;
  } else {
    y += 8;
  }

  // KPI Boxes: Assigned Room (+ optional Room Price)
  const kpiHeight = 96;
  const hasPrice = params.guestVisiblePrice !== null;

  if (hasPrice && params.guestVisiblePrice !== null) {
    const gap = 14;
    const boxWidth = (innerW - gap) / 2;
    const roomBoxX = isRtl ? innerLeft + boxWidth + gap : innerLeft;
    const priceBoxX = isRtl ? innerLeft : innerLeft + boxWidth + gap;

    // Room box
    drawRoundedRect(ctx, roomBoxX, y, boxWidth, kpiHeight, 18);
    ctx.fillStyle = 'rgba(46, 107, 71, 0.08)';
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = 'rgba(46, 107, 71, 0.25)';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.fillStyle = palette.textMuted;
    ctx.font = `600 12.5px ${fontFamily}`;
    ctx.fillText(params.labels.approvedRoomLabel, roomBoxX + boxWidth / 2, y + 26, boxWidth - 18);

    ctx.direction = 'ltr';
    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 32px ${fontFamily}`;
    ctx.fillText(params.roomNumber.trim(), roomBoxX + boxWidth / 2, y + 64, boxWidth - 18);

    // Price box
    drawRoundedRect(ctx, priceBoxX, y, boxWidth, kpiHeight, 18);
    ctx.fillStyle = palette.accentSoft;
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = palette.accentBorder;
    ctx.stroke();

    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.fillStyle = palette.textMuted;
    ctx.font = `600 12.5px ${fontFamily}`;
    ctx.fillText(params.labels.approvedPriceLabel, priceBoxX + boxWidth / 2, y + 26, boxWidth - 18);

    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 24px ${fontFamily}`;
    ctx.fillText(
      formatCurrencyPrice(params.guestVisiblePrice, params.lang),
      priceBoxX + boxWidth / 2,
      y + 64,
      boxWidth - 18
    );
  } else {
    const boxWidth = 280;
    const boxX = centerX - boxWidth / 2;
    drawRoundedRect(ctx, boxX, y, boxWidth, kpiHeight, 18);
    ctx.fillStyle = 'rgba(46, 107, 71, 0.08)';
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = 'rgba(46, 107, 71, 0.25)';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.fillStyle = palette.textMuted;
    ctx.font = `600 12.5px ${fontFamily}`;
    ctx.fillText(params.labels.approvedRoomLabel, centerX, y + 26, boxWidth - 20);

    ctx.direction = 'ltr';
    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 34px ${fontFamily}`;
    ctx.fillText(params.roomNumber.trim(), centerX, y + 64, boxWidth - 20);
  }

  y += kpiHeight + 14;

  // Breakfast status banner
  const showBreakfast =
    typeof params.breakfastIncluded === 'boolean' &&
    Boolean(params.labels.approvedBreakfastLabel || params.labels.breakfastIncludedText);

  if (showBreakfast && typeof params.breakfastIncluded === 'boolean') {
    const breakfastIncluded = params.breakfastIncluded;
    const breakfastH = 52;
    drawRoundedRect(ctx, innerLeft, y, innerW, breakfastH, 16);
    ctx.fillStyle = breakfastIncluded ? 'rgba(46, 107, 71, 0.1)' : '#F4EFEA';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = breakfastIncluded
      ? 'rgba(46, 107, 71, 0.32)'
      : 'rgba(44, 44, 44, 0.12)';
    ctx.stroke();

    const breakfastValueText = breakfastIncluded
      ? (params.labels.breakfastIncludedText ??
        (params.lang === 'ar' ? 'شامل وجبة الإفطار' : 'Breakfast Included'))
      : (params.labels.breakfastNotIncludedText ??
        (params.lang === 'ar' ? 'غير شاملة' : 'Not Included'));
    const midY = y + breakfastH / 2;

    if (breakfastIncluded) {
      ctx.font = `700 18px ${fontFamily}`;
      const textWidth = Math.min(ctx.measureText(breakfastValueText).width, innerW - 72);
      const iconBoxSize = 30;
      const gap = 11;
      const totalWidth = iconBoxSize + gap + textWidth;
      const startX = centerX - totalWidth / 2;
      const iconX = isRtl ? startX + textWidth + gap : startX;
      const iconY = midY - iconBoxSize / 2;

      drawRoundedRect(ctx, iconX, iconY, iconBoxSize, iconBoxSize, 8);
      ctx.fillStyle = 'rgba(46, 107, 71, 0.14)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(46, 107, 71, 0.3)';
      ctx.stroke();

      drawSteamingCupIcon(
        ctx,
        iconX + iconBoxSize / 2 - 1,
        iconY + iconBoxSize / 2 + 1,
        '#2E6B47',
        0.95
      );

      ctx.textAlign = isRtl ? 'right' : 'left';
      ctx.textBaseline = 'middle';
      ctx.direction = isRtl ? 'rtl' : 'ltr';
      ctx.fillStyle = '#2E6B47';
      const textX = isRtl ? iconX - gap : iconX + iconBoxSize + gap;
      ctx.fillText(breakfastValueText, textX, midY, innerW - 72);
    } else {
      const notIncludedText = params.labels.approvedBreakfastLabel
        ? `${params.labels.approvedBreakfastLabel}: ${breakfastValueText}`
        : breakfastValueText;
      ctx.font = `700 14.5px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.direction = isRtl ? 'rtl' : 'ltr';
      ctx.fillStyle = palette.textMuted;
      ctx.fillText(notIncludedText, centerX, midY, innerW - 28);
    }

    y += breakfastH + 14;
  }

  // Reserve bottom space for stay rules + optional loyalty strip + footer + centered event/trend image band
  const stayRules = Array.isArray(params.stayRules)
    ? params.stayRules.filter((r) => Boolean(r.text.trim()))
    : [];
  const loyaltyStrip =
    params.loyaltyCard && params.loyaltyCard.code.trim()
      ? params.loyaltyCard
      : null;
  const badgeImg = await loadBadgeHtmlImage(params.cardBadgeImage);
  const footerAreaH = 50;
  const ruleRowH = loyaltyStrip ? 32 : 36;
  const rulesBoxH = stayRules.length > 0 ? 18 + stayRules.length * ruleRowH : 0;
  const footerTopY = cardY + cardH - footerAreaH;
  const rulesTopY =
    stayRules.length > 0 ? footerTopY - rulesBoxH - 12 : footerTopY - 12;
  const loyaltyBoxH = loyaltyStrip ? 74 : 0;
  const loyaltyTopY = loyaltyStrip ? rulesTopY - loyaltyBoxH - 10 : rulesTopY;
  const contentBottomLimitY = loyaltyStrip ? loyaltyTopY : rulesTopY;
  const badgeTargetH = loyaltyStrip ? 70 : 88;
  const minMiddleBandH = badgeImg ? badgeTargetH + 16 : 12;
  const giftNoteText = (params.giftNote ?? '').trim();
  const maxWelcomeBoxH = Math.max(104, contentBottomLimitY - y - minMiddleBandH);

  // Welcome message + optional gift note box
  const welcomePadX = 20;
  const welcomeMaxTextW = innerW - welcomePadX * 2;
  ctx.font = `600 15px ${fontFamily}`;
  const rawWelcomeLines = wrapTextToLines(
    params.welcomeMessage,
    welcomeMaxTextW,
    (candidate) => ctx.measureText(candidate).width
  );
  const maxWelcomeLines = loyaltyStrip
    ? giftNoteText
      ? 2
      : 4
    : giftNoteText
      ? 4
      : 6;
  const welcomeLines = rawWelcomeLines.slice(0, maxWelcomeLines);

  ctx.font = `600 13px ${fontFamily}`;
  const giftLines = giftNoteText
    ? wrapTextToLines(
        giftNoteText,
        welcomeMaxTextW - 12,
        (candidate) => ctx.measureText(candidate).width
      ).slice(0, loyaltyStrip ? 1 : 2)
    : [];

  const welcomeLineH = loyaltyStrip ? 20 : 22;
  const giftSectionH = giftLines.length > 0 ? 30 + giftLines.length * 18 : 0;
  const desiredWelcomeBoxH = Math.max(
    102,
    42 + welcomeLines.length * welcomeLineH + giftSectionH + 12
  );
  const welcomeBoxH = Math.min(maxWelcomeBoxH, desiredWelcomeBoxH);

  drawRoundedRect(ctx, innerLeft, y, innerW, welcomeBoxH, 18);
  ctx.fillStyle = '#F4EFEA';
  ctx.fill();
  ctx.lineWidth = 1.1;
  ctx.strokeStyle = 'rgba(44, 44, 44, 0.1)';
  ctx.stroke();

  const textAnchorX = isRtl ? innerLeft + innerW - welcomePadX : innerLeft + welcomePadX;
  ctx.textAlign = isRtl ? 'right' : 'left';
  ctx.textBaseline = 'middle';
  ctx.direction = isRtl ? 'rtl' : 'ltr';

  ctx.fillStyle = palette.accent;
  ctx.font = `700 13px ${fontFamily}`;
  ctx.fillText(params.labels.approvedWelcomeLabel, textAnchorX, y + 22);

  ctx.fillStyle = palette.textPrimary;
  ctx.font = `600 15px ${fontFamily}`;
  let lineY = y + 48;
  for (const line of welcomeLines) {
    if (line) {
      ctx.fillText(line, textAnchorX, lineY, welcomeMaxTextW);
    }
    lineY += welcomeLineH;
  }

  if (giftLines.length > 0) {
    const giftDividerY = lineY + 3;
    ctx.beginPath();
    ctx.moveTo(innerLeft + welcomePadX, giftDividerY);
    ctx.lineTo(innerLeft + innerW - welcomePadX, giftDividerY);
    ctx.lineWidth = 1;
    ctx.strokeStyle = palette.accentBorder;
    ctx.stroke();

    ctx.fillStyle = palette.accent;
    ctx.font = `700 12px ${fontFamily}`;
    const giftLabel =
      params.labels.giftNoteLabel ??
      (params.lang === 'ar' ? 'إهداء خاص من الاستقبال' : 'Special Dedication from Reception');
    ctx.fillText(`✦ ${giftLabel}`, textAnchorX, giftDividerY + 17, welcomeMaxTextW);

    ctx.fillStyle = palette.textPrimary;
    ctx.font = `600 13px ${fontFamily}`;
    let gy = giftDividerY + 36;
    for (const gLine of giftLines) {
      if (gLine) {
        ctx.fillText(gLine, textAnchorX, gy, welcomeMaxTextW);
      }
      gy += 19;
    }
  }

  // Optional Reception Event/Trend Badge Image centered cleanly between welcome/gift and loyalty/stay guidelines
  if (badgeImg) {
    const welcomeBottomY = y + welcomeBoxH;
    const availableBandH = Math.max(52, contentBottomLimitY - welcomeBottomY);
    const badgeShape = normalizeCardBadgeShape(params.cardBadgeShape) ?? 'square';
    const fittedHeight = Math.min(badgeTargetH, Math.max(44, availableBandH - 10));
    const dims = getBadgeDimensionsForHeight(fittedHeight, badgeShape);
    const badgeX = centerX - dims.width / 2;
    const badgeY = welcomeBottomY + (availableBandH - dims.height) / 2;
    drawFramedBadgeImage(
      ctx,
      badgeImg,
      badgeX,
      badgeY,
      dims.width,
      dims.height,
      badgeShape,
      palette.gold
    );
  }

  // Optional Reception-Only Loyalty Card Strip anchored cleanly above stay guidelines
  if (loyaltyStrip) {
    drawRoundedRect(ctx, innerLeft, loyaltyTopY, innerW, loyaltyBoxH, 16);
    ctx.fillStyle = 'rgba(46, 107, 71, 0.09)';
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = 'rgba(46, 107, 71, 0.38)';
    ctx.stroke();

    const loyaltyPadX = 16;
    const loyaltyRightX = innerLeft + innerW - loyaltyPadX;
    const loyaltyLeftX = innerLeft + loyaltyPadX;

    // Top row: Loyalty title + Code pill
    ctx.textBaseline = 'middle';
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.fillStyle = '#2E6B47';
    ctx.font = `700 13.5px ${fontFamily}`;
    ctx.fillText(
      `★ ${loyaltyStrip.title}`,
      isRtl ? loyaltyRightX : loyaltyLeftX,
      loyaltyTopY + 20,
      innerW - 148
    );

    const codePillW = 114;
    const codePillH = 24;
    const codePillX = isRtl ? loyaltyLeftX : loyaltyRightX - codePillW;
    const codePillY = loyaltyTopY + 8;
    drawRoundedRect(ctx, codePillX, codePillY, codePillW, codePillH, 8);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(46, 107, 71, 0.35)';
    ctx.stroke();

    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#2E6B47';
    ctx.font = `700 13px monospace`;
    ctx.fillText(loyaltyStrip.code, codePillX + codePillW / 2, codePillY + codePillH / 2 + 0.5, codePillW - 10);

    // Middle row: Max next stay price cap
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.textAlign = 'center';
    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 12.5px ${fontFamily}`;
    ctx.fillText(loyaltyStrip.capLine, centerX, loyaltyTopY + 44, innerW - 24);

    // Bottom row: Rules summary (3 uses · Open validity · Reception only)
    ctx.fillStyle = palette.textMuted;
    ctx.font = `600 11px ${fontFamily}`;
    ctx.fillText(loyaltyStrip.rulesLine, centerX, loyaltyTopY + 62, innerW - 24);
  }

  // Place stay guidelines anchored cleanly above footer
  if (stayRules.length > 0) {
    drawRoundedRect(ctx, innerLeft, rulesTopY, innerW, rulesBoxH, 18);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = 'rgba(44, 44, 44, 0.1)';
    ctx.stroke();

    const iconBoxSize = 26;
    const iconBoxX = isRtl
      ? innerLeft + innerW - 16 - iconBoxSize
      : innerLeft + 16;
    const ruleTextX = isRtl ? iconBoxX - 11 : iconBoxX + iconBoxSize + 11;
    const ruleMaxTextW = innerW - 32 - iconBoxSize - 14;

    let rowY = rulesTopY + 11;
    for (const rule of stayRules) {
      const boxTop = rowY + (ruleRowH - iconBoxSize) / 2;
      const cx = iconBoxX + iconBoxSize / 2;
      const cy = boxTop + iconBoxSize / 2;

      const rulePalette =
        rule.icon === 'no_smoking'
          ? { bg: 'rgba(158, 59, 51, 0.1)', stroke: '#9E3B33', border: 'rgba(158, 59, 51, 0.25)' }
          : rule.icon === 'exit'
            ? { bg: 'rgba(46, 107, 71, 0.1)', stroke: '#2E6B47', border: 'rgba(46, 107, 71, 0.25)' }
            : { bg: 'rgba(232, 165, 136, 0.2)', stroke: '#8C5338', border: 'rgba(140, 83, 56, 0.25)' };

      drawRoundedRect(ctx, iconBoxX, boxTop, iconBoxSize, iconBoxSize, 7);
      ctx.fillStyle = rulePalette.bg;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = rulePalette.border;
      ctx.stroke();

      ctx.strokeStyle = rulePalette.stroke;
      ctx.fillStyle = rulePalette.stroke;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (rule.icon === 'lock') {
        ctx.beginPath();
        ctx.arc(cx, cy - 2.5, 3.6, Math.PI, 0);
        ctx.stroke();
        drawRoundedRect(ctx, cx - 5.5, cy - 1, 11, 7.5, 2);
        ctx.stroke();
      } else if (rule.icon === 'no_smoking') {
        ctx.beginPath();
        ctx.arc(cx, cy, 6.6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - 4.2, cy + 1.2);
        ctx.lineTo(cx + 3.6, cy + 1.2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - 4.5, cy - 4.5);
        ctx.lineTo(cx + 4.5, cy + 4.5);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(cx - 1, cy - 5.5);
        ctx.lineTo(cx - 5.2, cy - 5.5);
        ctx.lineTo(cx - 5.2, cy + 5.5);
        ctx.lineTo(cx - 1, cy + 5.5);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - 1.5, cy);
        ctx.lineTo(cx + 5.6, cy);
        ctx.moveTo(cx + 2.8, cy - 2.8);
        ctx.lineTo(cx + 5.6, cy);
        ctx.lineTo(cx + 2.8, cy + 2.8);
        ctx.stroke();
      }

      ctx.textAlign = isRtl ? 'right' : 'left';
      ctx.textBaseline = 'middle';
      ctx.direction = isRtl ? 'rtl' : 'ltr';
      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 13.5px ${fontFamily}`;
      ctx.fillText(rule.text, ruleTextX, cy, ruleMaxTextW);

      rowY += ruleRowH;
    }
  }

  // Footer hairline divider & metadata
  ctx.beginPath();
  ctx.moveTo(innerLeft, footerTopY);
  ctx.lineTo(innerLeft + innerW, footerTopY);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(44, 44, 44, 0.1)';
  ctx.stroke();

  const formattedDate = dateObj.toLocaleString(
    params.lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-US',
    {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }
  );
  const shortCode = params.sessionId.slice(0, 8).toUpperCase();

  ctx.fillStyle = palette.textMuted;
  ctx.font = `500 12px ${fontFamily}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = isRtl ? 'right' : 'left';
  ctx.direction = isRtl ? 'rtl' : 'ltr';
  ctx.fillText(formattedDate, isRtl ? innerLeft + innerW : innerLeft, footerTopY + 26);

  ctx.textAlign = isRtl ? 'left' : 'right';
  ctx.fillText(
    `${params.labels.sessionLabel}: ${shortCode}`,
    isRtl ? innerLeft : innerLeft + innerW,
    footerTopY + 26
  );

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to generate PNG image.'));
      },
      'image/png',
      1
    );
  });
}

/**
 * Renders a share-ready 9:16 (1080x1920) luxury hospitality keepsake postcard
 * designed for Snapchat & Instagram Stories.
 * Privacy-first: omits room number, room price, session code, and operational rules.
 */
export async function renderKeepsakePostcardPng(
  params: KeepsakePostcardParams
): Promise<Blob> {
  if (typeof document === 'undefined') {
    throw new Error('Canvas rendering requires a browser environment.');
  }

  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const fontFamily =
    params.lang === 'ar'
      ? '"Tajawal", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
      : '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

  const palette = getOccasionPalette(params.cardOccasion);
  const { canvas, ctx } = createStoryCanvas();

  const W = STORY_CANVAS_LOGICAL_WIDTH;
  const H = STORY_CANVAS_LOGICAL_HEIGHT;
  const centerX = W / 2;
  const isRtl = params.lang === 'ar';

  paintStoryBackground(ctx, palette);

  // Subtle decorative atmospheric glow circle behind header
  ctx.beginPath();
  ctx.arc(centerX, 235, 195, 0, Math.PI * 2);
  ctx.fillStyle = palette.accentSoft;
  ctx.fill();

  // Outer postcard sheet
  const cardX = 28;
  const cardY = 38;
  const cardW = W - 56; // 484
  const cardH = H - 76; // 884
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 30);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = palette.cardBorder;
  ctx.stroke();

  // Inner ornamental hairline frame
  drawRoundedRect(ctx, cardX + 14, cardY + 14, cardW - 28, cardH - 28, 22);
  ctx.lineWidth = 1;
  ctx.strokeStyle = palette.accentBorder;
  ctx.stroke();

  // Corner filigree brackets
  drawCornerOrnaments(ctx, cardX + 26, cardY + 26, cardW - 52, cardH - 52, palette.gold);

  // Top occasion ribbon text
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = isRtl ? 'rtl' : 'ltr';

  let y = cardY + 72;
  ctx.fillStyle = palette.accent;
  ctx.font = `700 14.5px ${fontFamily}`;
  ctx.fillText(`✦   ${params.labels.occasionSubtitle}   ✦`, centerX, y, cardW - 84);

  // Decorative divider
  y += 28;
  ctx.beginPath();
  ctx.moveTo(centerX - 68, y);
  ctx.lineTo(centerX + 68, y);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = palette.gold;
  ctx.stroke();

  // Hotel display name
  y += 42;
  ctx.fillStyle = palette.textPrimary;
  ctx.font = `700 30px ${fontFamily}`;
  ctx.fillText(params.hotelName.trim(), centerX, y, cardW - 76);

  // Authentic Circular Hospitality Stamp (top-left when an event image is featured, centered otherwise)
  const dateObj = params.approvedAt ?? new Date();
  const stampDateText = formatStampDate(dateObj, params.lang);
  const badgeImg = await loadBadgeHtmlImage(params.cardBadgeImage);
  y += 112;
  if (badgeImg) {
    drawHospitalityStamp(ctx, cardX + 74, cardY + 86, 40, {
      stampLabel: params.labels.stampLabel,
      dateText: stampDateText,
      hotelShort: params.hotelName.trim().slice(0, 18),
      inkColor: palette.stampInk,
      fontFamily,
      lang: params.lang,
      tiltRadians: -0.14,
    });

    const badgeShape = normalizeCardBadgeShape(params.cardBadgeShape) ?? 'square';
    const dims = getBadgeDimensionsForHeight(badgeShape === 'rectangle' ? 102 : 118, badgeShape);
    const badgeX = centerX - dims.width / 2;
    const badgeY = y - dims.height / 2;

    drawFramedBadgeImage(
      ctx,
      badgeImg,
      badgeX,
      badgeY,
      dims.width,
      dims.height,
      badgeShape,
      palette.gold
    );
  } else {
    drawHospitalityStamp(ctx, centerX, y, 64, {
      stampLabel: params.labels.stampLabel,
      dateText: stampDateText,
      hotelShort: params.hotelName.trim().slice(0, 18),
      inkColor: palette.stampInk,
      fontFamily,
      lang: params.lang,
      tiltRadians: isRtl ? -0.1 : 0.1,
    });
  }

  // Honored Guest Name block
  y += 108;
  ctx.fillStyle = palette.textMuted;
  ctx.font = `600 15px ${fontFamily}`;
  ctx.fillText(params.labels.guestTitle, centerX, y, cardW - 80);

  y += 38;
  ctx.fillStyle = palette.textPrimary;
  ctx.font = `700 26px ${fontFamily}`;
  ctx.fillText(params.guestName.trim(), centerX, y, cardW - 76);

  // Small ornamental diamond divider
  y += 30;
  ctx.beginPath();
  ctx.moveTo(centerX - 44, y);
  ctx.lineTo(centerX - 8, y);
  ctx.moveTo(centerX + 8, y);
  ctx.lineTo(centerX + 44, y);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = palette.gold;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(centerX, y - 4);
  ctx.lineTo(centerX + 4, y);
  ctx.lineTo(centerX, y + 4);
  ctx.lineTo(centerX - 4, y);
  ctx.closePath();
  ctx.fillStyle = palette.gold;
  ctx.fill();

  // Personal Gift Dedication / Welcome Message Frame
  const giftText = (params.giftNote ?? '').trim();
  const primaryQuoteText = giftText || params.welcomeMessage.trim();
  const secondaryWelcomeText = giftText ? params.welcomeMessage.trim() : '';

  const quoteBoxX = cardX + 34;
  const quoteBoxW = cardW - 68; // 416
  const quoteTextMaxW = quoteBoxW - 44;

  ctx.font = `700 18.5px ${fontFamily}`;
  const quoteLines = wrapTextToLines(
    primaryQuoteText,
    quoteTextMaxW,
    (candidate) => ctx.measureText(candidate).width
  ).slice(0, 6);

  ctx.font = `500 14.5px ${fontFamily}`;
  const subLines = secondaryWelcomeText
    ? wrapTextToLines(
        secondaryWelcomeText,
        quoteTextMaxW,
        (candidate) => ctx.measureText(candidate).width
      ).slice(0, 4)
    : [];

  const quoteBoxTop = y + 28;
  const quoteLineH = 30;
  const subLineH = 23;
  const quoteBoxH = Math.min(
    290,
    Math.max(
      148,
      (giftText ? 46 : 30) +
        quoteLines.length * quoteLineH +
        (subLines.length > 0 ? 18 + subLines.length * subLineH : 0) +
        24
    )
  );

  drawRoundedRect(ctx, quoteBoxX, quoteBoxTop, quoteBoxW, quoteBoxH, 22);
  ctx.fillStyle = palette.accentSoft;
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = palette.accentBorder;
  ctx.stroke();

  let qy = quoteBoxTop + 26;
  if (giftText) {
    ctx.fillStyle = palette.accent;
    ctx.font = `700 13px ${fontFamily}`;
    ctx.fillText(`✦  ${params.labels.giftNoteLabel}  ✦`, centerX, qy, quoteTextMaxW);
    qy += 30;
  } else {
    qy += 10;
  }

  ctx.fillStyle = palette.textPrimary;
  ctx.font = `700 18.5px ${fontFamily}`;
  for (const line of quoteLines) {
    if (line) {
      ctx.fillText(line, centerX, qy, quoteTextMaxW);
    }
    qy += quoteLineH;
  }

  if (subLines.length > 0) {
    qy += 8;
    ctx.fillStyle = palette.textMuted;
    ctx.font = `500 14.5px ${fontFamily}`;
    for (const sLine of subLines) {
      if (sLine) {
        ctx.fillText(sLine, centerX, qy, quoteTextMaxW);
      }
      qy += subLineH;
    }
  }

  // Bottom warm hospitality emblem & keepsake closing line
  const footerCenterY = cardY + cardH - 94;
  drawSteamingCupIcon(ctx, centerX, footerCenterY - 24, palette.accent, 1.25);

  ctx.fillStyle = palette.accent;
  ctx.font = `700 15px ${fontFamily}`;
  ctx.fillText(params.labels.footerLine, centerX, footerCenterY + 18, cardW - 80);

  ctx.fillStyle = palette.textMuted;
  ctx.font = `600 12.5px ${fontFamily}`;
  ctx.fillText(`${params.hotelName.trim()}  •  ${stampDateText}`, centerX, footerCenterY + 46, cardW - 80);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to generate keepsake PNG image.'));
      },
      'image/png',
      1
    );
  });
}

function triggerDirectDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function shareOrDownloadPng(
  blob: Blob,
  filename: string,
  shareTitle: string
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const isMobileBrowser =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  if (
    isMobileBrowser &&
    typeof File !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function'
  ) {
    const file = new File([blob], filename, { type: 'image/png' });
    const canShareFiles =
      typeof navigator.canShare === 'function'
        ? navigator.canShare({ files: [file] })
        : false;

    if (canShareFiles) {
      try {
        await navigator.share({
          files: [file],
          title: shareTitle,
        });
        return 'shared';
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return 'cancelled';
        }
        // Fallback to direct download if share fails for non-cancellation reasons
      }
    }
  }

  triggerDirectDownload(blob, filename);
  return 'downloaded';
}

export async function saveApprovalImageToDevice(
  params: ApprovalImageParams
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await renderApprovalCardPng(params);
  const filename = buildApprovalImageFilename(params.roomNumber, params.sessionId);
  return shareOrDownloadPng(blob, filename, params.labels.approvedTitle);
}

export async function saveKeepsakePostcardToDevice(
  params: KeepsakePostcardParams
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = await renderKeepsakePostcardPng(params);
  const filename = buildKeepsakeImageFilename(params.sessionId);
  return shareOrDownloadPng(blob, filename, params.labels.title);
}
