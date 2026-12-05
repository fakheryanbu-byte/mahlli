import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  deleteCurrentAuthUser,
  handleFirestoreError,
  OperationType,
  reauthenticateCurrentUser,
  signInHotelWithEmail,
} from '../lib/firebase';
import {
  hashEmailAddress,
  isValidEmailFormat,
  isValidEmailHash,
} from '../utils/emailRegistry';
import { DEMO_HOTEL_EMAIL, DEMO_HOTEL_ID } from './hotels';

const HOTELS_COLLECTION = 'hotels';
const CHECKIN_SESSIONS_COLLECTION = 'checkin_sessions';
const LOYALTY_CARDS_COLLECTION = 'loyalty_cards';
const HOTEL_SCHEDULES_COLLECTION = 'hotelSchedules';
const EMAIL_REGISTRY_COLLECTION = 'email_registry';
const DELETION_REQUESTS_COLLECTION = 'deletion_requests';

const HOTEL_SUBCOLLECTIONS = [
  'employees',
  'schedules',
  'attendance',
  'leave_requests',
  'shift_reports',
] as const;

const BATCH_DELETE_LIMIT = 400;

export const SUPPORT_CONTACT_EMAIL = 'Fakheryanbu@gmail.com';
export const DEVELOPER_DISPLAY_NAME_AR = 'منصة أُقي لإدارة الضيافة وتسجيل النزلاء';
export const DEVELOPER_DISPLAY_NAME_EN = 'Oqi Hospitality';

export type DeletionRequesterType = 'hotel_account' | 'guest_data';

export interface DeletionRequestRecord {
  id: string;
  requesterType: DeletionRequesterType;
  email: string;
  phone: string;
  hotelName: string;
  details: string;
  status: 'pending' | 'completed';
  createdAt: Date | null;
  completedAt: Date | null;
}

export interface PermanentAccountDeletionResult {
  deletedHotelsCount: number;
  deletedRecordsCount: number;
}

export class AccountDeletionError extends Error {
  readonly code:
    | 'NOT_SIGNED_IN'
    | 'DEMO_ACCOUNT_PROTECTED'
    | 'INVALID_INPUT'
    | 'REAUTH_FAILED'
    | 'DELETE_FAILED';

  constructor(
    code:
      | 'NOT_SIGNED_IN'
      | 'DEMO_ACCOUNT_PROTECTED'
      | 'INVALID_INPUT'
      | 'REAUTH_FAILED'
      | 'DELETE_FAILED',
    message: string
  ) {
    super(message);
    this.name = 'AccountDeletionError';
    this.code = code;
  }
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const fn = (value as { toDate?: () => Date }).toDate;
    if (typeof fn === 'function') return fn();
  }
  return null;
}

function generateRequestId(): string {
  const randomBytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(randomBytes);
  } else {
    for (let i = 0; i < randomBytes.length; i += 1) {
      randomBytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(randomBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `del_${hex}`;
}

export function clearLocalAccountCaches(hotelIds: readonly string[]): void {
  if (typeof window === 'undefined') return;
  try {
    for (const hotelId of hotelIds) {
      window.localStorage.removeItem(`mahli_hotel_cache_v1_${hotelId}`);
      window.sessionStorage.removeItem(`checkin_session_${hotelId}`);
      window.sessionStorage.removeItem(`mahli_mgmt_unlocked_${hotelId}`);
    }
    window.sessionStorage.removeItem('mahli_active_hotel_id');
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

async function commitChunkedDeletes(refs: readonly DocumentReference[]): Promise<number> {
  if (refs.length === 0) return 0;
  let deleted = 0;
  for (let i = 0; i < refs.length; i += BATCH_DELETE_LIMIT) {
    const chunk = refs.slice(i, i + BATCH_DELETE_LIMIT);
    const batch = writeBatch(db);
    for (const ref of chunk) {
      batch.delete(ref);
    }
    await batch.commit();
    deleted += chunk.length;
  }
  return deleted;
}

/**
 * Permanently deletes the signed-in hotel account and ALL associated Firestore data
 * (hotels, private contact/management records, email registry reservations, staff,
 * schedules, attendance, leave requests, shift reports, guest check-in sessions,
 * loyalty cards, and finally the Firebase Authentication user).
 *
 * Satisfies Apple App Store Guideline 5.1.1(v) and Google Play User Data Policy.
 */
export async function permanentlyDeleteSignedInHotelAccount(params: {
  password?: string;
}): Promise<PermanentAccountDeletionResult> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new AccountDeletionError('NOT_SIGNED_IN', 'No signed-in account found.');
  }

  if (currentUser.email?.toLowerCase() === DEMO_HOTEL_EMAIL) {
    throw new AccountDeletionError(
      'DEMO_ACCOUNT_PROTECTED',
      'The shared preview demo account cannot be deleted.'
    );
  }

  // Step 1: Verify identity via recent re-authentication BEFORE deleting any data.
  try {
    await reauthenticateCurrentUser(params.password);
  } catch (err) {
    const wrapped = new AccountDeletionError(
      'REAUTH_FAILED',
      err instanceof Error ? err.message : 'Re-authentication failed.'
    );
    (wrapped as unknown as { cause?: unknown }).cause = err;
    throw wrapped;
  }

  const uid = currentUser.uid;

  // Step 2: Gather all owned hotels and all associated documents while hotel ownership docs exist.
  const hotelsSnap = await getDocs(
    query(collection(db, HOTELS_COLLECTION), where('ownerUid', '==', uid))
  );

  const ownedHotelIds = hotelsSnap.docs
    .map((d) => d.id)
    .filter((id) => id !== DEMO_HOTEL_ID);

  if (hotelsSnap.docs.some((d) => d.id === DEMO_HOTEL_ID)) {
    throw new AccountDeletionError(
      'DEMO_ACCOUNT_PROTECTED',
      'The shared preview demo account cannot be deleted.'
    );
  }

  const postHotelDeleteRefs: DocumentReference[] = [];
  const hotelRootBatches: DocumentReference[][] = [];

  for (const hotelId of ownedHotelIds) {
    const rootRefs: DocumentReference[] = [];
    const [infoSnap, mgmtSnap] = await Promise.all([
      getDoc(doc(db, HOTELS_COLLECTION, hotelId, 'private', 'info')).catch(() => null),
      getDoc(doc(db, HOTELS_COLLECTION, hotelId, 'private', 'management')).catch(() => null),
    ]);

    const emailHashes = new Set<string>();
    if (infoSnap?.exists()) {
      rootRefs.push(infoSnap.ref);
      const infoData = infoSnap.data();
      if (typeof infoData.emailHash === 'string' && isValidEmailHash(infoData.emailHash)) {
        emailHashes.add(infoData.emailHash);
      } else if (typeof infoData.email === 'string' && isValidEmailFormat(infoData.email)) {
        emailHashes.add(await hashEmailAddress(infoData.email));
      }
    }
    if (mgmtSnap?.exists()) {
      rootRefs.push(mgmtSnap.ref);
      const mgmtData = mgmtSnap.data();
      if (typeof mgmtData.emailHash === 'string' && isValidEmailHash(mgmtData.emailHash)) {
        emailHashes.add(mgmtData.emailHash);
      } else if (typeof mgmtData.email === 'string' && isValidEmailFormat(mgmtData.email)) {
        emailHashes.add(await hashEmailAddress(mgmtData.email));
      }
    }

    // Collect all hotel subcollections before deleting the parent hotel doc.
    const subSnaps = await Promise.all(
      HOTEL_SUBCOLLECTIONS.map((sub) =>
        getDocs(
          query(collection(db, HOTELS_COLLECTION, hotelId, sub), where('ownerUid', '==', uid))
        ).catch(() => null)
      )
    );
    for (const snap of subSnaps) {
      if (!snap) continue;
      for (const d of snap.docs) {
        postHotelDeleteRefs.push(d.ref);
      }
    }

    // Delete hotel doc + private docs + email_registry reservations owned by this hotel atomically.
    rootRefs.push(doc(db, HOTELS_COLLECTION, hotelId));
    for (const hash of emailHashes) {
      const regSnap = await getDoc(doc(db, EMAIL_REGISTRY_COLLECTION, hash)).catch(() => null);
      if (regSnap?.exists() && regSnap.data()?.hotelId === hotelId) {
        rootRefs.push(regSnap.ref);
      }
    }
    hotelRootBatches.push(rootRefs);
  }

  // Collect all owned top-level records (checkin_sessions, loyalty_cards, hotelSchedules).
  const [sessionsSnap, cardsSnap, schedulesSnap] = await Promise.all([
    getDocs(
      query(collection(db, CHECKIN_SESSIONS_COLLECTION), where('hotelOwnerUid', '==', uid))
    ).catch(() => null),
    getDocs(
      query(collection(db, LOYALTY_CARDS_COLLECTION), where('ownerUid', '==', uid))
    ).catch(() => null),
    getDocs(
      query(collection(db, HOTEL_SCHEDULES_COLLECTION), where('ownerUid', '==', uid))
    ).catch(() => null),
  ]);

  if (sessionsSnap) {
    for (const d of sessionsSnap.docs) {
      if (d.data().hotelId !== DEMO_HOTEL_ID) {
        postHotelDeleteRefs.push(d.ref);
      }
    }
  }
  if (cardsSnap) {
    for (const d of cardsSnap.docs) {
      if (d.data().hotelId !== DEMO_HOTEL_ID) {
        postHotelDeleteRefs.push(d.ref);
      }
    }
  }
  if (schedulesSnap) {
    for (const d of schedulesSnap.docs) {
      if (d.data().hotelId !== DEMO_HOTEL_ID) {
        postHotelDeleteRefs.push(d.ref);
      }
    }
  }

  let deletedRecordsCount = 0;

  // Step 3: Commit atomic hotel root deletion batches (satisfies !existsAfter(/hotels/{id})).
  for (const rootRefs of hotelRootBatches) {
    const batch = writeBatch(db);
    for (const ref of rootRefs) {
      batch.delete(ref);
    }
    await batch.commit();
    deletedRecordsCount += rootRefs.length;
  }

  // Step 4: Purge all subcollection & top-level records now that parent hotel docs no longer exist.
  deletedRecordsCount += await commitChunkedDeletes(postHotelDeleteRefs);

  // Step 5: Permanently delete the Firebase Authentication user account.
  await deleteCurrentAuthUser();

  // Step 6: Clear any local cached hotel/session artifacts.
  clearLocalAccountCaches(ownedHotelIds);

  return {
    deletedHotelsCount: ownedHotelIds.length,
    deletedRecordsCount,
  };
}

/**
 * Signs in with email + password on the external web deletion page (/delete-account)
 * and immediately executes full permanent account + data deletion.
 */
export async function signInAndPermanentlyDeleteHotelAccount(params: {
  email: string;
  password: string;
}): Promise<PermanentAccountDeletionResult> {
  const cleanEmail = params.email.trim().toLowerCase();
  if (!isValidEmailFormat(cleanEmail) || !params.password) {
    throw new AccountDeletionError('INVALID_INPUT', 'Valid email and password are required.');
  }
  if (cleanEmail === DEMO_HOTEL_EMAIL) {
    throw new AccountDeletionError(
      'DEMO_ACCOUNT_PROTECTED',
      'The shared preview demo account cannot be deleted.'
    );
  }

  await signInHotelWithEmail(cleanEmail, params.password);
  return permanentlyDeleteSignedInHotelAccount({ password: params.password });
}

export interface SubmitDeletionRequestInput {
  requesterType: DeletionRequesterType;
  email: string;
  phone?: string;
  hotelName?: string;
  details?: string;
}

export function validateDeletionRequestInput(
  input: SubmitDeletionRequestInput
): { valid: boolean; normalizedEmail: string } {
  const normalizedEmail = input.email.trim().toLowerCase();
  if (!isValidEmailFormat(normalizedEmail) || normalizedEmail.length > 200) {
    return { valid: false, normalizedEmail };
  }
  if (input.requesterType !== 'hotel_account' && input.requesterType !== 'guest_data') {
    return { valid: false, normalizedEmail };
  }
  return { valid: true, normalizedEmail };
}

/**
 * Submits a manual external data/account deletion request (used on /delete-account
 * by guests or hotel owners who cannot sign in).
 */
export async function submitExternalDeletionRequest(
  input: SubmitDeletionRequestInput
): Promise<string> {
  const { valid, normalizedEmail } = validateDeletionRequestInput(input);
  if (!valid) {
    throw new AccountDeletionError('INVALID_INPUT', 'Please provide a valid email address.');
  }

  const id = generateRequestId();
  const path = `${DELETION_REQUESTS_COLLECTION}/${id}`;
  try {
    await setDoc(doc(db, DELETION_REQUESTS_COLLECTION, id), {
      id,
      requesterType: input.requesterType,
      email: normalizedEmail.slice(0, 200),
      phone: (input.phone ?? '').trim().slice(0, 30),
      hotelName: (input.hotelName ?? '').trim().slice(0, 150),
      details: (input.details ?? '').trim().slice(0, 1000),
      status: 'pending',
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToDeletionRequestsForAdmin(
  onData: (requests: DeletionRequestRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, DELETION_REQUESTS_COLLECTION),
    orderBy('createdAt', 'desc')
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: DeletionRequestRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          requesterType:
            data.requesterType === 'guest_data' ? 'guest_data' : 'hotel_account',
          email: typeof data.email === 'string' ? data.email : '',
          phone: typeof data.phone === 'string' ? data.phone : '',
          hotelName: typeof data.hotelName === 'string' ? data.hotelName : '',
          details: typeof data.details === 'string' ? data.details : '',
          status: data.status === 'completed' ? 'completed' : 'pending',
          createdAt: toDate(data.createdAt),
          completedAt: toDate(data.completedAt),
        };
      });
      onData(items);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function markDeletionRequestCompleted(requestId: string): Promise<void> {
  const path = `${DELETION_REQUESTS_COLLECTION}/${requestId}`;
  try {
    await updateDoc(doc(db, DELETION_REQUESTS_COLLECTION, requestId), {
      status: 'completed',
      completedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDeletionRequestRecord(requestId: string): Promise<void> {
  const path = `${DELETION_REQUESTS_COLLECTION}/${requestId}`;
  try {
    await deleteDoc(doc(db, DELETION_REQUESTS_COLLECTION, requestId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
