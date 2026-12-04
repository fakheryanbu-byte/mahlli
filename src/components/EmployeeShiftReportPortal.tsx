import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  FileText,
  Loader2,
  Lock,
  MessageCircle,
  Send,
  UserCheck,
  Wallet,
} from 'lucide-react';
import type { TranslationKeys } from '../i18n/ar';
import {
  createShiftReport,
  MAX_SHIFT_AMOUNT,
  MAX_SHIFT_CONTRACTS,
  MAX_SHIFT_NAME_LENGTH,
  MAX_SHIFT_TEXT_LENGTH,
} from '../services/shiftReports';
import type {
  EmployeeShiftReportRecord,
  EmployeeShiftType,
  HotelEmployeeRecord,
  HotelWithPrivate,
  Language,
  ShiftReportTasks,
} from '../types/guest';
import { toLocalDateKey } from '../utils/attendanceRules';
import { sanitizeDecimalPriceInput, toAsciiDigits } from '../utils/documentRules';
import {
  buildShiftReportWhatsAppUrl,
  formatShiftReportAmount,
  getWeekdayNameForDateKey,
} from '../utils/shiftReportWhatsApp';
import { ShiftReportsHistorySection } from './ShiftReportsHistorySection';

interface EmployeeShiftReportPortalProps {
  hotel: HotelWithPrivate;
  ownerUid: string;
  employees: HotelEmployeeRecord[];
  shiftReports: EmployeeShiftReportRecord[];
  loadError: string | null;
  lang: Language;
  t: TranslationKeys;
}

const CUSTOM_EMPLOYEE_VALUE = '__custom__';

function detectDefaultShiftType(): EmployeeShiftType {
  const hour = new Date().getHours();
  if (hour >= 7 && hour < 15) return 'morning';
  if (hour >= 15 && hour < 23) return 'evening';
  return 'night';
}

function sanitizeIntegerInput(raw: string): string {
  const ascii = toAsciiDigits(raw);
  const digits = ascii.replace(/[^0-9]/g, '');
  if (!digits) return '';
  const num = Math.min(MAX_SHIFT_CONTRACTS, parseInt(digits, 10));
  return Number.isFinite(num) ? String(num) : '';
}

function parseNumericValue(raw: string): number {
  const cleaned = toAsciiDigits(raw).trim();
  if (!cleaned) return 0;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.min(MAX_SHIFT_AMOUNT, Math.round(num * 100) / 100);
}

const INITIAL_TASKS: ShiftReportTasks = {
  contactBookingGuests: false,
  followUpRoomCleaning: false,
  followUpStaffUniforms: false,
  receivedCustody: false,
};

export function EmployeeShiftReportPortal({
  hotel,
  ownerUid,
  employees,
  shiftReports,
  loadError,
  lang,
  t,
}: EmployeeShiftReportPortalProps) {
  // Automatic live date & weekday — cannot be changed by user
  const [autoDateKey, setAutoDateKey] = useState(() => toLocalDateKey(new Date()));
  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = toLocalDateKey(new Date());
      setAutoDateKey((prev) => (prev === next ? prev : next));
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const autoWeekdayName = useMemo(
    () => getWeekdayNameForDateKey(autoDateKey, lang),
    [autoDateKey, lang]
  );

  const activeEmployees = useMemo(
    () =>
      employees
        .filter((e) => e.isActive)
        .sort((a, b) => a.fullName.localeCompare(b.fullName)),
    [employees]
  );

  // Form state
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(() =>
    activeEmployees[0]?.id ?? CUSTOM_EMPLOYEE_VALUE
  );
  const [customEmployeeName, setCustomEmployeeName] = useState('');
  const [shiftType, setShiftType] = useState<EmployeeShiftType>(detectDefaultShiftType);
  const [contractsInput, setContractsInput] = useState('');
  const [cashInput, setCashInput] = useState('');
  const [networkInput, setNetworkInput] = useState('');
  const [tasks, setTasks] = useState<ShiftReportTasks>({ ...INITIAL_TASKS });
  const [custodyAmountInput, setCustodyAmountInput] = useState('');
  const [custodyFromEmployee, setCustodyFromEmployee] = useState('');
  const [handoverTasks, setHandoverTasks] = useState('');
  const [nextEmployeeName, setNextEmployeeName] = useState('');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lastSubmittedReport, setLastSubmittedReport] =
    useState<EmployeeShiftReportRecord | null>(null);

  // Keep selectedEmployeeId synced when employees load for the first time
  useEffect(() => {
    if (
      selectedEmployeeId === CUSTOM_EMPLOYEE_VALUE &&
      !customEmployeeName.trim() &&
      activeEmployees.length > 0
    ) {
      setSelectedEmployeeId(activeEmployees[0].id);
    }
  }, [activeEmployees, selectedEmployeeId, customEmployeeName]);

  const cashValue = useMemo(() => parseNumericValue(cashInput), [cashInput]);
  const networkValue = useMemo(() => parseNumericValue(networkInput), [networkInput]);
  const totalRevenue = useMemo(
    () => Math.round((cashValue + networkValue) * 100) / 100,
    [cashValue, networkValue]
  );

  const resetForm = () => {
    setSelectedEmployeeId(activeEmployees[0]?.id ?? CUSTOM_EMPLOYEE_VALUE);
    setCustomEmployeeName('');
    setShiftType(detectDefaultShiftType());
    setContractsInput('');
    setCashInput('');
    setNetworkInput('');
    setTasks({ ...INITIAL_TASKS });
    setCustodyAmountInput('');
    setCustodyFromEmployee('');
    setHandoverTasks('');
    setNextEmployeeName('');
    setNotes('');
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setLastSubmittedReport(null);

    const matchedEmployee =
      selectedEmployeeId !== CUSTOM_EMPLOYEE_VALUE
        ? activeEmployees.find((emp) => emp.id === selectedEmployeeId) ?? null
        : null;
    const resolvedEmployeeName = (
      matchedEmployee ? matchedEmployee.fullName : customEmployeeName
    ).trim();

    if (!resolvedEmployeeName) {
      setFormError(t.shiftReportErrEmployeeRequired);
      return;
    }

    const liveDateKey = toLocalDateKey(new Date());
    setAutoDateKey(liveDateKey);

    const contractsCount = contractsInput.trim()
      ? Math.min(
          MAX_SHIFT_CONTRACTS,
          Math.max(0, parseInt(toAsciiDigits(contractsInput), 10) || 0)
        )
      : 0;
    const custodyAmount = parseNumericValue(custodyAmountInput);

    const payload = {
      employeeId: matchedEmployee?.id ?? null,
      employeeName: resolvedEmployeeName,
      dateKey: liveDateKey,
      shiftType,
      contractsCount,
      cashAmount: cashValue,
      networkAmount: networkValue,
      tasks: {
        ...tasks,
        receivedCustody: tasks.receivedCustody || custodyAmount > 0,
      },
      custodyAmount,
      custodyFromEmployee: custodyFromEmployee.trim(),
      handoverTasks: handoverTasks.trim(),
      nextEmployeeName: nextEmployeeName.trim(),
      notes: notes.trim(),
    };

    setSubmitting(true);
    try {
      const created = await createShiftReport({
        hotelId: hotel.id,
        ownerUid,
        input: payload,
      });
      resetForm();
      setLastSubmittedReport(created);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to submit shift report.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const toggleTask = (key: keyof ShiftReportTasks) => {
    setTasks((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const lastSubmittedWhatsAppUrl = useMemo(() => {
    if (!lastSubmittedReport) return '';
    return buildShiftReportWhatsAppUrl({
      hotelName: hotel.name,
      hotelPhone: hotel.receptionPhone,
      report: lastSubmittedReport,
      lang,
    });
  }, [lastSubmittedReport, hotel.name, hotel.receptionPhone, lang]);

  return (
    <div className="space-y-5">
      {/* Main Form Card */}
      <section className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-6 print:hidden">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#2C2C2C]/10 pb-4">
          <div className="flex items-start gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[#C58B6D]/30 bg-[#E8A588]/20 text-[#8C5338]">
              <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-[#2C2C2C] sm:text-xl">
                {t.shiftReportTitle}
              </h3>
              <p className="mt-0.5 text-xs text-[#685F58] sm:text-sm">
                {t.shiftReportDesc}
              </p>
            </div>
          </div>

          {/* Automatic non-editable Day & Date badge */}
          <div className="inline-flex items-center gap-2 rounded-xl border border-[#C58B6D]/35 bg-[#FFFFFF] px-3.5 py-2 text-xs font-bold text-[#2C2C2C]">
            <Calendar className="h-4 w-4 text-[#8C5338]" aria-hidden="true" />
            <span className="tabular-nums">
              {autoWeekdayName} · {autoDateKey}
            </span>
          </div>
        </div>

        {(loadError || formError) && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-2xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-4 py-3 text-xs font-semibold text-[#9E3B33] sm:text-sm"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{formError || loadError}</span>
          </div>
        )}

        {/* Post-submission WhatsApp send banner */}
        {lastSubmittedReport && (
          <div
            role="status"
            className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2E6B47]/35 bg-[#2E6B47]/10 px-4 py-3.5"
          >
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0 text-[#2E6B47]"
                aria-hidden="true"
              />
              <div>
                <div className="text-sm font-bold text-[#2E6B47]">
                  {t.shiftReportWhatsAppReadyTitle}
                </div>
                <p className="mt-0.5 text-xs text-[#2C2C2C]">
                  {t.shiftReportSavedSuccess}
                </p>
                {hotel.receptionPhone ? (
                  <p className="mt-0.5 text-[11px] font-semibold text-[#685F58]">
                    {t.shiftReportHotelPhoneHint}:{' '}
                    <span className="ltr-field tabular-nums font-bold text-[#2C2C2C]">
                      +{hotel.receptionPhone}
                    </span>
                  </p>
                ) : (
                  <p className="mt-0.5 text-[11px] text-[#685F58]">
                    {t.shiftReportNoHotelPhoneHint}
                  </p>
                )}
              </div>
            </div>

            <a
              href={lastSubmittedWhatsAppUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#2E6B47] px-5 py-2.5 text-xs font-bold text-[#FAF7F2] shadow-xs transition-opacity hover:opacity-95 sm:text-sm"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              <span>{t.shiftReportSendWhatsAppBtn}</span>
            </a>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {/* Row 1: Employee Name, Automatic Locked Day & Date, Shift Period */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <label
                htmlFor="shift-report-employee"
                className="mb-1.5 block text-xs font-semibold text-[#2C2C2C]"
              >
                {t.shiftReportEmployeeLabel}
                <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
              </label>
              {activeEmployees.length > 0 ? (
                <div className="space-y-2">
                  <select
                    id="shift-report-employee"
                    value={selectedEmployeeId}
                    onChange={(e) => {
                      setSelectedEmployeeId(e.target.value);
                      setFormError(null);
                    }}
                    className="min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2 text-sm font-medium text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                  >
                    {activeEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.fullName}
                      </option>
                    ))}
                    <option value={CUSTOM_EMPLOYEE_VALUE}>
                      {t.shiftReportEmployeeCustomOption}
                    </option>
                  </select>
                  {selectedEmployeeId === CUSTOM_EMPLOYEE_VALUE && (
                    <input
                      type="text"
                      maxLength={MAX_SHIFT_NAME_LENGTH}
                      value={customEmployeeName}
                      onChange={(e) => {
                        setCustomEmployeeName(e.target.value);
                        setFormError(null);
                      }}
                      placeholder={t.shiftReportEmployeeNamePlaceholder}
                      className="min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#2C2C2C] placeholder:text-[#685F58]/60 focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                    />
                  )}
                </div>
              ) : (
                <input
                  id="shift-report-employee"
                  type="text"
                  required
                  maxLength={MAX_SHIFT_NAME_LENGTH}
                  value={customEmployeeName}
                  onChange={(e) => {
                    setCustomEmployeeName(e.target.value);
                    setFormError(null);
                  }}
                  placeholder={t.shiftReportEmployeeNamePlaceholder}
                  className="min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#2C2C2C] placeholder:text-[#685F58]/60 focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                />
              )}
            </div>

            {/* Automatic Read-Only Day & Date */}
            <div className="sm:col-span-4">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#2C2C2C]">
                <span>{t.shiftReportAutoDateLabel}</span>
                <Lock className="h-3 w-3 text-[#8C5338]" aria-hidden="true" />
              </div>
              <div
                aria-readonly="true"
                className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-[#2C2C2C]/12 bg-[#F4EFEA] px-3.5 py-2 text-sm font-bold text-[#2C2C2C] select-none"
              >
                <span>{autoWeekdayName}</span>
                <span className="ltr-field tabular-nums text-[#685F58]">
                  {autoDateKey}
                </span>
              </div>
            </div>

            <div className="sm:col-span-3">
              <label
                htmlFor="shift-report-period"
                className="mb-1.5 block text-xs font-semibold text-[#2C2C2C]"
              >
                {t.shiftReportShiftLabel}
              </label>
              <select
                id="shift-report-period"
                value={shiftType}
                onChange={(e) => setShiftType(e.target.value as EmployeeShiftType)}
                className="min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2 text-sm font-medium text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
              >
                <option value="morning">{t.shiftReportShiftMorning}</option>
                <option value="evening">{t.shiftReportShiftEvening}</option>
                <option value="night">{t.shiftReportShiftNight}</option>
              </select>
            </div>
          </div>

          {/* Row 2: Contracts Count, Cash Amount, Network Amount + Live Total */}
          <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="shift-report-contracts"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#2C2C2C]"
                >
                  <FileText className="h-3.5 w-3.5 text-[#8C5338]" aria-hidden="true" />
                  <span>{t.shiftReportContractsLabel}</span>
                </label>
                <input
                  id="shift-report-contracts"
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  value={contractsInput}
                  onChange={(e) => setContractsInput(sanitizeIntegerInput(e.target.value))}
                  placeholder="0"
                  className="ltr-field tabular-nums min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2]/50 px-3.5 py-2 text-sm font-bold text-[#2C2C2C] focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                />
              </div>

              <div>
                <label
                  htmlFor="shift-report-cash"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#2C2C2C]"
                >
                  <Banknote className="h-3.5 w-3.5 text-[#2E6B47]" aria-hidden="true" />
                  <span>
                    {t.shiftReportCashLabel} ({t.shiftReportCurrencyUnit})
                  </span>
                </label>
                <input
                  id="shift-report-cash"
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  value={cashInput}
                  onChange={(e) => setCashInput(sanitizeDecimalPriceInput(e.target.value))}
                  placeholder="0"
                  className="ltr-field tabular-nums min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2]/50 px-3.5 py-2 text-sm font-bold text-[#2C2C2C] focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                />
              </div>

              <div>
                <label
                  htmlFor="shift-report-network"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#2C2C2C]"
                >
                  <CreditCard className="h-3.5 w-3.5 text-[#8C5338]" aria-hidden="true" />
                  <span>
                    {t.shiftReportNetworkLabel} ({t.shiftReportCurrencyUnit})
                  </span>
                </label>
                <input
                  id="shift-report-network"
                  type="text"
                  inputMode="decimal"
                  dir="ltr"
                  value={networkInput}
                  onChange={(e) =>
                    setNetworkInput(sanitizeDecimalPriceInput(e.target.value))
                  }
                  placeholder="0"
                  className="ltr-field tabular-nums min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2]/50 px-3.5 py-2 text-sm font-bold text-[#2C2C2C] focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                />
              </div>
            </div>

            <div className="mt-3.5 flex items-center justify-between gap-2 rounded-xl bg-[#F4EFEA] px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-[#685F58]">
                {t.shiftReportTotalRevenueLabel}
              </span>
              <span className="tabular-nums text-base font-bold text-[#2E6B47]">
                {formatShiftReportAmount(totalRevenue, lang)} {t.shiftReportCurrencyUnit}
              </span>
            </div>
          </div>

          {/* Row 3: Shift Tasks Checklist with Checkboxes */}
          <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4">
            <h4 className="mb-3 text-sm font-bold text-[#2C2C2C]">
              {t.shiftReportTasksTitle}
            </h4>

            <div className="space-y-2.5">
              {/* Task 1: Contact Booking guests */}
              <label
                className={`flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
                  tasks.contactBookingGuests
                    ? 'border-[#2E6B47]/35 bg-[#2E6B47]/5'
                    : 'border-[#2C2C2C]/12 bg-[#FAF7F2]/60 hover:bg-[#F4EFEA]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={tasks.contactBookingGuests}
                  onChange={() => toggleTask('contactBookingGuests')}
                  className="h-5 w-5 shrink-0 cursor-pointer rounded border-[#2C2C2C]/30 accent-[#2E6B47]"
                />
                <span className="text-sm font-semibold text-[#2C2C2C]">
                  {t.shiftReportTaskBooking}
                </span>
              </label>

              {/* Task 2: Follow up room cleaning */}
              <label
                className={`flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
                  tasks.followUpRoomCleaning
                    ? 'border-[#2E6B47]/35 bg-[#2E6B47]/5'
                    : 'border-[#2C2C2C]/12 bg-[#FAF7F2]/60 hover:bg-[#F4EFEA]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={tasks.followUpRoomCleaning}
                  onChange={() => toggleTask('followUpRoomCleaning')}
                  className="h-5 w-5 shrink-0 cursor-pointer rounded border-[#2C2C2C]/30 accent-[#2E6B47]"
                />
                <span className="text-sm font-semibold text-[#2C2C2C]">
                  {t.shiftReportTaskRoomCleaning}
                </span>
              </label>

              {/* Task 3: Follow up staff uniforms */}
              <label
                className={`flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
                  tasks.followUpStaffUniforms
                    ? 'border-[#2E6B47]/35 bg-[#2E6B47]/5'
                    : 'border-[#2C2C2C]/12 bg-[#FAF7F2]/60 hover:bg-[#F4EFEA]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={tasks.followUpStaffUniforms}
                  onChange={() => toggleTask('followUpStaffUniforms')}
                  className="h-5 w-5 shrink-0 cursor-pointer rounded border-[#2C2C2C]/30 accent-[#2E6B47]"
                />
                <span className="text-sm font-semibold text-[#2C2C2C]">
                  {t.shiftReportTaskStaffUniforms}
                </span>
              </label>

              {/* Task 4: Custody handover from previous employee + Amount */}
              <div
                className={`rounded-xl border px-3.5 py-3 transition-colors ${
                  tasks.receivedCustody
                    ? 'border-[#2E6B47]/35 bg-[#2E6B47]/5'
                    : 'border-[#2C2C2C]/12 bg-[#FAF7F2]/60'
                }`}
              >
                <label className="flex min-h-[32px] cursor-pointer items-center gap-3">
                  <input
                    type="checkbox"
                    checked={tasks.receivedCustody}
                    onChange={() => toggleTask('receivedCustody')}
                    className="h-5 w-5 shrink-0 cursor-pointer rounded border-[#2C2C2C]/30 accent-[#2E6B47]"
                  />
                  <span className="text-sm font-semibold text-[#2C2C2C]">
                    {t.shiftReportTaskCustody}
                  </span>
                </label>

                <div className="mt-3 grid grid-cols-1 gap-3 ps-8 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="shift-report-custody-amount"
                      className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#685F58]"
                    >
                      <Wallet className="h-3.5 w-3.5 text-[#8C5338]" aria-hidden="true" />
                      <span>
                        {t.shiftReportCustodyAmountLabel} ({t.shiftReportCurrencyUnit})
                      </span>
                    </label>
                    <input
                      id="shift-report-custody-amount"
                      type="text"
                      inputMode="decimal"
                      dir="ltr"
                      value={custodyAmountInput}
                      onChange={(e) => {
                        const sanitized = sanitizeDecimalPriceInput(e.target.value);
                        setCustodyAmountInput(sanitized);
                        if (parseNumericValue(sanitized) > 0 && !tasks.receivedCustody) {
                          setTasks((prev) => ({ ...prev, receivedCustody: true }));
                        }
                      }}
                      placeholder="0"
                      className="ltr-field tabular-nums min-h-[42px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 py-2 text-sm font-bold text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="shift-report-custody-from"
                      className="mb-1 block text-xs font-semibold text-[#685F58]"
                    >
                      {t.shiftReportCustodyFromLabel}
                    </label>
                    <input
                      id="shift-report-custody-from"
                      type="text"
                      list="shift-report-staff-list"
                      maxLength={MAX_SHIFT_NAME_LENGTH}
                      value={custodyFromEmployee}
                      onChange={(e) => setCustodyFromEmployee(e.target.value)}
                      placeholder={t.shiftReportCustodyFromPlaceholder}
                      className="min-h-[42px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 py-2 text-sm text-[#2C2C2C] placeholder:text-[#685F58]/60 focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Row 4: Handover Tasks for Next Employee & Notes */}
          <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-8">
                <label
                  htmlFor="shift-report-handover"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#2C2C2C]"
                >
                  <UserCheck className="h-3.5 w-3.5 text-[#8C5338]" aria-hidden="true" />
                  <span>{t.shiftReportHandoverLabel}</span>
                </label>
                <textarea
                  id="shift-report-handover"
                  rows={3}
                  maxLength={MAX_SHIFT_TEXT_LENGTH}
                  value={handoverTasks}
                  onChange={(e) => setHandoverTasks(e.target.value)}
                  placeholder={t.shiftReportHandoverPlaceholder}
                  className="w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2]/50 px-3.5 py-2.5 text-sm leading-relaxed text-[#2C2C2C] placeholder:text-[#685F58]/60 focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                />
              </div>

              <div className="sm:col-span-4">
                <label
                  htmlFor="shift-report-next-emp"
                  className="mb-1.5 block text-xs font-semibold text-[#2C2C2C]"
                >
                  {t.shiftReportNextEmployeeLabel}
                </label>
                <input
                  id="shift-report-next-emp"
                  type="text"
                  list="shift-report-staff-list"
                  maxLength={MAX_SHIFT_NAME_LENGTH}
                  value={nextEmployeeName}
                  onChange={(e) => setNextEmployeeName(e.target.value)}
                  placeholder={t.shiftReportNextEmployeePlaceholder}
                  className="min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2]/50 px-3.5 py-2 text-sm text-[#2C2C2C] placeholder:text-[#685F58]/60 focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                />
              </div>
            </div>

            {/* Notes */}
            <div>
              <label
                htmlFor="shift-report-notes"
                className="mb-1.5 block text-xs font-semibold text-[#2C2C2C]"
              >
                {t.shiftReportNotesLabel}
              </label>
              <textarea
                id="shift-report-notes"
                rows={2}
                maxLength={MAX_SHIFT_TEXT_LENGTH}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.shiftReportNotesPlaceholder}
                className="w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2]/50 px-3.5 py-2 text-sm leading-relaxed text-[#2C2C2C] placeholder:text-[#685F58]/60 focus:bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
              />
            </div>
          </div>

          <datalist id="shift-report-staff-list">
            {activeEmployees.map((emp) => (
              <option key={emp.id} value={emp.fullName} />
            ))}
          </datalist>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#8C5338]">
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.shiftReportLockedNotice}</span>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl bg-[#2C2C2C] px-6 py-2.5 text-sm font-bold text-[#FAF7F2] transition-all hover:bg-[#2C2C2C]/90 disabled:opacity-55"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#E8A588]" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
              )}
              <span>
                {submitting ? t.shiftReportSavingBtn : t.shiftReportSubmitBtn}
              </span>
            </button>
          </div>
        </form>
      </section>

      {/* Locked Submitted Shift Reports Log (with WhatsApp & Print) */}
      <ShiftReportsHistorySection
        hotel={hotel}
        shiftReports={shiftReports}
        lang={lang}
        t={t}
      />
    </div>
  );
}
