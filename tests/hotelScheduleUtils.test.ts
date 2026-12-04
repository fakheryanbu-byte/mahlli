import { describe, expect, it } from 'vitest';
import {
  addEmployeeToCell,
  assignmentsToGridMap,
  buildHotelScheduleDocId,
  copyWeekPatternToDates,
  createDefaultHotelSchedulePeriods,
  findSameDayMultiShiftConflicts,
  getMonthDateKeys,
  getWeekDateKeys,
  gridMapToAssignments,
  makeCellKey,
  moveEmployeeBetweenCells,
  removeEmployeeFromCell,
  repeatDayAcrossWeek,
  repeatWeekAcrossRemainingWeeksOfMonth,
} from '../src/utils/hotelScheduleUtils';

describe('hotelScheduleUtils', () => {
  it('builds deterministic doc IDs for weekly and monthly schedules', () => {
    expect(buildHotelScheduleDocId('hotel_123', 'weekly', '2026-11-22')).toBe(
      'hotel_123_week_2026-11-22'
    );
    expect(buildHotelScheduleDocId('hotel_123', 'monthly', '2026-11-01')).toBe(
      'hotel_123_month_2026-11-01'
    );
  });

  it('creates 3 fixed default periods in Arabic and English', () => {
    const ar = createDefaultHotelSchedulePeriods('ar');
    const en = createDefaultHotelSchedulePeriods('en');
    expect(ar).toHaveLength(3);
    expect(en).toHaveLength(3);
    expect(ar[0].periodNumber).toBe(1);
    expect(ar[1].periodNumber).toBe(2);
    expect(ar[2].periodNumber).toBe(3);
    expect(ar[0].name).toContain('صباحية');
    expect(ar[1].name).toContain('مسائية');
    expect(ar[2].name).toContain('ليلية');
  });

  it('returns 7 days Sun-Sat for weekly view and all days of month for monthly view', () => {
    const week = getWeekDateKeys('2026-11-25'); // Wed -> starts Sun 2026-11-22
    expect(week).toEqual([
      '2026-11-22',
      '2026-11-23',
      '2026-11-24',
      '2026-11-25',
      '2026-11-26',
      '2026-11-27',
      '2026-11-28',
    ]);

    const nov = getMonthDateKeys('2026-11-01');
    expect(nov).toHaveLength(30);
    expect(nov[0]).toBe('2026-11-01');
    expect(nov[29]).toBe('2026-11-30');
  });

  it('prevents duplicate employees in the same cell and supports multiple employees per cell', () => {
    let grid = {};
    const first = addEmployeeToCell(grid, '2026-11-22', 1, 'emp_1');
    expect(first.added).toBe(true);
    grid = first.nextGrid;

    const dup = addEmployeeToCell(grid, '2026-11-22', 1, 'emp_1');
    expect(dup.added).toBe(false);

    const second = addEmployeeToCell(grid, '2026-11-22', 1, 'emp_2');
    expect(second.added).toBe(true);
    expect(second.nextGrid[makeCellKey('2026-11-22', 1)]).toEqual([
      'emp_1',
      'emp_2',
    ]);
  });

  it('moves and removes employees cleanly between cells', () => {
    let grid = assignmentsToGridMap([
      { date: '2026-11-22', periodNumber: 1, employeeIds: ['emp_1', 'emp_2'] },
    ]);

    const moved = moveEmployeeBetweenCells(
      grid,
      '2026-11-22',
      1,
      '2026-11-23',
      2,
      'emp_1'
    );
    expect(moved.moved).toBe(true);
    grid = moved.nextGrid;
    expect(grid[makeCellKey('2026-11-22', 1)]).toEqual(['emp_2']);
    expect(grid[makeCellKey('2026-11-23', 2)]).toEqual(['emp_1']);

    grid = removeEmployeeFromCell(grid, '2026-11-23', 2, 'emp_1');
    expect(grid[makeCellKey('2026-11-23', 2)]).toBeUndefined();
  });

  it('detects same-day multi-shift conflicts', () => {
    const grid = assignmentsToGridMap([
      { date: '2026-11-22', periodNumber: 1, employeeIds: ['emp_1', 'emp_2'] },
      { date: '2026-11-22', periodNumber: 2, employeeIds: ['emp_1'] },
      { date: '2026-11-23', periodNumber: 3, employeeIds: ['emp_2'] },
    ]);

    const conflicts = findSameDayMultiShiftConflicts(grid, [
      '2026-11-22',
      '2026-11-23',
    ]);
    expect(conflicts).toEqual([
      {
        date: '2026-11-22',
        employeeId: 'emp_1',
        periodNumbers: [1, 2],
      },
    ]);
  });

  it('copies previous week pattern to target week dates', () => {
    const prevGrid = assignmentsToGridMap([
      { date: '2026-11-15', periodNumber: 1, employeeIds: ['emp_1'] },
      { date: '2026-11-21', periodNumber: 3, employeeIds: ['emp_2'] },
    ]);
    const copied = copyWeekPatternToDates(prevGrid, '2026-11-15', '2026-11-22');
    expect(copied[makeCellKey('2026-11-22', 1)]).toEqual(['emp_1']);
    expect(copied[makeCellKey('2026-11-28', 3)]).toEqual(['emp_2']);
  });

  it('repeats a single day across all days of the week', () => {
    const weekDates = getWeekDateKeys('2026-11-22');
    const initial = assignmentsToGridMap([
      { date: '2026-11-22', periodNumber: 1, employeeIds: ['emp_1'] },
      { date: '2026-11-22', periodNumber: 2, employeeIds: ['emp_2'] },
    ]);
    const repeated = repeatDayAcrossWeek(initial, '2026-11-22', weekDates);
    for (const d of weekDates) {
      expect(repeated[makeCellKey(d, 1)]).toEqual(['emp_1']);
      expect(repeated[makeCellKey(d, 2)]).toEqual(['emp_2']);
    }
  });

  it('repeats a week pattern across the remaining weeks of the month', () => {
    const sourceWeekStart = '2026-11-08'; // Sun Nov 8
    const sourceGrid = assignmentsToGridMap([
      { date: '2026-11-08', periodNumber: 1, employeeIds: ['emp_sun'] },
      { date: '2026-11-09', periodNumber: 2, employeeIds: ['emp_mon'] },
    ]);

    const res = repeatWeekAcrossRemainingWeeksOfMonth(
      sourceGrid,
      sourceWeekStart
    );
    expect(res.monthStartKey).toBe('2026-11-01');
    expect(res.monthEndKey).toBe('2026-11-30');
    // Nov 8, 15, 22, 29 are Sundays; Nov 9, 16, 23, 30 are Mondays
    expect(res.targetWeekStarts).toEqual([
      '2026-11-08',
      '2026-11-15',
      '2026-11-22',
      '2026-11-29',
    ]);
    expect(res.monthGrid[makeCellKey('2026-11-15', 1)]).toEqual(['emp_sun']);
    expect(res.monthGrid[makeCellKey('2026-11-30', 2)]).toEqual(['emp_mon']);
    // Earlier dates in month before sourceWeekStart are untouched
    expect(res.monthGrid[makeCellKey('2026-11-01', 1)]).toBeUndefined();

    // Serialization round-trip
    const assignments = gridMapToAssignments(res.monthGrid);
    expect(assignments.length).toBe(8);
  });
});
