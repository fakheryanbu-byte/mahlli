import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarCheck2,
  CalendarPlus,
  Check,
  CheckCircle2,
  LogIn,
  LogOut,
  Users,
  X,
} from 'lucide-react';
import type { TranslationKeys } from '../i18n/ar';
import {
  recordEmployeeCheckIn,
  recordEmployeeCheckOut,
  submitLeaveRequest,
} from '../services/attendance';
import type {
  AttendanceStatus,
  EmployeeAttendanceRecord,
  EmployeeLeaveType,
  EmployeeShiftType,
  EmployeeWeekScheduleRecord,
  HotelEmployeeRecord,
  HotelWithPrivate,
  Language,
} from '../types/guest';
import {
  addDaysToDateKey,
  calculateRemainingLeaveBalance,
  computeLeaveRequestDateKeys,
  formatMinutesDuration,
  getDayOfWeekFromDateKey,
  isValidDateKey,
  MAX_LEAVE_REQUEST_WORKDAYS,
  normalizeShiftPeriodSettings,
  resolveEffectiveEmployeeShiftForDate,
  toLocalDateKey,
} from '../utils/attendanceRules';

interface EmployeeCheckInPortalProps {
  hotel: HotelWithPrivate;
  ownerUid: string;
  employees: HotelEmployeeRecord[];
  attendanceRecords: EmployeeAttendanceRecord[];
  weekSchedules: EmployeeWeekScheduleRecord[];
  loadError: string | null;
  lang: Language;
  t: TranslationKeys;
}

interface CardShiftResolution {
  isScheduledWorkDay: boolean;
  shiftType: EmployeeShiftType;
  shiftStart: string;
  shiftEnd: string;
}

export function EmployeeCheckInPortal({
  hotel,
  ownerUid,
  employees,
  attendanceRecords,
  weekSchedules,
  loadError,
  lang,
  t,
}: EmployeeCheckInPortalProps) {
  const [nowClock, setNowClock] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowClock(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const todayKey = useMemo(() => toLocalDateKey(nowClock), [nowClock]);
  const yesterdayKey = useMemo(() => addDaysToDateKey(todayKey, -1), [todayKey]);
  const todayDayOfWeek = useMemo(() => getDayOfWeekFromDateKey(todayKey), [todayKey]);

  const hotelDefaultShifts = useMemo(
    () => normalizeShiftPeriodSettings(hotel.shiftSettings),
    [hotel.shiftSettings]
  );

  const [punchModal, setPunchModal] = useState<{
    mode: 'checkin' | 'checkout';
    employee: HotelEmployeeRecord;
    resolvedSchedule: CardShiftResolution;
    openRecord?: EmployeeAttendanceRecord;
  } | null>(null);
  const [punchNotes, setPunchNotes] = useState('');
  const [punchError, setPunchError] = useState<string | null>(null);
  const [savingPunch, setSavingPunch] = useState(false);

  // Employee Leave Request modal state
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [leaveEmpId, setLeaveEmpId] = useState('');
  const [leaveType, setLeaveType] = useState<EmployeeLeaveType>('annual');
  const [leaveStartDate, setLeaveStartDate] = useState(todayKey);
  const [leaveEndDate, setLeaveEndDate] = useState(todayKey);
  const [leaveNotes, setLeaveNotes] = useState('');
  const [leaveSubmitError, setLeaveSubmitError] = useState<string | null>(null);
  const [submittingLeave, setSubmittingLeave] = useState(false);
  const [leaveSuccessMsg, setLeaveSuccessMsg] = useState<string | null>(null);

  const dur = (minutes: number) =>
    formatMinutesDuration(minutes, t.attUnitHourShort, t.attUnitMinShort);

  const activeEmployees = useMemo(
    () => employees.filter((emp) => emp.isActive),
    [employees]
  );

  const requestableEmployees = useMemo(
    () => (activeEmployees.length > 0 ? activeEmployees : employees),
    [activeEmployees, employees]
  );

  const leaveModalEmployee = useMemo(
    () => requestableEmployees.find((emp) => emp.id === leaveEmpId) ?? null,
    [requestableEmployees, leaveEmpId]
  );

  const leaveModalRemaining = useMemo(() => {
    if (!leaveModalEmployee) return 0;
    return calculateRemainingLeaveBalance(
      leaveModalEmployee.annualLeaveEntitlement,
      leaveModalEmployee.annualLeaveUsed
    );
  }, [leaveModalEmployee]);

  const leaveModalCalculation = useMemo(() => {
    if (!leaveModalEmployee) {
      return {
        leaveType,
        workDateKeys: [],
        totalCalendarDays: 0,
        offDaysSkipped: 0,
        unapprovedScheduleDays: 0,
      };
    }
    return computeLeaveRequestDateKeys(
      leaveType,
      leaveModalEmployee,
      leaveStartDate,
      leaveEndDate,
      weekSchedules,
      [],
      hotelDefaultShifts
    );
  }, [
    leaveType,
    leaveModalEmployee,
    leaveStartDate,
    leaveEndDate,
    weekSchedules,
    hotelDefaultShifts,
  ]);

  const leaveModalValidationError = useMemo(() => {
    if (!leaveModalEmployee) return null;
    if (!isValidDateKey(leaveStartDate) || !isValidDateKey(leaveEndDate)) {
      return t.leaveErrInvalidRange;
    }
    if (leaveStartDate > leaveEndDate) {
      return t.leaveErrInvalidRange;
    }
    if (leaveModalCalculation.workDateKeys.length === 0) {
      return t.leaveErrNoWorkdays;
    }
    if (leaveModalCalculation.workDateKeys.length > MAX_LEAVE_REQUEST_WORKDAYS) {
      return t.leaveErrTooManyDays;
    }
    if (
      leaveType === 'annual' &&
      leaveModalCalculation.workDateKeys.length > leaveModalRemaining
    ) {
      return `${t.leaveErrInsufficientBalance} — ${t.leaveErrInsufficientDetail}`;
    }
    return null;
  }, [
    leaveModalEmployee,
    leaveType,
    leaveStartDate,
    leaveEndDate,
    leaveModalCalculation,
    leaveModalRemaining,
    t,
  ]);

  const scheduledTodayEntries = useMemo(() => {
    return activeEmployees
      .map((emp) => {
        const effective = resolveEffectiveEmployeeShiftForDate(
          emp,
          todayKey,
          [],
          hotelDefaultShifts
        );
        const todayRec = attendanceRecords.find(
          (r) => r.employeeId === emp.id && r.dateKey === todayKey
        );
        const yesterdayOpen = attendanceRecords.find(
          (r) =>
            r.employeeId === emp.id &&
            r.dateKey === yesterdayKey &&
            r.status === 'present' &&
            r.checkInAt !== null &&
            r.checkOutAt === null
        );
        const openRec =
          todayRec &&
          todayRec.status === 'present' &&
          todayRec.checkInAt !== null &&
          todayRec.checkOutAt === null
            ? todayRec
            : yesterdayOpen;

        const resolved: CardShiftResolution = {
          isScheduledWorkDay: effective.isScheduledWorkDay,
          shiftType: emp.shiftType,
          shiftStart: emp.shiftStart,
          shiftEnd: emp.shiftEnd,
        };

        const isVisibleToday =
          Boolean(openRec) || effective.isScheduledWorkDay || Boolean(todayRec);

        return {
          employee: emp,
          resolved,
          todayRec,
          openRec,
          isVisibleToday,
        };
      })
      .filter((entry) => entry.isVisibleToday);
  }, [
    activeEmployees,
    attendanceRecords,
    hotelDefaultShifts,
    todayKey,
    yesterdayKey,
  ]);

  const openPunchModal = (
    mode: 'checkin' | 'checkout',
    employee: HotelEmployeeRecord,
    resolvedSchedule: CardShiftResolution,
    openRecord?: EmployeeAttendanceRecord
  ) => {
    setPunchModal({ mode, employee, resolvedSchedule, openRecord });
    setPunchNotes('');
    setPunchError(null);
  };

  const handleConfirmPunch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!punchModal) return;
    setPunchError(null);
    setSavingPunch(true);
    try {
      if (punchModal.mode === 'checkin') {
        await recordEmployeeCheckIn({
          hotelId: hotel.id,
          ownerUid,
          employee: punchModal.employee,
          notes: punchNotes,
          scheduleOverride: {
            shiftType: punchModal.resolvedSchedule.shiftType,
            shiftStart: punchModal.resolvedSchedule.shiftStart,
            shiftEnd: punchModal.resolvedSchedule.shiftEnd,
            isScheduledWorkDay: punchModal.resolvedSchedule.isScheduledWorkDay,
          },
        });
      } else if (punchModal.openRecord) {
        const checkInDaySchedule = resolveEffectiveEmployeeShiftForDate(
          punchModal.employee,
          punchModal.openRecord.dateKey,
          [],
          hotelDefaultShifts
        );
        await recordEmployeeCheckOut({
          hotelId: hotel.id,
          record: punchModal.openRecord,
          notes: punchNotes,
          isScheduledWorkDay: checkInDaySchedule.isScheduledWorkDay,
        });
      }
      setPunchModal(null);
      setPunchNotes('');
    } catch (err) {
      setPunchError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingPunch(false);
    }
  };

  const openLeaveModal = () => {
    setLeaveEmpId(requestableEmployees[0]?.id ?? '');
    setLeaveType('annual');
    setLeaveStartDate(todayKey);
    setLeaveEndDate(todayKey);
    setLeaveNotes('');
    setLeaveSubmitError(null);
    setLeaveModalOpen(true);
  };

  const mapLeaveErrorCode = (err: unknown): string => {
    if (!(err instanceof Error)) return String(err);
    switch (err.message) {
      case 'INSUFFICIENT_LEAVE_BALANCE':
        return `${t.leaveErrInsufficientBalance} — ${t.leaveErrInsufficientDetail}`;
      case 'OVERLAPPING_ANNUAL_LEAVE':
        return t.leaveErrOverlapping;
      case 'INVALID_LEAVE_RANGE':
      case 'INVALID_LEAVE_DATES':
        return t.leaveErrInvalidRange;
      case 'NO_WORKDAYS_IN_RANGE':
        return t.leaveErrNoWorkdays;
      case 'TOO_MANY_LEAVE_WORKDAYS':
        return t.leaveErrTooManyDays;
      default:
        return err.message;
    }
  };

  const handleSubmitEmployeeLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leaveModalEmployee) return;
    if (leaveModalValidationError) {
      setLeaveSubmitError(leaveModalValidationError);
      return;
    }
    setLeaveSubmitError(null);
    setSubmittingLeave(true);
    try {
      await submitLeaveRequest({
        hotelId: hotel.id,
        ownerUid,
        employee: leaveModalEmployee,
        leaveType,
        startDate: leaveStartDate,
        endDate: leaveEndDate,
        notes: leaveNotes,
        weekSchedules,
        weeklyShiftSchedules: [],
        defaultShifts: hotelDefaultShifts,
      });
      setLeaveModalOpen(false);
      setLeaveNotes('');
      setLeaveSuccessMsg(t.leaveSuccessPending);
      window.setTimeout(() => setLeaveSuccessMsg(null), 5000);
    } catch (err) {
      setLeaveSubmitError(mapLeaveErrorCode(err));
    } finally {
      setSubmittingLeave(false);
    }
  };

  const statusColorClass = (status: AttendanceStatus) => {
    if (status === 'present') return 'text-[#2E6B47]';
    if (status === 'absent') return 'text-[#9E3B33]';
    return 'text-[#8C5338]';
  };

  return (
    <section
      id="employee-checkin-portal"
      className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-6"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-[#2C2C2C]/10 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-[#8C5338]" aria-hidden="true" />
            <h2 className="text-lg font-bold text-[#2C2C2C] sm:text-xl">
              {t.attCheckinPortalTitle}
            </h2>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[#685F58] sm:text-sm">
            {t.attCheckinPortalDesc}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
          <div className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#2C2C2C]/10 bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#2C2C2C]">
            <CalendarCheck2 className="h-4 w-4 text-[#8C5338]" aria-hidden="true" />
            <span>{t.attWorkDaysFull[todayDayOfWeek]}</span>
            <span aria-hidden="true">·</span>
            <span className="ltr-field tabular-nums font-mono">{todayKey}</span>
          </div>

          <button
            type="button"
            disabled={requestableEmployees.length === 0}
            onClick={openLeaveModal}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#2C2C2C] px-3.5 py-2 text-xs font-bold text-[#FAF7F2] transition-opacity hover:bg-[#2C2C2C]/90 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
          >
            <CalendarPlus className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
            <span>{t.leaveRequestBtn}</span>
          </button>
        </div>
      </div>

      {leaveSuccessMsg && (
        <div
          role="status"
          className="mt-4 flex items-center gap-2 rounded-2xl border border-[#2E6B47]/30 bg-[#2E6B47]/10 px-4 py-3 text-xs font-semibold text-[#2E6B47]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{leaveSuccessMsg}</span>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2 rounded-2xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-4 py-3 text-xs font-medium text-[#9E3B33]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{loadError}</span>
        </div>
      )}

      {/* Scheduled Employees List */}
      <div className="mt-5">
        {scheduledTodayEntries.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#2C2C2C]/20 bg-[#FFFFFF] px-5 py-10 text-center">
            <Users className="mx-auto h-9 w-9 text-[#8C5338]/70" aria-hidden="true" />
            <h3 className="mt-3 text-base font-bold text-[#2C2C2C]">
              {activeEmployees.length === 0
                ? t.attEmpEmptyTitle
                : t.attScheduledTodayEmpty}
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#685F58] sm:text-sm">
              {t.attScheduledTodayHint}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {scheduledTodayEntries.map(
              ({ employee: emp, resolved, todayRec, openRec }) => {
                const canCheckIn = !todayRec && !openRec;
                const canCheckOut = Boolean(openRec);

                return (
                  <article
                    key={emp.id}
                    className="flex flex-col justify-between gap-4 rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4"
                  >
                    <div>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="text-base font-bold text-[#2C2C2C]">
                            {emp.fullName}
                          </h3>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#685F58]">
                            <span className="font-semibold text-[#8C5338]">
                              {t.attDepartments[emp.department]}
                            </span>
                            {emp.jobTitle && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{emp.jobTitle}</span>
                              </>
                            )}
                          </div>
                        </div>

                        {todayRec ? (
                          <span
                            className={`text-xs font-bold ${statusColorClass(todayRec.status)}`}
                          >
                            {todayRec.status === 'leave' && todayRec.leaveType === 'annual'
                              ? t.leaveAnnualBadge
                              : todayRec.status === 'leave' && todayRec.leaveType === 'sick'
                                ? t.leaveSickBadge
                                : t.attStatuses[todayRec.status]}
                          </span>
                        ) : openRec ? (
                          <span className="text-xs font-bold text-[#2E6B47]">
                            {t.attStatuses.present}
                          </span>
                        ) : (
                          <span className="text-xs text-[#685F58]">
                            {t.attTodayNotRecorded}
                          </span>
                        )}
                      </div>

                      {!resolved.isScheduledWorkDay && (
                        <div className="mt-2 inline-block rounded-lg border border-[#C58B6D]/30 bg-[#E8A588]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#8C5338]">
                          {t.attScheduledOffDayNotice}
                        </div>
                      )}

                      {openRec && !todayRec && (
                        <div className="mt-2.5 rounded-xl bg-[#F4EFEA] px-3 py-2 text-xs text-[#2C2C2C]">
                          <span className="font-medium text-[#685F58]">
                            {t.attTodayCheckedInAt}:{' '}
                          </span>
                          <span className="ltr-field tabular-nums font-bold">
                            {openRec.dateKey} {openRec.checkInTime}
                          </span>
                        </div>
                      )}

                      {todayRec && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-[#F4EFEA] px-3 py-2 text-xs text-[#2C2C2C]">
                          {todayRec.checkInTime && (
                            <span>
                              <span className="text-[#685F58]">{t.attColCheckIn}: </span>
                              <strong className="ltr-field tabular-nums">
                                {todayRec.checkInTime}
                              </strong>
                            </span>
                          )}
                          {todayRec.checkOutTime && (
                            <span>
                              <span className="text-[#685F58]">{t.attColCheckOut}: </span>
                              <strong className="ltr-field tabular-nums">
                                {todayRec.checkOutTime}
                              </strong>
                            </span>
                          )}
                          {todayRec.workedMinutes > 0 && (
                            <span>
                              <span className="text-[#685F58]">{t.attColWorked}: </span>
                              <strong className="tabular-nums text-[#2E6B47]">
                                {dur(todayRec.workedMinutes)}
                              </strong>
                            </span>
                          )}
                          {todayRec.lateMinutes > 0 && (
                            <span className="tabular-nums font-semibold text-[#8C5338]">
                              {t.attColLate}: {dur(todayRec.lateMinutes)}
                            </span>
                          )}
                          {todayRec.overtimeMinutes > 0 && (
                            <span className="tabular-nums font-semibold text-[#2E6B47]">
                              {t.attColOvertime}: {dur(todayRec.overtimeMinutes)}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={!canCheckIn}
                        onClick={() => openPunchModal('checkin', emp, resolved)}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#2E6B47] px-3 py-2 text-xs font-bold text-[#FFFFFF] transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <LogIn className="h-4 w-4" aria-hidden="true" />
                        <span>{t.attCheckInBtn}</span>
                      </button>

                      <button
                        type="button"
                        disabled={!canCheckOut}
                        onClick={() =>
                          openPunchModal('checkout', emp, resolved, openRec)
                        }
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#8C5338] px-3 py-2 text-xs font-bold text-[#FAF7F2] transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                        <span>{t.attCheckOutBtn}</span>
                      </button>
                    </div>
                  </article>
                );
              }
            )}
          </div>
        )}
      </div>

      {/* Signed Check-In / Check-Out Modal */}
      {punchModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C2C2C]/55 p-4 backdrop-blur-xs"
        >
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#2C2C2C]/15 bg-[#FAF7F2] p-5 shadow-xl sm:p-6">
            <div className="flex items-start justify-between gap-3 border-b border-[#2C2C2C]/10 pb-3">
              <div>
                <h3 className="text-base font-bold text-[#2C2C2C] sm:text-lg">
                  {punchModal.mode === 'checkin'
                    ? t.attCheckInModalTitle
                    : t.attCheckOutModalTitle}
                </h3>
                <p className="mt-0.5 text-xs text-[#685F58]">
                  {punchModal.employee.fullName} ·{' '}
                  {t.attDepartments[punchModal.employee.department]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPunchModal(null)}
                aria-label={t.attCloseBtn}
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] text-[#685F58] hover:text-[#2C2C2C]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleConfirmPunch} className="mt-4 space-y-4">
              <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-3.5 text-xs">
                <div className="text-[#685F58]">{t.attCurrentDateTimeLabel}</div>
                <div className="ltr-field tabular-nums mt-0.5 text-sm font-bold text-[#2C2C2C]">
                  {nowClock.toLocaleDateString(
                    lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB'
                  )}{' '}
                  ·{' '}
                  {nowClock.toLocaleTimeString(
                    lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB',
                    {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    }
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#2C2C2C]">
                  {t.attNotesLabel}
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={punchNotes}
                  onChange={(e) => setPunchNotes(e.target.value)}
                  placeholder={t.attNotesPlaceholder}
                  className="w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#2C2C2C] placeholder:text-[#685F58]/60 focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                />
              </div>

              {punchError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3 py-2 text-xs font-medium text-[#9E3B33]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{punchError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPunchModal(null)}
                  className="min-h-[46px] rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#2C2C2C]"
                >
                  {t.attEmpCancelBtn}
                </button>
                <button
                  type="submit"
                  disabled={savingPunch}
                  className={`inline-flex min-h-[46px] items-center gap-2 rounded-xl px-5 py-2 text-xs font-bold text-[#FFFFFF] disabled:opacity-60 ${
                    punchModal.mode === 'checkin' ? 'bg-[#2E6B47]' : 'bg-[#8C5338]'
                  }`}
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {savingPunch
                      ? t.attSavingAttendanceBtn
                      : punchModal.mode === 'checkin'
                        ? t.attConfirmCheckInBtn
                        : t.attConfirmCheckOutBtn}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Employee Leave Request Submission Modal (Annual or Sick) */}
      {leaveModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C2C2C]/55 p-4 backdrop-blur-xs"
        >
          <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#2C2C2C]/15 bg-[#FAF7F2] p-5 shadow-xl sm:p-6">
            <div className="flex items-center justify-between gap-2 border-b border-[#2C2C2C]/10 pb-3">
              <h3 className="text-base font-bold text-[#2C2C2C]">
                {t.leaveModalTitle}
              </h3>
              <button
                type="button"
                onClick={() => setLeaveModalOpen(false)}
                aria-label={t.attCloseBtn}
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] text-[#685F58]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSubmitEmployeeLeave} className="mt-4 space-y-4">
              {/* Leave Category Selector (Annual vs Sick) */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#2C2C2C]">
                  {t.leaveTypeLabel}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['annual', 'sick'] as const).map((typeOption) => {
                    const active = leaveType === typeOption;
                    return (
                      <button
                        key={typeOption}
                        type="button"
                        onClick={() => {
                          setLeaveType(typeOption);
                          setLeaveSubmitError(null);
                        }}
                        className={`min-h-[44px] rounded-xl border text-xs font-bold transition-colors ${
                          active
                            ? 'border-[#2C2C2C] bg-[#2C2C2C] text-[#FAF7F2]'
                            : 'border-[#2C2C2C]/15 bg-[#FFFFFF] text-[#2C2C2C] hover:bg-[#E8A588]/20'
                        }`}
                      >
                        {typeOption === 'annual' ? t.leaveTypeAnnual : t.leaveTypeSick}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Employee Selector */}
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#2C2C2C]">
                  {t.attSpecialEmployeeLabel}
                </label>
                <select
                  value={leaveEmpId}
                  onChange={(e) => {
                    setLeaveEmpId(e.target.value);
                    setLeaveSubmitError(null);
                  }}
                  className="w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                >
                  {requestableEmployees.map((emp) => {
                    const rem = calculateRemainingLeaveBalance(
                      emp.annualLeaveEntitlement,
                      emp.annualLeaveUsed
                    );
                    return (
                      <option key={emp.id} value={emp.id}>
                        {leaveType === 'annual'
                          ? `${emp.fullName} (${rem} ${t.attUnitDay})`
                          : emp.fullName}
                      </option>
                    );
                  })}
                </select>
                {leaveModalEmployee &&
                  (leaveType === 'annual' ? (
                    <p className="mt-1.5 text-xs text-[#685F58]">
                      {t.leaveEmployeeBalanceHint}:{' '}
                      <strong
                        className={`tabular-nums ${
                          leaveModalRemaining === 0 ? 'text-[#9E3B33]' : 'text-[#2E6B47]'
                        }`}
                      >
                        {leaveModalRemaining} / {leaveModalEmployee.annualLeaveEntitlement}{' '}
                        {t.attUnitDay} ({leaveModalEmployee.annualLeaveYear})
                      </strong>
                    </p>
                  ) : (
                    <p className="mt-1.5 text-xs font-medium text-[#2E6B47]">
                      {t.leaveSickNoDeductionHint}
                    </p>
                  ))}
              </div>

              {/* Date Range */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#2C2C2C]">
                    {t.leaveStartDateLabel}
                  </label>
                  <input
                    type="date"
                    required
                    value={leaveStartDate}
                    onChange={(e) => {
                      setLeaveStartDate(e.target.value);
                      setLeaveSubmitError(null);
                    }}
                    className="w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#2C2C2C] ltr-field tabular-nums focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#2C2C2C]">
                    {t.leaveEndDateLabel}
                  </label>
                  <input
                    type="date"
                    required
                    min={leaveStartDate}
                    value={leaveEndDate}
                    onChange={(e) => {
                      setLeaveEndDate(e.target.value);
                      setLeaveSubmitError(null);
                    }}
                    className="w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#2C2C2C] ltr-field tabular-nums focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                  />
                </div>
              </div>

              {/* Calculation Preview */}
              {leaveModalEmployee && (
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] px-4 py-3 text-xs">
                  <span className="font-semibold text-[#685F58]">
                    {leaveType === 'sick'
                      ? t.leaveSickCalculatedLabel
                      : t.leaveCalculatedDaysLabel}
                  </span>
                  <span
                    className={`tabular-nums text-lg font-bold ${
                      leaveType === 'annual' &&
                      leaveModalCalculation.workDateKeys.length > leaveModalRemaining
                        ? 'text-[#9E3B33]'
                        : 'text-[#2E6B47]'
                    }`}
                  >
                    {leaveModalCalculation.workDateKeys.length} {t.attUnitDay}
                  </span>
                </div>
              )}

              {/* Notes */}
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#2C2C2C]">
                  {t.attNotesLabel}
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={leaveNotes}
                  onChange={(e) => setLeaveNotes(e.target.value)}
                  placeholder={t.attNotesPlaceholder}
                  className="w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#2C2C2C] placeholder:text-[#685F58]/60 focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                />
              </div>

              {(leaveModalValidationError || leaveSubmitError) && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3.5 py-2.5 text-xs font-bold text-[#9E3B33]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{leaveSubmitError || leaveModalValidationError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setLeaveModalOpen(false)}
                  className="min-h-[44px] rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#2C2C2C]"
                >
                  {t.attEmpCancelBtn}
                </button>
                <button
                  type="submit"
                  disabled={
                    submittingLeave ||
                    !leaveModalEmployee ||
                    Boolean(leaveModalValidationError)
                  }
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#2C2C2C] px-5 py-2 text-xs font-bold text-[#FAF7F2] hover:bg-[#2C2C2C]/90 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Check className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
                  <span>
                    {submittingLeave
                      ? t.leaveSubmittingPendingBtn
                      : t.leaveSubmitPendingBtn}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
