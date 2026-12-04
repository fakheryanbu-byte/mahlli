import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  CardBadgeShape,
  CheckinPassportData,
  CheckinSessionRecord,
  CheckinSessionStatus,
  GuestCardOccasion,
  GuestFormData,
  HotelRecord,
  LoyaltyCardRecord,
} from '../types/guest';
import {
  normalizeCardBadgeShape,
  sanitizeCardBadgeDataUrl,
} from '../utils/badgeImage';
import {
  buildCheckinPassportData,
  calculateDiscountPercent,
  resolveNationalityForDocumentType,
  WELCOME_MESSAGE_MAX_LENGTH,
} from '../utils/documentRules';
import {
  calculateLoyaltyStepPricing,
  generateLoyaltyCode,
  isBookingEligibleForLoyalty,
  isValidLoyaltyCodeFormat,
  LOYALTY_DISCOUNT_PERCENT,
  LOYALTY_MAX_USES,
  normalizeLoyaltyCode,
  partitionHotelGuestDataForClear,
} from '../utils/loyaltyRules';
import {
  computeHotelEfficiencyStats,
  mergeArchivedEfficiencyStats,
  normalizeArchivedEfficiencyStats,
} from '../utils/hotelStats';
import { withTimeout } from '../utils/emailRegistry';
import {
  LOYALTY_CARDS_COLLECTION,
  mapSnapshotToLoyaltyCard,
} from './loyaltyCards';

export const CHECKIN_SESSIONS_COLLECTION = 'checkin_sessions';
const HOTELS_COLLECTION = 'hotels';
export const GIFT_NOTE_MAX_LENGTH = 240;

const VALID_CARD_OCCASIONS: ReadonlySet<GuestCardOccasion> = new Set([
  'classic',
  'family',
  'honeymoon',
  'business',
  'celebration',
]);

function normalizeCardOccasion(raw: unknown): GuestCardOccasion | null {
  if (typeof raw === 'string' && VALID_CARD_OCCASIONS.has(raw as GuestCardOccasion)) {
    return raw as GuestCardOccasion;
  }
  return null;
}

function parseTimestamp(raw: unknown): Date | null {
  if (raw instanceof Timestamp) {
    return raw.toDate();
  }
  if (
    raw &&
    typeof raw === 'object' &&
    'toDate' in raw &&
    typeof (raw as { toDate: unknown }).toDate === 'function'
  ) {
    return (raw as { toDate: () => Date }).toDate();
  }
  if (typeof raw === 'string' || typeof raw === 'number') {
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

function mapSnapshotToSession(id: string, data: DocumentData): CheckinSessionRecord {
  return {
    id: typeof data.id === 'string' ? data.id : id,
    hotelId: typeof data.hotelId === 'string' ? data.hotelId : '',
    hotelName: typeof data.hotelName === 'string' ? data.hotelName : '',
    hotelOwnerUid: typeof data.hotelOwnerUid === 'string' ? data.hotelOwnerUid : '',
    guestName: typeof data.guestName === 'string' ? data.guestName : '',
    nationality: resolveNationalityForDocumentType(
      ((data.passportData as CheckinPassportData | undefined)?.documentType ?? 'unknown'),
      typeof data.nationality === 'string' ? data.nationality : ''
    ),
    passportData: (data.passportData ?? {}) as CheckinPassportData,
    status: (data.status === 'approved'
      ? 'approved'
      : data.status === 'cancelled'
        ? 'cancelled'
        : 'pending') as CheckinSessionStatus,
    roomNumber: typeof data.roomNumber === 'string' ? data.roomNumber : null,
    welcomeMessage: typeof data.welcomeMessage === 'string' ? data.welcomeMessage : null,
    roomPrice: typeof data.roomPrice === 'number' ? data.roomPrice : null,
    discountedPrice: typeof data.discountedPrice === 'number' ? data.discountedPrice : null,
    discountPercent: typeof data.discountPercent === 'number' ? data.discountPercent : null,
    breakfastIncluded:
      typeof data.breakfastIncluded === 'boolean' ? data.breakfastIncluded : null,
    cardOccasion: normalizeCardOccasion(data.cardOccasion),
    giftNote: typeof data.giftNote === 'string' && data.giftNote.trim() ? data.giftNote.trim() : null,
    cardBadgeImage: sanitizeCardBadgeDataUrl(data.cardBadgeImage),
    cardBadgeShape: normalizeCardBadgeShape(data.cardBadgeShape),
    issuedLoyaltyCode:
      typeof data.issuedLoyaltyCode === 'string' && data.issuedLoyaltyCode.trim()
        ? data.issuedLoyaltyCode.trim()
        : null,
    issuedLoyaltyMaxUses:
      typeof data.issuedLoyaltyMaxUses === 'number' ? data.issuedLoyaltyMaxUses : null,
    appliedLoyaltyCode:
      typeof data.appliedLoyaltyCode === 'string' && data.appliedLoyaltyCode.trim()
        ? data.appliedLoyaltyCode.trim()
        : null,
    appliedLoyaltyReferencePrice:
      typeof data.appliedLoyaltyReferencePrice === 'number'
        ? data.appliedLoyaltyReferencePrice
        : null,
    appliedLoyaltyIssuerName:
      typeof data.appliedLoyaltyIssuerName === 'string' &&
      data.appliedLoyaltyIssuerName.trim()
        ? data.appliedLoyaltyIssuerName.trim()
        : null,
    appliedLoyaltyUseNumber:
      typeof data.appliedLoyaltyUseNumber === 'number'
        ? data.appliedLoyaltyUseNumber
        : null,
    loyaltyCardRevoked: data.loyaltyCardRevoked === true,
    createdAt: parseTimestamp(data.createdAt),
    approvedAt: parseTimestamp(data.approvedAt),
    cancelledAt: parseTimestamp(data.cancelledAt),
  };
}

function generateSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const rand = Math.random().toString(36).slice(2, 12);
  return `sess_${Date.now()}_${rand}`;
}

export async function createCheckinSession(
  form: GuestFormData,
  hotel: HotelRecord,
  appliedLoyaltyCard?: LoyaltyCardRecord | null
): Promise<string> {
  const sessionId = generateSessionId();
  const path = `${CHECKIN_SESSIONS_COLLECTION}/${sessionId}`;

  // Loyalty cards apply strictly to reception bookings (never online OTA bookings)
  const eligibleLoyaltyCard =
    isBookingEligibleForLoyalty(form.bookingSource) &&
    appliedLoyaltyCard &&
    appliedLoyaltyCard.hotelId === hotel.id &&
    appliedLoyaltyCard.isActive &&
    appliedLoyaltyCard.usedCount < appliedLoyaltyCard.maxUses
      ? appliedLoyaltyCard
      : null;

  const payload = {
    id: sessionId,
    hotelId: hotel.id,
    hotelName: hotel.name,
    hotelOwnerUid: hotel.ownerUid,
    guestName: form.fullName.trim().slice(0, 200),
    nationality: resolveNationalityForDocumentType(form.documentType, form.nationality).slice(0, 120),
    passportData: buildCheckinPassportData(form),
    status: 'pending' as const,
    roomNumber: null,
    welcomeMessage: null,
    roomPrice: null,
    discountedPrice: null,
    discountPercent: null,
    breakfastIncluded: false,
    issuedLoyaltyCode: null,
    issuedLoyaltyMaxUses: null,
    appliedLoyaltyCode: eligibleLoyaltyCard ? eligibleLoyaltyCard.code : null,
    appliedLoyaltyReferencePrice: eligibleLoyaltyCard
      ? eligibleLoyaltyCard.referencePrice
      : null,
    appliedLoyaltyIssuerName: eligibleLoyaltyCard
      ? eligibleLoyaltyCard.issuerGuestName.slice(0, 120)
      : null,
    appliedLoyaltyUseNumber: eligibleLoyaltyCard
      ? Math.min(eligibleLoyaltyCard.maxUses, eligibleLoyaltyCard.usedCount + 1)
      : null,
    createdAt: serverTimestamp(),
    approvedAt: null,
  };

  try {
    await setDoc(doc(db, CHECKIN_SESSIONS_COLLECTION, sessionId), payload);
    return sessionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function mergeCheckinSessionState(
  prev: CheckinSessionRecord | null,
  next: CheckinSessionRecord | null
): CheckinSessionRecord | null {
  if (!next) {
    if (prev && (prev.status === 'approved' || prev.status === 'cancelled')) {
      return prev;
    }
    return null;
  }
  if (
    prev &&
    prev.id === next.id &&
    (prev.status === 'approved' || prev.status === 'cancelled') &&
    next.status === 'pending'
  ) {
    return prev;
  }
  return next;
}

export async function getCheckinSessionFromServer(
  sessionId: string
): Promise<CheckinSessionRecord | null> {
  const path = `${CHECKIN_SESSIONS_COLLECTION}/${sessionId}`;
  const sessionRef = doc(db, CHECKIN_SESSIONS_COLLECTION, sessionId);
  try {
    const snapshot = await getDocFromServer(sessionRef);
    if (!snapshot.exists()) {
      return null;
    }
    return mapSnapshotToSession(snapshot.id, snapshot.data());
  } catch (serverError) {
    const code =
      typeof serverError === 'object' && serverError !== null && 'code' in serverError
        ? String((serverError as { code?: unknown }).code)
        : '';
    if (code === 'permission-denied') {
      handleFirestoreError(serverError, OperationType.GET, path);
    }
    try {
      const fallbackSnap = await getDoc(sessionRef);
      if (!fallbackSnap.exists()) {
        return null;
      }
      return mapSnapshotToSession(fallbackSnap.id, fallbackSnap.data());
    } catch (fallbackError) {
      handleFirestoreError(fallbackError, OperationType.GET, path);
    }
  }
}

export function subscribeToCheckinSession(
  sessionId: string,
  onUpdate: (session: CheckinSessionRecord | null) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  const path = `${CHECKIN_SESSIONS_COLLECTION}/${sessionId}`;
  return onSnapshot(
    doc(db, CHECKIN_SESSIONS_COLLECTION, sessionId),
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(mapSnapshotToSession(snapshot.id, snapshot.data()));
    },
    (error) => {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (onError) onError(error);
      if (code === 'permission-denied' || !onError) {
        handleFirestoreError(error, OperationType.GET, path);
      }
    }
  );
}

export function subscribeToHotelCheckinSessions(
  hotelId: string,
  hotelOwnerUid: string,
  onData: (sessions: CheckinSessionRecord[], newlyAddedPendingIds: string[]) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  let isInitialSnapshot = true;
  const q = query(
    collection(db, CHECKIN_SESSIONS_COLLECTION),
    where('hotelOwnerUid', '==', hotelOwnerUid)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const sessions = snapshot.docs
        .map((d) => mapSnapshotToSession(d.id, d.data()))
        .filter((s) => s.hotelId === hotelId)
        .sort((a, b) => {
          const timeA = a.createdAt?.getTime() ?? Date.now();
          const timeB = b.createdAt?.getTime() ?? Date.now();
          return timeB - timeA;
        });

      const newlyAddedPendingIds: string[] = [];
      if (!isInitialSnapshot) {
        for (const change of snapshot.docChanges()) {
          if (change.type === 'added') {
            const data = change.doc.data();
            if (data.hotelId === hotelId && data.status === 'pending') {
              newlyAddedPendingIds.push(change.doc.id);
            }
          }
        }
      }
      isInitialSnapshot = false;
      onData(sessions, newlyAddedPendingIds);
    },
    (error) => {
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.LIST, CHECKIN_SESSIONS_COLLECTION);
    }
  );
}

export async function approveCheckinSession(
  sessionId: string,
  roomNumber: string,
  welcomeMessage: string,
  roomPrice: number,
  discountedPrice: number,
  breakfastIncluded = false,
  cardOccasion: GuestCardOccasion = 'classic',
  giftNote = '',
  cardBadgeImage: string | null = null,
  cardBadgeShape: CardBadgeShape | null = null
): Promise<void> {
  const trimmedRoom = roomNumber.trim().slice(0, 40);
  if (!trimmedRoom) {
    throw new Error('Room number is required.');
  }
  const trimmedWelcome = welcomeMessage.trim().slice(0, WELCOME_MESSAGE_MAX_LENGTH);
  if (!trimmedWelcome) {
    throw new Error('Welcome message is required.');
  }
  const cleanRoomPrice = Math.round(roomPrice * 100) / 100;
  const cleanDiscountedPrice = Math.round(discountedPrice * 100) / 100;
  const discountPercent = calculateDiscountPercent(cleanRoomPrice, cleanDiscountedPrice);
  if (discountPercent === null) {
    throw new Error('Valid room price and discounted price are required.');
  }
  const cleanOccasion: GuestCardOccasion =
    normalizeCardOccasion(cardOccasion) ?? 'classic';
  const cleanGiftNote = giftNote.trim().slice(0, GIFT_NOTE_MAX_LENGTH);
  const cleanBadgeImage = sanitizeCardBadgeDataUrl(cardBadgeImage);
  const cleanBadgeShape = cleanBadgeImage
    ? (normalizeCardBadgeShape(cardBadgeShape) ?? 'square')
    : null;

  const path = `${CHECKIN_SESSIONS_COLLECTION}/${sessionId}`;
  const sessionRef = doc(db, CHECKIN_SESSIONS_COLLECTION, sessionId);

  try {
    await withTimeout(
      runTransaction(db, async (tx) => {
      const sessionSnap = await tx.get(sessionRef);
      if (!sessionSnap.exists()) {
        throw new Error('Check-in session not found.');
      }

      const sessionData = sessionSnap.data();
      const bookingSource = sessionData.passportData?.bookingSource as
        | CheckinPassportData['bookingSource']
        | undefined;
      const isReceptionBooking = isBookingEligibleForLoyalty(bookingSource);

      const rawAppliedCode =
        typeof sessionData.appliedLoyaltyCode === 'string'
          ? normalizeLoyaltyCode(sessionData.appliedLoyaltyCode)
          : '';
      const shouldRedeemLoyalty =
        isReceptionBooking && isValidLoyaltyCodeFormat(rawAppliedCode);

      let redeemedUseNumber: number | null = null;
      let redeemedCardRef: ReturnType<typeof doc> | null = null;
      let redeemedCardMaxUses = LOYALTY_MAX_USES;
      let redeemedCardRefPrice: number | null = null;
      let redeemedCardDiscountPercent = LOYALTY_DISCOUNT_PERCENT;
      let nextUsedCount = 0;
      let nextIsActive = true;

      if (shouldRedeemLoyalty) {
        redeemedCardRef = doc(db, LOYALTY_CARDS_COLLECTION, rawAppliedCode);
        const cardSnap = await tx.get(redeemedCardRef);
        if (!cardSnap.exists()) {
          throw new Error('LOYALTY_CARD_NOT_FOUND');
        }
        const cardData = cardSnap.data();
        const cardHotelId = typeof cardData.hotelId === 'string' ? cardData.hotelId : '';
        const maxUses =
          typeof cardData.maxUses === 'number' ? Math.floor(cardData.maxUses) : LOYALTY_MAX_USES;
        const usedCount =
          typeof cardData.usedCount === 'number' ? Math.floor(cardData.usedCount) : 0;

        if (cardHotelId !== sessionData.hotelId) {
          throw new Error('LOYALTY_CARD_WRONG_HOTEL');
        }
        if (cardData.isActive !== true || usedCount >= maxUses) {
          throw new Error('LOYALTY_CARD_EXHAUSTED');
        }

        nextUsedCount = usedCount + 1;
        nextIsActive = nextUsedCount < maxUses;
        redeemedUseNumber = nextUsedCount;
        redeemedCardMaxUses = maxUses;
        redeemedCardRefPrice =
          typeof cardData.referencePrice === 'number' && Number.isFinite(cardData.referencePrice)
            ? cardData.referencePrice
            : null;
        redeemedCardDiscountPercent =
          typeof cardData.discountPercent === 'number' &&
          Number.isFinite(cardData.discountPercent) &&
          cardData.discountPercent > 0 &&
          cardData.discountPercent < 100
            ? cardData.discountPercent
            : LOYALTY_DISCOUNT_PERCENT;
      }

      const lockedLoyaltyPricing =
        shouldRedeemLoyalty && redeemedCardRefPrice !== null && redeemedUseNumber !== null
          ? calculateLoyaltyStepPricing(
              redeemedCardRefPrice,
              redeemedUseNumber,
              redeemedCardDiscountPercent
            )
          : null;
      const finalRoomPrice = lockedLoyaltyPricing
        ? lockedLoyaltyPricing.originalPrice
        : cleanRoomPrice;
      const finalDiscountedPrice = lockedLoyaltyPricing
        ? lockedLoyaltyPricing.discountedPrice
        : cleanDiscountedPrice;
      const finalDiscountPercent = lockedLoyaltyPricing
        ? lockedLoyaltyPricing.discountPercent
        : discountPercent;

      // Issue a fresh 3-use loyalty card ONLY for reception bookings that did NOT redeem an existing loyalty card.
      // Bookings redeeming an existing card continue tracking that exact card with its decremented remaining uses (3->2->1->0).
      let issuedCode: string | null = null;
      let issuedCardRef: ReturnType<typeof doc> | null = null;
      if (isReceptionBooking && !shouldRedeemLoyalty && finalDiscountedPrice > 0) {
        for (let attempt = 0; attempt < 4; attempt += 1) {
          const candidate = generateLoyaltyCode();
          if (candidate === rawAppliedCode) continue;
          const candidateRef = doc(db, LOYALTY_CARDS_COLLECTION, candidate);
          const candidateSnap = await tx.get(candidateRef);
          if (!candidateSnap.exists()) {
            issuedCode = candidate;
            issuedCardRef = candidateRef;
            break;
          }
        }
      }

      const displayLoyaltyCode = shouldRedeemLoyalty ? rawAppliedCode : issuedCode;
      const displayLoyaltyMaxUses = shouldRedeemLoyalty
        ? redeemedCardMaxUses
        : issuedCode
          ? LOYALTY_MAX_USES
          : null;

      const updatePayload: Record<string, unknown> = {
        roomNumber: trimmedRoom,
        welcomeMessage: trimmedWelcome,
        roomPrice: finalRoomPrice,
        discountedPrice: finalDiscountedPrice,
        discountPercent: finalDiscountPercent,
        breakfastIncluded: Boolean(breakfastIncluded),
        cardOccasion: cleanOccasion,
        giftNote: cleanGiftNote || null,
        issuedLoyaltyCode: displayLoyaltyCode,
        issuedLoyaltyMaxUses: displayLoyaltyMaxUses,
        appliedLoyaltyUseNumber: redeemedUseNumber,
        status: 'approved',
        approvedAt: serverTimestamp(),
      };
      if (redeemedCardRefPrice !== null) {
        updatePayload.appliedLoyaltyReferencePrice = redeemedCardRefPrice;
      }
      if (cleanBadgeImage) {
        updatePayload.cardBadgeImage = cleanBadgeImage;
        updatePayload.cardBadgeShape = cleanBadgeShape;
      }

      if (redeemedCardRef && redeemedUseNumber !== null) {
        tx.update(redeemedCardRef, {
          usedCount: nextUsedCount,
          isActive: nextIsActive,
          updatedAt: serverTimestamp(),
        });
      }

      if (issuedCardRef && issuedCode) {
        const cleanHotelId =
          typeof sessionData.hotelId === 'string' ? sessionData.hotelId : '';
        const cleanHotelName =
          typeof sessionData.hotelName === 'string' && sessionData.hotelName.trim()
            ? sessionData.hotelName.trim().slice(0, 150)
            : 'Hotel';
        const cleanOwnerUid =
          typeof sessionData.hotelOwnerUid === 'string' ? sessionData.hotelOwnerUid : '';
        const cleanIssuerName =
          typeof sessionData.guestName === 'string' && sessionData.guestName.trim()
            ? sessionData.guestName.trim().slice(0, 120)
            : 'Guest';

        tx.set(issuedCardRef, {
          code: issuedCode,
          hotelId: cleanHotelId,
          hotelName: cleanHotelName,
          ownerUid: cleanOwnerUid,
          sourceSessionId: sessionId,
          issuerGuestName: cleanIssuerName,
          referencePrice: cleanDiscountedPrice,
          discountPercent: LOYALTY_DISCOUNT_PERCENT,
          maxUses: LOYALTY_MAX_USES,
          usedCount: 0,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(sessionRef, updatePayload);
      }),
      20000,
      'Approval request timed out. Please check your connection and try again.'
    );
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'LOYALTY_CARD_EXHAUSTED' ||
        error.message === 'LOYALTY_CARD_NOT_FOUND' ||
        error.message === 'LOYALTY_CARD_WRONG_HOTEL')
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateApprovedWelcomeMessage(
  sessionId: string,
  welcomeMessage: string
): Promise<void> {
  const trimmedWelcome = welcomeMessage.trim().slice(0, WELCOME_MESSAGE_MAX_LENGTH);
  if (!trimmedWelcome) {
    throw new Error('Welcome message is required.');
  }

  const path = `${CHECKIN_SESSIONS_COLLECTION}/${sessionId}`;
  try {
    await updateDoc(doc(db, CHECKIN_SESSIONS_COLLECTION, sessionId), {
      welcomeMessage: trimmedWelcome,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelCheckinSession(sessionId: string): Promise<void> {
  const path = `${CHECKIN_SESSIONS_COLLECTION}/${sessionId}`;
  try {
    await updateDoc(doc(db, CHECKIN_SESSIONS_COLLECTION, sessionId), {
      status: 'cancelled',
      cancelledAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface ClearHotelGuestDataResult {
  deletedSessionsCount: number;
  retainedSessionsCount: number;
  deletedLoyaltyCardsCount: number;
  retainedLoyaltyCardsCount: number;
}

export async function clearHotelCheckinSessions(
  hotelId: string,
  hotelOwnerUid: string
): Promise<ClearHotelGuestDataResult> {
  const cleanHotelId = hotelId.trim();
  const cleanOwnerUid = hotelOwnerUid.trim();
  if (!cleanHotelId || !cleanOwnerUid) {
    return {
      deletedSessionsCount: 0,
      retainedSessionsCount: 0,
      deletedLoyaltyCardsCount: 0,
      retainedLoyaltyCardsCount: 0,
    };
  }

  try {
    const sessionsQuery = query(
      collection(db, CHECKIN_SESSIONS_COLLECTION),
      where('hotelOwnerUid', '==', cleanOwnerUid)
    );
    const cardsQuery = query(
      collection(db, LOYALTY_CARDS_COLLECTION),
      where('ownerUid', '==', cleanOwnerUid)
    );
    const hotelRef = doc(db, HOTELS_COLLECTION, cleanHotelId);

    const [sessionsSnap, cardsSnap, hotelSnap] = await Promise.all([
      getDocs(sessionsQuery),
      getDocs(cardsQuery),
      getDoc(hotelRef),
    ]);

    const sessionRefById = new Map<string, (typeof sessionsSnap.docs)[number]['ref']>();
    const hotelSessions: CheckinSessionRecord[] = [];
    for (const d of sessionsSnap.docs) {
      const data = d.data();
      if (data.hotelId !== cleanHotelId) continue;
      sessionRefById.set(d.id, d.ref);
      hotelSessions.push(mapSnapshotToSession(d.id, data));
    }

    const cardRefByCode = new Map<string, (typeof cardsSnap.docs)[number]['ref']>();
    const hotelCards: LoyaltyCardRecord[] = [];
    for (const d of cardsSnap.docs) {
      const data = d.data();
      if (data.hotelId !== cleanHotelId) continue;
      const mapped = mapSnapshotToLoyaltyCard(d.id, data);
      const normCode = normalizeLoyaltyCode(mapped.code) || d.id;
      cardRefByCode.set(normCode, d.ref);
      hotelCards.push(mapped);
    }

    const partition = partitionHotelGuestDataForClear(hotelSessions, hotelCards);
    if (
      partition.deletableSessions.length === 0 &&
      partition.deletableLoyaltyCards.length === 0
    ) {
      return {
        deletedSessionsCount: 0,
        retainedSessionsCount: partition.retainedSessions.length,
        deletedLoyaltyCardsCount: 0,
        retainedLoyaltyCardsCount: partition.retainedLoyaltyCards.length,
      };
    }

    const hotelExists = hotelSnap.exists();
    let runningArchivedStats = hotelExists
      ? normalizeArchivedEfficiencyStats(hotelSnap.data()?.archivedStats)
      : normalizeArchivedEfficiencyStats(null);

    const commitChunk = async (
      chunkSessions: CheckinSessionRecord[],
      chunkCards: LoyaltyCardRecord[]
    ) => {
      if (chunkSessions.length === 0 && chunkCards.length === 0) return;

      const delta = computeHotelEfficiencyStats(chunkSessions, chunkCards);
      const nextArchivedStats = mergeArchivedEfficiencyStats(
        runningArchivedStats,
        delta
      );

      const batch = writeBatch(db);
      for (const session of chunkSessions) {
        const ref = sessionRefById.get(session.id);
        if (ref) batch.delete(ref);
      }
      for (const card of chunkCards) {
        const normCode = normalizeLoyaltyCode(card.code) || card.code;
        const ref = cardRefByCode.get(normCode);
        if (ref) batch.delete(ref);
      }
      if (hotelExists) {
        batch.update(hotelRef, {
          archivedStats: nextArchivedStats,
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      runningArchivedStats = nextArchivedStats;
    };

    // Group deletable sessions with their corresponding deletable loyalty card so each
    // batch stays well under Firestore's 20-document rule lookup limit and archives stats atomically.
    const deletableCardByCode = new Map<string, LoyaltyCardRecord>();
    const cardGroupSessions = new Map<string, CheckinSessionRecord[]>();
    const sourceSessionToCardCode = new Map<string, string>();

    for (const card of partition.deletableLoyaltyCards) {
      const normCode = normalizeLoyaltyCode(card.code) || card.code;
      deletableCardByCode.set(normCode, card);
      cardGroupSessions.set(normCode, []);
      if (card.sourceSessionId.trim()) {
        sourceSessionToCardCode.set(card.sourceSessionId.trim(), normCode);
      }
    }

    const orphanLoyaltyCodeSessions: CheckinSessionRecord[] = [];
    const plainSessions: CheckinSessionRecord[] = [];

    for (const session of partition.deletableSessions) {
      const issuedCode = normalizeLoyaltyCode(session.issuedLoyaltyCode);
      const appliedCode = normalizeLoyaltyCode(session.appliedLoyaltyCode);
      const matchedCode =
        (issuedCode && deletableCardByCode.has(issuedCode) ? issuedCode : '') ||
        (appliedCode && deletableCardByCode.has(appliedCode) ? appliedCode : '') ||
        sourceSessionToCardCode.get(session.id) ||
        '';

      if (matchedCode) {
        cardGroupSessions.get(matchedCode)?.push(session);
      } else if (issuedCode || appliedCode) {
        orphanLoyaltyCodeSessions.push(session);
      } else {
        plainSessions.push(session);
      }
    }

    // 1. Commit exhausted/revoked loyalty card groups (max 6 cards & 200 writes per batch)
    const MAX_LOYALTY_CARDS_PER_BATCH = 6;
    const MAX_LOYALTY_WRITES_PER_BATCH = 200;
    let batchCards: LoyaltyCardRecord[] = [];
    let batchSessions: CheckinSessionRecord[] = [];

    for (const [normCode, card] of deletableCardByCode.entries()) {
      const linkedSessions = cardGroupSessions.get(normCode) ?? [];
      const wouldExceedCards = batchCards.length + 1 > MAX_LOYALTY_CARDS_PER_BATCH;
      const wouldExceedWrites =
        batchCards.length + batchSessions.length + 1 + linkedSessions.length >
        MAX_LOYALTY_WRITES_PER_BATCH;

      if ((wouldExceedCards || wouldExceedWrites) && (batchCards.length > 0 || batchSessions.length > 0)) {
        await commitChunk(batchSessions, batchCards);
        batchCards = [];
        batchSessions = [];
      }

      batchCards.push(card);
      batchSessions.push(...linkedSessions);
    }
    if (batchCards.length > 0 || batchSessions.length > 0) {
      await commitChunk(batchSessions, batchCards);
    }

    // 2. Commit any deletable sessions referencing missing/orphan loyalty codes (max 6 per batch for rule lookups)
    const ORPHAN_BATCH_LIMIT = 6;
    for (let i = 0; i < orphanLoyaltyCodeSessions.length; i += ORPHAN_BATCH_LIMIT) {
      await commitChunk(
        orphanLoyaltyCodeSessions.slice(i, i + ORPHAN_BATCH_LIMIT),
        []
      );
    }

    // 3. Commit plain sessions without loyalty codes (up to 400 per batch, zero loyalty lookups)
    const PLAIN_BATCH_LIMIT = 400;
    for (let i = 0; i < plainSessions.length; i += PLAIN_BATCH_LIMIT) {
      await commitChunk(plainSessions.slice(i, i + PLAIN_BATCH_LIMIT), []);
    }

    return {
      deletedSessionsCount: partition.deletableSessions.length,
      retainedSessionsCount: partition.retainedSessions.length,
      deletedLoyaltyCardsCount: partition.deletableLoyaltyCards.length,
      retainedLoyaltyCardsCount: partition.retainedLoyaltyCards.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, CHECKIN_SESSIONS_COLLECTION);
  }
}

export function subscribeToAllCheckinSessionsForAdmin(
  onUpdate: (sessions: CheckinSessionRecord[]) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, CHECKIN_SESSIONS_COLLECTION),
    (snapshot) => {
      const list = snapshot.docs.map((d) => mapSnapshotToSession(d.id, d.data()));
      onUpdate(list);
    },
    (error) => {
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, CHECKIN_SESSIONS_COLLECTION);
    }
  );
}
