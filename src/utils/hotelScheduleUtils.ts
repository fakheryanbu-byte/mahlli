import * as XLSX from 'xlsx';
import type { HotelEmployeeRecord, Language } from '../types/guest';
import type {
  HotelScheduleAssignment,
  HotelSchedulePeriod,
  HotelSchedulePeriodNumber,
  HotelScheduleViewType,
  MultiShiftConflict,
} from '../types/hotelSchedule';
import {
  addDaysToDateKey,
  getDayOfWeekFromDateKey,
  isValidDateKey,
  isValidTimeString,
  toLocalDateKey,
} from './attendanceRules';

export const MAX_EMPLOYEES_PER_CELL = 50;
export const MAX_PERIOD_NAME_LENGTH = 80;

const WEEKDAYS_AR = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
] as const;

const WEEKDAYS_EN = [
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
] as const;

const WEEKDAYS_EN_FULL = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

export function createDefaultHotelSchedulePeriods(
  lang: Language
): HotelSchedulePeriod[] {
  if (lang === 'en') {
    return [
      { periodNumber: 1, name: 'First Shift (Morning)', startTime: '07:00', endTime: '15:00' },
      { periodNumber: 2, name: 'Second Shift (Evening)', startTime: '15:00', endTime: '23:00' },
      { periodNumber: 3, name: 'Third Shift (Night)', startTime: '23:00', endTime: '07:00' },
    ];
  }
  return [
    { periodNumber: 1, name: 'الفترة الأولى (صباحية)', startTime: '07:00', endTime: '15:00' },
    { periodNumber: 2, name: 'الفترة الثانية (مسائية)', startTime: '15:00', endTime: '23:00' },
    { periodNumber: 3, name: 'الفترة الثالثة (ليلية)', startTime: '23:00', endTime: '07:00' },
  ];
}

export function sanitizePeriods(
  rawPeriods: HotelSchedulePeriod[] | undefined,
  lang: Language
): HotelSchedulePeriod[] {
  const defaults = createDefaultHotelSchedulePeriods(lang);
  if (!Array.isArray(rawPeriods) || rawPeriods.length !== 3) {
    return defaults;
  }
  return ([1, 2, 3] as const).map((periodNumber, idx) => {
    const found = rawPeriods.find((p) => p.periodNumber === periodNumber) ?? rawPeriods[idx];
    const fallback = defaults[idx];
    const name =
      typeof found?.name === 'string' && found.name.trim()
        ? found.name.trim().slice(0, MAX_PERIOD_NAME_LENGTH)
        : fallback.name;
    const startTime =
      typeof found?.startTime === 'string' && isValidTimeString(found.startTime)
        ? found.startTime
        : fallback.startTime;
    const endTime =
      typeof found?.endTime === 'string' && isValidTimeString(found.endTime)
        ? found.endTime
        : fallback.endTime;
    return { periodNumber, name, startTime, endTime };
  });
}

export function buildHotelScheduleDocId(
  hotelId: string,
  viewType: HotelScheduleViewType,
  periodStartKey: string
): string {
  const tag = viewType === 'weekly' ? 'week' : 'month';
  return `${hotelId}_${tag}_${periodStartKey}`;
}

export function getMonthStartDateKey(dateKey: string): string {
  if (!isValidDateKey(dateKey)) {
    const today = toLocalDateKey(new Date());
    return `${today.slice(0, 7)}-01`;
  }
  return `${dateKey.slice(0, 7)}-01`;
}

export function getMonthEndDateKey(monthStartKey: string): string {
  const start = getMonthStartDateKey(monthStartKey);
  const year = Number(start.slice(0, 4));
  const month = Number(start.slice(5, 7)); // 1..12
  const lastDay = new Date(year, month, 0).getDate();
  return `${start.slice(0, 7)}-${String(lastDay).padStart(2, '0')}`;
}

export function shiftMonthStartDateKey(monthStartKey: string, deltaMonths: number): string {
  const start = getMonthStartDateKey(monthStartKey);
  const year = Number(start.slice(0, 4));
  const monthIdx = Number(start.slice(5, 7)) - 1;
  const shifted = new Date(year, monthIdx + deltaMonths, 1);
  return toLocalDateKey(shifted);
}

export function getWeekStartDateKey(dateKey: string): string {
  const validKey = isValidDateKey(dateKey) ? dateKey : toLocalDateKey(new Date());
  const dow = getDayOfWeekFromDateKey(validKey) ?? 0;
  return addDaysToDateKey(validKey, -dow);
}

export function getWeekDateKeys(weekStartKey: string): string[] {
  const sunday = getWeekStartDateKey(weekStartKey);
  return Array.from({ length: 7 }, (_, i) => addDaysToDateKey(sunday, i));
}

export function getMonthDateKeys(monthStartKey: string): string[] {
  const start = getMonthStartDateKey(monthStartKey);
  const end = getMonthEndDateKey(start);
  const dates: string[] = [];
  let cursor = start;
  while (cursor <= end && dates.length < 31) {
    dates.push(cursor);
    cursor = addDaysToDateKey(cursor, 1);
  }
  return dates;
}

export function getWeekdayLabel(
  dateKey: string,
  lang: Language,
  short = false
): string {
  const dow = getDayOfWeekFromDateKey(dateKey);
  if (dow === null) return '';
  if (lang === 'ar') return WEEKDAYS_AR[dow];
  return short ? WEEKDAYS_EN[dow] : WEEKDAYS_EN_FULL[dow];
}

export function formatShortDateLabel(dateKey: string): string {
  if (!isValidDateKey(dateKey)) return dateKey;
  return `${dateKey.slice(8, 10)}/${dateKey.slice(5, 7)}`;
}

export function formatPeriodRangeLabel(
  viewType: HotelScheduleViewType,
  periodStartKey: string,
  periodEndKey: string,
  lang: Language
): string {
  if (viewType === 'monthly') {
    const year = Number(periodStartKey.slice(0, 4));
    const monthIdx = Number(periodStartKey.slice(5, 7)) - 1;
    const d = new Date(year, monthIdx, 1);
    const monthTitle = d.toLocaleDateString(
      lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-US',
      {
        month: 'long',
        year: 'numeric',
      }
    );
    return `${monthTitle} (${periodStartKey} – ${periodEndKey})`;
  }
  return `${periodStartKey} – ${periodEndKey}`;
}

export function makeCellKey(
  date: string,
  periodNumber: HotelSchedulePeriodNumber
): string {
  return `${date}__${periodNumber}`;
}

export type AssignmentGridMap = Record<string, string[]>;

export function assignmentsToGridMap(
  assignments: HotelScheduleAssignment[]
): AssignmentGridMap {
  const map: AssignmentGridMap = {};
  for (const entry of assignments) {
    if (!isValidDateKey(entry.date)) continue;
    if (entry.periodNumber !== 1 && entry.periodNumber !== 2 && entry.periodNumber !== 3) {
      continue;
    }
    const key = makeCellKey(entry.date, entry.periodNumber);
    const uniqueIds = Array.from(
      new Set(
        (Array.isArray(entry.employeeIds) ? entry.employeeIds : []).filter(
          (id): id is string => typeof id === 'string' && id.trim().length > 0
        )
      )
    ).slice(0, MAX_EMPLOYEES_PER_CELL);
    if (uniqueIds.length > 0) {
      map[key] = uniqueIds;
    }
  }
  return map;
}

export function gridMapToAssignments(
  grid: AssignmentGridMap,
  allowedDates?: Set<string>
): HotelScheduleAssignment[] {
  const result: HotelScheduleAssignment[] = [];
  for (const [key, ids] of Object.entries(grid)) {
    const [date, periodStr] = key.split('__');
    const periodNumber = Number(periodStr) as HotelSchedulePeriodNumber;
    if (!isValidDateKey(date)) continue;
    if (allowedDates && !allowedDates.has(date)) continue;
    if (periodNumber !== 1 && periodNumber !== 2 && periodNumber !== 3) continue;
    const uniqueIds = Array.from(new Set(ids)).slice(0, MAX_EMPLOYEES_PER_CELL);
    if (uniqueIds.length > 0) {
      result.push({ date, periodNumber, employeeIds: uniqueIds });
    }
  }
  result.sort((a, b) => {
    const dCmp = a.date.localeCompare(b.date);
    if (dCmp !== 0) return dCmp;
    return a.periodNumber - b.periodNumber;
  });
  return result;
}

export function addEmployeeToCell(
  grid: AssignmentGridMap,
  date: string,
  periodNumber: HotelSchedulePeriodNumber,
  employeeId: string
): { nextGrid: AssignmentGridMap; added: boolean } {
  const key = makeCellKey(date, periodNumber);
  const current = grid[key] ?? [];
  if (current.includes(employeeId) || current.length >= MAX_EMPLOYEES_PER_CELL) {
    return { nextGrid: grid, added: false };
  }
  return {
    nextGrid: {
      ...grid,
      [key]: [...current, employeeId],
    },
    added: true,
  };
}

export function removeEmployeeFromCell(
  grid: AssignmentGridMap,
  date: string,
  periodNumber: HotelSchedulePeriodNumber,
  employeeId: string
): AssignmentGridMap {
  const key = makeCellKey(date, periodNumber);
  const current = grid[key];
  if (!current || !current.includes(employeeId)) return grid;
  const filtered = current.filter((id) => id !== employeeId);
  const next = { ...grid };
  if (filtered.length === 0) {
    delete next[key];
  } else {
    next[key] = filtered;
  }
  return next;
}

export function moveEmployeeBetweenCells(
  grid: AssignmentGridMap,
  fromDate: string,
  fromPeriod: HotelSchedulePeriodNumber,
  toDate: string,
  toPeriod: HotelSchedulePeriodNumber,
  employeeId: string
): { nextGrid: AssignmentGridMap; moved: boolean } {
  if (fromDate === toDate && fromPeriod === toPeriod) {
    return { nextGrid: grid, moved: false };
  }
  const targetKey = makeCellKey(toDate, toPeriod);
  const targetCurrent = grid[targetKey] ?? [];
  if (targetCurrent.includes(employeeId) || targetCurrent.length >= MAX_EMPLOYEES_PER_CELL) {
    return { nextGrid: grid, moved: false };
  }
  const afterRemove = removeEmployeeFromCell(grid, fromDate, fromPeriod, employeeId);
  const { nextGrid, added } = addEmployeeToCell(afterRemove, toDate, toPeriod, employeeId);
  return { nextGrid, moved: added };
}

export function findSameDayMultiShiftConflicts(
  grid: AssignmentGridMap,
  dateKeys: string[]
): MultiShiftConflict[] {
  const conflicts: MultiShiftConflict[] = [];
  for (const date of dateKeys) {
    const empPeriods = new Map<string, HotelSchedulePeriodNumber[]>();
    for (const p of [1, 2, 3] as const) {
      const ids = grid[makeCellKey(date, p)] ?? [];
      for (const empId of ids) {
        const list = empPeriods.get(empId) ?? [];
        list.push(p);
        empPeriods.set(empId, list);
      }
    }
    for (const [employeeId, periodNumbers] of empPeriods.entries()) {
      if (periodNumbers.length > 1) {
        conflicts.push({ date, employeeId, periodNumbers });
      }
    }
  }
  return conflicts;
}

export function copyWeekPatternToDates(
  sourceGrid: AssignmentGridMap,
  sourceWeekStartKey: string,
  targetWeekStartKey: string
): AssignmentGridMap {
  const sourceDates = getWeekDateKeys(sourceWeekStartKey);
  const targetDates = getWeekDateKeys(targetWeekStartKey);
  const nextGrid: AssignmentGridMap = {};
  for (let i = 0; i < 7; i += 1) {
    for (const p of [1, 2, 3] as const) {
      const ids = sourceGrid[makeCellKey(sourceDates[i], p)] ?? [];
      if (ids.length > 0) {
        nextGrid[makeCellKey(targetDates[i], p)] = [...ids];
      }
    }
  }
  return nextGrid;
}

export function repeatDayAcrossWeek(
  grid: AssignmentGridMap,
  sourceDateKey: string,
  weekDateKeys: string[]
): AssignmentGridMap {
  const nextGrid: AssignmentGridMap = { ...grid };
  const sourcePeriods: Record<HotelSchedulePeriodNumber, string[]> = {
    1: [...(grid[makeCellKey(sourceDateKey, 1)] ?? [])],
    2: [...(grid[makeCellKey(sourceDateKey, 2)] ?? [])],
    3: [...(grid[makeCellKey(sourceDateKey, 3)] ?? [])],
  };

  for (const targetDate of weekDateKeys) {
    if (targetDate === sourceDateKey) continue;
    for (const p of [1, 2, 3] as const) {
      const key = makeCellKey(targetDate, p);
      if (sourcePeriods[p].length > 0) {
        nextGrid[key] = [...sourcePeriods[p]];
      } else {
        delete nextGrid[key];
      }
    }
  }
  return nextGrid;
}

export function repeatWeekAcrossRemainingWeeksOfMonth(
  sourceWeekGrid: AssignmentGridMap,
  sourceWeekStartKey: string
): {
  monthStartKey: string;
  monthEndKey: string;
  monthGrid: AssignmentGridMap;
  targetWeekStarts: string[];
  weekGridsByStart: Record<string, AssignmentGridMap>;
} {
  const weekDates = getWeekDateKeys(sourceWeekStartKey);
  // Anchor month on the majority/first valid date inside the week (prefer weekDates[0] or if Sunday is prev month, use Saturday's month? Use the week start's month or today's month — weekStartKey's month is deterministic; if week crosses month boundary and starts on e.g. Nov 29, remaining days in Nov are few, so use the month of weekDates[3] (Wednesday) which always represents the primary calendar month of the week!)
  const anchorDate = weekDates[3]; // Wednesday of the week
  const monthStartKey = getMonthStartDateKey(anchorDate);
  const monthEndKey = getMonthEndDateKey(monthStartKey);
  const allMonthDates = getMonthDateKeys(monthStartKey);

  // Build weekday lookup (0=Sun..6=Sat) from sourceWeekGrid
  const patternByDow: Record<number, Record<HotelSchedulePeriodNumber, string[]>> = {};
  for (let dow = 0; dow < 7; dow += 1) {
    const srcDate = weekDates[dow];
    patternByDow[dow] = {
      1: [...(sourceWeekGrid[makeCellKey(srcDate, 1)] ?? [])],
      2: [...(sourceWeekGrid[makeCellKey(srcDate, 2)] ?? [])],
      3: [...(sourceWeekGrid[makeCellKey(srcDate, 3)] ?? [])],
    };
  }

  // Apply pattern to source week dates AND all dates in the month >= sourceWeekStartKey
  const monthGrid: AssignmentGridMap = {};
  const targetWeekStartSet = new Set<string>();

  for (const dateKey of allMonthDates) {
    if (dateKey < sourceWeekStartKey) continue;
    const dow = getDayOfWeekFromDateKey(dateKey);
    if (dow === null) continue;
    const pattern = patternByDow[dow];
    for (const p of [1, 2, 3] as const) {
      if (pattern[p].length > 0) {
        monthGrid[makeCellKey(dateKey, p)] = [...pattern[p]];
      }
    }
    const wkStart = getWeekStartDateKey(dateKey);
    targetWeekStartSet.add(wkStart);
  }

  const targetWeekStarts = Array.from(targetWeekStartSet).sort();
  const weekGridsByStart: Record<string, AssignmentGridMap> = {};
  for (const wkStart of targetWeekStarts) {
    const wkDates = getWeekDateKeys(wkStart);
    const wkGrid: AssignmentGridMap = {};
    for (const d of wkDates) {
      const dow = getDayOfWeekFromDateKey(d);
      if (dow === null) continue;
      const pattern = patternByDow[dow];
      for (const p of [1, 2, 3] as const) {
        if (pattern[p].length > 0) {
          wkGrid[makeCellKey(d, p)] = [...pattern[p]];
        }
      }
    }
    weekGridsByStart[wkStart] = wkGrid;
  }

  return {
    monthStartKey,
    monthEndKey,
    monthGrid,
    targetWeekStarts,
    weekGridsByStart,
  };
}

export function exportHotelScheduleToExcel(params: {
  hotelName: string;
  viewType: HotelScheduleViewType;
  periodStartKey: string;
  periodEndKey: string;
  dateKeys: string[];
  periods: HotelSchedulePeriod[];
  grid: AssignmentGridMap;
  employees: HotelEmployeeRecord[];
  lang: Language;
}): void {
  const empById = new Map(params.employees.map((e) => [e.id, e]));
  const isAr = params.lang === 'ar';

  const headerRow = [
    isAr ? 'الفترة / الوقت' : 'Shift / Time',
    ...params.dateKeys.map(
      (dk) => `${getWeekdayLabel(dk, params.lang, true)} (${dk})`
    ),
  ];

  const rows: string[][] = [
    [
      isAr
        ? `توزيع جدول العمل - ${params.hotelName}`
        : `Work Schedule Distribution - ${params.hotelName}`,
    ],
    [
      formatPeriodRangeLabel(
        params.viewType,
        params.periodStartKey,
        params.periodEndKey,
        params.lang
      ),
    ],
    [],
    headerRow,
  ];

  for (const period of params.periods) {
    const rowLabel = `${period.name} (${period.startTime} - ${period.endTime})`;
    const rowCells = params.dateKeys.map((dk) => {
      const ids = params.grid[makeCellKey(dk, period.periodNumber)] ?? [];
      if (ids.length === 0) return '—';
      const names = ids.map((id) => empById.get(id)?.fullName ?? id);
      return `${names.join('، ')} (${ids.length})`;
    });
    rows.push([rowLabel, ...rowCells]);
  }

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [
    { wch: 28 },
    ...params.dateKeys.map(() => ({ wch: 22 })),
  ];
  if (isAr) {
    ws['!views'] = [{ rightToLeft: true }];
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, isAr ? 'توزيع الجدول' : 'Schedule');
  const fileName = `hotel-schedule-${params.viewType}-${params.periodStartKey}.xlsx`;
  XLSX.writeFile(wb, fileName);
}
