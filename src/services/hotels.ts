import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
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
  HotelManagementAccount,
  HotelPrivateInfo,
  HotelRecord,
  HotelStatus,
  HotelWithPrivate,
  ShiftPeriodSettings,
} from '../types/guest';
import {
  normalizeCardBadgeShape,
  sanitizeCardBadgeDataUrl,
} from '../utils/badgeImage';
import {
  EmailConflictError,
  hashEmailAddress,
  isValidEmailFormat,
  isValidEmailHash,
  normalizeEmail,
  withTimeout,
  type EmailRegistryKind,
} from '../utils/emailRegistry';
import {
  buildWeeklyShiftScheduleId,
  createEmptyWeekAssignments,
  DEFAULT_SHIFT_PERIOD_SETTINGS,
  getDayOfWeekFromDateKey,
  getWeekDateRange,
  getWeekDatesList,
  normalizeShiftPeriodSettings,
  toLocalDateKey,
} from '../utils/attendanceRules';
import {
  DEFAULT_WELCOME_TEMPLATE_TEXT_AR,
  DEFAULT_WELCOME_TEMPLATE_TEXT_EN,
  normalizeHotelPhoneToWhatsApp,
  WELCOME_MESSAGE_MAX_LENGTH,
} from '../utils/documentRules';

import {
  DEFAULT_HOTEL_TERMS_AR,
  DEFAULT_HOTEL_TERMS_EN,
  HOTEL_TERMS_MAX_LENGTH,
  resolveHotelTermsText,
} from '../utils/hotelTerms';
import { normalizeArchivedEfficiencyStats } from '../utils/hotelStats';
import { normalizeHotelRooms } from '../utils/hotelRooms';

export const HOTELS_COLLECTION = 'hotels';
export const EMAIL_REGISTRY_COLLECTION = 'email_registry';
const FIRESTORE_OP_TIMEOUT_MS = 15000;

export const DEFAULT_WELCOME_TEMPLATE_AR = DEFAULT_WELCOME_TEMPLATE_TEXT_AR;
export const DEFAULT_WELCOME_TEMPLATE_EN = DEFAULT_WELCOME_TEMPLATE_TEXT_EN;

export {
  DEFAULT_HOTEL_TERMS_AR,
  DEFAULT_HOTEL_TERMS_EN,
  HOTEL_TERMS_MAX_LENGTH,
  resolveHotelTermsText,
};

function parseTimestamp(raw: unknown): Date | null {
  if (raw instanceof Timestamp) return raw.toDate();
  if (
    raw &&
    typeof raw === 'object' &&
    'toDate' in raw &&
    typeof (raw as { toDate: unknown }).toDate === 'function'
  ) {
    return (raw as { toDate: () => Date }).toDate();
  }
  return null;
}

function mapSnapshotToHotel(id: string, data: DocumentData): HotelRecord {
  const statusRaw = data.status;
  const status: HotelStatus =
    statusRaw === 'approved' || statusRaw === 'suspended' ? statusRaw : 'pending';
  return {
    id: typeof data.id === 'string' ? data.id : id,
    name: typeof data.name === 'string' ? data.name : '',
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    status,
    isActive: data.isActive === true,
    expiresAt: parseTimestamp(data.expiresAt),
    createdAt: parseTimestamp(data.createdAt),
    updatedAt: parseTimestamp(data.updatedAt),
    termsText: typeof data.termsText === 'string' ? data.termsText : '',
    welcomeTemplate: typeof data.welcomeTemplate === 'string' ? data.welcomeTemplate : '',
    cardBadgeImage: sanitizeCardBadgeDataUrl(data.cardBadgeImage),
    cardBadgeShape: normalizeCardBadgeShape(data.cardBadgeShape),
    shiftSettings: data.shiftSettings
      ? normalizeShiftPeriodSettings(data.shiftSettings)
      : undefined,
    archivedStats: data.archivedStats
      ? normalizeArchivedEfficiencyStats(data.archivedStats)
      : null,
    rooms: normalizeHotelRooms(data.rooms),
  };
}

function mapPrivateInfo(data: DocumentData | undefined): Partial<HotelPrivateInfo> {
  if (!data) return {};
  return {
    email: typeof data.email === 'string' ? data.email : '',
    ownerEmail: typeof data.ownerEmail === 'string' ? data.ownerEmail : '',
    receptionPhone: typeof data.receptionPhone === 'string' ? data.receptionPhone : '',
  };
}

function generateHotelId(): string {
  const timePart = Date.now().toString(36);
  const randPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 6)
      : Math.random().toString(36).slice(2, 8);
  return `hotel_${timePart}_${randPart}`;
}

async function checkEmailRegistryCollision(
  normalizedEmail: string,
  options?: {
    disallowedHotelEmails?: string[];
    rejectSameAsHotel?: boolean;
    allowSameOwnerHotelUid?: string;
  }
): Promise<{ emailHash: string; alreadyReservedBySameOwner: boolean }> {
  const disallowedSet = new Set(
    (options?.disallowedHotelEmails ?? [])
      .map((item) => normalizeEmail(item))
      .filter(Boolean)
  );
  if (disallowedSet.has(normalizedEmail)) {
    throw new EmailConflictError(
      options?.rejectSameAsHotel ? 'same_as_hotel' : 'hotel_exists'
    );
  }

  const emailHash = await hashEmailAddress(normalizedEmail);
  const regSnap = await withTimeout(
    getDoc(doc(db, EMAIL_REGISTRY_COLLECTION, emailHash)),
    FIRESTORE_OP_TIMEOUT_MS,
    'Email verification request timed out.'
  );

  if (regSnap.exists()) {
    const data = regSnap.data();
    const rawKind = data?.kind as EmailRegistryKind | undefined;
    if (
      options?.allowSameOwnerHotelUid &&
      rawKind === 'hotel' &&
      data?.ownerUid === options.allowSameOwnerHotelUid
    ) {
      return { emailHash, alreadyReservedBySameOwner: true };
    }
    throw new EmailConflictError(
      rawKind === 'management' ? 'management_exists' : 'hotel_exists'
    );
  }

  return { emailHash, alreadyReservedBySameOwner: false };
}

/**
 * Idempotently backfills `/email_registry/{emailHash}` for legacy hotels owned by the current user
 * so previously registered hotel emails are also protected against duplicates globally.
 */
export async function ensureHotelEmailRegistered(
  hotel: HotelWithPrivate,
  ownerUid: string
): Promise<void> {
  if (!hotel.email || hotel.ownerUid !== ownerUid) return;
  const normalized = normalizeEmail(hotel.email);
  if (!isValidEmailFormat(normalized)) return;

  try {
    const emailHash = await hashEmailAddress(normalized);
    const ref = doc(db, EMAIL_REGISTRY_COLLECTION, emailHash);
    const snap = await getDoc(ref);
    if (snap.exists()) return;
    await setDoc(ref, {
      id: emailHash,
      kind: 'hotel' as const,
      hotelId: hotel.id,
      ownerUid,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal background backfill
  }
}

export async function registerHotel(params: {
  name: string;
  receptionPhone: string;
  email: string;
  ownerUid: string;
  ownerEmail: string;
  termsText?: string;
  rooms?: string[];
  existingOwnerEmails?: string[];
}): Promise<HotelWithPrivate> {
  const cleanName = params.name.trim().slice(0, 150);
  if (!cleanName) {
    throw new Error('Hotel name is required.');
  }

  const normalizedPhone = normalizeHotelPhoneToWhatsApp(params.receptionPhone);
  if (normalizedPhone.length < 7 || normalizedPhone.length > 25) {
    throw new Error('Valid reception mobile number is required (7-25 digits).');
  }

  const cleanEmail = normalizeEmail(params.email);
  if (!isValidEmailFormat(cleanEmail)) {
    throw new Error('Valid email address is required.');
  }

  const { emailHash, alreadyReservedBySameOwner } = await checkEmailRegistryCollision(
    cleanEmail,
    {
      disallowedHotelEmails: params.existingOwnerEmails,
      rejectSameAsHotel: false,
      allowSameOwnerHotelUid: params.ownerUid,
    }
  );

  const cleanOwnerEmail = normalizeEmail(params.ownerEmail) || cleanEmail;
  const cleanTermsText = (params.termsText ?? '').trim().slice(0, HOTEL_TERMS_MAX_LENGTH);
  const cleanRooms = normalizeHotelRooms(params.rooms);
  const id = generateHotelId();
  const path = `${HOTELS_COLLECTION}/${id}`;

  const hotelPayload = {
    id,
    name: cleanName,
    ownerUid: params.ownerUid,
    status: 'pending' as const,
    isActive: false,
    expiresAt: null,
    termsText: cleanTermsText,
    rooms: cleanRooms,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const privatePayload = {
    hotelId: id,
    ownerUid: params.ownerUid,
    email: cleanEmail,
    emailHash,
    ownerEmail: cleanOwnerEmail,
    receptionPhone: normalizedPhone,
    updatedAt: serverTimestamp(),
  };

  const registryPayload = {
    id: emailHash,
    kind: 'hotel' as const,
    hotelId: id,
    ownerUid: params.ownerUid,
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, HOTELS_COLLECTION, id), hotelPayload);
    batch.set(doc(db, HOTELS_COLLECTION, id, 'private', 'info'), privatePayload);
    if (!alreadyReservedBySameOwner) {
      batch.set(doc(db, EMAIL_REGISTRY_COLLECTION, emailHash), registryPayload);
    }
    await withTimeout(
      batch.commit(),
      FIRESTORE_OP_TIMEOUT_MS,
      'Hotel registration request timed out.'
    );

    return {
      id,
      name: cleanName,
      ownerUid: params.ownerUid,
      status: 'pending',
      isActive: false,
      expiresAt: null,
      termsText: cleanTermsText,
      rooms: cleanRooms,
      createdAt: new Date(),
      updatedAt: new Date(),
      email: cleanEmail,
      ownerEmail: cleanOwnerEmail,
      receptionPhone: normalizedPhone,
    };
  } catch (error) {
    if (error instanceof EmailConflictError) {
      throw error;
    }
    // Check if commit failed due to a concurrent email reservation race condition
    try {
      const postCheck = await getDoc(doc(db, EMAIL_REGISTRY_COLLECTION, emailHash));
      if (postCheck.exists()) {
        const rawKind = postCheck.data()?.kind as EmailRegistryKind | undefined;
        throw new EmailConflictError(
          rawKind === 'management' ? 'management_exists' : 'hotel_exists'
        );
      }
    } catch (recheckErr) {
      if (recheckErr instanceof EmailConflictError) {
        throw recheckErr;
      }
    }
    if (error instanceof Error && error.name === 'OperationTimeoutError') {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

function mapManagementAccount(data: DocumentData): HotelManagementAccount {
  return {
    hotelId: typeof data.hotelId === 'string' ? data.hotelId : '',
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    email: typeof data.email === 'string' ? data.email : '',
    emailHash: typeof data.emailHash === 'string' ? data.emailHash : '',
    passwordHash: typeof data.passwordHash === 'string' ? data.passwordHash : '',
    createdAt: parseTimestamp(data.createdAt),
    updatedAt: parseTimestamp(data.updatedAt),
  };
}

export async function getHotelManagementAccount(
  hotelId: string
): Promise<HotelManagementAccount | null> {
  const path = `${HOTELS_COLLECTION}/${hotelId}/private/management`;
  try {
    const snap = await withTimeout(
      getDoc(doc(db, HOTELS_COLLECTION, hotelId, 'private', 'management')),
      FIRESTORE_OP_TIMEOUT_MS,
      'Loading management account timed out.'
    );
    if (!snap.exists()) {
      return null;
    }
    const account = mapManagementAccount(snap.data());
    if (!account.email || !account.passwordHash) {
      return null;
    }
    return account;
  } catch (error) {
    if (error instanceof Error && error.name === 'OperationTimeoutError') {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Finds an existing management account across all hotels owned by the same user,
 * preferring the active hotel first so multi-hotel owners only need one Management login.
 */
export async function findOwnerManagementAccount(
  preferredHotelId: string,
  allOwnerHotelIds: readonly string[]
): Promise<{ hotelId: string; account: HotelManagementAccount } | null> {
  const candidateIds = Array.from(
    new Set([preferredHotelId, ...allOwnerHotelIds].filter(Boolean))
  );
  for (const hid of candidateIds) {
    const existing = await getHotelManagementAccount(hid);
    if (existing) {
      return { hotelId: hid, account: existing };
    }
  }
  return null;
}

async function requestServerPasswordHash(password: string): Promise<string> {
  const response = await withTimeout(
    fetch('/api/management-auth/hash', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    }),
    FIRESTORE_OP_TIMEOUT_MS,
    'Password hashing request timed out.'
  );

  const payload = (await response.json().catch(() => null)) as {
    passwordHash?: unknown;
    message?: unknown;
  } | null;

  if (!response.ok || !payload || typeof payload.passwordHash !== 'string') {
    throw new Error(
      typeof payload?.message === 'string'
        ? payload.message
        : 'Failed to secure management password.'
    );
  }

  return payload.passwordHash;
}

async function requestServerPasswordVerify(
  password: string,
  passwordHash: string
): Promise<boolean> {
  const response = await withTimeout(
    fetch('/api/management-auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password, passwordHash }),
    }),
    FIRESTORE_OP_TIMEOUT_MS,
    'Password verification request timed out.'
  );

  const payload = (await response.json().catch(() => null)) as {
    valid?: unknown;
    code?: unknown;
    message?: unknown;
  } | null;

  if (response.status === 429) {
    throw new Error(
      typeof payload?.message === 'string'
        ? payload.message
        : 'Too many sign-in attempts. Please wait a moment and try again.'
    );
  }

  if (!response.ok || !payload) {
    return false;
  }

  return payload.valid === true;
}

export async function registerHotelManagementAccount(params: {
  hotelId: string;
  ownerUid: string;
  email: string;
  password: string;
  disallowedHotelEmails: string[];
}): Promise<HotelManagementAccount> {
  const cleanEmail = normalizeEmail(params.email);
  if (!isValidEmailFormat(cleanEmail)) {
    throw new Error('Valid email address is required.');
  }
  if (params.password.length < 6 || params.password.length > 128) {
    throw new Error('Password must be at least 6 characters.');
  }

  const { emailHash } = await checkEmailRegistryCollision(cleanEmail, {
    disallowedHotelEmails: params.disallowedHotelEmails,
    rejectSameAsHotel: true,
  });

  const passwordHash = await requestServerPasswordHash(params.password);
  const path = `${HOTELS_COLLECTION}/${params.hotelId}/private/management`;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, HOTELS_COLLECTION, params.hotelId, 'private', 'management'), {
      hotelId: params.hotelId,
      ownerUid: params.ownerUid,
      email: cleanEmail,
      emailHash,
      passwordHash,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, EMAIL_REGISTRY_COLLECTION, emailHash), {
      id: emailHash,
      kind: 'management' as const,
      hotelId: params.hotelId,
      ownerUid: params.ownerUid,
      createdAt: serverTimestamp(),
    });

    await withTimeout(
      batch.commit(),
      FIRESTORE_OP_TIMEOUT_MS,
      'Management account registration timed out.'
    );

    const now = new Date();
    return {
      hotelId: params.hotelId,
      ownerUid: params.ownerUid,
      email: cleanEmail,
      emailHash,
      passwordHash,
      createdAt: now,
      updatedAt: now,
    };
  } catch (error) {
    if (error instanceof EmailConflictError) {
      throw error;
    }
    try {
      const postCheck = await getDoc(doc(db, EMAIL_REGISTRY_COLLECTION, emailHash));
      if (postCheck.exists()) {
        const rawKind = postCheck.data()?.kind as EmailRegistryKind | undefined;
        throw new EmailConflictError(
          rawKind === 'management' ? 'management_exists' : 'hotel_exists'
        );
      }
    } catch (recheckErr) {
      if (recheckErr instanceof EmailConflictError) {
        throw recheckErr;
      }
    }
    if (error instanceof Error && error.name === 'OperationTimeoutError') {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function verifyHotelManagementSignIn(params: {
  hotelId: string;
  email: string;
  password: string;
}): Promise<
  | { ok: true; account: HotelManagementAccount }
  | { ok: false; reason: 'not_registered' | 'invalid_credentials' }
> {
  const cleanEmail = normalizeEmail(params.email);
  if (!isValidEmailFormat(cleanEmail) || !params.password) {
    return { ok: false, reason: 'invalid_credentials' };
  }

  const account = await getHotelManagementAccount(params.hotelId);
  if (!account) {
    return { ok: false, reason: 'not_registered' };
  }

  if (normalizeEmail(account.email) !== cleanEmail) {
    return { ok: false, reason: 'invalid_credentials' };
  }

  const passwordValid = await requestServerPasswordVerify(
    params.password,
    account.passwordHash
  );
  if (!passwordValid) {
    return { ok: false, reason: 'invalid_credentials' };
  }

  return { ok: true, account };
}

async function hydrateHotelsWithPrivateInfo(
  hotels: HotelRecord[]
): Promise<HotelWithPrivate[]> {
  const results = await Promise.all(
    hotels.map(async (hotel) => {
      try {
        const privSnap = await getDoc(
          doc(db, HOTELS_COLLECTION, hotel.id, 'private', 'info')
        );
        const priv = mapPrivateInfo(privSnap.exists() ? privSnap.data() : undefined);
        return {
          ...hotel,
          email: priv.email,
          ownerEmail: priv.ownerEmail,
          receptionPhone: priv.receptionPhone,
        };
      } catch {
        return hotel;
      }
    })
  );
  return results;
}

export function subscribeToOwnerHotels(
  ownerUid: string,
  onData: (hotels: HotelWithPrivate[]) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  let active = true;
  let version = 0;
  const q = query(collection(db, HOTELS_COLLECTION), where('ownerUid', '==', ownerUid));
  const unsubscribe = onSnapshot(
    q,
    (snapshot) => {
      const currentVersion = ++version;
      const baseList = snapshot.docs
        .map((d) => mapSnapshotToHotel(d.id, d.data()))
        .sort((a, b) => {
          const ta = a.createdAt?.getTime() ?? Date.now();
          const tb = b.createdAt?.getTime() ?? Date.now();
          return tb - ta;
        });

      onData(baseList);

      if (baseList.length === 0) return;

      void hydrateHotelsWithPrivateInfo(baseList).then((hydrated) => {
        if (active && currentVersion === version) {
          onData(hydrated);
        }
      });
    },
    (error) => {
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.LIST, HOTELS_COLLECTION);
    }
  );
  return () => {
    active = false;
    unsubscribe();
  };
}

export function subscribeToAllHotelsForAdmin(
  onData: (hotels: HotelWithPrivate[]) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  let active = true;
  let version = 0;
  const unsubscribe = onSnapshot(
    collection(db, HOTELS_COLLECTION),
    (snapshot) => {
      const currentVersion = ++version;
      const baseList = snapshot.docs
        .map((d) => mapSnapshotToHotel(d.id, d.data()))
        .sort((a, b) => {
          const ta = a.createdAt?.getTime() ?? Date.now();
          const tb = b.createdAt?.getTime() ?? Date.now();
          return tb - ta;
        });

      onData(baseList);

      if (baseList.length === 0) return;

      void hydrateHotelsWithPrivateInfo(baseList).then((hydrated) => {
        if (active && currentVersion === version) {
          onData(hydrated);
        }
      });
    },
    (error) => {
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.LIST, HOTELS_COLLECTION);
    }
  );
  return () => {
    active = false;
    unsubscribe();
  };
}

export function subscribeToHotelById(
  hotelId: string,
  onData: (hotel: HotelRecord | null) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  const path = `${HOTELS_COLLECTION}/${hotelId}`;
  return onSnapshot(
    doc(db, HOTELS_COLLECTION, hotelId),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      onData(mapSnapshotToHotel(snapshot.id, snapshot.data()));
    },
    (error) => {
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function approveOrRenewHotel(
  hotelId: string,
  durationDays: number,
  currentExpiresAt?: Date | null
): Promise<void> {
  const path = `${HOTELS_COLLECTION}/${hotelId}`;
  const now = new Date();
  const baseDate =
    currentExpiresAt && currentExpiresAt.getTime() > now.getTime()
      ? currentExpiresAt
      : now;
  const nextExpiry = new Date(baseDate.getTime() + durationDays * 24 * 60 * 60 * 1000);

  try {
    await updateDoc(doc(db, HOTELS_COLLECTION, hotelId), {
      status: 'approved',
      isActive: true,
      expiresAt: Timestamp.fromDate(nextExpiry),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function suspendHotel(hotelId: string): Promise<void> {
  const path = `${HOTELS_COLLECTION}/${hotelId}`;
  try {
    await updateDoc(doc(db, HOTELS_COLLECTION, hotelId), {
      status: 'suspended',
      isActive: false,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function reactivateHotel(hotelId: string): Promise<void> {
  const path = `${HOTELS_COLLECTION}/${hotelId}`;
  try {
    await updateDoc(doc(db, HOTELS_COLLECTION, hotelId), {
      status: 'approved',
      isActive: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateHotelTerms(
  hotelId: string,
  termsText: string
): Promise<void> {
  const path = `${HOTELS_COLLECTION}/${hotelId}`;
  const cleanTerms = termsText.trim().slice(0, HOTEL_TERMS_MAX_LENGTH);
  try {
    await updateDoc(doc(db, HOTELS_COLLECTION, hotelId), {
      termsText: cleanTerms,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateHotelWelcomeTemplate(
  hotelId: string,
  welcomeTemplate: string
): Promise<void> {
  const path = `${HOTELS_COLLECTION}/${hotelId}`;
  const cleanTemplate = welcomeTemplate.trim().slice(0, WELCOME_MESSAGE_MAX_LENGTH);
  try {
    await updateDoc(doc(db, HOTELS_COLLECTION, hotelId), {
      welcomeTemplate: cleanTemplate,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateHotelCardBadge(
  hotelId: string,
  cardBadgeImage: string | null,
  cardBadgeShape: CardBadgeShape
): Promise<void> {
  const path = `${HOTELS_COLLECTION}/${hotelId}`;
  const cleanImage = sanitizeCardBadgeDataUrl(cardBadgeImage);
  const cleanShape = normalizeCardBadgeShape(cardBadgeShape) ?? 'square';
  try {
    await updateDoc(doc(db, HOTELS_COLLECTION, hotelId), {
      cardBadgeImage: cleanImage,
      cardBadgeShape: cleanImage ? cleanShape : null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateHotelShiftSettings(
  hotelId: string,
  shiftSettings: ShiftPeriodSettings
): Promise<ShiftPeriodSettings> {
  const path = `${HOTELS_COLLECTION}/${hotelId}`;
  const normalized = normalizeShiftPeriodSettings(shiftSettings);
  try {
    await updateDoc(doc(db, HOTELS_COLLECTION, hotelId), {
      shiftSettings: normalized,
      updatedAt: serverTimestamp(),
    });
    return normalized;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateHotelRooms(
  hotelId: string,
  rooms: readonly string[]
): Promise<string[]> {
  const path = `${HOTELS_COLLECTION}/${hotelId}`;
  const normalized = normalizeHotelRooms(rooms);
  try {
    await updateDoc(doc(db, HOTELS_COLLECTION, hotelId), {
      rooms: normalized,
      updatedAt: serverTimestamp(),
    });
    return normalized;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteHotel(hotelId: string): Promise<void> {
  const path = `${HOTELS_COLLECTION}/${hotelId}`;
  try {
    const [infoSnap, mgmtSnap] = await Promise.all([
      getDoc(doc(db, HOTELS_COLLECTION, hotelId, 'private', 'info')).catch(() => null),
      getDoc(doc(db, HOTELS_COLLECTION, hotelId, 'private', 'management')).catch(() => null),
    ]);

    const hashesToDelete = new Set<string>();
    if (infoSnap?.exists()) {
      const infoData = infoSnap.data();
      if (typeof infoData.emailHash === 'string' && isValidEmailHash(infoData.emailHash)) {
        hashesToDelete.add(infoData.emailHash);
      } else if (typeof infoData.email === 'string' && isValidEmailFormat(infoData.email)) {
        hashesToDelete.add(await hashEmailAddress(infoData.email));
      }
    }
    if (mgmtSnap?.exists()) {
      const mgmtData = mgmtSnap.data();
      if (typeof mgmtData.emailHash === 'string' && isValidEmailHash(mgmtData.emailHash)) {
        hashesToDelete.add(mgmtData.emailHash);
      } else if (typeof mgmtData.email === 'string' && isValidEmailFormat(mgmtData.email)) {
        hashesToDelete.add(await hashEmailAddress(mgmtData.email));
      }
    }

    const ownedRegistryHashes: string[] = [];
    for (const hash of hashesToDelete) {
      const regSnap = await getDoc(doc(db, EMAIL_REGISTRY_COLLECTION, hash)).catch(() => null);
      if (regSnap?.exists() && regSnap.data()?.hotelId === hotelId) {
        ownedRegistryHashes.push(hash);
      }
    }

    const batch = writeBatch(db);
    batch.delete(doc(db, HOTELS_COLLECTION, hotelId, 'private', 'info'));
    if (mgmtSnap?.exists()) {
      batch.delete(doc(db, HOTELS_COLLECTION, hotelId, 'private', 'management'));
    }
    batch.delete(doc(db, HOTELS_COLLECTION, hotelId));
    for (const hash of ownedRegistryHashes) {
      batch.delete(doc(db, EMAIL_REGISTRY_COLLECTION, hash));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export const DEMO_HOTEL_ID = 'demo_hotel_1';
export const DEMO_HOTEL_EMAIL = 'demo-hotel-1@mahli.app';
export const DEMO_HOTEL_FIREBASE_PASSWORD = 'MahliDemo#111';

export async function ensureDemoHotelProvisioned(params: {
  ownerUid: string;
  ownerEmail: string;
  lang: 'ar' | 'en';
}): Promise<void> {
  const hotelRef = doc(db, HOTELS_COLLECTION, DEMO_HOTEL_ID);
  const path = `${HOTELS_COLLECTION}/${DEMO_HOTEL_ID}`;

  try {
    const existing = await withTimeout(
      getDoc(hotelRef),
      FIRESTORE_OP_TIMEOUT_MS,
      'Demo hotel lookup timed out.'
    );
    if (existing.exists()) {
      return;
    }

    const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    const hotelName =
      params.lang === 'en' ? 'Oqi Demo Hotel' : 'فندق أُقي التجريبي';
    const termsText =
      params.lang === 'en' ? DEFAULT_HOTEL_TERMS_EN : DEFAULT_HOTEL_TERMS_AR;
    const welcomeTemplate =
      params.lang === 'en'
        ? DEFAULT_WELCOME_TEMPLATE_EN
        : DEFAULT_WELCOME_TEMPLATE_AR;
    const demoEmailHash = await hashEmailAddress(DEMO_HOTEL_EMAIL);
    const regSnap = await getDoc(doc(db, EMAIL_REGISTRY_COLLECTION, demoEmailHash)).catch(
      () => null
    );

    const batch = writeBatch(db);
    batch.set(hotelRef, {
      id: DEMO_HOTEL_ID,
      name: hotelName,
      ownerUid: params.ownerUid,
      status: 'approved',
      isActive: true,
      expiresAt: Timestamp.fromDate(expiresAt),
      termsText,
      welcomeTemplate,
      shiftSettings: DEFAULT_SHIFT_PERIOD_SETTINGS,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, HOTELS_COLLECTION, DEMO_HOTEL_ID, 'private', 'info'), {
      hotelId: DEMO_HOTEL_ID,
      ownerUid: params.ownerUid,
      email: DEMO_HOTEL_EMAIL,
      emailHash: demoEmailHash,
      ownerEmail: params.ownerEmail.trim() || DEMO_HOTEL_EMAIL,
      receptionPhone: '966500000001',
      updatedAt: serverTimestamp(),
    });
    if (!regSnap?.exists()) {
      batch.set(doc(db, EMAIL_REGISTRY_COLLECTION, demoEmailHash), {
        id: demoEmailHash,
        kind: 'hotel' as const,
        hotelId: DEMO_HOTEL_ID,
        ownerUid: params.ownerUid,
        createdAt: serverTimestamp(),
      });
    }
    await withTimeout(
      batch.commit(),
      FIRESTORE_OP_TIMEOUT_MS,
      'Demo hotel setup timed out.'
    );

    // Seed initial sample staff in a follow-up batch so subcollection rules see the committed parent hotel
    const sampleStaff = [
      {
        id: 'emp_demo_1',
        fullName: params.lang === 'en' ? 'Saad Al-Harbi' : 'سعد عبدالله الحربي',
        nationalId: '1045123456',
        mobileNumber: '966501112233',
        department: 'reception',
        jobTitle: params.lang === 'en' ? 'Front Desk Agent' : 'موظف استقبال',
        shiftType: 'morning',
        shiftStart: '07:00',
        shiftEnd: '15:00',
      },
      {
        id: 'emp_demo_2',
        fullName: params.lang === 'en' ? 'Fahad Al-Qahtani' : 'فهد ناصر القحطاني',
        nationalId: '2099887766',
        mobileNumber: '966507778899',
        department: 'housekeeping',
        jobTitle: params.lang === 'en' ? 'Housekeeping Supervisor' : 'مشرف نظافة',
        shiftType: 'evening',
        shiftStart: '15:00',
        shiftEnd: '23:00',
      },
      {
        id: 'emp_demo_3',
        fullName: params.lang === 'en' ? 'Khalid Al-Salem' : 'خالد محمد السالم',
        nationalId: '1088765432',
        mobileNumber: '966504445566',
        department: 'security',
        jobTitle: params.lang === 'en' ? 'Night Security Officer' : 'مسؤول أمن ليلي',
        shiftType: 'night',
        shiftStart: '23:00',
        shiftEnd: '07:00',
      },
    ];

    const empBatch = writeBatch(db);
    for (const emp of sampleStaff) {
      empBatch.set(
        doc(db, HOTELS_COLLECTION, DEMO_HOTEL_ID, 'employees', emp.id),
        {
          id: emp.id,
          hotelId: DEMO_HOTEL_ID,
          ownerUid: params.ownerUid,
          fullName: emp.fullName,
          nationalId: emp.nationalId,
          mobileNumber: emp.mobileNumber,
          department: emp.department,
          jobTitle: emp.jobTitle,
          shiftType: emp.shiftType,
          shiftStart: emp.shiftStart,
          shiftEnd: emp.shiftEnd,
          workDays: [0, 1, 2, 3, 4, 5, 6],
          annualLeaveEntitlement: 21,
          annualLeaveUsed: 0,
          annualLeaveYear: 2026,
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      );
    }

    const todayKey = toLocalDateKey(new Date());
    const { startKey, endKey } = getWeekDateRange(todayKey);
    const weekDays = getWeekDatesList(startKey);
    const schedId = buildWeeklyShiftScheduleId(startKey);
    const demoAssignments = createEmptyWeekAssignments(startKey);
    for (const { dateKey } of weekDays) {
      const dow = getDayOfWeekFromDateKey(dateKey);
      if (dow === 5) {
        demoAssignments[dateKey] = {
          morning: ['emp_demo_3'],
          evening: ['emp_demo_2'],
        };
      } else {
        demoAssignments[dateKey] = {
          morning: ['emp_demo_1'],
          evening: ['emp_demo_2', 'emp_demo_3'],
        };
      }
    }

    empBatch.set(doc(db, HOTELS_COLLECTION, DEMO_HOTEL_ID, 'schedules', schedId), {
      id: schedId,
      hotelId: DEMO_HOTEL_ID,
      ownerUid: params.ownerUid,
      weekStartKey: startKey,
      weekEndKey: endKey,
      status: 'approved',
      shifts: DEFAULT_SHIFT_PERIOD_SETTINGS,
      assignments: demoAssignments,
      approvedAt: serverTimestamp(),
      approvedByName: hotelName,
      approvedByEmail: params.ownerEmail.trim() || DEMO_HOTEL_EMAIL,
      approvedByUid: params.ownerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await empBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

