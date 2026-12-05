import { describe, expect, it } from 'vitest';
import {
  buildHotelNameMap,
  buildHotelPhoneMap,
  mergeHotelRecordsById,
  resolveTargetHotelId,
} from '../src/utils/multiHotelHr';

describe('multiHotelHr utilities', () => {
  it('builds hotel name and phone lookup maps cleanly', () => {
    const hotels = [
      { id: 'h1', name: 'فندق النخيل', receptionPhone: '966501111111' },
      { id: 'h2', name: 'فندق الواحة', receptionPhone: '' },
    ];
    expect(buildHotelNameMap(hotels)).toEqual({
      h1: 'فندق النخيل',
      h2: 'فندق الواحة',
    });
    expect(buildHotelPhoneMap(hotels)).toEqual({
      h1: '966501111111',
    });
  });

  it('resolves item hotelId with fallback when empty or missing', () => {
    expect(resolveTargetHotelId('h2', 'h1')).toBe('h2');
    expect(resolveTargetHotelId('  h3  ', 'h1')).toBe('h3');
    expect(resolveTargetHotelId('', 'h1')).toBe('h1');
    expect(resolveTargetHotelId(undefined, 'h1')).toBe('h1');
  });

  it('merges HR records across approved hotels in order, deduplicating composite keys and sorting', () => {
    const byHotel = {
      h1: [
        { id: 'e1', hotelId: 'h1', fullName: 'بدر' },
        { id: 'e2', hotelId: 'h1', fullName: 'أحمد' },
      ],
      h2: [
        { id: 'e1', hotelId: 'h2', fullName: 'سالم' }, // same doc ID in a different hotel must NOT collide
        { id: 'e3', hotelId: 'h2', fullName: 'خالد' },
      ],
    };

    const merged = mergeHotelRecordsById(byHotel, ['h1', 'h2'], (a, b) =>
      a.fullName.localeCompare(b.fullName, 'ar')
    );
    expect(merged).toHaveLength(4);
    expect(merged.map((m) => `${m.hotelId}:${m.id}`)).toEqual([
      'h1:e2',
      'h1:e1',
      'h2:e3',
      'h2:e1',
    ]);
  });

  it('ignores hotels not present in orderedHotelIds', () => {
    const byHotel = {
      h1: [{ id: 'a1', hotelId: 'h1' }],
      h_pending: [{ id: 'a2', hotelId: 'h_pending' }],
    };
    const merged = mergeHotelRecordsById(byHotel, ['h1']);
    expect(merged).toEqual([{ id: 'a1', hotelId: 'h1' }]);
  });
});
