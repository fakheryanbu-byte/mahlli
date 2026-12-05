import { useMemo, useState, type ReactNode } from 'react';
import {
  AlertCircle,
  Building2,
  CalendarCheck2,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  Printer,
  RotateCcw,
  Settings,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { TranslationKeys } from '../i18n/ar';
import {
  approvePendingLeaveRequest,
  cancelApprovedAnnualLeaveRequest,
  createHotelEmployee,
  deleteAttendanceRecord,
  deleteHotelEmployee,
  recordSpecialAttendanceStatus,
  rejectPendingLeaveRequest,
  updateHotelEmployee,
} from '../services/attendance';
import { clearHotelCheckinSessions } from '../services/checkinSessions';
import type {
  AttendanceFilterPeriod,
  AttendanceStatus,
  EmployeeAttendanceRecord,
  EmployeeDepartment,
  EmployeeLeaveRequestRecord,
  EmployeeShiftReportRecord,
  EmployeeWeekScheduleRecord,
  HotelEmployeeRecord,
  HotelWithPrivate,
  Language,
  LeaveRequestStatus,
} from '../types/guest';
import {
  buildMonthlyEmployeeSummaries,
  buildWorkDaysFromOffDay,
  calculateRemainingLeaveBalance,
  computeEffectiveDailyAttendanceSummary,
  computeFilteredAttendanceTotals,
  DEFAULT_ANNUAL_LEAVE_ENTITLEMENT,
  DEFAULT_ANNUAL_LEAVE_YEAR,
  formatMinutesDuration,
  getEffectiveEmployeeStartDate,
  isDateKeyInPeriod,
  isValidDateKey,
  normalizeShiftPeriodSettings,
  toLocalDateKey,
  toLocalMonthKey,
} from '../utils/attendanceRules';
import {
  exportLeaveBalancesToExcel,
  exportLeaveBalancesToPdf,
  exportMonthlyAttendanceToExcel,
  exportMonthlyAttendanceToPdf,
} from '../utils/attendanceExport';
import { DEFAULT_SAUDI_DIAL_CODE, normalizeHotelPhoneToWhatsApp } from '../utils/documentRules';
import {
  buildHotelNameMap,
  buildHotelPhoneMap,
  resolveTargetHotelId,
} from '../utils/multiHotelHr';
import { PhoneNumberInput } from './PhoneNumberInput';
import { ShiftReportsHistorySection } from './ShiftReportsHistorySection';

export type ManagementSubTab =
  | 'register'
  | 'employees'
  | 'records'
  | 'leaves'
  | 'reports';

interface HotelManagementHubProps {
  hotel: HotelWithPrivate;
  ownerHotels?: HotelWithPrivate[];
  hrHotelScope?: 'all' | 'single';
  onChangeHrHotelScope?: (scope: 'all' | 'single') => void;
  onSelectHotelId?: (hotelId: string) => void;
  ownerUid: string;
  employees: HotelEmployeeRecord[];
  attendanceRecords: EmployeeAttendanceRecord[];
  weekSchedules: EmployeeWeekScheduleRecord[];
  leaveRequests: EmployeeLeaveRequestRecord[];
  shiftReports: EmployeeShiftReportRecord[];
  loadError: string | null;
  subTab: ManagementSubTab;
  onSelectSubTab: (next: ManagementSubTab) => void;
  registerFormSlot: ReactNode;
  guestSessionsCount: number;
  deletableSessionsCount?: number;
  retainedSessionsCount?: number;
  deletableLoyaltyCardsCount?: number;
  retainedLoyaltyCardsCount?: number;
  onGuestDataCleared?: () => void;
  managementEmail?: string;
  onLockManagement?: () => void;
  lang: Language;
  t: TranslationKeys;
}

interface EmployeeFormState {
  hotelId: string;
  fullName: string;
  nationalId: string;
  birthDate: string;
  mobileNumber: string;
  jobTitle: string;
  isActive: boolean;
}

const INITIAL_EMPLOYEE_FORM: EmployeeFormState = {
  hotelId: '',
  fullName: '',
  nationalId: '',
  birthDate: '',
  mobileNumber: DEFAULT_SAUDI_DIAL_CODE,
  jobTitle: '',
  isActive: true,
};

const DEPARTMENTS: EmployeeDepartment[] = [
  'reception',
  'housekeeping',
  'security',
  'maintenance',
  'management',
  'other',
];

export function HotelManagementHub({
  hotel,
  ownerHotels,
  hrHotelScope = 'single',
  onChangeHrHotelScope,
  onSelectHotelId,
  ownerUid,
  employees,
  attendanceRecords,
  weekSchedules,
  leaveRequests,
  shiftReports,
  loadError,
  subTab,
  onSelectSubTab,
  registerFormSlot,
  guestSessionsCount,
  deletableSessionsCount,
  retainedSessionsCount = 0,
  deletableLoyaltyCardsCount = 0,
  retainedLoyaltyCardsCount = 0,
  onGuestDataCleared,
  managementEmail,
  onLockManagement,
  lang,
  t,
}: HotelManagementHubProps) {
  const effectiveDeletableSessionsCount =
    typeof deletableSessionsCount === 'number'
      ? deletableSessionsCount
      : guestSessionsCount;
  const [localError, setLocalError] = useState<string | null>(null);
  const [confirmClearGuests, setConfirmClearGuests] = useState(false);
  const [clearingGuests, setClearingGuests] = useState(false);
  const [clearGuestsFeedback, setClearGuestsFeedback] = useState<{
    type: 'success' | 'protected' | 'empty';
    deletedCount?: number;
    retainedSessionsCount?: number;
    retainedCardsCount?: number;
  } | null>(null);
  const todayKey = useMemo(() => toLocalDateKey(new Date()), []);
  const currentMonthKey = useMemo(() => toLocalMonthKey(new Date()), []);
  const isApproved = hotel.status === 'approved';
  const allOwnerHotels = useMemo(
    () => (ownerHotels && ownerHotels.length > 0 ? ownerHotels : [hotel]),
    [ownerHotels, hotel]
  );
  const approvedHotels = useMemo(
    () => allOwnerHotels.filter((h) => h.status === 'approved'),
    [allOwnerHotels]
  );
  const isAllHotelsScope = hrHotelScope === 'all' && approvedHotels.length > 1;
  const hasOperationalHrScope = isAllHotelsScope
    ? approvedHotels.length > 0
    : isApproved;
  const hotelNameById = useMemo(
    () => buildHotelNameMap(allOwnerHotels),
    [allOwnerHotels]
  );
  const hotelPhoneById = useMemo(
    () => buildHotelPhoneMap(allOwnerHotels),
    [allOwnerHotels]
  );
  const employeeHotelIdById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const emp of employees) {
      map[emp.id] = emp.hotelId;
    }
    return map;
  }, [employees]);
  const effectiveReportHotelName = isAllHotelsScope
    ? `${t.mgmtHrScopeAllHotels} (${approvedHotels.length})`
    : hotel.name;
  const formatEmpOptionLabel = (emp: HotelEmployeeRecord) => {
    if (!isAllHotelsScope) return emp.fullName;
    const branch = hotelNameById[emp.hotelId];
    return branch ? `${emp.fullName} — ${branch}` : emp.fullName;
  };

  // Employee CRUD state
  const [isEmployeeFormOpen, setIsEmployeeFormOpen] = useState(false);
  const [editingEmployeeId, setEditingEmployeeId] = useState<string | null>(null);
  const [employeeForm, setEmployeeForm] = useState<EmployeeFormState>(INITIAL_EMPLOYEE_FORM);
  const [employeeFormError, setEmployeeFormError] = useState<string | null>(null);
  const [savingEmployee, setSavingEmployee] = useState(false);
  const [confirmDeleteEmpId, setConfirmDeleteEmpId] = useState<string | null>(null);
  const [deletingEmpId, setDeletingEmpId] = useState<string | null>(null);

  const hotelDefaultShifts = useMemo(
    () => normalizeShiftPeriodSettings(hotel.shiftSettings),
    [hotel.shiftSettings]
  );

  // Special Status Modal state
  const [specialModalOpen, setSpecialModalOpen] = useState(false);
  const [specialEmployeeId, setSpecialEmployeeId] = useState('');
  const [specialDateKey, setSpecialDateKey] = useState(todayKey);
  const [specialStatus, setSpecialStatus] =
    useState<Exclude<AttendanceStatus, 'present'>>('absent');
  const [specialNotes, setSpecialNotes] = useState('');
  const [specialError, setSpecialError] = useState<string | null>(null);
  const [savingSpecial, setSavingSpecial] = useState(false);

  // Attendance Records Filter state
  const [filterEmployeeId, setFilterEmployeeId] = useState<string>('all');
  const [filterDepartment, setFilterDepartment] = useState<'all' | EmployeeDepartment>('all');
  const [filterPeriod, setFilterPeriod] = useState<AttendanceFilterPeriod>('day');
  const [filterDateKey, setFilterDateKey] = useState<string>(todayKey);
  const [filterMonthKey, setFilterMonthKey] = useState<string>(currentMonthKey);
  const [filterStatus, setFilterStatus] = useState<'all' | AttendanceStatus>('all');
  const [confirmDeleteRecordId, setConfirmDeleteRecordId] = useState<string | null>(null);

  // Monthly Report state
  const [reportMonthKey, setReportMonthKey] = useState<string>(currentMonthKey);
  const [reportEmployeeId, setReportEmployeeId] = useState<string>('all');
  const [exportingPdf, setExportingPdf] = useState(false);

  // Leave Review & Balances state
  const [leaveFilterEmployeeId, setLeaveFilterEmployeeId] = useState<string>('all');
  const [leaveFilterStatus, setLeaveFilterStatus] = useState<
    'all' | LeaveRequestStatus
  >('all');
  const [approvingLeaveId, setApprovingLeaveId] = useState<string | null>(null);
  const [rejectingLeaveId, setRejectingLeaveId] = useState<string | null>(null);
  const [confirmCancelLeaveId, setConfirmCancelLeaveId] = useState<string | null>(null);
  const [cancellingLeaveId, setCancellingLeaveId] = useState<string | null>(null);
  const [leaveSuccessMsg, setLeaveSuccessMsg] = useState<string | null>(null);
  const [exportingLeavePdf, setExportingLeavePdf] = useState(false);

  const dur = (minutes: number) =>
    formatMinutesDuration(minutes, t.attUnitHourShort, t.attUnitMinShort);

  const formatTimeDisplay = (hhmm: string | null) => hhmm || '—';

  const dailySummary = useMemo(
    () =>
      computeEffectiveDailyAttendanceSummary(
        employees,
        attendanceRecords,
        todayKey,
        [],
        hotelDefaultShifts
      ),
    [employees, attendanceRecords, todayKey, hotelDefaultShifts]
  );

  // Filtered Attendance Log records (supports employee, department, day/week/month, status)
  const filteredLogRecords = useMemo(() => {
    return attendanceRecords.filter((rec) => {
      if (filterEmployeeId !== 'all' && rec.employeeId !== filterEmployeeId) {
        return false;
      }
      if (filterDepartment !== 'all' && rec.department !== filterDepartment) {
        return false;
      }
      if (filterStatus !== 'all' && rec.status !== filterStatus) {
        return false;
      }
      return isDateKeyInPeriod(rec.dateKey, filterPeriod, filterDateKey, filterMonthKey);
    });
  }, [
    attendanceRecords,
    filterEmployeeId,
    filterDepartment,
    filterStatus,
    filterPeriod,
    filterDateKey,
    filterMonthKey,
  ]);

  const filteredTotals = useMemo(
    () => computeFilteredAttendanceTotals(filteredLogRecords),
    [filteredLogRecords]
  );

  // Monthly Report summaries (respecting department filter if needed or employee selector)
  const monthlySummaries = useMemo(() => {
    const all = buildMonthlyEmployeeSummaries(employees, attendanceRecords, reportMonthKey);
    return all.filter((item) => {
      if (reportEmployeeId !== 'all' && item.employeeId !== reportEmployeeId) {
        return false;
      }
      if (filterDepartment !== 'all' && item.department !== filterDepartment) {
        return false;
      }
      return true;
    });
  }, [employees, attendanceRecords, reportMonthKey, reportEmployeeId, filterDepartment]);

  const monthlyTotals = useMemo(() => {
    return monthlySummaries.reduce(
      (acc, row) => ({
        presentDays: acc.presentDays + row.presentDays,
        absentDays: acc.absentDays + row.absentDays,
        leavePermDays: acc.leavePermDays + row.leaveDays + row.permissionDays,
        totalWorkedMinutes: acc.totalWorkedMinutes + row.totalWorkedMinutes,
        totalLateMinutes: acc.totalLateMinutes + row.totalLateMinutes,
        totalEarlyLeaveMinutes: acc.totalEarlyLeaveMinutes + row.totalEarlyLeaveMinutes,
        totalOvertimeMinutes: acc.totalOvertimeMinutes + row.totalOvertimeMinutes,
      }),
      {
        presentDays: 0,
        absentDays: 0,
        leavePermDays: 0,
        totalWorkedMinutes: 0,
        totalLateMinutes: 0,
        totalEarlyLeaveMinutes: 0,
        totalOvertimeMinutes: 0,
      }
    );
  }, [monthlySummaries]);

  // Leave balance totals & filtered requests list
  const leaveBalanceTotals = useMemo(() => {
    return employees.reduce(
      (acc, emp) => {
        const remaining = calculateRemainingLeaveBalance(
          emp.annualLeaveEntitlement,
          emp.annualLeaveUsed
        );
        return {
          entitled: acc.entitled + emp.annualLeaveEntitlement,
          used: acc.used + emp.annualLeaveUsed,
          remaining: acc.remaining + remaining,
        };
      },
      { entitled: 0, used: 0, remaining: 0 }
    );
  }, [employees]);

  const pendingLeaveCount = useMemo(
    () => leaveRequests.filter((req) => req.status === 'pending').length,
    [leaveRequests]
  );

  const filteredLeaveRequests = useMemo(() => {
    return leaveRequests
      .filter((req) => {
        if (leaveFilterEmployeeId !== 'all' && req.employeeId !== leaveFilterEmployeeId) {
          return false;
        }
        if (leaveFilterStatus !== 'all' && req.status !== leaveFilterStatus) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.status === 'pending' && b.status !== 'pending') return -1;
        if (a.status !== 'pending' && b.status === 'pending') return 1;
        const bTime = b.createdAt?.getTime() ?? 0;
        const aTime = a.createdAt?.getTime() ?? 0;
        if (bTime !== aTime) return bTime - aTime;
        return b.startDate.localeCompare(a.startDate);
      });
  }, [leaveRequests, leaveFilterEmployeeId, leaveFilterStatus]);

  const openAddEmployeeForm = () => {
    const defaultHotelId = isApproved
      ? hotel.id
      : (approvedHotels[0]?.id ?? hotel.id);
    setEditingEmployeeId(null);
    setEmployeeForm({ ...INITIAL_EMPLOYEE_FORM, hotelId: defaultHotelId });
    setEmployeeFormError(null);
    setIsEmployeeFormOpen(true);
  };

  const openEditEmployeeForm = (emp: HotelEmployeeRecord) => {
    setEditingEmployeeId(emp.id);
    setEmployeeForm({
      hotelId: resolveTargetHotelId(emp.hotelId, hotel.id),
      fullName: emp.fullName,
      nationalId: emp.nationalId,
      birthDate: emp.birthDate ?? '',
      mobileNumber: emp.mobileNumber ? `+${emp.mobileNumber}` : DEFAULT_SAUDI_DIAL_CODE,
      jobTitle: emp.jobTitle,
      isActive: emp.isActive,
    });
    setEmployeeFormError(null);
    setIsEmployeeFormOpen(true);
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmployeeFormError(null);

    const cleanName = employeeForm.fullName.trim();
    const cleanId = employeeForm.nationalId.trim();
    const cleanBirthDate = employeeForm.birthDate.trim();
    const normalizedPhone = normalizeHotelPhoneToWhatsApp(employeeForm.mobileNumber);

    if (!cleanName) {
      setEmployeeFormError(t.attEmpErrName);
      return;
    }
    if (cleanId.length < 4) {
      setEmployeeFormError(t.attEmpErrNationalId);
      return;
    }
    if (normalizedPhone.length < 7) {
      setEmployeeFormError(t.attEmpErrMobile);
      return;
    }
    if (cleanBirthDate && !isValidDateKey(cleanBirthDate)) {
      setEmployeeFormError(t.attEmpBirthDateErr);
      return;
    }

    const editingEmp = editingEmployeeId
      ? employees.find((item) => item.id === editingEmployeeId)
      : undefined;
    const targetHotelId = editingEmp
      ? resolveTargetHotelId(editingEmp.hotelId, hotel.id)
      : resolveTargetHotelId(
          employeeForm.hotelId,
          isApproved ? hotel.id : (approvedHotels[0]?.id ?? hotel.id)
        );

    setSavingEmployee(true);
    try {
      const payload = {
        hotelId: targetHotelId,
        ownerUid,
        fullName: cleanName,
        nationalId: cleanId,
        mobileNumber: normalizedPhone,
        department: editingEmp?.department ?? ('other' as const),
        jobTitle: employeeForm.jobTitle.trim(),
        startDate: editingEmp
          ? getEffectiveEmployeeStartDate(editingEmp) || todayKey
          : todayKey,
        birthDate: cleanBirthDate,
        shiftType: editingEmp?.shiftType ?? ('morning' as const),
        shiftStart: editingEmp?.shiftStart ?? hotelDefaultShifts.morning.start,
        shiftEnd: editingEmp?.shiftEnd ?? hotelDefaultShifts.morning.end,
        workDays:
          editingEmp?.workDays && editingEmp.workDays.length > 0
            ? editingEmp.workDays
            : buildWorkDaysFromOffDay(5),
        annualLeaveEntitlement:
          editingEmp?.annualLeaveEntitlement ?? DEFAULT_ANNUAL_LEAVE_ENTITLEMENT,
        annualLeaveYear: editingEmp?.annualLeaveYear ?? DEFAULT_ANNUAL_LEAVE_YEAR,
        isActive: employeeForm.isActive,
      };
      if (editingEmployeeId) {
        await updateHotelEmployee(editingEmployeeId, payload);
      } else {
        await createHotelEmployee(payload);
      }
      setIsEmployeeFormOpen(false);
      setEditingEmployeeId(null);
      setEmployeeForm({ ...INITIAL_EMPLOYEE_FORM });
    } catch (err) {
      if (err instanceof Error && err.message === 'ENTITLEMENT_BELOW_USED') {
        setEmployeeFormError(t.attEmpErrEntitlementBelowUsed);
      } else {
        setEmployeeFormError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setSavingEmployee(false);
    }
  };

  const handleDeleteEmployee = async (employeeId: string) => {
    const targetEmp = employees.find((emp) => emp.id === employeeId);
    const targetHotelId = resolveTargetHotelId(targetEmp?.hotelId, hotel.id);
    setDeletingEmpId(employeeId);
    try {
      await deleteHotelEmployee(targetHotelId, employeeId);
      setConfirmDeleteEmpId(null);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingEmpId(null);
    }
  };

  const openSpecialStatusModal = (preselectedEmployeeId?: string) => {
    const fallbackId = employees[0]?.id ?? '';
    setSpecialEmployeeId(preselectedEmployeeId || fallbackId);
    setSpecialDateKey(todayKey);
    setSpecialStatus('absent');
    setSpecialNotes('');
    setSpecialError(null);
    setSpecialModalOpen(true);
  };

  const handleSaveSpecialStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmp = employees.find((emp) => emp.id === specialEmployeeId);
    if (!targetEmp) {
      setSpecialError(t.attEmpErrName);
      return;
    }
    const targetHotelId = resolveTargetHotelId(targetEmp.hotelId, hotel.id);
    setSpecialError(null);
    setSavingSpecial(true);
    try {
      await recordSpecialAttendanceStatus({
        hotelId: targetHotelId,
        ownerUid,
        employee: targetEmp,
        dateKey: specialDateKey,
        status: specialStatus,
        notes: specialNotes,
      });
      setSpecialModalOpen(false);
    } catch (err) {
      setSpecialError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingSpecial(false);
    }
  };

  const handleDeleteAttendance = async (recordId: string) => {
    const targetRec = attendanceRecords.find((r) => r.id === recordId);
    const targetHotelId = resolveTargetHotelId(targetRec?.hotelId, hotel.id);
    try {
      await deleteAttendanceRecord(targetHotelId, recordId);
      setConfirmDeleteRecordId(null);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportExcel = async () => {
    try {
      await exportMonthlyAttendanceToExcel({
        hotelName: effectiveReportHotelName,
        monthKey: reportMonthKey,
        summaries: monthlySummaries,
        lang,
        t,
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportMonthlyAttendanceToPdf({
        hotelName: effectiveReportHotelName,
        monthKey: reportMonthKey,
        summaries: monthlySummaries,
        lang,
        t,
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingPdf(false);
    }
  };

  // Leave Review handlers (Approve / Reject / Cancel)
  const mapLeaveErrorCode = (err: unknown): string => {
    if (!(err instanceof Error)) return String(err);
    switch (err.message) {
      case 'INSUFFICIENT_LEAVE_BALANCE':
        return `${t.leaveErrInsufficientBalance} — ${t.leaveErrInsufficientDetail}`;
      case 'OVERLAPPING_ANNUAL_LEAVE':
        return t.leaveErrOverlapping;
      case 'LEAVE_NOT_PENDING':
        return t.leaveErrNotPending;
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

  const handleApproveLeaveRequest = async (requestId: string) => {
    const targetReq = leaveRequests.find((r) => r.id === requestId);
    const targetHotelId = resolveTargetHotelId(targetReq?.hotelId, hotel.id);
    setLocalError(null);
    setLeaveSuccessMsg(null);
    setApprovingLeaveId(requestId);
    try {
      await approvePendingLeaveRequest({
        hotelId: targetHotelId,
        requestId,
        weekSchedules: weekSchedules.filter((ws) => ws.hotelId === targetHotelId),
        weeklyShiftSchedules: [],
      });
      setLeaveSuccessMsg(t.leaveSuccessApproved);
      window.setTimeout(() => setLeaveSuccessMsg(null), 5000);
    } catch (err) {
      setLocalError(mapLeaveErrorCode(err));
    } finally {
      setApprovingLeaveId(null);
    }
  };

  const handleRejectLeaveRequest = async (requestId: string) => {
    const targetReq = leaveRequests.find((r) => r.id === requestId);
    const targetHotelId = resolveTargetHotelId(targetReq?.hotelId, hotel.id);
    setLocalError(null);
    setLeaveSuccessMsg(null);
    setRejectingLeaveId(requestId);
    try {
      await rejectPendingLeaveRequest({
        hotelId: targetHotelId,
        requestId,
      });
      setLeaveSuccessMsg(t.leaveSuccessRejected);
      window.setTimeout(() => setLeaveSuccessMsg(null), 5000);
    } catch (err) {
      setLocalError(mapLeaveErrorCode(err));
    } finally {
      setRejectingLeaveId(null);
    }
  };

  const handleCancelLeaveRequest = async (requestId: string) => {
    const targetReq = leaveRequests.find((r) => r.id === requestId);
    const targetHotelId = resolveTargetHotelId(targetReq?.hotelId, hotel.id);
    setLocalError(null);
    setLeaveSuccessMsg(null);
    setCancellingLeaveId(requestId);
    try {
      await cancelApprovedAnnualLeaveRequest({
        hotelId: targetHotelId,
        requestId,
      });
      setConfirmCancelLeaveId(null);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setCancellingLeaveId(null);
    }
  };

  const handleExportLeaveExcel = async () => {
    try {
      await exportLeaveBalancesToExcel({
        hotelName: effectiveReportHotelName,
        employees,
        leaveRequests: filteredLeaveRequests,
        lang,
        t,
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleExportLeavePdf = async () => {
    setExportingLeavePdf(true);
    try {
      await exportLeaveBalancesToPdf({
        hotelName: effectiveReportHotelName,
        employees,
        leaveRequests: filteredLeaveRequests,
        lang,
        t,
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setExportingLeavePdf(false);
    }
  };

  const statusColorClass = (status: AttendanceStatus) => {
    if (status === 'present') return 'text-[#2E6B47]';
    if (status === 'absent') return 'text-[#9E3B33]';
    return 'text-[#8C5338]';
  };

  const inputClass =
    'min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#2C2C2C] placeholder:text-[#685F58]/60 focus:outline-none focus:ring-2 focus:ring-[#C58B6D]';

  const handleRequestClearGuests = () => {
    setLocalError(null);
    const hasAnyRecords =
      guestSessionsCount > 0 ||
      deletableLoyaltyCardsCount > 0 ||
      retainedLoyaltyCardsCount > 0;
    if (!hasAnyRecords) {
      setConfirmClearGuests(false);
      setClearGuestsFeedback({ type: 'empty' });
      return;
    }
    const hasDeletable =
      effectiveDeletableSessionsCount > 0 || deletableLoyaltyCardsCount > 0;
    if (!hasDeletable) {
      setConfirmClearGuests(false);
      setClearGuestsFeedback({
        type: 'protected',
        retainedSessionsCount,
        retainedCardsCount: retainedLoyaltyCardsCount,
      });
      return;
    }
    setClearGuestsFeedback(null);
    setConfirmClearGuests((prev) => !prev);
  };

  const handleConfirmClearGuests = async () => {
    setLocalError(null);
    setClearingGuests(true);
    try {
      const result = await clearHotelCheckinSessions(hotel.id, ownerUid);
      setConfirmClearGuests(false);
      const totalDeleted =
        result.deletedSessionsCount + result.deletedLoyaltyCardsCount;
      const totalRetained =
        result.retainedSessionsCount + result.retainedLoyaltyCardsCount;
      if (totalDeleted > 0) {
        onGuestDataCleared?.();
        setClearGuestsFeedback({
          type: 'success',
          deletedCount: result.deletedSessionsCount,
          retainedSessionsCount: result.retainedSessionsCount,
          retainedCardsCount: result.retainedLoyaltyCardsCount,
        });
      } else if (totalRetained > 0) {
        setClearGuestsFeedback({
          type: 'protected',
          retainedSessionsCount: result.retainedSessionsCount,
          retainedCardsCount: result.retainedLoyaltyCardsCount,
        });
      } else {
        setClearGuestsFeedback({ type: 'empty' });
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setClearingGuests(false);
    }
  };

  const combinedError = localError || loadError;

  return (
    <section
      id="hotel-management-hub"
      className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-6"
    >
      {/* Hub Header */}
      <div className="border-b border-[#2C2C2C]/10 pb-4 print:hidden">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Settings className="h-5 w-5 text-[#8C5338]" aria-hidden="true" />
              <h2 className="text-lg font-bold text-[#2C2C2C] sm:text-xl">
                {t.mgmtHubTitle}
              </h2>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#685F58] sm:text-sm">
              {t.mgmtHubDesc}
            </p>
          </div>

          {(isApproved || managementEmail || onLockManagement) && (
            <div className="flex flex-wrap items-center gap-2">
              {managementEmail && (
                <span className="rounded-xl border border-[#2C2C2C]/10 bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#685F58]">
                  <span>{t.mgmtAuthSignedInBadge} </span>
                  <span className="ltr-field font-semibold text-[#2C2C2C]">
                    {managementEmail}
                  </span>
                </span>
              )}
              {isApproved && (
                <button
                  type="button"
                  disabled={clearingGuests}
                  onClick={handleRequestClearGuests}
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#9E3B33]/35 bg-[#FFFFFF] px-3.5 py-1.5 text-xs font-bold text-[#9E3B33] transition-colors hover:bg-[#9E3B33]/10 whitespace-nowrap disabled:opacity-60"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {t.mgmtClearGuestsButton}
                    {effectiveDeletableSessionsCount > 0
                      ? ` (${effectiveDeletableSessionsCount})`
                      : ''}
                  </span>
                </button>
              )}
              {onLockManagement && (
                <button
                  type="button"
                  onClick={onLockManagement}
                  className="inline-flex min-h-[38px] items-center justify-center rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3.5 py-1.5 text-xs font-bold text-[#9E3B33] transition-colors hover:bg-[#9E3B33]/15 whitespace-nowrap"
                >
                  {t.mgmtAuthLockButton}
                </button>
              )}
            </div>
          )}
        </div>

        {confirmClearGuests && isApproved && (
          <div
            role="region"
            aria-label={t.mgmtClearGuestsConfirmTitle}
            className="mt-4 rounded-2xl border border-[#9E3B33]/35 bg-[#9E3B33]/5 p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="m-0 text-sm font-bold text-[#9E3B33]">
                  {t.mgmtClearGuestsConfirmTitle}
                </p>
                <p className="m-0 mt-1 text-xs leading-relaxed text-[#2C2C2C]">
                  {t.mgmtClearGuestsConfirmDesc}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-[#685F58]">
                  <span>
                    {t.mgmtClearGuestsCountLabel}{' '}
                    <span className="tabular-nums font-bold text-[#9E3B33]">
                      {effectiveDeletableSessionsCount}
                    </span>
                  </span>
                  {deletableLoyaltyCardsCount > 0 && (
                    <span>
                      {t.mgmtClearGuestsExhaustedCardsLabel}{' '}
                      <span className="tabular-nums font-bold text-[#9E3B33]">
                        {deletableLoyaltyCardsCount}
                      </span>
                    </span>
                  )}
                  {retainedSessionsCount > 0 && (
                    <span className="text-[#2E6B47]">
                      {t.mgmtClearGuestsRetainedCountLabel}{' '}
                      <span className="tabular-nums font-bold">
                        {retainedSessionsCount}
                      </span>
                    </span>
                  )}
                  {retainedLoyaltyCardsCount > 0 && (
                    <span className="text-[#2E6B47]">
                      {t.mgmtClearGuestsRetainedCardsLabel}{' '}
                      <span className="tabular-nums font-bold">
                        {retainedLoyaltyCardsCount}
                      </span>
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={clearingGuests}
                  onClick={() => void handleConfirmClearGuests()}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#9E3B33] px-4 py-2 text-xs font-bold text-[#FAF7F2] transition-colors hover:bg-[#9E3B33]/90 whitespace-nowrap disabled:opacity-60"
                >
                  {clearingGuests ? t.mgmtClearGuestsClearing : t.mgmtClearGuestsConfirmButton}
                </button>
                <button
                  type="button"
                  disabled={clearingGuests}
                  onClick={() => setConfirmClearGuests(false)}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#2C2C2C] transition-colors hover:bg-[#F4EFEA] whitespace-nowrap disabled:opacity-60"
                >
                  {t.mgmtClearGuestsCancelButton}
                </button>
              </div>
            </div>
          </div>
        )}

        {clearGuestsFeedback && (
          <div
            role="status"
            className={`mt-4 flex items-center justify-between gap-2 rounded-2xl border px-4 py-3 text-xs font-semibold ${
              clearGuestsFeedback.type === 'success'
                ? 'border-[#2E6B47]/30 bg-[#2E6B47]/10 text-[#2E6B47]'
                : clearGuestsFeedback.type === 'protected'
                  ? 'border-[#8C5338]/35 bg-[#8C5338]/10 text-[#8C5338]'
                  : 'border-[#C58B6D]/35 bg-[#FFFFFF] text-[#685F58]'
            }`}
          >
            <span>
              {clearGuestsFeedback.type === 'success'
                ? (clearGuestsFeedback.retainedSessionsCount ?? 0) > 0 ||
                  (clearGuestsFeedback.retainedCardsCount ?? 0) > 0
                  ? `${t.mgmtClearGuestsSuccessWithRetained} (${t.mgmtClearGuestsDeletedSummaryLabel}: ${clearGuestsFeedback.deletedCount ?? 0} · ${t.mgmtClearGuestsRetainedSummaryLabel}: ${clearGuestsFeedback.retainedSessionsCount ?? 0})`
                  : `${t.mgmtClearGuestsSuccess}${
                      typeof clearGuestsFeedback.deletedCount === 'number'
                        ? ` (${clearGuestsFeedback.deletedCount})`
                        : ''
                    }`
                : clearGuestsFeedback.type === 'protected'
                  ? `${t.mgmtClearGuestsAllProtectedNotice}${
                      (clearGuestsFeedback.retainedSessionsCount ?? 0) > 0
                        ? ` (${clearGuestsFeedback.retainedSessionsCount})`
                        : ''
                    }`
                  : t.mgmtClearGuestsEmptyNotice}
            </span>
            <button
              type="button"
              onClick={() => setClearGuestsFeedback(null)}
              className="rounded-lg px-2 py-1 text-xs font-bold opacity-80 hover:opacity-100"
            >
              {t.mgmtClearGuestsCancelButton}
            </button>
          </div>
        )}

        {/* Internal Tabs */}
        <div
          role="tablist"
          aria-label={t.mgmtHubTitle}
          className="mt-4 flex flex-wrap gap-2"
        >
          {(
            [
              { id: 'register', label: t.mgmtTabRegister, icon: Building2 },
              { id: 'employees', label: t.mgmtTabSchedule, icon: Users },
              { id: 'records', label: t.mgmtTabRecords, icon: ClipboardList },
              { id: 'leaves', label: t.mgmtTabLeaves, icon: CalendarCheck2 },
              { id: 'reports', label: t.mgmtTabReports, icon: ClipboardCheck },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectSubTab(tab.id)}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors sm:text-sm ${
                  active
                    ? 'bg-[#2C2C2C] text-[#FAF7F2]'
                    : 'border border-[#2C2C2C]/10 bg-[#FFFFFF] text-[#685F58] hover:bg-[#E8A588]/20 hover:text-[#2C2C2C]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${active ? 'text-[#E8A588]' : 'text-[#8C5338]'}`}
                  aria-hidden="true"
                />
                <span>{tab.label}</span>
                {tab.id === 'leaves' && pendingLeaveCount > 0 && (
                  <span
                    className={`tabular-nums rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                      active
                        ? 'bg-[#E8A588] text-[#2C2C2C]'
                        : 'bg-[#8C5338]/15 text-[#8C5338]'
                    }`}
                  >
                    {pendingLeaveCount}
                  </span>
                )}
                {tab.id === 'reports' && shiftReports.length > 0 && (
                  <span
                    className={`tabular-nums rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                      active
                        ? 'bg-[#E8A588] text-[#2C2C2C]'
                        : 'bg-[#8C5338]/15 text-[#8C5338]'
                    }`}
                  >
                    {shiftReports.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {combinedError && (
        <div
          role="alert"
          className="mt-4 flex items-center gap-2 rounded-2xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-4 py-3 text-xs font-medium text-[#9E3B33] print:hidden"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{combinedError}</span>
        </div>
      )}

      {/* Multi-Hotel HR Scope Selector (shown when account has 2+ approved hotels) */}
      {subTab !== 'register' && approvedHotels.length > 1 && onChangeHrHotelScope && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#C58B6D]/35 bg-[#FFFFFF] px-4 py-3 print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-[#685F58]">{t.mgmtHrScopeLabel}</span>
            <div className="inline-flex flex-wrap gap-1 rounded-xl border border-[#2C2C2C]/12 bg-[#FAF7F2] p-1">
              <button
                type="button"
                aria-pressed={hrHotelScope === 'all'}
                onClick={() => onChangeHrHotelScope('all')}
                className={`min-h-[34px] rounded-lg px-3 text-xs font-bold transition-colors ${
                  hrHotelScope === 'all'
                    ? 'bg-[#2C2C2C] text-[#FAF7F2]'
                    : 'text-[#685F58] hover:text-[#2C2C2C]'
                }`}
              >
                {t.mgmtHrScopeAllHotels} ({approvedHotels.length})
              </button>
              <button
                type="button"
                aria-pressed={hrHotelScope === 'single'}
                onClick={() => onChangeHrHotelScope('single')}
                className={`min-h-[34px] rounded-lg px-3 text-xs font-bold transition-colors ${
                  hrHotelScope === 'single'
                    ? 'bg-[#2C2C2C] text-[#FAF7F2]'
                    : 'text-[#685F58] hover:text-[#2C2C2C]'
                }`}
              >
                {t.mgmtHrScopeCurrentHotel}
              </button>
            </div>
          </div>

          {hrHotelScope === 'single' && onSelectHotelId && (
            <select
              aria-label={t.mgmtHrBranchLabel}
              value={hotel.id}
              onChange={(e) => onSelectHotelId(e.target.value)}
              className="min-h-[38px] rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2] px-3 py-1.5 text-xs font-bold text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
            >
              {approvedHotels.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {/* SUBTAB A: Register Another Hotel */}
      {subTab === 'register' && <div className="mt-5">{registerFormSlot}</div>}

      {/* Guard when hotel is not yet approved */}
      {subTab !== 'register' && !hasOperationalHrScope && (
        <div className="mt-5 rounded-2xl border border-[#C58B6D]/35 bg-[#FFFFFF] px-5 py-8 text-center">
          <Clock className="mx-auto h-8 w-8 text-[#8C5338]" aria-hidden="true" />
          <p className="mt-2.5 text-sm font-semibold text-[#2C2C2C]">
            {t.mgmtNeedsApprovedHotel}
          </p>
        </div>
      )}

      {/* SUBTAB B: Direct Employee Setup & Management */}
      {subTab === 'employees' && hasOperationalHrScope && (
        <div className="mt-5 space-y-5">
          {/* Direct Add / Edit Employees & Concise Roster Table */}
          <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4 shadow-[var(--shadow-card)] sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2C2C2C]/10 pb-3.5">
              <div>
                <h3 className="text-base font-bold text-[#2C2C2C]">
                  {t.rosterStaffMgmtSectionTitle} ({employees.length})
                </h3>
                <p className="mt-0.5 text-xs text-[#685F58]">
                  {t.rosterStaffMgmtSectionDesc}
                </p>
              </div>
              <button
                type="button"
                onClick={openAddEmployeeForm}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#2C2C2C] px-4 py-2 text-xs font-bold text-[#FAF7F2] hover:bg-[#2C2C2C]/90 whitespace-nowrap"
              >
                <UserPlus className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
                <span>{t.attAddEmployeeBtn}</span>
              </button>
            </div>

            {isEmployeeFormOpen && (
              <form
                onSubmit={handleSaveEmployee}
                className="mt-4 rounded-2xl border border-[#C58B6D]/40 bg-[#FAF7F2] p-4"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[#2C2C2C]/10 pb-2.5">
                  <h4 className="text-sm font-bold text-[#2C2C2C]">
                    {editingEmployeeId ? t.attEditEmployeeTitle : t.attAddEmployeeTitle}
                  </h4>
                  <button
                    type="button"
                    onClick={() => {
                      setIsEmployeeFormOpen(false);
                      setEditingEmployeeId(null);
                    }}
                    aria-label={t.attCloseBtn}
                    className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-[#2C2C2C]/10 bg-[#FFFFFF] px-2.5 text-xs font-semibold text-[#685F58] hover:bg-[#F4EFEA]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    <span>{t.attCloseBtn}</span>
                  </button>
                </div>

                {/* Branch Selector when adding an employee in Unified Multi-Hotel Scope */}
                {!editingEmployeeId && isAllHotelsScope && approvedHotels.length > 1 && (
                  <div className="mt-3.5">
                    <label className="mb-1 block text-xs font-semibold text-[#2C2C2C]">
                      {t.mgmtHrBranchLabel} <span className="text-[#9E3B33]">*</span>
                    </label>
                    <select
                      value={employeeForm.hotelId}
                      onChange={(e) =>
                        setEmployeeForm((prev) => ({ ...prev, hotelId: e.target.value }))
                      }
                      className={inputClass}
                    >
                      {approvedHotels.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Row 1: Name + Record Number */}
                <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#2C2C2C]">
                      {t.attEmpNameLabel} <span className="text-[#9E3B33]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={employeeForm.fullName}
                      onChange={(e) =>
                        setEmployeeForm((prev) => ({ ...prev, fullName: e.target.value }))
                      }
                      placeholder={t.attEmpNamePlaceholder}
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#2C2C2C]">
                      {t.attEmpIdLabel} <span className="text-[#9E3B33]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={30}
                      value={employeeForm.nationalId}
                      onChange={(e) =>
                        setEmployeeForm((prev) => ({ ...prev, nationalId: e.target.value }))
                      }
                      placeholder={t.attEmpIdPlaceholder}
                      className={`${inputClass} ltr-field tabular-nums`}
                    />
                  </div>
                </div>

                {/* Row 2: Date of Birth + Mobile Number */}
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#2C2C2C]">
                      {t.attEmpBirthDateLabel}
                    </label>
                    <input
                      type="date"
                      max={todayKey}
                      value={employeeForm.birthDate}
                      onChange={(e) =>
                        setEmployeeForm((prev) => ({ ...prev, birthDate: e.target.value }))
                      }
                      className={`${inputClass} ltr-field tabular-nums`}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#2C2C2C]">
                      {t.attEmpMobileLabel} <span className="text-[#9E3B33]">*</span>
                    </label>
                    <PhoneNumberInput
                      value={employeeForm.mobileNumber}
                      onChange={(nextVal) =>
                        setEmployeeForm((prev) => ({ ...prev, mobileNumber: nextVal }))
                      }
                      placeholder={t.attEmpMobilePlaceholder}
                      phoneAriaLabel={t.attEmpMobileLabel}
                      dialCodeLabel={t.fieldDialCodeLabel}
                      editLabel={t.fieldDialCodeEdit}
                      lockLabel={t.fieldDialCodeDone}
                    />
                  </div>
                </div>

                {/* Row 3: Job Title */}
                <div className="mt-3">
                  <label className="mb-1 block text-xs font-semibold text-[#2C2C2C]">
                    {t.attEmpJobTitleLabel}
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={employeeForm.jobTitle}
                    onChange={(e) =>
                      setEmployeeForm((prev) => ({ ...prev, jobTitle: e.target.value }))
                    }
                    placeholder={t.attEmpJobTitlePlaceholder}
                    className={inputClass}
                  />
                </div>

                {editingEmployeeId && (
                  <div className="mt-3">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#2C2C2C]">
                      <input
                        type="checkbox"
                        checked={employeeForm.isActive}
                        onChange={(e) =>
                          setEmployeeForm((prev) => ({ ...prev, isActive: e.target.checked }))
                        }
                        className="h-4 w-4 accent-[#2C2C2C]"
                      />
                      <span>{t.attEmpActiveLabel}</span>
                    </label>
                  </div>
                )}

                {employeeFormError && (
                  <div
                    role="alert"
                    className="mt-3 flex items-center gap-2 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3.5 py-2 text-xs font-medium text-[#9E3B33]"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{employeeFormError}</span>
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsEmployeeFormOpen(false);
                      setEditingEmployeeId(null);
                    }}
                    className="min-h-[40px] rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-4 py-1.5 text-xs font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20"
                  >
                    {t.attEmpCancelBtn}
                  </button>
                  <button
                    type="submit"
                    disabled={savingEmployee}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#2C2C2C] px-5 py-1.5 text-xs font-bold text-[#FAF7F2] hover:bg-[#2C2C2C]/90 disabled:opacity-60"
                  >
                    <Check className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
                    <span>{savingEmployee ? t.attEmpSavingBtn : t.attEmpSaveBtn}</span>
                  </button>
                </div>
              </form>
            )}

            <div className="mt-4">
              {employees.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#2C2C2C]/20 bg-[#FAF7F2] px-5 py-8 text-center">
                  <Users className="mx-auto h-8 w-8 text-[#8C5338]/70" aria-hidden="true" />
                  <h4 className="mt-2.5 text-sm font-bold text-[#2C2C2C]">
                    {t.attEmpEmptyTitle}
                  </h4>
                  <p className="mx-auto mt-1 max-w-md text-xs text-[#685F58]">
                    {t.attEmpEmptyDesc}
                  </p>
                </div>
              ) : (
                <>
                  {/* Clean Employee Table (Desktop/Tablet) */}
                  <div className="hidden overflow-x-auto rounded-2xl border border-[#2C2C2C]/10 md:block">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#2C2C2C]/10 bg-[#FAF7F2] text-start text-[11px] font-bold text-[#685F58]">
                          <th className="px-3.5 py-2.5 text-start">{t.attEmpNameLabel}</th>
                          <th className="px-3 py-2.5 text-start">{t.attEmpIdLabel}</th>
                          <th className="px-3 py-2.5 text-start">{t.attEmpBirthDateLabel}</th>
                          <th className="px-3 py-2.5 text-start">{t.attEmpMobileLabel}</th>
                          <th className="px-3 py-2.5 text-start">{t.attEmpJobTitleLabel}</th>
                          <th className="px-3.5 py-2.5 text-end">{t.attColActions}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#2C2C2C]/10 bg-[#FFFFFF]">
                        {employees.map((emp) => (
                          <tr key={`${emp.hotelId}:${emp.id}`} className="hover:bg-[#FAF7F2]/60">
                            <td className="px-3.5 py-2.5">
                              <div className="flex flex-wrap items-center gap-1.5 font-bold text-[#2C2C2C]">
                                <span>{emp.fullName}</span>
                                {isAllHotelsScope && hotelNameById[emp.hotelId] && (
                                  <span className="rounded-md border border-[#C58B6D]/30 bg-[#FAF7F2] px-1.5 py-0.5 text-[10px] font-bold text-[#8C5338]">
                                    {hotelNameById[emp.hotelId]}
                                  </span>
                                )}
                                {!emp.isActive && (
                                  <span className="text-[11px] font-bold text-[#9E3B33]">
                                    · {t.attEmpInactiveTag}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="ltr-field tabular-nums px-3 py-2.5 font-medium text-[#2C2C2C]">
                              {emp.nationalId}
                            </td>
                            <td className="ltr-field tabular-nums px-3 py-2.5 font-mono text-[11px] text-[#2C2C2C]">
                              {emp.birthDate || '—'}
                            </td>
                            <td className="ltr-field tabular-nums px-3 py-2.5 text-[#2C2C2C]">
                              +{emp.mobileNumber}
                            </td>
                            <td className="px-3 py-2.5 text-[#685F58]">
                              {emp.jobTitle || '—'}
                            </td>
                            <td className="px-3.5 py-2.5 text-end">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditEmployeeForm(emp)}
                                  aria-label={`${t.attEmpEditBtn}: ${emp.fullName}`}
                                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#2C2C2C]/15 bg-[#FAF7F2] px-2.5 text-[11px] font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20"
                                >
                                  <Pencil className="h-3 w-3 text-[#8C5338]" aria-hidden="true" />
                                  <span>{t.attEmpEditBtn}</span>
                                </button>

                                {confirmDeleteEmpId === emp.id ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={deletingEmpId === emp.id}
                                      onClick={() => handleDeleteEmployee(emp.id)}
                                      className="h-8 rounded-lg bg-[#9E3B33] px-2.5 text-[11px] font-bold text-[#FFFFFF] disabled:opacity-60"
                                    >
                                      {t.attEmpConfirmDeleteBtn}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteEmpId(null)}
                                      className="h-8 rounded-lg border border-[#2C2C2C]/15 bg-[#F4EFEA] px-2 text-[11px] font-semibold text-[#2C2C2C]"
                                    >
                                      {t.attEmpCancelBtn}
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteEmpId(emp.id)}
                                    aria-label={`${t.attEmpDeleteBtn}: ${emp.fullName}`}
                                    className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-[#9E3B33]/25 bg-[#9E3B33]/5 px-2.5 text-[11px] font-semibold text-[#9E3B33] hover:bg-[#9E3B33]/15"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>{t.attEmpDeleteBtn}</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Clean Employee Cards (Mobile) */}
                  <div className="divide-y divide-[#2C2C2C]/10 overflow-hidden rounded-2xl border border-[#2C2C2C]/10 bg-[#FAF7F2] md:hidden">
                    {employees.map((emp) => (
                      <div key={`m-emp-${emp.hotelId}-${emp.id}`} className="p-3.5 space-y-2">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-[#2C2C2C]">
                            <span>{emp.fullName}</span>
                            {isAllHotelsScope && hotelNameById[emp.hotelId] && (
                              <span className="rounded-md border border-[#C58B6D]/30 bg-[#FFFFFF] px-1.5 py-0.5 text-[10px] font-bold text-[#8C5338]">
                                {hotelNameById[emp.hotelId]}
                              </span>
                            )}
                            {!emp.isActive && (
                              <span className="text-xs font-bold text-[#9E3B33]">
                                ({t.attEmpInactiveTag})
                              </span>
                            )}
                          </div>
                          <span className="ltr-field tabular-nums text-xs font-semibold text-[#685F58]">
                            {emp.nationalId}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#685F58]">
                          <span className="ltr-field tabular-nums font-mono">
                            {emp.birthDate || '—'}
                          </span>
                          <span className="ltr-field tabular-nums">
                            +{emp.mobileNumber}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="text-xs font-medium text-[#8C5338]">
                            {emp.jobTitle || '—'}
                          </span>
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditEmployeeForm(emp)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#2C2C2C]/15 bg-[#FFFFFF] px-2.5 text-xs font-semibold text-[#2C2C2C]"
                            >
                              <Pencil className="h-3 w-3 text-[#8C5338]" aria-hidden="true" />
                              <span>{t.attEmpEditBtn}</span>
                            </button>
                            {confirmDeleteEmpId === emp.id ? (
                              <>
                                <button
                                  type="button"
                                  disabled={deletingEmpId === emp.id}
                                  onClick={() => handleDeleteEmployee(emp.id)}
                                  className="min-h-[34px] rounded-lg bg-[#9E3B33] px-2.5 text-xs font-bold text-[#FFFFFF]"
                                >
                                  {t.attEmpConfirmDeleteBtn}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteEmpId(null)}
                                  className="min-h-[34px] rounded-lg border border-[#2C2C2C]/15 bg-[#FFFFFF] px-2.5 text-xs font-semibold text-[#2C2C2C]"
                                >
                                  {t.attEmpCancelBtn}
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteEmpId(emp.id)}
                                aria-label={t.attEmpDeleteBtn}
                                className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-[#9E3B33]/25 bg-[#FFFFFF] px-2.5 text-xs font-semibold text-[#9E3B33]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{t.attEmpDeleteBtn}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB C: Attendance Records (Stats + Dept/Employee/Date Filters + Special Statuses + Full Log + Monthly Report) */}
      {subTab === 'records' && hasOperationalHrScope && (
        <div className="mt-5 space-y-5">
          {/* Today's Stats Cards + Action Button */}
          <div className="flex flex-col gap-3 print:hidden">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-3.5">
                <div className="text-xs font-medium text-[#685F58]">{t.attSummaryPresent}</div>
                <div className="tabular-nums mt-1 text-2xl font-bold text-[#2E6B47]">
                  {dailySummary.presentCount}
                </div>
              </div>
              <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-3.5">
                <div className="text-xs font-medium text-[#685F58]">{t.attSummaryAbsent}</div>
                <div className="tabular-nums mt-1 text-2xl font-bold text-[#9E3B33]">
                  {dailySummary.absentCount}
                </div>
              </div>
              <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-3.5">
                <div className="text-xs font-medium text-[#685F58]">{t.attSummaryLate}</div>
                <div className="tabular-nums mt-1 text-2xl font-bold text-[#8C5338]">
                  {dailySummary.lateCount}
                </div>
              </div>
              <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-3.5">
                <div className="text-xs font-medium text-[#685F58]">
                  {t.attSummaryScheduledToday}
                </div>
                <div className="tabular-nums mt-1 text-2xl font-bold text-[#2C2C2C]">
                  {dailySummary.scheduledTodayCount}
                  <span className="ms-1 text-xs font-medium text-[#685F58]">
                    / {dailySummary.totalStaff}
                  </span>
                </div>
              </div>
            </div>

            {/* Filtered Worked / Late / Overtime Summary Strip */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] px-4 py-3">
                <div className="text-xs font-medium text-[#685F58]">
                  {t.attSummaryWorkedHours}
                </div>
                <div className="tabular-nums mt-0.5 text-lg font-bold text-[#2C2C2C]">
                  {dur(filteredTotals.totalWorkedMinutes)}
                </div>
              </div>
              <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] px-4 py-3">
                <div className="text-xs font-medium text-[#685F58]">
                  {t.attSummaryLateHours}
                </div>
                <div className="tabular-nums mt-0.5 text-lg font-bold text-[#8C5338]">
                  {dur(filteredTotals.totalLateMinutes)}
                </div>
              </div>
              <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] px-4 py-3">
                <div className="text-xs font-medium text-[#685F58]">
                  {t.attSummaryOvertimeHours}
                </div>
                <div className="tabular-nums mt-0.5 text-lg font-bold text-[#2E6B47]">
                  {dur(filteredTotals.totalOvertimeMinutes)}
                </div>
              </div>
            </div>
          </div>

          {/* Filters & Special Status Trigger */}
          <div className="space-y-3 rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#2C2C2C]/10 pb-3">
              <h3 className="text-sm font-bold text-[#2C2C2C] sm:text-base">
                {t.attTabLog}
              </h3>
              {employees.length > 0 && (
                <button
                  type="button"
                  onClick={() => openSpecialStatusModal()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#C58B6D]/40 bg-[#FAF7F2] px-3.5 py-1.5 text-xs font-bold text-[#8C5338] hover:bg-[#E8A588]/20 whitespace-nowrap"
                >
                  <CalendarDays className="h-4 w-4" aria-hidden="true" />
                  <span>{t.attSpecialStatusBtn}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#685F58]">
                  {t.attFilterEmployeeLabel}
                </label>
                <select
                  value={filterEmployeeId}
                  onChange={(e) => setFilterEmployeeId(e.target.value)}
                  className={inputClass}
                >
                  <option value="all">{t.attFilterAllEmployees}</option>
                  {employees.map((emp) => (
                    <option key={`${emp.hotelId}:${emp.id}`} value={emp.id}>
                      {formatEmpOptionLabel(emp)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#685F58]">
                  {t.attFilterDeptLabel}
                </label>
                <select
                  value={filterDepartment}
                  onChange={(e) =>
                    setFilterDepartment(e.target.value as 'all' | EmployeeDepartment)
                  }
                  className={inputClass}
                >
                  <option value="all">{t.attFilterAllDepts}</option>
                  {DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>
                      {t.attDepartments[dept]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#685F58]">
                  {t.attFilterPeriodLabel}
                </label>
                <div className="grid grid-cols-3 gap-1 rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] p-1">
                  {(
                    [
                      { id: 'day', label: t.attPeriodDay },
                      { id: 'week', label: t.attPeriodWeek },
                      { id: 'month', label: t.attPeriodMonth },
                    ] as const
                  ).map((period) => (
                    <button
                      key={period.id}
                      type="button"
                      onClick={() => setFilterPeriod(period.id)}
                      className={`min-h-[34px] rounded-lg text-xs font-bold transition-colors ${
                        filterPeriod === period.id
                          ? 'bg-[#2C2C2C] text-[#FAF7F2]'
                          : 'text-[#685F58] hover:text-[#2C2C2C]'
                      }`}
                    >
                      {period.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#685F58]">
                  {filterPeriod === 'month' ? t.attReportMonthLabel : t.attSpecialDateLabel}
                </label>
                {filterPeriod === 'month' ? (
                  <input
                    type="month"
                    value={filterMonthKey}
                    onChange={(e) => setFilterMonthKey(e.target.value || currentMonthKey)}
                    className={`${inputClass} ltr-field tabular-nums`}
                  />
                ) : (
                  <input
                    type="date"
                    value={filterDateKey}
                    onChange={(e) => setFilterDateKey(e.target.value || todayKey)}
                    className={`${inputClass} ltr-field tabular-nums`}
                  />
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#685F58]">
                  {t.attFilterStatusLabel}
                </label>
                <select
                  value={filterStatus}
                  onChange={(e) =>
                    setFilterStatus(e.target.value as 'all' | AttendanceStatus)
                  }
                  className={inputClass}
                >
                  <option value="all">{t.attFilterAllStatuses}</option>
                  <option value="present">{t.attStatuses.present}</option>
                  <option value="absent">{t.attStatuses.absent}</option>
                  <option value="leave">{t.attStatuses.leave}</option>
                  <option value="permission">{t.attStatuses.permission}</option>
                </select>
              </div>
            </div>
          </div>

          {/* Full Attendance Log Table */}
          {filteredLogRecords.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#2C2C2C]/20 bg-[#FFFFFF] px-5 py-10 text-center text-sm text-[#685F58] print:hidden">
              {t.attLogEmpty}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] print:hidden">
              <table className="w-full min-w-[820px] border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[#2C2C2C]/10 bg-[#F4EFEA] text-start text-xs font-bold text-[#2C2C2C]">
                    <th className="px-3 py-3 text-start">{t.attColDate}</th>
                    <th className="px-3 py-3 text-start">{t.attColEmployee}</th>
                    <th className="px-3 py-3 text-start">{t.attColStatus}</th>
                    <th className="px-3 py-3 text-start">{t.attColCheckIn}</th>
                    <th className="px-3 py-3 text-start">{t.attColCheckOut}</th>
                    <th className="px-3 py-3 text-start">{t.attColWorked}</th>
                    <th className="px-3 py-3 text-start">{t.attColLate}</th>
                    <th className="px-3 py-3 text-start">{t.attColEarlyLeave}</th>
                    <th className="px-3 py-3 text-start">{t.attColOvertime}</th>
                    <th className="px-3 py-3 text-start">{t.attColNotes}</th>
                    <th className="px-3 py-3 text-end">{t.attColActions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2C2C2C]/10">
                  {filteredLogRecords.map((rec) => (
                    <tr key={`${rec.hotelId}:${rec.id}`} className="hover:bg-[#FAF7F2]/80">
                      <td className="ltr-field tabular-nums whitespace-nowrap px-3 py-3 font-medium text-[#2C2C2C]">
                        {rec.dateKey}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap items-center gap-1.5 font-bold text-[#2C2C2C]">
                          <span>{rec.employeeName}</span>
                          {isAllHotelsScope && hotelNameById[rec.hotelId] && (
                            <span className="rounded-md border border-[#C58B6D]/30 bg-[#FAF7F2] px-1.5 py-0.5 text-[10px] font-bold text-[#8C5338]">
                              {hotelNameById[rec.hotelId]}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#685F58]">
                          {t.attDepartments[rec.department]} · {rec.shiftStart}–{rec.shiftEnd}
                        </div>
                      </td>
                      <td className={`whitespace-nowrap px-3 py-3 font-bold ${statusColorClass(rec.status)}`}>
                        {rec.status === 'leave' && rec.leaveType === 'annual'
                          ? t.leaveAnnualBadge
                          : rec.status === 'leave' && rec.leaveType === 'sick'
                            ? t.leaveSickBadge
                            : t.attStatuses[rec.status]}
                      </td>
                      <td className="ltr-field tabular-nums whitespace-nowrap px-3 py-3 text-[#2C2C2C]">
                        {formatTimeDisplay(rec.checkInTime)}
                      </td>
                      <td className="ltr-field tabular-nums whitespace-nowrap px-3 py-3 text-[#2C2C2C]">
                        {formatTimeDisplay(rec.checkOutTime)}
                      </td>
                      <td className="tabular-nums whitespace-nowrap px-3 py-3 font-semibold text-[#2C2C2C]">
                        {rec.status === 'present' && rec.checkOutAt
                          ? dur(rec.workedMinutes)
                          : '—'}
                      </td>
                      <td className="tabular-nums whitespace-nowrap px-3 py-3">
                        {rec.lateMinutes > 0 ? (
                          <span className="font-semibold text-[#8C5338]">
                            {dur(rec.lateMinutes)}
                          </span>
                        ) : (
                          <span className="text-[#685F58]">—</span>
                        )}
                      </td>
                      <td className="tabular-nums whitespace-nowrap px-3 py-3">
                        {rec.earlyLeaveMinutes > 0 ? (
                          <span className="font-semibold text-[#9E3B33]">
                            {dur(rec.earlyLeaveMinutes)}
                          </span>
                        ) : (
                          <span className="text-[#685F58]">—</span>
                        )}
                      </td>
                      <td className="tabular-nums whitespace-nowrap px-3 py-3">
                        {rec.overtimeMinutes > 0 ? (
                          <span className="font-semibold text-[#2E6B47]">
                            {dur(rec.overtimeMinutes)}
                          </span>
                        ) : (
                          <span className="text-[#685F58]">—</span>
                        )}
                      </td>
                      <td className="max-w-[180px] truncate px-3 py-3 text-xs text-[#685F58]">
                        {rec.notes || '—'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-end">
                        <div className="inline-flex items-center gap-1.5">

                          {confirmDeleteRecordId === rec.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteAttendance(rec.id)}
                                className="min-h-[34px] rounded-lg bg-[#9E3B33] px-2 py-1 text-[11px] font-bold text-[#FFFFFF]"
                              >
                                {t.attEmpConfirmDeleteBtn}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteRecordId(null)}
                                className="min-h-[34px] rounded-lg border border-[#2C2C2C]/15 bg-[#FAF7F2] px-2 py-1 text-[11px] font-semibold text-[#2C2C2C]"
                              >
                                {t.attEmpCancelBtn}
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteRecordId(rec.id)}
                              title={t.attDeleteRecordBtn}
                              aria-label={t.attDeleteRecordBtn}
                              className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-[#9E3B33]/20 bg-[#9E3B33]/5 px-2.5 text-[11px] font-semibold text-[#9E3B33] hover:bg-[#9E3B33]/15"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{t.attEmpDeleteBtn}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Monthly Report & Print / Excel / PDF Export */}
          <div className="space-y-4 border-t border-[#2C2C2C]/10 pt-5">
            <div className="flex flex-col gap-3 rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4 sm:flex-row sm:items-end sm:justify-between print:hidden">
              <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#685F58]">
                    {t.attReportMonthLabel}
                  </label>
                  <input
                    type="month"
                    value={reportMonthKey}
                    onChange={(e) => setReportMonthKey(e.target.value || currentMonthKey)}
                    className={`${inputClass} ltr-field tabular-nums`}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#685F58]">
                    {t.attFilterEmployeeLabel}
                  </label>
                  <select
                    value={reportEmployeeId}
                    onChange={(e) => setReportEmployeeId(e.target.value)}
                    className={inputClass}
                  >
                    <option value="all">{t.attFilterAllEmployees}</option>
                    {employees.map((emp) => (
                      <option key={`${emp.hotelId}:${emp.id}`} value={emp.id}>
                        {formatEmpOptionLabel(emp)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={monthlySummaries.length === 0}
                  onClick={() => window.print()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2] px-3.5 py-2 text-xs font-bold text-[#2C2C2C] hover:bg-[#E8A588]/20 disabled:opacity-45"
                >
                  <Printer className="h-4 w-4 text-[#8C5338]" aria-hidden="true" />
                  <span>{t.attPrintBtn}</span>
                </button>

                <button
                  type="button"
                  disabled={monthlySummaries.length === 0}
                  onClick={handleExportExcel}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2E6B47]/30 bg-[#2E6B47]/10 px-3.5 py-2 text-xs font-bold text-[#2E6B47] hover:bg-[#2E6B47]/20 disabled:opacity-45"
                >
                  <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                  <span>{t.attExportExcelBtn}</span>
                </button>

                <button
                  type="button"
                  disabled={monthlySummaries.length === 0 || exportingPdf}
                  onClick={handleExportPdf}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#2C2C2C] px-3.5 py-2 text-xs font-bold text-[#FAF7F2] hover:bg-[#2C2C2C]/90 disabled:opacity-45"
                >
                  <Download className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
                  <span>{t.attExportPdfBtn}</span>
                </button>
              </div>
            </div>

            <div className="print-attendance-report rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4 sm:p-5">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2 border-b border-[#2C2C2C]/10 pb-3">
                <div className="flex items-center gap-2">
                  <FileText className="h-5 w-5 text-[#8C5338]" aria-hidden="true" />
                  <div>
                    <h3 className="text-base font-bold text-[#2C2C2C] sm:text-lg">
                      {t.attReportTitle}
                    </h3>
                    <p className="text-xs text-[#685F58]">
                      {effectiveReportHotelName} · {t.attReportMonthLabel}:{' '}
                      <span className="ltr-field tabular-nums font-semibold text-[#2C2C2C]">
                        {reportMonthKey}
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              {monthlySummaries.length === 0 ? (
                <div className="py-8 text-center text-sm text-[#685F58]">
                  {t.attReportEmpty}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[840px] border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-[#2C2C2C]/15 bg-[#F4EFEA] text-start text-xs font-bold text-[#2C2C2C]">
                        <th className="px-3 py-3 text-start">{t.attColEmployee}</th>
                        <th className="px-3 py-3 text-center">{t.attReportColPresentDays}</th>
                        <th className="px-3 py-3 text-center">{t.attReportColAbsentDays}</th>
                        <th className="px-3 py-3 text-center">{t.attReportColLeavePermDays}</th>
                        <th className="px-3 py-3 text-center">{t.attReportColWorkedTotal}</th>
                        <th className="px-3 py-3 text-center">{t.attReportColLateTotal}</th>
                        <th className="px-3 py-3 text-center">{t.attReportColEarlyTotal}</th>
                        <th className="px-3 py-3 text-center">{t.attReportColOvertimeTotal}</th>
                        <th className="px-3 py-3 text-center">{t.attReportColLeaveRemaining}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2C2C2C]/10">
                      {monthlySummaries.map((row) => {
                        const rowBranchName =
                          isAllHotelsScope && employeeHotelIdById[row.employeeId]
                            ? hotelNameById[employeeHotelIdById[row.employeeId]]
                            : undefined;
                        return (
                        <tr key={row.employeeId} className="hover:bg-[#FAF7F2]/70">
                          <td className="px-3 py-3">
                            <div className="flex flex-wrap items-center gap-1.5 font-bold text-[#2C2C2C]">
                              <span>{row.employeeName}</span>
                              {rowBranchName && (
                                <span className="rounded-md border border-[#C58B6D]/30 bg-[#FAF7F2] px-1.5 py-0.5 text-[10px] font-bold text-[#8C5338]">
                                  {rowBranchName}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#685F58]">
                              {t.attDepartments[row.department]} · {t.attShifts[row.shiftType]}{' '}
                              <span className="ltr-field tabular-nums">
                                ({row.shiftStart}–{row.shiftEnd})
                              </span>
                            </div>
                          </td>
                          <td className="tabular-nums px-3 py-3 text-center font-bold text-[#2E6B47]">
                            {row.presentDays}
                          </td>
                          <td className="tabular-nums px-3 py-3 text-center font-bold text-[#9E3B33]">
                            {row.absentDays}
                          </td>
                          <td className="tabular-nums px-3 py-3 text-center font-semibold text-[#8C5338]">
                            {row.leaveDays + row.permissionDays}
                          </td>
                          <td className="tabular-nums px-3 py-3 text-center font-bold text-[#2C2C2C]">
                            {dur(row.totalWorkedMinutes)}
                          </td>
                          <td className="tabular-nums px-3 py-3 text-center text-[#8C5338]">
                            {dur(row.totalLateMinutes)}
                          </td>
                          <td className="tabular-nums px-3 py-3 text-center text-[#9E3B33]">
                            {dur(row.totalEarlyLeaveMinutes)}
                          </td>
                          <td className="tabular-nums px-3 py-3 text-center font-semibold text-[#2E6B47]">
                            {dur(row.totalOvertimeMinutes)}
                          </td>
                          <td className="tabular-nums px-3 py-3 text-center font-bold text-[#2C2C2C]">
                            <span
                              className={
                                row.annualLeaveRemaining === 0
                                  ? 'text-[#9E3B33]'
                                  : 'text-[#2E6B47]'
                              }
                            >
                              {row.annualLeaveRemaining} {t.attUnitDay}
                            </span>
                            <div className="text-[10px] font-medium text-[#685F58]">
                              ({row.annualLeaveYear})
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-[#8C5338]/30 bg-[#E8A588]/15 font-bold text-[#2C2C2C]">
                        <td className="px-3 py-3">{t.attReportTotalsRow}</td>
                        <td className="tabular-nums px-3 py-3 text-center text-[#2E6B47]">
                          {monthlyTotals.presentDays}
                        </td>
                        <td className="tabular-nums px-3 py-3 text-center text-[#9E3B33]">
                          {monthlyTotals.absentDays}
                        </td>
                        <td className="tabular-nums px-3 py-3 text-center text-[#8C5338]">
                          {monthlyTotals.leavePermDays}
                        </td>
                        <td className="tabular-nums px-3 py-3 text-center">
                          {dur(monthlyTotals.totalWorkedMinutes)}
                        </td>
                        <td className="tabular-nums px-3 py-3 text-center text-[#8C5338]">
                          {dur(monthlyTotals.totalLateMinutes)}
                        </td>
                        <td className="tabular-nums px-3 py-3 text-center text-[#9E3B33]">
                          {dur(monthlyTotals.totalEarlyLeaveMinutes)}
                        </td>
                        <td className="tabular-nums px-3 py-3 text-center text-[#2E6B47]">
                          {dur(monthlyTotals.totalOvertimeMinutes)}
                        </td>
                        <td className="px-3 py-3 text-center text-[#685F58]">—</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB D: Leave Balances & Management Review (Approve / Reject) */}
      {subTab === 'leaves' && hasOperationalHrScope && (
        <div className="mt-5 space-y-4">
          {/* Header & Export Actions Only (Request Leave moved to Employee Portal) */}
          <div className="flex flex-col gap-3 rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-[#2C2C2C]">{t.leaveTabTitle}</h3>
                {pendingLeaveCount > 0 && (
                  <span className="tabular-nums rounded-lg bg-[#E8A588]/30 px-2 py-0.5 text-[11px] font-bold text-[#8C5338]">
                    {pendingLeaveCount} {t.leavePendingCountHint}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-[#685F58]">
                {t.leaveTabDesc}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={employees.length === 0}
                onClick={handleExportLeaveExcel}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#2E6B47]/30 bg-[#2E6B47]/10 px-3 py-1.5 text-xs font-bold text-[#2E6B47] hover:bg-[#2E6B47]/20 disabled:opacity-45"
              >
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                <span>{t.attExportExcelBtn}</span>
              </button>

              <button
                type="button"
                disabled={employees.length === 0 || exportingLeavePdf}
                onClick={handleExportLeavePdf}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2] px-3 py-1.5 text-xs font-bold text-[#2C2C2C] hover:bg-[#E8A588]/20 disabled:opacity-45"
              >
                <Download className="h-4 w-4 text-[#8C5338]" aria-hidden="true" />
                <span>{t.attExportPdfBtn}</span>
              </button>
            </div>
          </div>

          {leaveSuccessMsg && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-2xl border border-[#2E6B47]/30 bg-[#2E6B47]/10 px-4 py-2.5 text-xs font-semibold text-[#2E6B47]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{leaveSuccessMsg}</span>
            </div>
          )}

          {employees.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#2C2C2C]/20 bg-[#FFFFFF] px-5 py-10 text-center">
              <Users className="mx-auto h-9 w-9 text-[#8C5338]/70" aria-hidden="true" />
              <h4 className="mt-3 text-base font-bold text-[#2C2C2C]">
                {t.attEmpEmptyTitle}
              </h4>
              <p className="mx-auto mt-1 max-w-md text-xs text-[#685F58] sm:text-sm">
                {t.attEmpEmptyDesc}
              </p>
            </div>
          ) : (
            <>
              {/* Concise Leave Requests Review Table (Approve / Reject / Cancel) */}
              <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4">
                <div className="mb-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <h4 className="text-sm font-bold text-[#2C2C2C]">
                    {t.leaveHistoryTitle} ({filteredLeaveRequests.length})
                  </h4>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={t.attFilterStatusLabel}
                      value={leaveFilterStatus}
                      onChange={(e) =>
                        setLeaveFilterStatus(
                          e.target.value as 'all' | LeaveRequestStatus
                        )
                      }
                      className="rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                    >
                      <option value="all">{t.leaveFilterAllStatuses}</option>
                      <option value="pending">{t.leaveStatusPending}</option>
                      <option value="approved">{t.leaveStatusApproved}</option>
                      <option value="rejected">{t.leaveStatusRejected}</option>
                      <option value="cancelled">{t.leaveStatusCancelled}</option>
                    </select>

                    <select
                      aria-label={t.attFilterEmployeeLabel}
                      value={leaveFilterEmployeeId}
                      onChange={(e) => setLeaveFilterEmployeeId(e.target.value)}
                      className="rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                    >
                      <option value="all">{t.attFilterAllEmployees}</option>
                      {employees.map((emp) => (
                        <option key={`${emp.hotelId}:${emp.id}`} value={emp.id}>
                          {formatEmpOptionLabel(emp)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {filteredLeaveRequests.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#2C2C2C]/15 bg-[#FAF7F2] px-4 py-6 text-center text-xs text-[#685F58]">
                    {t.leaveEmptyRequests}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[660px] border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#2C2C2C]/15 bg-[#F4EFEA] text-start font-bold text-[#2C2C2C]">
                          <th className="px-3 py-2 text-start">{t.attColEmployee}</th>
                          <th className="px-3 py-2 text-center">{t.leaveColType}</th>
                          <th className="px-3 py-2 text-start">{t.leaveColPeriod}</th>
                          <th className="px-3 py-2 text-center">{t.leaveColDays}</th>
                          <th className="px-3 py-2 text-center">{t.attColStatus}</th>
                          <th className="px-3 py-2 text-start">{t.attColNotes}</th>
                          <th className="px-3 py-2 text-end">{t.attColActions}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#2C2C2C]/10">
                        {filteredLeaveRequests.map((req) => {
                          const isBusy =
                            approvingLeaveId === req.id ||
                            rejectingLeaveId === req.id ||
                            cancellingLeaveId === req.id;

                          return (
                            <tr key={`${req.hotelId}:${req.id}`} className="hover:bg-[#FAF7F2]/70">
                              <td className="px-3 py-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-[#2C2C2C]">
                                    {req.employeeName}
                                  </span>
                                  {isAllHotelsScope && hotelNameById[req.hotelId] && (
                                    <span className="rounded-md border border-[#C58B6D]/30 bg-[#FAF7F2] px-1.5 py-0.5 text-[10px] font-bold text-[#8C5338]">
                                      {hotelNameById[req.hotelId]}
                                    </span>
                                  )}
                                  <span className="text-[11px] text-[#685F58]">
                                    ({t.attDepartments[req.department]})
                                  </span>
                                </div>
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-center font-bold">
                                <span
                                  className={
                                    req.leaveType === 'sick'
                                      ? 'text-[#8C5338]'
                                      : 'text-[#2C2C2C]'
                                  }
                                >
                                  {req.leaveType === 'sick'
                                    ? t.leaveTypeSick
                                    : t.leaveTypeAnnual}
                                </span>
                              </td>
                              <td className="ltr-field tabular-nums whitespace-nowrap px-3 py-2 font-medium text-[#2C2C2C]">
                                {req.startDate} → {req.endDate}
                              </td>
                              <td className="tabular-nums whitespace-nowrap px-3 py-2 text-center font-bold text-[#8C5338]">
                                {req.daysCount} {t.attUnitDay}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-center">
                                <span
                                  className={`inline-block rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                                    req.status === 'approved'
                                      ? 'bg-[#2E6B47]/15 text-[#2E6B47]'
                                      : req.status === 'rejected'
                                        ? 'bg-[#9E3B33]/15 text-[#9E3B33]'
                                        : req.status === 'pending'
                                          ? 'bg-[#E8A588]/30 text-[#8C5338]'
                                          : 'bg-[#685F58]/15 text-[#685F58]'
                                  }`}
                                >
                                  {req.status === 'pending'
                                    ? t.leaveStatusPending
                                    : req.status === 'approved'
                                      ? t.leaveStatusApproved
                                      : req.status === 'rejected'
                                        ? t.leaveStatusRejected
                                        : t.leaveStatusCancelled}
                                </span>
                              </td>
                              <td className="max-w-[160px] truncate px-3 py-2 text-[#685F58]">
                                {req.notes || '—'}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-end">
                                {req.status === 'pending' ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleApproveLeaveRequest(req.id)}
                                      className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-[#2E6B47] px-2.5 py-1 text-[11px] font-bold text-[#FFFFFF] hover:opacity-95 disabled:opacity-50"
                                    >
                                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>
                                        {approvingLeaveId === req.id
                                          ? t.leaveSubmittingBtn
                                          : t.leaveApproveActionBtn}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleRejectLeaveRequest(req.id)}
                                      className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-2.5 py-1 text-[11px] font-bold text-[#9E3B33] hover:bg-[#9E3B33]/20 disabled:opacity-50"
                                    >
                                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>{t.leaveRejectActionBtn}</span>
                                    </button>
                                  </div>
                                ) : req.status === 'approved' ? (
                                  confirmCancelLeaveId === req.id ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleCancelLeaveRequest(req.id)}
                                        className="min-h-[30px] rounded-lg bg-[#9E3B33] px-2 py-1 text-[11px] font-bold text-[#FFFFFF] disabled:opacity-60"
                                      >
                                        {cancellingLeaveId === req.id
                                          ? t.leaveCancellingBtn
                                          : t.leaveConfirmCancelBtn}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => setConfirmCancelLeaveId(null)}
                                        className="min-h-[30px] rounded-lg border border-[#2C2C2C]/15 bg-[#FAF7F2] px-2 py-1 text-[11px] font-semibold text-[#2C2C2C]"
                                      >
                                        {t.attEmpCancelBtn}
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmCancelLeaveId(req.id)}
                                      className="inline-flex min-h-[30px] items-center gap-1 rounded-lg border border-[#9E3B33]/25 bg-[#9E3B33]/5 px-2.5 py-1 text-[11px] font-semibold text-[#9E3B33] hover:bg-[#9E3B33]/15"
                                    >
                                      <RotateCcw
                                        className="h-3 w-3"
                                        aria-hidden="true"
                                      />
                                      <span>{t.leaveCancelBtn}</span>
                                    </button>
                                  )
                                ) : (
                                  <span className="text-[#685F58]">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Concise Annual Leave Balances Table (No Action/Request Column) */}
              <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4">
                <h4 className="mb-3 text-sm font-bold text-[#2C2C2C]">
                  {t.leaveBalancesTableTitle}
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#2C2C2C]/15 bg-[#F4EFEA] text-start font-bold text-[#2C2C2C]">
                        <th className="px-3 py-2 text-start">{t.attColEmployee}</th>
                        <th className="px-3 py-2 text-center">{t.leaveColYear}</th>
                        <th className="px-3 py-2 text-center">{t.leaveColEntitled}</th>
                        <th className="px-3 py-2 text-center">{t.leaveColUsed}</th>
                        <th className="px-3 py-2 text-center">{t.leaveColRemaining}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#2C2C2C]/10">
                      {employees.map((emp) => {
                        const remaining = calculateRemainingLeaveBalance(
                          emp.annualLeaveEntitlement,
                          emp.annualLeaveUsed
                        );
                        return (
                          <tr key={`${emp.hotelId}:${emp.id}`} className="hover:bg-[#FAF7F2]/70">
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-[#2C2C2C]">
                                  {emp.fullName}
                                </span>
                                {isAllHotelsScope && hotelNameById[emp.hotelId] && (
                                  <span className="rounded-md border border-[#C58B6D]/30 bg-[#FAF7F2] px-1.5 py-0.5 text-[10px] font-bold text-[#8C5338]">
                                    {hotelNameById[emp.hotelId]}
                                  </span>
                                )}
                                <span className="text-[11px] text-[#685F58]">
                                  ({t.attDepartments[emp.department]})
                                </span>
                              </div>
                            </td>
                            <td className="tabular-nums px-3 py-2 text-center font-medium text-[#685F58]">
                              {emp.annualLeaveYear}
                            </td>
                            <td className="tabular-nums px-3 py-2 text-center font-bold text-[#2C2C2C]">
                              {emp.annualLeaveEntitlement} {t.attUnitDay}
                            </td>
                            <td className="tabular-nums px-3 py-2 text-center font-semibold text-[#8C5338]">
                              {emp.annualLeaveUsed} {t.attUnitDay}
                            </td>
                            <td
                              className={`tabular-nums px-3 py-2 text-center font-bold ${
                                remaining === 0 ? 'text-[#9E3B33]' : 'text-[#2E6B47]'
                              }`}
                            >
                              {remaining} {t.attUnitDay}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-[#8C5338]/30 bg-[#E8A588]/15 font-bold text-[#2C2C2C]">
                        <td className="px-3 py-2">{t.attReportTotalsRow}</td>
                        <td className="px-3 py-2 text-center">—</td>
                        <td className="tabular-nums px-3 py-2 text-center">
                          {leaveBalanceTotals.entitled} {t.attUnitDay}
                        </td>
                        <td className="tabular-nums px-3 py-2 text-center text-[#8C5338]">
                          {leaveBalanceTotals.used} {t.attUnitDay}
                        </td>
                        <td className="tabular-nums px-3 py-2 text-center text-[#2E6B47]">
                          {leaveBalanceTotals.remaining} {t.attUnitDay}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* MODAL: Special Status (Absent / Leave / Permission) */}
      {specialModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C2C2C]/55 p-4 backdrop-blur-xs print:hidden"
        >
          <div className="w-full max-w-md rounded-3xl border border-[#2C2C2C]/15 bg-[#FAF7F2] p-5 shadow-xl sm:p-6">
            <div className="flex items-center justify-between gap-2 border-b border-[#2C2C2C]/10 pb-3">
              <h3 className="text-base font-bold text-[#2C2C2C]">
                {t.attSpecialModalTitle}
              </h3>
              <button
                type="button"
                onClick={() => setSpecialModalOpen(false)}
                aria-label={t.attCloseBtn}
                className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 text-xs font-semibold text-[#685F58] hover:text-[#2C2C2C]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
                <span>{t.attCloseBtn}</span>
              </button>
            </div>

            <form onSubmit={handleSaveSpecialStatus} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#2C2C2C]">
                  {t.attSpecialEmployeeLabel}
                </label>
                <select
                  value={specialEmployeeId}
                  onChange={(e) => setSpecialEmployeeId(e.target.value)}
                  className={inputClass}
                >
                  {employees.map((emp) => (
                    <option key={`${emp.hotelId}:${emp.id}`} value={emp.id}>
                      {formatEmpOptionLabel(emp)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#2C2C2C]">
                  {t.attSpecialDateLabel}
                </label>
                <input
                  type="date"
                  required
                  value={specialDateKey}
                  onChange={(e) => setSpecialDateKey(e.target.value)}
                  className={`${inputClass} ltr-field tabular-nums`}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#2C2C2C]">
                  {t.attSpecialStatusLabel}
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['absent', 'leave', 'permission'] as const).map((statusOption) => (
                    <button
                      key={statusOption}
                      type="button"
                      onClick={() => setSpecialStatus(statusOption)}
                      className={`min-h-[44px] rounded-xl border text-xs font-bold transition-colors ${
                        specialStatus === statusOption
                          ? 'border-[#2C2C2C] bg-[#2C2C2C] text-[#FAF7F2]'
                          : 'border-[#2C2C2C]/15 bg-[#FFFFFF] text-[#2C2C2C] hover:bg-[#E8A588]/20'
                      }`}
                    >
                      {t.attStatuses[statusOption]}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#2C2C2C]">
                  {t.attNotesLabel}
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={specialNotes}
                  onChange={(e) => setSpecialNotes(e.target.value)}
                  placeholder={t.attNotesPlaceholder}
                  className="w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#2C2C2C] placeholder:text-[#685F58]/60 focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                />
              </div>

              {specialError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3 py-2 text-xs font-medium text-[#9E3B33]"
                >
                  {specialError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSpecialModalOpen(false)}
                  className="min-h-[44px] rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#2C2C2C]"
                >
                  {t.attEmpCancelBtn}
                </button>
                <button
                  type="submit"
                  disabled={savingSpecial}
                  className="min-h-[44px] rounded-xl bg-[#2C2C2C] px-5 py-2 text-xs font-bold text-[#FAF7F2] disabled:opacity-60"
                >
                  {savingSpecial ? t.attSavingAttendanceBtn : t.attSpecialSaveBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUBTAB E: Management Copy of Employee Shift Reports */}
      {subTab === 'reports' && hasOperationalHrScope && (
        <div className="mt-5">
          <ShiftReportsHistorySection
            hotel={hotel}
            shiftReports={shiftReports}
            hotelNameById={hotelNameById}
            hotelPhoneById={hotelPhoneById}
            showBranchTag={isAllHotelsScope}
            title={t.shiftReportMgmtTitle}
            description={t.shiftReportMgmtDesc}
            compactWrapper
            lang={lang}
            t={t}
          />
        </div>
      )}
    </section>
  );
}
