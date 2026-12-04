import type {
  DayOfWeek,
  EmployeeShiftReportRecord,
  EmployeeShiftType,
  Language,
} from '../types/guest';
import { getDayOfWeekFromDateKey } from './attendanceRules';
import { buildWhatsAppUrl } from './documentRules';

const WEEKDAYS_AR: Record<DayOfWeek, string> = {
  0: 'الأحد',
  1: 'الاثنين',
  2: 'الثلاثاء',
  3: 'الأربعاء',
  4: 'الخميس',
  5: 'الجمعة',
  6: 'السبت',
};

const WEEKDAYS_EN: Record<DayOfWeek, string> = {
  0: 'Sunday',
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
};

const SHIFT_LABELS_AR: Record<EmployeeShiftType, string> = {
  morning: 'الفترة الصباحية',
  evening: 'الفترة المسائية',
  night: 'الفترة الليلية',
};

const SHIFT_LABELS_EN: Record<EmployeeShiftType, string> = {
  morning: 'Morning Shift',
  evening: 'Evening Shift',
  night: 'Night Shift',
};

export function getWeekdayNameForDateKey(dateKey: string, lang: Language): string {
  const dow = getDayOfWeekFromDateKey(dateKey);
  if (dow === null) return '';
  return lang === 'ar' ? WEEKDAYS_AR[dow] : WEEKDAYS_EN[dow];
}

export function formatShiftReportAmount(amount: number, lang: Language): string {
  const safe = Number.isFinite(amount) && amount >= 0 ? amount : 0;
  return safe.toLocaleString(lang === 'ar' ? 'en-US' : 'en-US', {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

export function formatShiftReportWhatsAppTitle(
  hotelName: string,
  lang: Language
): string {
  const cleanName = hotelName.trim();
  if (lang === 'en') {
    return cleanName ? `Shift Report - ${cleanName}` : 'Hotel Shift Report';
  }
  if (!cleanName) return 'تقرير الفندق';
  if (cleanName.startsWith('فندق')) {
    return `تقرير ${cleanName}`;
  }
  return `تقرير فندق ${cleanName}`;
}

export function buildShiftReportWhatsAppMessage(params: {
  hotelName: string;
  report: Pick<
    EmployeeShiftReportRecord,
    | 'employeeName'
    | 'dateKey'
    | 'shiftType'
    | 'contractsCount'
    | 'cashAmount'
    | 'networkAmount'
    | 'tasks'
    | 'custodyAmount'
    | 'custodyFromEmployee'
    | 'handoverTasks'
    | 'nextEmployeeName'
    | 'notes'
  >;
  lang: Language;
}): string {
  const { hotelName, report, lang } = params;
  const weekday = getWeekdayNameForDateKey(report.dateKey, lang);
  const totalAmount =
    Math.round((report.cashAmount + report.networkAmount) * 100) / 100;

  if (lang === 'en') {
    const completedTasks: string[] = [];
    if (report.tasks.contactBookingGuests) {
      completedTasks.push('• Contact Booking guests');
    }
    if (report.tasks.followUpRoomCleaning) {
      completedTasks.push('• Follow up on room cleaning');
    }
    if (report.tasks.followUpStaffUniforms) {
      completedTasks.push('• Check staff uniforms');
    }

    const lines: string[] = [
      formatShiftReportWhatsAppTitle(hotelName, 'en'),
      weekday ? `${weekday} - ${report.dateKey}` : report.dateKey,
      `Shift: ${SHIFT_LABELS_EN[report.shiftType]}`,
      `Employee: ${report.employeeName}`,
      '',
      `Contracts Count: ${report.contractsCount}`,
      `Cash Amount: ${formatShiftReportAmount(report.cashAmount, 'en')} SAR`,
      `POS / Network Amount: ${formatShiftReportAmount(report.networkAmount, 'en')} SAR`,
      `Total: ${formatShiftReportAmount(totalAmount, 'en')} SAR`,
      '',
      'Completed Tasks:',
      ...(completedTasks.length > 0 ? completedTasks : ['• None']),
      '',
    ];

    if (
      report.tasks.receivedCustody ||
      report.custodyAmount > 0 ||
      report.custodyFromEmployee.trim()
    ) {
      const fromName = report.custodyFromEmployee.trim() || 'Not specified';
      lines.push(
        `Custody Received From: ${fromName} | Amount: ${formatShiftReportAmount(report.custodyAmount, 'en')} SAR`
      );
    } else {
      lines.push('Custody Received: Not received');
    }

    if (report.handoverTasks.trim() || report.nextEmployeeName.trim()) {
      const nextLabel = report.nextEmployeeName.trim()
        ? ` (${report.nextEmployeeName.trim()})`
        : '';
      lines.push('');
      lines.push(`Handover Tasks for Next Employee${nextLabel}:`);
      lines.push(report.handoverTasks.trim() || '—');
    }

    if (report.notes.trim()) {
      lines.push('');
      lines.push(`Notes: ${report.notes.trim()}`);
    }

    return lines.join('\n');
  }

  // Arabic structured report message
  const completedTasksAr: string[] = [];
  if (report.tasks.contactBookingGuests) {
    completedTasksAr.push('• التواصل مع عملاء البوكينج');
  }
  if (report.tasks.followUpRoomCleaning) {
    completedTasksAr.push('• متابعة تنظيف الغرف');
  }
  if (report.tasks.followUpStaffUniforms) {
    completedTasksAr.push('• متابعة زي العمال');
  }

  const linesAr: string[] = [
    formatShiftReportWhatsAppTitle(hotelName, 'ar'),
    weekday ? `${weekday} - ${report.dateKey}` : report.dateKey,
    `الفترة: ${SHIFT_LABELS_AR[report.shiftType]}`,
    `الموظف: ${report.employeeName}`,
    '',
    `عدد العقود: ${report.contractsCount}`,
    `مبلغ الكاش: ${formatShiftReportAmount(report.cashAmount, 'ar')} ر.س`,
    `مبلغ الشبكة: ${formatShiftReportAmount(report.networkAmount, 'ar')} ر.س`,
    `الإجمالي: ${formatShiftReportAmount(totalAmount, 'ar')} ر.س`,
    '',
    'المهام المنجزة:',
    ...(completedTasksAr.length > 0 ? completedTasksAr : ['• لا يوجد']),
    '',
  ];

  if (
    report.tasks.receivedCustody ||
    report.custodyAmount > 0 ||
    report.custodyFromEmployee.trim()
  ) {
    const fromName = report.custodyFromEmployee.trim() || 'غير محدد';
    linesAr.push(
      `استلام العهدة من الموظف: ${fromName} | المبلغ: ${formatShiftReportAmount(report.custodyAmount, 'ar')} ر.س`
    );
  } else {
    linesAr.push('استلام العهدة من الموظف: لم يتم');
  }

  if (report.handoverTasks.trim() || report.nextEmployeeName.trim()) {
    const nextLabel = report.nextEmployeeName.trim()
      ? ` (${report.nextEmployeeName.trim()})`
      : '';
    linesAr.push('');
    linesAr.push(`تسليم المهام للموظف التالي${nextLabel}:`);
    linesAr.push(report.handoverTasks.trim() || '—');
  }

  if (report.notes.trim()) {
    linesAr.push('');
    linesAr.push(`الملاحظات: ${report.notes.trim()}`);
  }

  return linesAr.join('\n');
}

export function buildShiftReportWhatsAppUrl(params: {
  hotelName: string;
  hotelPhone?: string | null;
  report: Pick<
    EmployeeShiftReportRecord,
    | 'employeeName'
    | 'dateKey'
    | 'shiftType'
    | 'contractsCount'
    | 'cashAmount'
    | 'networkAmount'
    | 'tasks'
    | 'custodyAmount'
    | 'custodyFromEmployee'
    | 'handoverTasks'
    | 'nextEmployeeName'
    | 'notes'
  >;
  lang: Language;
}): string {
  const message = buildShiftReportWhatsAppMessage({
    hotelName: params.hotelName,
    report: params.report,
    lang: params.lang,
  });
  return buildWhatsAppUrl(message, params.hotelPhone);
}
