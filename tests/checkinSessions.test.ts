import { beforeEach, describe, expect, it, vi } from 'vitest';

const updateDocMock = vi.fn();
const docMock = vi.fn((_db: unknown, col: string, id: string) => ({ col, id }));
const serverTimestampMock = vi.fn(() => ({ __serverTimestamp: true }));
const onSnapshotMock = vi.fn();
const setDocMock = vi.fn();
const getDocMock = vi.fn();
const getDocFromServerMock = vi.fn();
const txGetMock = vi.fn();
const txSetMock = vi.fn();
const txUpdateMock = vi.fn();
const runTransactionMock = vi.fn(async (_db: unknown, fn: (tx: unknown) => Promise<unknown>) =>
  fn({
    get: txGetMock,
    set: txSetMock,
    update: txUpdateMock,
  })
);

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: (...args: unknown[]) => docMock(args[0], String(args[1]), String(args[2])),
  getDoc: (...args: unknown[]) => getDocMock(...args),
  getDocFromServer: (...args: unknown[]) => getDocFromServerMock(...args),
  onSnapshot: (...args: unknown[]) => onSnapshotMock(...args),
  query: vi.fn(),
  runTransaction: (...args: unknown[]) =>
    runTransactionMock(args[0], args[1] as (tx: unknown) => Promise<unknown>),
  serverTimestamp: () => serverTimestampMock(),
  setDoc: (...args: unknown[]) => setDocMock(...args),
  Timestamp: class MockTimestamp {
    private d: Date;
    constructor(d: Date) {
      this.d = d;
    }
    toDate() {
      return this.d;
    }
  },
  updateDoc: (...args: unknown[]) => updateDocMock(...args),
  where: vi.fn(),
}));

vi.mock('../src/lib/firebase', () => ({
  db: { __mockDb: true },
  OperationType: {
    CREATE: 'create',
    UPDATE: 'update',
    DELETE: 'delete',
    LIST: 'list',
    GET: 'get',
    WRITE: 'write',
  },
  handleFirestoreError: vi.fn((err: unknown) => {
    throw err instanceof Error ? err : new Error(String(err));
  }),
}));

import {
  approveCheckinSession,
  cancelCheckinSession,
  getCheckinSessionFromServer,
  mergeCheckinSessionState,
  subscribeToCheckinSession,
  updateApprovedWelcomeMessage,
} from '../src/services/checkinSessions';
import type { CheckinSessionRecord } from '../src/types/guest';

describe('checkinSessions service', () => {
  beforeEach(() => {
    updateDocMock.mockReset();
    onSnapshotMock.mockReset();
    getDocMock.mockReset();
    getDocFromServerMock.mockReset();
    txGetMock.mockReset();
    txSetMock.mockReset();
    txUpdateMock.mockReset();
    runTransactionMock.mockClear();
    docMock.mockClear();
    serverTimestampMock.mockClear();
  });

  it('sends exact approval fields and does NOT issue a loyalty card for Booking.com bookings', async () => {
    txGetMock.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        hotelId: 'hotel_1',
        hotelName: 'فندق لؤلؤة البحر',
        hotelOwnerUid: 'owner_1',
        guestName: 'أحمد العتيبي',
        passportData: { bookingSource: 'booking_com' },
      }),
    });

    await approveCheckinSession(
      '5b141655-f85e-49c4-94a6-3c45024fd167',
      ' 98 ',
      ' مرحباً بك ',
      200,
      80
    );

    expect(runTransactionMock).toHaveBeenCalledTimes(1);
    expect(txSetMock).not.toHaveBeenCalled();
    expect(txUpdateMock).toHaveBeenCalledTimes(1);
    const [ref, payload] = txUpdateMock.mock.calls[0];
    expect(ref).toEqual({
      col: 'checkin_sessions',
      id: '5b141655-f85e-49c4-94a6-3c45024fd167',
    });
    expect(payload).toEqual({
      roomNumber: '98',
      welcomeMessage: 'مرحباً بك',
      roomPrice: 200,
      discountedPrice: 80,
      discountPercent: 60,
      breakfastIncluded: false,
      cardOccasion: 'classic',
      giftNote: null,
      issuedLoyaltyCode: null,
      issuedLoyaltyMaxUses: null,
      appliedLoyaltyUseNumber: null,
      status: 'approved',
      approvedAt: { __serverTimestamp: true },
    });
  });

  it('issues a 3-use loyalty card and persists breakfast/occasion/giftNote on reception bookings', async () => {
    txGetMock
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          hotelId: 'hotel_1',
          hotelName: 'فندق لؤلؤة البحر',
          hotelOwnerUid: 'owner_1',
          guestName: 'خالد السبيعي',
          passportData: { bookingSource: 'reception' },
        }),
      })
      .mockResolvedValueOnce({
        exists: () => false,
      });

    await approveCheckinSession(
      '5b141655-f85e-49c4-94a6-3c45024fd167',
      '204',
      'أهلاً بك',
      500,
      400,
      true,
      'family',
      ' إقامة عائلية سعيدة '
    );

    expect(txSetMock).toHaveBeenCalledTimes(1);
    const [cardRef, cardPayload] = txSetMock.mock.calls[0];
    expect(cardRef.col).toBe('loyalty_cards');
    expect(cardPayload).toMatchObject({
      hotelId: 'hotel_1',
      hotelName: 'فندق لؤلؤة البحر',
      ownerUid: 'owner_1',
      sourceSessionId: '5b141655-f85e-49c4-94a6-3c45024fd167',
      issuerGuestName: 'خالد السبيعي',
      referencePrice: 400,
      discountPercent: 10,
      maxUses: 3,
      usedCount: 0,
      isActive: true,
    });

    expect(txUpdateMock).toHaveBeenCalledTimes(1);
    const [, payload] = txUpdateMock.mock.calls[0];
    expect(payload.breakfastIncluded).toBe(true);
    expect(payload.discountPercent).toBe(20);
    expect(payload.cardOccasion).toBe('family');
    expect(payload.giftNote).toBe('إقامة عائلية سعيدة');
    expect(payload.issuedLoyaltyCode).toBe(cardRef.id);
    expect(payload.issuedLoyaltyMaxUses).toBe(3);
  });

  it('atomically increments loyalty usedCount on the same card without issuing a new 3/3 card and blocks exhausted cards', async () => {
    // 1st redemption: usedCount moves 0 -> 1 (remaining becomes 2 of 3), stays active, NO new card created
    txGetMock
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          hotelId: 'hotel_1',
          hotelName: 'فندق لؤلؤة البحر',
          hotelOwnerUid: 'owner_1',
          guestName: 'فهد الشمري',
          appliedLoyaltyCode: 'ML-7K4P9Q',
          passportData: { bookingSource: 'reception' },
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          code: 'ML-7K4P9Q',
          hotelId: 'hotel_1',
          referencePrice: 400,
          usedCount: 0,
          maxUses: 3,
          isActive: true,
        }),
      });

    // Even if different manual prices are passed, loyalty redemption enforces locked automatic pricing (400 -> 360, 10%)
    await approveCheckinSession('sess-redeem-1', '301', 'مرحباً بك', 999, 888);

    expect(txSetMock).not.toHaveBeenCalled();
    expect(txUpdateMock).toHaveBeenCalledTimes(2);
    expect(txUpdateMock.mock.calls[0][0]).toEqual({
      col: 'loyalty_cards',
      id: 'ML-7K4P9Q',
    });
    expect(txUpdateMock.mock.calls[0][1]).toEqual({
      usedCount: 1,
      isActive: true,
      updatedAt: { __serverTimestamp: true },
    });
    expect(txUpdateMock.mock.calls[1][1]).toMatchObject({
      roomPrice: 400,
      discountedPrice: 360,
      discountPercent: 10,
      issuedLoyaltyCode: 'ML-7K4P9Q',
      issuedLoyaltyMaxUses: 3,
      appliedLoyaltyUseNumber: 1,
      appliedLoyaltyReferencePrice: 400,
    });

    txUpdateMock.mockClear();

    // 3rd redemption: usedCount moves 2 -> 3 and becomes inactive, enforces locked step pricing (324 -> 292, 10%)
    txGetMock
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          hotelId: 'hotel_1',
          hotelName: 'فندق لؤلؤة البحر',
          hotelOwnerUid: 'owner_1',
          guestName: 'سعد الحربي',
          appliedLoyaltyCode: 'ML-7K4P9Q',
          passportData: { bookingSource: 'reception' },
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          code: 'ML-7K4P9Q',
          hotelId: 'hotel_1',
          referencePrice: 400,
          discountPercent: 10,
          usedCount: 2,
          maxUses: 3,
          isActive: true,
        }),
      });

    await approveCheckinSession('sess-redeem-3', '305', 'مرحباً بك', 500, 450);

    expect(txSetMock).not.toHaveBeenCalled();
    expect(txUpdateMock).toHaveBeenCalledTimes(2);
    expect(txUpdateMock.mock.calls[0][0]).toEqual({
      col: 'loyalty_cards',
      id: 'ML-7K4P9Q',
    });
    expect(txUpdateMock.mock.calls[0][1]).toEqual({
      usedCount: 3,
      isActive: false,
      updatedAt: { __serverTimestamp: true },
    });
    expect(txUpdateMock.mock.calls[1][1]).toMatchObject({
      roomPrice: 324,
      discountedPrice: 292,
      discountPercent: 10,
      issuedLoyaltyCode: 'ML-7K4P9Q',
      issuedLoyaltyMaxUses: 3,
      appliedLoyaltyUseNumber: 3,
      appliedLoyaltyReferencePrice: 400,
    });

    // Attempting a 4th use rejects with LOYALTY_CARD_EXHAUSTED
    txGetMock
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          hotelId: 'hotel_1',
          hotelName: 'فندق لؤلؤة البحر',
          hotelOwnerUid: 'owner_1',
          guestName: 'نزيل رابع',
          appliedLoyaltyCode: 'ML-7K4P9Q',
          passportData: { bookingSource: 'reception' },
        }),
      })
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          code: 'ML-7K4P9Q',
          hotelId: 'hotel_1',
          referencePrice: 400,
          usedCount: 3,
          maxUses: 3,
          isActive: false,
        }),
      });

    await expect(
      approveCheckinSession('sess-redeem-4', '306', 'مرحباً بك', 500, 292)
    ).rejects.toThrow('LOYALTY_CARD_EXHAUSTED');
  });

  it('sends exact cancellation payload via cancelCheckinSession', async () => {
    updateDocMock.mockResolvedValueOnce(undefined);

    await cancelCheckinSession('5b141655-f85e-49c4-94a6-3c45024fd167');

    expect(updateDocMock).toHaveBeenCalledTimes(1);
    const [ref, payload] = updateDocMock.mock.calls[0];
    expect(ref).toEqual({
      col: 'checkin_sessions',
      id: '5b141655-f85e-49c4-94a6-3c45024fd167',
    });
    expect(payload).toEqual({
      status: 'cancelled',
      cancelledAt: { __serverTimestamp: true },
    });
  });

  it('maps cancelled status, breakfastIncluded, and cancelledAt timestamp in subscribeToCheckinSession', () => {
    const cancelledDate = new Date('2026-11-16T18:10:00Z');
    const createdDate = new Date('2026-11-16T18:01:18Z');
    const captured: { value: CheckinSessionRecord | null } = { value: null };

    onSnapshotMock.mockImplementationOnce((_ref, onNext: (snap: unknown) => void) => {
      onNext({
        exists: () => true,
        id: 'sess-123',
        data: () => ({
          id: 'sess-123',
          hotelId: 'hotel_1',
          hotelName: 'فندق فخر ينبع',
          hotelOwnerUid: 'uid-1',
          guestName: 'نزيل تجريبي',
          nationality: 'سعودي',
          passportData: {},
          status: 'cancelled',
          roomNumber: null,
          welcomeMessage: null,
          roomPrice: null,
          discountedPrice: null,
          discountPercent: null,
          breakfastIncluded: true,
          createdAt: { toDate: () => createdDate },
          approvedAt: null,
          cancelledAt: { toDate: () => cancelledDate },
        }),
      });
      return vi.fn();
    });

    subscribeToCheckinSession('sess-123', (session) => {
      captured.value = session;
    });

    expect(captured.value).not.toBeNull();
    expect(captured.value?.status).toBe('cancelled');
    expect(captured.value?.breakfastIncluded).toBe(true);
    expect(captured.value?.cancelledAt?.toISOString()).toBe(cancelledDate.toISOString());
    expect(captured.value?.createdAt?.toISOString()).toBe(createdDate.toISOString());
  });

  it('updates only welcomeMessage and enforces 1000-character limit via updateApprovedWelcomeMessage', async () => {
    updateDocMock.mockResolvedValueOnce(undefined);

    const longMessage = `  ${'أ'.repeat(1100)}  `;
    await updateApprovedWelcomeMessage('sess-approved-1', longMessage);

    expect(updateDocMock).toHaveBeenCalledTimes(1);
    const [ref, payload] = updateDocMock.mock.calls[0];
    expect(ref).toEqual({
      col: 'checkin_sessions',
      id: 'sess-approved-1',
    });
    expect(Object.keys(payload)).toEqual(['welcomeMessage']);
    expect(payload.welcomeMessage).toHaveLength(1000);
  });

  it('rejects blank welcomeMessage in updateApprovedWelcomeMessage', async () => {
    await expect(updateApprovedWelcomeMessage('sess-approved-1', '   ')).rejects.toThrow(
      'Welcome message is required.'
    );
    expect(updateDocMock).not.toHaveBeenCalled();
  });

  it('fetches live approved session from server via getCheckinSessionFromServer and falls back to getDoc when offline', async () => {
    getDocFromServerMock.mockResolvedValueOnce({
      exists: () => true,
      id: 'sess-live-1',
      data: () => ({
        id: 'sess-live-1',
        hotelId: 'demo_hotel_1',
        hotelName: 'فندق مهلي التجريبي',
        hotelOwnerUid: 'uid-1',
        guestName: 'عبدالرحيم',
        nationality: 'سعودي',
        passportData: {},
        status: 'approved',
        roomNumber: '204',
        welcomeMessage: 'أهلاً بك',
        roomPrice: 500,
        discountedPrice: 400,
        discountPercent: 20,
        breakfastIncluded: true,
        createdAt: null,
        approvedAt: null,
      }),
    });

    const live = await getCheckinSessionFromServer('sess-live-1');
    expect(live?.status).toBe('approved');
    expect(live?.roomNumber).toBe('204');
    expect(live?.breakfastIncluded).toBe(true);

    // Offline fallback test
    getDocFromServerMock.mockRejectedValueOnce(new Error('client is offline'));
    getDocMock.mockResolvedValueOnce({
      exists: () => true,
      id: 'sess-live-1',
      data: () => ({
        id: 'sess-live-1',
        hotelId: 'demo_hotel_1',
        hotelName: 'فندق مهلي التجريبي',
        hotelOwnerUid: 'uid-1',
        guestName: 'عبدالرحيم',
        nationality: 'سعودي',
        passportData: {},
        status: 'approved',
        roomNumber: '204',
        welcomeMessage: 'أهلاً بك',
        roomPrice: 500,
        discountedPrice: 400,
        discountPercent: 20,
        breakfastIncluded: false,
        createdAt: null,
        approvedAt: null,
      }),
    });

    const fallback = await getCheckinSessionFromServer('sess-live-1');
    expect(fallback?.status).toBe('approved');
    expect(fallback?.breakfastIncluded).toBe(false);
  });

  it('prevents stale pending cache snapshots from reverting an approved session in mergeCheckinSessionState', () => {
    const approved: CheckinSessionRecord = {
      id: 'sess-1',
      hotelId: 'demo_hotel_1',
      hotelName: 'فندق مهلي التجريبي',
      hotelOwnerUid: 'uid-1',
      guestName: 'نزيل',
      nationality: 'سعودي',
      passportData: {} as CheckinSessionRecord['passportData'],
      status: 'approved',
      roomNumber: '305',
      welcomeMessage: 'مرحباً بك',
      roomPrice: 400,
      discountedPrice: 350,
      discountPercent: 12.5,
      breakfastIncluded: true,
      createdAt: null,
      approvedAt: null,
    };

    const stalePending: CheckinSessionRecord = {
      ...approved,
      status: 'pending',
      roomNumber: null,
    };

    expect(mergeCheckinSessionState(approved, stalePending)).toBe(approved);
    expect(mergeCheckinSessionState(approved, null)).toBe(approved);

    const updatedWelcome: CheckinSessionRecord = {
      ...approved,
      welcomeMessage: 'مرحباً بك — الإفطار من 7 إلى 10 صباحاً',
    };
    expect(mergeCheckinSessionState(approved, updatedWelcome)).toBe(updatedWelcome);
    expect(mergeCheckinSessionState(stalePending, approved)).toBe(approved);
  });
});

