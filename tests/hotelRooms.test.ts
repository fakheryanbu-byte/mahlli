import { describe, expect, it } from 'vitest';
import {
  areRoomListsEqual,
  expandRoomRange,
  groupRoomsIntoRanges,
  MAX_HOTEL_ROOMS,
  MAX_ROOM_RANGE_SPAN,
  mergeHotelRooms,
  normalizeHotelRooms,
  removeHotelRooms,
  sanitizeRoomNumericInput,
} from '../src/utils/hotelRooms';

describe('hotelRooms range builder utilities', () => {
  it('expands floor ranges accurately (9 + 27 = 36 rooms)', () => {
    const firstFloor = expandRoomRange('101', '109');
    expect(firstFloor.ok).toBe(true);
    if (!firstFloor.ok) return;
    expect(firstFloor.rooms).toEqual([
      '101', '102', '103', '104', '105', '106', '107', '108', '109',
    ]);
    expect(firstFloor.rooms).toHaveLength(9);

    const secondFloor = expandRoomRange('201', '227');
    expect(secondFloor.ok).toBe(true);
    if (!secondFloor.ok) return;
    expect(secondFloor.rooms).toHaveLength(27);
    expect(secondFloor.rooms[0]).toBe('201');
    expect(secondFloor.rooms[26]).toBe('227');

    const merged1 = mergeHotelRooms([], firstFloor.rooms);
    expect(merged1.rooms).toHaveLength(9);
    expect(merged1.addedCount).toBe(9);

    const merged2 = mergeHotelRooms(merged1.rooms, secondFloor.rooms);
    expect(merged2.rooms).toHaveLength(36);
    expect(merged2.addedCount).toBe(27);
    expect(merged2.overflow).toBe(false);
  });

  it('converts Arabic-Indic digits to Western ASCII digits', () => {
    expect(sanitizeRoomNumericInput('١٠١')).toBe('101');
    const expanded = expandRoomRange('١٠١', '١٠٣');
    expect(expanded).toEqual({ ok: true, rooms: ['101', '102', '103'] });
  });

  it('adds a single room when "to" is left blank or equals "from"', () => {
    expect(expandRoomRange('305', '')).toEqual({ ok: true, rooms: ['305'] });
    expect(expandRoomRange('305', '305')).toEqual({ ok: true, rooms: ['305'] });
  });

  it('preserves equal-width zero padding when explicitly entered', () => {
    expect(expandRoomRange('001', '003')).toEqual({
      ok: true,
      rooms: ['001', '002', '003'],
    });
  });

  it('rejects invalid, reversed, or oversized ranges', () => {
    expect(expandRoomRange('', '109')).toEqual({ ok: false, reason: 'invalid_from' });
    expect(expandRoomRange('abc', '109')).toEqual({ ok: false, reason: 'invalid_from' });
    expect(expandRoomRange('101', 'xyz')).toEqual({ ok: false, reason: 'invalid_to' });
    expect(expandRoomRange('209', '201')).toEqual({
      ok: false,
      reason: 'reversed_range',
    });
    expect(expandRoomRange('1', String(MAX_ROOM_RANGE_SPAN + 1))).toEqual({
      ok: false,
      reason: 'range_too_large',
    });
  });

  it('deduplicates overlapping ranges and sorts numerically', () => {
    const step1 = mergeHotelRooms([], ['205', '101', '102']);
    expect(step1.rooms).toEqual(['101', '102', '205']);

    const step2 = mergeHotelRooms(step1.rooms, ['102', '103', '20']);
    expect(step2.rooms).toEqual(['20', '101', '102', '103', '205']);
    expect(step2.addedCount).toBe(2);
    expect(step2.duplicateCount).toBe(1);
  });

  it('enforces the MAX_HOTEL_ROOMS limit cleanly', () => {
    const existing = Array.from({ length: MAX_HOTEL_ROOMS - 2 }, (_, i) => String(i + 1));
    const merged = mergeHotelRooms(existing, ['5000', '5001', '5002', '5003']);
    expect(merged.rooms).toHaveLength(MAX_HOTEL_ROOMS);
    expect(merged.addedCount).toBe(2);
    expect(merged.overflow).toBe(true);
  });

  it('groups consecutive rooms into compact range summaries and supports removal', () => {
    const r1 = expandRoomRange('101', '109');
    const r2 = expandRoomRange('201', '227');
    if (!r1.ok || !r2.ok) throw new Error('Expected valid ranges');
    const all = mergeHotelRooms(r1.rooms, r2.rooms).rooms;

    const groups = groupRoomsIntoRanges(all);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({ start: '101', end: '109', count: 9 });
    expect(groups[1]).toMatchObject({ start: '201', end: '227', count: 27 });

    const afterRemoveFloor1 = removeHotelRooms(all, groups[0].rooms);
    expect(afterRemoveFloor1).toHaveLength(27);
    expect(afterRemoveFloor1[0]).toBe('201');

    const afterRemoveSingle = removeHotelRooms(afterRemoveFloor1, ['205']);
    expect(afterRemoveSingle).toHaveLength(26);
    expect(groupRoomsIntoRanges(afterRemoveSingle)).toHaveLength(2);
  });

  it('normalizes empty or non-array data safely without any default rooms', () => {
    expect(normalizeHotelRooms(undefined)).toEqual([]);
    expect(normalizeHotelRooms(null)).toEqual([]);
    expect(normalizeHotelRooms([])).toEqual([]);
    expect(normalizeHotelRooms([' ٢٠١ ', '101', '101', ''])).toEqual(['101', '201']);
    expect(areRoomListsEqual(['101', '102'], ['101', '102'])).toBe(true);
    expect(areRoomListsEqual(['101', '102'], ['101'])).toBe(false);
  });
});
