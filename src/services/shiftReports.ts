import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  EmployeeShiftReportRecord,
  EmployeeShiftType,
  ShiftReportTasks,
} from '../types/guest';
import { isValidDateKey } from '../utils/attendanceRules';

const HOTELS_COLLECTION = 'hotels';
const SHIFT_REPORTS_SUBCOLLECTION = 'shift_reports';

export const MAX_SHIFT_CONTRACTS = 10000;
export const MAX_SHIFT_AMOUNT = 10000000;
export const MAX_SHIFT_TEXT_LENGTH = 2000;
export const MAX_SHIFT_NAME_LENGTH = 120;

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

function parseShiftType(value: unknown): EmployeeShiftType {
  if (value === 'evening' || value === 'night') return value;
  return 'morning';
}

function parseNonNegativeInt(value: unknown, max: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(max, Math.floor(num));
}

function parseNonNegativeAmount(value: unknown, max: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(max, Math.round(num * 100) / 100);
}

function parseTasks(raw: unknown): ShiftReportTasks {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    contactBookingGuests: obj.contactBookingGuests === true,
    followUpRoomCleaning: obj.followUpRoomCleaning === true,
    followUpStaffUniforms: obj.followUpStaffUniforms === true,
    receivedCustody: obj.receivedCustody === true,
  };
}

function mapShiftReportDoc(
  id: string,
  data: DocumentData
): EmployeeShiftReportRecord {
  return {
    id,
    hotelId: typeof data.hotelId === 'string' ? data.hotelId : '',
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    employeeId: typeof data.employeeId === 'string' && data.employeeId.trim() ? data.employeeId : null,
    employeeName: typeof data.employeeName === 'string' ? data.employeeName : '',
    dateKey: typeof data.dateKey === 'string' ? data.dateKey : '',
    shiftType: parseShiftType(data.shiftType),
    contractsCount: parseNonNegativeInt(data.contractsCount, MAX_SHIFT_CONTRACTS),
    cashAmount: parseNonNegativeAmount(data.cashAmount, MAX_SHIFT_AMOUNT),
    networkAmount: parseNonNegativeAmount(data.networkAmount, MAX_SHIFT_AMOUNT),
    tasks: parseTasks(data.tasks),
    custodyAmount: parseNonNegativeAmount(data.custodyAmount, MAX_SHIFT_AMOUNT),
    custodyFromEmployee:
      typeof data.custodyFromEmployee === 'string' ? data.custodyFromEmployee : '',
    handoverTasks: typeof data.handoverTasks === 'string' ? data.handoverTasks : '',
    nextEmployeeName:
      typeof data.nextEmployeeName === 'string' ? data.nextEmployeeName : '',
    notes: typeof data.notes === 'string' ? data.notes : '',
    createdAt: parseTimestamp(data.createdAt),
    updatedAt: parseTimestamp(data.updatedAt),
  };
}

function generateShiftReportId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `srep_${Date.now().toString(36)}_${rand}`;
}

export interface SaveShiftReportInput {
  employeeId?: string | null;
  employeeName: string;
  dateKey: string;
  shiftType: EmployeeShiftType;
  contractsCount: number;
  cashAmount: number;
  networkAmount: number;
  tasks: ShiftReportTasks;
  custodyAmount: number;
  custodyFromEmployee?: string;
  handoverTasks?: string;
  nextEmployeeName?: string;
  notes?: string;
}

function sanitizeShiftReportPayload(input: SaveShiftReportInput) {
  const cleanEmployeeName = input.employeeName.trim().slice(0, MAX_SHIFT_NAME_LENGTH);
  if (!cleanEmployeeName) {
    throw new Error('EMPLOYEE_NAME_REQUIRED');
  }
  if (!isValidDateKey(input.dateKey)) {
    throw new Error('INVALID_DATE_KEY');
  }

  const cleanEmployeeId =
    typeof input.employeeId === 'string' && /^[a-zA-Z0-9_-]{2,128}$/.test(input.employeeId.trim())
      ? input.employeeId.trim()
      : null;

  return {
    employeeId: cleanEmployeeId,
    employeeName: cleanEmployeeName,
    dateKey: input.dateKey,
    shiftType: parseShiftType(input.shiftType),
    contractsCount: parseNonNegativeInt(input.contractsCount, MAX_SHIFT_CONTRACTS),
    cashAmount: parseNonNegativeAmount(input.cashAmount, MAX_SHIFT_AMOUNT),
    networkAmount: parseNonNegativeAmount(input.networkAmount, MAX_SHIFT_AMOUNT),
    tasks: {
      contactBookingGuests: Boolean(input.tasks.contactBookingGuests),
      followUpRoomCleaning: Boolean(input.tasks.followUpRoomCleaning),
      followUpStaffUniforms: Boolean(input.tasks.followUpStaffUniforms),
      receivedCustody: Boolean(input.tasks.receivedCustody),
    },
    custodyAmount: parseNonNegativeAmount(input.custodyAmount, MAX_SHIFT_AMOUNT),
    custodyFromEmployee: (input.custodyFromEmployee ?? '')
      .trim()
      .slice(0, MAX_SHIFT_NAME_LENGTH),
    handoverTasks: (input.handoverTasks ?? '').trim().slice(0, MAX_SHIFT_TEXT_LENGTH),
    nextEmployeeName: (input.nextEmployeeName ?? '')
      .trim()
      .slice(0, MAX_SHIFT_NAME_LENGTH),
    notes: (input.notes ?? '').trim().slice(0, MAX_SHIFT_TEXT_LENGTH),
  };
}

export function subscribeToHotelShiftReports(
  hotelId: string,
  ownerUid: string,
  onData: (reports: EmployeeShiftReportRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `${HOTELS_COLLECTION}/${hotelId}/${SHIFT_REPORTS_SUBCOLLECTION}`;
  const colRef = collection(db, HOTELS_COLLECTION, hotelId, SHIFT_REPORTS_SUBCOLLECTION);
  const q = query(colRef, where('ownerUid', '==', ownerUid));

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((docSnap) => mapShiftReportDoc(docSnap.id, docSnap.data()))
        .sort((a, b) => {
          const dateCmp = b.dateKey.localeCompare(a.dateKey);
          if (dateCmp !== 0) return dateCmp;
          return (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0);
        });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped);
      }
    }
  );
}

export async function createShiftReport(params: {
  hotelId: string;
  ownerUid: string;
  input: SaveShiftReportInput;
}): Promise<EmployeeShiftReportRecord> {
  const sanitized = sanitizeShiftReportPayload(params.input);
  const reportId = generateShiftReportId();
  const path = `${HOTELS_COLLECTION}/${params.hotelId}/${SHIFT_REPORTS_SUBCOLLECTION}/${reportId}`;
  const docRef = doc(
    db,
    HOTELS_COLLECTION,
    params.hotelId,
    SHIFT_REPORTS_SUBCOLLECTION,
    reportId
  );

  try {
    await setDoc(docRef, {
      id: reportId,
      hotelId: params.hotelId,
      ownerUid: params.ownerUid,
      ...sanitized,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const now = new Date();
    return {
      id: reportId,
      hotelId: params.hotelId,
      ownerUid: params.ownerUid,
      ...sanitized,
      createdAt: now,
      updatedAt: now,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}
