import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildApprovalImageFilename,
  buildKeepsakeImageFilename,
  renderApprovalCardPng,
  renderKeepsakePostcardPng,
  saveApprovalImageToDevice,
  saveKeepsakePostcardToDevice,
  STORY_CANVAS_LOGICAL_HEIGHT,
  STORY_CANVAS_LOGICAL_WIDTH,
  STORY_CANVAS_SCALE,
  wrapTextToLines,
  type ApprovalImageParams,
  type KeepsakePostcardParams,
} from '../src/utils/approvalImage';

function createSampleParams(overrides: Partial<ApprovalImageParams> = {}): ApprovalImageParams {
  return {
    hotelName: 'فندق لؤلؤة البحر',
    guestName: 'أحمد محمد العتيبي',
    roomNumber: '204',
    welcomeMessage: 'مرحباً بك في الفندق، نتمنى لك إقامة سعيدة.',
    guestVisiblePrice: 450,
    sessionId: '40e211b7-1f09-4c45-8452-aff8d308452b',
    approvedAt: new Date('2026-11-16T15:30:00Z'),
    lang: 'ar',
    labels: {
      approvedTitle: 'تمت الموافقة وتأكيد تسجيل الدخول',
      approvedRoomLabel: 'رقم الغرفة المخصص لك',
      approvedPriceLabel: 'سعر الغرفة',
      approvedWelcomeLabel: 'رسالة الترحيب من الفندق',
      guestLabel: 'اسم النزيل',
      sessionLabel: 'رقم الطلب',
      stampLabel: 'ختم الضيافة',
    },
    ...overrides,
  };
}

function createSampleKeepsakeParams(
  overrides: Partial<KeepsakePostcardParams> = {}
): KeepsakePostcardParams {
  return {
    hotelName: 'فندق لؤلؤة البحر',
    guestName: 'أحمد محمد العتيبي',
    welcomeMessage: 'مرحباً بك في فندق لؤلؤة البحر، نتمنى لك إقامة سعيدة.',
    cardOccasion: 'honeymoon',
    giftNote: 'أجمل التهاني بمناسبتكم السعيدة، تشرّفنا باستضافتكم.',
    sessionId: '40e211b7-1f09-4c45-8452-aff8d308452b',
    approvedAt: new Date('2026-11-16T15:30:00Z'),
    lang: 'ar',
    labels: {
      title: 'فندق لؤلؤة البحر — ليلة استثنائية ومناسبة خاصة',
      stampLabel: 'ختم الضيافة',
      guestTitle: 'ضيفنا الكريم',
      occasionSubtitle: 'ليلة استثنائية ومناسبة خاصة',
      giftNoteLabel: 'إهداء خاص من الاستقبال',
      footerLine: 'سعدنا باستضافتك — لتبقَ هذه الإقامة ذكرى جميلة',
    },
    ...overrides,
  };
}

function setupMockDomForCanvas() {
  const drawnTexts: string[] = [];
  const clickedAnchors: Array<{ href: string; download: string }> = [];
  const revokedUrls: string[] = [];
  const createdCanvases: Array<{ width: number; height: number }> = [];

  const mockCtx = {
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    direction: 'inherit',
    scale: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    setLineDash: vi.fn(),
    createLinearGradient: vi.fn(() => ({
      addColorStop: vi.fn(),
    })),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    measureText: vi.fn((s: string) => ({ width: s.length * 10 })),
    fillText: vi.fn((text: string) => {
      drawnTexts.push(text);
    }),
  };

  const mockBlob = new Blob(['png-bytes'], { type: 'image/png' });

  const createElement = vi.fn((tag: string) => {
    if (tag === 'canvas') {
      const canvasObj = {
        width: 0,
        height: 0,
        getContext: vi.fn(() => mockCtx),
        toBlob: vi.fn((cb: (b: Blob | null) => void) => cb(mockBlob)),
      };
      createdCanvases.push(canvasObj);
      return canvasObj;
    }
    if (tag === 'a') {
      const anchor = {
        href: '',
        download: '',
        click: vi.fn(() => {
          clickedAnchors.push({ href: anchor.href, download: anchor.download });
        }),
      };
      return anchor;
    }
    return {};
  });

  const appendChild = vi.fn();
  const removeChild = vi.fn();

  vi.stubGlobal('document', {
    fonts: { ready: Promise.resolve() },
    createElement,
    body: { appendChild, removeChild },
  });

  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-approval-url');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url: string) => {
    revokedUrls.push(url);
  });

  return { drawnTexts, clickedAnchors, revokedUrls, createdCanvases, mockBlob };
}

describe('approvalImage helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('builds clean PNG filenames for both check-in card and keepsake postcard', () => {
    expect(
      buildApprovalImageFilename('204', '40e211b7-1f09-4c45-8452-aff8d308452b')
    ).toBe('checkin-approval-room-204-40e211b7.png');

    expect(buildApprovalImageFilename('A / 12', 'sess_123456789')).toBe(
      'checkin-approval-room-A-12-sess_123.png'
    );

    expect(buildApprovalImageFilename('٢٠٤', 'abcd1234')).toBe(
      'checkin-approval-room-204-abcd1234.png'
    );

    expect(buildApprovalImageFilename('', '')).toBe('checkin-approval.png');

    expect(buildKeepsakeImageFilename('40e211b7-1f09-4c45-8452-aff8d308452b')).toBe(
      'keepsake-memory-40e211b7.png'
    );
    expect(buildKeepsakeImageFilename('')).toBe('keepsake-memory.png');
  });

  it('wraps long multi-paragraph text and unbroken tokens within maxWidth', () => {
    const measure = (s: string) => s.length * 10;
    const lines = wrapTextToLines(
      'مرحباً بك في الفندق\r\n\r\nنتمنى لك إقامة سعيدة ومريحة معنا طوال فترة زيارتك',
      180,
      measure
    );

    expect(lines.length).toBeGreaterThanOrEqual(4);
    expect(lines).toContain('');
    for (const line of lines) {
      expect(measure(line)).toBeLessThanOrEqual(180);
    }

    const tokenLines = wrapTextToLines('ABCDEFGHIJKLMNOPQRSTUVWXYZ', 80, measure);
    expect(tokenLines).toEqual(['ABCDEFGH', 'IJKLMNOP', 'QRSTUVWX', 'YZ']);
  });

  it('renders 9:16 PNG check-in card containing room number, hotel name, guest name, price, stamp, and welcome message', async () => {
    const { drawnTexts, createdCanvases, mockBlob } = setupMockDomForCanvas();

    const blob = await renderApprovalCardPng(createSampleParams());
    expect(blob).toBe(mockBlob);
    expect(blob.type).toBe('image/png');
    expect(createdCanvases[0].width).toBe(STORY_CANVAS_LOGICAL_WIDTH * STORY_CANVAS_SCALE);
    expect(createdCanvases[0].height).toBe(STORY_CANVAS_LOGICAL_HEIGHT * STORY_CANVAS_SCALE);
    expect(createdCanvases[0].width * 16).toBe(createdCanvases[0].height * 9);
    expect(drawnTexts).toContain('204');
    expect(drawnTexts).toContain('فندق لؤلؤة البحر');
    expect(drawnTexts).toContain('ختم الضيافة');
    expect(drawnTexts.some((t) => t.includes('أحمد محمد العتيبي'))).toBe(true);
    expect(drawnTexts.some((t) => t.includes('450'))).toBe(true);
    expect(drawnTexts.some((t) => t.includes('مرحباً بك'))).toBe(true);
  });

  it('renders breakfast status banner on PNG approval card without redundant prefix when included', async () => {
    const { drawnTexts } = setupMockDomForCanvas();

    await renderApprovalCardPng(
      createSampleParams({
        breakfastIncluded: true,
        labels: {
          approvedTitle: 'تمت الموافقة وتأكيد تسجيل الدخول',
          approvedRoomLabel: 'رقم الغرفة المخصص لك',
          approvedPriceLabel: 'سعر الغرفة',
          approvedBreakfastLabel: 'وجبة الإفطار',
          breakfastIncludedText: 'شامل وجبة الإفطار',
          breakfastNotIncludedText: 'غير شاملة',
          approvedWelcomeLabel: 'رسالة الترحيب من الفندق',
          guestLabel: 'اسم النزيل',
          sessionLabel: 'رقم الطلب',
        },
      })
    );

    expect(drawnTexts).toContain('شامل وجبة الإفطار');
    expect(drawnTexts).not.toContain('وجبة الإفطار: شامل وجبة الإفطار');
  });

  it('renders stay guidelines (manual lock, no smoking, 12:00 PM check-out) on PNG check-in card', async () => {
    const { drawnTexts } = setupMockDomForCanvas();

    await renderApprovalCardPng(
      createSampleParams({
        stayRules: [
          { icon: 'lock', text: 'استخدم القفل اليدوي أثناء بقائك في الوحدة' },
          { icon: 'no_smoking', text: 'يمنع التدخين داخل الوحدة وجميع مرافق الفندق' },
          { icon: 'exit', text: 'الخروج في تمام الساعة 12:00 ظهراً' },
        ],
      })
    );

    expect(drawnTexts).toContain('استخدم القفل اليدوي أثناء بقائك في الوحدة');
    expect(drawnTexts).toContain('يمنع التدخين داخل الوحدة وجميع مرافق الفندق');
    expect(drawnTexts).toContain('الخروج في تمام الساعة 12:00 ظهراً');
  });

  it('renders 9:16 shareable keepsake postcard with hospitality stamp & gift note while omitting private room/price details', async () => {
    const { drawnTexts, createdCanvases, mockBlob } = setupMockDomForCanvas();

    const blob = await renderKeepsakePostcardPng(createSampleKeepsakeParams());
    expect(blob).toBe(mockBlob);
    expect(createdCanvases[0].width).toBe(1080);
    expect(createdCanvases[0].height).toBe(1920);
    expect(createdCanvases[0].width * 16).toBe(createdCanvases[0].height * 9);

    expect(drawnTexts).toContain('فندق لؤلؤة البحر');
    expect(drawnTexts).toContain('أحمد محمد العتيبي');
    expect(drawnTexts).toContain('ختم الضيافة');
    expect(drawnTexts.some((t) => t.includes('أجمل التهاني'))).toBe(true);
    expect(drawnTexts.some((t) => t.includes('ليلة استثنائية'))).toBe(true);
    // Privacy check: no session code, room price, or room number leaked onto social postcard
    expect(drawnTexts.some((t) => t.includes('40E211B7'))).toBe(false);
    expect(drawnTexts.some((t) => t.includes('450'))).toBe(false);
  });

  it('triggers direct PNG download on desktop browsers for both check-in and keepsake cards', async () => {
    const { clickedAnchors } = setupMockDomForCanvas();
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    });

    const result = await saveApprovalImageToDevice(createSampleParams());
    expect(result).toBe('downloaded');
    expect(clickedAnchors[0]).toEqual({
      href: 'blob:mock-approval-url',
      download: 'checkin-approval-room-204-40e211b7.png',
    });

    const keepsakeResult = await saveKeepsakePostcardToDevice(createSampleKeepsakeParams());
    expect(keepsakeResult).toBe('downloaded');
    expect(clickedAnchors[1]).toEqual({
      href: 'blob:mock-approval-url',
      download: 'keepsake-memory-40e211b7.png',
    });
  });

  it('uses Web Share API on mobile when supported and handles user cancellation gracefully', async () => {
    const { clickedAnchors } = setupMockDomForCanvas();
    const shareMock = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
      canShare: vi.fn(() => true),
      share: shareMock,
    });

    const sharedResult = await saveApprovalImageToDevice(createSampleParams());
    expect(sharedResult).toBe('shared');
    expect(shareMock).toHaveBeenCalledTimes(1);
    expect(clickedAnchors).toHaveLength(0);

    const abortErr = new Error('User cancelled');
    abortErr.name = 'AbortError';
    shareMock.mockRejectedValueOnce(abortErr);

    const cancelledResult = await saveApprovalImageToDevice(createSampleParams());
    expect(cancelledResult).toBe('cancelled');
    expect(clickedAnchors).toHaveLength(0);
  });
});
