import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { LoyaltyCardRecord } from '../types/guest';
import {
  isValidLoyaltyCodeFormat,
  LOYALTY_DISCOUNT_PERCENT,
  LOYALTY_MAX_USES,
  normalizeLoyaltyCode,
} from '../utils/loyaltyRules';

export const LOYALTY_CARDS_COLLECTION = 'loyalty_cards';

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

export function mapSnapshotToLoyaltyCard(
  code: string,
  data: DocumentData
): LoyaltyCardRecord {
  const maxUses =
    typeof data.maxUses === 'number' && Number.isFinite(data.maxUses)
      ? Math.max(1, Math.floor(data.maxUses))
      : LOYALTY_MAX_USES;
  const usedCount =
    typeof data.usedCount === 'number' && Number.isFinite(data.usedCount)
      ? Math.max(0, Math.floor(data.usedCount))
      : 0;

  return {
    code: typeof data.code === 'string' ? data.code : code,
    hotelId: typeof data.hotelId === 'string' ? data.hotelId : '',
    hotelName: typeof data.hotelName === 'string' ? data.hotelName : '',
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    sourceSessionId:
      typeof data.sourceSessionId === 'string' ? data.sourceSessionId : '',
    issuerGuestName:
      typeof data.issuerGuestName === 'string' ? data.issuerGuestName : '',
    referencePrice:
      typeof data.referencePrice === 'number' && Number.isFinite(data.referencePrice)
        ? data.referencePrice
        : 0,
    discountPercent:
      typeof data.discountPercent === 'number' && Number.isFinite(data.discountPercent)
        ? Math.floor(data.discountPercent)
        : LOYALTY_DISCOUNT_PERCENT,
    maxUses,
    usedCount,
    isActive: data.isActive === true && usedCount < maxUses,
    createdAt: parseTimestamp(data.createdAt),
    updatedAt: parseTimestamp(data.updatedAt),
  };
}

export type LoyaltyValidationFailureReason =
  | 'invalid_format'
  | 'not_found'
  | 'wrong_hotel'
  | 'exhausted'
  | 'inactive';

export type LoyaltyValidationResult =
  | { ok: true; card: LoyaltyCardRecord }
  | { ok: false; reason: LoyaltyValidationFailureReason };

export async function validateLoyaltyCardForHotel(
  rawCode: string,
  hotelId: string
): Promise<LoyaltyValidationResult> {
  const code = normalizeLoyaltyCode(rawCode);
  if (!isValidLoyaltyCodeFormat(code)) {
    return { ok: false, reason: 'invalid_format' };
  }

  const path = `${LOYALTY_CARDS_COLLECTION}/${code}`;
  const cardRef = doc(db, LOYALTY_CARDS_COLLECTION, code);
  try {
    let snap;
    try {
      snap = await getDocFromServer(cardRef);
    } catch (serverErr) {
      const errCode =
        typeof serverErr === 'object' && serverErr !== null && 'code' in serverErr
          ? String((serverErr as { code?: unknown }).code)
          : '';
      if (errCode === 'permission-denied') {
        throw serverErr;
      }
      snap = await getDoc(cardRef);
    }
    if (!snap.exists()) {
      return { ok: false, reason: 'not_found' };
    }
    const card = mapSnapshotToLoyaltyCard(snap.id, snap.data());
    if (card.hotelId !== hotelId) {
      return { ok: false, reason: 'wrong_hotel' };
    }
    if (card.usedCount >= card.maxUses) {
      return { ok: false, reason: 'exhausted' };
    }
    if (!card.isActive) {
      return { ok: false, reason: 'inactive' };
    }
    return { ok: true, card };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeToLoyaltyCard(
  rawCode: string,
  onUpdate: (card: LoyaltyCardRecord | null) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  const code = normalizeLoyaltyCode(rawCode);
  if (!isValidLoyaltyCodeFormat(code)) {
    onUpdate(null);
    return () => {};
  }

  const path = `${LOYALTY_CARDS_COLLECTION}/${code}`;
  return onSnapshot(
    doc(db, LOYALTY_CARDS_COLLECTION, code),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(mapSnapshotToLoyaltyCard(snap.id, snap.data()));
    },
    (error) => {
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeToHotelLoyaltyCards(
  hotelId: string,
  ownerUid: string,
  onUpdate: (cardsByCode: Record<string, LoyaltyCardRecord>) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, LOYALTY_CARDS_COLLECTION),
    where('ownerUid', '==', ownerUid)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const map: Record<string, LoyaltyCardRecord> = {};
      snapshot.docs.forEach((docSnap) => {
        const card = mapSnapshotToLoyaltyCard(docSnap.id, docSnap.data());
        if (card.hotelId === hotelId) {
          map[card.code] = card;
        }
      });
      onUpdate(map);
    },
    (error) => {
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, LOYALTY_CARDS_COLLECTION);
    }
  );
}

export function subscribeToAllLoyaltyCardsForAdmin(
  onUpdate: (cards: LoyaltyCardRecord[]) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, LOYALTY_CARDS_COLLECTION),
    (snapshot) => {
      const list = snapshot.docs.map((docSnap) =>
        mapSnapshotToLoyaltyCard(docSnap.id, docSnap.data())
      );
      onUpdate(list);
    },
    (error) => {
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, LOYALTY_CARDS_COLLECTION);
    }
  );
}

export async function revokeLoyaltyCard(
  rawCode: string,
  sessionId?: string | null
): Promise<void> {
  const code = normalizeLoyaltyCode(rawCode);
  if (!isValidLoyaltyCodeFormat(code)) {
    throw new Error('LOYALTY_CARD_NOT_FOUND');
  }

  const cardPath = `${LOYALTY_CARDS_COLLECTION}/${code}`;
  const cardRef = doc(db, LOYALTY_CARDS_COLLECTION, code);
  const cleanSessionId = typeof sessionId === 'string' && sessionId.trim() ? sessionId.trim() : null;
  const sessionRef = cleanSessionId ? doc(db, 'checkin_sessions', cleanSessionId) : null;

  try {
    await runTransaction(db, async (tx) => {
      const cardSnap = await tx.get(cardRef);
      const sessionSnap = sessionRef ? await tx.get(sessionRef) : null;

      if (cardSnap.exists()) {
        tx.update(cardRef, {
          isActive: false,
          updatedAt: serverTimestamp(),
        });
      }
      if (sessionRef && sessionSnap?.exists()) {
        tx.update(sessionRef, {
          loyaltyCardRevoked: true,
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, cardPath);
  }
}
