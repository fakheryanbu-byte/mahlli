export type HotelScheduleViewType = 'weekly' | 'monthly';

export type HotelSchedulePeriodNumber = 1 | 2 | 3;

export interface HotelSchedulePeriod {
  periodNumber: HotelSchedulePeriodNumber;
  name: string;
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
}

export interface HotelScheduleAssignment {
  date: string; // YYYY-MM-DD
  periodNumber: HotelSchedulePeriodNumber;
  employeeIds: string[];
}

export interface HotelScheduleDocument {
  id: string;
  hotelId: string;
  ownerUid: string;
  viewType: HotelScheduleViewType;
  periodStartKey: string; // YYYY-MM-DD (Sunday for weekly, YYYY-MM-01 for monthly)
  periodEndKey: string;   // YYYY-MM-DD (Saturday for weekly, last day of month for monthly)
  periods: HotelSchedulePeriod[];
  assignments: HotelScheduleAssignment[];
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface MultiShiftConflict {
  date: string;
  employeeId: string;
  periodNumbers: HotelSchedulePeriodNumber[];
}
