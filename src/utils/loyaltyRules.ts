import type {
  BookingSourceId,
  CheckinSessionRecord,
  LoyaltyCardRecord,
} from '../types/guest';
import { toAsciiDigits } from './documentRules';

export const LOYALTY_MAX_USES = 3;
export const LOYALTY_DISCOUNT_PERCENT = 10;
export const LOYALTY_CODE_PREFIX = 'ML-';
export const LOYALTY_CODE_REGEX = /^[A-Z0-9-]{6,20}$/;

const LOYALTY_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

function roundWholeCurrency(value: number): number {
  return Math.max(1, Math.round(value));
}

export function isBookingEligibleForLoyalty(
  bookingSource: BookingSourceId | '' | null | undefined
): boolean {
  return bookingSource === 'reception';
}

export function normalizeLoyaltyCode(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = toAsciiDigits(raw)
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9-]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith(LOYALTY_CODE_PREFIX)) {
    return cleaned.slice(0, 20);
  }
  if (/^[A-Z0-9]{6}$/.test(cleaned)) {
    return `${LOYALTY_CODE_PREFIX}${cleaned}`;
  }
  return cleaned.slice(0, 20);
}

export function isValidLoyaltyCodeFormat(raw: string | null | undefined): boolean {
  const code = normalizeLoyaltyCode(raw);
  return LOYALTY_CODE_REGEX.test(code);
}

export function generateLoyaltyCode(): string {
  const length = 6;
  let suffix = '';

  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i += 1) {
      suffix += LOYALTY_CODE_ALPHABET[bytes[i] % LOYALTY_CODE_ALPHABET.length];
    }
  } else {
    for (let i = 0; i < length; i += 1) {
      const idx = Math.floor(Math.random() * LOYALTY_CODE_ALPHABET.length);
      suffix += LOYALTY_CODE_ALPHABET[idx];
    }
  }

  return `${LOYALTY_CODE_PREFIX}${suffix}`;
}

/**
 * Computes the guaranteed maximum nightly price for a specific loyalty use number (1-indexed),
 * compounding 10% below the previous stay price on each consecutive use, rounded to nearest riyal:
 * e.g. 400 -> 1st: 360, 2nd: 324, 3rd: 292.
 */
export function calculateLoyaltyMaxPrice(
  previousGuestPrice: number,
  discountPercent = LOYALTY_DISCOUNT_PERCENT,
  useNumber = 1
): number | null {
  if (
    !Number.isFinite(previousGuestPrice) ||
    previousGuestPrice <= 0 ||
    !Number.isFinite(discountPercent) ||
    discountPercent <= 0 ||
    discountPercent >= 100
  ) {
    return null;
  }
  const safeUseNumber = Math.max(1, Math.floor(useNumber));
  const factor = (100 - discountPercent) / 100;
  return roundWholeCurrency(previousGuestPrice * Math.pow(factor, safeUseNumber));
}

/**
 * Returns the 3 progressive loyalty nightly prices (e.g. [360, 324, 292] for a 400 SAR base stay).
 */
export function calculateLoyaltyTierPrices(
  referencePrice: number,
  maxUses = LOYALTY_MAX_USES,
  discountPercent = LOYALTY_DISCOUNT_PERCENT
): number[] {
  const count = Math.max(1, Math.floor(maxUses));
  const tiers: number[] = [];
  for (let step = 1; step <= count; step += 1) {
    const price = calculateLoyaltyMaxPrice(referencePrice, discountPercent, step);
    if (price === null) return [];
    tiers.push(price);
  }
  return tiers;
}

export interface LoyaltyStepPricing {
  originalPrice: number;
  discountedPrice: number;
  discountPercent: number;
}

/**
 * Computes the automatic locked pricing for a loyalty card redemption step (1-indexed):
 * - Use #1 (base 400): originalPrice = 400, discountedPrice = 360, discountPercent = 10
 * - Use #2 (base 400): originalPrice = 360, discountedPrice = 324, discountPercent = 10
 * - Use #3 (base 400): originalPrice = 324, discountedPrice = 292, discountPercent = 10
 */
export function calculateLoyaltyStepPricing(
  referencePrice: number,
  useNumber = 1,
  discountPercent = LOYALTY_DISCOUNT_PERCENT
): LoyaltyStepPricing | null {
  if (
    !Number.isFinite(referencePrice) ||
    referencePrice <= 0 ||
    !Number.isFinite(discountPercent) ||
    discountPercent <= 0 ||
    discountPercent >= 100
  ) {
    return null;
  }

  const safeUseNumber = Math.max(1, Math.floor(useNumber));
  const originalPrice =
    safeUseNumber === 1
      ? Math.round(referencePrice * 100) / 100
      : calculateLoyaltyMaxPrice(referencePrice, discountPercent, safeUseNumber - 1);
  const discountedPrice = calculateLoyaltyMaxPrice(
    referencePrice,
    discountPercent,
    safeUseNumber
  );

  if (originalPrice === null || discountedPrice === null) {
    return null;
  }

  return {
    originalPrice,
    discountedPrice,
    discountPercent: Math.round(discountPercent * 100) / 100,
  };
}

/**
 * Computes the automatic final price for a reception booking redeeming a loyalty card:
 * - Always at least 10% below the current hotel price
 * - Never exceeds the compounding loyalty tier cap for the given useNumber (1st: 90%, 2nd: 81%, 3rd: 72.9%)
 */
export function calculateLoyaltyFinalPrice(
  currentHotelPrice: number,
  previousGuestPrice: number,
  discountPercent = LOYALTY_DISCOUNT_PERCENT,
  useNumber = 1
): {
  hotelDiscountedPrice: number;
  loyaltyMaxPrice: number;
  finalPrice: number;
  cappedByPreviousStay: boolean;
} | null {
  if (
    !Number.isFinite(currentHotelPrice) ||
    currentHotelPrice <= 0 ||
    !Number.isFinite(previousGuestPrice) ||
    previousGuestPrice <= 0
  ) {
    return null;
  }

  const loyaltyMaxPrice = calculateLoyaltyMaxPrice(
    previousGuestPrice,
    discountPercent,
    useNumber
  );
  const hotelDiscountedPrice = calculateLoyaltyMaxPrice(
    currentHotelPrice,
    discountPercent,
    1
  );
  if (loyaltyMaxPrice === null || hotelDiscountedPrice === null) {
    return null;
  }

  const finalPrice = Math.min(hotelDiscountedPrice, loyaltyMaxPrice);
  return {
    hotelDiscountedPrice,
    loyaltyMaxPrice,
    finalPrice,
    cappedByPreviousStay: loyaltyMaxPrice < hotelDiscountedPrice,
  };
}

export function getRemainingLoyaltyUses(usedCount: number, maxUses = LOYALTY_MAX_USES): number {
  const safeMax = Math.max(0, Math.floor(maxUses));
  const safeUsed = Math.max(0, Math.floor(usedCount));
  return Math.max(0, safeMax - safeUsed);
}

/**
 * Returns true if a loyalty card still has unused, active entitlements remaining.
 * Cards with remaining entitlements MUST be retained and cannot be deleted until
 * all uses are exhausted (usedCount >= maxUses) or the card is explicitly revoked (isActive === false).
 */
export function hasRemainingLoyaltyEntitlement(
  card: Pick<LoyaltyCardRecord, 'isActive' | 'usedCount' | 'maxUses'> | null | undefined
): boolean {
  if (!card) return false;
  const safeMax =
    typeof card.maxUses === 'number' && Number.isFinite(card.maxUses)
      ? Math.max(1, Math.floor(card.maxUses))
      : LOYALTY_MAX_USES;
  const safeUsed =
    typeof card.usedCount === 'number' && Number.isFinite(card.usedCount)
      ? Math.max(0, Math.floor(card.usedCount))
      : 0;
  return card.isActive === true && safeUsed < safeMax;
}

/**
 * Returns true if a customer check-in session is linked to a loyalty card that still
 * has remaining active entitlements. Protected sessions remain visible and cannot be
 * deleted during guest data clearing until all loyalty entitlements are exhausted.
 */
export function isSessionProtectedByLoyaltyEntitlement(
  session: Pick<
    CheckinSessionRecord,
    'id' | 'status' | 'issuedLoyaltyCode' | 'appliedLoyaltyCode'
  >,
  loyaltyCardsByCode: Readonly<Record<string, LoyaltyCardRecord>>,
  activeSourceSessionIds?: ReadonlySet<string>
): boolean {
  if (session.status === 'cancelled') {
    return false;
  }

  if (activeSourceSessionIds && activeSourceSessionIds.has(session.id)) {
    return true;
  }

  const issuedCode = normalizeLoyaltyCode(session.issuedLoyaltyCode);
  if (issuedCode && hasRemainingLoyaltyEntitlement(loyaltyCardsByCode[issuedCode])) {
    return true;
  }

  const appliedCode = normalizeLoyaltyCode(session.appliedLoyaltyCode);
  if (appliedCode && hasRemainingLoyaltyEntitlement(loyaltyCardsByCode[appliedCode])) {
    return true;
  }

  if (!activeSourceSessionIds) {
    for (const card of Object.values(loyaltyCardsByCode)) {
      if (card.sourceSessionId === session.id && hasRemainingLoyaltyEntitlement(card)) {
        return true;
      }
    }
  }

  return false;
}

export interface GuestDataClearPartition {
  deletableSessions: CheckinSessionRecord[];
  retainedSessions: CheckinSessionRecord[];
  deletableLoyaltyCards: LoyaltyCardRecord[];
  retainedLoyaltyCards: LoyaltyCardRecord[];
}

/**
 * Splits a hotel's guest check-in sessions and loyalty cards into:
 * - retained: loyalty cards that still have remaining entitlements + all linked customer sessions
 * - deletable: sessions without active loyalty entitlements + exhausted/revoked loyalty cards
 */
export function partitionHotelGuestDataForClear(
  sessions: readonly CheckinSessionRecord[],
  loyaltyCards: readonly LoyaltyCardRecord[]
): GuestDataClearPartition {
  const cardsByCode: Record<string, LoyaltyCardRecord> = {};
  const activeSourceSessionIds = new Set<string>();
  const deletableLoyaltyCards: LoyaltyCardRecord[] = [];
  const retainedLoyaltyCards: LoyaltyCardRecord[] = [];

  for (const card of loyaltyCards) {
    const normalizedCode = normalizeLoyaltyCode(card.code);
    if (normalizedCode) {
      cardsByCode[normalizedCode] = card;
    }
    if (hasRemainingLoyaltyEntitlement(card)) {
      retainedLoyaltyCards.push(card);
      if (typeof card.sourceSessionId === 'string' && card.sourceSessionId.trim()) {
        activeSourceSessionIds.add(card.sourceSessionId.trim());
      }
    } else {
      deletableLoyaltyCards.push(card);
    }
  }

  const deletableSessions: CheckinSessionRecord[] = [];
  const retainedSessions: CheckinSessionRecord[] = [];

  for (const session of sessions) {
    if (
      isSessionProtectedByLoyaltyEntitlement(
        session,
        cardsByCode,
        activeSourceSessionIds
      )
    ) {
      retainedSessions.push(session);
    } else {
      deletableSessions.push(session);
    }
  }

  return {
    deletableSessions,
    retainedSessions,
    deletableLoyaltyCards,
    retainedLoyaltyCards,
  };
}

export function buildLoyaltyShareUrl(
  origin: string,
  hotelId: string,
  loyaltyCode: string
): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const code = normalizeLoyaltyCode(loyaltyCode);
  return `${cleanOrigin}/?hotel=${encodeURIComponent(hotelId)}&loyalty=${encodeURIComponent(code)}`;
}

export function buildLoyaltyShareMessage(params: {
  hotelName: string;
  loyaltyCode: string;
  tierPricesText: string[];
  shareUrl: string;
  remainingUses: number;
  maxUses: number;
  lang: 'ar' | 'en';
}): string {
  if (params.lang === 'en') {
    const enLabels = ['1st stay', '2nd stay', '3rd stay'];
    const tierLines = params.tierPricesText.map(
      (priceText, idx) =>
        `• ${enLabels[idx] ?? `Stay #${idx + 1}`}: ${priceText} / night`
    );

    return [
      `Loyalty Card from ${params.hotelName}`,
      '',
      'Loyalty Card with a 10% discount that renews with every reception stay:',
      ...tierLines,
      '',
      `Code: ${params.loyaltyCode}`,
      `Remaining: ${params.remainingUses} of ${params.maxUses} · Open validity`,
      '',
      'Valid for direct reception bookings only. This loyalty card is reserved for guests who take good care of the unit.',
      '',
      `Register now: ${params.shareUrl}`,
    ].join('\n');
  }

  const arLabels = ['الأولى', 'الثانية', 'الثالثة'];
  const tierLines = params.tierPricesText.map(
    (priceText, idx) =>
      `• ${arLabels[idx] ?? `المرة ${idx + 1}`}: ${priceText} لليلة`
  );

  return [
    `بطاقة ولاء من ${params.hotelName}`,
    '',
    'بطاقة ولاء بخصم 10% يتجدد مع كل إقامة عند الحجز عبر الاستقبال:',
    ...tierLines,
    '',
    `الكود: ${params.loyaltyCode}`,
    `المتبقي: ${params.remainingUses} من ${params.maxUses} · صلاحية مفتوحة`,
    '',
    'تنطبق على الحجز المباشر عبر الاستقبال فقط، وبطاقة الولاء لضيوفنا الحريصين على سلامة الوحدة.',
    '',
    `سجّل الآن: ${params.shareUrl}`,
  ].join('\n');
}
