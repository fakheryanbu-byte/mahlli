import { beforeEach, describe, expect, it } from 'vitest';
import {
  handleManagementHashRequest,
  handleManagementVerifyRequest,
  hashManagementPassword,
  isValidManagementPasswordHash,
  resetManagementAuthRateLimitsForTests,
  verifyManagementPassword,
} from '../server/managementAuth';
import {
  hashEmailAddress,
  isValidEmailFormat,
  isValidEmailHash,
  normalizeEmail,
  OperationTimeoutError,
  withTimeout,
} from '../src/utils/emailRegistry';

describe('server/managementAuth (scrypt hashing & verification)', () => {
  beforeEach(() => {
    resetManagementAuthRateLimitsForTests();
  });

  it('produces valid salted scrypt hashes and verifies matching/non-matching passwords', () => {
    const hash1 = hashManagementPassword('Manager#2026');
    const hash2 = hashManagementPassword('Manager#2026');

    expect(isValidManagementPasswordHash(hash1)).toBe(true);
    expect(hash1).toHaveLength(168);
    expect(hash1).not.toBe(hash2); // random salt per call
    expect(verifyManagementPassword('Manager#2026', hash1)).toBe(true);
    expect(verifyManagementPassword('WrongPass#1', hash1)).toBe(false);
    expect(verifyManagementPassword('Manager#2026', 'scrypt$bad$hash')).toBe(false);
  });

  it('rejects short passwords in hash handler and verifies through API handler', () => {
    const shortRes = handleManagementHashRequest('10.0.0.1', { password: '123' });
    expect(shortRes.status).toBe(400);

    const okHash = handleManagementHashRequest('10.0.0.1', { password: 'SecretPassword99' });
    expect(okHash.status).toBe(200);
    const passwordHash = String(okHash.body.passwordHash);
    expect(isValidManagementPasswordHash(passwordHash)).toBe(true);

    const okVerify = handleManagementVerifyRequest('10.0.0.1', {
      password: 'SecretPassword99',
      passwordHash,
    });
    expect(okVerify.status).toBe(200);
    expect(okVerify.body.valid).toBe(true);

    const badVerify = handleManagementVerifyRequest('10.0.0.1', {
      password: 'WrongPassword',
      passwordHash,
    });
    expect(badVerify.status).toBe(200);
    expect(badVerify.body.valid).toBe(false);
  });

  it('rate-limits excessive verification attempts per IP', () => {
    const hash = hashManagementPassword('StrongPass123');
    for (let i = 0; i < 20; i += 1) {
      const res = handleManagementVerifyRequest('192.168.1.50', {
        password: 'wrong',
        passwordHash: hash,
      });
      expect(res.status).toBe(200);
    }
    const blocked = handleManagementVerifyRequest('192.168.1.50', {
      password: 'StrongPass123',
      passwordHash: hash,
    });
    expect(blocked.status).toBe(429);
  });
});

describe('src/utils/emailRegistry', () => {
  it('normalizes and validates email addresses consistently', () => {
    expect(normalizeEmail('  Hotel.Admin@Example.COM  ')).toBe('hotel.admin@example.com');
    expect(isValidEmailFormat('Hotel@Example.com')).toBe(true);
    expect(isValidEmailFormat('not-an-email')).toBe(false);
    expect(isValidEmailFormat('a@b')).toBe(false);
  });

  it('produces deterministic 64-hex SHA-256 hashes regardless of email casing or spaces', async () => {
    const h1 = await hashEmailAddress('Reception@Hotel.sa');
    const h2 = await hashEmailAddress('  reception@hotel.sa  ');
    const h3 = await hashEmailAddress('management@hotel.sa');

    expect(isValidEmailHash(h1)).toBe(true);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it('rejects hanging promises with OperationTimeoutError via withTimeout', async () => {
    const fast = await withTimeout(Promise.resolve('done'), 1000);
    expect(fast).toBe('done');

    const neverResolves = new Promise<string>(() => {});
    await expect(withTimeout(neverResolves, 25, 'Timed out')).rejects.toBeInstanceOf(
      OperationTimeoutError
    );
  });
});
