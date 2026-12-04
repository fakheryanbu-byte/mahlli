import { describe, expect, it } from 'vitest';
import type { CheckinSessionRecord, LoyaltyCardRecord } from '../src/types/guest';
import {
  computeHotelEfficiencyStats,
  countSessionGuests,
  groupEfficiencyStatsByHotel,
  mergeArchivedEfficiencyStats,
  sumEfficiencyStats,
} from '../src/utils/hotelStats';
import { partitionHotelGuestDataForClear } from '../src/utils/loyaltyRules';

function makeSession(
  overrides: Partial<CheckinSessionRecord> = {}
): CheckinSessionRecord {
  return {
    id: overrides.id ?? 'sess_1',
    hotelId: overrides.hotelId ?? 'hotel_1',
    hotelName: overrides.hotelName ?? 'فندق مهلي',
    hotelOwnerUid: overrides.hotelOwnerUid ?? 'owner_1',
    guestName: overrides.guestName ?? 'أحمد محمد',
    nationality: overrides.nationality ?? 'سعودي',
    passportData: overrides.passportData ?? {
      documentType: 'national_id',
      documentNumber: '1012345678',
      sex: 'male',
      dateOfBirth: '1990-01-01',
      birthCalendar: 'gregorian',
      expiryDate: '2030-01-01',
      expiryCalendar: 'gregorian',
      versionNumber: '1',
      borderNumber: '',
      borderNumberUnknown: false,
      mobileNumber: '966500000001',
      familyMembers: [],
      primaryMemberId: null,
      accompanyingMemberIds: [],
      companions: [],
      purposeOfVisit: 'tourism',
      otherPurposeDetail: '',
      bookingSource: 'reception',
      bookingReference: '',
    },
    status: overrides.status ?? 'approved',
    roomNumber: overrides.roomNumber ?? '101',
    welcomeMessage: overrides.welcomeMessage ?? 'أهلاً بك',
    roomPrice: overrides.roomPrice !== undefined ? overrides.roomPrice : 300,
    discountedPrice:
      overrides.discountedPrice !== undefined ? overrides.discountedPrice : 285,
    discountPercent:
      overrides.discountPercent !== undefined ? overrides.discountPercent : 5,
    issuedLoyaltyCode:
      overrides.issuedLoyaltyCode !== undefined ? overrides.issuedLoyaltyCode : null,
    appliedLoyaltyCode:
      overrides.appliedLoyaltyCode !== undefined ? overrides.appliedLoyaltyCode : null,
    appliedLoyaltyUseNumber:
      overrides.appliedLoyaltyUseNumber !== undefined
        ? overrides.appliedLoyaltyUseNumber
        : null,
    createdAt: overrides.createdAt ?? new Date('2026-01-01T10:00:00Z'),
    approvedAt: overrides.approvedAt ?? new Date('2026-01-01T10:05:00Z'),
  };
}

function makeCard(overrides: Partial<LoyaltyCardRecord> = {}): LoyaltyCardRecord {
  return {
    code: overrides.code ?? 'ML-123456',
    hotelId: overrides.hotelId ?? 'hotel_1',
    hotelName: overrides.hotelName ?? 'فندق مهلي',
    ownerUid: overrides.ownerUid ?? 'owner_1',
    sourceSessionId: overrides.sourceSessionId ?? 'sess_0',
    issuerGuestName: overrides.issuerGuestName ?? 'أحمد',
    referencePrice: overrides.referencePrice ?? 300,
    discountPercent: overrides.discountPercent ?? 5,
    maxUses: overrides.maxUses ?? 3,
    usedCount: overrides.usedCount ?? 0,
    isActive: overrides.isActive ?? true,
    createdAt: overrides.createdAt ?? new Date('2026-01-01T09:00:00Z'),
    updatedAt: overrides.updatedAt ?? new Date('2026-01-01T09:00:00Z'),
  };
}

describe('hotel efficiency stats', () => {
  it('counts primary guest plus separate companions and unique family register members', () => {
    const withCompanions = makeSession({
      passportData: {
        ...makeSession().passportData,
        documentType: 'passport',
        companions: [
          {
            id: 'c1',
            fullName: 'مرافق 1',
            documentType: 'passport',
            documentNumber: 'P111',
            nationality: 'سعودي',
            sex: 'male',
            dateOfBirth: '1995-01-01',
            birthCalendar: 'gregorian',
            expiryDate: '',
            expiryCalendar: 'gregorian',
            versionNumber: '',
            borderNumber: '',
            borderNumberUnknown: false,
            mobileNumber: '',
          },
          {
            id: 'c2',
            fullName: 'مرافق 2',
            documentType: 'passport',
            documentNumber: 'P222',
            nationality: 'سعودي',
            sex: 'female',
            dateOfBirth: '1998-01-01',
            birthCalendar: 'gregorian',
            expiryDate: '',
            expiryCalendar: 'gregorian',
            versionNumber: '',
            borderNumber: '',
            borderNumberUnknown: false,
            mobileNumber: '',
          },
        ],
      },
    });
    expect(countSessionGuests(withCompanions)).toBe(3);

    const familySession = makeSession({
      passportData: {
        ...makeSession().passportData,
        documentType: 'family_register',
        primaryMemberId: 'm1',
        accompanyingMemberIds: ['m1', 'm2', 'm3', 'm2'],
      },
    });
    expect(countSessionGuests(familySession)).toBe(3);
  });

  it('accumulates initial loyalty card issuance plus repeat/other-guest redemptions and new customers without double counting', () => {
    const sessions: CheckinSessionRecord[] = [
      // Guest A receives a new loyalty card (first booking amount = 400)
      makeSession({
        id: 's0',
        status: 'approved',
        issuedLoyaltyCode: 'ML-111111',
        appliedLoyaltyCode: null,
        roomPrice: 400,
        discountedPrice: 400,
      }),
      // Same guest or another guest redeems ML-111111 (use #1, amount = 380)
      makeSession({
        id: 's1',
        status: 'approved',
        issuedLoyaltyCode: 'ML-111111',
        appliedLoyaltyCode: 'ML-111111',
        appliedLoyaltyUseNumber: 1,
        roomPrice: 400,
        discountedPrice: 380,
      }),
      // Another guest redeems ML-111111 with 1 companion (use #2, amount = 361)
      makeSession({
        id: 's2',
        status: 'approved',
        issuedLoyaltyCode: 'ML-111111',
        appliedLoyaltyCode: 'ML-111111',
        appliedLoyaltyUseNumber: 2,
        roomPrice: 380,
        discountedPrice: 361,
        passportData: {
          ...makeSession().passportData,
          companions: [
            {
              id: 'c1',
              fullName: 'مرافق',
              documentType: 'national_id',
              documentNumber: '1022222222',
              nationality: 'سعودي',
              sex: 'male',
              dateOfBirth: '1994-05-05',
              birthCalendar: 'gregorian',
              expiryDate: '',
              expiryCalendar: 'gregorian',
              versionNumber: '',
              borderNumber: '',
              borderNumberUnknown: false,
              mobileNumber: '',
            },
          ],
        },
      }),
      // New customer receives a brand-new loyalty card ML-999999 (amount = 500)
      makeSession({
        id: 's_new',
        status: 'approved',
        issuedLoyaltyCode: 'ML-999999',
        appliedLoyaltyCode: null,
        roomPrice: 500,
        discountedPrice: 500,
      }),
      // Booking.com guest (no loyalty card issued or applied — excluded from loyalty amount)
      makeSession({
        id: 's_ota',
        status: 'approved',
        issuedLoyaltyCode: null,
        appliedLoyaltyCode: null,
        roomPrice: 600,
        discountedPrice: 600,
      }),
      // Pending session (not approved yet — excluded from loyalty amount)
      makeSession({
        id: 's3',
        status: 'pending',
        appliedLoyaltyCode: 'ML-222222',
        roomPrice: null,
        discountedPrice: null,
      }),
      // Cancelled session (excluded from guests and loyalty amount)
      makeSession({
        id: 's4',
        status: 'cancelled',
        issuedLoyaltyCode: 'ML-333333',
        appliedLoyaltyCode: 'ML-333333',
        roomPrice: 500,
        discountedPrice: 475,
      }),
    ];

    const cards: LoyaltyCardRecord[] = [
      makeCard({
        code: 'ML-111111',
        sourceSessionId: 's0',
        referencePrice: 400,
        usedCount: 2,
      }),
      makeCard({
        code: 'ML-999999',
        sourceSessionId: 's_new',
        referencePrice: 500,
        usedCount: 0,
      }),
    ];

    const stats = computeHotelEfficiencyStats(sessions, cards);
    expect(stats).toEqual({
      loyaltyUsesCount: 2,
      appUsesCount: 7,
      guestsCount: 7, // s0(1) + s1(1) + s2(2) + s_new(1) + s_ota(1) + s3(1); s4 cancelled excluded
      loyaltyTotalAmount: 1641, // 400 (s0) + 380 (s1) + 361 (s2) + 500 (s_new)
    });
  });

  it('reconstructs cumulative loyalty totals and historical usage from loyalty_cards even after sessions are cleared', () => {
    const cards: LoyaltyCardRecord[] = [
      makeCard({
        code: 'ML-HIST01',
        sourceSessionId: 'deleted_sess_1',
        referencePrice: 300,
        discountPercent: 5,
        usedCount: 2,
      }),
      makeCard({
        code: 'ML-HIST02',
        sourceSessionId: 'deleted_sess_2',
        referencePrice: 400,
        discountPercent: 5,
        usedCount: 0,
      }),
    ];

    // No live sessions remain, but loyalty_cards persist in Firestore
    const stats = computeHotelEfficiencyStats([], cards);
    // Card 1: 300 (initial) + 285 (use 1) + 271 (use 2, rounded per loyaltyRules) = 856
    // Card 2: 400 (initial)
    // Total = 1256
    expect(stats).toEqual({
      loyaltyUsesCount: 2,
      appUsesCount: 4, // 2 initial issuances + 2 redemptions
      guestsCount: 4,
      loyaltyTotalAmount: 1256,
    });
  });

  it('groups statistics separately per hotelId for the owner dashboard', () => {
    const grouped = groupEfficiencyStatsByHotel(
      [
        makeSession({
          id: 'h1_s0',
          hotelId: 'hotel_a',
          status: 'approved',
          issuedLoyaltyCode: 'ML-AAAAAA',
          appliedLoyaltyCode: null,
          discountedPrice: 300,
        }),
        makeSession({
          id: 'h1_s1',
          hotelId: 'hotel_a',
          status: 'approved',
          issuedLoyaltyCode: 'ML-AAAAAA',
          appliedLoyaltyCode: 'ML-AAAAAA',
          appliedLoyaltyUseNumber: 1,
          discountedPrice: 250,
        }),
        makeSession({
          id: 'h2_s1',
          hotelId: 'hotel_b',
          status: 'approved',
          issuedLoyaltyCode: null,
          appliedLoyaltyCode: null,
          discountedPrice: 500,
        }),
      ],
      [
        makeCard({
          code: 'ML-AAAAAA',
          hotelId: 'hotel_a',
          sourceSessionId: 'h1_s0',
          referencePrice: 300,
          usedCount: 1,
        }),
      ]
    );

    expect(grouped.hotel_a).toEqual({
      loyaltyUsesCount: 1,
      appUsesCount: 2,
      guestsCount: 2,
      loyaltyTotalAmount: 550, // 300 initial + 250 redemption
    });
    expect(grouped.hotel_b).toEqual({
      loyaltyUsesCount: 0,
      appUsesCount: 1,
      guestsCount: 1,
      loyaltyTotalAmount: 0,
    });
  });

  it('preserves exact lifetime efficiency counters when deletable sessions and exhausted cards are cleared and archived', () => {
    const allSessions: CheckinSessionRecord[] = [
      // Active card ML-KEEP01 (1 of 3 used) -> retained
      makeSession({
        id: 'keep_0',
        issuedLoyaltyCode: 'ML-KEEP01',
        roomPrice: 500,
        discountedPrice: 500,
      }),
      makeSession({
        id: 'keep_1',
        issuedLoyaltyCode: 'ML-KEEP01',
        appliedLoyaltyCode: 'ML-KEEP01',
        appliedLoyaltyUseNumber: 1,
        roomPrice: 500,
        discountedPrice: 450,
      }),
      // Exhausted card ML-DONE02 (3 of 3 used) -> deletable & archived
      makeSession({
        id: 'done_0',
        issuedLoyaltyCode: 'ML-DONE02',
        roomPrice: 400,
        discountedPrice: 400,
      }),
      makeSession({
        id: 'done_1',
        issuedLoyaltyCode: 'ML-DONE02',
        appliedLoyaltyCode: 'ML-DONE02',
        appliedLoyaltyUseNumber: 1,
        roomPrice: 400,
        discountedPrice: 360,
      }),
      makeSession({
        id: 'done_2',
        issuedLoyaltyCode: 'ML-DONE02',
        appliedLoyaltyCode: 'ML-DONE02',
        appliedLoyaltyUseNumber: 2,
        roomPrice: 360,
        discountedPrice: 324,
      }),
      makeSession({
        id: 'done_3',
        issuedLoyaltyCode: 'ML-DONE02',
        appliedLoyaltyCode: 'ML-DONE02',
        appliedLoyaltyUseNumber: 3,
        roomPrice: 324,
        discountedPrice: 292,
      }),
      // Plain non-loyalty session -> deletable & archived
      makeSession({
        id: 'plain_1',
        issuedLoyaltyCode: null,
        appliedLoyaltyCode: null,
        roomPrice: 250,
        discountedPrice: 250,
      }),
    ];

    const allCards: LoyaltyCardRecord[] = [
      makeCard({
        code: 'ML-KEEP01',
        sourceSessionId: 'keep_0',
        referencePrice: 500,
        discountPercent: 10,
        maxUses: 3,
        usedCount: 1,
        isActive: true,
      }),
      makeCard({
        code: 'ML-DONE02',
        sourceSessionId: 'done_0',
        referencePrice: 400,
        discountPercent: 10,
        maxUses: 3,
        usedCount: 3,
        isActive: false,
      }),
    ];

    const beforeClear = computeHotelEfficiencyStats(allSessions, allCards);

    const partition = partitionHotelGuestDataForClear(allSessions, allCards);
    const archivedDelta = computeHotelEfficiencyStats(
      partition.deletableSessions,
      partition.deletableLoyaltyCards
    );
    const archivedStats = mergeArchivedEfficiencyStats(null, archivedDelta);

    const afterClear = computeHotelEfficiencyStats(
      partition.retainedSessions,
      partition.retainedLoyaltyCards,
      archivedStats
    );

    expect(afterClear).toEqual(beforeClear);
    expect(afterClear).toEqual({
      loyaltyUsesCount: 4,
      appUsesCount: 7,
      guestsCount: 7,
      loyaltyTotalAmount: 2326, // (500 + 450) + (400 + 360 + 324 + 292)
    });

    // Owner dashboard grouping also reflects hotels that only have archivedStats left
    const groupedWithArchive = groupEfficiencyStatsByHotel(
      [],
      [],
      [{ id: 'hotel_archived', archivedStats }]
    );
    expect(groupedWithArchive.hotel_archived).toEqual(archivedStats);
  });

  it('aggregates efficiency statistics accurately across all hotels', () => {
    expect(sumEfficiencyStats([])).toEqual({
      loyaltyUsesCount: 0,
      appUsesCount: 0,
      guestsCount: 0,
      loyaltyTotalAmount: 0,
    });

    const total = sumEfficiencyStats([
      {
        loyaltyUsesCount: 7,
        appUsesCount: 19,
        guestsCount: 24,
        loyaltyTotalAmount: 9495.8,
      },
      {
        loyaltyUsesCount: 3,
        appUsesCount: 11,
        guestsCount: 15,
        loyaltyTotalAmount: 1204.35,
      },
      {
        loyaltyUsesCount: 0,
        appUsesCount: 2,
        guestsCount: 2,
        loyaltyTotalAmount: 0.1,
      },
    ]);

    expect(total).toEqual({
      loyaltyUsesCount: 10,
      appUsesCount: 32,
      guestsCount: 41,
      loyaltyTotalAmount: 10700.25,
    });
  });
});
