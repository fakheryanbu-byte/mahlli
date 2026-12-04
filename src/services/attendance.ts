import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  AttendanceStatus,
  DayOfWeek,
  DayShiftAssignment,
  EmployeeAttendanceRecord,
  EmployeeDepartment,
  EmployeeLeaveRequestRecord,
  EmployeeLeaveType,
  EmployeeShiftType,
  EmployeeWeekScheduleRecord,
  HotelEmployeeRecord,
  LeaveRequestStatus,
  ShiftPeriodSettings,
  WeeklyScheduleStatus,
  WeeklyShiftScheduleRecord,
} from '../types/guest';
import {
  buildWeeklyShiftScheduleId,
  calculateAttendanceMetrics,
  calculateRemainingLeaveBalance,
  computeDeductedLeaveBalance,
  computeLeaveRequestDateKeys,
  computeRestoredLeaveBalance,
  DEFAULT_ANNUAL_LEAVE_ENTITLEMENT,
  DEFAULT_ANNUAL_LEAVE_YEAR,
  DEFAULT_WORK_DAYS,
  findWeeklyScheduleOverlapConflicts,
  getDayOfWeekFromDateKey,
  getWeekDateRange,
  getWeekDatesList,
  isValidDateKey,
  isValidTimeString,
  MAX_EMPLOYEES_PER_SHIFT_CELL,
  MAX_LEAVE_REQUEST_WORKDAYS,
  normalizeShiftPeriodSettings,
  normalizeWeekAssignments,
  normalizeWorkDays,
  resolveEffectiveEmployeeShiftForDate,
  resolveEmployeeScheduleForDate,
  toLocalDateKey,
  toLocalTimeString,
} from '../utils/attendanceRules';
import { normalizeHotelPhoneToWhatsApp } from '../utils/documentRules';

const HOTELS_COLLECTION = 'hotels';
const EMPLOYEES_SUBCOLLECTION = 'employees';
const ATTENDANCE_SUBCOLLECTION = 'attendance';
const SCHEDULES_SUBCOLLECTION = 'schedules';
const LEAVE_REQUESTS_SUBCOLLECTION = 'leave_requests';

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

function parseDepartment(raw: unknown): EmployeeDepartment {
  if (
    raw === 'reception' ||
    raw === 'housekeeping' ||
    raw === 'security' ||
    raw === 'maintenance' ||
    raw === 'management' ||
    raw === 'other'
  ) {
    return raw;
  }
  return 'other';
}

function parseShiftType(raw: unknown): EmployeeShiftType {
  if (raw === 'morning' || raw === 'evening' || raw === 'night') {
    return raw;
  }
  return 'morning';
}

function parseAttendanceStatus(raw: unknown): AttendanceStatus {
  if (
    raw === 'present' ||
    raw === 'absent' ||
    raw === 'leave' ||
    raw === 'permission'
  ) {
    return raw;
  }
  return 'present';
}

function parseLeaveType(raw: unknown): EmployeeLeaveType {
  return raw === 'sick' ? 'sick' : 'annual';
}

function parseLeaveRequestStatus(raw: unknown): LeaveRequestStatus {
  if (
    raw === 'pending' ||
    raw === 'approved' ||
    raw === 'rejected' ||
    raw === 'cancelled'
  ) {
    return raw;
  }
  return 'approved';
}

function parseIntegerBounded(
  raw: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  const rounded = Math.floor(raw);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

function mapEmployeeSnapshot(id: string, data: DocumentData): HotelEmployeeRecord {
  const entitlement = parseIntegerBounded(
    data.annualLeaveEntitlement,
    0,
    365,
    DEFAULT_ANNUAL_LEAVE_ENTITLEMENT
  );
  const used = parseIntegerBounded(data.annualLeaveUsed, 0, entitlement, 0);
  const year = parseIntegerBounded(
    data.annualLeaveYear,
    2020,
    2100,
    DEFAULT_ANNUAL_LEAVE_YEAR
  );

  const createdAt = parseTimestamp(data.createdAt);
  const startDate =
    typeof data.startDate === 'string' && isValidDateKey(data.startDate)
      ? data.startDate
      : createdAt
        ? toLocalDateKey(createdAt)
        : '';

  const birthDate =
    typeof data.birthDate === 'string' && isValidDateKey(data.birthDate)
      ? data.birthDate
      : '';

  return {
    id: typeof data.id === 'string' ? data.id : id,
    hotelId: typeof data.hotelId === 'string' ? data.hotelId : '',
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    fullName: typeof data.fullName === 'string' ? data.fullName : '',
    nationalId: typeof data.nationalId === 'string' ? data.nationalId : '',
    mobileNumber: typeof data.mobileNumber === 'string' ? data.mobileNumber : '',
    department: parseDepartment(data.department),
    jobTitle: typeof data.jobTitle === 'string' ? data.jobTitle : '',
    shiftType: parseShiftType(data.shiftType),
    shiftStart: typeof data.shiftStart === 'string' ? data.shiftStart : '07:00',
    shiftEnd: typeof data.shiftEnd === 'string' ? data.shiftEnd : '15:00',
    workDays: Array.isArray(data.workDays)
      ? normalizeWorkDays(data.workDays, DEFAULT_WORK_DAYS)
      : [...DEFAULT_WORK_DAYS],
    startDate,
    birthDate,
    annualLeaveEntitlement: entitlement,
    annualLeaveUsed: used,
    annualLeaveYear: year,
    isActive: data.isActive !== false,
    createdAt,
    updatedAt: parseTimestamp(data.updatedAt),
  };
}

function mapWeekScheduleSnapshot(
  id: string,
  data: DocumentData
): EmployeeWeekScheduleRecord {
  return {
    id: typeof data.id === 'string' ? data.id : id,
    hotelId: typeof data.hotelId === 'string' ? data.hotelId : '',
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    employeeId: typeof data.employeeId === 'string' ? data.employeeId : '',
    weekStartKey: typeof data.weekStartKey === 'string' ? data.weekStartKey : '',
    workDays: normalizeWorkDays(data.workDays, []),
    shiftType: parseShiftType(data.shiftType),
    shiftStart: typeof data.shiftStart === 'string' ? data.shiftStart : '07:00',
    shiftEnd: typeof data.shiftEnd === 'string' ? data.shiftEnd : '15:00',
    createdAt: parseTimestamp(data.createdAt),
    updatedAt: parseTimestamp(data.updatedAt),
  };
}

function mapWeeklyShiftScheduleSnapshot(
  id: string,
  data: DocumentData
): WeeklyShiftScheduleRecord {
  const weekStartKey =
    typeof data.weekStartKey === 'string' && isValidDateKey(data.weekStartKey)
      ? data.weekStartKey
      : id.startsWith('week_') && isValidDateKey(id.slice(5))
        ? id.slice(5)
        : '';
  const fallbackEnd = weekStartKey ? getWeekDateRange(weekStartKey).endKey : '';
  const status: WeeklyScheduleStatus =
    data.status === 'approved' ? 'approved' : 'draft';

  return {
    id: typeof data.id === 'string' ? data.id : id,
    hotelId: typeof data.hotelId === 'string' ? data.hotelId : '',
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    weekStartKey,
    weekEndKey:
      typeof data.weekEndKey === 'string' && isValidDateKey(data.weekEndKey)
        ? data.weekEndKey
        : fallbackEnd,
    status,
    shifts: normalizeShiftPeriodSettings(data.shifts),
    assignments: normalizeWeekAssignments(data.assignments, weekStartKey),
    approvedAt: parseTimestamp(data.approvedAt),
    approvedByName:
      typeof data.approvedByName === 'string' ? data.approvedByName : null,
    approvedByEmail:
      typeof data.approvedByEmail === 'string' ? data.approvedByEmail : null,
    approvedByUid: typeof data.approvedByUid === 'string' ? data.approvedByUid : null,
    createdAt: parseTimestamp(data.createdAt),
    updatedAt: parseTimestamp(data.updatedAt),
  };
}

function mapAttendanceSnapshot(
  id: string,
  data: DocumentData
): EmployeeAttendanceRecord {
  const leaveType =
    data.leaveType === 'annual' ||
    data.leaveType === 'sick' ||
    data.leaveType === 'special'
      ? data.leaveType
      : null;

  return {
    id: typeof data.id === 'string' ? data.id : id,
    hotelId: typeof data.hotelId === 'string' ? data.hotelId : '',
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    employeeId: typeof data.employeeId === 'string' ? data.employeeId : '',
    employeeName: typeof data.employeeName === 'string' ? data.employeeName : '',
    department: parseDepartment(data.department),
    shiftType: parseShiftType(data.shiftType),
    shiftStart: typeof data.shiftStart === 'string' ? data.shiftStart : '07:00',
    shiftEnd: typeof data.shiftEnd === 'string' ? data.shiftEnd : '15:00',
    dateKey: typeof data.dateKey === 'string' ? data.dateKey : '',
    status: parseAttendanceStatus(data.status),
    leaveType,
    leaveRequestId:
      typeof data.leaveRequestId === 'string' ? data.leaveRequestId : null,
    checkInAt: parseTimestamp(data.checkInAt),
    checkOutAt: parseTimestamp(data.checkOutAt),
    checkInTime: typeof data.checkInTime === 'string' ? data.checkInTime : null,
    checkOutTime: typeof data.checkOutTime === 'string' ? data.checkOutTime : null,
    notes: typeof data.notes === 'string' ? data.notes : '',
    workedMinutes: typeof data.workedMinutes === 'number' ? data.workedMinutes : 0,
    lateMinutes: typeof data.lateMinutes === 'number' ? data.lateMinutes : 0,
    earlyLeaveMinutes:
      typeof data.earlyLeaveMinutes === 'number' ? data.earlyLeaveMinutes : 0,
    overtimeMinutes:
      typeof data.overtimeMinutes === 'number' ? data.overtimeMinutes : 0,
    createdAt: parseTimestamp(data.createdAt),
    updatedAt: parseTimestamp(data.updatedAt),
  };
}

function mapLeaveRequestSnapshot(
  id: string,
  data: DocumentData
): EmployeeLeaveRequestRecord {
  const workDateKeys = Array.isArray(data.workDateKeys)
    ? data.workDateKeys.filter((d): d is string => typeof d === 'string' && isValidDateKey(d))
    : [];

  return {
    id: typeof data.id === 'string' ? data.id : id,
    hotelId: typeof data.hotelId === 'string' ? data.hotelId : '',
    ownerUid: typeof data.ownerUid === 'string' ? data.ownerUid : '',
    employeeId: typeof data.employeeId === 'string' ? data.employeeId : '',
    employeeName: typeof data.employeeName === 'string' ? data.employeeName : '',
    department: parseDepartment(data.department),
    leaveType: parseLeaveType(data.leaveType),
    year: parseIntegerBounded(data.year, 2020, 2100, DEFAULT_ANNUAL_LEAVE_YEAR),
    startDate: typeof data.startDate === 'string' ? data.startDate : '',
    endDate: typeof data.endDate === 'string' ? data.endDate : '',
    daysCount: parseIntegerBounded(data.daysCount, 0, 365, workDateKeys.length),
    workDateKeys,
    notes: typeof data.notes === 'string' ? data.notes : '',
    status: parseLeaveRequestStatus(data.status),
    createdAt: parseTimestamp(data.createdAt),
    updatedAt: parseTimestamp(data.updatedAt),
    approvedAt: parseTimestamp(data.approvedAt),
    rejectedAt: parseTimestamp(data.rejectedAt),
    cancelledAt: parseTimestamp(data.cancelledAt),
  };
}

function generateEmployeeId(): string {
  const timePart = Date.now().toString(36);
  const randPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 6)
      : Math.random().toString(36).slice(2, 8);
  return `emp_${timePart}_${randPart}`;
}

function generateLeaveRequestId(): string {
  const timePart = Date.now().toString(36);
  const randPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 6)
      : Math.random().toString(36).slice(2, 8);
  return `lv_${timePart}_${randPart}`;
}

export function buildAttendanceRecordId(employeeId: string, dateKey: string): string {
  return `${employeeId}_${dateKey}`;
}

export function buildWeekScheduleId(employeeId: string, weekStartKey: string): string {
  return `${employeeId}_${weekStartKey}`;
}

export function subscribeToHotelEmployees(
  hotelId: string,
  ownerUid: string,
  onChange: (employees: HotelEmployeeRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `${HOTELS_COLLECTION}/${hotelId}/${EMPLOYEES_SUBCOLLECTION}`;
  const q = query(
    collection(db, HOTELS_COLLECTION, hotelId, EMPLOYEES_SUBCOLLECTION),
    where('ownerUid', '==', ownerUid)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((docSnap) => mapEmployeeSnapshot(docSnap.id, docSnap.data()))
        .sort((a, b) => a.fullName.localeCompare(b.fullName));
      onChange(list);
    },
    (err) => {
      if (onError) onError(err);
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export function subscribeToHotelWeekSchedules(
  hotelId: string,
  ownerUid: string,
  onChange: (schedules: EmployeeWeekScheduleRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `${HOTELS_COLLECTION}/${hotelId}/${SCHEDULES_SUBCOLLECTION}`;
  const q = query(
    collection(db, HOTELS_COLLECTION, hotelId, SCHEDULES_SUBCOLLECTION),
    where('ownerUid', '==', ownerUid)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .filter((docSnap) => !docSnap.id.startsWith('week_'))
        .map((docSnap) => mapWeekScheduleSnapshot(docSnap.id, docSnap.data()))
        .sort((a, b) => b.weekStartKey.localeCompare(a.weekStartKey));
      onChange(list);
    },
    (err) => {
      if (onError) onError(err);
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export function subscribeToHotelWeeklyShiftSchedules(
  hotelId: string,
  ownerUid: string,
  onChange: (schedules: WeeklyShiftScheduleRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `${HOTELS_COLLECTION}/${hotelId}/${SCHEDULES_SUBCOLLECTION}`;
  const q = query(
    collection(db, HOTELS_COLLECTION, hotelId, SCHEDULES_SUBCOLLECTION),
    where('ownerUid', '==', ownerUid)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .filter((docSnap) => docSnap.id.startsWith('week_'))
        .map((docSnap) => mapWeeklyShiftScheduleSnapshot(docSnap.id, docSnap.data()))
        .sort((a, b) => b.weekStartKey.localeCompare(a.weekStartKey));
      onChange(list);
    },
    (err) => {
      if (onError) onError(err);
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export function subscribeToHotelAttendance(
  hotelId: string,
  ownerUid: string,
  onChange: (records: EmployeeAttendanceRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `${HOTELS_COLLECTION}/${hotelId}/${ATTENDANCE_SUBCOLLECTION}`;
  const q = query(
    collection(db, HOTELS_COLLECTION, hotelId, ATTENDANCE_SUBCOLLECTION),
    where('ownerUid', '==', ownerUid)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((docSnap) => mapAttendanceSnapshot(docSnap.id, docSnap.data()))
        .sort((a, b) => {
          const dateCmp = b.dateKey.localeCompare(a.dateKey);
          if (dateCmp !== 0) return dateCmp;
          const bTime = b.updatedAt?.getTime() ?? b.createdAt?.getTime() ?? 0;
          const aTime = a.updatedAt?.getTime() ?? a.createdAt?.getTime() ?? 0;
          return bTime - aTime;
        });
      onChange(list);
    },
    (err) => {
      if (onError) onError(err);
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export function subscribeToHotelLeaveRequests(
  hotelId: string,
  ownerUid: string,
  onChange: (requests: EmployeeLeaveRequestRecord[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `${HOTELS_COLLECTION}/${hotelId}/${LEAVE_REQUESTS_SUBCOLLECTION}`;
  const q = query(
    collection(db, HOTELS_COLLECTION, hotelId, LEAVE_REQUESTS_SUBCOLLECTION),
    where('ownerUid', '==', ownerUid)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((docSnap) => mapLeaveRequestSnapshot(docSnap.id, docSnap.data()))
        .sort((a, b) => {
          const bTime = b.createdAt?.getTime() ?? 0;
          const aTime = a.createdAt?.getTime() ?? 0;
          if (bTime !== aTime) return bTime - aTime;
          return b.startDate.localeCompare(a.startDate);
        });
      onChange(list);
    },
    (err) => {
      if (onError) onError(err);
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export interface UpsertEmployeeInput {
  hotelId: string;
  ownerUid: string;
  fullName: string;
  nationalId: string;
  mobileNumber: string;
  department: EmployeeDepartment;
  jobTitle: string;
  shiftType: EmployeeShiftType;
  shiftStart: string;
  shiftEnd: string;
  workDays: DayOfWeek[];
  startDate: string;
  birthDate?: string;
  annualLeaveEntitlement: number;
  annualLeaveYear: number;
  isActive: boolean;
}

export async function createHotelEmployee(
  input: UpsertEmployeeInput
): Promise<string> {
  const cleanName = input.fullName.trim().slice(0, 120);
  const cleanNationalId = input.nationalId.trim().slice(0, 30);
  const normalizedPhone = normalizeHotelPhoneToWhatsApp(input.mobileNumber).slice(0, 25);
  const cleanJobTitle = input.jobTitle.trim().slice(0, 100);
  const cleanWorkDays = normalizeWorkDays(input.workDays, DEFAULT_WORK_DAYS);
  const cleanStartDate = isValidDateKey(input.startDate)
    ? input.startDate
    : toLocalDateKey(new Date());
  const cleanBirthDate =
    input.birthDate && isValidDateKey(input.birthDate.trim())
      ? input.birthDate.trim()
      : '';
  const cleanEntitlement = parseIntegerBounded(
    input.annualLeaveEntitlement,
    0,
    365,
    DEFAULT_ANNUAL_LEAVE_ENTITLEMENT
  );
  const cleanLeaveYear = parseIntegerBounded(
    input.annualLeaveYear,
    2020,
    2100,
    DEFAULT_ANNUAL_LEAVE_YEAR
  );

  if (!cleanName) throw new Error('Employee name is required.');
  if (cleanNationalId.length < 4) throw new Error('National ID / Iqama is required.');
  if (normalizedPhone.length < 7) throw new Error('Valid mobile number is required.');
  if (!isValidTimeString(input.shiftStart) || !isValidTimeString(input.shiftEnd)) {
    throw new Error('Valid shift start and end times are required.');
  }

  const employeeId = generateEmployeeId();
  const path = `${HOTELS_COLLECTION}/${input.hotelId}/${EMPLOYEES_SUBCOLLECTION}/${employeeId}`;

  try {
    await setDoc(
      doc(db, HOTELS_COLLECTION, input.hotelId, EMPLOYEES_SUBCOLLECTION, employeeId),
      {
        id: employeeId,
        hotelId: input.hotelId,
        ownerUid: input.ownerUid,
        fullName: cleanName,
        nationalId: cleanNationalId,
        mobileNumber: normalizedPhone,
        department: input.department,
        jobTitle: cleanJobTitle,
        shiftType: input.shiftType,
        shiftStart: input.shiftStart,
        shiftEnd: input.shiftEnd,
        workDays: cleanWorkDays,
        startDate: cleanStartDate,
        ...(cleanBirthDate ? { birthDate: cleanBirthDate } : {}),
        annualLeaveEntitlement: cleanEntitlement,
        annualLeaveUsed: 0,
        annualLeaveYear: cleanLeaveYear,
        isActive: input.isActive,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }
    );

    if (input.isActive) {
      const weekStartKey = getWeekDateRange(cleanStartDate).startKey;
      const scheduleId = buildWeeklyShiftScheduleId(weekStartKey);
      const schedRef = doc(
        db,
        HOTELS_COLLECTION,
        input.hotelId,
        SCHEDULES_SUBCOLLECTION,
        scheduleId
      );
      try {
        const schedSnap = await getDoc(schedRef);
        if (schedSnap.exists() && schedSnap.data().status === 'draft') {
          const existingAssignments = normalizeWeekAssignments(
            schedSnap.data().assignments,
            weekStartKey
          );
          const targetSlot = input.shiftType === 'evening' ? 'evening' : 'morning';
          const updatedAssignments = { ...existingAssignments };
          for (const { dateKey } of getWeekDatesList(weekStartKey)) {
            if (dateKey < cleanStartDate) continue;
            if (!cleanWorkDays.includes(getDayOfWeekFromDateKey(dateKey))) continue;
            const day = updatedAssignments[dateKey] ?? { morning: [], evening: [] };
            if (
              !day[targetSlot].includes(employeeId) &&
              day[targetSlot].length < MAX_EMPLOYEES_PER_SHIFT_CELL
            ) {
              updatedAssignments[dateKey] = {
                ...day,
                [targetSlot]: [...day[targetSlot], employeeId],
              };
            }
          }
          await updateDoc(schedRef, {
            assignments: updatedAssignments,
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Non-fatal: new employee already follows default work schedule automatically
      }
    }

    return employeeId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateHotelEmployee(
  employeeId: string,
  input: UpsertEmployeeInput
): Promise<void> {
  const cleanName = input.fullName.trim().slice(0, 120);
  const cleanNationalId = input.nationalId.trim().slice(0, 30);
  const normalizedPhone = normalizeHotelPhoneToWhatsApp(input.mobileNumber).slice(0, 25);
  const cleanJobTitle = input.jobTitle.trim().slice(0, 100);
  const cleanWorkDays = normalizeWorkDays(input.workDays, DEFAULT_WORK_DAYS);
  const cleanStartDate = isValidDateKey(input.startDate)
    ? input.startDate
    : toLocalDateKey(new Date());
  const cleanBirthDate =
    input.birthDate && isValidDateKey(input.birthDate.trim())
      ? input.birthDate.trim()
      : '';
  const cleanEntitlement = parseIntegerBounded(
    input.annualLeaveEntitlement,
    0,
    365,
    DEFAULT_ANNUAL_LEAVE_ENTITLEMENT
  );
  const cleanLeaveYear = parseIntegerBounded(
    input.annualLeaveYear,
    2020,
    2100,
    DEFAULT_ANNUAL_LEAVE_YEAR
  );

  if (!cleanName) throw new Error('Employee name is required.');
  if (cleanNationalId.length < 4) throw new Error('National ID / Iqama is required.');
  if (normalizedPhone.length < 7) throw new Error('Valid mobile number is required.');
  if (!isValidTimeString(input.shiftStart) || !isValidTimeString(input.shiftEnd)) {
    throw new Error('Valid shift start and end times are required.');
  }

  const empRef = doc(
    db,
    HOTELS_COLLECTION,
    input.hotelId,
    EMPLOYEES_SUBCOLLECTION,
    employeeId
  );
  const path = `${HOTELS_COLLECTION}/${input.hotelId}/${EMPLOYEES_SUBCOLLECTION}/${employeeId}`;

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(empRef);
      if (!snap.exists()) {
        throw new Error('Employee record not found.');
      }
      const data = snap.data();
      const existingUsed = parseIntegerBounded(data.annualLeaveUsed, 0, 365, 0);
      if (cleanEntitlement < existingUsed) {
        throw new Error('ENTITLEMENT_BELOW_USED');
      }

      tx.update(empRef, {
        fullName: cleanName,
        nationalId: cleanNationalId,
        mobileNumber: normalizedPhone,
        department: input.department,
        jobTitle: cleanJobTitle,
        shiftType: input.shiftType,
        shiftStart: input.shiftStart,
        shiftEnd: input.shiftEnd,
        workDays: cleanWorkDays,
        startDate: cleanStartDate,
        birthDate: cleanBirthDate ? cleanBirthDate : deleteField(),
        annualLeaveEntitlement: cleanEntitlement,
        annualLeaveUsed: existingUsed,
        annualLeaveYear: cleanLeaveYear,
        isActive: input.isActive,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'ENTITLEMENT_BELOW_USED') {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteHotelEmployee(
  hotelId: string,
  employeeId: string
): Promise<void> {
  const path = `${HOTELS_COLLECTION}/${hotelId}/${EMPLOYEES_SUBCOLLECTION}/${employeeId}`;
  try {
    await deleteDoc(
      doc(db, HOTELS_COLLECTION, hotelId, EMPLOYEES_SUBCOLLECTION, employeeId)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function upsertEmployeeWeekSchedule(params: {
  hotelId: string;
  ownerUid: string;
  employeeId: string;
  anchorDateKey: string;
  workDays: DayOfWeek[];
  shiftType: EmployeeShiftType;
  shiftStart: string;
  shiftEnd: string;
}): Promise<string> {
  if (!isValidDateKey(params.anchorDateKey)) {
    throw new Error('Valid YYYY-MM-DD week date is required.');
  }
  if (!isValidTimeString(params.shiftStart) || !isValidTimeString(params.shiftEnd)) {
    throw new Error('Valid shift start and end times are required.');
  }

  const weekStartKey = getWeekDateRange(params.anchorDateKey).startKey;
  const scheduleId = buildWeekScheduleId(params.employeeId, weekStartKey);
  const cleanWorkDays = normalizeWorkDays(params.workDays, []);
  const path = `${HOTELS_COLLECTION}/${params.hotelId}/${SCHEDULES_SUBCOLLECTION}/${scheduleId}`;
  const docRef = doc(
    db,
    HOTELS_COLLECTION,
    params.hotelId,
    SCHEDULES_SUBCOLLECTION,
    scheduleId
  );

  try {
    const existing = await getDoc(docRef);
    const mutableFields = {
      workDays: cleanWorkDays,
      shiftType: params.shiftType,
      shiftStart: params.shiftStart,
      shiftEnd: params.shiftEnd,
      updatedAt: serverTimestamp(),
    };

    if (existing.exists()) {
      await updateDoc(docRef, mutableFields);
    } else {
      await setDoc(docRef, {
        id: scheduleId,
        hotelId: params.hotelId,
        ownerUid: params.ownerUid,
        employeeId: params.employeeId,
        weekStartKey,
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    }
    return scheduleId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteEmployeeWeekSchedule(
  hotelId: string,
  scheduleId: string
): Promise<void> {
  const path = `${HOTELS_COLLECTION}/${hotelId}/${SCHEDULES_SUBCOLLECTION}/${scheduleId}`;
  try {
    await deleteDoc(
      doc(db, HOTELS_COLLECTION, hotelId, SCHEDULES_SUBCOLLECTION, scheduleId)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveWeeklyShiftScheduleDraft(params: {
  hotelId: string;
  ownerUid: string;
  anchorDateKey: string;
  shifts: ShiftPeriodSettings;
  assignments: Record<string, DayShiftAssignment>;
}): Promise<string> {
  if (!isValidDateKey(params.anchorDateKey)) {
    throw new Error('Valid YYYY-MM-DD week date is required.');
  }

  const { startKey, endKey } = getWeekDateRange(params.anchorDateKey);
  const scheduleId = buildWeeklyShiftScheduleId(startKey);
  const normalizedShifts = normalizeShiftPeriodSettings(params.shifts);
  const normalizedAssignments = normalizeWeekAssignments(params.assignments, startKey);
  const path = `${HOTELS_COLLECTION}/${params.hotelId}/${SCHEDULES_SUBCOLLECTION}/${scheduleId}`;
  const docRef = doc(
    db,
    HOTELS_COLLECTION,
    params.hotelId,
    SCHEDULES_SUBCOLLECTION,
    scheduleId
  );

  try {
    await runTransaction(db, async (tx) => {
      const existing = await tx.get(docRef);
      if (existing.exists() && existing.data().status === 'approved') {
        throw new Error('WEEKLY_SCHEDULE_LOCKED');
      }

      const mutableFields = {
        weekEndKey: endKey,
        status: 'draft' as const,
        shifts: normalizedShifts,
        assignments: normalizedAssignments,
        approvedAt: null,
        approvedByName: null,
        approvedByEmail: null,
        approvedByUid: null,
        updatedAt: serverTimestamp(),
      };

      if (existing.exists()) {
        tx.update(docRef, mutableFields);
      } else {
        tx.set(docRef, {
          id: scheduleId,
          hotelId: params.hotelId,
          ownerUid: params.ownerUid,
          weekStartKey: startKey,
          ...mutableFields,
          createdAt: serverTimestamp(),
        });
      }
    });
    return scheduleId;
  } catch (err) {
    if (err instanceof Error && err.message === 'WEEKLY_SCHEDULE_LOCKED') {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function approveWeeklyShiftSchedule(params: {
  hotelId: string;
  ownerUid: string;
  anchorDateKey: string;
  shifts: ShiftPeriodSettings;
  assignments: Record<string, DayShiftAssignment>;
  approvedByName: string;
  approvedByEmail?: string | null;
  approvedByUid: string;
}): Promise<string> {
  if (!isValidDateKey(params.anchorDateKey)) {
    throw new Error('Valid YYYY-MM-DD week date is required.');
  }
  const cleanApproverName = params.approvedByName.trim().slice(0, 120);
  if (!cleanApproverName) {
    throw new Error('APPROVER_NAME_REQUIRED');
  }

  const { startKey, endKey } = getWeekDateRange(params.anchorDateKey);
  const scheduleId = buildWeeklyShiftScheduleId(startKey);
  const normalizedShifts = normalizeShiftPeriodSettings(params.shifts);
  const normalizedAssignments = normalizeWeekAssignments(params.assignments, startKey);
  const conflicts = findWeeklyScheduleOverlapConflicts(
    normalizedAssignments,
    normalizedShifts
  );
  if (conflicts.length > 0) {
    throw new Error('OVERLAPPING_SHIFT_CONFLICT');
  }

  const cleanApproverEmail = params.approvedByEmail
    ? params.approvedByEmail.trim().slice(0, 200) || null
    : null;
  const path = `${HOTELS_COLLECTION}/${params.hotelId}/${SCHEDULES_SUBCOLLECTION}/${scheduleId}`;
  const docRef = doc(
    db,
    HOTELS_COLLECTION,
    params.hotelId,
    SCHEDULES_SUBCOLLECTION,
    scheduleId
  );

  try {
    await runTransaction(db, async (tx) => {
      const existing = await tx.get(docRef);
      if (existing.exists() && existing.data().status === 'approved') {
        throw new Error('WEEKLY_SCHEDULE_LOCKED');
      }

      const mutableFields = {
        weekEndKey: endKey,
        status: 'approved' as const,
        shifts: normalizedShifts,
        assignments: normalizedAssignments,
        approvedAt: serverTimestamp(),
        approvedByName: cleanApproverName,
        approvedByEmail: cleanApproverEmail,
        approvedByUid: params.approvedByUid,
        updatedAt: serverTimestamp(),
      };

      if (existing.exists()) {
        tx.update(docRef, mutableFields);
      } else {
        tx.set(docRef, {
          id: scheduleId,
          hotelId: params.hotelId,
          ownerUid: params.ownerUid,
          weekStartKey: startKey,
          ...mutableFields,
          createdAt: serverTimestamp(),
        });
      }
    });
    return scheduleId;
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message === 'WEEKLY_SCHEDULE_LOCKED' ||
        err.message === 'OVERLAPPING_SHIFT_CONFLICT' ||
        err.message === 'APPROVER_NAME_REQUIRED')
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function unapproveWeeklyShiftSchedule(params: {
  hotelId: string;
  scheduleId: string;
}): Promise<void> {
  const path = `${HOTELS_COLLECTION}/${params.hotelId}/${SCHEDULES_SUBCOLLECTION}/${params.scheduleId}`;
  const docRef = doc(
    db,
    HOTELS_COLLECTION,
    params.hotelId,
    SCHEDULES_SUBCOLLECTION,
    params.scheduleId
  );

  try {
    await updateDoc(docRef, {
      status: 'draft',
      approvedAt: null,
      approvedByName: null,
      approvedByEmail: null,
      approvedByUid: null,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function recordEmployeeCheckIn(params: {
  hotelId: string;
  ownerUid: string;
  employee: HotelEmployeeRecord;
  notes?: string;
  scheduleOverride?: {
    shiftType: EmployeeShiftType;
    shiftStart: string;
    shiftEnd: string;
    isScheduledWorkDay?: boolean;
  };
}): Promise<EmployeeAttendanceRecord> {
  const now = new Date();
  const dateKey = toLocalDateKey(now);
  const checkInTime = toLocalTimeString(now);
  const cleanNotes = (params.notes ?? '').trim().slice(0, 500);
  const recordId = buildAttendanceRecordId(params.employee.id, dateKey);

  const shiftType = params.scheduleOverride?.shiftType ?? params.employee.shiftType;
  const shiftStart = params.scheduleOverride?.shiftStart ?? params.employee.shiftStart;
  const shiftEnd = params.scheduleOverride?.shiftEnd ?? params.employee.shiftEnd;
  const isScheduledWorkDay = params.scheduleOverride?.isScheduledWorkDay ?? true;

  const metrics = calculateAttendanceMetrics({
    dateKey,
    shiftStart,
    shiftEnd,
    checkInAt: now,
    checkOutAt: null,
    status: 'present',
    isScheduledWorkDay,
  });

  const path = `${HOTELS_COLLECTION}/${params.hotelId}/${ATTENDANCE_SUBCOLLECTION}/${recordId}`;
  const docRef = doc(
    db,
    HOTELS_COLLECTION,
    params.hotelId,
    ATTENDANCE_SUBCOLLECTION,
    recordId
  );

  try {
    const existingSnap = await getDoc(docRef);
    const baseFields = {
      employeeName: params.employee.fullName.trim().slice(0, 120),
      department: params.employee.department,
      shiftType,
      shiftStart,
      shiftEnd,
      status: 'present' as const,
      leaveType: null,
      leaveRequestId: null,
      checkInAt: Timestamp.fromDate(now),
      checkOutAt: null,
      checkInTime,
      checkOutTime: null,
      notes: cleanNotes,
      workedMinutes: 0,
      lateMinutes: metrics.lateMinutes,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      updatedAt: serverTimestamp(),
    };

    if (existingSnap.exists()) {
      await updateDoc(docRef, {
        ...baseFields,
        checkInSignature: deleteField(),
        checkOutSignature: deleteField(),
      });
    } else {
      await setDoc(docRef, {
        id: recordId,
        hotelId: params.hotelId,
        ownerUid: params.ownerUid,
        employeeId: params.employee.id,
        dateKey,
        ...baseFields,
        createdAt: serverTimestamp(),
      });
    }

    return {
      id: recordId,
      hotelId: params.hotelId,
      ownerUid: params.ownerUid,
      employeeId: params.employee.id,
      employeeName: baseFields.employeeName,
      department: baseFields.department,
      shiftType: baseFields.shiftType,
      shiftStart: baseFields.shiftStart,
      shiftEnd: baseFields.shiftEnd,
      dateKey,
      status: 'present',
      checkInAt: now,
      checkOutAt: null,
      checkInTime,
      checkOutTime: null,
      notes: cleanNotes,
      workedMinutes: 0,
      lateMinutes: metrics.lateMinutes,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      createdAt: now,
      updatedAt: now,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function recordEmployeeCheckOut(params: {
  hotelId: string;
  record: EmployeeAttendanceRecord;
  notes?: string;
  isScheduledWorkDay?: boolean;
}): Promise<EmployeeAttendanceRecord> {
  const now = new Date();
  const checkOutTime = toLocalTimeString(now);
  const incomingNote = (params.notes ?? '').trim();
  const existingNote = (params.record.notes ?? '').trim();
  const combinedNotes =
    incomingNote && existingNote && incomingNote !== existingNote
      ? `${existingNote} · ${incomingNote}`.slice(0, 500)
      : (incomingNote || existingNote).slice(0, 500);

  const checkInAt = params.record.checkInAt ?? now;
  const metrics = calculateAttendanceMetrics({
    dateKey: params.record.dateKey,
    shiftStart: params.record.shiftStart,
    shiftEnd: params.record.shiftEnd,
    checkInAt,
    checkOutAt: now,
    status: 'present',
    isScheduledWorkDay: params.isScheduledWorkDay,
  });

  const path = `${HOTELS_COLLECTION}/${params.hotelId}/${ATTENDANCE_SUBCOLLECTION}/${params.record.id}`;
  const docRef = doc(
    db,
    HOTELS_COLLECTION,
    params.hotelId,
    ATTENDANCE_SUBCOLLECTION,
    params.record.id
  );

  try {
    await updateDoc(docRef, {
      checkOutAt: Timestamp.fromDate(now),
      checkOutTime,
      checkInSignature: deleteField(),
      checkOutSignature: deleteField(),
      notes: combinedNotes,
      workedMinutes: metrics.workedMinutes,
      lateMinutes: metrics.lateMinutes,
      earlyLeaveMinutes: metrics.earlyLeaveMinutes,
      overtimeMinutes: metrics.overtimeMinutes,
      updatedAt: serverTimestamp(),
    });

    return {
      ...params.record,
      checkOutAt: now,
      checkOutTime,
      notes: combinedNotes,
      workedMinutes: metrics.workedMinutes,
      lateMinutes: metrics.lateMinutes,
      earlyLeaveMinutes: metrics.earlyLeaveMinutes,
      overtimeMinutes: metrics.overtimeMinutes,
      updatedAt: now,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function recordSpecialAttendanceStatus(params: {
  hotelId: string;
  ownerUid: string;
  employee: HotelEmployeeRecord;
  dateKey: string;
  status: Exclude<AttendanceStatus, 'present'>;
  notes?: string;
}): Promise<void> {
  if (!isValidDateKey(params.dateKey)) {
    throw new Error('Valid YYYY-MM-DD date is required.');
  }

  const recordId = buildAttendanceRecordId(params.employee.id, params.dateKey);
  const cleanNotes = (params.notes ?? '').trim().slice(0, 500);
  const path = `${HOTELS_COLLECTION}/${params.hotelId}/${ATTENDANCE_SUBCOLLECTION}/${recordId}`;
  const docRef = doc(
    db,
    HOTELS_COLLECTION,
    params.hotelId,
    ATTENDANCE_SUBCOLLECTION,
    recordId
  );

  try {
    const existingSnap = await getDoc(docRef);
    const fields = {
      employeeName: params.employee.fullName.trim().slice(0, 120),
      department: params.employee.department,
      shiftType: params.employee.shiftType,
      shiftStart: params.employee.shiftStart,
      shiftEnd: params.employee.shiftEnd,
      status: params.status,
      leaveType: params.status === 'leave' ? ('special' as const) : null,
      leaveRequestId: null,
      checkInAt: null,
      checkOutAt: null,
      checkInTime: null,
      checkOutTime: null,
      notes: cleanNotes,
      workedMinutes: 0,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
      updatedAt: serverTimestamp(),
    };

    if (existingSnap.exists()) {
      await updateDoc(docRef, {
        ...fields,
        checkInSignature: deleteField(),
        checkOutSignature: deleteField(),
      });
    } else {
      await setDoc(docRef, {
        id: recordId,
        hotelId: params.hotelId,
        ownerUid: params.ownerUid,
        employeeId: params.employee.id,
        dateKey: params.dateKey,
        ...fields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteAttendanceRecord(
  hotelId: string,
  recordId: string
): Promise<void> {
  const path = `${HOTELS_COLLECTION}/${hotelId}/${ATTENDANCE_SUBCOLLECTION}/${recordId}`;
  try {
    await deleteDoc(
      doc(db, HOTELS_COLLECTION, hotelId, ATTENDANCE_SUBCOLLECTION, recordId)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function submitLeaveRequest(params: {
  hotelId: string;
  ownerUid: string;
  employee: HotelEmployeeRecord;
  leaveType: EmployeeLeaveType;
  startDate: string;
  endDate: string;
  notes?: string;
  weekSchedules: EmployeeWeekScheduleRecord[];
  weeklyShiftSchedules?: WeeklyShiftScheduleRecord[];
  defaultShifts?: ShiftPeriodSettings;
}): Promise<EmployeeLeaveRequestRecord> {
  if (!isValidDateKey(params.startDate) || !isValidDateKey(params.endDate)) {
    throw new Error('INVALID_LEAVE_DATES');
  }
  if (params.startDate > params.endDate) {
    throw new Error('INVALID_LEAVE_RANGE');
  }

  const calc = computeLeaveRequestDateKeys(
    params.leaveType,
    params.employee,
    params.startDate,
    params.endDate,
    params.weekSchedules,
    params.weeklyShiftSchedules,
    params.defaultShifts
  );

  if (calc.workDateKeys.length === 0) {
    throw new Error('NO_WORKDAYS_IN_RANGE');
  }
  if (calc.workDateKeys.length > MAX_LEAVE_REQUEST_WORKDAYS) {
    throw new Error('TOO_MANY_LEAVE_WORKDAYS');
  }

  if (params.leaveType === 'annual') {
    const remaining = calculateRemainingLeaveBalance(
      params.employee.annualLeaveEntitlement,
      params.employee.annualLeaveUsed
    );
    if (calc.workDateKeys.length > remaining) {
      throw new Error('INSUFFICIENT_LEAVE_BALANCE');
    }
  }

  const requestId = generateLeaveRequestId();
  const cleanNotes = (params.notes ?? '').trim().slice(0, 500);
  const cleanEmpName = params.employee.fullName.trim().slice(0, 120);
  const resolvedYear =
    params.employee.annualLeaveYear || DEFAULT_ANNUAL_LEAVE_YEAR;
  const path = `${HOTELS_COLLECTION}/${params.hotelId}/${LEAVE_REQUESTS_SUBCOLLECTION}/${requestId}`;
  const reqRef = doc(
    db,
    HOTELS_COLLECTION,
    params.hotelId,
    LEAVE_REQUESTS_SUBCOLLECTION,
    requestId
  );

  try {
    await setDoc(reqRef, {
      id: requestId,
      hotelId: params.hotelId,
      ownerUid: params.ownerUid,
      employeeId: params.employee.id,
      employeeName: cleanEmpName,
      department: params.employee.department,
      leaveType: params.leaveType,
      year: resolvedYear,
      startDate: params.startDate,
      endDate: params.endDate,
      daysCount: calc.workDateKeys.length,
      workDateKeys: calc.workDateKeys,
      notes: cleanNotes,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      approvedAt: null,
      rejectedAt: null,
      cancelledAt: null,
    });

    const now = new Date();
    return {
      id: requestId,
      hotelId: params.hotelId,
      ownerUid: params.ownerUid,
      employeeId: params.employee.id,
      employeeName: cleanEmpName,
      department: params.employee.department,
      leaveType: params.leaveType,
      year: resolvedYear,
      startDate: params.startDate,
      endDate: params.endDate,
      daysCount: calc.workDateKeys.length,
      workDateKeys: calc.workDateKeys,
      notes: cleanNotes,
      status: 'pending',
      createdAt: now,
      updatedAt: now,
      approvedAt: null,
      rejectedAt: null,
      cancelledAt: null,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function approvePendingLeaveRequest(params: {
  hotelId: string;
  requestId: string;
  weekSchedules?: EmployeeWeekScheduleRecord[];
  weeklyShiftSchedules?: WeeklyShiftScheduleRecord[];
}): Promise<void> {
  const reqRef = doc(
    db,
    HOTELS_COLLECTION,
    params.hotelId,
    LEAVE_REQUESTS_SUBCOLLECTION,
    params.requestId
  );
  const path = `${HOTELS_COLLECTION}/${params.hotelId}/${LEAVE_REQUESTS_SUBCOLLECTION}/${params.requestId}`;

  try {
    await runTransaction(db, async (tx) => {
      // Phase 1: All reads before any writes
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) {
        throw new Error('Leave request not found.');
      }
      const reqData = reqSnap.data();
      if (reqData.status !== 'pending') {
        throw new Error('LEAVE_NOT_PENDING');
      }

      const employeeId =
        typeof reqData.employeeId === 'string' ? reqData.employeeId : '';
      const leaveType = parseLeaveType(reqData.leaveType);
      const workDateKeys = Array.isArray(reqData.workDateKeys)
        ? reqData.workDateKeys.filter(
            (d): d is string => typeof d === 'string' && isValidDateKey(d)
          )
        : [];
      const daysCount = parseIntegerBounded(
        reqData.daysCount,
        1,
        MAX_LEAVE_REQUEST_WORKDAYS,
        Math.max(1, workDateKeys.length)
      );
      const cleanEmpName =
        typeof reqData.employeeName === 'string'
          ? reqData.employeeName.trim().slice(0, 120)
          : '';
      const cleanNotes =
        typeof reqData.notes === 'string' ? reqData.notes.trim().slice(0, 500) : '';
      const ownerUid =
        typeof reqData.ownerUid === 'string' ? reqData.ownerUid : '';
      const department = parseDepartment(reqData.department);

      const empRef = doc(
        db,
        HOTELS_COLLECTION,
        params.hotelId,
        EMPLOYEES_SUBCOLLECTION,
        employeeId
      );
      const empSnap = await tx.get(empRef);
      if (!empSnap.exists()) {
        throw new Error('Employee record not found.');
      }

      const empData = empSnap.data();
      const attRefs = workDateKeys.map((dk) =>
        doc(
          db,
          HOTELS_COLLECTION,
          params.hotelId,
          ATTENDANCE_SUBCOLLECTION,
          buildAttendanceRecordId(employeeId, dk)
        )
      );
      const attSnaps = await Promise.all(attRefs.map((ref) => tx.get(ref)));

      for (const attSnap of attSnaps) {
        if (attSnap.exists()) {
          const attData = attSnap.data();
          if (
            attData.status === 'leave' &&
            (attData.leaveType === 'annual' || attData.leaveType === 'sick') &&
            attData.leaveRequestId !== params.requestId
          ) {
            throw new Error('OVERLAPPING_ANNUAL_LEAVE');
          }
        }
      }

      const empShiftType = parseShiftType(empData.shiftType);
      const empShiftStart =
        typeof empData.shiftStart === 'string' && isValidTimeString(empData.shiftStart)
          ? empData.shiftStart
          : '07:00';
      const empShiftEnd =
        typeof empData.shiftEnd === 'string' && isValidTimeString(empData.shiftEnd)
          ? empData.shiftEnd
          : '15:00';

      if (leaveType === 'annual') {
        const entitlement = parseIntegerBounded(
          empData.annualLeaveEntitlement,
          0,
          365,
          DEFAULT_ANNUAL_LEAVE_ENTITLEMENT
        );
        const currentUsed = parseIntegerBounded(
          empData.annualLeaveUsed,
          0,
          entitlement,
          0
        );
        const resolvedYear = parseIntegerBounded(
          empData.annualLeaveYear,
          2020,
          2100,
          DEFAULT_ANNUAL_LEAVE_YEAR
        );

        const deduction = computeDeductedLeaveBalance(
          entitlement,
          currentUsed,
          daysCount
        );
        if (!deduction.ok) {
          throw new Error('INSUFFICIENT_LEAVE_BALANCE');
        }

        tx.update(empRef, {
          annualLeaveEntitlement: entitlement,
          annualLeaveUsed: deduction.nextUsed,
          annualLeaveYear: resolvedYear,
          updatedAt: serverTimestamp(),
        });
      }

      // Phase 2: Update request status & write attendance leave records
      tx.update(reqRef, {
        status: 'approved',
        approvedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const empPlaceholder: HotelEmployeeRecord = {
        id: employeeId,
        hotelId: params.hotelId,
        ownerUid,
        fullName: cleanEmpName || (typeof empData.fullName === 'string' ? empData.fullName : ''),
        nationalId: typeof empData.nationalId === 'string' ? empData.nationalId : '',
        mobileNumber: typeof empData.mobileNumber === 'string' ? empData.mobileNumber : '',
        department,
        jobTitle: typeof empData.jobTitle === 'string' ? empData.jobTitle : '',
        shiftType: empShiftType,
        shiftStart: empShiftStart,
        shiftEnd: empShiftEnd,
        workDays: Array.isArray(empData.workDays)
          ? normalizeWorkDays(empData.workDays, DEFAULT_WORK_DAYS)
          : [...DEFAULT_WORK_DAYS],
        startDate:
          typeof empData.startDate === 'string' && isValidDateKey(empData.startDate)
            ? empData.startDate
            : undefined,
        annualLeaveEntitlement: parseIntegerBounded(
          empData.annualLeaveEntitlement,
          0,
          365,
          DEFAULT_ANNUAL_LEAVE_ENTITLEMENT
        ),
        annualLeaveUsed: parseIntegerBounded(empData.annualLeaveUsed, 0, 365, 0),
        annualLeaveYear: parseIntegerBounded(
          empData.annualLeaveYear,
          2020,
          2100,
          DEFAULT_ANNUAL_LEAVE_YEAR
        ),
        isActive: empData.isActive !== false,
        createdAt: parseTimestamp(empData.createdAt),
        updatedAt: null,
      };

      workDateKeys.forEach((dk, idx) => {
        const resolvedSchedule =
          params.weeklyShiftSchedules !== undefined
            ? (() => {
                const effective = resolveEffectiveEmployeeShiftForDate(
                  empPlaceholder,
                  dk,
                  params.weeklyShiftSchedules
                );
                if (effective.primarySlot && effective.shiftStart && effective.shiftEnd) {
                  return {
                    shiftType: effective.primarySlot as EmployeeShiftType,
                    shiftStart: effective.shiftStart,
                    shiftEnd: effective.shiftEnd,
                  };
                }
                return {
                  shiftType: empShiftType,
                  shiftStart: empShiftStart,
                  shiftEnd: empShiftEnd,
                };
              })()
            : resolveEmployeeScheduleForDate(
                empPlaceholder,
                dk,
                params.weekSchedules ?? []
              );

        const attRef = attRefs[idx];
        const attSnap = attSnaps[idx];
        const mutableFields = {
          employeeName: empPlaceholder.fullName.trim().slice(0, 120),
          department,
          shiftType: resolvedSchedule.shiftType,
          shiftStart: resolvedSchedule.shiftStart,
          shiftEnd: resolvedSchedule.shiftEnd,
          status: 'leave' as const,
          leaveType,
          leaveRequestId: params.requestId,
          checkInAt: null,
          checkOutAt: null,
          checkInTime: null,
          checkOutTime: null,
          notes: cleanNotes,
          workedMinutes: 0,
          lateMinutes: 0,
          earlyLeaveMinutes: 0,
          overtimeMinutes: 0,
          updatedAt: serverTimestamp(),
        };

        if (attSnap.exists()) {
          tx.update(attRef, {
            ...mutableFields,
            checkInSignature: deleteField(),
            checkOutSignature: deleteField(),
          });
        } else {
          tx.set(attRef, {
            id: buildAttendanceRecordId(employeeId, dk),
            hotelId: params.hotelId,
            ownerUid,
            employeeId,
            dateKey: dk,
            ...mutableFields,
            createdAt: serverTimestamp(),
          });
        }
      });
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message === 'INSUFFICIENT_LEAVE_BALANCE' ||
        err.message === 'OVERLAPPING_ANNUAL_LEAVE' ||
        err.message === 'LEAVE_NOT_PENDING')
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function rejectPendingLeaveRequest(params: {
  hotelId: string;
  requestId: string;
}): Promise<void> {
  const reqRef = doc(
    db,
    HOTELS_COLLECTION,
    params.hotelId,
    LEAVE_REQUESTS_SUBCOLLECTION,
    params.requestId
  );
  const path = `${HOTELS_COLLECTION}/${params.hotelId}/${LEAVE_REQUESTS_SUBCOLLECTION}/${params.requestId}`;

  try {
    await runTransaction(db, async (tx) => {
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) {
        throw new Error('Leave request not found.');
      }
      if (reqSnap.data().status !== 'pending') {
        throw new Error('LEAVE_NOT_PENDING');
      }
      tx.update(reqRef, {
        status: 'rejected',
        rejectedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'LEAVE_NOT_PENDING') {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cancelApprovedAnnualLeaveRequest(params: {
  hotelId: string;
  requestId: string;
}): Promise<void> {
  const reqRef = doc(
    db,
    HOTELS_COLLECTION,
    params.hotelId,
    LEAVE_REQUESTS_SUBCOLLECTION,
    params.requestId
  );
  const path = `${HOTELS_COLLECTION}/${params.hotelId}/${LEAVE_REQUESTS_SUBCOLLECTION}/${params.requestId}`;

  try {
    await runTransaction(db, async (tx) => {
      const reqSnap = await tx.get(reqRef);
      if (!reqSnap.exists()) {
        throw new Error('Leave request not found.');
      }
      const reqData = reqSnap.data();
      if (reqData.status !== 'approved') {
        throw new Error('Leave request is already cancelled.');
      }

      const leaveType = parseLeaveType(reqData.leaveType);
      const employeeId =
        typeof reqData.employeeId === 'string' ? reqData.employeeId : '';
      const workDateKeys = Array.isArray(reqData.workDateKeys)
        ? reqData.workDateKeys.filter(
            (d): d is string => typeof d === 'string' && isValidDateKey(d)
          )
        : [];
      const daysCount = parseIntegerBounded(
        reqData.daysCount,
        0,
        365,
        workDateKeys.length
      );

      const empRef =
        leaveType === 'annual' && employeeId
          ? doc(
              db,
              HOTELS_COLLECTION,
              params.hotelId,
              EMPLOYEES_SUBCOLLECTION,
              employeeId
            )
          : null;
      const empSnap = empRef ? await tx.get(empRef) : null;

      const attRefs = workDateKeys.map((dk) =>
        doc(
          db,
          HOTELS_COLLECTION,
          params.hotelId,
          ATTENDANCE_SUBCOLLECTION,
          buildAttendanceRecordId(employeeId, dk)
        )
      );
      const attSnaps = await Promise.all(attRefs.map((ref) => tx.get(ref)));

      if (leaveType === 'annual' && empRef && empSnap && empSnap.exists()) {
        const empData = empSnap.data();
        const entitlement = parseIntegerBounded(
          empData.annualLeaveEntitlement,
          0,
          365,
          DEFAULT_ANNUAL_LEAVE_ENTITLEMENT
        );
        const currentUsed = parseIntegerBounded(
          empData.annualLeaveUsed,
          0,
          entitlement,
          0
        );
        const year = parseIntegerBounded(
          empData.annualLeaveYear,
          2020,
          2100,
          DEFAULT_ANNUAL_LEAVE_YEAR
        );

        const restored = computeRestoredLeaveBalance(
          entitlement,
          currentUsed,
          daysCount
        );
        tx.update(empRef, {
          annualLeaveEntitlement: entitlement,
          annualLeaveUsed: restored.nextUsed,
          annualLeaveYear: year,
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(reqRef, {
        status: 'cancelled',
        cancelledAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const attSnap of attSnaps) {
        if (attSnap.exists() && attSnap.data().leaveRequestId === params.requestId) {
          tx.delete(attSnap.ref);
        }
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
