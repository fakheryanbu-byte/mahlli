import { describe, expect, it } from 'vitest';
import {
  buildShiftReportWhatsAppMessage,
  buildShiftReportWhatsAppUrl,
  formatShiftReportWhatsAppTitle,
  getWeekdayNameForDateKey,
} from '../src/utils/shiftReportWhatsApp';

describe('shiftReportWhatsApp formatting', () => {
  const sampleReport = {
    employeeName: 'سعد عبدالله الحربي',
    dateKey: '2026-11-28', // Saturday
    shiftType: 'morning' as const,
    contractsCount: 12,
    cashAmount: 2500,
    networkAmount: 4200,
    tasks: {
      contactBookingGuests: true,
      followUpRoomCleaning: true,
      followUpStaffUniforms: false,
      receivedCustody: true,
    },
    custodyAmount: 500,
    custodyFromEmployee: 'خالد محمد السالم',
    handoverTasks: 'متابعة خروج غرفة 204',
    nextEmployeeName: 'فهد ناصر القحطاني',
    notes: 'العمل يسير بشكل ممتاز',
  };

  it('formats hotel title cleanly without duplicating فندق prefix', () => {
    expect(formatShiftReportWhatsAppTitle('فندق مهلي التجريبي', 'ar')).toBe(
      'تقرير فندق مهلي التجريبي'
    );
    expect(formatShiftReportWhatsAppTitle('النخيل', 'ar')).toBe(
      'تقرير فندق النخيل'
    );
    expect(formatShiftReportWhatsAppTitle('Mahli Hotel', 'en')).toBe(
      'Shift Report - Mahli Hotel'
    );
  });

  it('resolves Arabic and English weekday names accurately', () => {
    expect(getWeekdayNameForDateKey('2026-11-28', 'ar')).toBe('السبت');
    expect(getWeekdayNameForDateKey('2026-11-28', 'en')).toBe('Saturday');
    expect(getWeekdayNameForDateKey('2026-11-29', 'ar')).toBe('الأحد');
  });

  it('builds structured Arabic WhatsApp message with title, day+date on line 2, separate financial lines, completed tasks grouped, and custody line', () => {
    const msg = buildShiftReportWhatsAppMessage({
      hotelName: 'فندق مهلي التجريبي',
      report: sampleReport,
      lang: 'ar',
    });
    const lines = msg.split('\n');

    expect(lines[0]).toBe('تقرير فندق مهلي التجريبي');
    expect(lines[1]).toBe('السبت - 2026-11-28');
    expect(msg).toContain('الموظف: سعد عبدالله الحربي');
    expect(msg).toContain('عدد العقود: 12');
    expect(msg).toContain('مبلغ الكاش: 2,500 ر.س');
    expect(msg).toContain('مبلغ الشبكة: 4,200 ر.س');
    expect(msg).toContain('الإجمالي: 6,700 ر.س');
    expect(msg).toContain('المهام المنجزة:\n• التواصل مع عملاء البوكينج\n• متابعة تنظيف الغرف');
    expect(msg).not.toContain('• متابعة زي العمال');
    expect(msg).toContain('استلام العهدة من الموظف: خالد محمد السالم | المبلغ: 500 ر.س');
    expect(msg).toContain('تسليم المهام للموظف التالي (فهد ناصر القحطاني):\nمتابعة خروج غرفة 204');
    expect(msg).toContain('الملاحظات: العمل يسير بشكل ممتاز');
  });

  it('builds WhatsApp URL directed to selected hotel phone number', () => {
    const url = buildShiftReportWhatsAppUrl({
      hotelName: 'فندق مهلي التجريبي',
      hotelPhone: '+966500000001',
      report: sampleReport,
      lang: 'ar',
    });

    expect(url.startsWith('https://wa.me/966500000001?text=')).toBe(true);
    expect(decodeURIComponent(url.split('?text=')[1])).toContain('تقرير فندق مهلي التجريبي');
  });
});
