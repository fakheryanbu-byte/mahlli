import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Building2, Loader2, RotateCcw } from 'lucide-react';
import { CompanionsSection } from './components/CompanionsSection';
import { DocumentCapture } from './components/DocumentCapture';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GuestApprovedCard } from './components/GuestApprovedCard';
import { GuestDataForm } from './components/GuestDataForm';
import { GuestWaitingCard } from './components/GuestWaitingCard';
import { HeaderBar } from './components/HeaderBar';
import { VisitBookingSection } from './components/VisitBookingSection';
import { WhatsAppSubmitSection } from './components/WhatsAppSubmitSection';
import { getTranslations } from './i18n';
import {
  fetchHotelByIdFast,
  readCachedHotelRecord,
  writeCachedHotelRecord,
} from './services/hotelFastFetch';
import type {
  AppViewMode,
  BookingSourceId,
  CheckinSessionRecord,
  CompanionGuest,
  DocumentImageSlot,
  DocumentType,
  ExtractedDocumentData,
  FamilyMember,
  GuestFormData,
  HotelRecord,
  Language,
  LockedFormFields,
  LoyaltyCardRecord,
  PublicLegalPage,
  VisitPurposeId,
} from './types/guest';
import {
  isBookingEligibleForLoyalty,
  normalizeLoyaltyCode,
} from './utils/loyaltyRules';
import {
  applyExtractedDataToForm,
  buildWhatsAppMessage,
  buildWhatsAppUrl,
  createEmptyCompanion,
  createEmptyGuestForm,
  createEmptyLockedFields,
  deriveLockedFieldsFromExtraction,
  isHotelOperational,
  isMemberUnder18,
  selectPrimaryFamilyMember,
  switchDocumentType,
  validateGuestRequest,
} from './utils/documentRules';
import {
  isSupportedImageFile,
  MAX_IMAGE_BYTES,
  prepareImageForUpload,
} from './utils/imageUtils';

let hotelPortalImportPromise: Promise<typeof import('./components/HotelPortal')> | null =
  null;
function loadHotelPortalModule() {
  if (!hotelPortalImportPromise) {
    hotelPortalImportPromise = import('./components/HotelPortal');
  }
  return hotelPortalImportPromise;
}

let ownerPortalImportPromise: Promise<typeof import('./components/OwnerPortalSection')> | null =
  null;
function loadOwnerPortalModule() {
  if (!ownerPortalImportPromise) {
    ownerPortalImportPromise = import('./components/OwnerPortalSection');
  }
  return ownerPortalImportPromise;
}

const HotelPortal = lazy(() =>
  loadHotelPortalModule().then((m) => ({ default: m.HotelPortal }))
);
const OwnerPortalSection = lazy(() =>
  loadOwnerPortalModule().then((m) => ({ default: m.OwnerPortalSection }))
);
const PrivacyPolicyPage = lazy(() =>
  import('./components/PrivacyPolicyPage').then((m) => ({
    default: m.PrivacyPolicyPage,
  }))
);
const DeleteAccountWebPage = lazy(() =>
  import('./components/DeleteAccountWebPage').then((m) => ({
    default: m.DeleteAccountWebPage,
  }))
);

let checkinSessionsModulePromise: Promise<typeof import('./services/checkinSessions')> | null =
  null;
function loadCheckinSessionsService() {
  if (!checkinSessionsModulePromise) {
    checkinSessionsModulePromise = import('./services/checkinSessions');
  }
  return checkinSessionsModulePromise;
}

let loyaltyCardsModulePromise: Promise<typeof import('./services/loyaltyCards')> | null = null;
function loadLoyaltyCardsService() {
  if (!loyaltyCardsModulePromise) {
    loyaltyCardsModulePromise = import('./services/loyaltyCards');
  }
  return loyaltyCardsModulePromise;
}

function readUrlState(): {
  viewMode: AppViewMode;
  qrHotelId: string | null;
  loyaltyCode: string;
  legalPage: PublicLegalPage;
} {
  if (typeof window === 'undefined') {
    return { viewMode: 'guest', qrHotelId: null, loyaltyCode: '', legalPage: null };
  }
  const pathname = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const pageParam = params.get('page')?.trim().toLowerCase();

  if (pathname === '/privacy' || pageParam === 'privacy') {
    return { viewMode: 'guest', qrHotelId: null, loyaltyCode: '', legalPage: 'privacy' };
  }
  if (
    pathname === '/delete-account' ||
    pageParam === 'delete-account' ||
    pageParam === 'delete'
  ) {
    return {
      viewMode: 'guest',
      qrHotelId: null,
      loyaltyCode: '',
      legalPage: 'delete-account',
    };
  }

  const hotelParam = params.get('hotel')?.trim() || null;
  const loyaltyParam = normalizeLoyaltyCode(params.get('loyalty'));
  if (hotelParam) {
    return {
      viewMode: 'guest',
      qrHotelId: hotelParam,
      loyaltyCode: loyaltyParam,
      legalPage: null,
    };
  }
  const viewParam = params.get('view');
  if (viewParam === 'hotel' || viewParam === 'owner') {
    return { viewMode: viewParam, qrHotelId: null, loyaltyCode: '', legalPage: null };
  }
  return { viewMode: 'guest', qrHotelId: null, loyaltyCode: '', legalPage: null };
}

function getSessionStorageKey(hotelId: string): string {
  return `checkin_session_${hotelId}`;
}

export default function App() {
  const [lang, setLang] = useState<Language>('ar');
  const t = getTranslations(lang);

  const { initialUrlState, initialUsableCachedHotel } = useMemo(() => {
    const urlState = readUrlState();
    const cachedHotel = urlState.qrHotelId
      ? readCachedHotelRecord(urlState.qrHotelId)
      : null;
    const usableCachedHotel =
      cachedHotel && isHotelOperational(cachedHotel) ? cachedHotel : null;
    return {
      initialUrlState: urlState,
      initialUsableCachedHotel: usableCachedHotel,
    };
  }, []);

  const [viewMode, setViewMode] = useState<AppViewMode>(initialUrlState.viewMode);
  const [qrHotelId, setQrHotelId] = useState<string | null>(initialUrlState.qrHotelId);
  const [legalPage, setLegalPage] = useState<PublicLegalPage>(initialUrlState.legalPage);

  // Hotel QR mode state
  const [qrHotel, setQrHotel] = useState<HotelRecord | null>(initialUsableCachedHotel);
  const [qrHotelLoadError, setQrHotelLoadError] = useState(false);
  const [qrRetryNonce, setQrRetryNonce] = useState(0);
  const [loadingQrHotel, setLoadingQrHotel] = useState(
    Boolean(initialUrlState.qrHotelId && !initialUsableCachedHotel)
  );
  const [activeSessionId, setActiveSessionId] = useState<string | null>(() => {
    if (!initialUrlState.qrHotelId || initialUrlState.loyaltyCode || typeof window === 'undefined') {
      return null;
    }
    try {
      return window.sessionStorage.getItem(getSessionStorageKey(initialUrlState.qrHotelId));
    } catch {
      return null;
    }
  });
  const [activeSession, setActiveSession] = useState<CheckinSessionRecord | null>(null);
  const [sessionRetryNonce, setSessionRetryNonce] = useState(0);
  const [isRefreshingSession, setIsRefreshingSession] = useState(false);
  const [isSubmittingToHotel, setIsSubmittingToHotel] = useState(false);
  const [submitHotelError, setSubmitHotelError] = useState<string | null>(null);

  const [frontImage, setFrontImage] = useState<DocumentImageSlot | null>(null);
  const [backImage, setBackImage] = useState<DocumentImageSlot | null>(null);
  const [geminiConsent, setGeminiConsent] = useState(false);

  const [isReading, setIsReading] = useState(false);
  const [readSucceeded, setReadSucceeded] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [unreadableFields, setUnreadableFields] = useState<string[]>([]);

  const [form, setForm] = useState<GuestFormData>(() => {
    const initial = createEmptyGuestForm();
    if (initialUrlState.qrHotelId && initialUrlState.loyaltyCode) {
      initial.bookingSource = 'reception';
    }
    return initial;
  });
  const [loyaltyCodeInput, setLoyaltyCodeInput] = useState<string>(initialUrlState.loyaltyCode);
  const [loyaltyChecking, setLoyaltyChecking] = useState(false);
  const [validatedLoyaltyCard, setValidatedLoyaltyCard] = useState<LoyaltyCardRecord | null>(null);
  const [loyaltyError, setLoyaltyError] = useState<string | null>(null);
  const autoVerifiedLoyaltyKeyRef = useRef<string | null>(null);
  const [lockedFields, setLockedFields] = useState<LockedFormFields>(createEmptyLockedFields);
  const [declarationAccepted, setDeclarationAccepted] = useState(false);
  const [hotelTermsAccepted, setHotelTermsAccepted] = useState(false);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [preparedMessage, setPreparedMessage] = useState<string | null>(null);
  const [preparedUrl, setPreparedUrl] = useState<string | null>(null);
  const [clearedBanner, setClearedBanner] = useState(false);

  const frontUrlRef = useRef<string | null>(null);
  const backUrlRef = useRef<string | null>(null);

  // Sync HTML lang and dir on language switch without losing any session state
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  // Keep viewport centered cleanly at the top-start whenever navigating between views or check-in stages
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    }
  }, [viewMode, qrHotelId, legalPage, activeSessionId, activeSession?.status]);

  // Listen to browser back/forward navigation
  useEffect(() => {
    const handlePopState = () => {
      const next = readUrlState();
      setQrHotelId(next.qrHotelId);
      setViewMode(next.viewMode);
      setLegalPage(next.legalPage);
      setLoyaltyCodeInput(next.loyaltyCode);
      setValidatedLoyaltyCard(null);
      setLoyaltyError(null);
      autoVerifiedLoyaltyKeyRef.current = null;
      if (next.qrHotelId && next.loyaltyCode) {
        setForm((prev) =>
          prev.bookingSource ? prev : { ...prev, bookingSource: 'reception' }
        );
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Silently warm Hotel & Owner portal chunks in the background once the landing view is interactive
  useEffect(() => {
    if (qrHotelId) return;
    let cancelled = false;
    const warmPortals = () => {
      if (cancelled) return;
      void loadHotelPortalModule();
      void loadOwnerPortalModule();
    };
    const idleApi = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof idleApi.requestIdleCallback === 'function') {
      const idleId = idleApi.requestIdleCallback(warmPortals, { timeout: 1500 });
      return () => {
        cancelled = true;
        idleApi.cancelIdleCallback?.(idleId);
      };
    }
    const timer = window.setTimeout(warmPortals, 900);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [qrHotelId]);

  // Fast-load target hotel document when ?hotel=<hotelId> is present (uses HTML prefetch + REST + local cache, with Firestore SDK fallback)
  useEffect(() => {
    setHotelTermsAccepted(false);
    setQrHotelLoadError(false);
    if (!qrHotelId) {
      setQrHotel(null);
      setLoadingQrHotel(false);
      setActiveSessionId(null);
      setActiveSession(null);
      return;
    }

    let cancelled = false;
    let fallbackUnsub: (() => void) | null = null;
    let idlePrewarmTimer: ReturnType<typeof setTimeout> | null = null;

    const cached = readCachedHotelRecord(qrHotelId);
    const hasOperationalCache = Boolean(cached && isHotelOperational(cached));
    if (hasOperationalCache && cached) {
      setQrHotel(cached);
      setLoadingQrHotel(false);
    } else {
      setLoadingQrHotel(true);
    }

    try {
      const urlLoyalty = readUrlState().loyaltyCode;
      if (urlLoyalty) {
        window.sessionStorage.removeItem(getSessionStorageKey(qrHotelId));
        setActiveSessionId(null);
        setActiveSession(null);
      } else {
        const restoredId = window.sessionStorage.getItem(getSessionStorageKey(qrHotelId));
        setActiveSessionId(restoredId);
      }
    } catch {
      setActiveSessionId(null);
    }

    const loadHotel = async () => {
      const fastResult = await fetchHotelByIdFast(qrHotelId);
      if (cancelled) return;

      if (fastResult.outcome === 'ok') {
        setQrHotel(fastResult.hotel);
        setQrHotelLoadError(false);
        setLoadingQrHotel(false);
        // Silently pre-warm Firebase check-in module right after hotel view becomes interactive
        idlePrewarmTimer = setTimeout(() => {
          if (!cancelled) {
            void loadCheckinSessionsService();
          }
        }, 400);
        return;
      }

      if (fastResult.outcome === 'not_found') {
        setQrHotel(null);
        setQrHotelLoadError(false);
        setLoadingQrHotel(false);
        return;
      }

      // Fallback to Firebase SDK listener if REST request encountered a transient error
      try {
        const { subscribeToHotelById } = await import('./services/hotels');
        if (cancelled) return;
        fallbackUnsub = subscribeToHotelById(
          qrHotelId,
          (hotelDoc) => {
            if (cancelled) return;
            if (hotelDoc) {
              writeCachedHotelRecord(hotelDoc);
            }
            setQrHotel(hotelDoc);
            setQrHotelLoadError(false);
            setLoadingQrHotel(false);
          },
          () => {
            if (cancelled) return;
            if (!hasOperationalCache) {
              setQrHotel(null);
              setQrHotelLoadError(true);
            }
            setLoadingQrHotel(false);
          }
        );
      } catch {
        if (cancelled) return;
        if (!hasOperationalCache) {
          setQrHotel(null);
          setQrHotelLoadError(true);
        }
        setLoadingQrHotel(false);
      }
    };

    void loadHotel();

    return () => {
      cancelled = true;
      if (idlePrewarmTimer) clearTimeout(idlePrewarmTimer);
      if (fallbackUnsub) fallbackUnsub();
    };
  }, [qrHotelId, qrRetryNonce]);

  // Subscribe to active check-in session for live waiting -> approved transition
  useEffect(() => {
    if (!activeSessionId) {
      setActiveSession(null);
      return;
    }

    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let unsub: (() => void) | null = null;
    let cancelled = false;

    void loadCheckinSessionsService().then((svc) => {
      if (cancelled) return;
      unsub = svc.subscribeToCheckinSession(
        activeSessionId,
        (sessionDoc) => {
          if (cancelled) return;
          setActiveSession((prev) => svc.mergeCheckinSessionState(prev, sessionDoc));
        },
        () => {
          if (cancelled) return;
          // Reconnect listener cleanly after a brief mobile network interruption
          retryTimer = setTimeout(() => {
            if (!cancelled) {
              setSessionRetryNonce((n) => n + 1);
            }
          }, 2500);
        }
      );
    });

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (unsub) unsub();
    };
  }, [activeSessionId, sessionRetryNonce]);

  const isWaitingForApproval = Boolean(
    activeSessionId &&
      activeSession?.status !== 'approved' &&
      activeSession?.status !== 'cancelled'
  );

  // Active server polling & iOS/mobile resume fallback while waiting for reception approval
  useEffect(() => {
    if (!activeSessionId || !isWaitingForApproval) {
      return;
    }

    let cancelled = false;
    let inFlight = false;

    const syncFromServer = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const svc = await loadCheckinSessionsService();
        const fresh = await svc.getCheckinSessionFromServer(activeSessionId);
        if (!cancelled && fresh) {
          setActiveSession((prev) => svc.mergeCheckinSessionState(prev, fresh));
        }
      } catch {
        // Ignore transient network errors; listener or next poll tick will retry
      } finally {
        inFlight = false;
      }
    };

    // Only trigger an immediate server fetch if we don't have a live snapshot yet (e.g. restored after reload)
    if (!activeSession) {
      void syncFromServer();
    }

    const pollId = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      void syncFromServer();
    }, 3000);

    const handleResume = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      void syncFromServer();
    };

    window.addEventListener('focus', handleResume);
    window.addEventListener('pageshow', handleResume);
    window.addEventListener('online', handleResume);
    document.addEventListener('visibilitychange', handleResume);

    return () => {
      cancelled = true;
      clearInterval(pollId);
      window.removeEventListener('focus', handleResume);
      window.removeEventListener('pageshow', handleResume);
      window.removeEventListener('online', handleResume);
      document.removeEventListener('visibilitychange', handleResume);
    };
  }, [activeSessionId, isWaitingForApproval]);

  // Revoke preview ObjectURLs on unmount
  useEffect(() => {
    return () => {
      if (frontUrlRef.current) URL.revokeObjectURL(frontUrlRef.current);
      if (backUrlRef.current) URL.revokeObjectURL(backUrlRef.current);
    };
  }, []);

  const mapLoyaltyFailureMessage = (
    reason: 'invalid_format' | 'not_found' | 'wrong_hotel' | 'exhausted' | 'inactive'
  ): string => {
    switch (reason) {
      case 'invalid_format':
        return t.loyaltyErrInvalidFormat;
      case 'not_found':
        return t.loyaltyErrNotFound;
      case 'wrong_hotel':
        return t.loyaltyErrWrongHotel;
      case 'exhausted':
        return t.loyaltyErrExhausted;
      case 'inactive':
        return t.loyaltyErrInactive;
    }
  };

  const verifyLoyaltyCodeForHotel = async (rawCode: string, targetHotelId: string) => {
    const normalized = normalizeLoyaltyCode(rawCode);
    setLoyaltyCodeInput(normalized);
    setLoyaltyError(null);
    setValidatedLoyaltyCard(null);
    if (!normalized) return;

    setLoyaltyChecking(true);
    try {
      const svc = await loadLoyaltyCardsService();
      const result = await svc.validateLoyaltyCardForHotel(normalized, targetHotelId);
      if (result.ok) {
        setValidatedLoyaltyCard(result.card);
        setLoyaltyError(null);
      } else {
        setValidatedLoyaltyCard(null);
        setLoyaltyError(mapLoyaltyFailureMessage(result.reason));
      }
    } catch {
      setValidatedLoyaltyCard(null);
      setLoyaltyError(t.loyaltyErrCheckFailed);
    } finally {
      setLoyaltyChecking(false);
    }
  };

  // Auto-verify loyalty code when opened via a shared loyalty URL (?hotel=...&loyalty=ML-XXXXXX)
  useEffect(() => {
    if (!qrHotel || !isHotelOperational(qrHotel)) return;
    const urlLoyalty = readUrlState().loyaltyCode;
    if (!urlLoyalty) return;
    const verifyKey = `${qrHotel.id}::${urlLoyalty}`;
    if (autoVerifiedLoyaltyKeyRef.current === verifyKey) return;
    autoVerifiedLoyaltyKeyRef.current = verifyKey;
    setForm((prev) =>
      prev.bookingSource ? prev : { ...prev, bookingSource: 'reception' }
    );
    void verifyLoyaltyCodeForHotel(urlLoyalty, qrHotel.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qrHotel?.id, qrHotel?.status]);

  const navigateTo = (nextView: AppViewMode, nextHotelId: string | null = null) => {
    if (nextHotelId !== qrHotelId) {
      setSubmitHotelError(null);
      if (!nextHotelId) {
        setActiveSessionId(null);
        setActiveSession(null);
      }
    }
    setQrHotelId(nextHotelId);
    setViewMode(nextView);
    setLegalPage(null);

    const url = new URL(window.location.href);
    url.pathname = '/';
    url.searchParams.delete('page');
    url.searchParams.delete('hotel');
    url.searchParams.delete('loyalty');
    url.searchParams.delete('view');
    url.searchParams.delete('tab');
    url.searchParams.delete('subtab');
    if (nextHotelId) {
      url.searchParams.set('hotel', nextHotelId);
    } else if (nextView !== 'guest') {
      url.searchParams.set('view', nextView);
    }
    window.history.pushState({}, '', `${url.pathname}${url.search}`);
  };

  const navigateToLegalPage = (page: PublicLegalPage) => {
    setLegalPage(page);
    setQrHotelId(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('page');
    url.searchParams.delete('hotel');
    url.searchParams.delete('loyalty');
    url.searchParams.delete('view');
    url.searchParams.delete('tab');
    url.searchParams.delete('subtab');
    url.pathname = page ? `/${page}` : '/';
    window.history.pushState({}, '', `${url.pathname}${url.search}`);
  };

  const validation = useMemo(
    () => validateGuestRequest(form, declarationAccepted, true, hotelTermsAccepted),
    [form, declarationAccepted, hotelTermsAccepted]
  );

  const missingFieldsSet = useMemo(() => {
    // Highlight missing required document fields right away once form has been populated or submitted
    if (readSucceeded || attemptedSubmit || form.documentType !== 'unknown') {
      return new Set<string>(validation.missingRequiredFields);
    }
    return new Set<string>();
  }, [readSucceeded, attemptedSubmit, form.documentType, validation.missingRequiredFields]);

  const purgeImages = () => {
    if (frontUrlRef.current) URL.revokeObjectURL(frontUrlRef.current);
    if (backUrlRef.current) URL.revokeObjectURL(backUrlRef.current);
    frontUrlRef.current = null;
    backUrlRef.current = null;
    setFrontImage(null);
    setBackImage(null);
  };

  const runAnalysis = async (
    front: DocumentImageSlot | null,
    back: DocumentImageSlot | null,
    mergeWithExisting = false
  ) => {
    const images = [front, back]
      .filter((slot): slot is DocumentImageSlot => slot !== null)
      .map((slot) => ({ mimeType: slot.mimeType, base64: slot.base64 }));
    if (images.length === 0) return;

    setIsReading(true);
    setReadError(null);
    setClearedBanner(false);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 45000);

    try {
      const response = await fetch('/api/analyze-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images }),
        signal: controller.signal,
      });

      if (response.status === 413) {
        setReadError(t.errFileTooLarge);
        return;
      }

      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.includes('application/json')) {
        setReadError(t.errServerFailed);
        return;
      }

      const payload = (await response.json().catch(() => null)) as
        | { data?: ExtractedDocumentData; code?: string }
        | null;

      if (!response.ok || !payload || !payload.data || typeof payload.data !== 'object') {
        if (payload?.code === 'FILE_TOO_LARGE') {
          setReadError(t.errFileTooLarge);
        } else if (payload?.code === 'GEMINI_QUOTA_EXCEEDED') {
          setReadError(t.errGeminiQuotaExceeded);
        } else if (response.status === 429 || payload?.code === 'RATE_LIMITED') {
          setReadError(t.errRateLimited);
        } else if (payload?.code === 'GEMINI_NOT_CONFIGURED') {
          setReadError(t.errGeminiNotConfigured);
        } else if (payload?.code === 'GEMINI_AUTH_ERROR') {
          setReadError(t.errGeminiAuth);
        } else {
          setReadError(t.errServerFailed);
        }
        return;
      }

      const extracted = payload.data;
      setForm((prev) => {
        const nextForm = applyExtractedDataToForm(prev, extracted, mergeWithExisting);
        setLockedFields((prevLocks) =>
          deriveLockedFieldsFromExtraction(prevLocks, prev, nextForm, extracted, mergeWithExisting)
        );
        return nextForm;
      });
      setWarnings(Array.isArray(extracted.warnings) ? extracted.warnings : []);
      setUnreadableFields(
        Array.isArray(extracted.unreadableFields) ? extracted.unreadableFields : []
      );
      setReadSucceeded(true);
      // Do not retain any copy of the document photo after reading the data
      purgeImages();
    } catch {
      setReadError(t.errServerFailed);
    } finally {
      window.clearTimeout(timeoutId);
      setIsReading(false);
    }
  };

  const handleSelectImage = async (slot: 'front' | 'back', file: File) => {
    setReadError(null);
    setClearedBanner(false);

    if (!isSupportedImageFile(file)) {
      setReadError(t.errInvalidFileType);
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setReadError(t.errFileTooLarge);
      return;
    }

    // Show immediate visual feedback while mobile camera photos are resized/encoded
    if (geminiConsent) {
      setIsReading(true);
    }

    let prepared: { base64: string; mimeType: string };
    try {
      prepared = await prepareImageForUpload(file);
    } catch {
      setIsReading(false);
      setReadError(t.errServerFailed);
      return;
    }

    const nextSlot: DocumentImageSlot = {
      id: slot,
      file,
      previewUrl: '',
      base64: prepared.base64,
      mimeType: prepared.mimeType,
    };

    const hasExistingFormData = Boolean(
      readSucceeded ||
        form.documentType !== 'unknown' ||
        form.fullName.trim() ||
        form.documentNumber.trim()
    );

    if (slot === 'front') {
      if (frontUrlRef.current) URL.revokeObjectURL(frontUrlRef.current);
      frontUrlRef.current = null;
      setFrontImage(nextSlot);
      if (geminiConsent) {
        await runAnalysis(nextSlot, backImage, readSucceeded);
      }
    } else {
      if (backUrlRef.current) URL.revokeObjectURL(backUrlRef.current);
      backUrlRef.current = null;
      setBackImage(nextSlot);
      if (geminiConsent) {
        await runAnalysis(frontImage, nextSlot, hasExistingFormData);
      }
    }
  };

  const handleRemoveImage = (slot: 'front' | 'back') => {
    if (slot === 'front') {
      purgeImages();
      setReadSucceeded(false);
      setReadError(null);
      setWarnings([]);
      setUnreadableFields([]);
      setLockedFields(createEmptyLockedFields());
    } else {
      if (backUrlRef.current) URL.revokeObjectURL(backUrlRef.current);
      backUrlRef.current = null;
      setBackImage(null);
    }
  };

  const handleToggleConsent = (checked: boolean) => {
    setGeminiConsent(checked);
    if (checked && (frontImage || backImage) && !isReading) {
      const shouldMerge =
        readSucceeded ||
        Boolean(
          !frontImage &&
            (form.documentType !== 'unknown' ||
              form.fullName.trim() ||
              form.documentNumber.trim())
        );
      void runAnalysis(frontImage, backImage, shouldMerge);
    }
  };

  const handleAnalyzeNow = () => {
    if (!geminiConsent) {
      setGeminiConsent(true);
    }
    if ((frontImage || backImage) && !isReading) {
      const shouldMerge =
        readSucceeded ||
        Boolean(
          !frontImage &&
            (form.documentType !== 'unknown' ||
              form.fullName.trim() ||
              form.documentNumber.trim())
        );
      void runAnalysis(frontImage, backImage, shouldMerge);
    }
  };

  const handleChangeField = <K extends keyof GuestFormData>(
    key: K,
    value: GuestFormData[K]
  ) => {
    setPreparedMessage(null);
    setPreparedUrl(null);
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleChangeDocumentType = (nextType: DocumentType) => {
    setPreparedMessage(null);
    setPreparedUrl(null);
    if (nextType !== 'family_register' && backImage) {
      handleRemoveImage('back');
    }
    setForm((prev) => switchDocumentType(prev, nextType));
  };

  const handleSelectPrimaryMember = (memberId: string) => {
    setPreparedMessage(null);
    setPreparedUrl(null);
    setForm((prev) => selectPrimaryFamilyMember(prev, memberId));
  };

  const handleToggleAccompanyingMember = (memberId: string) => {
    setPreparedMessage(null);
    setPreparedUrl(null);
    setForm((prev) => {
      const exists = prev.accompanyingMemberIds.includes(memberId);
      return {
        ...prev,
        accompanyingMemberIds: exists
          ? prev.accompanyingMemberIds.filter((id) => id !== memberId)
          : [...prev.accompanyingMemberIds, memberId],
      };
    });
  };

  const handleUpdateFamilyMember = (
    memberId: string,
    patch: Partial<FamilyMember>
  ) => {
    setPreparedMessage(null);
    setPreparedUrl(null);
    setForm((prev) => {
      const updatedMembers = prev.familyMembers.map((m) =>
        m.id === memberId ? { ...m, ...patch } : m
      );
      const next = { ...prev, familyMembers: updatedMembers };
      if (prev.primaryMemberId === memberId && patch.fullName !== undefined) {
        next.fullName = patch.fullName;
      }
      if (prev.primaryMemberId === memberId && patch.documentNumber !== undefined) {
        next.documentNumber = patch.documentNumber;
      }
      if (prev.primaryMemberId === memberId && patch.dateOfBirth !== undefined) {
        next.dateOfBirth = patch.dateOfBirth;
      }
      if (prev.primaryMemberId === memberId && patch.birthCalendar !== undefined) {
        next.birthCalendar = patch.birthCalendar;
      }
      if (prev.primaryMemberId === memberId) {
        const editedPrimary = updatedMembers.find((m) => m.id === memberId);
        if (editedPrimary && isMemberUnder18(editedPrimary)) {
          const fallbackAdult = updatedMembers.find((m) => !isMemberUnder18(m));
          if (fallbackAdult) {
            return selectPrimaryFamilyMember(next, fallbackAdult.id);
          }
          next.primaryMemberId = null;
        }
      }
      return next;
    });
  };

  const handleAddCompanion = () => {
    setPreparedMessage(null);
    setPreparedUrl(null);
    setForm((prev) => ({
      ...prev,
      companions: [...prev.companions, createEmptyCompanion()],
    }));
  };

  const handleUpdateCompanion = (companionId: string, next: CompanionGuest) => {
    setPreparedMessage(null);
    setPreparedUrl(null);
    setForm((prev) => ({
      ...prev,
      companions: prev.companions.map((c) => (c.id === companionId ? next : c)),
    }));
  };

  const handleRemoveCompanion = (companionId: string) => {
    setPreparedMessage(null);
    setPreparedUrl(null);
    setForm((prev) => ({
      ...prev,
      companions: prev.companions.filter((c) => c.id !== companionId),
    }));
  };

  const handleAddFamilyMember = () => {
    setForm((prev) => {
      const newMember: FamilyMember = {
        id: `member_${Date.now()}`,
        fullName: '',
        documentNumber: '',
        sex: '',
        dateOfBirth: '',
        birthCalendar: 'unknown',
        relationship: '',
      };
      const nextMembers = [...prev.familyMembers, newMember];
      return {
        ...prev,
        familyMembers: nextMembers,
        primaryMemberId: prev.primaryMemberId ?? newMember.id,
      };
    });
  };

  const handleRemoveFamilyMember = (memberId: string) => {
    setForm((prev) => ({
      ...prev,
      familyMembers: prev.familyMembers.filter((m) => m.id !== memberId),
      primaryMemberId: prev.primaryMemberId === memberId ? null : prev.primaryMemberId,
      accompanyingMemberIds: prev.accompanyingMemberIds.filter((id) => id !== memberId),
    }));
  };

  const handleSelectPurpose = (purpose: VisitPurposeId) => {
    setPreparedMessage(null);
    setPreparedUrl(null);
    setForm((prev) => ({
      ...prev,
      purposeOfVisit: purpose,
      otherPurposeDetail: purpose === 'other' ? prev.otherPurposeDetail : '',
    }));
  };

  const handleSelectBookingSource = (source: BookingSourceId) => {
    setPreparedMessage(null);
    setPreparedUrl(null);
    if (!isBookingEligibleForLoyalty(source)) {
      setLoyaltyError(null);
    }
    setForm((prev) => ({
      ...prev,
      bookingSource: source,
      bookingReference: source === 'booking_com' ? prev.bookingReference : '',
    }));
  };

  const handleChangeLoyaltyCode = (val: string) => {
    setLoyaltyCodeInput(val);
    setLoyaltyError(null);
    if (validatedLoyaltyCard && normalizeLoyaltyCode(val) !== validatedLoyaltyCard.code) {
      setValidatedLoyaltyCard(null);
    }
  };

  const handleClearLoyaltyCode = () => {
    setLoyaltyCodeInput('');
    setValidatedLoyaltyCard(null);
    setLoyaltyError(null);
  };

  const handlePrepareAndOpenWhatsApp = () => {
    setAttemptedSubmit(true);
    if (!validation.canOpenWhatsApp) {
      return;
    }

    const message = buildWhatsAppMessage(form);
    const url = buildWhatsAppUrl(message);
    if (!url) return;

    // Ensure no copy of any document image remains after sending
    purgeImages();

    setPreparedMessage(message);
    setPreparedUrl(url);

    // Open WhatsApp via safe programmatic link without window.open popup blocks or window.alert
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  };

  const handleSubmitToHotel = async () => {
    setAttemptedSubmit(true);
    setSubmitHotelError(null);
    if (!validation.canOpenWhatsApp || !qrHotel) {
      return;
    }

    setIsSubmittingToHotel(true);
    try {
      let eligibleLoyaltyCard: LoyaltyCardRecord | null = null;
      const normalizedLoyaltyInput = normalizeLoyaltyCode(loyaltyCodeInput);
      if (isBookingEligibleForLoyalty(form.bookingSource) && normalizedLoyaltyInput) {
        const loyaltySvc = await loadLoyaltyCardsService();
        const validationResult = await loyaltySvc.validateLoyaltyCardForHotel(
          normalizedLoyaltyInput,
          qrHotel.id
        );
        if (!validationResult.ok) {
          setValidatedLoyaltyCard(null);
          setLoyaltyError(mapLoyaltyFailureMessage(validationResult.reason));
          setIsSubmittingToHotel(false);
          return;
        }
        setValidatedLoyaltyCard(validationResult.card);
        setLoyaltyError(null);
        eligibleLoyaltyCard = validationResult.card;
      }
      const { createCheckinSession } = await loadCheckinSessionsService();
      const sessionId = await createCheckinSession(form, qrHotel, eligibleLoyaltyCard);
      purgeImages();
      try {
        window.sessionStorage.setItem(getSessionStorageKey(qrHotel.id), sessionId);
        const currentUrl = new URL(window.location.href);
        if (currentUrl.searchParams.has('loyalty')) {
          currentUrl.searchParams.delete('loyalty');
          window.history.replaceState({}, '', `${currentUrl.pathname}${currentUrl.search}`);
        }
      } catch {
        // Ignore sessionStorage or history errors
      }
      setActiveSessionId(sessionId);
    } catch (err) {
      setSubmitHotelError(
        err instanceof Error ? err.message : t.errServerFailed
      );
    } finally {
      setIsSubmittingToHotel(false);
    }
  };

  const handleClearAll = () => {
    purgeImages();
    setGeminiConsent(false);
    setIsReading(false);
    setReadSucceeded(false);
    setReadError(null);
    setWarnings([]);
    setUnreadableFields([]);
    setForm(createEmptyGuestForm());
    setLoyaltyCodeInput('');
    setValidatedLoyaltyCard(null);
    setLoyaltyError(null);
    setLockedFields(createEmptyLockedFields());
    setDeclarationAccepted(false);
    setHotelTermsAccepted(false);
    setAttemptedSubmit(false);
    setPreparedMessage(null);
    setPreparedUrl(null);
    setSubmitHotelError(null);
    setClearedBanner(true);
  };

  const handleRefreshCheckinSession = async () => {
    if (!activeSessionId || isRefreshingSession) return;
    setIsRefreshingSession(true);
    try {
      const svc = await loadCheckinSessionsService();
      const fresh = await svc.getCheckinSessionFromServer(activeSessionId);
      if (fresh) {
        setActiveSession((prev) => svc.mergeCheckinSessionState(prev, fresh));
      }
      setSessionRetryNonce((n) => n + 1);
    } catch {
      // Keep UI graceful if temporarily offline
    } finally {
      setIsRefreshingSession(false);
    }
  };

  const handleResetHotelCheckinSession = () => {
    if (qrHotelId) {
      try {
        window.sessionStorage.removeItem(getSessionStorageKey(qrHotelId));
      } catch {
        // Ignore
      }
    }
    setActiveSessionId(null);
    setActiveSession(null);
    handleClearAll();
    setClearedBanner(false);
  };

  const hasEnteredMobile = Boolean(
    form.mobileNumber.trim() && form.mobileNumber.trim() !== '+966'
  );

  const hasSessionData = Boolean(
    frontImage ||
      backImage ||
      form.fullName ||
      form.documentNumber ||
      form.nationality ||
      hasEnteredMobile ||
      form.purposeOfVisit ||
      form.bookingSource ||
      form.companions.length > 0
  );

  const isQrGuestMode = Boolean(qrHotelId);

  const renderGuestContent = () => {
    if (isQrGuestMode) {
      if (loadingQrHotel) {
        return (
          <div
            role="status"
            className="mx-auto flex max-w-md flex-col items-center justify-center gap-3 rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-8 text-center shadow-[var(--shadow-card)]"
          >
            <span
              aria-hidden="true"
              className="h-7 w-7 animate-spin rounded-full border-2 border-[#C58B6D]/35 border-t-[#8C5338]"
            />
            <p className="m-0 text-sm font-medium text-[#685F58]">{t.qrHotelLoading}</p>
          </div>
        );
      }

      if (qrHotelLoadError || !qrHotel || !isHotelOperational(qrHotel)) {
        return (
          <section className="mx-auto max-w-lg rounded-3xl border border-[#C58B6D]/40 bg-[#FAF7F2] p-6 text-center shadow-[var(--shadow-card)] sm:p-8">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#C58B6D]/30 bg-[#E8A588]/20 text-[#8C5338]">
              <AlertCircle className="h-7 w-7" aria-hidden="true" />
            </div>
            <h2 className="text-lg font-bold text-[#2C2C2C] sm:text-xl">
              {t.qrHotelUnavailableTitle}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#685F58]">
              {qrHotelLoadError ? t.qrHotelLoadErrorDesc : t.qrHotelUnavailableDesc}
            </p>
            <button
              type="button"
              onClick={() => setQrRetryNonce((n) => n + 1)}
              className="mt-5 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-5 py-2.5 text-sm font-bold text-[#2C2C2C] transition-colors hover:bg-[#E8A588]/20"
            >
              <RotateCcw className="h-4 w-4 text-[#8C5338]" aria-hidden="true" />
              <span>{t.qrHotelRetryButton}</span>
            </button>
          </section>
        );
      }

      if (activeSessionId && activeSession?.status === 'approved') {
        return (
          <ErrorBoundary>
            <GuestApprovedCard
              session={activeSession}
              hotel={qrHotel}
              form={form}
              lang={lang}
              t={t}
            />
          </ErrorBoundary>
        );
      }

      if (activeSessionId) {
        return (
          <GuestWaitingCard
            session={activeSession}
            sessionId={activeSessionId}
            hotel={qrHotel}
            guestName={form.fullName}
            t={t}
            isRefreshing={isRefreshingSession}
            onRefresh={() => void handleRefreshCheckinSession()}
            onCancel={handleResetHotelCheckinSession}
          />
        );
      }
    }

    return (
      <>
        {isQrGuestMode && qrHotel ? (
          <div className="mb-6 flex flex-wrap items-center gap-2.5 rounded-2xl border border-[#2C2C2C]/10 bg-[#FAF7F2] px-4 py-3 shadow-[var(--shadow-card)]">
            <Building2 className="h-5 w-5 shrink-0 text-[#8C5338]" aria-hidden="true" />
            <span className="text-sm font-medium text-[#685F58]">{t.qrHotelBannerLabel}</span>
            <span className="text-base font-bold text-[#2C2C2C]">{qrHotel.name}</span>
          </div>
        ) : (
          <div className="mb-6">
            <p className="m-0 max-w-2xl text-sm text-[#685F58] sm:text-base">
              {t.appSubtitle}
            </p>
          </div>
        )}

        {clearedBanner && (
          <div
            role="status"
            className="mb-5 rounded-2xl border border-[#2C2C2C]/15 bg-[#FAF7F2] px-4 py-3 text-sm font-medium text-[#2C2C2C]"
          >
            {t.clearedSuccess}
          </div>
        )}

        <div className="space-y-5">
          {/* Single-page unified flow: Document photo & Review/Booking/Send */}
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
            <div className="min-w-0 lg:sticky lg:top-20 lg:col-span-5">
              <DocumentCapture
                documentType={form.documentType}
                frontImage={frontImage}
                backImage={backImage}
                geminiConsent={geminiConsent}
                isReading={isReading}
                readSucceeded={readSucceeded}
                readError={readError}
                warnings={warnings}
                unreadableFields={unreadableFields}
                onSelectImage={handleSelectImage}
                onRemoveImage={handleRemoveImage}
                onToggleConsent={handleToggleConsent}
                onAnalyzeNow={handleAnalyzeNow}
                t={t}
              />
            </div>

            <div className="min-w-0 space-y-5 lg:col-span-7">
              <GuestDataForm
                form={form}
                lockedFields={lockedFields}
                missingFields={missingFieldsSet}
                onChangeField={handleChangeField}
                onChangeDocumentType={handleChangeDocumentType}
                onSelectPrimaryMember={handleSelectPrimaryMember}
                onToggleAccompanyingMember={handleToggleAccompanyingMember}
                onUpdateFamilyMember={handleUpdateFamilyMember}
                onAddFamilyMember={handleAddFamilyMember}
                onRemoveFamilyMember={handleRemoveFamilyMember}
                t={t}
              />

              <VisitBookingSection
                form={form}
                missingFields={missingFieldsSet}
                onSelectPurpose={handleSelectPurpose}
                onChangeOtherPurpose={(val) => handleChangeField('otherPurposeDetail', val)}
                onSelectBookingSource={handleSelectBookingSource}
                onChangeBookingReference={(val) => handleChangeField('bookingReference', val)}
                isQrGuestMode={isQrGuestMode}
                loyaltyCodeInput={loyaltyCodeInput}
                onChangeLoyaltyCode={handleChangeLoyaltyCode}
                onVerifyLoyaltyCode={() => {
                  if (qrHotel) {
                    void verifyLoyaltyCodeForHotel(loyaltyCodeInput, qrHotel.id);
                  }
                }}
                onClearLoyaltyCode={handleClearLoyaltyCode}
                loyaltyChecking={loyaltyChecking}
                validatedLoyaltyCard={validatedLoyaltyCard}
                loyaltyError={loyaltyError}
                lang={lang}
                t={t}
              />

              <CompanionsSection
                primaryDocumentType={form.documentType}
                companions={form.companions}
                attemptedSubmit={attemptedSubmit}
                onAddCompanion={handleAddCompanion}
                onUpdateCompanion={handleUpdateCompanion}
                onRemoveCompanion={handleRemoveCompanion}
                t={t}
              />

              <WhatsAppSubmitSection
                validation={validation}
                declarationAccepted={declarationAccepted}
                onToggleDeclaration={(checked) => setDeclarationAccepted(checked)}
                hotelTermsAccepted={hotelTermsAccepted}
                onToggleHotelTerms={(checked) => setHotelTermsAccepted(checked)}
                onPrepareAndOpenWhatsApp={handlePrepareAndOpenWhatsApp}
                preparedMessage={preparedMessage}
                preparedUrl={preparedUrl}
                attemptedSubmit={attemptedSubmit}
                targetHotel={isQrGuestMode ? qrHotel : null}
                isSubmittingToHotel={isSubmittingToHotel}
                submitError={submitHotelError}
                onSubmitToHotel={handleSubmitToHotel}
                lang={lang}
                t={t}
              />
            </div>
          </div>
        </div>
      </>
    );
  };

  const handlePrefetchView = (mode: AppViewMode) => {
    if (mode === 'hotel') {
      void loadHotelPortalModule();
    } else if (mode === 'owner') {
      void loadOwnerPortalModule();
    }
  };

  const sectionLoadingFallback = (
    <div
      role="status"
      className="mx-auto flex max-w-md flex-col items-center justify-center gap-3 rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-8 text-center shadow-[var(--shadow-card)]"
    >
      <span
        aria-hidden="true"
        className="h-7 w-7 animate-spin rounded-full border-2 border-[#C58B6D]/35 border-t-[#8C5338]"
      />
      <p className="m-0 text-sm font-medium text-[#685F58]">{t.loadingSection}</p>
    </div>
  );

  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip bg-[#F4EFEA] text-[#2C2C2C]">
      <HeaderBar
        lang={lang}
        t={t}
        viewMode={viewMode}
        isQrGuestMode={isQrGuestMode}
        onChangeView={(mode) => navigateTo(mode, null)}
        onPrefetchView={handlePrefetchView}
        onToggleLanguage={() => setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))}
        onClearAll={handleClearAll}
        hasSessionData={hasSessionData}
      />

      <main className="mx-auto w-full max-w-6xl overflow-x-clip px-3.5 pb-16 pt-4 sm:px-6 sm:pt-8">
        {legalPage === 'privacy' ? (
          <Suspense fallback={sectionLoadingFallback}>
            <PrivacyPolicyPage
              lang={lang}
              t={t}
              onBackToApp={() => navigateTo('guest', null)}
              onOpenDeleteAccount={() => navigateToLegalPage('delete-account')}
            />
          </Suspense>
        ) : legalPage === 'delete-account' ? (
          <Suspense fallback={sectionLoadingFallback}>
            <DeleteAccountWebPage
              lang={lang}
              t={t}
              onBackToApp={() => navigateTo('guest', null)}
              onOpenPrivacyPolicy={() => navigateToLegalPage('privacy')}
            />
          </Suspense>
        ) : viewMode === 'hotel' && !isQrGuestMode ? (
          <Suspense fallback={sectionLoadingFallback}>
            <HotelPortal
              lang={lang}
              t={t}
              onPreviewGuestPage={(hotelId) => navigateTo('guest', hotelId)}
            />
          </Suspense>
        ) : viewMode === 'owner' && !isQrGuestMode ? (
          <Suspense fallback={sectionLoadingFallback}>
            <OwnerPortalSection lang={lang} t={t} />
          </Suspense>
        ) : (
          renderGuestContent()
        )}

        <footer className="mt-10 border-t border-[#2C2C2C]/10 pt-4 text-center text-xs text-[#685F58] print:hidden">
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                navigateToLegalPage('privacy');
              }}
              className="font-medium text-[#685F58] transition-colors hover:text-[#8C5338] hover:underline"
            >
              {t.footerPrivacyPolicyLink}
            </a>
            <span aria-hidden="true" className="text-[#2C2C2C]/25">
              ·
            </span>
            <a
              href="/delete-account"
              onClick={(e) => {
                e.preventDefault();
                navigateToLegalPage('delete-account');
              }}
              className="font-medium text-[#685F58] transition-colors hover:text-[#9E3B33] hover:underline"
            >
              {t.footerDeleteAccountLink}
            </a>
          </div>
        </footer>
      </main>
    </div>
  );
}
