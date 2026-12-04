import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const SCRYPT_PREFIX = 'scrypt';
const SALT_BYTES = 16;
const KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 } as const;

const MIN_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 128;

const HASH_FORMAT_REGEX = /^scrypt\$([a-f0-9]{32})\$([a-f0-9]{128})$/;

const RATE_WINDOW_MS = 5 * 60 * 1000;
const HASH_MAX_REQUESTS = 15;
const VERIFY_MAX_REQUESTS = 20;

const hashAttemptsByIp = new Map<string, number[]>();
const verifyAttemptsByIp = new Map<string, number[]>();

export interface ManagementAuthApiOutcome {
  status: number;
  body: Record<string, unknown>;
}

function checkRateLimit(
  store: Map<string, number[]>,
  ip: string,
  maxRequests: number,
  now = Date.now()
): boolean {
  const recent = (store.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= maxRequests) {
    store.set(ip, recent);
    return true;
  }
  recent.push(now);
  store.set(ip, recent);
  return false;
}

export function resetManagementAuthRateLimitsForTests(): void {
  hashAttemptsByIp.clear();
  verifyAttemptsByIp.clear();
}

export function isValidManagementPasswordHash(value: unknown): value is string {
  return typeof value === 'string' && HASH_FORMAT_REGEX.test(value);
}

export function hashManagementPassword(password: string): string {
  if (
    typeof password !== 'string' ||
    password.length < MIN_PASSWORD_LENGTH ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    throw new Error('Invalid password length.');
  }
  const saltHex = randomBytes(SALT_BYTES).toString('hex');
  const derivedHex = scryptSync(password, saltHex, KEY_LENGTH, SCRYPT_OPTIONS).toString('hex');
  return `${SCRYPT_PREFIX}$${saltHex}$${derivedHex}`;
}

export function verifyManagementPassword(password: string, storedHash: string): boolean {
  if (
    typeof password !== 'string' ||
    password.length === 0 ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    return false;
  }
  if (!isValidManagementPasswordHash(storedHash)) {
    return false;
  }
  const match = HASH_FORMAT_REGEX.exec(storedHash);
  if (!match) return false;
  const [, saltHex, expectedHex] = match;
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = scryptSync(password, saltHex, KEY_LENGTH, SCRYPT_OPTIONS);
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}

export function handleManagementHashRequest(
  clientIp: string,
  requestBody: unknown
): ManagementAuthApiOutcome {
  if (checkRateLimit(hashAttemptsByIp, clientIp, HASH_MAX_REQUESTS)) {
    return {
      status: 429,
      body: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please wait a moment and try again.',
      },
    };
  }

  const password =
    typeof requestBody === 'object' && requestBody !== null
      ? (requestBody as { password?: unknown }).password
      : undefined;

  if (
    typeof password !== 'string' ||
    password.length < MIN_PASSWORD_LENGTH ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    return {
      status: 400,
      body: {
        code: 'INVALID_PASSWORD',
        message: 'Password must be between 6 and 128 characters.',
      },
    };
  }

  const passwordHash = hashManagementPassword(password);
  return {
    status: 200,
    body: { passwordHash },
  };
}

export function handleManagementVerifyRequest(
  clientIp: string,
  requestBody: unknown
): ManagementAuthApiOutcome {
  if (checkRateLimit(verifyAttemptsByIp, clientIp, VERIFY_MAX_REQUESTS)) {
    return {
      status: 429,
      body: {
        code: 'RATE_LIMITED',
        message: 'Too many sign-in attempts. Please wait a moment and try again.',
      },
    };
  }

  const password =
    typeof requestBody === 'object' && requestBody !== null
      ? (requestBody as { password?: unknown }).password
      : undefined;
  const passwordHash =
    typeof requestBody === 'object' && requestBody !== null
      ? (requestBody as { passwordHash?: unknown }).passwordHash
      : undefined;

  if (
    typeof password !== 'string' ||
    password.length === 0 ||
    password.length > MAX_PASSWORD_LENGTH ||
    !isValidManagementPasswordHash(passwordHash)
  ) {
    return {
      status: 400,
      body: {
        code: 'INVALID_REQUEST',
        valid: false,
      },
    };
  }

  const valid = verifyManagementPassword(password, passwordHash);
  return {
    status: 200,
    body: { valid },
  };
}
