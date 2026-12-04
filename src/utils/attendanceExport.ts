import type { TranslationKeys } from '../i18n/ar';
import type {
  EmployeeLeaveRequestRecord,
  HotelEmployeeRecord,
  Language,
  MonthlyEmployeeSummary,
} from '../types/guest';
import {
  calculateRemainingLeaveBalance,
  formatMinutesDuration,
} from './attendanceRules';

export interface AttendanceExportParams {
  hotelName: string;
  monthKey: string;
  summaries: MonthlyEmployeeSummary[];
  lang: Language;
  t: TranslationKeys;
}

export interface LeaveBalanceExportParams {
  hotelName: string;
  employees: HotelEmployeeRecord[];
  leaveRequests: EmployeeLeaveRequestRecord[];
  lang: Language;
  t: TranslationKeys;
}

function sanitizeFilenameSegment(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function computeTotals(summaries: MonthlyEmployeeSummary[]) {
  return summaries.reduce(
    (acc, item) => ({
      presentDays: acc.presentDays + item.presentDays,
      absentDays: acc.absentDays + item.absentDays,
      leavePermDays: acc.leavePermDays + item.leaveDays + item.permissionDays,
      totalWorkedMinutes: acc.totalWorkedMinutes + item.totalWorkedMinutes,
      totalLateMinutes: acc.totalLateMinutes + item.totalLateMinutes,
      totalEarlyLeaveMinutes: acc.totalEarlyLeaveMinutes + item.totalEarlyLeaveMinutes,
      totalOvertimeMinutes: acc.totalOvertimeMinutes + item.totalOvertimeMinutes,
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
}

export async function exportMonthlyAttendanceToExcel({
  hotelName,
  monthKey,
  summaries,
  lang,
  t,
}: AttendanceExportParams): Promise<void> {
  const XLSX = await import('xlsx');
  const totals = computeTotals(summaries);
  const dur = (mins: number) =>
    formatMinutesDuration(mins, t.attUnitHourShort, t.attUnitMinShort);

  const headerRow = [
    t.attColEmployee,
    t.attEmpDeptLabel,
    t.attEmpShiftLabel,
    t.attReportColPresentDays,
    t.attReportColAbsentDays,
    t.attReportColLeavePermDays,
    t.attReportColWorkedTotal,
    t.attReportColLateTotal,
    t.attReportColEarlyTotal,
    t.attReportColOvertimeTotal,
    t.attReportColLeaveRemaining,
  ];

  const dataRows = summaries.map((row) => [
    row.employeeName,
    row.jobTitle
      ? `${t.attDepartments[row.department]} - ${row.jobTitle}`
      : t.attDepartments[row.department],
    `${t.attShifts[row.shiftType]} (${row.shiftStart}–${row.shiftEnd})`,
    row.presentDays,
    row.absentDays,
    row.leaveDays + row.permissionDays,
    dur(row.totalWorkedMinutes),
    dur(row.totalLateMinutes),
    dur(row.totalEarlyLeaveMinutes),
    dur(row.totalOvertimeMinutes),
    `${row.annualLeaveRemaining} (${row.annualLeaveYear})`,
  ]);

  const totalsRow = [
    t.attReportTotalsRow,
    '',
    '',
    totals.presentDays,
    totals.absentDays,
    totals.leavePermDays,
    dur(totals.totalWorkedMinutes),
    dur(totals.totalLateMinutes),
    dur(totals.totalEarlyLeaveMinutes),
    dur(totals.totalOvertimeMinutes),
    '',
  ];

  const sheetData: (string | number)[][] = [
    [t.attReportTitle, hotelName, `${t.attReportMonthLabel}: ${monthKey}`],
    [],
    headerRow,
    ...dataRows,
    totalsRow,
  ];

  const worksheet = XLSX.utils.aoa_to_sheet(sheetData);
  worksheet['!cols'] = [
    { wch: 24 },
    { wch: 22 },
    { wch: 22 },
    { wch: 14 },
    { wch: 14 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
  ];
  worksheet['!views'] = [{ rightToLeft: lang === 'ar' }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, monthKey);
  const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const slug = sanitizeFilenameSegment(hotelName) || 'hotel';
  triggerBlobDownload(blob, `attendance-${slug}-${monthKey}.xlsx`);
}

interface PdfPageImage {
  jpegBytes: Uint8Array;
  pixelWidth: number;
  pixelHeight: number;
}

function buildMultiPagePdfFromJpegs(pages: PdfPageImage[]): Blob {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // index 0 unused; obj 1..N stored at offsets[1..N]
  let currentOffset = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    currentOffset += bytes.length;
  };
  const pushText = (text: string) => {
    pushBytes(encoder.encode(text));
  };

  pushText('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // Object allocation:
  // 1 = Catalog
  // 2 = Pages
  // For page i (0..P-1):
  //   pageObj = 3 + i*3
  //   contentObj = 4 + i*3
  //   imageObj = 5 + i*3
  const pageCount = pages.length;
  const pageObjIds: number[] = [];
  for (let i = 0; i < pageCount; i += 1) {
    pageObjIds.push(3 + i * 3);
  }

  // Obj 1: Catalog
  offsets[1] = currentOffset;
  pushText('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Obj 2: Pages
  offsets[2] = currentOffset;
  pushText(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>\nendobj\n`
  );

  // A4 Landscape in points: 841.89 x 595.28
  const pagePtWidth = 842;
  const pagePtHeight = 595;

  pages.forEach((page, i) => {
    const pageId = 3 + i * 3;
    const contentId = 4 + i * 3;
    const imageId = 5 + i * 3;
    const imageName = `/Im${i + 1}`;

    const contentStream = `q\n${pagePtWidth} 0 0 ${pagePtHeight} 0 0 cm\n${imageName} Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);

    // Page obj
    offsets[pageId] = currentOffset;
    pushText(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pagePtWidth} ${pagePtHeight}] /Resources << /XObject << ${imageName} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );

    // Content obj
    offsets[contentId] = currentOffset;
    pushText(`${contentId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushText('\nendstream\nendobj\n');

    // Image XObject
    offsets[imageId] = currentOffset;
    pushText(
      `${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${page.pixelWidth} /Height ${page.pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpegBytes.length} >>\nstream\n`
    );
    pushBytes(page.jpegBytes);
    pushText('\nendstream\nendobj\n');
  });

  const totalObjects = 2 + pageCount * 3;
  const xrefStart = currentOffset;
  pushText(`xref\n0 ${totalObjects + 1}\n`);
  pushText('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjects; id += 1) {
    const padded = String(offsets[id]).padStart(10, '0');
    pushText(`${padded} 00000 n \n`);
  }
  pushText(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`
  );

  const blobParts: BlobPart[] = chunks.map((chunk) => new Uint8Array(chunk));
  return new Blob(blobParts, { type: 'application/pdf' });
}

async function canvasToJpegBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) resolve(result);
        else reject(new Error('Failed to encode report page'));
      },
      'image/jpeg',
      0.94
    );
  });
  const arrayBuffer = await blob.arrayBuffer();
  return new Uint8Array(arrayBuffer);
}

export async function exportMonthlyAttendanceToPdf({
  hotelName,
  monthKey,
  summaries,
  lang,
  t,
}: AttendanceExportParams): Promise<void> {
  if (typeof document === 'undefined') {
    throw new Error('PDF export requires a browser environment.');
  }

  if (document.fonts && typeof document.fonts.ready !== 'undefined') {
    try {
      await document.fonts.ready;
    } catch {
      // Ignore font loading warnings and continue
    }
  }

  const isRtl = lang === 'ar';
  const fontFamily = isRtl
    ? '"Tajawal", -apple-system, BlinkMacSystemFont, sans-serif'
    : '"Inter", -apple-system, BlinkMacSystemFont, sans-serif';
  const dur = (mins: number) =>
    formatMinutesDuration(mins, t.attUnitHourShort, t.attUnitMinShort);
  const totals = computeTotals(summaries);

  // Canvas resolution matching A4 Landscape aspect ratio (842:595)
  const width = 1684;
  const height = 1190;
  const marginX = 64;
  const tableWidth = width - marginX * 2;
  const rowsPerPage = 13;

  type TableRowSpec = {
    cells: string[];
    isTotal?: boolean;
  };

  const allRows: TableRowSpec[] = summaries.map((row) => ({
    cells: [
      row.employeeName,
      t.attDepartments[row.department],
      `${t.attShifts[row.shiftType]} (${row.shiftStart}-${row.shiftEnd})`,
      String(row.presentDays),
      String(row.absentDays),
      String(row.leaveDays + row.permissionDays),
      dur(row.totalWorkedMinutes),
      dur(row.totalLateMinutes),
      dur(row.totalEarlyLeaveMinutes),
      dur(row.totalOvertimeMinutes),
      `${row.annualLeaveRemaining} ${t.attUnitDay}`,
    ],
  }));

  allRows.push({
    isTotal: true,
    cells: [
      t.attReportTotalsRow,
      '—',
      '—',
      String(totals.presentDays),
      String(totals.absentDays),
      String(totals.leavePermDays),
      dur(totals.totalWorkedMinutes),
      dur(totals.totalLateMinutes),
      dur(totals.totalEarlyLeaveMinutes),
      dur(totals.totalOvertimeMinutes),
      '—',
    ],
  });

  const headers = [
    t.attColEmployee,
    t.attEmpDeptLabel,
    t.attEmpShiftLabel,
    t.attReportColPresentDays,
    t.attReportColAbsentDays,
    t.attReportColLeavePermDays,
    t.attReportColWorkedTotal,
    t.attReportColLateTotal,
    t.attReportColEarlyTotal,
    t.attReportColOvertimeTotal,
    t.attReportColLeaveRemaining,
  ];

  // Column proportions summing to 1.0
  const colFractions = [0.15, 0.1, 0.13, 0.07, 0.07, 0.08, 0.08, 0.08, 0.08, 0.08, 0.08];
  const colWidths = colFractions.map((f) => f * tableWidth);

  const pageChunks: TableRowSpec[][] = [];
  for (let i = 0; i < allRows.length; i += rowsPerPage) {
    pageChunks.push(allRows.slice(i, i + rowsPerPage));
  }
  if (pageChunks.length === 0) {
    pageChunks.push([]);
  }

  const pageImages: PdfPageImage[] = [];

  for (let p = 0; p < pageChunks.length; p += 1) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    // Background
    ctx.fillStyle = '#FAF7F2';
    ctx.fillRect(0, 0, width, height);

    // Header band
    ctx.fillStyle = '#2C2C2C';
    ctx.fillRect(0, 0, width, 150);
    ctx.fillStyle = '#E8A588';
    ctx.fillRect(0, 144, width, 6);

    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.fillStyle = '#FAF7F2';
    ctx.font = `700 34px ${fontFamily}`;
    const titleX = isRtl ? width - marginX : marginX;
    ctx.fillText(t.attReportTitle, titleX, 64);

    ctx.fillStyle = '#E8A588';
    ctx.font = `600 22px ${fontFamily}`;
    ctx.fillText(`${hotelName}  ·  ${t.attReportMonthLabel}: ${monthKey}`, titleX, 108);

    // Page indicator
    ctx.textAlign = isRtl ? 'left' : 'right';
    ctx.fillStyle = '#FAF7F2';
    ctx.font = `500 18px ${fontFamily}`;
    const metaX = isRtl ? marginX : width - marginX;
    ctx.fillText(`${p + 1} / ${pageChunks.length}`, metaX, 108);

    // Table geometry
    const tableTop = 190;
    const headerHeight = 58;
    const rowHeight = 62;

    // Draw table header
    ctx.fillStyle = '#F4EFEA';
    ctx.fillRect(marginX, tableTop, tableWidth, headerHeight);
    ctx.strokeStyle = 'rgba(44, 44, 44, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(marginX, tableTop, tableWidth, headerHeight);

    const drawRowCells = (
      cells: string[],
      y: number,
      h: number,
      isHeader: boolean,
      isTotal?: boolean
    ) => {
      let cursorX = isRtl ? marginX + tableWidth : marginX;
      ctx.font = `${isHeader || isTotal ? 700 : 500} ${isHeader ? 18 : 19}px ${fontFamily}`;
      ctx.fillStyle = isTotal ? '#8C5338' : '#2C2C2C';
      ctx.textBaseline = 'middle';

      for (let c = 0; c < cells.length; c += 1) {
        const cw = colWidths[c];
        const cellLeft = isRtl ? cursorX - cw : cursorX;

        // Vertical divider
        if (c > 0) {
          ctx.beginPath();
          ctx.moveTo(isRtl ? cursorX : cellLeft, y);
          ctx.lineTo(isRtl ? cursorX : cellLeft, y + h);
          ctx.strokeStyle = 'rgba(44, 44, 44, 0.1)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        const textPadding = 12;
        const maxTextWidth = cw - textPadding * 2;
        const text = cells[c] ?? '';
        // First 3 columns align start; numeric columns center
        if (c < 3) {
          ctx.textAlign = isRtl ? 'right' : 'left';
          const tx = isRtl ? cellLeft + cw - textPadding : cellLeft + textPadding;
          ctx.fillText(text, tx, y + h / 2, maxTextWidth);
        } else {
          ctx.textAlign = 'center';
          ctx.fillText(text, cellLeft + cw / 2, y + h / 2, maxTextWidth);
        }

        cursorX = isRtl ? cursorX - cw : cursorX + cw;
      }
    };

    drawRowCells(headers, tableTop, headerHeight, true);

    const rows = pageChunks[p];
    rows.forEach((row, rIdx) => {
      const y = tableTop + headerHeight + rIdx * rowHeight;
      ctx.fillStyle = row.isTotal
        ? '#E8A58830'
        : rIdx % 2 === 0
          ? '#FFFFFF'
          : '#FAF7F2';
      ctx.fillRect(marginX, y, tableWidth, rowHeight);

      ctx.strokeStyle = row.isTotal
        ? 'rgba(140, 83, 56, 0.35)'
        : 'rgba(44, 44, 44, 0.1)';
      ctx.lineWidth = row.isTotal ? 1.5 : 1;
      ctx.strokeRect(marginX, y, tableWidth, rowHeight);

      drawRowCells(row.cells, y, rowHeight, false, row.isTotal);
    });

    // Footer timestamp
    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.fillStyle = '#685F58';
    ctx.font = `400 16px ${fontFamily}`;
    const generatedText = new Date().toLocaleString(
      isRtl ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-US'
    );
    ctx.fillText(generatedText, titleX, height - 38);

    const jpegBytes = await canvasToJpegBytes(canvas);
    pageImages.push({
      jpegBytes,
      pixelWidth: width,
      pixelHeight: height,
    });
  }

  const pdfBlob = buildMultiPagePdfFromJpegs(pageImages);
  const slug = sanitizeFilenameSegment(hotelName) || 'hotel';
  triggerBlobDownload(pdfBlob, `attendance-report-${slug}-${monthKey}.pdf`);
}

export async function exportLeaveBalancesToExcel({
  hotelName,
  employees,
  leaveRequests,
  lang,
  t,
}: LeaveBalanceExportParams): Promise<void> {
  const XLSX = await import('xlsx');
  const sortedEmployees = [...employees].sort((a, b) =>
    a.fullName.localeCompare(b.fullName)
  );

  let sumEntitled = 0;
  let sumUsed = 0;
  let sumRemaining = 0;

  const balanceHeaders = [
    t.attColEmployee,
    t.attEmpDeptLabel,
    t.leaveColYear,
    t.leaveColEntitled,
    t.leaveColUsed,
    t.leaveColRemaining,
  ];

  const balanceRows = sortedEmployees.map((emp) => {
    const remaining = calculateRemainingLeaveBalance(
      emp.annualLeaveEntitlement,
      emp.annualLeaveUsed
    );
    sumEntitled += emp.annualLeaveEntitlement;
    sumUsed += emp.annualLeaveUsed;
    sumRemaining += remaining;
    return [
      emp.fullName,
      emp.jobTitle
        ? `${t.attDepartments[emp.department]} - ${emp.jobTitle}`
        : t.attDepartments[emp.department],
      emp.annualLeaveYear,
      emp.annualLeaveEntitlement,
      emp.annualLeaveUsed,
      remaining,
    ];
  });

  const balanceSheetData: (string | number)[][] = [
    [t.leaveExportBalancesTitle, hotelName],
    [],
    balanceHeaders,
    ...balanceRows,
    [t.attReportTotalsRow, '', '', sumEntitled, sumUsed, sumRemaining],
  ];

  const balanceSheet = XLSX.utils.aoa_to_sheet(balanceSheetData);
  balanceSheet['!cols'] = [
    { wch: 26 },
    { wch: 24 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
  ];
  balanceSheet['!views'] = [{ rightToLeft: lang === 'ar' }];

  const formatReqStatus = (status: EmployeeLeaveRequestRecord['status']) => {
    if (status === 'pending') return t.leaveStatusPending;
    if (status === 'approved') return t.leaveStatusApproved;
    if (status === 'rejected') return t.leaveStatusRejected;
    return t.leaveStatusCancelled;
  };

  const requestsHeaders = [
    t.attColEmployee,
    t.leaveColType,
    t.leaveColYear,
    t.leaveStartDateLabel,
    t.leaveEndDateLabel,
    t.leaveColDays,
    t.attColStatus,
    t.attColNotes,
  ];

  const requestsRows = leaveRequests.map((req) => [
    req.employeeName,
    req.leaveType === 'sick' ? t.leaveTypeSick : t.leaveTypeAnnual,
    req.year,
    req.startDate,
    req.endDate,
    req.daysCount,
    formatReqStatus(req.status),
    req.notes || '',
  ]);

  const requestsSheetData: (string | number)[][] = [
    [t.leaveHistoryTitle, hotelName],
    [],
    requestsHeaders,
    ...requestsRows,
  ];

  const requestsSheet = XLSX.utils.aoa_to_sheet(requestsSheetData);
  requestsSheet['!cols'] = [
    { wch: 24 },
    { wch: 14 },
    { wch: 10 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 },
    { wch: 18 },
    { wch: 30 },
  ];
  requestsSheet['!views'] = [{ rightToLeft: lang === 'ar' }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, balanceSheet, 'Leave Balances');
  XLSX.utils.book_append_sheet(workbook, requestsSheet, 'Leave Requests');
  const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const slug = sanitizeFilenameSegment(hotelName) || 'hotel';
  triggerBlobDownload(blob, `annual-leaves-${slug}.xlsx`);
}

export async function exportLeaveBalancesToPdf({
  hotelName,
  employees,
  leaveRequests,
  lang,
  t,
}: LeaveBalanceExportParams): Promise<void> {
  if (typeof document === 'undefined') {
    throw new Error('PDF export requires a browser environment.');
  }

  if (document.fonts && typeof document.fonts.ready !== 'undefined') {
    try {
      await document.fonts.ready;
    } catch {
      // Ignore font loading warnings and continue
    }
  }

  const isRtl = lang === 'ar';
  const fontFamily = isRtl
    ? '"Tajawal", -apple-system, BlinkMacSystemFont, sans-serif'
    : '"Inter", -apple-system, BlinkMacSystemFont, sans-serif';

  const width = 1684;
  const height = 1190;
  const marginX = 64;
  const tableWidth = width - marginX * 2;
  const rowsPerPage = 13;

  const sortedEmployees = [...employees].sort((a, b) =>
    a.fullName.localeCompare(b.fullName)
  );

  let sumEntitled = 0;
  let sumUsed = 0;
  let sumRemaining = 0;

  type TableRowSpec = { cells: string[]; isTotal?: boolean };
  const balanceRows: TableRowSpec[] = sortedEmployees.map((emp) => {
    const remaining = calculateRemainingLeaveBalance(
      emp.annualLeaveEntitlement,
      emp.annualLeaveUsed
    );
    sumEntitled += emp.annualLeaveEntitlement;
    sumUsed += emp.annualLeaveUsed;
    sumRemaining += remaining;
    return {
      cells: [
        emp.fullName,
        t.attDepartments[emp.department],
        String(emp.annualLeaveYear),
        `${emp.annualLeaveEntitlement} ${t.attUnitDay}`,
        `${emp.annualLeaveUsed} ${t.attUnitDay}`,
        `${remaining} ${t.attUnitDay}`,
      ],
    };
  });

  balanceRows.push({
    isTotal: true,
    cells: [
      t.attReportTotalsRow,
      '—',
      '—',
      `${sumEntitled} ${t.attUnitDay}`,
      `${sumUsed} ${t.attUnitDay}`,
      `${sumRemaining} ${t.attUnitDay}`,
    ],
  });

  const balanceHeaders = [
    t.attColEmployee,
    t.attEmpDeptLabel,
    t.leaveColYear,
    t.leaveColEntitled,
    t.leaveColUsed,
    t.leaveColRemaining,
  ];
  const balanceColFractions = [0.28, 0.2, 0.12, 0.13, 0.13, 0.14];

  const formatReqStatus = (status: EmployeeLeaveRequestRecord['status']) => {
    if (status === 'pending') return t.leaveStatusPending;
    if (status === 'approved') return t.leaveStatusApproved;
    if (status === 'rejected') return t.leaveStatusRejected;
    return t.leaveStatusCancelled;
  };

  const requestRows: TableRowSpec[] = leaveRequests.map((req) => ({
    cells: [
      req.employeeName,
      req.leaveType === 'sick' ? t.leaveTypeSick : t.leaveTypeAnnual,
      `${req.startDate} → ${req.endDate}`,
      `${req.daysCount} ${t.attUnitDay}`,
      formatReqStatus(req.status),
      req.notes || '—',
    ],
  }));
  const requestHeaders = [
    t.attColEmployee,
    t.leaveColType,
    t.leaveColPeriod,
    t.leaveColDays,
    t.attColStatus,
    t.attColNotes,
  ];
  const requestColFractions = [0.22, 0.11, 0.23, 0.1, 0.15, 0.19];

  interface SectionPage {
    subtitle: string;
    headers: string[];
    colFractions: number[];
    rows: TableRowSpec[];
  }

  const sectionPages: SectionPage[] = [];
  for (let i = 0; i < balanceRows.length; i += rowsPerPage) {
    sectionPages.push({
      subtitle: t.leaveBalancesTableTitle,
      headers: balanceHeaders,
      colFractions: balanceColFractions,
      rows: balanceRows.slice(i, i + rowsPerPage),
    });
  }
  for (let i = 0; i < requestRows.length; i += rowsPerPage) {
    sectionPages.push({
      subtitle: t.leaveHistoryTitle,
      headers: requestHeaders,
      colFractions: requestColFractions,
      rows: requestRows.slice(i, i + rowsPerPage),
    });
  }
  if (sectionPages.length === 0) {
    sectionPages.push({
      subtitle: t.leaveBalancesTableTitle,
      headers: balanceHeaders,
      colFractions: balanceColFractions,
      rows: [],
    });
  }

  const pageImages: PdfPageImage[] = [];
  for (let p = 0; p < sectionPages.length; p += 1) {
    const spec = sectionPages[p];
    const colWidths = spec.colFractions.map((f) => f * tableWidth);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');

    ctx.fillStyle = '#FAF7F2';
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = '#2C2C2C';
    ctx.fillRect(0, 0, width, 150);
    ctx.fillStyle = '#E8A588';
    ctx.fillRect(0, 144, width, 6);

    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.fillStyle = '#FAF7F2';
    ctx.font = `700 34px ${fontFamily}`;
    const titleX = isRtl ? width - marginX : marginX;
    ctx.fillText(t.leaveExportBalancesTitle, titleX, 64);

    ctx.fillStyle = '#E8A588';
    ctx.font = `600 22px ${fontFamily}`;
    ctx.fillText(`${hotelName}  ·  ${spec.subtitle}`, titleX, 108);

    ctx.textAlign = isRtl ? 'left' : 'right';
    ctx.fillStyle = '#FAF7F2';
    ctx.font = `500 18px ${fontFamily}`;
    const metaX = isRtl ? marginX : width - marginX;
    ctx.fillText(`${p + 1} / ${sectionPages.length}`, metaX, 108);

    const tableTop = 190;
    const headerHeight = 58;
    const rowHeight = 62;

    ctx.fillStyle = '#F4EFEA';
    ctx.fillRect(marginX, tableTop, tableWidth, headerHeight);
    ctx.strokeStyle = 'rgba(44, 44, 44, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(marginX, tableTop, tableWidth, headerHeight);

    const drawRowCells = (
      cells: string[],
      y: number,
      h: number,
      isHeader: boolean,
      isTotal?: boolean
    ) => {
      let cursorX = isRtl ? marginX + tableWidth : marginX;
      ctx.font = `${isHeader || isTotal ? 700 : 500} ${isHeader ? 18 : 19}px ${fontFamily}`;
      ctx.fillStyle = isTotal ? '#8C5338' : '#2C2C2C';
      ctx.textBaseline = 'middle';

      for (let c = 0; c < cells.length; c += 1) {
        const cw = colWidths[c];
        const cellLeft = isRtl ? cursorX - cw : cursorX;

        if (c > 0) {
          ctx.beginPath();
          ctx.moveTo(isRtl ? cursorX : cellLeft, y);
          ctx.lineTo(isRtl ? cursorX : cellLeft, y + h);
          ctx.strokeStyle = 'rgba(44, 44, 44, 0.1)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        const textPadding = 12;
        const maxTextWidth = cw - textPadding * 2;
        const text = cells[c] ?? '';
        if (c < 2) {
          ctx.textAlign = isRtl ? 'right' : 'left';
          const tx = isRtl ? cellLeft + cw - textPadding : cellLeft + textPadding;
          ctx.fillText(text, tx, y + h / 2, maxTextWidth);
        } else {
          ctx.textAlign = 'center';
          ctx.fillText(text, cellLeft + cw / 2, y + h / 2, maxTextWidth);
        }

        cursorX = isRtl ? cursorX - cw : cursorX + cw;
      }
    };

    drawRowCells(spec.headers, tableTop, headerHeight, true);

    spec.rows.forEach((row, rIdx) => {
      const y = tableTop + headerHeight + rIdx * rowHeight;
      ctx.fillStyle = row.isTotal
        ? '#E8A58830'
        : rIdx % 2 === 0
          ? '#FFFFFF'
          : '#FAF7F2';
      ctx.fillRect(marginX, y, tableWidth, rowHeight);

      ctx.strokeStyle = row.isTotal
        ? 'rgba(140, 83, 56, 0.35)'
        : 'rgba(44, 44, 44, 0.1)';
      ctx.lineWidth = row.isTotal ? 1.5 : 1;
      ctx.strokeRect(marginX, y, tableWidth, rowHeight);

      drawRowCells(row.cells, y, rowHeight, false, row.isTotal);
    });

    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.fillStyle = '#685F58';
    ctx.font = `400 16px ${fontFamily}`;
    const generatedText = new Date().toLocaleString(
      isRtl ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-US'
    );
    ctx.fillText(generatedText, titleX, height - 38);

    const jpegBytes = await canvasToJpegBytes(canvas);
    pageImages.push({
      jpegBytes,
      pixelWidth: width,
      pixelHeight: height,
    });
  }

  const pdfBlob = buildMultiPagePdfFromJpegs(pageImages);
  const slug = sanitizeFilenameSegment(hotelName) || 'hotel';
  triggerBlobDownload(pdfBlob, `annual-leaves-${slug}.pdf`);
}
