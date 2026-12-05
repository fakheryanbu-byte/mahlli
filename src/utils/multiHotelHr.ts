import type { HotelWithPrivate } from '../types/guest';

/**
 * Pure helpers for managing multi-hotel HR data (employees, attendance,
 * schedules, leave requests, and shift reports) from a single owner account.
 */

export function buildHotelNameMap(
  hotels: readonly Pick<HotelWithPrivate, 'id' | 'name'>[]
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const h of hotels) {
    map[h.id] = h.name;
  }
  return map;
}

export function buildHotelPhoneMap(
  hotels: readonly Pick<HotelWithPrivate, 'id' | 'receptionPhone'>[]
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const h of hotels) {
    if (h.receptionPhone) {
      map[h.id] = h.receptionPhone;
    }
  }
  return map;
}

export function resolveTargetHotelId(
  itemHotelId: string | null | undefined,
  fallbackHotelId: string
): string {
  const trimmed = (itemHotelId ?? '').trim();
  return trimmed || fallbackHotelId;
}

export function mergeHotelRecordsById<T extends { id: string; hotelId: string }>(
  byHotel: Readonly<Record<string, readonly T[]>>,
  orderedHotelIds: readonly string[],
  compareFn?: (a: T, b: T) => number
): T[] {
  const merged: T[] = [];
  const seenKeys = new Set<string>();

  for (const hotelId of orderedHotelIds) {
    const items = byHotel[hotelId];
    if (!items) continue;
    for (const item of items) {
      const compositeKey = `${item.hotelId || hotelId}:${item.id}`;
      if (seenKeys.has(compositeKey)) continue;
      seenKeys.add(compositeKey);
      merged.push(item);
    }
  }

  if (compareFn) {
    merged.sort(compareFn);
  }
  return merged;
}
