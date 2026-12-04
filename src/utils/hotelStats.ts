import type {
  CheckinSessionRecord,
  HotelArchivedEfficiencyStats,
  HotelRecord,
  LoyaltyCardRecord,
} from '../types/guest';
import { calculateLoyaltyStepPricing } from './loyaltyRules';

export interface HotelEfficiencyStats {
  loyaltyUsesCount: number;
  appUsesCount: number;
  guestsCount: number;
  loyaltyTotalAmount: number;
}

export const EMPTY_HOTEL_EFFICIENCY_STATS: HotelEfficiencyStats = {
  loyaltyUsesCount: 0,
  appUsesCount: 0,
  guestsCount: 0,
  loyaltyTotalAmount: 0,
};

function sanitizeNonNegativeInt(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0
    ? Math.floor(raw)
    : 0;
}

function sanitizeNonNegativeAmount(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0
    ? Math.round(raw * 100) / 100
    : 0;
}

export function normalizeArchivedEfficiencyStats(
  raw: unknown
): HotelArchivedEfficiencyStats {
  if (!raw || typeof raw !== 'object') {
    return { ...EMPTY_HOTEL_EFFICIENCY_STATS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    loyaltyUsesCount: sanitizeNonNegativeInt(obj.loyaltyUsesCount),
    appUsesCount: sanitizeNonNegativeInt(obj.appUsesCount),
    guestsCount: sanitizeNonNegativeInt(obj.guestsCount),
    loyaltyTotalAmount: sanitizeNonNegativeAmount(obj.loyaltyTotalAmount),
  };
}

export function mergeArchivedEfficiencyStats(
  base: HotelArchivedEfficiencyStats | null | undefined,
  delta: HotelEfficiencyStats
): HotelArchivedEfficiencyStats {
  const cleanBase = normalizeArchivedEfficiencyStats(base);
  return {
    loyaltyUsesCount: cleanBase.loyaltyUsesCount + sanitizeNonNegativeInt(delta.loyaltyUsesCount),
    appUsesCount: cleanBase.appUsesCount + sanitizeNonNegativeInt(delta.appUsesCount),
    guestsCount: cleanBase.guestsCount + sanitizeNonNegativeInt(delta.guestsCount),
    loyaltyTotalAmount:
      Math.round(
        (cleanBase.loyaltyTotalAmount + sanitizeNonNegativeAmount(delta.loyaltyTotalAmount)) * 100
      ) / 100,
  };
}

/**
 * Counts the total number of individual guests included in a check-in session:
 * 1 primary guest + accompanying family members (for family register) or separate companions.
 */
export function countSessionGuests(session: CheckinSessionRecord): number {
  const pd = session.passportData;
  if (!pd) return 1;

  if (pd.documentType === 'family_register') {
    const rawAccompanying = Array.isArray(pd.accompanyingMemberIds)
      ? pd.accompanyingMemberIds
      : [];
    const primaryId = pd.primaryMemberId ?? null;
    const uniqueAccompanying = new Set(
      rawAccompanying.filter(
        (id) => typeof id === 'string' && id.trim().length > 0 && id !== primaryId
      )
    );
    return 1 + uniqueAccompanying.size;
  }

  const companionsCount = Array.isArray(pd.companions) ? pd.companions.length : 0;
  return 1 + companionsCount;
}

function getApprovedSessionAmount(session: CheckinSessionRecord): number {
  if (
    typeof session.discountedPrice === 'number' &&
    Number.isFinite(session.discountedPrice) &&
    session.discountedPrice > 0
  ) {
    return session.discountedPrice;
  }
  if (
    typeof session.roomPrice === 'number' &&
    Number.isFinite(session.roomPrice) &&
    session.roomPrice > 0
  ) {
    return session.roomPrice;
  }
  return 0;
}

/**
 * Computes the 4 live efficiency counters for a single hotel:
 * 1. Loyalty card usage count (redemptions)
 * 2. Customer app usage count (total check-in submissions, including reconciled loyalty history)
 * 3. Total guests registered through the app (main guests + companions/accompanying family)
 * 4. Cumulative total amount (SAR) of all bookings involving loyalty cards:
 *    - Every approved booking where a new loyalty card is issued on the guest's card (initial amount)
 *    - Every subsequent redemption of that card (by the same guest or another guest)
 *    - Every new customer's loyalty card booking added cumulatively
 *    - Reconciled from `/loyalty_cards` if older check-in sessions were cleared so totals never drop to 0.
 */
export function computeHotelEfficiencyStats(
  sessions: readonly CheckinSessionRecord[],
  loyaltyCards: readonly LoyaltyCardRecord[],
  archivedStats?: HotelArchivedEfficiencyStats | null
): HotelEfficiencyStats {
  let approvedLoyaltyRedemptions = 0;
  let guestsCount = 0;
  let loyaltyAmountSum = 0;

  const approvedSessionIds = new Set<string>();
  const redeemedCountByCode = new Map<string, number>();
  const redeemedUseNumbersByCode = new Map<string, Set<number>>();

  for (const session of sessions) {
    if (session.status !== 'cancelled') {
      guestsCount += countSessionGuests(session);
    }

    if (session.status !== 'approved') continue;

    approvedSessionIds.add(session.id);

    const appliedCode =
      typeof session.appliedLoyaltyCode === 'string'
        ? session.appliedLoyaltyCode.trim()
        : '';
    const issuedCode =
      typeof session.issuedLoyaltyCode === 'string'
        ? session.issuedLoyaltyCode.trim()
        : '';

    if (appliedCode.length > 0) {
      approvedLoyaltyRedemptions += 1;
      redeemedCountByCode.set(
        appliedCode,
        (redeemedCountByCode.get(appliedCode) ?? 0) + 1
      );
      if (
        typeof session.appliedLoyaltyUseNumber === 'number' &&
        Number.isInteger(session.appliedLoyaltyUseNumber) &&
        session.appliedLoyaltyUseNumber >= 1
      ) {
        let useSet = redeemedUseNumbersByCode.get(appliedCode);
        if (!useSet) {
          useSet = new Set<number>();
          redeemedUseNumbersByCode.set(appliedCode, useSet);
        }
        useSet.add(session.appliedLoyaltyUseNumber);
      }
    }

    if (appliedCode.length > 0 || issuedCode.length > 0) {
      loyaltyAmountSum += getApprovedSessionAmount(session);
    }
  }

  let cardsUsedCount = 0;
  let missingHistoricalSessions = 0;

  for (const card of loyaltyCards) {
    const cardUsed =
      typeof card.usedCount === 'number' &&
      Number.isFinite(card.usedCount) &&
      card.usedCount > 0
        ? Math.floor(card.usedCount)
        : 0;
    cardsUsedCount += cardUsed;

    const validRefPrice =
      typeof card.referencePrice === 'number' &&
      Number.isFinite(card.referencePrice) &&
      card.referencePrice > 0
        ? card.referencePrice
        : 0;

    // If the initial check-in session that issued this loyalty card was cleared,
    // still include its initial booking amount (card.referencePrice) in the cumulative total.
    const hasInitialSession =
      typeof card.sourceSessionId === 'string' &&
      card.sourceSessionId.trim().length > 0 &&
      approvedSessionIds.has(card.sourceSessionId.trim());

    if (!hasInitialSession) {
      if (validRefPrice > 0) {
        loyaltyAmountSum += validRefPrice;
      }
      missingHistoricalSessions += 1;
    }

    // If any redemption sessions of this loyalty card were cleared,
    // reconstruct their exact step-discounted amounts without double-counting live sessions.
    const existingRedemptionsForCode = redeemedCountByCode.get(card.code) ?? 0;
    if (cardUsed > existingRedemptionsForCode) {
      const trackedUseNumbers =
        redeemedUseNumbersByCode.get(card.code) ?? new Set<number>();
      let remainingToReconstruct = cardUsed - existingRedemptionsForCode;

      for (
        let useNum = 1;
        useNum <= cardUsed && remainingToReconstruct > 0;
        useNum += 1
      ) {
        if (trackedUseNumbers.has(useNum)) continue;
        if (validRefPrice > 0) {
          const stepPricing = calculateLoyaltyStepPricing(
            validRefPrice,
            useNum,
            card.discountPercent
          );
          if (stepPricing) {
            loyaltyAmountSum += stepPricing.discountedPrice;
          }
        }
        remainingToReconstruct -= 1;
        missingHistoricalSessions += 1;
      }
    }
  }

  const cleanArchived = normalizeArchivedEfficiencyStats(archivedStats);

  return {
    loyaltyUsesCount:
      Math.max(approvedLoyaltyRedemptions, cardsUsedCount) +
      cleanArchived.loyaltyUsesCount,
    appUsesCount:
      sessions.length + missingHistoricalSessions + cleanArchived.appUsesCount,
    guestsCount:
      guestsCount + missingHistoricalSessions + cleanArchived.guestsCount,
    loyaltyTotalAmount:
      Math.round((loyaltyAmountSum + cleanArchived.loyaltyTotalAmount) * 100) / 100,
  };
}

/**
 * Aggregates live efficiency counters per hotelId in a single pass for the App Owner Dashboard.
 */
export function groupEfficiencyStatsByHotel(
  sessions: readonly CheckinSessionRecord[],
  loyaltyCards: readonly LoyaltyCardRecord[],
  hotels?: readonly Pick<HotelRecord, 'id' | 'archivedStats'>[]
): Record<string, HotelEfficiencyStats> {
  const sessionsByHotel = new Map<string, CheckinSessionRecord[]>();
  const cardsByHotel = new Map<string, LoyaltyCardRecord[]>();
  const archivedByHotel = new Map<string, HotelArchivedEfficiencyStats>();
  const hotelIds = new Set<string>();

  if (hotels) {
    for (const hotel of hotels) {
      if (!hotel.id) continue;
      hotelIds.add(hotel.id);
      if (hotel.archivedStats) {
        archivedByHotel.set(
          hotel.id,
          normalizeArchivedEfficiencyStats(hotel.archivedStats)
        );
      }
    }
  }

  for (const session of sessions) {
    if (!session.hotelId) continue;
    hotelIds.add(session.hotelId);
    const list = sessionsByHotel.get(session.hotelId);
    if (list) {
      list.push(session);
    } else {
      sessionsByHotel.set(session.hotelId, [session]);
    }
  }

  for (const card of loyaltyCards) {
    if (!card.hotelId) continue;
    hotelIds.add(card.hotelId);
    const list = cardsByHotel.get(card.hotelId);
    if (list) {
      list.push(card);
    } else {
      cardsByHotel.set(card.hotelId, [card]);
    }
  }

  const result: Record<string, HotelEfficiencyStats> = {};
  for (const hotelId of hotelIds) {
    result[hotelId] = computeHotelEfficiencyStats(
      sessionsByHotel.get(hotelId) ?? [],
      cardsByHotel.get(hotelId) ?? [],
      archivedByHotel.get(hotelId)
    );
  }
  return result;
}

/**
 * Sums efficiency statistics across multiple hotels (e.g. for the App Owner Dashboard aggregate row).
 */
export function sumEfficiencyStats(
  statsList: readonly HotelEfficiencyStats[]
): HotelEfficiencyStats {
  let loyaltyUsesCount = 0;
  let appUsesCount = 0;
  let guestsCount = 0;
  let loyaltyTotalAmount = 0;

  for (const item of statsList) {
    loyaltyUsesCount += sanitizeNonNegativeInt(item.loyaltyUsesCount);
    appUsesCount += sanitizeNonNegativeInt(item.appUsesCount);
    guestsCount += sanitizeNonNegativeInt(item.guestsCount);
    loyaltyTotalAmount += sanitizeNonNegativeAmount(item.loyaltyTotalAmount);
  }

  return {
    loyaltyUsesCount,
    appUsesCount,
    guestsCount,
    loyaltyTotalAmount: Math.round(loyaltyTotalAmount * 100) / 100,
  };
}

