import { describe, expect, it } from 'vitest';
import type {
  EmployeeAttendanceRecord,
  EmployeeLeaveRequestRecord,
  EmployeeWeekScheduleRecord,
  HotelEmployeeRecord,
  WeeklyShiftScheduleRecord,
} from '../src/types/guest';
import {
  buildDefaultWeekAssignmentsForEmployees,
  buildMonthlyEmployeeSummaries,
  buildWorkDaysFromOffDay,
  calculateAttendanceMetrics,
  calculateRemainingLeaveBalance,
  computeDailyAttendanceSummary,
  computeDeductedLeaveBalance,
  computeEffectiveDailyAttendanceSummary,
  computeFilteredAttendanceTotals,
  computeLeaveRequestDateKeys,
  computeRestoredLeaveBalance,
  computeScheduledLeaveDateKeys,
  copyAssignmentsFromPreviousWeek,
  createEmptyWeekAssignments,
  DEFAULT_SHIFT_PERIOD_SETTINGS,
  DEFAULT_WORK_DAYS,
  detectActiveShiftSlot,
  doShiftWindowsOverlap,
  findWeeklyScheduleOverlapConflicts,
  formatMinutesDuration,
  getAssignedWorkLocationId,
  getMonthDateRange,
  getWeekDateRange,
  getWeekDatesList,
  getWeeklyOffDay,
  hasEmployeeApprovedAnnualLeaveOnDate,
  isDateKeyInPeriod,
  normalizeWeekAssignments,
  resolveApprovedShiftForDate,
  resolveEffectiveEmployeeShiftForDate,
  resolveEmployeeScheduleForDate,
  SHIFT_DEFAULTS,
} from '../src/utils/attendanceRules';

function makeEmployee(overrides: Partial<HotelEmployeeRecord> = {}): HotelEmployeeRecord {
  return {
    id: 'emp_1',
    hotelId: 'hotel_1',
    ownerUid: 'owner_1',
    fullName: 'Ahmed Al-Otaibi',
    nationalId: '1012345678',
    mobileNumber: '966501234567',
    department: 'reception',
    jobTitle: 'Receptionist',
    shiftType: 'morning',
    shiftStart: SHIFT_DEFAULTS.morning.start,
    shiftEnd: SHIFT_DEFAULTS.morning.end,
    workDays: [...DEFAULT_WORK_DAYS],
    annualLeaveEntitlement: 21,
    annualLeaveUsed: 0,
    annualLeaveYear: 2026,
    isActive: true,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function makeRecord(
  overrides: Partial<EmployeeAttendanceRecord> = {}
): EmployeeAttendanceRecord {
  return {
    id: 'emp_1_2026-11-18',
    hotelId: 'hotel_1',
    ownerUid: 'owner_1',
    employeeId: 'emp_1',
    employeeName: 'Ahmed Al-Otaibi',
    department: 'reception',
    shiftType: 'morning',
    shiftStart: '07:00',
    shiftEnd: '15:00',
    dateKey: '2026-11-18',
    status: 'present',
    checkInAt: new Date(2026, 10, 18, 7, 0, 0),
    checkOutAt: new Date(2026, 10, 18, 15, 0, 0),
    checkInTime: '07:00',
    checkOutTime: '15:00',
    notes: '',
    workedMinutes: 480,
    lateMinutes: 0,
    earlyLeaveMinutes: 0,
    overtimeMinutes: 0,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

describe('calculateAttendanceMetrics', () => {
  it('computes exact on-time 8h morning shift with 0 late, early leave, or overtime', () => {
    const res = calculateAttendanceMetrics({
      dateKey: '2026-11-18',
      shiftStart: '07:00',
      shiftEnd: '15:00',
      checkInAt: new Date(2026, 10, 18, 7, 0, 0),
      checkOutAt: new Date(2026, 10, 18, 15, 0, 0),
      status: 'present',
    });

    expect(res).toEqual({
      workedMinutes: 480,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
    });
  });

  it('computes late arrival and early leave accurately', () => {
    const res = calculateAttendanceMetrics({
      dateKey: '2026-11-18',
      shiftStart: '07:00',
      shiftEnd: '15:00',
      checkInAt: new Date(2026, 10, 18, 7, 25, 0),
      checkOutAt: new Date(2026, 10, 18, 14, 40, 0),
      status: 'present',
    });

    expect(res).toEqual({
      workedMinutes: 435,
      lateMinutes: 25,
      earlyLeaveMinutes: 20,
      overtimeMinutes: 0,
    });
  });

  it('computes overtime when working beyond scheduled shift duration and past shift end', () => {
    const res = calculateAttendanceMetrics({
      dateKey: '2026-11-18',
      shiftStart: '15:00',
      shiftEnd: '23:00',
      checkInAt: new Date(2026, 10, 18, 15, 0, 0),
      checkOutAt: new Date(2026, 10, 19, 0, 30, 0),
      status: 'present',
    });

    expect(res).toEqual({
      workedMinutes: 570,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 90,
    });
  });

  it('handles overnight night shift (23:00 to 07:00 next day) accurately', () => {
    const res = calculateAttendanceMetrics({
      dateKey: '2026-11-18',
      shiftStart: '23:00',
      shiftEnd: '07:00',
      checkInAt: new Date(2026, 10, 18, 23, 15, 0),
      checkOutAt: new Date(2026, 10, 19, 7, 45, 0),
      status: 'present',
    });

    // Worked from 23:15 to 07:45 = 8h 30m (510 mins); scheduled = 480 mins; late = 15m; overtime = 510 - 480 = 30m
    expect(res).toEqual({
      workedMinutes: 510,
      lateMinutes: 15,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 30,
    });
  });

  it('computes only lateMinutes when checked in but not yet checked out', () => {
    const res = calculateAttendanceMetrics({
      dateKey: '2026-11-18',
      shiftStart: '07:00',
      shiftEnd: '15:00',
      checkInAt: new Date(2026, 10, 18, 7, 12, 0),
      checkOutAt: null,
      status: 'present',
    });

    expect(res).toEqual({
      workedMinutes: 0,
      lateMinutes: 12,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 0,
    });
  });

  it('returns zeroed metrics for absent, leave, or permission statuses', () => {
    for (const status of ['absent', 'leave', 'permission'] as const) {
      const res = calculateAttendanceMetrics({
        dateKey: '2026-11-18',
        shiftStart: '07:00',
        shiftEnd: '15:00',
        checkInAt: null,
        checkOutAt: null,
        status,
      });
      expect(res).toEqual({
        workedMinutes: 0,
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        overtimeMinutes: 0,
      });
    }
  });
});

describe('period filtering and summaries', () => {
  it('computes week and month date ranges and filters dates properly', () => {
    // 2026-11-18 is Wednesday (Sun Nov 15 to Sat Nov 21)
    expect(getWeekDateRange('2026-11-18')).toEqual({
      startKey: '2026-11-15',
      endKey: '2026-11-21',
    });
    expect(getWeekDatesList('2026-11-18')).toEqual([
      { dateKey: '2026-11-15', dayOfWeek: 0 },
      { dateKey: '2026-11-16', dayOfWeek: 1 },
      { dateKey: '2026-11-17', dayOfWeek: 2 },
      { dateKey: '2026-11-18', dayOfWeek: 3 },
      { dateKey: '2026-11-19', dayOfWeek: 4 },
      { dateKey: '2026-11-20', dayOfWeek: 5 },
      { dateKey: '2026-11-21', dayOfWeek: 6 },
    ]);
    expect(getMonthDateRange('2026-02')).toEqual({
      startKey: '2026-02-01',
      endKey: '2026-02-28',
    });

    expect(isDateKeyInPeriod('2026-11-18', 'day', '2026-11-18', '2026-11')).toBe(true);
    expect(isDateKeyInPeriod('2026-11-17', 'day', '2026-11-18', '2026-11')).toBe(false);
    expect(isDateKeyInPeriod('2026-11-21', 'week', '2026-11-18', '2026-11')).toBe(true);
    expect(isDateKeyInPeriod('2026-11-22', 'week', '2026-11-18', '2026-11')).toBe(false);
    expect(isDateKeyInPeriod('2026-11-30', 'month', '2026-11-18', '2026-11')).toBe(true);
  });

  it('computes daily attendance summary for active employees', () => {
    const employees = [
      makeEmployee({ id: 'emp_1', fullName: 'Emp 1', isActive: true }),
      makeEmployee({ id: 'emp_2', fullName: 'Emp 2', isActive: true }),
      makeEmployee({ id: 'emp_3', fullName: 'Emp 3', isActive: true }),
      makeEmployee({ id: 'emp_4', fullName: 'Emp 4', isActive: true }),
      makeEmployee({ id: 'emp_inactive', fullName: 'Inactive', isActive: false }),
    ];

    const records = [
      makeRecord({ id: 'emp_1_2026-11-18', employeeId: 'emp_1', status: 'present', lateMinutes: 15 }),
      makeRecord({ id: 'emp_2_2026-11-18', employeeId: 'emp_2', status: 'present', lateMinutes: 0 }),
      makeRecord({ id: 'emp_3_2026-11-18', employeeId: 'emp_3', status: 'leave', lateMinutes: 0 }),
      // emp_4 has no record yet -> counted absent today
    ];

    expect(computeDailyAttendanceSummary(employees, records, '2026-11-18')).toEqual({
      totalStaff: 4,
      scheduledTodayCount: 4,
      presentCount: 2,
      absentCount: 1,
      lateCount: 1,
    });
  });

  it('does not mark employees on their weekly day off as absent and applies week overrides', () => {
    // 2026-11-20 is a Friday (dayOfWeek = 5); week starts Sunday 2026-11-15
    const employees = [
      makeEmployee({
        id: 'emp_fri_off',
        fullName: 'Default Friday Off',
        workDays: [0, 1, 2, 3, 4, 6],
        isActive: true,
      }),
      makeEmployee({
        id: 'emp_fri_on_default',
        fullName: 'Works Friday',
        workDays: [0, 1, 2, 3, 4, 5, 6],
        isActive: true,
      }),
      makeEmployee({
        id: 'emp_week_override_off',
        fullName: 'Override Off This Week',
        workDays: [0, 1, 2, 3, 4, 5, 6],
        isActive: true,
      }),
    ];

    const weekSchedules: EmployeeWeekScheduleRecord[] = [
      {
        id: 'emp_week_override_off_2026-11-15',
        hotelId: 'hotel_1',
        ownerUid: 'owner_1',
        employeeId: 'emp_week_override_off',
        weekStartKey: '2026-11-15',
        workDays: [0, 1, 2, 3], // Friday (5) is OFF in this week
        shiftType: 'evening',
        shiftStart: '15:00',
        shiftEnd: '23:00',
        createdAt: null,
        updatedAt: null,
      },
    ];

    expect(resolveEmployeeScheduleForDate(employees[0], '2026-11-20', weekSchedules)).toMatchObject({
      isScheduledWorkDay: false,
      hasWeekOverride: false,
    });
    expect(resolveEmployeeScheduleForDate(employees[2], '2026-11-20', weekSchedules)).toMatchObject({
      isScheduledWorkDay: false,
      hasWeekOverride: true,
      shiftType: 'evening',
      shiftStart: '15:00',
    });

    // Only emp_fri_on_default is scheduled today -> only 1 absent, NOT 3!
    expect(
      computeDailyAttendanceSummary(employees, [], '2026-11-20', weekSchedules)
    ).toEqual({
      totalStaff: 3,
      scheduledTodayCount: 1,
      presentCount: 0,
      absentCount: 1,
      lateCount: 0,
    });
  });

  it('counts zero lateMinutes when an employee clocks in on a scheduled day off', () => {
    const res = calculateAttendanceMetrics({
      dateKey: '2026-11-20',
      shiftStart: '07:00',
      shiftEnd: '15:00',
      checkInAt: new Date(2026, 10, 20, 9, 0, 0),
      checkOutAt: new Date(2026, 10, 20, 13, 0, 0),
      status: 'present',
      isScheduledWorkDay: false,
    });

    expect(res).toEqual({
      workedMinutes: 240,
      lateMinutes: 0,
      earlyLeaveMinutes: 0,
      overtimeMinutes: 240,
    });
  });

  it('computes filtered attendance totals across worked, late, and overtime minutes', () => {
    const records = [
      makeRecord({ status: 'present', workedMinutes: 480, lateMinutes: 10, earlyLeaveMinutes: 0, overtimeMinutes: 30 }),
      makeRecord({ id: 'r2', status: 'present', workedMinutes: 420, lateMinutes: 20, earlyLeaveMinutes: 40, overtimeMinutes: 0 }),
      makeRecord({ id: 'r3', status: 'absent', workedMinutes: 0, lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 0 }),
      makeRecord({ id: 'r4', status: 'leave', workedMinutes: 0, lateMinutes: 0, earlyLeaveMinutes: 0, overtimeMinutes: 0 }),
    ];

    expect(computeFilteredAttendanceTotals(records)).toEqual({
      totalWorkedMinutes: 900,
      totalLateMinutes: 30,
      totalEarlyLeaveMinutes: 40,
      totalOvertimeMinutes: 30,
      presentRecords: 2,
      absentRecords: 1,
      leavePermissionRecords: 1,
    });
  });

  it('aggregates monthly summaries per employee accurately', () => {
    const employees = [
      makeEmployee({ id: 'emp_1', fullName: 'Zaid' }),
      makeEmployee({ id: 'emp_2', fullName: 'Amir', department: 'security' }),
    ];

    const records = [
      makeRecord({
        id: 'emp_1_2026-11-01',
        employeeId: 'emp_1',
        employeeName: 'Zaid',
        dateKey: '2026-11-01',
        status: 'present',
        workedMinutes: 480,
        lateMinutes: 10,
        earlyLeaveMinutes: 0,
        overtimeMinutes: 30,
      }),
      makeRecord({
        id: 'emp_1_2026-11-02',
        employeeId: 'emp_1',
        employeeName: 'Zaid',
        dateKey: '2026-11-02',
        status: 'absent',
        workedMinutes: 0,
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        overtimeMinutes: 0,
      }),
      makeRecord({
        id: 'emp_1_2026-10-30',
        employeeId: 'emp_1',
        employeeName: 'Zaid',
        dateKey: '2026-10-30',
        status: 'present',
        workedMinutes: 500,
      }),
      makeRecord({
        id: 'emp_2_2026-11-03',
        employeeId: 'emp_2',
        employeeName: 'Amir',
        dateKey: '2026-11-03',
        status: 'leave',
        workedMinutes: 0,
      }),
      makeRecord({
        id: 'emp_2_2026-11-04',
        employeeId: 'emp_2',
        employeeName: 'Amir',
        dateKey: '2026-11-04',
        status: 'permission',
        workedMinutes: 0,
      }),
    ];

    const summaries = buildMonthlyEmployeeSummaries(employees, records, '2026-11');
    expect(summaries).toHaveLength(2);
    expect(summaries[0]).toMatchObject({
      employeeId: 'emp_2',
      presentDays: 0,
      absentDays: 0,
      leaveDays: 1,
      permissionDays: 1,
      totalWorkedMinutes: 0,
      annualLeaveEntitlement: 21,
      annualLeaveUsed: 0,
      annualLeaveRemaining: 21,
      annualLeaveYear: 2026,
    });
    expect(summaries[1]).toMatchObject({
      employeeId: 'emp_1',
      presentDays: 1,
      absentDays: 1,
      leaveDays: 0,
      permissionDays: 0,
      totalWorkedMinutes: 480,
      totalLateMinutes: 10,
      totalEarlyLeaveMinutes: 0,
      totalOvertimeMinutes: 30,
      annualLeaveEntitlement: 21,
      annualLeaveUsed: 0,
      annualLeaveRemaining: 21,
      annualLeaveYear: 2026,
    });
  });

  it('formats durations cleanly in Arabic and English units', () => {
    expect(formatMinutesDuration(0, 'س', 'د')).toBe('0د');
    expect(formatMinutesDuration(45, 'h', 'm')).toBe('45m');
    expect(formatMinutesDuration(480, 'س', 'د')).toBe('8س');
    expect(formatMinutesDuration(495, 'h', 'm')).toBe('8h 15m');
  });
});

describe('annual leave balance & scheduled day calculation', () => {
  it('counts only scheduled workdays and excludes weekly off-days and week-override off-days', () => {
    // 2026-11-15 (Sun) .. 2026-11-21 (Sat) -> Friday is 2026-11-20 (dayOfWeek = 5)
    const emp = makeEmployee({
      id: 'emp_leave_1',
      workDays: [0, 1, 2, 3, 4, 6], // Friday off
    });

    const calc = computeScheduledLeaveDateKeys(emp, '2026-11-15', '2026-11-21', []);
    expect(calc.totalCalendarDays).toBe(7);
    expect(calc.offDaysSkipped).toBe(1);
    expect(calc.workDateKeys).toEqual([
      '2026-11-15',
      '2026-11-16',
      '2026-11-17',
      '2026-11-18',
      '2026-11-19',
      '2026-11-21',
    ]);
    expect(calc.workDateKeys).not.toContain('2026-11-20');

    // Week override removes Wednesday 2026-11-18 and Saturday 2026-11-21
    const weekOverride: EmployeeWeekScheduleRecord[] = [
      {
        id: 'emp_leave_1_2026-11-15',
        hotelId: 'hotel_1',
        ownerUid: 'owner_1',
        employeeId: 'emp_leave_1',
        weekStartKey: '2026-11-15',
        workDays: [0, 1, 2, 4],
        shiftType: 'morning',
        shiftStart: '07:00',
        shiftEnd: '15:00',
        createdAt: null,
        updatedAt: null,
      },
    ];
    const calcWithOverride = computeScheduledLeaveDateKeys(
      emp,
      '2026-11-15',
      '2026-11-21',
      weekOverride
    );
    expect(calcWithOverride.totalCalendarDays).toBe(7);
    expect(calcWithOverride.offDaysSkipped).toBe(3);
    expect(calcWithOverride.workDateKeys).toEqual([
      '2026-11-15',
      '2026-11-16',
      '2026-11-17',
      '2026-11-19',
    ]);
  });

  it('returns zero workdays for off-day single date or reversed range', () => {
    const emp = makeEmployee({ workDays: [0, 1, 2, 3, 4, 6] }); // Friday 2026-11-20 is off
    expect(computeScheduledLeaveDateKeys(emp, '2026-11-20', '2026-11-20', [])).toEqual({
      workDateKeys: [],
      totalCalendarDays: 1,
      offDaysSkipped: 1,
    });
    expect(computeScheduledLeaveDateKeys(emp, '2026-11-22', '2026-11-20', [])).toEqual({
      workDateKeys: [],
      totalCalendarDays: 0,
      offDaysSkipped: 0,
    });
  });

  it('deducts leave days safely, rejects insufficient requests, and stops cleanly at zero', () => {
    expect(calculateRemainingLeaveBalance(21, 5)).toBe(16);
    expect(calculateRemainingLeaveBalance(10, 15)).toBe(0);

    // Requesting 6 days when 5 remain -> rejected cleanly without modifying balance
    expect(computeDeductedLeaveBalance(21, 16, 6)).toEqual({
      ok: false,
      remainingBefore: 5,
      nextUsed: 16,
      remainingAfter: 5,
    });

    // Requesting exact remaining 5 days -> succeeds and lands at 0 remaining
    expect(computeDeductedLeaveBalance(21, 16, 5)).toEqual({
      ok: true,
      remainingBefore: 5,
      nextUsed: 21,
      remainingAfter: 0,
    });

    // Zero or negative requests -> rejected
    expect(computeDeductedLeaveBalance(21, 0, 0).ok).toBe(false);
    expect(computeDeductedLeaveBalance(21, 0, -3).ok).toBe(false);
  });

  it('restores cancelled leave days back to balance without dropping used below zero', () => {
    expect(computeRestoredLeaveBalance(21, 10, 4)).toEqual({
      nextUsed: 6,
      remainingAfter: 15,
    });
    expect(computeRestoredLeaveBalance(21, 3, 5)).toEqual({
      nextUsed: 0,
      remainingAfter: 21,
    });
  });

  it('marks annual leave attendance days as leave so they are not counted as absent', () => {
    const employees = [
      makeEmployee({ id: 'emp_1', annualLeaveEntitlement: 21, annualLeaveUsed: 3 }),
    ];
    const records = [
      makeRecord({
        id: 'emp_1_2026-11-18',
        employeeId: 'emp_1',
        dateKey: '2026-11-18',
        status: 'leave',
        leaveType: 'annual',
        leaveRequestId: 'lv_1',
      }),
    ];

    expect(computeDailyAttendanceSummary(employees, records, '2026-11-18')).toEqual({
      totalStaff: 1,
      scheduledTodayCount: 1,
      presentCount: 0,
      absentCount: 0,
      lateCount: 0,
    });

    const monthly = buildMonthlyEmployeeSummaries(employees, records, '2026-11');
    expect(monthly[0]).toMatchObject({
      leaveDays: 1,
      absentDays: 0,
      annualLeaveEntitlement: 21,
      annualLeaveUsed: 3,
      annualLeaveRemaining: 18,
      annualLeaveYear: 2026,
    });
  });
});

describe('weekly shift roster & approved-only enforcement', () => {
  function makeWeeklySchedule(
    overrides: Partial<WeeklyShiftScheduleRecord> = {}
  ): WeeklyShiftScheduleRecord {
    const weekStartKey = overrides.weekStartKey ?? '2026-11-15';
    return {
      id: `week_${weekStartKey}`,
      hotelId: 'hotel_1',
      ownerUid: 'owner_1',
      weekStartKey,
      weekEndKey: '2026-11-21',
      status: 'approved',
      shifts: DEFAULT_SHIFT_PERIOD_SETTINGS,
      assignments: createEmptyWeekAssignments(weekStartKey),
      approvedAt: new Date(2026, 10, 15, 6, 0, 0),
      approvedByName: 'Manager',
      approvedByEmail: 'mgr@hotel.com',
      approvedByUid: 'owner_1',
      createdAt: null,
      updatedAt: null,
      ...overrides,
    };
  }

  it('detects overlapping shift windows while allowing adjacent default windows', () => {
    expect(
      doShiftWindowsOverlap(
        { start: '07:00', end: '15:00' },
        { start: '15:00', end: '23:00' }
      )
    ).toBe(false);

    expect(
      doShiftWindowsOverlap(
        { start: '07:00', end: '16:00' },
        { start: '15:00', end: '23:00' }
      )
    ).toBe(true);

    expect(
      doShiftWindowsOverlap(
        { start: '22:00', end: '06:00' },
        { start: '05:30', end: '13:30' }
      )
    ).toBe(true);
  });

  it('finds overlap conflicts when the same employee is in overlapping morning and evening shifts', () => {
    const assignments = createEmptyWeekAssignments('2026-11-15');
    assignments['2026-11-18'] = {
      morning: ['emp_1', 'emp_2'],
      evening: ['emp_2'],
    };

    expect(
      findWeeklyScheduleOverlapConflicts(assignments, {
        morning: { start: '07:00', end: '15:00' },
        evening: { start: '15:00', end: '23:00' },
      })
    ).toEqual([]);

    expect(
      findWeeklyScheduleOverlapConflicts(assignments, {
        morning: { start: '07:00', end: '16:00' },
        evening: { start: '15:00', end: '23:00' },
      })
    ).toEqual([{ dateKey: '2026-11-18', employeeId: 'emp_2' }]);
  });

  it('detects the current active shift period accurately', () => {
    const shifts = {
      morning: { start: '07:00', end: '15:00' },
      evening: { start: '15:00', end: '23:00' },
    };
    expect(detectActiveShiftSlot(new Date(2026, 10, 18, 9, 30), shifts)).toBe('morning');
    expect(detectActiveShiftSlot(new Date(2026, 10, 18, 15, 0), shifts)).toBe('evening');
    expect(detectActiveShiftSlot(new Date(2026, 10, 18, 2, 15), shifts)).toBeNull();
  });

  it('copies Sun-Sat assignments accurately into the next week', () => {
    const prevAssignments = createEmptyWeekAssignments('2026-11-08');
    prevAssignments['2026-11-08'] = { morning: ['emp_1'], evening: ['emp_2'] };
    prevAssignments['2026-11-14'] = { morning: [], evening: ['emp_3'] };

    const prevSchedule = makeWeeklySchedule({
      weekStartKey: '2026-11-08',
      weekEndKey: '2026-11-14',
      assignments: prevAssignments,
    });

    const copied = copyAssignmentsFromPreviousWeek(prevSchedule, '2026-11-15');
    expect(copied['2026-11-15']).toEqual({ morning: ['emp_1'], evening: ['emp_2'] });
    expect(copied['2026-11-21']).toEqual({ morning: [], evening: ['emp_3'] });
  });

  it('ignores draft weekly schedules and only uses approved ones for attendance & leaves', () => {
    const employees = [
      makeEmployee({ id: 'emp_1', fullName: 'Saad' }),
      makeEmployee({ id: 'emp_2', fullName: 'Fahad' }),
    ];

    const draftAssignments = createEmptyWeekAssignments('2026-11-15');
    draftAssignments['2026-11-18'] = { morning: ['emp_1'], evening: ['emp_2'] };

    const draftOnly = [
      makeWeeklySchedule({
        status: 'draft',
        approvedAt: null,
        approvedByName: null,
        approvedByEmail: null,
        approvedByUid: null,
        assignments: draftAssignments,
      }),
    ];

    // Draft schedules must NOT mark employees scheduled or absent or count leave workdays
    expect(
      resolveApprovedShiftForDate('emp_1', '2026-11-18', draftOnly)
    ).toMatchObject({
      hasApprovedWeekSchedule: false,
      isScheduledWorkDay: false,
    });

    expect(
      computeDailyAttendanceSummary(employees, [], '2026-11-18', [], draftOnly)
    ).toEqual({
      totalStaff: 2,
      scheduledTodayCount: 0,
      presentCount: 0,
      absentCount: 0,
      lateCount: 0,
    });

    expect(
      computeScheduledLeaveDateKeys(
        employees[0],
        '2026-11-15',
        '2026-11-21',
        [],
        draftOnly
      )
    ).toEqual({
      workDateKeys: [],
      totalCalendarDays: 7,
      offDaysSkipped: 7,
      unapprovedScheduleDays: 7,
    });

    // Once approved, emp_1 is scheduled on 2026-11-18 (evening 16:00-23:30) and emp_2 is off
    const approvedAssignments = createEmptyWeekAssignments('2026-11-15');
    approvedAssignments['2026-11-18'] = { morning: [], evening: ['emp_1'] };
    const approvedList = [
      makeWeeklySchedule({
        status: 'approved',
        shifts: {
          morning: { start: '07:00', end: '15:00' },
          evening: { start: '16:00', end: '23:30' },
        },
        assignments: approvedAssignments,
      }),
    ];

    expect(
      resolveApprovedShiftForDate('emp_1', '2026-11-18', approvedList)
    ).toMatchObject({
      hasApprovedWeekSchedule: true,
      isScheduledWorkDay: true,
      primarySlot: 'evening',
      shiftStart: '16:00',
      shiftEnd: '23:30',
    });

    expect(
      computeDailyAttendanceSummary(employees, [], '2026-11-18', [], approvedList)
    ).toEqual({
      totalStaff: 2,
      scheduledTodayCount: 1,
      presentCount: 0,
      absentCount: 1,
      lateCount: 0,
    });

    expect(
      computeScheduledLeaveDateKeys(
        employees[0],
        '2026-11-15',
        '2026-11-21',
        [],
        approvedList
      )
    ).toEqual({
      workDateKeys: ['2026-11-18'],
      totalCalendarDays: 7,
      offDaysSkipped: 6,
      unapprovedScheduleDays: 0,
    });
  });

  it('detects approved annual leave on a given date for scheduling warnings', () => {
    const leaveRequests: EmployeeLeaveRequestRecord[] = [
      {
        id: 'lv_1',
        hotelId: 'hotel_1',
        ownerUid: 'owner_1',
        employeeId: 'emp_1',
        employeeName: 'Saad',
        department: 'reception',
        leaveType: 'annual',
        year: 2026,
        startDate: '2026-11-17',
        endDate: '2026-11-19',
        daysCount: 3,
        workDateKeys: ['2026-11-17', '2026-11-18', '2026-11-19'],
        notes: '',
        status: 'approved',
        createdAt: null,
        updatedAt: null,
        cancelledAt: null,
      },
      {
        id: 'lv_2',
        hotelId: 'hotel_1',
        ownerUid: 'owner_1',
        employeeId: 'emp_2',
        employeeName: 'Fahad',
        department: 'security',
        leaveType: 'annual',
        year: 2026,
        startDate: '2026-11-18',
        endDate: '2026-11-18',
        daysCount: 1,
        workDateKeys: ['2026-11-18'],
        notes: '',
        status: 'cancelled',
        createdAt: null,
        updatedAt: null,
        cancelledAt: null,
      },
      {
        id: 'lv_3',
        hotelId: 'hotel_1',
        ownerUid: 'owner_1',
        employeeId: 'emp_3',
        employeeName: 'Khalid',
        department: 'reception',
        leaveType: 'annual',
        year: 2026,
        startDate: '2026-11-18',
        endDate: '2026-11-18',
        daysCount: 1,
        workDateKeys: ['2026-11-18'],
        notes: '',
        status: 'pending',
        createdAt: null,
        updatedAt: null,
        cancelledAt: null,
      },
      {
        id: 'lv_4',
        hotelId: 'hotel_1',
        ownerUid: 'owner_1',
        employeeId: 'emp_4',
        employeeName: 'Nasser',
        department: 'reception',
        leaveType: 'annual',
        year: 2026,
        startDate: '2026-11-18',
        endDate: '2026-11-18',
        daysCount: 1,
        workDateKeys: ['2026-11-18'],
        notes: '',
        status: 'rejected',
        createdAt: null,
        updatedAt: null,
        cancelledAt: null,
      },
      {
        id: 'lv_5',
        hotelId: 'hotel_1',
        ownerUid: 'owner_1',
        employeeId: 'emp_5',
        employeeName: 'Tariq',
        department: 'housekeeping',
        leaveType: 'sick',
        year: 2026,
        startDate: '2026-11-18',
        endDate: '2026-11-18',
        daysCount: 1,
        workDateKeys: ['2026-11-18'],
        notes: '',
        status: 'approved',
        createdAt: null,
        updatedAt: null,
        cancelledAt: null,
      },
    ];

    expect(hasEmployeeApprovedAnnualLeaveOnDate('emp_1', '2026-11-18', leaveRequests)).toBe(true);
    expect(hasEmployeeApprovedAnnualLeaveOnDate('emp_1', '2026-11-20', leaveRequests)).toBe(false);
    expect(hasEmployeeApprovedAnnualLeaveOnDate('emp_2', '2026-11-18', leaveRequests)).toBe(false);
    expect(hasEmployeeApprovedAnnualLeaveOnDate('emp_3', '2026-11-18', leaveRequests)).toBe(false);
    expect(hasEmployeeApprovedAnnualLeaveOnDate('emp_4', '2026-11-18', leaveRequests)).toBe(false);
    expect(hasEmployeeApprovedAnnualLeaveOnDate('emp_5', '2026-11-18', leaveRequests)).toBe(false);

    const attendanceFallback = [
      makeRecord({
        employeeId: 'emp_6',
        dateKey: '2026-11-18',
        status: 'leave',
        leaveType: 'annual',
      }),
      makeRecord({
        employeeId: 'emp_7',
        dateKey: '2026-11-18',
        status: 'leave',
        leaveType: 'sick',
      }),
    ];
    expect(
      hasEmployeeApprovedAnnualLeaveOnDate('emp_6', '2026-11-18', [], attendanceFallback)
    ).toBe(true);
    expect(
      hasEmployeeApprovedAnnualLeaveOnDate('emp_7', '2026-11-18', [], attendanceFallback)
    ).toBe(false);
  });

  it('counts all requested calendar days for annual and sick leave without excluding weekly off-days', () => {
    const employee = makeEmployee({
      id: 'emp_1',
      startDate: '2026-11-10',
      workDays: buildWorkDaysFromOffDay(5), // Friday off (does not interfere with leave requests)
    });
    const baseAssignments = createEmptyWeekAssignments('2026-11-15');
    baseAssignments['2026-11-18'] = { morning: ['emp_1'], evening: [] };
    baseAssignments['2026-11-19'] = { morning: [], evening: ['emp_1'] };

    const approvedList: WeeklyShiftScheduleRecord[] = [
      makeWeeklySchedule({
        status: 'approved',
        shifts: DEFAULT_SHIFT_PERIOD_SETTINGS,
        assignments: baseAssignments,
      }),
    ];

    // Counts all 4 calendar days regardless of weekly roster or off-days
    expect(
      computeLeaveRequestDateKeys('annual', employee, '2026-11-17', '2026-11-20', [], approvedList)
    ).toEqual({
      leaveType: 'annual',
      workDateKeys: ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'],
      totalCalendarDays: 4,
      offDaysSkipped: 0,
      unapprovedScheduleDays: 0,
    });

    expect(
      computeLeaveRequestDateKeys('sick', employee, '2026-11-17', '2026-11-20', [], approvedList)
    ).toEqual({
      leaveType: 'sick',
      workDateKeys: ['2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'],
      totalCalendarDays: 4,
      offDaysSkipped: 0,
      unapprovedScheduleDays: 0,
    });

    // Full week (Sun Nov 22 .. Sat Nov 28 including Friday Nov 27) counts all 7 requested days
    expect(
      computeLeaveRequestDateKeys('annual', employee, '2026-11-22', '2026-11-28', [], approvedList)
    ).toEqual({
      leaveType: 'annual',
      workDateKeys: [
        '2026-11-22',
        '2026-11-23',
        '2026-11-24',
        '2026-11-25',
        '2026-11-26',
        '2026-11-27',
        '2026-11-28',
      ],
      totalCalendarDays: 7,
      offDaysSkipped: 0,
      unapprovedScheduleDays: 0,
    });

    // Full 31-day month (Dec 1 .. Dec 31, 2026) counts all 31 days with 0 off-days excluded
    const decCalc = computeLeaveRequestDateKeys(
      'annual',
      employee,
      '2026-12-01',
      '2026-12-31',
      [],
      approvedList
    );
    expect(decCalc.workDateKeys).toHaveLength(31);
    expect(decCalc.totalCalendarDays).toBe(31);
    expect(decCalc.offDaysSkipped).toBe(0);
    expect(decCalc.unapprovedScheduleDays).toBe(0);

    // Selecting a single day that happens to fall on Friday still counts as 1 requested day
    expect(
      computeLeaveRequestDateKeys('annual', employee, '2026-11-27', '2026-11-27', [], approvedList)
    ).toEqual({
      leaveType: 'annual',
      workDateKeys: ['2026-11-27'],
      totalCalendarDays: 1,
      offDaysSkipped: 0,
      unapprovedScheduleDays: 0,
    });

    expect(
      computeLeaveRequestDateKeys('sick', employee, '2026-11-27', '2026-11-27', [], approvedList)
    ).toEqual({
      leaveType: 'sick',
      workDateKeys: ['2026-11-27'],
      totalCalendarDays: 1,
      offDaysSkipped: 0,
      unapprovedScheduleDays: 0,
    });
  });

  it('auto-schedules employees from startDate with 6 workdays and 1 weekly day off', () => {
    // 1 weekly off-day helper -> 6 workdays
    const saturdayOff = buildWorkDaysFromOffDay(6);
    expect(saturdayOff).toEqual([0, 1, 2, 3, 4, 5]);
    expect(getWeeklyOffDay(saturdayOff, 5)).toBe(6);

    const newHire = makeEmployee({
      id: 'emp_new',
      fullName: 'Noura',
      startDate: '2026-11-18', // Wednesday (dayOfWeek = 3)
      shiftType: 'evening',
      workDays: buildWorkDaysFromOffDay(5), // Friday (2026-11-20) off
      createdAt: new Date(2026, 10, 18, 9, 0, 0),
    });
    const earlyStaff = makeEmployee({
      id: 'emp_early',
      fullName: 'Omar',
      startDate: '2026-11-01',
      shiftType: 'morning',
      workDays: buildWorkDaysFromOffDay(6), // Saturday (2026-11-21) off
    });

    // Week Sun 2026-11-15 .. Sat 2026-11-21
    const autoWeek = buildDefaultWeekAssignmentsForEmployees('2026-11-15', [
      newHire,
      earlyStaff,
    ]);

    // Before Noura's startDate (Sun 15 .. Tue 17), only Omar is assigned
    expect(autoWeek['2026-11-15']).toEqual({ morning: ['emp_early'], evening: [] });
    expect(autoWeek['2026-11-17']).toEqual({ morning: ['emp_early'], evening: [] });
    // From Wed 18 onward, Noura appears in evening; Thu 19 both work
    expect(autoWeek['2026-11-18']).toEqual({ morning: ['emp_early'], evening: ['emp_new'] });
    // Friday Nov 20 is Noura's 1 day off
    expect(autoWeek['2026-11-20']).toEqual({ morning: ['emp_early'], evening: [] });
    // Saturday Nov 21 is Omar's 1 day off; Noura works
    expect(autoWeek['2026-11-21']).toEqual({ morning: [], evening: ['emp_new'] });

    // Effective resolution: before startDate -> unscheduled
    expect(
      resolveEffectiveEmployeeShiftForDate(newHire, '2026-11-17', [], DEFAULT_SHIFT_PERIOD_SETTINGS)
    ).toMatchObject({ isScheduledWorkDay: false, source: 'unscheduled' });

    // On startDate & upcoming unapproved week -> automatically scheduled on evening shift
    expect(
      resolveEffectiveEmployeeShiftForDate(newHire, '2026-11-18', [], DEFAULT_SHIFT_PERIOD_SETTINGS)
    ).toMatchObject({
      isScheduledWorkDay: true,
      source: 'default',
      primarySlot: 'evening',
      shiftStart: '15:00',
      shiftEnd: '23:00',
    });

    // Weekly off-day -> unscheduled
    expect(
      resolveEffectiveEmployeeShiftForDate(newHire, '2026-11-20', [], DEFAULT_SHIFT_PERIOD_SETTINGS)
    ).toMatchObject({ isScheduledWorkDay: false, source: 'default' });

    // Approved week created BEFORE newHire was hired still schedules newHire via default 6/1 assumption!
    const oldApproved = [
      makeWeeklySchedule({
        weekStartKey: '2026-11-15',
        status: 'approved',
        approvedAt: new Date(2026, 10, 14, 12, 0, 0),
        assignments: {
          ...createEmptyWeekAssignments('2026-11-15'),
          '2026-11-18': { morning: ['emp_early'], evening: [] },
        },
      }),
    ];
    expect(
      resolveEffectiveEmployeeShiftForDate(newHire, '2026-11-18', oldApproved, DEFAULT_SHIFT_PERIOD_SETTINGS)
    ).toMatchObject({ isScheduledWorkDay: true, source: 'default', primarySlot: 'evening' });

    // Effective daily summary counts scheduled employees on future unapproved weeks
    expect(
      computeEffectiveDailyAttendanceSummary(
        [newHire, earlyStaff],
        [],
        '2026-11-25',
        [],
        DEFAULT_SHIFT_PERIOD_SETTINGS
      )
    ).toEqual({
      totalStaff: 2,
      scheduledTodayCount: 2,
      presentCount: 0,
      absentCount: 2,
      lateCount: 0,
    });
  });

  it('normalizes, copies, and resolves per-employee work locations across multiple hotels', () => {
    const normalized = normalizeWeekAssignments(
      {
        '2026-11-15': {
          morning: ['emp_1', 'emp_2'],
          evening: ['emp_3'],
          morningLocations: {
            emp_1: 'hotel_branch_b',
            emp_2: 'invalid id with spaces',
            emp_stale: 'hotel_branch_c',
          },
          eveningLocations: {
            emp_3: 'hotel_branch_c',
          },
        },
      },
      '2026-11-15'
    );

    expect(normalized['2026-11-15']).toEqual({
      morning: ['emp_1', 'emp_2'],
      evening: ['emp_3'],
      morningLocations: { emp_1: 'hotel_branch_b' },
      eveningLocations: { emp_3: 'hotel_branch_c' },
    });

    // Helper falls back cleanly to parent hotelId when omitted
    expect(
      getAssignedWorkLocationId(normalized['2026-11-15'], 'morning', 'emp_1', 'hotel_1')
    ).toBe('hotel_branch_b');
    expect(
      getAssignedWorkLocationId(normalized['2026-11-15'], 'morning', 'emp_2', 'hotel_1')
    ).toBe('hotel_1');

    // Copy from previous week preserves per-slot work locations onto the target dates
    const prevSchedule = makeWeeklySchedule({
      weekStartKey: '2026-11-15',
      status: 'approved',
      assignments: normalized,
    });
    const copied = copyAssignmentsFromPreviousWeek(prevSchedule, '2026-11-22');
    expect(copied['2026-11-22']).toEqual({
      morning: ['emp_1', 'emp_2'],
      evening: ['emp_3'],
      morningLocations: { emp_1: 'hotel_branch_b' },
      eveningLocations: { emp_3: 'hotel_branch_c' },
    });

    // Approved & effective shift resolution expose the assigned slotLocations
    const approvedRes = resolveApprovedShiftForDate('emp_1', '2026-11-15', [prevSchedule]);
    expect(approvedRes.slotLocations).toEqual({ morning: 'hotel_branch_b' });

    const emp1 = makeEmployee({ id: 'emp_1', hotelId: 'hotel_1', startDate: '2026-11-01' });
    const effectiveRes = resolveEffectiveEmployeeShiftForDate(
      emp1,
      '2026-11-15',
      [prevSchedule],
      DEFAULT_SHIFT_PERIOD_SETTINGS
    );
    expect(effectiveRes.slotLocations).toEqual({ morning: 'hotel_branch_b' });
  });
});
