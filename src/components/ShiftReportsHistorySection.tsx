import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ClipboardCheck,
  Lock,
  MessageCircle,
  Printer,
} from 'lucide-react';
import type { TranslationKeys } from '../i18n/ar';
import type {
  EmployeeShiftReportRecord,
  EmployeeShiftType,
  HotelWithPrivate,
  Language,
  ShiftReportTasks,
} from '../types/guest';
import { toLocalDateKey } from '../utils/attendanceRules';
import {
  buildShiftReportWhatsAppUrl,
  formatShiftReportAmount,
  formatShiftReportWhatsAppTitle,
  getWeekdayNameForDateKey,
} from '../utils/shiftReportWhatsApp';

interface ShiftReportsHistorySectionProps {
  hotel: HotelWithPrivate;
  shiftReports: EmployeeShiftReportRecord[];
  hotelNameById?: Record<string, string>;
  hotelPhoneById?: Record<string, string>;
  showBranchTag?: boolean;
  title?: string;
  description?: string;
  compactWrapper?: boolean;
  lang: Language;
  t: TranslationKeys;
}

export function ShiftReportsHistorySection({
  hotel,
  shiftReports,
  hotelNameById,
  hotelPhoneById,
  showBranchTag = false,
  title,
  description,
  compactWrapper = false,
  lang,
  t,
}: ShiftReportsHistorySectionProps) {
  const todayKey = useMemo(() => toLocalDateKey(new Date()), []);
  const [dateFilterMode, setDateFilterMode] = useState<'all' | 'today' | 'custom'>('all');
  const [filterDateKey, setFilterDateKey] = useState(todayKey);
  const [filterEmployee, setFilterEmployee] = useState<string>('all');
  const [printingReportId, setPrintingReportId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onAfterPrint = () => setPrintingReportId(null);
    window.addEventListener('afterprint', onAfterPrint);
    return () => window.removeEventListener('afterprint', onAfterPrint);
  }, []);

  const shiftLabelMap: Record<EmployeeShiftType, string> = {
    morning: t.shiftReportShiftMorning,
    evening: t.shiftReportShiftEvening,
    night: t.shiftReportShiftNight,
  };

  const uniqueReportEmployees = useMemo(() => {
    const names = new Set<string>();
    for (const r of shiftReports) {
      if (r.employeeName.trim()) names.add(r.employeeName.trim());
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [shiftReports]);

  const filteredReports = useMemo(() => {
    return shiftReports.filter((r) => {
      if (dateFilterMode === 'today' && r.dateKey !== todayKey) return false;
      if (dateFilterMode === 'custom' && filterDateKey && r.dateKey !== filterDateKey) {
        return false;
      }
      if (filterEmployee !== 'all' && r.employeeName !== filterEmployee) return false;
      return true;
    });
  }, [shiftReports, dateFilterMode, filterDateKey, todayKey, filterEmployee]);

  const filteredTotals = useMemo(() => {
    let contracts = 0;
    let cash = 0;
    let network = 0;
    for (const r of filteredReports) {
      contracts += r.contractsCount;
      cash += r.cashAmount;
      network += r.networkAmount;
    }
    return {
      contracts,
      cash: Math.round(cash * 100) / 100,
      network: Math.round(network * 100) / 100,
      total: Math.round((cash + network) * 100) / 100,
    };
  }, [filteredReports]);

  const printingReport = useMemo(
    () =>
      printingReportId
        ? shiftReports.find((r) => r.id === printingReportId) ?? null
        : null,
    [printingReportId, shiftReports]
  );

  const handlePrintReport = (reportId: string) => {
    setPrintingReportId(reportId);
    requestAnimationFrame(() => {
      window.print();
    });
  };

  const wrapperClass = compactWrapper
    ? 'rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4 shadow-[var(--shadow-card)] sm:p-5 print:hidden'
    : 'rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-6 print:hidden';

  return (
    <>
      <section className={wrapperClass}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2C2C2C]/10 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-[#8C5338]" aria-hidden="true" />
              <h4 className="text-base font-bold text-[#2C2C2C] sm:text-lg">
                {title || t.shiftReportHistoryTitle} ({filteredReports.length})
              </h4>
            </div>
            {description && (
              <p className="mt-0.5 text-xs text-[#685F58]">{description}</p>
            )}
          </div>

          {/* Filter controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-[#2C2C2C]/12 bg-[#FFFFFF] p-1">
              <button
                type="button"
                onClick={() => setDateFilterMode('all')}
                className={`min-h-[34px] rounded-lg px-3 text-xs font-bold transition-colors ${
                  dateFilterMode === 'all'
                    ? 'bg-[#2C2C2C] text-[#FAF7F2]'
                    : 'text-[#685F58] hover:text-[#2C2C2C]'
                }`}
              >
                {t.shiftReportFilterAllDates}
              </button>
              <button
                type="button"
                onClick={() => setDateFilterMode('today')}
                className={`min-h-[34px] rounded-lg px-3 text-xs font-bold transition-colors ${
                  dateFilterMode === 'today'
                    ? 'bg-[#2C2C2C] text-[#FAF7F2]'
                    : 'text-[#685F58] hover:text-[#2C2C2C]'
                }`}
              >
                {t.shiftReportFilterToday}
              </button>
            </div>

            <input
              type="date"
              aria-label={t.shiftReportDateLabel}
              value={dateFilterMode === 'custom' ? filterDateKey : ''}
              onChange={(e) => {
                const val = e.target.value;
                if (val) {
                  setFilterDateKey(val);
                  setDateFilterMode('custom');
                } else {
                  setDateFilterMode('all');
                }
              }}
              className="ltr-field tabular-nums min-h-[40px] rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
            />

            {uniqueReportEmployees.length > 0 && (
              <select
                aria-label={t.shiftReportEmployeeLabel}
                value={filterEmployee}
                onChange={(e) => setFilterEmployee(e.target.value)}
                className="min-h-[40px] rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
              >
                <option value="all">{t.shiftReportFilterAllEmployees}</option>
                {uniqueReportEmployees.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Filtered Totals Strip */}
        {filteredReports.length > 0 && (
          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FAF7F2] px-3.5 py-2.5">
              <div className="text-[11px] font-semibold text-[#685F58]">
                {t.shiftReportContractsLabel}
              </div>
              <div className="tabular-nums mt-0.5 text-base font-bold text-[#2C2C2C]">
                {filteredTotals.contracts}
              </div>
            </div>
            <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FAF7F2] px-3.5 py-2.5">
              <div className="text-[11px] font-semibold text-[#685F58]">
                {t.shiftReportCashLabel}
              </div>
              <div className="tabular-nums mt-0.5 text-base font-bold text-[#2C2C2C]">
                {formatShiftReportAmount(filteredTotals.cash, lang)} {t.shiftReportCurrencyUnit}
              </div>
            </div>
            <div className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FAF7F2] px-3.5 py-2.5">
              <div className="text-[11px] font-semibold text-[#685F58]">
                {t.shiftReportNetworkLabel}
              </div>
              <div className="tabular-nums mt-0.5 text-base font-bold text-[#2C2C2C]">
                {formatShiftReportAmount(filteredTotals.network, lang)} {t.shiftReportCurrencyUnit}
              </div>
            </div>
            <div className="rounded-2xl border border-[#2E6B47]/25 bg-[#2E6B47]/8 px-3.5 py-2.5">
              <div className="text-[11px] font-semibold text-[#2E6B47]">
                {t.shiftReportTotalRevenueLabel}
              </div>
              <div className="tabular-nums mt-0.5 text-base font-bold text-[#2E6B47]">
                {formatShiftReportAmount(filteredTotals.total, lang)} {t.shiftReportCurrencyUnit}
              </div>
            </div>
          </div>
        )}

        {filteredReports.length === 0 ? (
          <div className="mt-5 rounded-2xl border border-dashed border-[#2C2C2C]/15 bg-[#FAF7F2]/60 px-5 py-8 text-center">
            <ClipboardCheck
              className="mx-auto h-8 w-8 text-[#8C5338]/60"
              aria-hidden="true"
            />
            <p className="mt-2 text-sm font-bold text-[#2C2C2C]">
              {t.shiftReportEmptyTitle}
            </p>
            <p className="mt-1 text-xs text-[#685F58]">{t.shiftReportEmptyDesc}</p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {filteredReports.map((report) => {
              const reportTotal =
                Math.round((report.cashAmount + report.networkAmount) * 100) / 100;
              const weekdayName = getWeekdayNameForDateKey(report.dateKey, lang);
              const branchName =
                (report.hotelId && hotelNameById?.[report.hotelId]) || hotel.name;
              const branchPhone =
                (report.hotelId && hotelPhoneById?.[report.hotelId]) ||
                hotel.receptionPhone;
              const whatsappUrl = buildShiftReportWhatsAppUrl({
                hotelName: branchName,
                hotelPhone: branchPhone,
                report,
                lang,
              });
              const taskItems: { key: keyof ShiftReportTasks; label: string }[] = [
                { key: 'contactBookingGuests', label: t.shiftReportTaskBooking },
                { key: 'followUpRoomCleaning', label: t.shiftReportTaskRoomCleaning },
                { key: 'followUpStaffUniforms', label: t.shiftReportTaskStaffUniforms },
                { key: 'receivedCustody', label: t.shiftReportTaskCustody },
              ];

              return (
                <article
                  key={`${report.hotelId}:${report.id}`}
                  className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4 shadow-xs"
                >
                  {/* Card Top Row */}
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#2C2C2C]/8 pb-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h5 className="text-base font-bold text-[#2C2C2C]">
                          {report.employeeName}
                        </h5>
                        {showBranchTag && branchName && (
                          <span className="rounded-lg border border-[#2C2C2C]/12 bg-[#F4EFEA] px-2 py-0.5 text-[11px] font-bold text-[#2C2C2C]">
                            {branchName}
                          </span>
                        )}
                        <span className="rounded-lg border border-[#C58B6D]/35 bg-[#E8A588]/20 px-2 py-0.5 text-[11px] font-bold text-[#8C5338]">
                          {shiftLabelMap[report.shiftType]}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-lg border border-[#2C2C2C]/12 bg-[#FAF7F2] px-2 py-0.5 text-[10px] font-semibold text-[#685F58]">
                          <Lock className="h-3 w-3 text-[#8C5338]" aria-hidden="true" />
                          <span>{t.shiftReportLockedBadge}</span>
                        </span>
                      </div>
                      <div className="tabular-nums mt-0.5 text-xs font-medium text-[#685F58]">
                        {weekdayName ? `${weekdayName} · ` : ''}
                        {report.dateKey}
                        {report.createdAt && (
                          <span>
                            {' · '}
                            {report.createdAt.toLocaleTimeString(
                              lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-US',
                              { hour: '2-digit', minute: '2-digit' }
                            )}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#2E6B47] px-3 py-1.5 text-xs font-bold text-[#FAF7F2] transition-opacity hover:opacity-95"
                      >
                        <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t.shiftReportSendWhatsAppBtn}</span>
                      </a>

                      <button
                        type="button"
                        onClick={() => handlePrintReport(report.id)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[#2C2C2C]/12 bg-[#FAF7F2] px-2.5 py-1 text-xs font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20"
                      >
                        <Printer className="h-3.5 w-3.5 text-[#8C5338]" aria-hidden="true" />
                        <span>{t.shiftReportPrintBtn}</span>
                      </button>
                    </div>
                  </div>

                  {/* Financial & Contracts Summary Row */}
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                    <div className="rounded-xl bg-[#FAF7F2] px-3 py-2">
                      <div className="text-[11px] text-[#685F58]">
                        {t.shiftReportContractsLabel}
                      </div>
                      <div className="tabular-nums mt-0.5 text-sm font-bold text-[#2C2C2C]">
                        {report.contractsCount}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#FAF7F2] px-3 py-2">
                      <div className="text-[11px] text-[#685F58]">
                        {t.shiftReportCashLabel}
                      </div>
                      <div className="tabular-nums mt-0.5 text-sm font-bold text-[#2C2C2C]">
                        {formatShiftReportAmount(report.cashAmount, lang)}{' '}
                        {t.shiftReportCurrencyUnit}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#FAF7F2] px-3 py-2">
                      <div className="text-[11px] text-[#685F58]">
                        {t.shiftReportNetworkLabel}
                      </div>
                      <div className="tabular-nums mt-0.5 text-sm font-bold text-[#2C2C2C]">
                        {formatShiftReportAmount(report.networkAmount, lang)}{' '}
                        {t.shiftReportCurrencyUnit}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#2E6B47]/8 px-3 py-2">
                      <div className="text-[11px] text-[#2E6B47]">
                        {t.shiftReportTotalRevenueLabel}
                      </div>
                      <div className="tabular-nums mt-0.5 text-sm font-bold text-[#2E6B47]">
                        {formatShiftReportAmount(reportTotal, lang)}{' '}
                        {t.shiftReportCurrencyUnit}
                      </div>
                    </div>
                    <div className="rounded-xl bg-[#E8A588]/15 px-3 py-2">
                      <div className="text-[11px] text-[#8C5338]">
                        {t.shiftReportCustodySummary}
                      </div>
                      <div className="tabular-nums mt-0.5 text-sm font-bold text-[#8C5338]">
                        {formatShiftReportAmount(report.custodyAmount, lang)}{' '}
                        {t.shiftReportCurrencyUnit}
                      </div>
                      {report.custodyFromEmployee && (
                        <div className="truncate text-[10px] font-medium text-[#685F58]">
                          {report.custodyFromEmployee}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Checklist Status Grid */}
                  <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {taskItems.map((item) => {
                      const done = report.tasks[item.key];
                      return (
                        <div
                          key={item.key}
                          className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                            done
                              ? 'border-[#2E6B47]/25 bg-[#2E6B47]/8 text-[#2E6B47]'
                              : 'border-[#2C2C2C]/10 bg-[#FAF7F2] text-[#685F58]'
                          }`}
                        >
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded ${
                              done
                                ? 'bg-[#2E6B47] text-[#FAF7F2]'
                                : 'border border-[#2C2C2C]/25 bg-[#FFFFFF]'
                            }`}
                          >
                            {done && <Check className="h-3 w-3" aria-hidden="true" />}
                          </span>
                          <span>{item.label}</span>
                        </div>
                      );
                    })}
                  </div>

                  {/* Handover & Notes */}
                  {(report.handoverTasks || report.nextEmployeeName || report.notes) && (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(report.handoverTasks || report.nextEmployeeName) && (
                        <div className="rounded-xl border border-[#C58B6D]/25 bg-[#FAF7F2] p-3 text-xs">
                          <div className="font-bold text-[#8C5338]">
                            {t.shiftReportHandoverLabel}
                            {report.nextEmployeeName ? ` · ${report.nextEmployeeName}` : ''}
                          </div>
                          {report.handoverTasks && (
                            <p className="m-0 mt-1 whitespace-pre-line leading-relaxed text-[#2C2C2C]">
                              {report.handoverTasks}
                            </p>
                          )}
                        </div>
                      )}

                      {report.notes && (
                        <div className="rounded-xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-3 text-xs">
                          <div className="font-bold text-[#685F58]">
                            {t.shiftReportNotesLabel}
                          </div>
                          <p className="m-0 mt-1 whitespace-pre-line leading-relaxed text-[#2C2C2C]">
                            {report.notes}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Clean Print-Only Single Shift Report Sheet */}
      {printingReport && (
        <section className="hidden rounded-2xl border border-[#2C2C2C]/20 bg-[#FFFFFF] p-6 text-[#2C2C2C] print:block">
          <div className="flex items-start justify-between border-b border-[#2C2C2C]/20 pb-4">
            <div>
              <h2 className="text-xl font-bold">
                {formatShiftReportWhatsAppTitle(hotel.name, lang)}
              </h2>
              <div className="mt-1 text-xs font-semibold text-[#685F58]">
                {getWeekdayNameForDateKey(printingReport.dateKey, lang)} -{' '}
                {printingReport.dateKey}
              </div>
            </div>
            <div className="text-end text-xs">
              <div className="font-bold">{shiftLabelMap[printingReport.shiftType]}</div>
              <div className="mt-0.5 text-[#685F58]">{printingReport.employeeName}</div>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div>
              <span className="text-[#685F58]">{t.shiftReportContractsLabel}: </span>
              <strong className="tabular-nums">{printingReport.contractsCount}</strong>
            </div>
            <div>
              <span className="text-[#685F58]">{t.shiftReportCashLabel}: </span>
              <strong className="tabular-nums">
                {formatShiftReportAmount(printingReport.cashAmount, lang)}{' '}
                {t.shiftReportCurrencyUnit}
              </strong>
            </div>
            <div>
              <span className="text-[#685F58]">{t.shiftReportNetworkLabel}: </span>
              <strong className="tabular-nums">
                {formatShiftReportAmount(printingReport.networkAmount, lang)}{' '}
                {t.shiftReportCurrencyUnit}
              </strong>
            </div>
            <div>
              <span className="text-[#685F58]">{t.shiftReportTotalRevenueLabel}: </span>
              <strong className="tabular-nums">
                {formatShiftReportAmount(
                  printingReport.cashAmount + printingReport.networkAmount,
                  lang
                )}{' '}
                {t.shiftReportCurrencyUnit}
              </strong>
            </div>
            <div className="col-span-2">
              <span className="text-[#685F58]">{t.shiftReportCustodySummary}: </span>
              <strong className="tabular-nums">
                {formatShiftReportAmount(printingReport.custodyAmount, lang)}{' '}
                {t.shiftReportCurrencyUnit}
              </strong>
              {printingReport.custodyFromEmployee && (
                <span> ({printingReport.custodyFromEmployee})</span>
              )}
            </div>
          </div>

          <div className="mt-5 border-t border-[#2C2C2C]/15 pt-4">
            <h3 className="mb-2 text-sm font-bold">{t.shiftReportTasksTitle}</h3>
            <ul className="space-y-1.5 text-sm">
              <li>
                [{printingReport.tasks.contactBookingGuests ? '✓' : ' '}] {t.shiftReportTaskBooking}
              </li>
              <li>
                [{printingReport.tasks.followUpRoomCleaning ? '✓' : ' '}] {t.shiftReportTaskRoomCleaning}
              </li>
              <li>
                [{printingReport.tasks.followUpStaffUniforms ? '✓' : ' '}] {t.shiftReportTaskStaffUniforms}
              </li>
              <li>
                [{printingReport.tasks.receivedCustody ? '✓' : ' '}] {t.shiftReportTaskCustody} —{' '}
                {formatShiftReportAmount(printingReport.custodyAmount, lang)}{' '}
                {t.shiftReportCurrencyUnit}
              </li>
            </ul>
          </div>

          {(printingReport.handoverTasks || printingReport.nextEmployeeName) && (
            <div className="mt-4 border-t border-[#2C2C2C]/15 pt-3 text-sm">
              <div className="font-bold">
                {t.shiftReportHandoverLabel}
                {printingReport.nextEmployeeName
                  ? ` (${printingReport.nextEmployeeName})`
                  : ''}
              </div>
              <p className="mt-1 whitespace-pre-line">{printingReport.handoverTasks || '—'}</p>
            </div>
          )}

          {printingReport.notes && (
            <div className="mt-4 border-t border-[#2C2C2C]/15 pt-3 text-sm">
              <div className="font-bold">{t.shiftReportNotesLabel}</div>
              <p className="mt-1 whitespace-pre-line">{printingReport.notes}</p>
            </div>
          )}
        </section>
      )}
    </>
  );
}
