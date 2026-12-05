export type Language = 'ar' | 'en';

export type AppViewMode = 'guest' | 'hotel' | 'owner';

export type PublicLegalPage = 'privacy' | 'delete-account' | null;

export type HotelStatus = 'pending' | 'approved' | 'suspended';

export interface HotelArchivedEfficiencyStats {
  loyaltyUsesCount: number;
  appUsesCount: number;
  guestsCount: number;
  loyaltyTotalAmount: number;
}

export interface HotelRecord {
  id: string;
  name: string;
  ownerUid: string;
  status: HotelStatus;
  isActive: boolean;
  expiresAt: Date | null;
  createdAt: Date | null;
  updatedAt: Date | null;
  termsText?: string;
  welcomeTemplate?: string;
  cardBadgeImage?: string | null;
  cardBadgeShape?: CardBadgeShape | null;
  shiftSettings?: ShiftPeriodSettings;
  archivedStats?: HotelArchivedEfficiencyStats | null;
  rooms?: string[];
}

export interface HotelPrivateInfo {
  hotelId: string;
  ownerUid: string;
  email: string;
  emailHash?: string;
  ownerEmail: string;
  receptionPhone: string;
  updatedAt: Date | null;
}

export interface HotelManagementAccount {
  hotelId: string;
  ownerUid: string;
  email: string;
  emailHash: string;
  passwordHash: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface HotelWithPrivate extends HotelRecord {
  email?: string;
  ownerEmail?: string;
  receptionPhone?: string;
}

export type DocumentType =
  | 'national_id'
  | 'iqama'
  | 'passport'
  | 'family_register'
  | 'unknown';

export type CalendarType = 'hijri' | 'gregorian' | 'unknown';

export type SexType = 'male' | 'female' | '';

export type VisitPurposeId =
  | 'tourism'
  | 'business'
  | 'family_friends'
  | 'medical'
  | 'hajj_umrah'
  | 'other';

export type BookingSourceId = 'booking_com' | 'reception';

export interface NameParts {
  firstName: string | null;
  fatherName: string | null;
  grandfatherName: string | null;
  familyName: string | null;
}

export interface FamilyMember {
  id: string;
  fullName: string;
  nameParts?: NameParts;
  documentNumber: string;
  sex: SexType;
  dateOfBirth: string;
  birthCalendar: CalendarType;
  relationship: string;
}

export interface ExtractedDocumentData {
  documentType: DocumentType;
  fullName: string | null;
  nameParts: NameParts;
  documentNumber: string | null;
  nationality: string | null;
  sex: SexType | null;
  dateOfBirth: string | null;
  birthCalendar: CalendarType | null;
  expiryDate: string | null;
  expiryCalendar: CalendarType | null;
  versionNumber: string | null;
  familyMembers: Omit<FamilyMember, 'id'>[];
  unreadableFields: string[];
  warnings: string[];
}

export interface CompanionGuest {
  id: string;
  fullName: string;
  documentType: DocumentType;
  documentNumber: string;
  nationality: string;
  sex: SexType;
  dateOfBirth: string;
  birthCalendar: CalendarType;
  expiryDate: string;
  expiryCalendar: CalendarType;
  versionNumber: string;
  borderNumber: string;
  borderNumberUnknown: boolean;
  mobileNumber: string;
}

export interface GuestFormData {
  fullName: string;
  nameParts: NameParts;
  documentType: DocumentType;
  documentNumber: string;
  nationality: string;
  sex: SexType;
  dateOfBirth: string;
  birthCalendar: CalendarType;
  expiryDate: string;
  expiryCalendar: CalendarType;
  versionNumber: string;
  borderNumber: string;
  borderNumberUnknown: boolean;
  mobileNumber: string;
  // Family register selections
  familyMembers: FamilyMember[];
  primaryMemberId: string | null;
  accompanyingMemberIds: string[];
  // Separate companions (Iqama / Passport guests)
  companions: CompanionGuest[];
  // Visit & Booking (always chosen manually by guest)
  purposeOfVisit: VisitPurposeId | '';
  otherPurposeDetail: string;
  bookingSource: BookingSourceId | '';
  bookingReference: string;
}

export interface DocumentImageSlot {
  id: 'front' | 'back';
  file: File;
  previewUrl: string;
  base64: string;
  mimeType: string;
}

export interface LockedMemberFields {
  fullName?: boolean;
  relationship?: boolean;
  documentNumber?: boolean;
  dateOfBirth?: boolean;
}

export interface LockedFormFields {
  documentType?: boolean;
  fullName?: boolean;
  documentNumber?: boolean;
  nationality?: boolean;
  sex?: boolean;
  dateOfBirth?: boolean;
  expiryDate?: boolean;
  versionNumber?: boolean;
  familyMembers: Record<string, LockedMemberFields>;
}

export type ValidationFieldKey =
  | keyof GuestFormData
  | 'declaration'
  | 'hotelTerms'
  | 'accompanyingMemberBirthDates'
  | 'accompanyingMemberNames'
  | 'companionsIncomplete';

export interface ValidationIssue {
  field: ValidationFieldKey;
  messageKey: string;
}

export interface ValidationResult {
  canOpenWhatsApp: boolean;
  isDataComplete: boolean;
  missingRequiredFields: ValidationFieldKey[];
  missingNotesAr: string[];
  missingNotesEn: string[];
}

export type CheckinSessionStatus = 'pending' | 'approved' | 'cancelled';

export type GuestCardOccasion =
  | 'classic'
  | 'family'
  | 'honeymoon'
  | 'business'
  | 'celebration';

export type CardBadgeShape = 'circle' | 'square' | 'rectangle';

export interface CheckinPassportData {
  documentType: DocumentType;
  documentNumber: string;
  sex: SexType;
  dateOfBirth: string;
  birthCalendar: CalendarType;
  expiryDate: string;
  expiryCalendar: CalendarType;
  versionNumber: string;
  borderNumber: string;
  borderNumberUnknown: boolean;
  mobileNumber: string;
  familyMembers: FamilyMember[];
  primaryMemberId: string | null;
  accompanyingMemberIds: string[];
  companions?: CompanionGuest[];
  purposeOfVisit: VisitPurposeId | '';
  otherPurposeDetail: string;
  bookingSource: BookingSourceId | '';
  bookingReference: string;
}

export interface CheckinSessionRecord {
  id: string;
  hotelId: string;
  hotelName: string;
  hotelOwnerUid: string;
  guestName: string;
  nationality: string;
  passportData: CheckinPassportData;
  status: CheckinSessionStatus;
  roomNumber: string | null;
  welcomeMessage: string | null;
  roomPrice: number | null;
  discountedPrice: number | null;
  discountPercent: number | null;
  breakfastIncluded?: boolean | null;
  cardOccasion?: GuestCardOccasion | null;
  giftNote?: string | null;
  cardBadgeImage?: string | null;
  cardBadgeShape?: CardBadgeShape | null;
  issuedLoyaltyCode?: string | null;
  issuedLoyaltyMaxUses?: number | null;
  appliedLoyaltyCode?: string | null;
  appliedLoyaltyReferencePrice?: number | null;
  appliedLoyaltyIssuerName?: string | null;
  appliedLoyaltyUseNumber?: number | null;
  loyaltyCardRevoked?: boolean;
  createdAt: Date | null;
  approvedAt: Date | null;
  cancelledAt?: Date | null;
}

export interface LoyaltyCardRecord {
  code: string;
  hotelId: string;
  hotelName: string;
  ownerUid: string;
  sourceSessionId: string;
  issuerGuestName: string;
  referencePrice: number;
  discountPercent: number;
  maxUses: number;
  usedCount: number;
  isActive: boolean;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export type EmployeeDepartment =
  | 'reception'
  | 'housekeeping'
  | 'security'
  | 'maintenance'
  | 'management'
  | 'other';

export type EmployeeShiftType = 'morning' | 'evening' | 'night';

export type ShiftSlotKey = 'morning' | 'evening';

export type WeeklyScheduleStatus = 'draft' | 'approved';

export interface ShiftTimeWindow {
  start: string;
  end: string;
}

export interface ShiftPeriodSettings {
  morning: ShiftTimeWindow;
  evening: ShiftTimeWindow;
}

export interface DayShiftAssignment {
  morning: string[];
  evening: string[];
  morningLocations?: Record<string, string>;
  eveningLocations?: Record<string, string>;
}

export interface WeeklyShiftScheduleRecord {
  id: string;
  hotelId: string;
  ownerUid: string;
  weekStartKey: string;
  weekEndKey: string;
  status: WeeklyScheduleStatus;
  shifts: ShiftPeriodSettings;
  assignments: Record<string, DayShiftAssignment>;
  approvedAt: Date | null;
  approvedByName: string | null;
  approvedByEmail: string | null;
  approvedByUid: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export type AttendanceStatus = 'present' | 'absent' | 'leave' | 'permission';

export type AttendanceFilterPeriod = 'day' | 'week' | 'month';

export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type EmployeeLeaveType = 'annual' | 'sick';

export type LeaveRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface HotelEmployeeRecord {
  id: string;
  hotelId: string;
  ownerUid: string;
  fullName: string;
  nationalId: string;
  mobileNumber: string;
  department: EmployeeDepartment;
  jobTitle: string;
  shiftType: EmployeeShiftType;
  shiftStart: string;
  shiftEnd: string;
  workDays: DayOfWeek[];
  startDate?: string;
  birthDate?: string;
  annualLeaveEntitlement: number;
  annualLeaveUsed: number;
  annualLeaveYear: number;
  isActive: boolean;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface EmployeeWeekScheduleRecord {
  id: string;
  hotelId: string;
  ownerUid: string;
  employeeId: string;
  weekStartKey: string;
  workDays: DayOfWeek[];
  shiftType: EmployeeShiftType;
  shiftStart: string;
  shiftEnd: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface EmployeeLeaveRequestRecord {
  id: string;
  hotelId: string;
  ownerUid: string;
  employeeId: string;
  employeeName: string;
  department: EmployeeDepartment;
  leaveType: EmployeeLeaveType;
  year: number;
  startDate: string;
  endDate: string;
  daysCount: number;
  workDateKeys: string[];
  notes: string;
  status: LeaveRequestStatus;
  createdAt: Date | null;
  updatedAt: Date | null;
  approvedAt?: Date | null;
  rejectedAt?: Date | null;
  cancelledAt: Date | null;
}

export interface EmployeeAttendanceRecord {
  id: string;
  hotelId: string;
  ownerUid: string;
  employeeId: string;
  employeeName: string;
  department: EmployeeDepartment;
  shiftType: EmployeeShiftType;
  shiftStart: string;
  shiftEnd: string;
  dateKey: string;
  status: AttendanceStatus;
  leaveType?: 'annual' | 'sick' | 'special' | null;
  leaveRequestId?: string | null;
  checkInAt: Date | null;
  checkOutAt: Date | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  notes: string;
  workedMinutes: number;
  lateMinutes: number;
  earlyLeaveMinutes: number;
  overtimeMinutes: number;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface MonthlyEmployeeSummary {
  employeeId: string;
  employeeName: string;
  department: EmployeeDepartment;
  jobTitle: string;
  shiftType: EmployeeShiftType;
  shiftStart: string;
  shiftEnd: string;
  presentDays: number;
  absentDays: number;
  leaveDays: number;
  permissionDays: number;
  totalWorkedMinutes: number;
  totalLateMinutes: number;
  totalEarlyLeaveMinutes: number;
  totalOvertimeMinutes: number;
  annualLeaveEntitlement: number;
  annualLeaveUsed: number;
  annualLeaveRemaining: number;
  annualLeaveYear: number;
}

export interface ShiftReportTasks {
  contactBookingGuests: boolean;
  followUpRoomCleaning: boolean;
  followUpStaffUniforms: boolean;
  receivedCustody: boolean;
}

export interface EmployeeShiftReportRecord {
  id: string;
  hotelId: string;
  ownerUid: string;
  employeeId: string | null;
  employeeName: string;
  dateKey: string;
  shiftType: EmployeeShiftType;
  contractsCount: number;
  cashAmount: number;
  networkAmount: number;
  tasks: ShiftReportTasks;
  custodyAmount: number;
  custodyFromEmployee: string;
  handoverTasks: string;
  nextEmployeeName: string;
  notes: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}


