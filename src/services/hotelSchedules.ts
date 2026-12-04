import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  type DocumentData,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { Language } from '../types/guest';
import type {
  HotelScheduleAssignment,
  HotelScheduleDocument,
  HotelSchedulePeriod,
  HotelSchedulePeriodNumber,
  HotelScheduleViewType,
} from '../types/hotelSchedule';
import { isValidDateKey, isValidTimeString } from '../utils/attendanceRules';
import {
  buildHotelScheduleDocId,
  MAX_EMPLOYEES_PER_CELL,
  MAX_PERIOD_NAME_LENGTH,
  sanitizePeriods,
} from '../utils/hotelScheduleUtils';

const HOTEL_SCHEDULES_COLLECTION = 'hotelSchedules';

function parseTimestamp(value: unknown): Date | null {
  if (value instanceof Timestamp) {
    return value.toDate();
  }
  if (value && typeof value === 'object' && 'toDate' in value) {
    const fn = (value as { toDate?: unknown }).toDate;
    if (typeof fn === 'function') {
      return (fn as () => Date)();
    }
  }
  return null;
}

function parseViewType(value: unknown): HotelScheduleViewType {
  return value === 'monthly' ? 'monthly' : 'weekly';
}

function parseAssignments(raw: unknown): HotelScheduleAssignment[] {
  if (!Array.isArray(raw)) return [];
  const clean: HotelScheduleAssignment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const date = typeof rec.date === 'string' && isValidDateKey(rec.date) ? rec.date : '';
    const pNum = rec.periodNumber;
    if (!date || (pNum !== 1 && pNum !== 2 && pNum !== 3)) continue;
    const rawIds = Array.isArray(rec.employeeIds) ? rec.employeeIds : [];
    const employeeIds = Array.from(
      new Set(
        rawIds.filter(
          (id): id is string =>
            typeof id === 'string' && /^[a-zA-Z0-9_-]{2,128}$/.test(id.trim())
        )
      )
    ).slice(0, MAX_EMPLOYEES_PER_CELL);
    if (employeeIds.length > 0) {
      clean.push({
        date,
        periodNumber: pNum as HotelSchedulePeriodNumber,
        employeeIds,
      });
    }
  }
  return clean.slice(0, 93);
}

function mapHotelScheduleDoc(
  id: string,
  data: DocumentData,
  lang: Language
): HotelScheduleDocument {
  const rawPeriods = Array.isArray(data.periods)
    ? (data.periods as HotelSchedulePeriod[])
    : undefined;

  return {
    id,
    hotelId: typeof data.hotelId === 'string' ? data.hotelId : '',
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    viewType: parseViewType(data.viewType),
    periodStartKey:
      typeof data.periodStartKey === 'string' ? data.periodStartKey : '',
    periodEndKey:
      typeof data.periodEndKey === 'string' ? data.periodEndKey : '',
    periods: sanitizePeriods(rawPeriods, lang),
    assignments: parseAssignments(data.assignments),
    createdAt: parseTimestamp(data.createdAt),
    updatedAt: parseTimestamp(data.updatedAt),
  };
}

export async function getHotelSchedule(params: {
  hotelId: string;
  viewType: HotelScheduleViewType;
  periodStartKey: string;
  lang: Language;
}): Promise<HotelScheduleDocument | null> {
  const docId = buildHotelScheduleDocId(
    params.hotelId,
    params.viewType,
    params.periodStartKey
  );
  const path = `${HOTEL_SCHEDULES_COLLECTION}/${docId}`;
  const docRef = doc(db, HOTEL_SCHEDULES_COLLECTION, docId);

  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) return null;
    return mapHotelScheduleDoc(snap.id, snap.data(), params.lang);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function saveHotelSchedule(params: {
  hotelId: string;
  ownerUid: string;
  viewType: HotelScheduleViewType;
  periodStartKey: string;
  periodEndKey: string;
  periods: HotelSchedulePeriod[];
  assignments: HotelScheduleAssignment[];
  lang: Language;
}): Promise<HotelScheduleDocument> {
  if (!isValidDateKey(params.periodStartKey) || !isValidDateKey(params.periodEndKey)) {
    throw new Error('Valid YYYY-MM-DD schedule period dates are required.');
  }

  const docId = buildHotelScheduleDocId(
    params.hotelId,
    params.viewType,
    params.periodStartKey
  );
  const path = `${HOTEL_SCHEDULES_COLLECTION}/${docId}`;
  const docRef = doc(db, HOTEL_SCHEDULES_COLLECTION, docId);

  const cleanPeriods = sanitizePeriods(params.periods, params.lang).map((p) => ({
    periodNumber: p.periodNumber,
    name: p.name.trim().slice(0, MAX_PERIOD_NAME_LENGTH),
    startTime: isValidTimeString(p.startTime) ? p.startTime : '07:00',
    endTime: isValidTimeString(p.endTime) ? p.endTime : '15:00',
  }));
  const cleanAssignments = parseAssignments(params.assignments);

  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      await updateDoc(docRef, {
        periodEndKey: params.periodEndKey,
        periods: cleanPeriods,
        assignments: cleanAssignments,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        id: docId,
        hotelId: params.hotelId,
        ownerUid: params.ownerUid,
        viewType: params.viewType,
        periodStartKey: params.periodStartKey,
        periodEndKey: params.periodEndKey,
        periods: cleanPeriods,
        assignments: cleanAssignments,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const now = new Date();
    return {
      id: docId,
      hotelId: params.hotelId,
      ownerUid: params.ownerUid,
      viewType: params.viewType,
      periodStartKey: params.periodStartKey,
      periodEndKey: params.periodEndKey,
      periods: cleanPeriods,
      assignments: cleanAssignments,
      createdAt: existing.exists() ? parseTimestamp(existing.data().createdAt) : now,
      updatedAt: now,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
