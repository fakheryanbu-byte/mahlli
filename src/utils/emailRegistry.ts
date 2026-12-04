const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_HASH_REGEX = /^[a-f0-9]{64}$/;

export type EmailRegistryKind = 'hotel' | 'management';

export type EmailConflictReason =
  | 'hotel_exists'
  | 'management_exists'
  | 'same_as_hotel';

export class EmailConflictError extends Error {
  readonly reason: EmailConflictReason;

  constructor(reason: EmailConflictReason, message?: string) {
    super(message ?? reason);
    this.name = 'EmailConflictError';
    this.reason = reason;
  }
}

export class OperationTimeoutError extends Error {
  constructor(message = 'Request timed out.') {
    super(message);
    this.name = 'OperationTimeoutError';
  }
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase().slice(0, 200);
}

export function isValidEmailFormat(raw: string): boolean {
  const normalized = normalizeEmail(raw);
  return normalized.length >= 5 && normalized.length <= 200 && EMAIL_REGEX.test(normalized);
}

export function isValidEmailHash(hash: string): boolean {
  return EMAIL_HASH_REGEX.test(hash);
}

/**
 * Computes a deterministic lowercase 64-character SHA-256 hex digest of a normalized email address.
 * Used as the Firestore document ID in `/email_registry/{emailHash}` to enforce global email uniqueness
 * across all hotels and management accounts without storing or exposing plaintext emails.
 */
export async function hashEmailAddress(email: string): Promise<string> {
  const normalized = normalizeEmail(email);
  const encoder = new TextEncoder();
  const data = encoder.encode(normalized);

  if (typeof globalThis.crypto?.subtle?.digest !== 'function') {
    throw new Error('Secure hashing is not available in this environment.');
  }

  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(hashBuffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  message = 'Operation timed out.'
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new OperationTimeoutError(message));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}
