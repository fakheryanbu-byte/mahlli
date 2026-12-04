import { describe, expect, it } from 'vitest';
import {
  CARD_BADGE_MAX_DATA_URL_LENGTH,
  computeCoverCropRect,
  normalizeCardBadgeShape,
  sanitizeCardBadgeDataUrl,
} from '../src/utils/badgeImage';

describe('badgeImage helpers', () => {
  it('validates and normalizes badge frame shapes safely', () => {
    expect(normalizeCardBadgeShape('circle')).toBe('circle');
    expect(normalizeCardBadgeShape('square')).toBe('square');
    expect(normalizeCardBadgeShape('rectangle')).toBe('rectangle');
    expect(normalizeCardBadgeShape('triangle')).toBeNull();
    expect(normalizeCardBadgeShape(null)).toBeNull();
  });

  it('sanitizes data URLs and rejects invalid or oversized payloads', () => {
    const validPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    expect(sanitizeCardBadgeDataUrl(`  ${validPng}  `)).toBe(validPng);
    expect(sanitizeCardBadgeDataUrl('https://evil.example/img.png')).toBeNull();
    expect(sanitizeCardBadgeDataUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeCardBadgeDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull();

    const oversized = `data:image/png;base64,${'A'.repeat(CARD_BADGE_MAX_DATA_URL_LENGTH + 10)}`;
    expect(sanitizeCardBadgeDataUrl(oversized)).toBeNull();
  });

  it('computes centered cover-crop rects without stretching for wide, tall, and square images', () => {
    // Wide 1600x800 image into 1:1 square -> crops 400px off left & right
    const wideIntoSquare = computeCoverCropRect(1600, 800, 100, 100);
    expect(wideIntoSquare).toEqual({ sx: 400, sy: 0, sw: 800, sh: 800 });

    // Tall 600x1200 image into 2:1 rectangle -> crops vertically centered
    const tallIntoRect = computeCoverCropRect(600, 1200, 200, 100);
    expect(tallIntoRect).toEqual({ sx: 0, sy: 450, sw: 600, sh: 300 });

    // Exact match -> no crop
    const exactMatch = computeCoverCropRect(400, 400, 80, 80);
    expect(exactMatch).toEqual({ sx: 0, sy: 0, sw: 400, sh: 400 });
  });
});
