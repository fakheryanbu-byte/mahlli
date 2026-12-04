import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  buildHotelRestUrl,
  fetchHotelByIdFast,
  parseFirestoreRestHotelDocument,
} from '../src/services/hotelFastFetch';

describe('hotelFastFetch', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (typeof window !== 'undefined') {
      window.__MAHLI_HOTEL_PREFETCH__ = undefined;
    }
  });

  it('builds a valid Firestore REST URL for the target hotel document', () => {
    const url = buildHotelRestUrl('hotel_abc_123');
    expect(url).toContain('https://firestore.googleapis.com/v1/projects/');
    expect(url).toContain('/documents/hotels/hotel_abc_123');
  });

  it('parses Firestore REST document fields into a HotelRecord accurately', () => {
    const parsed = parseFirestoreRestHotelDocument('hotel_demo', {
      fields: {
        id: { stringValue: 'hotel_demo' },
        name: { stringValue: 'فندق الماسة' },
        ownerUid: { stringValue: 'uid_1' },
        status: { stringValue: 'approved' },
        isActive: { booleanValue: true },
        expiresAt: { timestampValue: '2027-01-01T00:00:00Z' },
        termsText: { stringValue: 'شروط الفندق' },
        welcomeTemplate: { stringValue: 'مرحباً بك' },
        cardBadgeShape: { stringValue: 'circle' },
      },
    });

    expect(parsed).not.toBeNull();
    expect(parsed?.id).toBe('hotel_demo');
    expect(parsed?.name).toBe('فندق الماسة');
    expect(parsed?.status).toBe('approved');
    expect(parsed?.isActive).toBe(true);
    expect(parsed?.expiresAt?.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(parsed?.cardBadgeShape).toBe('circle');
  });

  it('returns not_found cleanly on 404 responses', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      status: 404,
      ok: false,
    }) as unknown as typeof fetch;

    const result = await fetchHotelByIdFast('missing_hotel');
    expect(result.outcome).toBe('not_found');
    expect(result.hotel).toBeNull();
  });

  it('returns error outcome on network failure so caller can fall back to SDK', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('offline')) as unknown as typeof fetch;

    const result = await fetchHotelByIdFast('hotel_offline');
    expect(result.outcome).toBe('error');
    expect(result.hotel).toBeNull();
  });
});
