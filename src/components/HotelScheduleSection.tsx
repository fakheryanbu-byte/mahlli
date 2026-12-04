import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type DragEvent,
} from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  FileSpreadsheet,
  GripVertical,
  Loader2,
  Pencil,
  Printer,
  Repeat,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { TranslationKeys } from '../i18n/ar';
import {
  getHotelSchedule,
  saveHotelSchedule,
} from '../services/hotelSchedules';
import type {
  HotelEmployeeRecord,
  HotelWithPrivate,
  Language,
} from '../types/guest';
import type {
  HotelSchedulePeriod,
  HotelSchedulePeriodNumber,
  HotelScheduleViewType,
} from '../types/hotelSchedule';
import {
  addDaysToDateKey,
  toLocalDateKey,
} from '../utils/attendanceRules';
import {
  addEmployeeToCell,
  assignmentsToGridMap,
  copyWeekPatternToDates,
  createDefaultHotelSchedulePeriods,
  exportHotelScheduleToExcel,
  findSameDayMultiShiftConflicts,
  formatPeriodRangeLabel,
  formatShortDateLabel,
  getMonthDateKeys,
  getMonthEndDateKey,
  getMonthStartDateKey,
  getWeekDateKeys,
  getWeekStartDateKey,
  getWeekdayLabel,
  gridMapToAssignments,
  makeCellKey,
  moveEmployeeBetweenCells,
  removeEmployeeFromCell,
  repeatDayAcrossWeek,
  repeatWeekAcrossRemainingWeeksOfMonth,
  sanitizePeriods,
  shiftMonthStartDateKey,
  type AssignmentGridMap,
} from '../utils/hotelScheduleUtils';

interface HotelScheduleSectionProps {
  hotel: HotelWithPrivate;
  ownerUid: string;
  employees: HotelEmployeeRecord[];
  lang: Language;
  t: TranslationKeys;
}

type DragPayload =
  | { type: 'new'; employeeId: string }
  | {
      type: 'move';
      employeeId: string;
      fromDate: string;
      fromPeriod: HotelSchedulePeriodNumber;
    };

const DND_MIME = 'application/x-hotel-schedule-emp';

const PERIOD_ACCENT_STYLES: Record<
  HotelSchedulePeriodNumber,
  {
    badgeBg: string;
    badgeText: string;
    rowAccent: string;
    chipBg: string;
    chipBorder: string;
  }
> = {
  1: {
    badgeBg: 'bg-[#FEF3C7]',
    badgeText: 'text-[#92400E]',
    rowAccent: 'border-s-4 border-s-[#D97706]',
    chipBg: 'bg-[#FFFBF2]',
    chipBorder: 'border-[#D97706]/30',
  },
  2: {
    badgeBg: 'bg-[#FDECE4]',
    badgeText: 'text-[#8C5338]',
    rowAccent: 'border-s-4 border-s-[#C58B6D]',
    chipBg: 'bg-[#FDF7F4]',
    chipBorder: 'border-[#C58B6D]/35',
  },
  3: {
    badgeBg: 'bg-[#E8ECF4]',
    badgeText: 'text-[#2D3F5E]',
    rowAccent: 'border-s-4 border-s-[#4A6084]',
    chipBg: 'bg-[#F4F6FA]',
    chipBorder: 'border-[#4A6084]/30',
  },
};

function parseDragPayload(event: DragEvent): DragPayload | null {
  const raw =
    event.dataTransfer.getData(DND_MIME) ||
    event.dataTransfer.getData('text/plain');
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DragPayload>;
    if (
      parsed.type === 'new' &&
      typeof parsed.employeeId === 'string' &&
      parsed.employeeId
    ) {
      return { type: 'new', employeeId: parsed.employeeId };
    }
    if (
      parsed.type === 'move' &&
      typeof parsed.employeeId === 'string' &&
      typeof parsed.fromDate === 'string' &&
      (parsed.fromPeriod === 1 ||
        parsed.fromPeriod === 2 ||
        parsed.fromPeriod === 3)
    ) {
      return {
        type: 'move',
        employeeId: parsed.employeeId,
        fromDate: parsed.fromDate,
        fromPeriod: parsed.fromPeriod,
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function HotelScheduleSection({
  hotel,
  ownerUid,
  employees,
  lang,
  t,
}: HotelScheduleSectionProps) {
  const todayKey = useMemo(() => toLocalDateKey(new Date()), []);
  const isRtl = lang === 'ar';

  const [viewType, setViewType] = useState<HotelScheduleViewType>('weekly');
  const [periodStartKey, setPeriodStartKey] = useState<string>(() =>
    getWeekStartDateKey(todayKey)
  );
  const [periods, setPeriods] = useState<HotelSchedulePeriod[]>(() =>
    createDefaultHotelSchedulePeriods(lang)
  );
  const [grid, setGrid] = useState<AssignmentGridMap>({});
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  // Loading & action states
  const [loadingSchedule, setLoadingSchedule] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copyingPrevWeek, setCopyingPrevWeek] = useState(false);
  const [repeatingMonth, setRepeatingMonth] = useState(false);

  // UI toggles & feedback
  const [editingPeriods, setEditingPeriods] = useState(false);
  const [repeatDayMenuOpen, setRepeatDayMenuOpen] = useState(false);
  const [repeatSourceDate, setRepeatSourceDate] = useState<string>('');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(
    null
  );
  const [dragOverCellKey, setDragOverCellKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  const dateKeys = useMemo(
    () =>
      viewType === 'weekly'
        ? getWeekDateKeys(periodStartKey)
        : getMonthDateKeys(periodStartKey),
    [viewType, periodStartKey]
  );

  const periodEndKey = useMemo(() => {
    if (dateKeys.length > 0) return dateKeys[dateKeys.length - 1];
    return viewType === 'weekly'
      ? addDaysToDateKey(periodStartKey, 6)
      : getMonthEndDateKey(periodStartKey);
  }, [dateKeys, periodStartKey, viewType]);

  const dateRangeLabel = useMemo(
    () => formatPeriodRangeLabel(viewType, periodStartKey, periodEndKey, lang),
    [viewType, periodStartKey, periodEndKey, lang]
  );

  // Keep repeatSourceDate synced to a valid day in the current view
  useEffect(() => {
    if (dateKeys.length > 0 && !dateKeys.includes(repeatSourceDate)) {
      setRepeatSourceDate(dateKeys[0]);
    }
  }, [dateKeys, repeatSourceDate]);

  // Load saved schedule from Firestore whenever hotel, viewType, or periodStartKey changes
  useEffect(() => {
    let cancelled = false;
    setLoadingSchedule(true);
    setConfirmClearOpen(false);
    setRepeatDayMenuOpen(false);

    getHotelSchedule({
      hotelId: hotel.id,
      viewType,
      periodStartKey,
      lang,
    })
      .then((doc) => {
        if (cancelled) return;
        if (doc) {
          setPeriods(sanitizePeriods(doc.periods, lang));
          setGrid(assignmentsToGridMap(doc.assignments));
          setLastUpdatedAt(doc.updatedAt ?? doc.createdAt);
        } else {
          setPeriods(createDefaultHotelSchedulePeriods(lang));
          setGrid({});
          setLastUpdatedAt(null);
        }
        setHasUnsavedChanges(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setFeedback({
          type: 'error',
          message:
            err instanceof Error ? err.message : t.hschedGenericError,
        });
      })
      .finally(() => {
        if (!cancelled) setLoadingSchedule(false);
      });

    return () => {
      cancelled = true;
    };
  }, [hotel.id, viewType, periodStartKey, lang, t.hschedGenericError]);

  const employeeById = useMemo(
    () => new Map(employees.map((e) => [e.id, e])),
    [employees]
  );

  // Sort employees active-first, then alphabetical, and apply search filter
  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sorted = [...employees].sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      return a.fullName.localeCompare(b.fullName, lang === 'ar' ? 'ar' : 'en');
    });
    if (!q) return sorted;
    return sorted.filter(
      (emp) =>
        emp.fullName.toLowerCase().includes(q) ||
        emp.jobTitle.toLowerCase().includes(q) ||
        emp.nationalId.toLowerCase().includes(q) ||
        emp.mobileNumber.toLowerCase().includes(q)
    );
  }, [employees, searchQuery, lang]);

  // Shift count per employee in current view
  const shiftCountByEmployee = useMemo(() => {
    const counts = new Map<string, number>();
    const allowedDates = new Set(dateKeys);
    for (const [cellKey, ids] of Object.entries(grid)) {
      const [date] = cellKey.split('__');
      if (!allowedDates.has(date)) continue;
      for (const id of ids) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    return counts;
  }, [grid, dateKeys]);

  // Total assignments across visible grid
  const totalAssignments = useMemo(() => {
    let total = 0;
    const allowedDates = new Set(dateKeys);
    for (const [cellKey, ids] of Object.entries(grid)) {
      const [date] = cellKey.split('__');
      if (allowedDates.has(date)) total += ids.length;
    }
    return total;
  }, [grid, dateKeys]);

  // Same-day multi-shift conflicts
  const conflicts = useMemo(
    () => findSameDayMultiShiftConflicts(grid, dateKeys),
    [grid, dateKeys]
  );

  const conflictLookup = useMemo(() => {
    const set = new Set<string>();
    for (const c of conflicts) {
      set.add(`${c.date}__${c.employeeId}`);
    }
    return set;
  }, [conflicts]);

  const showMessage = useCallback(
    (type: 'success' | 'info' | 'error', message: string) => {
      setFeedback({ type, message });
    },
    []
  );

  // View toggle & navigation
  const handleSwitchView = (nextView: HotelScheduleViewType) => {
    if (nextView === viewType) return;
    setFeedback(null);
    setViewType(nextView);
    if (nextView === 'monthly') {
      // Anchor on Wednesday of current week so month matches majority of days
      const anchor = addDaysToDateKey(periodStartKey, 3);
      setPeriodStartKey(getMonthStartDateKey(anchor));
    } else {
      // Anchor on today if in the currently viewed month, else 1st day of viewed month
      const target =
        todayKey.slice(0, 7) === periodStartKey.slice(0, 7)
          ? todayKey
          : periodStartKey;
      setPeriodStartKey(getWeekStartDateKey(target));
    }
  };

  const handleNavigate = (delta: -1 | 1) => {
    setFeedback(null);
    if (viewType === 'weekly') {
      setPeriodStartKey((prev) => addDaysToDateKey(prev, delta * 7));
    } else {
      setPeriodStartKey((prev) => shiftMonthStartDateKey(prev, delta));
    }
  };

  const handleJumpToday = () => {
    setFeedback(null);
    if (viewType === 'weekly') {
      setPeriodStartKey(getWeekStartDateKey(todayKey));
    } else {
      setPeriodStartKey(getMonthStartDateKey(todayKey));
    }
  };

  // Period editing handlers
  const handlePeriodChange = (
    periodNumber: HotelSchedulePeriodNumber,
    field: 'name' | 'startTime' | 'endTime',
    value: string
  ) => {
    setPeriods((prev) =>
      prev.map((p) =>
        p.periodNumber === periodNumber ? { ...p, [field]: value } : p
      )
    );
    setHasUnsavedChanges(true);
  };

  const handleResetPeriods = () => {
    setPeriods(createDefaultHotelSchedulePeriods(lang));
    setHasUnsavedChanges(true);
  };

  // Cell assignment mutations
  const assignEmployeeToCell = useCallback(
    (
      date: string,
      periodNumber: HotelSchedulePeriodNumber,
      employeeId: string
    ) => {
      setGrid((prev) => {
        const { nextGrid, added } = addEmployeeToCell(
          prev,
          date,
          periodNumber,
          employeeId
        );
        if (!added) {
          const empName = employeeById.get(employeeId)?.fullName ?? employeeId;
          showMessage(
            'info',
            t.hschedDuplicateInCellMsg.replace('{name}', empName)
          );
          return prev;
        }
        setHasUnsavedChanges(true);
        setFeedback(null);
        return nextGrid;
      });
    },
    [employeeById, showMessage, t.hschedDuplicateInCellMsg]
  );

  const handleRemoveFromCell = (
    date: string,
    periodNumber: HotelSchedulePeriodNumber,
    employeeId: string
  ) => {
    setGrid((prev) => removeEmployeeFromCell(prev, date, periodNumber, employeeId));
    setHasUnsavedChanges(true);
  };

  // Native HTML5 Drag & Drop handlers
  const handleEmployeeCardDragStart = (
    event: DragEvent<HTMLDivElement>,
    employeeId: string
  ) => {
    const payload: DragPayload = { type: 'new', employeeId };
    const serialized = JSON.stringify(payload);
    event.dataTransfer.setData(DND_MIME, serialized);
    event.dataTransfer.setData('text/plain', serialized);
    event.dataTransfer.effectAllowed = 'copy';
  };

  const handleChipDragStart = (
    event: DragEvent<HTMLDivElement>,
    employeeId: string,
    fromDate: string,
    fromPeriod: HotelSchedulePeriodNumber
  ) => {
    event.stopPropagation();
    const payload: DragPayload = {
      type: 'move',
      employeeId,
      fromDate,
      fromPeriod,
    };
    const serialized = JSON.stringify(payload);
    event.dataTransfer.setData(DND_MIME, serialized);
    event.dataTransfer.setData('text/plain', serialized);
    event.dataTransfer.effectAllowed = 'move';
  };

  const handleCellDragOver = (
    event: DragEvent<HTMLTableCellElement>,
    cellKey: string
  ) => {
    event.preventDefault();
    if (dragOverCellKey !== cellKey) {
      setDragOverCellKey(cellKey);
    }
  };

  const handleCellDragLeave = (cellKey: string) => {
    if (dragOverCellKey === cellKey) {
      setDragOverCellKey(null);
    }
  };

  const handleCellDrop = (
    event: DragEvent<HTMLTableCellElement>,
    targetDate: string,
    targetPeriod: HotelSchedulePeriodNumber
  ) => {
    event.preventDefault();
    setDragOverCellKey(null);
    const payload = parseDragPayload(event);
    if (!payload) return;

    if (payload.type === 'new') {
      assignEmployeeToCell(targetDate, targetPeriod, payload.employeeId);
      return;
    }

    if (
      payload.fromDate === targetDate &&
      payload.fromPeriod === targetPeriod
    ) {
      return;
    }

    setGrid((prev) => {
      const { nextGrid, moved } = moveEmployeeBetweenCells(
        prev,
        payload.fromDate,
        payload.fromPeriod,
        targetDate,
        targetPeriod,
        payload.employeeId
      );
      if (!moved) {
        const empName =
          employeeById.get(payload.employeeId)?.fullName ?? payload.employeeId;
        showMessage(
          'info',
          t.hschedDuplicateInCellMsg.replace('{name}', empName)
        );
        return prev;
      }
      setHasUnsavedChanges(true);
      setFeedback(null);
      return nextGrid;
    });
  };

  const handleCellClick = (
    targetDate: string,
    targetPeriod: HotelSchedulePeriodNumber
  ) => {
    if (!selectedEmployeeId) return;
    assignEmployeeToCell(targetDate, targetPeriod, selectedEmployeeId);
  };

  // Tool 1: Copy previous week into current week
  const handleCopyPreviousWeek = async () => {
    if (viewType !== 'weekly') return;
    setCopyingPrevWeek(true);
    setFeedback(null);
    try {
      const prevWeekStart = addDaysToDateKey(periodStartKey, -7);
      const prevDoc = await getHotelSchedule({
        hotelId: hotel.id,
        viewType: 'weekly',
        periodStartKey: prevWeekStart,
        lang,
      });
      if (!prevDoc || prevDoc.assignments.length === 0) {
        showMessage('info', t.hschedNoPrevWeekMsg);
        return;
      }
      const prevGrid = assignmentsToGridMap(prevDoc.assignments);
      const copied = copyWeekPatternToDates(
        prevGrid,
        prevWeekStart,
        periodStartKey
      );
      setGrid(copied);
      setPeriods(sanitizePeriods(prevDoc.periods, lang));
      setHasUnsavedChanges(true);
      showMessage('success', t.hschedCopiedPrevWeekMsg);
    } catch (err) {
      showMessage(
        'error',
        err instanceof Error ? err.message : t.hschedGenericError
      );
    } finally {
      setCopyingPrevWeek(false);
    }
  };

  // Tool 2: Repeat current week across remaining weeks of the month (saves both weekly & monthly docs)
  const handleRepeatWeekToRestOfMonth = async () => {
    if (viewType !== 'weekly') return;
    setRepeatingMonth(true);
    setFeedback(null);
    try {
      const cleanPeriods = sanitizePeriods(periods, lang);
      const {
        monthStartKey,
        monthEndKey,
        monthGrid,
        targetWeekStarts,
        weekGridsByStart,
      } = repeatWeekAcrossRemainingWeeksOfMonth(grid, periodStartKey);

      // Save each target week document (including the current week)
      for (const wkStart of targetWeekStarts) {
        const wkDates = new Set(getWeekDateKeys(wkStart));
        const wkEnd = addDaysToDateKey(wkStart, 6);
        const wkAssignments = gridMapToAssignments(
          weekGridsByStart[wkStart] ?? {},
          wkDates
        );
        await saveHotelSchedule({
          hotelId: hotel.id,
          ownerUid,
          viewType: 'weekly',
          periodStartKey: wkStart,
          periodEndKey: wkEnd,
          periods: cleanPeriods,
          assignments: wkAssignments,
          lang,
        });
      }

      // Preserve any earlier days in the month if a monthly doc already existed
      const existingMonthDoc = await getHotelSchedule({
        hotelId: hotel.id,
        viewType: 'monthly',
        periodStartKey: monthStartKey,
        lang,
      });
      const mergedMonthGrid: AssignmentGridMap = {};
      if (existingMonthDoc) {
        const existingMap = assignmentsToGridMap(existingMonthDoc.assignments);
        for (const [k, ids] of Object.entries(existingMap)) {
          const [d] = k.split('__');
          if (d < periodStartKey) {
            mergedMonthGrid[k] = ids;
          }
        }
      }
      for (const [k, ids] of Object.entries(monthGrid)) {
        mergedMonthGrid[k] = ids;
      }

      const allowedMonthDates = new Set(getMonthDateKeys(monthStartKey));
      await saveHotelSchedule({
        hotelId: hotel.id,
        ownerUid,
        viewType: 'monthly',
        periodStartKey: monthStartKey,
        periodEndKey: monthEndKey,
        periods: cleanPeriods,
        assignments: gridMapToAssignments(mergedMonthGrid, allowedMonthDates),
        lang,
      });

      setHasUnsavedChanges(false);
      setLastUpdatedAt(new Date());
      showMessage(
        'success',
        t.hschedRepeatedWeekToMonthMsg.replace(
          '{count}',
          String(targetWeekStarts.length)
        )
      );
    } catch (err) {
      showMessage(
        'error',
        err instanceof Error ? err.message : t.hschedGenericError
      );
    } finally {
      setRepeatingMonth(false);
    }
  };

  // Tool 3: Repeat a single day across the rest of its week
  const handleRepeatDay = (sourceDate: string) => {
    if (!sourceDate) return;
    const targetWeekDates =
      viewType === 'weekly'
        ? dateKeys
        : getWeekDateKeys(getWeekStartDateKey(sourceDate)).filter((d) =>
            dateKeys.includes(d)
          );
    setGrid((prev) => repeatDayAcrossWeek(prev, sourceDate, targetWeekDates));
    setHasUnsavedChanges(true);
    setRepeatDayMenuOpen(false);
    const dayLabel = `${getWeekdayLabel(sourceDate, lang)} (${formatShortDateLabel(sourceDate)})`;
    showMessage('success', t.hschedRepeatedDayMsg.replace('{day}', dayLabel));
  };

  // Tool 4: Clear schedule (with inline confirmation)
  const handleConfirmClear = () => {
    setGrid({});
    setHasUnsavedChanges(true);
    setConfirmClearOpen(false);
    showMessage('info', t.hschedClearedMsg);
  };

  // Save current view to Firestore (`hotelSchedules`)
  const handleSaveSchedule = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const cleanPeriods = sanitizePeriods(periods, lang);
      const allowedDates = new Set(dateKeys);
      const assignments = gridMapToAssignments(grid, allowedDates);
      const savedDoc = await saveHotelSchedule({
        hotelId: hotel.id,
        ownerUid,
        viewType,
        periodStartKey,
        periodEndKey,
        periods: cleanPeriods,
        assignments,
        lang,
      });
      setPeriods(savedDoc.periods);
      setLastUpdatedAt(savedDoc.updatedAt ?? new Date());
      setHasUnsavedChanges(false);
      showMessage('success', t.hschedSavedSuccessMsg);
    } catch (err) {
      showMessage(
        'error',
        err instanceof Error ? err.message : t.hschedGenericError
      );
    } finally {
      setSaving(false);
    }
  };

  const handlePrint = () => {
    if (typeof window !== 'undefined') {
      window.print();
    }
  };

  const handleExportExcel = () => {
    exportHotelScheduleToExcel({
      hotelName: hotel.name,
      viewType,
      periodStartKey,
      periodEndKey,
      dateKeys,
      periods,
      grid,
      employees,
      lang,
    });
  };

  const selectedEmployee = selectedEmployeeId
    ? employeeById.get(selectedEmployeeId) ?? null
    : null;

  const formattedLastUpdated = lastUpdatedAt
    ? lastUpdatedAt.toLocaleString(
        lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-US',
        {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }
      )
    : null;

  const getPeriodBadgeLabel = (num: HotelSchedulePeriodNumber) => {
    if (num === 1) return t.hschedPeriodBadge1;
    if (num === 2) return t.hschedPeriodBadge2;
    return t.hschedPeriodBadge3;
  };

  return (
    <div className="space-y-4">
      {/* Top Header: Hotel Name + 3 Fixed Shift Periods */}
      <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4 shadow-xs sm:p-5 print:hidden">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#2C2C2C] text-[#E8A588]">
                <Building2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-base font-bold text-[#2C2C2C] sm:text-lg">
                  {hotel.name}
                </h3>
                <p className="text-xs text-[#685F58]">{t.hschedSubtitle}</p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setEditingPeriods((v) => !v)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors ${
                editingPeriods
                  ? 'border-[#2C2C2C] bg-[#2C2C2C] text-[#FAF7F2]'
                  : 'border-[#2C2C2C]/15 bg-[#FAF7F2] text-[#2C2C2C] hover:bg-[#E8A588]/20'
              }`}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {editingPeriods
                  ? t.hschedClosePeriodsBtn
                  : t.hschedEditPeriodsBtn}
              </span>
            </button>
          </div>
        </div>

        {/* 3 Fixed Shift Periods Summary / Inline Editor */}
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          {periods.map((period) => {
            const style = PERIOD_ACCENT_STYLES[period.periodNumber];
            return (
              <div
                key={period.periodNumber}
                className={`rounded-xl border border-[#2C2C2C]/10 bg-[#FAF7F2]/70 p-3 ${style.rowAccent}`}
              >
                {!editingPeriods ? (
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold ${style.badgeBg} ${style.badgeText}`}
                      >
                        {getPeriodBadgeLabel(period.periodNumber)}
                      </span>
                      <p className="mt-1.5 truncate text-sm font-bold text-[#2C2C2C]">
                        {period.name}
                      </p>
                    </div>
                    <div
                      dir="ltr"
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#2C2C2C]/10 bg-[#FFFFFF] px-2.5 py-1 text-xs font-semibold tabular-nums text-[#685F58]"
                    >
                      <Clock className="h-3.5 w-3.5 text-[#8C5338]" aria-hidden="true" />
                      <span>
                        {period.startTime} – {period.endTime}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span
                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold ${style.badgeBg} ${style.badgeText}`}
                      >
                        {getPeriodBadgeLabel(period.periodNumber)}
                      </span>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-[#685F58]">
                        {t.hschedPeriodNameLabel}
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={period.name}
                        onChange={(e) =>
                          handlePeriodChange(
                            period.periodNumber,
                            'name',
                            e.target.value
                          )
                        }
                        className="min-h-[38px] w-full rounded-lg border border-[#2C2C2C]/15 bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-semibold text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-[#685F58]">
                          {t.hschedPeriodStartLabel}
                        </label>
                        <input
                          type="time"
                          dir="ltr"
                          value={period.startTime}
                          onChange={(e) =>
                            handlePeriodChange(
                              period.periodNumber,
                              'startTime',
                              e.target.value
                            )
                          }
                          className="min-h-[38px] w-full rounded-lg border border-[#2C2C2C]/15 bg-[#FFFFFF] px-2 py-1 text-xs font-semibold tabular-nums text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-[#685F58]">
                          {t.hschedPeriodEndLabel}
                        </label>
                        <input
                          type="time"
                          dir="ltr"
                          value={period.endTime}
                          onChange={(e) =>
                            handlePeriodChange(
                              period.periodNumber,
                              'endTime',
                              e.target.value
                            )
                          }
                          className="min-h-[38px] w-full rounded-lg border border-[#2C2C2C]/15 bg-[#FFFFFF] px-2 py-1 text-xs font-semibold tabular-nums text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {editingPeriods && (
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={handleResetPeriods}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#685F58] hover:text-[#2C2C2C]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.hschedResetPeriodsBtn}</span>
            </button>
          </div>
        )}
      </div>

      {/* Controls Bar: Weekly/Monthly Toggle, Date Nav, Repeat Tools, Save & Export */}
      <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4 shadow-xs print:hidden">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          {/* Left Group: View Toggle + Date Navigation */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Weekly / Monthly Switch */}
            <div
              role="group"
              aria-label={t.mgmtTabScheduleDist}
              className="inline-flex rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2] p-1"
            >
              <button
                type="button"
                onClick={() => handleSwitchView('weekly')}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                  viewType === 'weekly'
                    ? 'bg-[#2C2C2C] text-[#FAF7F2]'
                    : 'text-[#685F58] hover:text-[#2C2C2C]'
                }`}
              >
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.hschedViewWeekly}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchView('monthly')}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                  viewType === 'monthly'
                    ? 'bg-[#2C2C2C] text-[#FAF7F2]'
                    : 'text-[#685F58] hover:text-[#2C2C2C]'
                }`}
              >
                <CalendarRange className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.hschedViewMonthly}</span>
              </button>
            </div>

            {/* Prev / Today / Next */}
            <div className="inline-flex items-center gap-1 rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2] p-1">
              <button
                type="button"
                onClick={() => handleNavigate(-1)}
                aria-label={t.hschedPrevPeriod}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#2C2C2C] hover:bg-[#FFFFFF]"
              >
                {isRtl ? (
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{t.hschedPrevPeriod}</span>
              </button>
              <button
                type="button"
                onClick={handleJumpToday}
                className="min-h-[36px] rounded-lg px-2.5 py-1.5 text-xs font-bold text-[#8C5338] hover:bg-[#FFFFFF]"
              >
                {t.hschedTodayBtn}
              </button>
              <button
                type="button"
                onClick={() => handleNavigate(1)}
                aria-label={t.hschedNextPeriod}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-[#2C2C2C] hover:bg-[#FFFFFF]"
              >
                <span>{t.hschedNextPeriod}</span>
                {isRtl ? (
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>

            {/* Date Range Display */}
            <div
              dir="ltr"
              className="inline-flex min-h-[38px] items-center rounded-xl border border-[#C58B6D]/30 bg-[#FDF7F4] px-3 py-1.5 text-xs font-bold tabular-nums text-[#8C5338]"
            >
              {dateRangeLabel}
            </div>
          </div>

          {/* Right Group: Save, Print, Export */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 py-2 text-xs font-bold text-[#2C2C2C] hover:bg-[#FAF7F2]"
            >
              <Printer className="h-3.5 w-3.5 text-[#8C5338]" aria-hidden="true" />
              <span>{t.hschedPrintBtn}</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#2E6B47]/25 bg-[#2E6B47]/10 px-3 py-2 text-xs font-bold text-[#2E6B47] hover:bg-[#2E6B47]/15"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.hschedExportExcelBtn}</span>
            </button>
            <button
              type="button"
              disabled={saving || loadingSchedule}
              onClick={handleSaveSchedule}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#2C2C2C] px-4 py-2 text-xs font-bold text-[#FAF7F2] transition-opacity hover:opacity-95 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-3.5 w-3.5 text-[#E8A588]" aria-hidden="true" />
              )}
              <span>{saving ? t.hschedSavingBtn : t.hschedSaveBtn}</span>
            </button>
          </div>
        </div>

        {/* Repeat & Clear Quick Tools Row */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#2C2C2C]/10 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            {viewType === 'weekly' && (
              <>
                <button
                  type="button"
                  disabled={copyingPrevWeek || loadingSchedule}
                  onClick={handleCopyPreviousWeek}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#2C2C2C]/15 bg-[#FAF7F2] px-3 py-1.5 text-xs font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20 disabled:opacity-60"
                >
                  {copyingPrevWeek ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-[#8C5338]" aria-hidden="true" />
                  )}
                  <span>
                    {copyingPrevWeek
                      ? t.hschedCopyPrevWeekLoading
                      : t.hschedCopyPrevWeekBtn}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={repeatingMonth || loadingSchedule}
                  onClick={handleRepeatWeekToRestOfMonth}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#8C5338]/30 bg-[#FDF7F4] px-3 py-1.5 text-xs font-semibold text-[#8C5338] hover:bg-[#E8A588]/25 disabled:opacity-60"
                >
                  {repeatingMonth ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {repeatingMonth
                      ? t.hschedRepeatingMonthBtn
                      : t.hschedRepeatWeekToMonthBtn}
                  </span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setRepeatDayMenuOpen((v) => !v);
                setConfirmClearOpen(false);
              }}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                repeatDayMenuOpen
                  ? 'border-[#2C2C2C] bg-[#2C2C2C] text-[#FAF7F2]'
                  : 'border-[#2C2C2C]/15 bg-[#FAF7F2] text-[#2C2C2C] hover:bg-[#E8A588]/20'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.hschedRepeatDayBtn}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setConfirmClearOpen((v) => !v);
                setRepeatDayMenuOpen(false);
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#9E3B33]/25 bg-[#9E3B33]/5 px-3 py-1.5 text-xs font-semibold text-[#9E3B33] hover:bg-[#9E3B33]/15"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.hschedClearScheduleBtn}</span>
            </button>
          </div>

          {/* Save Status & Count Metadata */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#685F58]">
            <span className="rounded-md bg-[#FAF7F2] px-2 py-1 tabular-nums">
              {t.hschedTotalAssignedLabel}: {totalAssignments}
            </span>
            {hasUnsavedChanges ? (
              <span className="rounded-md bg-[#FEF3C7] px-2 py-1 text-[#92400E]">
                {t.hschedUnsavedBadge}
              </span>
            ) : formattedLastUpdated ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-[#2E6B47]/10 px-2 py-1 text-[#2E6B47]">
                <Check className="h-3 w-3" aria-hidden="true" />
                <span>
                  {t.hschedLastUpdatedLabel}: {formattedLastUpdated}
                </span>
              </span>
            ) : null}
          </div>
        </div>

        {/* Inline Repeat-Day Selector Bar */}
        {repeatDayMenuOpen && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#C58B6D]/35 bg-[#FDF7F4] p-3">
            <span className="text-xs font-bold text-[#2C2C2C]">
              {t.hschedRepeatDayTitle}:
            </span>
            <select
              value={repeatSourceDate}
              onChange={(e) => setRepeatSourceDate(e.target.value)}
              className="min-h-[36px] rounded-lg border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 py-1 text-xs font-semibold text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
            >
              {dateKeys.map((dk) => (
                <option key={dk} value={dk}>
                  {getWeekdayLabel(dk, lang)} — {dk}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleRepeatDay(repeatSourceDate)}
              className="min-h-[36px] rounded-lg bg-[#2C2C2C] px-3.5 py-1.5 text-xs font-bold text-[#FAF7F2]"
            >
              {t.hschedRepeatDayApplyBtn}
            </button>
            <button
              type="button"
              onClick={() => setRepeatDayMenuOpen(false)}
              className="min-h-[36px] rounded-lg border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#685F58]"
            >
              {t.hschedClearConfirmCancel}
            </button>
          </div>
        )}

        {/* Inline Clear Confirmation Banner */}
        {confirmClearOpen && (
          <div
            role="alert"
            className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 p-3"
          >
            <span className="text-xs font-bold text-[#9E3B33]">
              {t.hschedClearConfirmMsg}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleConfirmClear}
                className="min-h-[36px] rounded-lg bg-[#9E3B33] px-3.5 py-1.5 text-xs font-bold text-[#FFFFFF]"
              >
                {t.hschedClearConfirmYes}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="min-h-[36px] rounded-lg border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#2C2C2C]"
              >
                {t.hschedClearConfirmCancel}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold print:hidden ${
            feedback.type === 'success'
              ? 'border-[#2E6B47]/30 bg-[#2E6B47]/10 text-[#2E6B47]'
              : feedback.type === 'error'
                ? 'border-[#9E3B33]/30 bg-[#9E3B33]/10 text-[#9E3B33]'
                : 'border-[#C58B6D]/35 bg-[#FDF7F4] text-[#8C5338]'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded-md p-1 hover:bg-[#2C2C2C]/10"
            aria-label={t.hschedClearSelectionBtn}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Same-day Multi-Shift Conflict Warning Banner */}
      {conflicts.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-[#D97706]/40 bg-[#FEF3C7]/70 p-3.5 text-xs text-[#92400E] print:hidden"
        >
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />
            <span>
              {t.hschedConflictTitle.replace('{count}', String(conflicts.length))}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {conflicts.slice(0, 12).map((c) => {
              const name = employeeById.get(c.employeeId)?.fullName ?? c.employeeId;
              return (
                <span
                  key={`${c.date}_${c.employeeId}`}
                  className="inline-flex items-center gap-1 rounded-md border border-[#D97706]/30 bg-[#FFFFFF]/80 px-2 py-0.5 text-[11px] font-semibold text-[#92400E]"
                >
                  {t.hschedConflictItem
                    .replace('{name}', name)
                    .replace('{date}', formatShortDateLabel(c.date))}
                </span>
              );
            })}
          </div>
        </div>
      )}

      {/* Mobile / Tap-to-Assign Selected Employee Banner */}
      {selectedEmployee && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#8C5338] bg-[#2C2C2C] px-4 py-2.5 text-xs font-bold text-[#FAF7F2] print:hidden">
          <span>
            {t.hschedTapSelectedBanner.replace(
              '{name}',
              selectedEmployee.fullName
            )}
          </span>
          <button
            type="button"
            onClick={() => setSelectedEmployeeId(null)}
            className="inline-flex items-center gap-1 rounded-lg bg-[#E8A588] px-2.5 py-1 text-xs font-bold text-[#2C2C2C]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.hschedClearSelectionBtn}</span>
          </button>
        </div>
      )}

      {/* Main Split Layout: Side Panel (Employees) + Schedule Grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 print:hidden">
        {/* Side Panel: Draggable Employee Cards + Search */}
        <aside className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4 shadow-xs lg:col-span-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Users className="h-4 w-4 text-[#8C5338]" aria-hidden="true" />
              <h4 className="text-sm font-bold text-[#2C2C2C]">
                {t.hschedEmployeesPanelTitle}
              </h4>
            </div>
            <span className="rounded-md bg-[#FAF7F2] px-2 py-0.5 text-xs font-bold tabular-nums text-[#8C5338]">
              {filteredEmployees.length}
            </span>
          </div>

          <p className="mt-1.5 text-[11px] leading-relaxed text-[#685F58]">
            {t.hschedDragHint}
          </p>

          {/* Search Box */}
          <div className="relative mt-3">
            <Search
              className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#685F58]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.hschedEmployeesSearchPlaceholder}
              className="min-h-[40px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2] py-1.5 pe-3 ps-8 text-xs text-[#2C2C2C] placeholder:text-[#685F58]/70 focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
            />
          </div>

          {/* Employee Cards List */}
          <div className="mt-3 max-h-[520px] space-y-2 overflow-y-auto pe-0.5">
            {employees.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#2C2C2C]/15 bg-[#FAF7F2] p-4 text-center text-xs text-[#685F58]">
                {t.hschedEmployeesEmpty}
              </p>
            ) : filteredEmployees.length === 0 ? (
              <p className="rounded-xl border border-dashed border-[#2C2C2C]/15 bg-[#FAF7F2] p-4 text-center text-xs text-[#685F58]">
                {t.hschedEmployeesNoMatch}
              </p>
            ) : (
              filteredEmployees.map((emp) => {
                const isSelected = selectedEmployeeId === emp.id;
                const assignedCount = shiftCountByEmployee.get(emp.id) ?? 0;
                return (
                  <div
                    key={emp.id}
                    draggable
                    onDragStart={(e) => handleEmployeeCardDragStart(e, emp.id)}
                    onClick={() =>
                      setSelectedEmployeeId((prev) =>
                        prev === emp.id ? null : emp.id
                      )
                    }
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedEmployeeId((prev) =>
                          prev === emp.id ? null : emp.id
                        );
                      }
                    }}
                    className={`group flex cursor-grab items-center justify-between gap-2 rounded-xl border p-2.5 transition-all active:cursor-grabbing ${
                      isSelected
                        ? 'border-[#2C2C2C] bg-[#2C2C2C] text-[#FAF7F2] shadow-sm'
                        : 'border-[#2C2C2C]/12 bg-[#FAF7F2]/80 text-[#2C2C2C] hover:border-[#C58B6D] hover:bg-[#FFFFFF]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <GripVertical
                        className={`h-4 w-4 shrink-0 ${
                          isSelected ? 'text-[#E8A588]' : 'text-[#685F58]/60'
                        }`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-xs font-bold">
                            {emp.fullName}
                          </p>
                          {!emp.isActive && (
                            <span
                              className={`shrink-0 rounded px-1 py-0.5 text-[10px] font-semibold ${
                                isSelected
                                  ? 'bg-[#FAF7F2]/20 text-[#FAF7F2]'
                                  : 'bg-[#2C2C2C]/10 text-[#685F58]'
                              }`}
                            >
                              {t.hschedInactiveTag}
                            </span>
                          )}
                        </div>
                        {emp.jobTitle && (
                          <p
                            className={`truncate text-[11px] ${
                              isSelected
                                ? 'text-[#FAF7F2]/75'
                                : 'text-[#685F58]'
                            }`}
                          >
                            {emp.jobTitle}
                          </p>
                        )}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                        isSelected
                          ? 'bg-[#E8A588] text-[#2C2C2C]'
                          : assignedCount > 0
                            ? 'bg-[#2E6B47]/10 text-[#2E6B47]'
                            : 'bg-[#2C2C2C]/5 text-[#685F58]'
                      }`}
                    >
                      {assignedCount}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Schedule Grid (Rows = 3 Periods, Columns = Days) */}
        <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-3 shadow-xs sm:p-4 lg:col-span-9">
          {loadingSchedule ? (
            <div className="flex min-h-[320px] flex-col items-center justify-center gap-2 text-xs font-semibold text-[#685F58]">
              <Loader2 className="h-6 w-6 animate-spin text-[#8C5338]" aria-hidden="true" />
              <span>{t.hschedLoadingMsg}</span>
            </div>
          ) : (
            <div className="overflow-x-auto pb-2">
              <table className="w-full border-separate border-spacing-0 text-start">
                <thead>
                  <tr>
                    <th
                      scope="col"
                      className="sticky start-0 z-20 min-w-[175px] border-b border-e border-[#2C2C2C]/12 bg-[#FAF7F2] px-3 py-3 text-start text-xs font-bold text-[#2C2C2C]"
                    >
                      {t.hschedPeriodColHeader}
                    </th>
                    {dateKeys.map((dk) => {
                      const isToday = dk === todayKey;
                      return (
                        <th
                          key={dk}
                          scope="col"
                          className={`min-w-[138px] border-b border-e border-[#2C2C2C]/10 px-2.5 py-2.5 text-center align-top ${
                            isToday ? 'bg-[#FDF3EC]' : 'bg-[#FAF7F2]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-bold text-[#2C2C2C]">
                              {getWeekdayLabel(dk, lang, viewType === 'monthly')}
                            </span>
                            {viewType === 'weekly' && (
                              <button
                                type="button"
                                onClick={() => handleRepeatDay(dk)}
                                title={t.hschedRepeatThisDayTooltip}
                                aria-label={t.hschedRepeatThisDayTooltip}
                                className="rounded-md p-1 text-[#685F58] hover:bg-[#2C2C2C]/10 hover:text-[#2C2C2C]"
                              >
                                <Repeat className="h-3 w-3" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                          <div
                            dir="ltr"
                            className={`mt-0.5 text-[11px] font-semibold tabular-nums ${
                              isToday ? 'text-[#8C5338]' : 'text-[#685F58]'
                            }`}
                          >
                            {formatShortDateLabel(dk)}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {periods.map((period) => {
                    const style = PERIOD_ACCENT_STYLES[period.periodNumber];
                    return (
                      <tr key={period.periodNumber}>
                        {/* Sticky Period Row Header */}
                        <th
                          scope="row"
                          className={`sticky start-0 z-10 border-b border-e border-[#2C2C2C]/12 bg-[#FFFFFF] px-3 py-3 text-start align-top ${style.rowAccent}`}
                        >
                          <span
                            className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-bold ${style.badgeBg} ${style.badgeText}`}
                          >
                            {getPeriodBadgeLabel(period.periodNumber)}
                          </span>
                          <div className="mt-1.5 text-xs font-bold leading-snug text-[#2C2C2C]">
                            {period.name}
                          </div>
                          <div
                            dir="ltr"
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums text-[#685F58]"
                          >
                            <Clock className="h-3 w-3 text-[#8C5338]" aria-hidden="true" />
                            <span>
                              {period.startTime} – {period.endTime}
                            </span>
                          </div>
                        </th>

                        {/* Day Cells */}
                        {dateKeys.map((dk) => {
                          const cellKey = makeCellKey(dk, period.periodNumber);
                          const assignedIds = grid[cellKey] ?? [];
                          const isDragOver = dragOverCellKey === cellKey;
                          const isToday = dk === todayKey;

                          return (
                            <td
                              key={cellKey}
                              onDragOver={(e) => handleCellDragOver(e, cellKey)}
                              onDragLeave={() => handleCellDragLeave(cellKey)}
                              onDrop={(e) =>
                                handleCellDrop(e, dk, period.periodNumber)
                              }
                              onClick={() =>
                                handleCellClick(dk, period.periodNumber)
                              }
                              className={`min-h-[108px] border-b border-e border-[#2C2C2C]/10 p-2 align-top transition-colors ${
                                isDragOver
                                  ? 'bg-[#E8A588]/25 ring-2 ring-inset ring-[#8C5338]'
                                  : selectedEmployeeId
                                    ? 'cursor-pointer bg-[#FFFFFF] hover:bg-[#FDF7F4]'
                                    : isToday
                                      ? 'bg-[#FFFDFB]'
                                      : 'bg-[#FFFFFF]'
                              }`}
                            >
                              {/* Cell Count Header */}
                              <div className="mb-1.5 flex items-center justify-between gap-1">
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                                    assignedIds.length > 0
                                      ? 'bg-[#2C2C2C]/8 text-[#2C2C2C]'
                                      : 'text-[#685F58]/50'
                                  }`}
                                >
                                  {assignedIds.length} {t.hschedCellCountLabel}
                                </span>
                              </div>

                              {/* Assigned Employee Chips */}
                              <div className="min-h-[68px] space-y-1.5">
                                {assignedIds.length === 0 ? (
                                  <div className="flex min-h-[60px] items-center justify-center rounded-lg border border-dashed border-[#2C2C2C]/12 px-2 py-2 text-center text-[11px] text-[#685F58]/55">
                                    {selectedEmployeeId
                                      ? t.hschedCellTapHint
                                      : t.hschedCellEmptyHint}
                                  </div>
                                ) : (
                                  assignedIds.map((empId) => {
                                    const emp = employeeById.get(empId);
                                    const hasConflict = conflictLookup.has(
                                      `${dk}__${empId}`
                                    );
                                    return (
                                      <div
                                        key={empId}
                                        draggable
                                        onDragStart={(e) =>
                                          handleChipDragStart(
                                            e,
                                            empId,
                                            dk,
                                            period.periodNumber
                                          )
                                        }
                                        onClick={(e) => e.stopPropagation()}
                                        title={
                                          hasConflict
                                            ? t.hschedConflictChipHint
                                            : emp?.fullName ?? empId
                                        }
                                        className={`flex cursor-grab items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-bold active:cursor-grabbing ${
                                          hasConflict
                                            ? 'border-[#D97706] bg-[#FEF3C7] text-[#92400E]'
                                            : `${style.chipBorder} ${style.chipBg} text-[#2C2C2C]`
                                        }`}
                                      >
                                        <span className="flex min-w-0 items-center gap-1">
                                          {hasConflict && (
                                            <AlertTriangle
                                              className="h-3 w-3 shrink-0 text-[#B45309]"
                                              aria-hidden="true"
                                            />
                                          )}
                                          <span className="truncate">
                                            {emp?.fullName ?? empId}
                                          </span>
                                        </span>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleRemoveFromCell(
                                              dk,
                                              period.periodNumber,
                                              empId
                                            );
                                          }}
                                          aria-label={t.hschedRemoveEmpAria}
                                          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded hover:bg-[#9E3B33]/15 hover:text-[#9E3B33]"
                                        >
                                          <X className="h-3 w-3" aria-hidden="true" />
                                        </button>
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Print-Only Clean Schedule Sheet */}
      <div className="hidden print:block">
        <div className="mb-4 border-b border-[#2C2C2C]/20 pb-2">
          <h2 className="text-lg font-bold text-[#2C2C2C]">
            {hotel.name} — {t.mgmtTabScheduleDist}
          </h2>
          <p className="text-xs text-[#685F58]" dir="ltr">
            {dateRangeLabel}
          </p>
        </div>
        <table className="w-full border-collapse border border-[#2C2C2C]/30 text-xs">
          <thead>
            <tr>
              <th className="border border-[#2C2C2C]/30 bg-[#FAF7F2] p-2 text-start">
                {t.hschedPeriodColHeader}
              </th>
              {dateKeys.map((dk) => (
                <th
                  key={`print_${dk}`}
                  className="border border-[#2C2C2C]/30 bg-[#FAF7F2] p-1.5 text-center"
                >
                  <div>{getWeekdayLabel(dk, lang, true)}</div>
                  <div dir="ltr" className="text-[10px]">
                    {formatShortDateLabel(dk)}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {periods.map((period) => (
              <tr key={`print_row_${period.periodNumber}`}>
                <td className="border border-[#2C2C2C]/30 p-2 font-bold">
                  <div>{period.name}</div>
                  <div dir="ltr" className="text-[10px] font-normal text-[#685F58]">
                    {period.startTime} – {period.endTime}
                  </div>
                </td>
                {dateKeys.map((dk) => {
                  const ids = grid[makeCellKey(dk, period.periodNumber)] ?? [];
                  return (
                    <td
                      key={`print_cell_${period.periodNumber}_${dk}`}
                      className="border border-[#2C2C2C]/30 p-1.5 align-top"
                    >
                      {ids.length === 0 ? (
                        <span className="text-[#685F58]">—</span>
                      ) : (
                        <div className="space-y-0.5">
                          {ids.map((id) => (
                            <div key={id}>
                              {employeeById.get(id)?.fullName ?? id}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
