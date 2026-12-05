import { toAsciiDigits } from './documentRules';

export const MAX_HOTEL_ROOMS = 1000;
export const MAX_ROOM_RANGE_SPAN = 500;
export const ROOM_NUMBER_MAX_LENGTH = 20;

export type RoomRangeErrorReason =
  | 'invalid_from'
  | 'invalid_to'
  | 'reversed_range'
  | 'range_too_large';

export type ExpandRoomRangeResult =
  | { ok: true; rooms: string[] }
  | { ok: false; reason: RoomRangeErrorReason };

export interface RoomRangeGroup {
  start: string;
  end: string;
  count: number;
  rooms: string[];
}

export function sanitizeRoomNumericInput(raw: string): string {
  return toAsciiDigits(raw).replace(/[^0-9]/g, '').slice(0, 6);
}

export function compareRoomNumbers(a: string, b: string): number {
  const aIsInt = /^\d+$/.test(a);
  const bIsInt = /^\d+$/.test(b);
  if (aIsInt && bIsInt) {
    const diff = Number(a) - Number(b);
    if (diff !== 0) return diff;
    return a.length - b.length;
  }
  return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
}

export function normalizeHotelRooms(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string' && typeof item !== 'number') continue;
    const cleaned = toAsciiDigits(String(item)).trim().slice(0, ROOM_NUMBER_MAX_LENGTH);
    if (!cleaned) continue;
    unique.add(cleaned);
    if (unique.size >= MAX_HOTEL_ROOMS) break;
  }
  return Array.from(unique).sort(compareRoomNumbers);
}

export function expandRoomRange(fromRaw: string, toRaw: string): ExpandRoomRangeResult {
  const fromClean = toAsciiDigits(fromRaw).trim();
  const toCleanInput = toAsciiDigits(toRaw).trim();

  if (!fromClean || !/^\d+$/.test(fromClean)) {
    return { ok: false, reason: 'invalid_from' };
  }

  const toClean = toCleanInput === '' ? fromClean : toCleanInput;
  if (!/^\d+$/.test(toClean)) {
    return { ok: false, reason: 'invalid_to' };
  }

  const fromNum = Number.parseInt(fromClean, 10);
  const toNum = Number.parseInt(toClean, 10);

  if (!Number.isSafeInteger(fromNum) || fromNum < 0 || fromNum > 999999) {
    return { ok: false, reason: 'invalid_from' };
  }
  if (!Number.isSafeInteger(toNum) || toNum < 0 || toNum > 999999) {
    return { ok: false, reason: 'invalid_to' };
  }
  if (toNum < fromNum) {
    return { ok: false, reason: 'reversed_range' };
  }

  const count = toNum - fromNum + 1;
  if (count > MAX_ROOM_RANGE_SPAN) {
    return { ok: false, reason: 'range_too_large' };
  }

  const preservePadding =
    fromClean.startsWith('0') &&
    fromClean.length > 1 &&
    fromClean.length === toClean.length;
  const padWidth = preservePadding ? fromClean.length : 0;

  const rooms: string[] = [];
  for (let n = fromNum; n <= toNum; n += 1) {
    rooms.push(padWidth > 0 ? String(n).padStart(padWidth, '0') : String(n));
  }
  return { ok: true, rooms };
}

export function mergeHotelRooms(
  existing: readonly string[],
  additions: readonly string[]
): {
  rooms: string[];
  addedCount: number;
  duplicateCount: number;
  overflow: boolean;
} {
  const base = normalizeHotelRooms(existing);
  const set = new Set<string>(base);
  let addedCount = 0;
  let duplicateCount = 0;
  let overflow = false;

  for (const rawRoom of additions) {
    const cleaned = toAsciiDigits(String(rawRoom)).trim().slice(0, ROOM_NUMBER_MAX_LENGTH);
    if (!cleaned) continue;
    if (set.has(cleaned)) {
      duplicateCount += 1;
      continue;
    }
    if (set.size >= MAX_HOTEL_ROOMS) {
      overflow = true;
      continue;
    }
    set.add(cleaned);
    addedCount += 1;
  }

  return {
    rooms: Array.from(set).sort(compareRoomNumbers),
    addedCount,
    duplicateCount,
    overflow,
  };
}

export function removeHotelRooms(
  existing: readonly string[],
  toRemove: readonly string[]
): string[] {
  const removeSet = new Set(toRemove);
  return existing.filter((room) => !removeSet.has(room));
}

export function groupRoomsIntoRanges(rooms: readonly string[]): RoomRangeGroup[] {
  const sorted = normalizeHotelRooms(rooms);
  if (sorted.length === 0) return [];

  const groups: RoomRangeGroup[] = [];
  let currentRooms: string[] = [sorted[0]];
  let currentStart = sorted[0];
  let currentEnd = sorted[0];

  const isConsecutive = (prev: string, next: string): boolean => {
    if (!/^\d+$/.test(prev) || !/^\d+$/.test(next)) return false;
    const prevPadded = prev.startsWith('0') && prev.length > 1;
    const nextPadded = next.startsWith('0') && next.length > 1;
    if (prevPadded !== nextPadded) return false;
    if (prevPadded && prev.length !== next.length) return false;
    return Number(next) === Number(prev) + 1;
  };

  for (let i = 1; i < sorted.length; i += 1) {
    const next = sorted[i];
    if (isConsecutive(currentEnd, next)) {
      currentRooms.push(next);
      currentEnd = next;
    } else {
      groups.push({
        start: currentStart,
        end: currentEnd,
        count: currentRooms.length,
        rooms: currentRooms,
      });
      currentStart = next;
      currentEnd = next;
      currentRooms = [next];
    }
  }

  groups.push({
    start: currentStart,
    end: currentEnd,
    count: currentRooms.length,
    rooms: currentRooms,
  });

  return groups;
}

export function areRoomListsEqual(
  a: readonly string[],
  b: readonly string[]
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
