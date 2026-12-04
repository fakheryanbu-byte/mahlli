import type {
  AttendanceFilterPeriod,
  AttendanceStatus,
  DayOfWeek,
  DayShiftAssignment,
  EmployeeAttendanceRecord,
  EmployeeLeaveRequestRecord,
  EmployeeLeaveType,
  EmployeeShiftType,
  EmployeeWeekScheduleRecord,
  HotelEmployeeRecord,
  MonthlyEmployeeSummary,
  ShiftPeriodSettings,
  ShiftSlotKey,
  ShiftTimeWindow,
  WeeklyShiftScheduleRecord,
} from '../types/guest';

export const SHIFT_DEFAULTS: Record<EmployeeShiftType, { start: string; end: string }> = {
  morning: { start: '07:00', end: '15:00' },
  evening: { start: '15:00', end: '23:00' },
  night: { start: '23:00', end: '07:00' },
};

export const DEFAULT_SHIFT_PERIOD_SETTINGS: ShiftPeriodSettings = {
  morning: { start: '07:00', end: '15:00' },
  evening: { start: '15:00', end: '23:00' },
};

export const SHIFT_SLOTS: ShiftSlotKey[] = ['morning', 'evening'];
export const MAX_EMPLOYEES_PER_SHIFT_CELL = 50;

export const WEEKDAY_ORDER: DayOfWeek[] = [0, 1, 2, 3, 4, 5, 6];
export const DEFAULT_WORK_DAYS: DayOfWeek[] = [0, 1, 2, 3, 4, 6];
export const DEFAULT_ANNUAL_LEAVE_ENTITLEMENT = 21;
export const DEFAULT_ANNUAL_LEAVE_YEAR = 2026;
export const MAX_LEAVE_REQUEST_WORKDAYS = 60;

export function normalizeWorkDays(
  raw: unknown,
  fallback: DayOfWeek[] = DEFAULT_WORK_DAYS
): DayOfWeek[] {
  if (!Array.isArray(raw)) {
    return [...fallback];
  }
  const unique = new Set<DayOfWeek>();
  for (const item of raw) {
    if (typeof item === 'number' && Number.isInteger(item) && item >= 0 && item <= 6) {
      unique.add(item as DayOfWeek);
    }
  }
  return WEEKDAY_ORDER.filter((day) => unique.has(day));
}

export function buildWorkDaysFromOffDay(offDay: DayOfWeek): DayOfWeek[] {
  return WEEKDAY_ORDER.filter((day) => day !== offDay);
}

export function getWeeklyOffDay(
  workDays: DayOfWeek[] | undefined,
  fallback: DayOfWeek = 5
): DayOfWeek {
  const normalized = normalizeWorkDays(workDays, DEFAULT_WORK_DAYS);
  const workSet = new Set(normalized);
  if (!workSet.has(fallback)) return fallback;
  const firstOff = WEEKDAY_ORDER.find((day) => !workSet.has(day));
  return firstOff !== undefined ? firstOff : fallback;
}

export function getEffectiveEmployeeStartDate(
  employee: Pick<HotelEmployeeRecord, 'startDate' | 'createdAt'>
): string {
  if (employee.startDate && isValidDateKey(employee.startDate)) {
    return employee.startDate;
  }
  if (employee.createdAt) {
    return toLocalDateKey(employee.createdAt);
  }
  return '';
}

function pad2(num: number): string {
  return String(num).padStart(2, '0');
}

export function toLocalDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function toLocalMonthKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

export function toLocalTimeString(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours * 60 + minutes;
}

export function isValidTimeString(hhmm: string): boolean {
  return parseTimeToMinutes(hhmm) !== null;
}

export function isValidDateKey(dateKey: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function getDayOfWeekFromDateKey(dateKey: string): DayOfWeek {
  if (!isValidDateKey(dateKey)) {
    return new Date().getDay() as DayOfWeek;
  }
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d).getDay() as DayOfWeek;
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return toLocalDateKey(dt);
}

export function buildLocalDateTime(dateKey: string, hhmm: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  const totalMinutes = parseTimeToMinutes(hhmm) ?? 0;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return new Date(y, m - 1, d, hours, minutes, 0, 0);
}

export function getWeekDateRange(dateKey: string): { startKey: string; endKey: string } {
  if (!isValidDateKey(dateKey)) {
    const today = toLocalDateKey(new Date());
    return getWeekDateRange(today);
  }
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dayOfWeek = dt.getDay(); // 0 (Sun) - 6 (Sat)
  const start = new Date(y, m - 1, d - dayOfWeek);
  const end = new Date(y, m - 1, d - dayOfWeek + 6);
  return {
    startKey: toLocalDateKey(start),
    endKey: toLocalDateKey(end),
  };
}

export function getWeekDatesList(
  anchorDateKey: string
): { dateKey: string; dayOfWeek: DayOfWeek }[] {
  const { startKey } = getWeekDateRange(anchorDateKey);
  return WEEKDAY_ORDER.map((dayOfWeek, index) => ({
    dateKey: addDaysToDateKey(startKey, index),
    dayOfWeek,
  }));
}

export function getMonthDateRange(monthKey: string): { startKey: string; endKey: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) {
    const fallback = toLocalMonthKey(new Date());
    return getMonthDateRange(fallback);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const lastDay = new Date(year, month, 0).getDate();
  return {
    startKey: `${match[1]}-${match[2]}-01`,
    endKey: `${match[1]}-${match[2]}-${pad2(lastDay)}`,
  };
}

export function isDateKeyInPeriod(
  dateKey: string,
  period: AttendanceFilterPeriod,
  anchorDateKey: string,
  anchorMonthKey: string
): boolean {
  if (!isValidDateKey(dateKey)) return false;
  if (period === 'day') {
    return dateKey === anchorDateKey;
  }
  if (period === 'week') {
    const { startKey, endKey } = getWeekDateRange(anchorDateKey);
    return dateKey >= startKey && dateKey <= endKey;
  }
  const { startKey, endKey } = getMonthDateRange(anchorMonthKey);
  return dateKey >= startKey && dateKey <= endKey;
}

export interface ResolvedDaySchedule {
  isScheduledWorkDay: boolean;
  shiftType: EmployeeShiftType;
  shiftStart: string;
  shiftEnd: string;
  weekStartKey: string;
  hasWeekOverride: boolean;
  workDays: DayOfWeek[];
}

export function resolveEmployeeScheduleForDate(
  employee: HotelEmployeeRecord,
  dateKey: string,
  weekSchedules: EmployeeWeekScheduleRecord[] = []
): ResolvedDaySchedule {
  const { startKey } = getWeekDateRange(dateKey);
  const dayOfWeek = getDayOfWeekFromDateKey(dateKey);
  const override = weekSchedules.find(
    (item) => item.employeeId === employee.id && item.weekStartKey === startKey
  );

  if (override) {
    const workDays = normalizeWorkDays(override.workDays, []);
    return {
      isScheduledWorkDay: workDays.includes(dayOfWeek),
      shiftType: override.shiftType,
      shiftStart: override.shiftStart,
      shiftEnd: override.shiftEnd,
      weekStartKey: startKey,
      hasWeekOverride: true,
      workDays,
    };
  }

  const workDays = normalizeWorkDays(employee.workDays, WEEKDAY_ORDER);
  return {
    isScheduledWorkDay: workDays.includes(dayOfWeek),
    shiftType: employee.shiftType,
    shiftStart: employee.shiftStart,
    shiftEnd: employee.shiftEnd,
    weekStartKey: startKey,
    hasWeekOverride: false,
    workDays,
  };
}

export function buildWeeklyShiftScheduleId(weekStartKey: string): string {
  return `week_${weekStartKey}`;
}

export function normalizeShiftTimeWindow(
  raw: unknown,
  fallback: ShiftTimeWindow
): ShiftTimeWindow {
  if (!raw || typeof raw !== 'object') {
    return { ...fallback };
  }
  const obj = raw as { start?: unknown; end?: unknown };
  const start =
    typeof obj.start === 'string' && isValidTimeString(obj.start)
      ? obj.start.trim()
      : fallback.start;
  const end =
    typeof obj.end === 'string' && isValidTimeString(obj.end)
      ? obj.end.trim()
      : fallback.end;
  return { start, end };
}

export function normalizeShiftPeriodSettings(raw: unknown): ShiftPeriodSettings {
  if (!raw || typeof raw !== 'object') {
    return {
      morning: { ...DEFAULT_SHIFT_PERIOD_SETTINGS.morning },
      evening: { ...DEFAULT_SHIFT_PERIOD_SETTINGS.evening },
    };
  }
  const obj = raw as { morning?: unknown; evening?: unknown };
  return {
    morning: normalizeShiftTimeWindow(obj.morning, DEFAULT_SHIFT_PERIOD_SETTINGS.morning),
    evening: normalizeShiftTimeWindow(obj.evening, DEFAULT_SHIFT_PERIOD_SETTINGS.evening),
  };
}

export function createEmptyWeekAssignments(
  weekStartKey: string
): Record<string, DayShiftAssignment> {
  const days = getWeekDatesList(weekStartKey);
  const result: Record<string, DayShiftAssignment> = {};
  for (const { dateKey } of days) {
    result[dateKey] = { morning: [], evening: [] };
  }
  return result;
}

function normalizeEmployeeIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        out.push(trimmed);
        if (out.length >= MAX_EMPLOYEES_PER_SHIFT_CELL) break;
      }
    }
  }
  return out;
}

const VALID_HOTEL_ID_REGEX = /^[a-zA-Z0-9_-]{2,128}$/;

export function getSlotLocationKey(
  slot: ShiftSlotKey
): 'morningLocations' | 'eveningLocations' {
  return slot === 'morning' ? 'morningLocations' : 'eveningLocations';
}

export function getAssignedWorkLocationId(
  day: DayShiftAssignment | undefined,
  slot: ShiftSlotKey,
  employeeId: string,
  fallbackHotelId: string
): string {
  const locMap = day?.[getSlotLocationKey(slot)];
  const assigned = locMap?.[employeeId];
  return typeof assigned === 'string' && VALID_HOTEL_ID_REGEX.test(assigned)
    ? assigned
    : fallbackHotelId;
}

function normalizeSlotLocations(
  raw: unknown,
  allowedEmployeeIds: string[]
): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || allowedEmployeeIds.length === 0) {
    return undefined;
  }
  const allowedSet = new Set(allowedEmployeeIds);
  const record = raw as Record<string, unknown>;
  const out: Record<string, string> = {};
  let count = 0;
  for (const [empId, val] of Object.entries(record)) {
    if (!allowedSet.has(empId)) continue;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (VALID_HOTEL_ID_REGEX.test(trimmed)) {
        out[empId] = trimmed;
        count += 1;
      }
    }
  }
  return count > 0 ? out : undefined;
}

export function normalizeWeekAssignments(
  raw: unknown,
  weekStartKey: string
): Record<string, DayShiftAssignment> {
  const base = createEmptyWeekAssignments(weekStartKey);
  if (!raw || typeof raw !== 'object') return base;
  const record = raw as Record<string, unknown>;
  for (const dateKey of Object.keys(base)) {
    const dayRaw = record[dateKey];
    if (dayRaw && typeof dayRaw === 'object') {
      const dayObj = dayRaw as {
        morning?: unknown;
        evening?: unknown;
        morningLocations?: unknown;
        eveningLocations?: unknown;
      };
      const morning = normalizeEmployeeIdList(dayObj.morning);
      const evening = normalizeEmployeeIdList(dayObj.evening);
      const morningLocations = normalizeSlotLocations(dayObj.morningLocations, morning);
      const eveningLocations = normalizeSlotLocations(dayObj.eveningLocations, evening);
      const normalizedDay: DayShiftAssignment = { morning, evening };
      if (morningLocations) {
        normalizedDay.morningLocations = morningLocations;
      }
      if (eveningLocations) {
        normalizedDay.eveningLocations = eveningLocations;
      }
      base[dateKey] = normalizedDay;
    }
  }
  return base;
}

function toNormalizedInterval(window: ShiftTimeWindow): [number, number] | null {
  const s = parseTimeToMinutes(window.start);
  const e = parseTimeToMinutes(window.end);
  if (s === null || e === null) return null;
  const endAdjusted = e <= s ? e + 1440 : e;
  return [s, endAdjusted];
}

export function doShiftWindowsOverlap(
  a: ShiftTimeWindow,
  b: ShiftTimeWindow
): boolean {
  const ia = toNormalizedInterval(a);
  const ib = toNormalizedInterval(b);
  if (!ia || !ib) return false;
  const [a0, a1] = ia;
  const [b0, b1] = ib;
  const intervalsA: [number, number][] = [
    [a0, a1],
    [a0 + 1440, a1 + 1440],
  ];
  const intervalsB: [number, number][] = [
    [b0, b1],
    [b0 + 1440, b1 + 1440],
  ];
  for (const [x0, x1] of intervalsA) {
    for (const [y0, y1] of intervalsB) {
      if (x0 < y1 && y0 < x1) {
        return true;
      }
    }
  }
  return false;
}

export interface ShiftOverlapConflict {
  dateKey: string;
  employeeId: string;
}

export function findWeeklyScheduleOverlapConflicts(
  assignments: Record<string, DayShiftAssignment>,
  shifts: ShiftPeriodSettings
): ShiftOverlapConflict[] {
  if (!doShiftWindowsOverlap(shifts.morning, shifts.evening)) {
    return [];
  }
  const conflicts: ShiftOverlapConflict[] = [];
  for (const dateKey of Object.keys(assignments).sort()) {
    const day = assignments[dateKey];
    if (!day) continue;
    const morningSet = new Set(day.morning);
    for (const empId of day.evening) {
      if (morningSet.has(empId)) {
        conflicts.push({ dateKey, employeeId: empId });
      }
    }
  }
  return conflicts;
}

export function copyAssignmentsFromPreviousWeek(
  prevSchedule: WeeklyShiftScheduleRecord,
  targetWeekStartKey: string
): Record<string, DayShiftAssignment> {
  const prevDays = getWeekDatesList(prevSchedule.weekStartKey);
  const targetDays = getWeekDatesList(targetWeekStartKey);
  const result = createEmptyWeekAssignments(targetWeekStartKey);
  for (let i = 0; i < targetDays.length; i += 1) {
    const prevDateKey = prevDays[i]?.dateKey;
    const targetDateKey = targetDays[i]?.dateKey;
    if (!prevDateKey || !targetDateKey) continue;
    const src = prevSchedule.assignments[prevDateKey];
    if (src) {
      const copied: DayShiftAssignment = {
        morning: [...src.morning],
        evening: [...src.evening],
      };
      const morningLocations = normalizeSlotLocations(src.morningLocations, copied.morning);
      const eveningLocations = normalizeSlotLocations(src.eveningLocations, copied.evening);
      if (morningLocations) copied.morningLocations = morningLocations;
      if (eveningLocations) copied.eveningLocations = eveningLocations;
      result[targetDateKey] = copied;
    }
  }
  return result;
}

export function isMinuteWithinShiftWindow(
  nowMinutes: number,
  window: ShiftTimeWindow
): boolean {
  const start = parseTimeToMinutes(window.start);
  const end = parseTimeToMinutes(window.end);
  if (start === null || end === null) return false;
  if (end > start) {
    return nowMinutes >= start && nowMinutes < end;
  }
  // Overnight shift (e.g. 22:00 - 06:00 or equal 24h)
  if (end === start) return true;
  return nowMinutes >= start || nowMinutes < end;
}

export function detectActiveShiftSlot(
  now: Date,
  shifts: ShiftPeriodSettings
): ShiftSlotKey | null {
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  if (isMinuteWithinShiftWindow(nowMinutes, shifts.morning)) {
    return 'morning';
  }
  if (isMinuteWithinShiftWindow(nowMinutes, shifts.evening)) {
    return 'evening';
  }
  return null;
}

export interface ApprovedDayShiftResolution {
  hasApprovedWeekSchedule: boolean;
  isScheduledWorkDay: boolean;
  assignedSlots: ShiftSlotKey[];
  primarySlot: ShiftSlotKey | null;
  shiftStart: string | null;
  shiftEnd: string | null;
  slotLocations?: Partial<Record<ShiftSlotKey, string>>;
}

export function resolveApprovedShiftForDate(
  employeeId: string,
  dateKey: string,
  weeklyShiftSchedules: WeeklyShiftScheduleRecord[]
): ApprovedDayShiftResolution {
  if (!isValidDateKey(dateKey)) {
    return {
      hasApprovedWeekSchedule: false,
      isScheduledWorkDay: false,
      assignedSlots: [],
      primarySlot: null,
      shiftStart: null,
      shiftEnd: null,
    };
  }
  const { startKey } = getWeekDateRange(dateKey);
  const approvedSchedule = weeklyShiftSchedules.find(
    (s) => s.status === 'approved' && s.weekStartKey === startKey
  );
  if (!approvedSchedule) {
    return {
      hasApprovedWeekSchedule: false,
      isScheduledWorkDay: false,
      assignedSlots: [],
      primarySlot: null,
      shiftStart: null,
      shiftEnd: null,
    };
  }

  const dayAssign = approvedSchedule.assignments[dateKey];
  const assignedSlots: ShiftSlotKey[] = [];
  const slotLocations: Partial<Record<ShiftSlotKey, string>> = {};
  if (dayAssign?.morning.includes(employeeId)) {
    assignedSlots.push('morning');
    slotLocations.morning = getAssignedWorkLocationId(
      dayAssign,
      'morning',
      employeeId,
      approvedSchedule.hotelId
    );
  }
  if (dayAssign?.evening.includes(employeeId)) {
    assignedSlots.push('evening');
    slotLocations.evening = getAssignedWorkLocationId(
      dayAssign,
      'evening',
      employeeId,
      approvedSchedule.hotelId
    );
  }

  const primarySlot = assignedSlots[0] ?? null;
  return {
    hasApprovedWeekSchedule: true,
    isScheduledWorkDay: assignedSlots.length > 0,
    assignedSlots,
    primarySlot,
    shiftStart: primarySlot ? approvedSchedule.shifts[primarySlot].start : null,
    shiftEnd: primarySlot ? approvedSchedule.shifts[primarySlot].end : null,
    ...(assignedSlots.length > 0 ? { slotLocations } : {}),
  };
}

export function buildDefaultWeekAssignmentsForEmployees(
  weekStartKey: string,
  employees: HotelEmployeeRecord[]
): Record<string, DayShiftAssignment> {
  const result = createEmptyWeekAssignments(weekStartKey);
  const days = getWeekDatesList(weekStartKey);
  const activeEmployees = employees.filter((emp) => emp.isActive);

  for (const { dateKey, dayOfWeek } of days) {
    const morning: string[] = [];
    const evening: string[] = [];
    for (const emp of activeEmployees) {
      const empStart = getEffectiveEmployeeStartDate(emp);
      if (empStart && dateKey < empStart) continue;
      const workDays = normalizeWorkDays(emp.workDays, DEFAULT_WORK_DAYS);
      if (!workDays.includes(dayOfWeek)) continue;
      if (emp.shiftType === 'evening') {
        if (evening.length < MAX_EMPLOYEES_PER_SHIFT_CELL) {
          evening.push(emp.id);
        }
      } else if (morning.length < MAX_EMPLOYEES_PER_SHIFT_CELL) {
        morning.push(emp.id);
      }
    }
    result[dateKey] = { morning, evening };
  }
  return result;
}

export interface EffectiveDayShiftResolution {
  source: 'approved' | 'default' | 'unscheduled';
  hasApprovedWeekSchedule: boolean;
  isScheduledWorkDay: boolean;
  assignedSlots: ShiftSlotKey[];
  primarySlot: ShiftSlotKey | null;
  shiftStart: string | null;
  shiftEnd: string | null;
  slotLocations?: Partial<Record<ShiftSlotKey, string>>;
}

function isEmployeeInScheduleWeek(
  employeeId: string,
  schedule: WeeklyShiftScheduleRecord
): boolean {
  return Object.values(schedule.assignments).some(
    (day) =>
      day.morning.includes(employeeId) || day.evening.includes(employeeId)
  );
}

export function resolveEffectiveEmployeeShiftForDate(
  employee: HotelEmployeeRecord,
  dateKey: string,
  weeklyShiftSchedules: WeeklyShiftScheduleRecord[],
  defaultShifts: ShiftPeriodSettings = DEFAULT_SHIFT_PERIOD_SETTINGS
): EffectiveDayShiftResolution {
  if (!employee.isActive || !isValidDateKey(dateKey)) {
    return {
      source: 'unscheduled',
      hasApprovedWeekSchedule: false,
      isScheduledWorkDay: false,
      assignedSlots: [],
      primarySlot: null,
      shiftStart: null,
      shiftEnd: null,
    };
  }

  const empStart = getEffectiveEmployeeStartDate(employee);
  if (empStart && dateKey < empStart) {
    return {
      source: 'unscheduled',
      hasApprovedWeekSchedule: false,
      isScheduledWorkDay: false,
      assignedSlots: [],
      primarySlot: null,
      shiftStart: null,
      shiftEnd: null,
    };
  }

  const { startKey } = getWeekDateRange(dateKey);
  const approvedSchedule = weeklyShiftSchedules.find(
    (s) => s.status === 'approved' && s.weekStartKey === startKey
  );

  if (approvedSchedule) {
    const hiredAfterApproval =
      !isEmployeeInScheduleWeek(employee.id, approvedSchedule) &&
      Boolean(
        approvedSchedule.approvedAt &&
          employee.createdAt &&
          employee.createdAt.getTime() > approvedSchedule.approvedAt.getTime()
      );

    if (!hiredAfterApproval) {
      const dayAssign = approvedSchedule.assignments[dateKey];
      const assignedSlots: ShiftSlotKey[] = [];
      const slotLocations: Partial<Record<ShiftSlotKey, string>> = {};
      if (dayAssign?.morning.includes(employee.id)) {
        assignedSlots.push('morning');
        slotLocations.morning = getAssignedWorkLocationId(
          dayAssign,
          'morning',
          employee.id,
          approvedSchedule.hotelId || employee.hotelId
        );
      }
      if (dayAssign?.evening.includes(employee.id)) {
        assignedSlots.push('evening');
        slotLocations.evening = getAssignedWorkLocationId(
          dayAssign,
          'evening',
          employee.id,
          approvedSchedule.hotelId || employee.hotelId
        );
      }
      const primarySlot = assignedSlots[0] ?? null;
      return {
        source: 'approved',
        hasApprovedWeekSchedule: true,
        isScheduledWorkDay: assignedSlots.length > 0,
        assignedSlots,
        primarySlot,
        shiftStart: primarySlot ? approvedSchedule.shifts[primarySlot].start : null,
        shiftEnd: primarySlot ? approvedSchedule.shifts[primarySlot].end : null,
        ...(assignedSlots.length > 0 ? { slotLocations } : {}),
      };
    }
  }

  const activeShifts = approvedSchedule?.shifts ?? defaultShifts;
  const workDays = normalizeWorkDays(employee.workDays, DEFAULT_WORK_DAYS);
  const dayOfWeek = getDayOfWeekFromDateKey(dateKey);
  const isWorkDay = workDays.includes(dayOfWeek);
  const defaultSlot: ShiftSlotKey =
    employee.shiftType === 'evening' ? 'evening' : 'morning';

  return {
    source: 'default',
    hasApprovedWeekSchedule: Boolean(approvedSchedule),
    isScheduledWorkDay: isWorkDay,
    assignedSlots: isWorkDay ? [defaultSlot] : [],
    primarySlot: isWorkDay ? defaultSlot : null,
    shiftStart: isWorkDay ? activeShifts[defaultSlot].start : null,
    shiftEnd: isWorkDay ? activeShifts[defaultSlot].end : null,
    ...(isWorkDay && employee.hotelId
      ? { slotLocations: { [defaultSlot]: employee.hotelId } }
      : {}),
  };
}

export function hasEmployeeApprovedAnnualLeaveOnDate(
  employeeId: string,
  dateKey: string,
  leaveRequests: EmployeeLeaveRequestRecord[],
  attendanceRecords: EmployeeAttendanceRecord[] = []
): boolean {
  if (
    leaveRequests.some(
      (req) =>
        req.status === 'approved' &&
        (req.leaveType ?? 'annual') === 'annual' &&
        req.employeeId === employeeId &&
        (req.workDateKeys.includes(dateKey) ||
          (dateKey >= req.startDate && dateKey <= req.endDate))
    )
  ) {
    return true;
  }
  return attendanceRecords.some(
    (rec) =>
      rec.employeeId === employeeId &&
      rec.dateKey === dateKey &&
      rec.status === 'leave' &&
      rec.leaveType === 'annual'
  );
}

export interface AttendanceCalculationInput {
  dateKey: string;
  shiftStart: string;
  shiftEnd: string;
  checkInAt: Date | null;
  checkOutAt: Date | null;
  status: AttendanceStatus;
  isScheduledWorkDay?: boolean;
}

export interface AttendanceCalculationResult {
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
}

export function calculateAttendanceMetrics(
  input: AttendanceCalculationInput
): AttendanceCalculationResult {
  if (input.status !== 'present' || !input.checkInAt || !isValidDateKey(input.dateKey)) {
    return {
      workedMinutes: 0,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
    };
  }

  const isScheduledWorkDay = input.isScheduledWorkDay !== false;
  const startMin = parseTimeToMinutes(input.shiftStart);
  const endMin = parseTimeToMinutes(input.shiftEnd);
  if (startMin === null || endMin === null) {
    const worked =
      input.checkOutAt && input.checkOutAt.getTime() > input.checkInAt.getTime()
        ? Math.round((input.checkOutAt.getTime() - input.checkInAt.getTime()) / 60000)
        : 0;
    return {
      workedMinutes: worked,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
    };
  }

  const shiftStartDate = buildLocalDateTime(input.dateKey, input.shiftStart);
  const isOvernight = endMin <= startMin;
  const shiftEndDate = buildLocalDateTime(
    isOvernight ? addDaysToDateKey(input.dateKey, 1) : input.dateKey,
    input.shiftEnd
  );

  const scheduledMinutes = Math.max(
    0,
    Math.round((shiftEndDate.getTime() - shiftStartDate.getTime()) / 60000)
  );

  const lateMinutes = isScheduledWorkDay
    ? Math.max(
        0,
        Math.floor((input.checkInAt.getTime() - shiftStartDate.getTime()) / 60000)
      )
    : 0;

  if (!input.checkOutAt) {
    return {
      workedMinutes: 0,
      lateMinutes,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
    };
  }

  const workedMinutes = Math.max(
    0,
    Math.round((input.checkOutAt.getTime() - input.checkInAt.getTime()) / 60000)
  );

  const earlyLeaveMinutes =
    isScheduledWorkDay && input.checkOutAt.getTime() < shiftEndDate.getTime()
      ? Math.max(0, Math.floor((shiftEndDate.getTime() - input.checkOutAt.getTime()) / 60000))
      : 0;

  const overtimeMinutes = !isScheduledWorkDay
    ? workedMinutes
    : input.checkOutAt.getTime() > shiftEndDate.getTime()
      ? Math.max(0, workedMinutes - scheduledMinutes)
      : 0;

  return {
    workedMinutes,
    lateMinutes,
    earlyLeaveMinutes,
    overtimeMinutes,
  };
}

export function formatMinutesDuration(
  totalMinutes: number,
  unitHour: string,
  unitMin: string
): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  if (safe === 0) return `0${unitMin}`;
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hours > 0 && mins > 0) {
    return `${hours}${unitHour} ${mins}${unitMin}`;
  }
  if (hours > 0) {
    return `${hours}${unitHour}`;
  }
  return `${mins}${unitMin}`;
}

export function formatMinutesAsHoursDecimal(totalMinutes: number): string {
  const safe = Math.max(0, Math.round(totalMinutes));
  return (safe / 60).toFixed(2);
}

export interface DailyAttendanceSummary {
  totalStaff: number;
  scheduledTodayCount: number;
  presentCount: number;
  absentCount: number;
  lateCount: number;
}

export function computeDailyAttendanceSummary(
  employees: HotelEmployeeRecord[],
  records: EmployeeAttendanceRecord[],
  todayKey: string,
  weekSchedules: EmployeeWeekScheduleRecord[] = [],
  weeklyShiftSchedules?: WeeklyShiftScheduleRecord[]
): DailyAttendanceSummary {
  const activeEmployees = employees.filter((emp) => emp.isActive);
  const todayByEmployee = new Map<string, EmployeeAttendanceRecord>();

  for (const record of records) {
    if (record.dateKey === todayKey) {
      todayByEmployee.set(record.employeeId, record);
    }
  }

  let scheduledTodayCount = 0;
  let presentCount = 0;
  let absentCount = 0;
  let lateCount = 0;

  for (const emp of activeEmployees) {
    const isScheduledToday =
      weeklyShiftSchedules !== undefined
        ? resolveApprovedShiftForDate(emp.id, todayKey, weeklyShiftSchedules)
            .isScheduledWorkDay
        : resolveEmployeeScheduleForDate(emp, todayKey, weekSchedules)
            .isScheduledWorkDay;

    if (isScheduledToday) {
      scheduledTodayCount += 1;
    }

    const rec = todayByEmployee.get(emp.id);
    if (!rec) {
      if (isScheduledToday) {
        absentCount += 1;
      }
      continue;
    }
    if (rec.status === 'present') {
      presentCount += 1;
      if (rec.lateMinutes > 0) {
        lateCount += 1;
      }
    } else if (rec.status === 'absent') {
      absentCount += 1;
    }
  }

  return {
    totalStaff: activeEmployees.length,
    scheduledTodayCount,
    presentCount,
    absentCount,
    lateCount,
  };
}

export function computeEffectiveDailyAttendanceSummary(
  employees: HotelEmployeeRecord[],
  records: EmployeeAttendanceRecord[],
  todayKey: string,
  weeklyShiftSchedules: WeeklyShiftScheduleRecord[] = [],
  defaultShifts: ShiftPeriodSettings = DEFAULT_SHIFT_PERIOD_SETTINGS
): DailyAttendanceSummary {
  const activeEmployees = employees.filter((emp) => emp.isActive);
  const todayByEmployee = new Map<string, EmployeeAttendanceRecord>();

  for (const record of records) {
    if (record.dateKey === todayKey) {
      todayByEmployee.set(record.employeeId, record);
    }
  }

  let scheduledTodayCount = 0;
  let presentCount = 0;
  let absentCount = 0;
  let lateCount = 0;

  for (const emp of activeEmployees) {
    const isScheduledToday = resolveEffectiveEmployeeShiftForDate(
      emp,
      todayKey,
      weeklyShiftSchedules,
      defaultShifts
    ).isScheduledWorkDay;

    if (isScheduledToday) {
      scheduledTodayCount += 1;
    }

    const rec = todayByEmployee.get(emp.id);
    if (!rec) {
      if (isScheduledToday) {
        absentCount += 1;
      }
      continue;
    }
    if (rec.status === 'present') {
      presentCount += 1;
      if (rec.lateMinutes > 0) {
        lateCount += 1;
      }
    } else if (rec.status === 'absent') {
      absentCount += 1;
    }
  }

  return {
    totalStaff: activeEmployees.length,
    scheduledTodayCount,
    presentCount,
    absentCount,
    lateCount,
  };
}

export interface FilteredAttendanceTotals {
  totalWorkedMinutes: number;
  totalLateMinutes: number;
  totalEarlyLeaveMinutes: number;
  totalOvertimeMinutes: number;
  presentRecords: number;
  absentRecords: number;
  leavePermissionRecords: number;
}

export function computeFilteredAttendanceTotals(
  records: EmployeeAttendanceRecord[]
): FilteredAttendanceTotals {
  return records.reduce<FilteredAttendanceTotals>(
    (acc, rec) => {
      if (rec.status === 'present') {
        acc.presentRecords += 1;
        acc.totalWorkedMinutes += rec.workedMinutes;
        acc.totalLateMinutes += rec.lateMinutes;
        acc.totalEarlyLeaveMinutes += rec.earlyLeaveMinutes;
        acc.totalOvertimeMinutes += rec.overtimeMinutes;
      } else if (rec.status === 'absent') {
        acc.absentRecords += 1;
      } else {
        acc.leavePermissionRecords += 1;
      }
      return acc;
    },
    {
      totalWorkedMinutes: 0,
      totalLateMinutes: 0,
      totalEarlyLeaveMinutes: 0,
      totalOvertimeMinutes: 0,
      presentRecords: 0,
      absentRecords: 0,
      leavePermissionRecords: 0,
    }
  );
}

export function calculateRemainingLeaveBalance(
  entitlement: number,
  used: number
): number {
  const safeEntitlement = Number.isFinite(entitlement)
    ? Math.max(0, Math.floor(entitlement))
    : 0;
  const safeUsed = Number.isFinite(used) ? Math.max(0, Math.floor(used)) : 0;
  return Math.max(0, safeEntitlement - safeUsed);
}

export interface ScheduledLeaveCalculation {
  workDateKeys: string[];
  totalCalendarDays: number;
  offDaysSkipped: number;
  unapprovedScheduleDays?: number;
}

export function computeScheduledLeaveDateKeys(
  employee: HotelEmployeeRecord,
  startDateKey: string,
  endDateKey: string,
  weekSchedules: EmployeeWeekScheduleRecord[] = [],
  weeklyShiftSchedules?: WeeklyShiftScheduleRecord[]
): ScheduledLeaveCalculation {
  if (
    !isValidDateKey(startDateKey) ||
    !isValidDateKey(endDateKey) ||
    startDateKey > endDateKey
  ) {
    return {
      workDateKeys: [],
      totalCalendarDays: 0,
      offDaysSkipped: 0,
      ...(weeklyShiftSchedules !== undefined ? { unapprovedScheduleDays: 0 } : {}),
    };
  }

  const workDateKeys: string[] = [];
  let totalCalendarDays = 0;
  let offDaysSkipped = 0;
  let unapprovedScheduleDays = 0;
  let cursor = startDateKey;

  while (cursor <= endDateKey && totalCalendarDays < 366) {
    totalCalendarDays += 1;
    if (weeklyShiftSchedules !== undefined) {
      const approved = resolveApprovedShiftForDate(
        employee.id,
        cursor,
        weeklyShiftSchedules
      );
      if (!approved.hasApprovedWeekSchedule) {
        unapprovedScheduleDays += 1;
        offDaysSkipped += 1;
      } else if (approved.isScheduledWorkDay) {
        workDateKeys.push(cursor);
      } else {
        offDaysSkipped += 1;
      }
    } else {
      const resolved = resolveEmployeeScheduleForDate(employee, cursor, weekSchedules);
      if (resolved.isScheduledWorkDay) {
        workDateKeys.push(cursor);
      } else {
        offDaysSkipped += 1;
      }
    }
    cursor = addDaysToDateKey(cursor, 1);
  }

  return {
    workDateKeys,
    totalCalendarDays,
    offDaysSkipped,
    ...(weeklyShiftSchedules !== undefined ? { unapprovedScheduleDays } : {}),
  };
}

export function getCalendarDateKeysInRange(
  startDateKey: string,
  endDateKey: string,
  maxDays = 366
): string[] {
  if (
    !isValidDateKey(startDateKey) ||
    !isValidDateKey(endDateKey) ||
    startDateKey > endDateKey
  ) {
    return [];
  }
  const result: string[] = [];
  let cursor = startDateKey;
  while (cursor <= endDateKey && result.length < maxDays) {
    result.push(cursor);
    cursor = addDaysToDateKey(cursor, 1);
  }
  return result;
}

export interface LeaveRequestDateCalculation {
  leaveType: EmployeeLeaveType;
  workDateKeys: string[];
  totalCalendarDays: number;
  offDaysSkipped: number;
  unapprovedScheduleDays: number;
}

export function computeLeaveRequestDateKeys(
  leaveType: EmployeeLeaveType,
  _employee: HotelEmployeeRecord,
  startDateKey: string,
  endDateKey: string,
  _weekSchedules: EmployeeWeekScheduleRecord[] = [],
  _weeklyShiftSchedules?: WeeklyShiftScheduleRecord[],
  _defaultShifts: ShiftPeriodSettings = DEFAULT_SHIFT_PERIOD_SETTINGS
): LeaveRequestDateCalculation {
  if (
    !isValidDateKey(startDateKey) ||
    !isValidDateKey(endDateKey) ||
    startDateKey > endDateKey
  ) {
    return {
      leaveType,
      workDateKeys: [],
      totalCalendarDays: 0,
      offDaysSkipped: 0,
      unapprovedScheduleDays: 0,
    };
  }

  // Count every requested calendar day directly; weekly off-days are outside
  // annual/sick leave calculation and are never excluded from the request.
  const calendarDateKeys = getCalendarDateKeysInRange(startDateKey, endDateKey, 366);

  return {
    leaveType,
    workDateKeys: calendarDateKeys,
    totalCalendarDays: calendarDateKeys.length,
    offDaysSkipped: 0,
    unapprovedScheduleDays: 0,
  };
}

export interface LeaveBalanceDeductionResult {
  ok: boolean;
  remainingBefore: number;
  nextUsed: number;
  remainingAfter: number;
}

export function computeDeductedLeaveBalance(
  entitlement: number,
  currentUsed: number,
  requestedDays: number
): LeaveBalanceDeductionResult {
  const safeEntitlement = Number.isFinite(entitlement)
    ? Math.max(0, Math.floor(entitlement))
    : 0;
  const safeUsed = Number.isFinite(currentUsed)
    ? Math.min(safeEntitlement, Math.max(0, Math.floor(currentUsed)))
    : 0;
  const safeRequested = Number.isFinite(requestedDays)
    ? Math.max(0, Math.floor(requestedDays))
    : 0;
  const remainingBefore = Math.max(0, safeEntitlement - safeUsed);

  if (safeRequested <= 0 || safeRequested > remainingBefore) {
    return {
      ok: false,
      remainingBefore,
      nextUsed: safeUsed,
      remainingAfter: remainingBefore,
    };
  }

  const nextUsed = Math.min(safeEntitlement, safeUsed + safeRequested);
  const remainingAfter = Math.max(0, safeEntitlement - nextUsed);

  return {
    ok: true,
    remainingBefore,
    nextUsed,
    remainingAfter,
  };
}

export function computeRestoredLeaveBalance(
  entitlement: number,
  currentUsed: number,
  cancelledDays: number
): { nextUsed: number; remainingAfter: number } {
  const safeEntitlement = Number.isFinite(entitlement)
    ? Math.max(0, Math.floor(entitlement))
    : 0;
  const safeUsed = Number.isFinite(currentUsed) ? Math.max(0, Math.floor(currentUsed)) : 0;
  const safeCancelled = Number.isFinite(cancelledDays)
    ? Math.max(0, Math.floor(cancelledDays))
    : 0;
  const nextUsed = Math.max(0, Math.min(safeEntitlement, safeUsed) - safeCancelled);
  const remainingAfter = Math.max(0, safeEntitlement - nextUsed);
  return { nextUsed, remainingAfter };
}

export function buildMonthlyEmployeeSummaries(
  employees: HotelEmployeeRecord[],
  records: EmployeeAttendanceRecord[],
  monthKey: string
): MonthlyEmployeeSummary[] {
  const summaryMap = new Map<string, MonthlyEmployeeSummary>();

  for (const emp of employees) {
    const entitlement =
      typeof emp.annualLeaveEntitlement === 'number'
        ? Math.max(0, Math.floor(emp.annualLeaveEntitlement))
        : DEFAULT_ANNUAL_LEAVE_ENTITLEMENT;
    const used =
      typeof emp.annualLeaveUsed === 'number'
        ? Math.max(0, Math.floor(emp.annualLeaveUsed))
        : 0;
    const year =
      typeof emp.annualLeaveYear === 'number'
        ? Math.floor(emp.annualLeaveYear)
        : DEFAULT_ANNUAL_LEAVE_YEAR;

    summaryMap.set(emp.id, {
      employeeId: emp.id,
      employeeName: emp.fullName,
      department: emp.department,
      jobTitle: emp.jobTitle,
      shiftType: emp.shiftType,
      shiftStart: emp.shiftStart,
      shiftEnd: emp.shiftEnd,
      presentDays: 0,
      absentDays: 0,
      leaveDays: 0,
      permissionDays: 0,
      totalWorkedMinutes: 0,
      totalLateMinutes: 0,
      totalEarlyLeaveMinutes: 0,
      totalOvertimeMinutes: 0,
      annualLeaveEntitlement: entitlement,
      annualLeaveUsed: used,
      annualLeaveRemaining: calculateRemainingLeaveBalance(entitlement, used),
      annualLeaveYear: year,
    });
  }

  const monthPrefix = `${monthKey}-`;
  for (const rec of records) {
    if (!rec.dateKey.startsWith(monthPrefix)) continue;

    let entry = summaryMap.get(rec.employeeId);
    if (!entry) {
      entry = {
        employeeId: rec.employeeId,
        employeeName: rec.employeeName,
        department: rec.department,
        jobTitle: '',
        shiftType: rec.shiftType,
        shiftStart: rec.shiftStart,
        shiftEnd: rec.shiftEnd,
        presentDays: 0,
        absentDays: 0,
        leaveDays: 0,
        permissionDays: 0,
        totalWorkedMinutes: 0,
        totalLateMinutes: 0,
        totalEarlyLeaveMinutes: 0,
        totalOvertimeMinutes: 0,
        annualLeaveEntitlement: DEFAULT_ANNUAL_LEAVE_ENTITLEMENT,
        annualLeaveUsed: 0,
        annualLeaveRemaining: DEFAULT_ANNUAL_LEAVE_ENTITLEMENT,
        annualLeaveYear: DEFAULT_ANNUAL_LEAVE_YEAR,
      };
      summaryMap.set(rec.employeeId, entry);
    }

    if (rec.status === 'present') {
      entry.presentDays += 1;
      entry.totalWorkedMinutes += rec.workedMinutes;
      entry.totalLateMinutes += rec.lateMinutes;
      entry.totalEarlyLeaveMinutes += rec.earlyLeaveMinutes;
      entry.totalOvertimeMinutes += rec.overtimeMinutes;
    } else if (rec.status === 'absent') {
      entry.absentDays += 1;
    } else if (rec.status === 'leave') {
      entry.leaveDays += 1;
    } else if (rec.status === 'permission') {
      entry.permissionDays += 1;
    }
  }

  return Array.from(summaryMap.values()).sort((a, b) =>
    a.employeeName.localeCompare(b.employeeName)
  );
}
