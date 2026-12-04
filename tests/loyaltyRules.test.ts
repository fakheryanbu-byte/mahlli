import { describe, expect, it } from 'vitest';
import type { CheckinSessionRecord, LoyaltyCardRecord } from '../src/types/guest';
import {
  buildLoyaltyShareMessage,
  buildLoyaltyShareUrl,
  calculateLoyaltyFinalPrice,
  calculateLoyaltyMaxPrice,
  calculateLoyaltyStepPricing,
  calculateLoyaltyTierPrices,
  generateLoyaltyCode,
  getRemainingLoyaltyUses,
  hasRemainingLoyaltyEntitlement,
  isBookingEligibleForLoyalty,
  isSessionProtectedByLoyaltyEntitlement,
  isValidLoyaltyCodeFormat,
  LOYALTY_DISCOUNT_PERCENT,
  LOYALTY_MAX_USES,
  normalizeLoyaltyCode,
  partitionHotelGuestDataForClear,
} from '../src/utils/loyaltyRules';

describe('loyaltyRules — Reception-Only Progressive Loyalty Card', () => {
  it('enforces default policy constants: 3 uses and 10% discount', () => {
    expect(LOYALTY_MAX_USES).toBe(3);
    expect(LOYALTY_DISCOUNT_PERCENT).toBe(10);
  });

  it('allows loyalty ONLY for reception bookings and blocks online/OTA bookings', () => {
    expect(isBookingEligibleForLoyalty('reception')).toBe(true);
    expect(isBookingEligibleForLoyalty('booking_com')).toBe(false);
    expect(isBookingEligibleForLoyalty('')).toBe(false);
    expect(isBookingEligibleForLoyalty(null)).toBe(false);
    expect(isBookingEligibleForLoyalty(undefined)).toBe(false);
  });

  it('normalizes and validates loyalty card codes cleanly (including Arabic digits & bare 6-char suffix)', () => {
    expect(normalizeLoyaltyCode('ml-7k4p9q')).toBe('ML-7K4P9Q');
    expect(normalizeLoyaltyCode('  7k4p9q  ')).toBe('ML-7K4P9Q');
    expect(normalizeLoyaltyCode('ML-٧K٤P٩Q')).toBe('ML-7K4P9Q');
    expect(isValidLoyaltyCodeFormat('ML-7K4P9Q')).toBe(true);
    expect(isValidLoyaltyCodeFormat('7k4p9q')).toBe(true);
    expect(isValidLoyaltyCodeFormat('abc')).toBe(false);
    expect(isValidLoyaltyCodeFormat('')).toBe(false);
  });

  it('generates unique valid ML-XXXXXX codes', () => {
    const codes = new Set<string>();
    for (let i = 0; i < 20; i += 1) {
      const code = generateLoyaltyCode();
      expect(code).toMatch(/^ML-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$/);
      expect(isValidLoyaltyCodeFormat(code)).toBe(true);
      codes.add(code);
    }
    expect(codes.size).toBeGreaterThan(15);
  });

  it('calculates progressive compounding 10% nightly tier prices rounded to nearest riyal (400 -> 360, 324, 292)', () => {
    expect(calculateLoyaltyMaxPrice(400, 10, 1)).toBe(360);
    expect(calculateLoyaltyMaxPrice(400, 10, 2)).toBe(324);
    expect(calculateLoyaltyMaxPrice(400, 10, 3)).toBe(292);
    expect(calculateLoyaltyTierPrices(400)).toEqual([360, 324, 292]);
    expect(calculateLoyaltyTierPrices(500)).toEqual([450, 405, 365]);
    expect(calculateLoyaltyMaxPrice(0)).toBeNull();
    expect(calculateLoyaltyMaxPrice(-100)).toBeNull();
  });

  it('computes locked automatic step pricing (original, discounted, 10%) for each redemption use', () => {
    expect(calculateLoyaltyStepPricing(400, 1)).toEqual({
      originalPrice: 400,
      discountedPrice: 360,
      discountPercent: 10,
    });
    expect(calculateLoyaltyStepPricing(400, 2)).toEqual({
      originalPrice: 360,
      discountedPrice: 324,
      discountPercent: 10,
    });
    expect(calculateLoyaltyStepPricing(400, 3)).toEqual({
      originalPrice: 324,
      discountedPrice: 292,
      discountPercent: 10,
    });
    expect(calculateLoyaltyStepPricing(0, 1)).toBeNull();
  });

  it('caps peak-season hotel price at the compounding loyalty tier cap for each use', () => {
    // Base stay = 400 -> 1st cap = 360, 2nd cap = 324, 3rd cap = 292.
    expect(calculateLoyaltyFinalPrice(600, 400, 10, 1)).toEqual({
      hotelDiscountedPrice: 540,
      loyaltyMaxPrice: 360,
      finalPrice: 360,
      cappedByPreviousStay: true,
    });
    expect(calculateLoyaltyFinalPrice(600, 400, 10, 2)).toEqual({
      hotelDiscountedPrice: 540,
      loyaltyMaxPrice: 324,
      finalPrice: 324,
      cappedByPreviousStay: true,
    });
    expect(calculateLoyaltyFinalPrice(600, 400, 10, 3)).toEqual({
      hotelDiscountedPrice: 540,
      loyaltyMaxPrice: 292,
      finalPrice: 292,
      cappedByPreviousStay: true,
    });
  });

  it('gives 10% off current hotel price when current hotel price is lower than tier cap', () => {
    // Base stay = 500 -> 1st cap = 450.
    // Current off-peak price = 300 -> 10% off current = 270 (< 450).
    const result = calculateLoyaltyFinalPrice(300, 500, 10, 1);
    expect(result).toEqual({
      hotelDiscountedPrice: 270,
      loyaltyMaxPrice: 450,
      finalPrice: 270,
      cappedByPreviousStay: false,
    });
  });

  it('tracks remaining loyalty uses out of 3 accurately', () => {
    expect(getRemainingLoyaltyUses(0)).toBe(3);
    expect(getRemainingLoyaltyUses(1)).toBe(2);
    expect(getRemainingLoyaltyUses(2)).toBe(1);
    expect(getRemainingLoyaltyUses(3)).toBe(0);
    expect(getRemainingLoyaltyUses(5)).toBe(0);
  });

  it('builds share URL and exact approved Arabic/English progressive loyalty share messages', () => {
    const url = buildLoyaltyShareUrl('https://mahli.example.com/', 'hotel_123', 'ml-7k4p9q');
    expect(url).toBe('https://mahli.example.com/?hotel=hotel_123&loyalty=ML-7K4P9Q');

    const arMsg = buildLoyaltyShareMessage({
      hotelName: 'فندق لؤلؤة البحر',
      loyaltyCode: 'ML-7K4P9Q',
      tierPricesText: ['360 ر.س', '324 ر.س', '292 ر.س'],
      shareUrl: url,
      remainingUses: 3,
      maxUses: 3,
      lang: 'ar',
    });
    expect(arMsg).toContain('بطاقة ولاء من فندق لؤلؤة البحر');
    expect(arMsg).not.toContain('هدية خاصة لك من');
    expect(arMsg).toContain('• الأولى: 360 ر.س لليلة');
    expect(arMsg).toContain('• الثانية: 324 ر.س لليلة');
    expect(arMsg).toContain('• الثالثة: 292 ر.س لليلة');
    expect(arMsg).toContain('الكود: ML-7K4P9Q');
    expect(arMsg).toContain('المتبقي: 3 من 3 · صلاحية مفتوحة');
    expect(arMsg).toContain('*تُلغى البطاقة في حالة مخالفة سياسات الفندق*');
    expect(arMsg).toContain('*لا تُستخدم مع الحجز الإلكتروني من المنصات*');
    expect(arMsg).toContain(`سجّل الآن: ${url}`);

    const enMsg = buildLoyaltyShareMessage({
      hotelName: 'Sea Pearl Hotel',
      loyaltyCode: 'ML-7K4P9Q',
      tierPricesText: ['360 SAR', '324 SAR', '292 SAR'],
      shareUrl: url,
      remainingUses: 2,
      maxUses: 3,
      lang: 'en',
    });
    expect(enMsg).toContain('Loyalty Card from Sea Pearl Hotel');
    expect(enMsg).toContain('• 1st stay: 360 SAR / night');
    expect(enMsg).toContain('• 2nd stay: 324 SAR / night');
    expect(enMsg).toContain('• 3rd stay: 292 SAR / night');
    expect(enMsg).toContain('Open validity');
    expect(enMsg).toContain('*Card is void if hotel policies are violated*');
    expect(enMsg).toContain('*Not valid for online platform bookings*');
  });

  it('identifies active loyalty entitlements vs exhausted or revoked cards accurately', () => {
    expect(hasRemainingLoyaltyEntitlement({ isActive: true, usedCount: 0, maxUses: 3 })).toBe(true);
    expect(hasRemainingLoyaltyEntitlement({ isActive: true, usedCount: 1, maxUses: 3 })).toBe(true);
    expect(hasRemainingLoyaltyEntitlement({ isActive: true, usedCount: 2, maxUses: 3 })).toBe(true);
    // Exhausted (all 3 uses consumed) -> deletable
    expect(hasRemainingLoyaltyEntitlement({ isActive: false, usedCount: 3, maxUses: 3 })).toBe(false);
    expect(hasRemainingLoyaltyEntitlement({ isActive: true, usedCount: 3, maxUses: 3 })).toBe(false);
    // Explicitly revoked -> no remaining entitlement
    expect(hasRemainingLoyaltyEntitlement({ isActive: false, usedCount: 1, maxUses: 3 })).toBe(false);
    expect(hasRemainingLoyaltyEntitlement(null)).toBe(false);
  });

  it('retains active loyalty cards and all linked guest sessions during data clear until all entitlements are exhausted', () => {
    const basePassport: CheckinSessionRecord['passportData'] = {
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
    };

    const makeSess = (
      id: string,
      overrides: Partial<CheckinSessionRecord> = {}
    ): CheckinSessionRecord => ({
      id,
      hotelId: 'hotel_1',
      hotelName: 'Hotel',
      hotelOwnerUid: 'owner_1',
      guestName: `Guest ${id}`,
      nationality: 'Saudi',
      passportData: basePassport,
      status: 'approved',
      roomNumber: '101',
      welcomeMessage: 'Welcome',
      roomPrice: 400,
      discountedPrice: 400,
      discountPercent: 0,
      issuedLoyaltyCode: null,
      appliedLoyaltyCode: null,
      appliedLoyaltyUseNumber: null,
      createdAt: new Date(),
      approvedAt: new Date(),
      ...overrides,
    });

    const makeCard = (
      code: string,
      overrides: Partial<LoyaltyCardRecord> = {}
    ): LoyaltyCardRecord => ({
      code,
      hotelId: 'hotel_1',
      hotelName: 'Hotel',
      ownerUid: 'owner_1',
      sourceSessionId: 's_none',
      issuerGuestName: 'Guest',
      referencePrice: 400,
      discountPercent: 10,
      maxUses: 3,
      usedCount: 0,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...overrides,
    });

    const activeCard = makeCard('ML-ACT111', {
      sourceSessionId: 's_act_init',
      usedCount: 1,
      maxUses: 3,
      isActive: true,
    });
    const exhaustedCard = makeCard('ML-EXH222', {
      sourceSessionId: 's_exh_init',
      usedCount: 3,
      maxUses: 3,
      isActive: false,
    });
    const revokedCard = makeCard('ML-REV333', {
      sourceSessionId: 's_rev_init',
      usedCount: 1,
      maxUses: 3,
      isActive: false,
    });

    const sessions: CheckinSessionRecord[] = [
      // Active loyalty card issuer & redeemer -> MUST BE RETAINED
      makeSess('s_act_init', { issuedLoyaltyCode: 'ML-ACT111' }),
      makeSess('s_act_use1', {
        issuedLoyaltyCode: 'ML-ACT111',
        appliedLoyaltyCode: 'ML-ACT111',
        appliedLoyaltyUseNumber: 1,
      }),
      // Cancelled session referencing active card -> DELETABLE
      makeSess('s_act_cancelled', {
        status: 'cancelled',
        appliedLoyaltyCode: 'ML-ACT111',
      }),
      // Exhausted loyalty card (3/3 used) issuer & redeemer -> DELETABLE
      makeSess('s_exh_init', { issuedLoyaltyCode: 'ML-EXH222' }),
      makeSess('s_exh_use3', {
        issuedLoyaltyCode: 'ML-EXH222',
        appliedLoyaltyCode: 'ML-EXH222',
        appliedLoyaltyUseNumber: 3,
      }),
      // Revoked loyalty card session -> DELETABLE
      makeSess('s_rev_init', { issuedLoyaltyCode: 'ML-REV333', loyaltyCardRevoked: true }),
      // Non-loyalty guest session -> DELETABLE
      makeSess('s_plain_ota', { issuedLoyaltyCode: null, appliedLoyaltyCode: null }),
    ];

    const partition = partitionHotelGuestDataForClear(sessions, [
      activeCard,
      exhaustedCard,
      revokedCard,
    ]);

    expect(partition.retainedLoyaltyCards.map((c) => c.code)).toEqual(['ML-ACT111']);
    expect(partition.deletableLoyaltyCards.map((c) => c.code)).toEqual([
      'ML-EXH222',
      'ML-REV333',
    ]);
    expect(partition.retainedSessions.map((s) => s.id)).toEqual([
      's_act_init',
      's_act_use1',
    ]);
    expect(partition.deletableSessions.map((s) => s.id)).toEqual([
      's_act_cancelled',
      's_exh_init',
      's_exh_use3',
      's_rev_init',
      's_plain_ota',
    ]);

    // Once activeCard exhausts all 3 uses, both card and linked sessions become deletable
    const exhaustedNow: LoyaltyCardRecord = { ...activeCard, usedCount: 3, isActive: false };
    expect(
      isSessionProtectedByLoyaltyEntitlement(sessions[0], { 'ML-ACT111': exhaustedNow })
    ).toBe(false);
    const afterExhaustion = partitionHotelGuestDataForClear(
      [sessions[0], sessions[1]],
      [exhaustedNow]
    );
    expect(afterExhaustion.retainedLoyaltyCards).toHaveLength(0);
    expect(afterExhaustion.retainedSessions).toHaveLength(0);
    expect(afterExhaustion.deletableLoyaltyCards.map((c) => c.code)).toEqual(['ML-ACT111']);
    expect(afterExhaustion.deletableSessions.map((s) => s.id)).toEqual([
      's_act_init',
      's_act_use1',
    ]);
  });
});
