import firebaseConfig from '../../firebase-applet-config.json';
import type { HotelRecord, HotelStatus } from '../types/guest';
import {
  normalizeCardBadgeShape,
  sanitizeCardBadgeDataUrl,
} from '../utils/badgeImage';

interface FirestoreRestValue {
  stringValue?: string;
  booleanValue?: boolean;
  timestampValue?: string;
  integerValue?: string;
  doubleValue?: number;
  nullValue?: null;
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

interface FirestoreRestDocument {
  name?: string;
  fields?: Record<string, FirestoreRestValue>;
}

interface PrefetchSlot {
  hotelId: string;
  promise: Promise<{ status: number; body: FirestoreRestDocument | null } | null>;
}

declare global {
  interface Window {
    __MAHLI_HOTEL_PREFETCH__?: PrefetchSlot;
  }
}

const HOTEL_CACHE_PREFIX = 'mahli_qr_hotel_v1_';
const HOTEL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

interface CachedHotelPayload {
  cachedAt: number;
  id: string;
  name: string;
  ownerUid: string;
  status: HotelStatus;
  isActive: boolean;
  expiresAtMs: number | null;
  termsText: string;
  welcomeTemplate: string;
  cardBadgeShape: HotelRecord['cardBadgeShape'];
}

function readRestString(fields: Record<string, FirestoreRestValue>, key: string): string {
  const val = fields[key]?.stringValue;
  return typeof val === 'string' ? val : '';
}

function readRestBool(fields: Record<string, FirestoreRestValue>, key: string): boolean {
  return fields[key]?.booleanValue === true;
}

function readRestTimestamp(fields: Record<string, FirestoreRestValue>, key: string): Date | null {
  const raw = fields[key]?.timestampValue;
  if (typeof raw !== 'string' || !raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function parseFirestoreRestHotelDocument(
  hotelId: string,
  docJson: FirestoreRestDocument
): HotelRecord | null {
  const fields = docJson?.fields;
  if (!fields || typeof fields !== 'object') {
    return null;
  }
  const statusRaw = readRestString(fields, 'status');
  const status: HotelStatus =
    statusRaw === 'approved' || statusRaw === 'suspended' ? statusRaw : 'pending';

  return {
    id: readRestString(fields, 'id') || hotelId,
    name: readRestString(fields, 'name'),
    ownerUid: readRestString(fields, 'ownerUid'),
    status,
    isActive: readRestBool(fields, 'isActive'),
    expiresAt: readRestTimestamp(fields, 'expiresAt'),
    createdAt: readRestTimestamp(fields, 'createdAt'),
    updatedAt: readRestTimestamp(fields, 'updatedAt'),
    termsText: readRestString(fields, 'termsText'),
    welcomeTemplate: readRestString(fields, 'welcomeTemplate'),
    cardBadgeImage: sanitizeCardBadgeDataUrl(readRestString(fields, 'cardBadgeImage') || null),
    cardBadgeShape: normalizeCardBadgeShape(readRestString(fields, 'cardBadgeShape') || null),
  };
}

export function buildHotelRestUrl(hotelId: string): string {
  const projectId = encodeURIComponent(firebaseConfig.projectId);
  const databaseId = encodeURIComponent(firebaseConfig.firestoreDatabaseId || '(default)');
  const encodedId = encodeURIComponent(hotelId);
  const apiKey = encodeURIComponent(firebaseConfig.apiKey || '');
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/${databaseId}/documents/hotels/${encodedId}`;
  return apiKey ? `${base}?key=${apiKey}` : base;
}

export function readCachedHotelRecord(hotelId: string): HotelRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${HOTEL_CACHE_PREFIX}${hotelId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedHotelPayload>;
    if (
      !parsed ||
      typeof parsed.cachedAt !== 'number' ||
      Date.now() - parsed.cachedAt > HOTEL_CACHE_TTL_MS ||
      typeof parsed.id !== 'string' ||
      typeof parsed.name !== 'string'
    ) {
      return null;
    }
    const status: HotelStatus =
      parsed.status === 'approved' || parsed.status === 'suspended' ? parsed.status : 'pending';
    return {
      id: parsed.id,
      name: parsed.name,
      ownerUid: typeof parsed.ownerUid === 'string' ? parsed.ownerUid : '',
      status,
      isActive: parsed.isActive === true,
      expiresAt: typeof parsed.expiresAtMs === 'number' ? new Date(parsed.expiresAtMs) : null,
      createdAt: null,
      updatedAt: null,
      termsText: typeof parsed.termsText === 'string' ? parsed.termsText : '',
      welcomeTemplate: typeof parsed.welcomeTemplate === 'string' ? parsed.welcomeTemplate : '',
      cardBadgeImage: null,
      cardBadgeShape: normalizeCardBadgeShape(parsed.cardBadgeShape ?? null),
    };
  } catch {
    return null;
  }
}

export function writeCachedHotelRecord(hotel: HotelRecord): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: CachedHotelPayload = {
      cachedAt: Date.now(),
      id: hotel.id,
      name: hotel.name,
      ownerUid: hotel.ownerUid,
      status: hotel.status,
      isActive: hotel.isActive,
      expiresAtMs: hotel.expiresAt ? hotel.expiresAt.getTime() : null,
      termsText: hotel.termsText ?? '',
      welcomeTemplate: hotel.welcomeTemplate ?? '',
      cardBadgeShape: hotel.cardBadgeShape ?? null,
    };
    window.localStorage.setItem(`${HOTEL_CACHE_PREFIX}${hotel.id}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function clearCachedHotelRecord(hotelId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${HOTEL_CACHE_PREFIX}${hotelId}`);
  } catch {
    // Ignore
  }
}

export interface FastHotelFetchResult {
  outcome: 'ok' | 'not_found' | 'error';
  hotel: HotelRecord | null;
}

/**
 * Fetches a single public hotel document over Firestore's lightweight REST endpoint
 * (reusing any in-flight `<head>` prefetch started before JS finished loading).
 * Avoids waiting for the full Firebase SDK download and WebChannel/long-polling handshake.
 */
export async function fetchHotelByIdFast(
  hotelId: string,
  timeoutMs = 5000
): Promise<FastHotelFetchResult> {
  const trimmed = hotelId.trim();
  if (!trimmed || trimmed.length < 2 || trimmed.length > 128) {
    return { outcome: 'not_found', hotel: null };
  }

  // 1. Consume in-flight <head> prefetch if it matches this hotelId
  if (typeof window !== 'undefined' && window.__MAHLI_HOTEL_PREFETCH__?.hotelId === trimmed) {
    const slot = window.__MAHLI_HOTEL_PREFETCH__;
    window.__MAHLI_HOTEL_PREFETCH__ = undefined;
    try {
      const prefetched = await slot.promise;
      if (prefetched) {
        if (prefetched.status === 404) {
          clearCachedHotelRecord(trimmed);
          return { outcome: 'not_found', hotel: null };
        }
        if (prefetched.status === 200 && prefetched.body) {
          const record = parseFirestoreRestHotelDocument(trimmed, prefetched.body);
          if (record) {
            writeCachedHotelRecord(record);
            return { outcome: 'ok', hotel: record };
          }
        }
      }
    } catch {
      // Fall through to fresh REST fetch
    }
  }

  // 2. Direct lightweight REST fetch with abort timeout
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const response = await fetch(buildHotelRestUrl(trimmed), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });

    if (response.status === 404) {
      clearCachedHotelRecord(trimmed);
      return { outcome: 'not_found', hotel: null };
    }

    if (!response.ok) {
      return { outcome: 'error', hotel: null };
    }

    const body = (await response.json()) as FirestoreRestDocument;
    const record = parseFirestoreRestHotelDocument(trimmed, body);
    if (!record) {
      return { outcome: 'not_found', hotel: null };
    }
    writeCachedHotelRecord(record);
    return { outcome: 'ok', hotel: record };
  } catch {
    return { outcome: 'error', hotel: null };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
