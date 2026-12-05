import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signOut,
  type User,
} from 'firebase/auth';
import QRCode from 'qrcode';
import {
  AlertCircle,
  AlertTriangle,
  Banknote,
  Bell,
  BellOff,
  Building2,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Coffee,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Mail,
  MessageCircle,
  MessageSquareText,
  PauseCircle,
  Pencil,
  Percent,
  Phone,
  Plus,
  QrCode,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import type { ManagementSubTab } from './HotelManagementHub';
import { DeleteAccountModal } from './DeleteAccountModal';
import { HotelEfficiencyStatsBar } from './HotelEfficiencyStats';
import { HotelRoomsRangeEditor } from './HotelRoomsRangeEditor';
import { computeHotelEfficiencyStats } from '../utils/hotelStats';
import { areRoomListsEqual } from '../utils/hotelRooms';

let attendancePortalPromise: Promise<typeof import('./EmployeeCheckInPortal')> | null = null;
function loadAttendancePortalModule() {
  if (!attendancePortalPromise) {
    attendancePortalPromise = import('./EmployeeCheckInPortal');
  }
  return attendancePortalPromise;
}

let shiftReportPortalPromise: Promise<typeof import('./EmployeeShiftReportPortal')> | null =
  null;
function loadShiftReportPortalModule() {
  if (!shiftReportPortalPromise) {
    shiftReportPortalPromise = import('./EmployeeShiftReportPortal');
  }
  return shiftReportPortalPromise;
}

let managementGatePromise: Promise<typeof import('./HotelManagementAuthGate')> | null = null;
function loadManagementGateModule() {
  if (!managementGatePromise) {
    managementGatePromise = import('./HotelManagementAuthGate');
  }
  return managementGatePromise;
}

let managementHubPromise: Promise<typeof import('./HotelManagementHub')> | null = null;
function loadManagementHubModule() {
  if (!managementHubPromise) {
    managementHubPromise = import('./HotelManagementHub');
  }
  return managementHubPromise;
}

const EmployeeCheckInPortal = lazy(() =>
  loadAttendancePortalModule().then((m) => ({ default: m.EmployeeCheckInPortal }))
);
const EmployeeShiftReportPortal = lazy(() =>
  loadShiftReportPortalModule().then((m) => ({ default: m.EmployeeShiftReportPortal }))
);
const HotelManagementAuthGate = lazy(() =>
  loadManagementGateModule().then((m) => ({ default: m.HotelManagementAuthGate }))
);
const HotelManagementHub = lazy(() =>
  loadManagementHubModule().then((m) => ({ default: m.HotelManagementHub }))
);
import type { TranslationKeys } from '../i18n/ar';
import {
  auth,
  formatFirebaseAuthError,
  isAuthStateResolved,
  registerHotelWithEmail,
  resetHotelPassword,
  signInHotelWithEmail,
} from '../lib/firebase';
import {
  subscribeToHotelAttendance,
  subscribeToHotelEmployees,
  subscribeToHotelLeaveRequests,
  subscribeToHotelWeekSchedules,
} from '../services/attendance';
import { subscribeToHotelShiftReports } from '../services/shiftReports';
import {
  approveCheckinSession,
  cancelCheckinSession,
  GIFT_NOTE_MAX_LENGTH,
  subscribeToHotelCheckinSessions,
  updateApprovedWelcomeMessage,
} from '../services/checkinSessions';
import {
  DEFAULT_HOTEL_TERMS_AR,
  DEFAULT_HOTEL_TERMS_EN,
  DEFAULT_WELCOME_TEMPLATE_AR,
  DEFAULT_WELCOME_TEMPLATE_EN,
  DEMO_HOTEL_EMAIL,
  DEMO_HOTEL_FIREBASE_PASSWORD,
  DEMO_HOTEL_ID,
  ensureDemoHotelProvisioned,
  ensureHotelEmailRegistered,
  HOTEL_TERMS_MAX_LENGTH,
  registerHotel,
  resolveHotelTermsText,
  subscribeToOwnerHotels,
  updateHotelCardBadge,
  updateHotelRooms,
  updateHotelTerms,
  updateHotelWelcomeTemplate,
} from '../services/hotels';
import {
  revokeLoyaltyCard,
  subscribeToHotelLoyaltyCards,
} from '../services/loyaltyCards';
import type {
  CardBadgeShape,
  CheckinSessionRecord,
  EmployeeAttendanceRecord,
  EmployeeLeaveRequestRecord,
  EmployeeShiftReportRecord,
  EmployeeWeekScheduleRecord,
  GuestCardOccasion,
  HotelEmployeeRecord,
  HotelWithPrivate,
  Language,
  LoyaltyCardRecord,
} from '../types/guest';
import { processCardBadgeFile } from '../utils/badgeImage';
import {
  buildWhatsAppUrl,
  calculateDiscountPercent,
  formatCurrencyPrice,
  formatWelcomeMessageFromTemplate,
  isHotelExpired,
  isHotelOperational,
  normalizeHotelPhoneToWhatsApp,
  parseValidPrice,
  resolveNationalityForDocumentType,
  sanitizeDecimalPriceInput,
  toAsciiDigits,
  WELCOME_MESSAGE_MAX_LENGTH,
} from '../utils/documentRules';
import {
  EmailConflictError,
  isValidEmailFormat,
  normalizeEmail,
  OperationTimeoutError,
} from '../utils/emailRegistry';
import {
  calculateLoyaltyStepPricing,
  isBookingEligibleForLoyalty,
  LOYALTY_MAX_USES,
  partitionHotelGuestDataForClear,
} from '../utils/loyaltyRules';
import { playReceptionChime, unlockAudioContext } from '../utils/soundAlert';
import { mergeHotelRecordsById } from '../utils/multiHotelHr';
import { PhoneNumberInput } from './PhoneNumberInput';

interface HotelPortalProps {
  lang: Language;
  t: TranslationKeys;
  onPreviewGuestPage: (hotelId: string) => void;
}

type HotelPortalMainTab = 'info' | 'attendance' | 'report' | 'management';

function readPortalTabFromUrl(): HotelPortalMainTab {
  if (typeof window === 'undefined') return 'info';
  const tabParam = new URLSearchParams(window.location.search).get('tab');
  if (tabParam === 'attendance') return 'attendance';
  if (tabParam === 'report') return 'report';
  if (tabParam === 'management') return 'management';
  return 'info';
}

function readManagementSubTabFromUrl(): ManagementSubTab {
  if (typeof window === 'undefined') return 'employees';
  const sub = new URLSearchParams(window.location.search).get('subtab');
  if (sub === 'schedule') return 'employees';
  if (
    sub === 'register' ||
    sub === 'employees' ||
    sub === 'records' ||
    sub === 'leaves' ||
    sub === 'reports'
  ) {
    return sub;
  }
  return 'employees';
}

const cachedOwnerHotelsByUid = new Map<string, HotelWithPrivate[]>();

export function HotelPortal({
  lang,
  t,
  onPreviewGuestPage,
}: HotelPortalProps) {
  const initialUser = auth.currentUser;
  const initialCachedHotels = initialUser
    ? (cachedOwnerHotelsByUid.get(initialUser.uid) ?? [])
    : [];

  const [portalTab, setPortalTab] = useState<HotelPortalMainTab>(readPortalTabFromUrl);
  const [mgmtSubTab, setMgmtSubTab] = useState<ManagementSubTab>(readManagementSubTabFromUrl);
  const [user, setUser] = useState<User | null>(initialUser);
  const [authReady, setAuthReady] = useState(isAuthStateResolved());
  const [authMode, setAuthMode] = useState<'signin' | 'register'>('signin');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authConfirmPassword, setAuthConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(false);
  const [accountDeletedNotice, setAccountDeletedNotice] = useState(false);

  const [hotels, setHotels] = useState<HotelWithPrivate[]>(initialCachedHotels);
  const [loadingHotels, setLoadingHotels] = useState(
    Boolean(initialUser) && initialCachedHotels.length === 0
  );
  const [provisioningDemo, setProvisioningDemo] = useState(false);
  const [demoProvisionFailed, setDemoProvisionFailed] = useState(false);
  const provisioningDemoRef = useRef(false);
  const backfilledHotelIdsRef = useRef<Set<string>>(new Set());
  const [selectedHotelId, setSelectedHotelId] = useState<string | null>(
    () => initialCachedHotels[0]?.id ?? null
  );
  const [unlockedManagement, setUnlockedManagement] = useState<{
    ownerUid: string;
    email: string;
  } | null>(null);
  const [hrHotelScope, setHrHotelScope] = useState<'all' | 'single'>('all');
  const [showAddHotelModal, setShowAddHotelModal] = useState(false);
  const [hotelAddedSuccessName, setHotelAddedSuccessName] = useState<string | null>(null);

  // Staff, Attendance, Week Schedules & Leave Requests state
  const [employees, setEmployees] = useState<HotelEmployeeRecord[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<EmployeeAttendanceRecord[]>([]);
  const [weekSchedules, setWeekSchedules] = useState<EmployeeWeekScheduleRecord[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<EmployeeLeaveRequestRecord[]>([]);
  const [shiftReports, setShiftReports] = useState<EmployeeShiftReportRecord[]>([]);
  const [staffLoadError, setStaffLoadError] = useState<string | null>(null);

  // Registration form state
  const [regName, setRegName] = useState('');
  const [regRooms, setRegRooms] = useState<string[]>([]);
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regTerms, setRegTerms] = useState('');
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);

  // Hotel rooms editor state
  const [roomsDraft, setRoomsDraft] = useState<string[]>([]);
  const [savingRooms, setSavingRooms] = useState(false);
  const [roomsSavedMsg, setRoomsSavedMsg] = useState(false);
  const syncedRoomsHotelRef = useRef<{ id: string; key: string } | null>(null);

  // Hotel terms editor state
  const [termsDraft, setTermsDraft] = useState('');
  const [savingTerms, setSavingTerms] = useState(false);
  const [termsSavedMsg, setTermsSavedMsg] = useState(false);
  const syncedTermsHotelRef = useRef<{ id: string; terms: string } | null>(null);

  // Hotel default welcome message template editor state
  const [welcomeTemplateDraft, setWelcomeTemplateDraft] = useState('');
  const [savingWelcomeTemplate, setSavingWelcomeTemplate] = useState(false);
  const [welcomeTemplateSavedMsg, setWelcomeTemplateSavedMsg] = useState(false);
  const syncedWelcomeHotelRef = useRef<{ id: string; template: string } | null>(null);
  const welcomeTemplateInputRef = useRef<HTMLTextAreaElement | null>(null);

  // Hotel default event / trend badge image state
  const [hotelBadgeDraft, setHotelBadgeDraft] = useState<string | null>(null);
  const [hotelBadgeShapeDraft, setHotelBadgeShapeDraft] = useState<CardBadgeShape>('square');
  const [processingHotelBadge, setProcessingHotelBadge] = useState(false);
  const [savingHotelBadge, setSavingHotelBadge] = useState(false);
  const [hotelBadgeSavedMsg, setHotelBadgeSavedMsg] = useState(false);
  const syncedBadgeHotelRef = useRef<{
    id: string;
    image: string | null;
    shape: CardBadgeShape;
  } | null>(null);

  // QR & Link state
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  // Live guest check-in requests state
  const [sessions, setSessions] = useState<CheckinSessionRecord[]>([]);
  const [activeTab, setActiveTab] = useState<'pending' | 'approved' | 'cancelled' | 'all'>('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [roomInputs, setRoomInputs] = useState<Record<string, string>>({});
  const [priceInputs, setPriceInputs] = useState<Record<string, string>>({});
  const [discountedPriceInputs, setDiscountedPriceInputs] = useState<Record<string, string>>({});
  const [breakfastInputs, setBreakfastInputs] = useState<Record<string, boolean>>({});
  const [occasionInputs, setOccasionInputs] = useState<Record<string, GuestCardOccasion>>({});
  const [giftNoteInputs, setGiftNoteInputs] = useState<Record<string, string>>({});
  const [sessionBadgeInputs, setSessionBadgeInputs] = useState<Record<string, string | null>>({});
  const [sessionBadgeShapeInputs, setSessionBadgeShapeInputs] = useState<Record<string, CardBadgeShape>>({});
  const [processingSessionBadgeId, setProcessingSessionBadgeId] = useState<string | null>(null);
  const [welcomeInputs, setWelcomeInputs] = useState<Record<string, string>>({});
  const [editingWelcomeSessionId, setEditingWelcomeSessionId] = useState<string | null>(null);
  const [editingWelcomeDrafts, setEditingWelcomeDrafts] = useState<Record<string, string>>({});
  const [savingWelcomeSessionId, setSavingWelcomeSessionId] = useState<string | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [loyaltyCardsByCode, setLoyaltyCardsByCode] = useState<Record<string, LoyaltyCardRecord>>({});
  const [confirmRevokeLoyaltyKey, setConfirmRevokeLoyaltyKey] = useState<string | null>(null);
  const [revokingLoyaltyKey, setRevokingLoyaltyKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  // Sync portalTab & mgmtSubTab with browser back/forward navigation
  useEffect(() => {
    const handlePopState = () => {
      setPortalTab(readPortalTabFromUrl());
      setMgmtSubTab(readManagementSubTabFromUrl());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const syncPortalUrl = (nextTab: HotelPortalMainTab, nextSubTab: ManagementSubTab) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (nextTab === 'attendance') {
      url.searchParams.set('tab', 'attendance');
      url.searchParams.delete('subtab');
    } else if (nextTab === 'report') {
      url.searchParams.set('tab', 'report');
      url.searchParams.delete('subtab');
    } else if (nextTab === 'management') {
      url.searchParams.set('tab', 'management');
      url.searchParams.set('subtab', nextSubTab);
    } else {
      url.searchParams.delete('tab');
      url.searchParams.delete('subtab');
    }
    window.history.replaceState({}, '', `${url.pathname}${url.search}`);
  };

  const handleSelectPortalTab = (nextTab: HotelPortalMainTab) => {
    if (nextTab !== 'management') {
      setUnlockedManagement(null);
    }
    setPortalTab(nextTab);
    syncPortalUrl(nextTab, mgmtSubTab);
  };

  const prepareAddHotelForm = () => {
    setRegError(null);
    if (
      user?.email &&
      user.email.toLowerCase() !== DEMO_HOTEL_EMAIL &&
      !regEmail.trim()
    ) {
      setRegEmail(user.email);
    }
  };

  const handleOpenAddHotelModal = () => {
    prepareAddHotelForm();
    setShowAddHotelModal(true);
  };

  const handleSelectManagementSubTab = (nextSubTab: ManagementSubTab) => {
    if (nextSubTab === 'register') {
      prepareAddHotelForm();
    }
    setPortalTab('management');
    setMgmtSubTab(nextSubTab);
    syncPortalUrl('management', nextSubTab);
  };

  const handleOpenManagement = (preferredSubTab?: ManagementSubTab) => {
    const nextSub = preferredSubTab ?? mgmtSubTab;
    if (nextSub === 'register') {
      prepareAddHotelForm();
    }
    if (portalTab !== 'management') {
      setUnlockedManagement(null);
    }
    setPortalTab('management');
    setMgmtSubTab(nextSub);
    syncPortalUrl('management', nextSub);
  };

  const userUid = user?.uid ?? null;
  const userEmail = user?.email ?? null;

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        cachedOwnerHotelsByUid.clear();
        setHotels([]);
        setLoadingHotels(false);
        setProvisioningDemo(false);
        setDemoProvisionFailed(false);
        setUnlockedManagement(null);
        setShowAddHotelModal(false);
        setHotelAddedSuccessName(null);
        setRegEmail('');
        provisioningDemoRef.current = false;
        backfilledHotelIdsRef.current.clear();
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!userUid) return;
    const cached = cachedOwnerHotelsByUid.get(userUid);
    if (cached && cached.length > 0) {
      setHotels(cached);
      setLoadingHotels(false);
      setSelectedHotelId((prev) => {
        if (prev && cached.some((h) => h.id === prev)) return prev;
        return cached[0]?.id ?? null;
      });
    } else {
      setLoadingHotels(true);
    }

    const unsub = subscribeToOwnerHotels(
      userUid,
      (list) => {
        cachedOwnerHotelsByUid.set(userUid, list);
        setHotels(list);
        setLoadingHotels(false);
        setSelectedHotelId((prev) => {
          if (prev && list.some((h) => h.id === prev)) return prev;
          return list[0]?.id ?? null;
        });
      },
      (err) => {
        setLoadingHotels(false);
        setActionError(err instanceof Error ? err.message : 'Failed to load hotels.');
      }
    );
    return () => unsub();
  }, [userUid]);

  // Auto-provision demo hotel (demo_hotel_1) when signed in with demo account (1 / 1)
  useEffect(() => {
    if (!userUid || loadingHotels || provisioningDemoRef.current) return;
    if (userEmail?.toLowerCase() !== DEMO_HOTEL_EMAIL) return;
    if (hotels.some((h) => h.id === DEMO_HOTEL_ID)) return;

    provisioningDemoRef.current = true;
    setProvisioningDemo(true);
    setDemoProvisionFailed(false);
    void ensureDemoHotelProvisioned({
      ownerUid: userUid,
      ownerEmail: userEmail ?? DEMO_HOTEL_EMAIL,
      lang,
    })
      .catch((err) => {
        setDemoProvisionFailed(true);
        setActionError(
          err instanceof Error ? err.message : 'Failed to initialize demo hotel.'
        );
      })
      .finally(() => {
        setProvisioningDemo(false);
      });
  }, [userUid, userEmail, loadingHotels, hotels, lang]);

  const activeHotel = useMemo(
    () => hotels.find((h) => h.id === selectedHotelId) ?? hotels[0] ?? null,
    [hotels, selectedHotelId]
  );
  const activeHotelId = activeHotel?.id ?? null;
  const activeHotelStatus = activeHotel?.status ?? null;

  // Idempotently ensure existing owner hotels are registered in /email_registry
  useEffect(() => {
    if (!userUid || hotels.length === 0) return;
    for (const h of hotels) {
      if (h.email && !backfilledHotelIdsRef.current.has(h.id)) {
        backfilledHotelIdsRef.current.add(h.id);
        void ensureHotelEmailRegistered(h, userUid);
      }
    }
  }, [userUid, hotels]);

  // Silently pre-warm secondary portal chunks during idle time once the hotel is active
  useEffect(() => {
    if (activeHotelStatus !== 'approved') return;
    let cancelled = false;
    const warmSubTabs = () => {
      if (cancelled) return;
      void loadAttendancePortalModule();
      void loadShiftReportPortalModule();
      void loadManagementGateModule();
      void loadManagementHubModule();
    };
    const idleApi = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof idleApi.requestIdleCallback === 'function') {
      const idleId = idleApi.requestIdleCallback(warmSubTabs, { timeout: 2000 });
      return () => {
        cancelled = true;
        idleApi.cancelIdleCallback?.(idleId);
      };
    }
    const timer = window.setTimeout(warmSubTabs, 1000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeHotelStatus]);

  // Pre-fill hotel registration email from account email when empty
  useEffect(() => {
    if (!user || loadingHotels) return;
    if (user.email && user.email.toLowerCase() !== DEMO_HOTEL_EMAIL) {
      setRegEmail((prev) => (prev.trim() ? prev : user.email ?? ''));
    }
  }, [user, loadingHotels, hotels.length]);

  // Lock Management when leaving Management tab or switching authenticated user
  // (stays unlocked seamlessly when switching between hotels under the same owner account)
  useEffect(() => {
    if (portalTab !== 'management') {
      setUnlockedManagement(null);
      return;
    }
    if (userUid && unlockedManagement && unlockedManagement.ownerUid !== userUid) {
      setUnlockedManagement(null);
    }
  }, [portalTab, userUid, unlockedManagement]);

  const guestCheckinUrl = useMemo(() => {
    if (!activeHotel || typeof window === 'undefined') return '';
    return `${window.location.origin}/?hotel=${encodeURIComponent(activeHotel.id)}`;
  }, [activeHotel]);

  const hotelIsOperational = activeHotel ? isHotelOperational(activeHotel) : false;
  const hotelIsExpired = activeHotel ? isHotelExpired(activeHotel) : false;
  const defaultTermsTemplate = lang === 'en' ? DEFAULT_HOTEL_TERMS_EN : DEFAULT_HOTEL_TERMS_AR;
  const defaultWelcomeTemplate =
    lang === 'en' ? DEFAULT_WELCOME_TEMPLATE_EN : DEFAULT_WELCOME_TEMPLATE_AR;

  // Sync hotel terms editor draft when switching hotel or when backend terms update
  useEffect(() => {
    if (!activeHotel) {
      syncedTermsHotelRef.current = null;
      setTermsDraft('');
      setTermsSavedMsg(false);
      return;
    }
    const serverTerms = activeHotel.termsText ?? '';
    const prevSync = syncedTermsHotelRef.current;
    if (!prevSync || prevSync.id !== activeHotel.id || prevSync.terms !== serverTerms) {
      syncedTermsHotelRef.current = { id: activeHotel.id, terms: serverTerms };
      setTermsDraft(resolveHotelTermsText(serverTerms, lang));
      setTermsSavedMsg(false);
    }
  }, [activeHotel, lang]);

  // Sync hotel welcome message template draft when switching hotel or backend update
  useEffect(() => {
    if (!activeHotel) {
      syncedWelcomeHotelRef.current = null;
      setWelcomeTemplateDraft('');
      setWelcomeTemplateSavedMsg(false);
      return;
    }
    const serverTemplate = activeHotel.welcomeTemplate ?? '';
    const prevSync = syncedWelcomeHotelRef.current;
    if (!prevSync || prevSync.id !== activeHotel.id || prevSync.template !== serverTemplate) {
      syncedWelcomeHotelRef.current = { id: activeHotel.id, template: serverTemplate };
      setWelcomeTemplateDraft(
        serverTemplate.trim() ? serverTemplate : defaultWelcomeTemplate
      );
      setWelcomeTemplateSavedMsg(false);
    }
  }, [activeHotel, defaultWelcomeTemplate]);

  // Sync hotel default event/trend badge image draft
  useEffect(() => {
    if (!activeHotel) {
      syncedBadgeHotelRef.current = null;
      setHotelBadgeDraft(null);
      setHotelBadgeShapeDraft('square');
      setHotelBadgeSavedMsg(false);
      return;
    }
    const serverImage = activeHotel.cardBadgeImage ?? null;
    const serverShape: CardBadgeShape = activeHotel.cardBadgeShape ?? 'square';
    const prevSync = syncedBadgeHotelRef.current;
    if (
      !prevSync ||
      prevSync.id !== activeHotel.id ||
      prevSync.image !== serverImage ||
      prevSync.shape !== serverShape
    ) {
      syncedBadgeHotelRef.current = {
        id: activeHotel.id,
        image: serverImage,
        shape: serverShape,
      };
      setHotelBadgeDraft(serverImage);
      setHotelBadgeShapeDraft(serverShape);
      setHotelBadgeSavedMsg(false);
    }
  }, [activeHotel]);

  // Sync hotel rooms editor draft when switching hotel or when backend rooms update
  useEffect(() => {
    if (!activeHotel) {
      syncedRoomsHotelRef.current = null;
      setRoomsDraft([]);
      setRoomsSavedMsg(false);
      return;
    }
    const serverRooms = activeHotel.rooms ?? [];
    const serverKey = serverRooms.join('|');
    const prevSync = syncedRoomsHotelRef.current;
    if (!prevSync || prevSync.id !== activeHotel.id || prevSync.key !== serverKey) {
      syncedRoomsHotelRef.current = { id: activeHotel.id, key: serverKey };
      setRoomsDraft(serverRooms);
      setRoomsSavedMsg(false);
    }
  }, [activeHotel]);

  // Render crisp QR code onto canvas whenever the Hotel Info tab & canvas are mounted
  useEffect(() => {
    if (
      portalTab !== 'info' ||
      loadingHotels ||
      provisioningDemo ||
      !activeHotelId ||
      !hotelIsOperational ||
      !guestCheckinUrl ||
      !qrCanvasRef.current
    ) {
      return;
    }
    void QRCode.toCanvas(qrCanvasRef.current, guestCheckinUrl, {
      width: 220,
      margin: 2,
      color: {
        dark: '#2C2C2C',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'H',
    });
  }, [activeHotelId, hotelIsOperational, guestCheckinUrl, portalTab, loadingHotels, provisioningDemo]);

  // Subscribe to real-time guest check-ins for the active hotel (keyed by primitive IDs so hotel edits/hydration never reset the stream)
  useEffect(() => {
    if (!userUid || !activeHotelId || activeHotelStatus !== 'approved') {
      setSessions([]);
      return;
    }

    const unsub = subscribeToHotelCheckinSessions(
      activeHotelId,
      userUid,
      (list, newlyAddedPendingIds) => {
        setSessions(list);
        if (newlyAddedPendingIds.length > 0 && soundEnabledRef.current) {
          void playReceptionChime();
        }
      },
      (err) => {
        setActionError(err instanceof Error ? err.message : 'Failed to load guest check-ins.');
      }
    );

    return () => unsub();
  }, [userUid, activeHotelId, activeHotelStatus]);

  // Subscribe to hotel loyalty cards for approved hotels so header stats and reception cards stay live across tabs
  useEffect(() => {
    if (!userUid || !activeHotelId || activeHotelStatus !== 'approved') {
      setLoyaltyCardsByCode({});
      return;
    }

    const unsub = subscribeToHotelLoyaltyCards(
      activeHotelId,
      userUid,
      (cardsMap) => setLoyaltyCardsByCode(cardsMap),
      () => {
        // Keep existing map gracefully if temporarily offline
      }
    );

    return () => unsub();
  }, [userUid, activeHotelId, activeHotelStatus]);

  const loyaltyCardsList = useMemo(
    () => Object.values(loyaltyCardsByCode),
    [loyaltyCardsByCode]
  );

  const hotelEfficiencyStats = useMemo(
    () =>
      computeHotelEfficiencyStats(
        sessions,
        loyaltyCardsList,
        activeHotel?.archivedStats
      ),
    [sessions, loyaltyCardsList, activeHotel?.archivedStats]
  );

  const clearGuestPartition = useMemo(
    () => partitionHotelGuestDataForClear(sessions, loyaltyCardsList),
    [sessions, loyaltyCardsList]
  );

  // Subscribe selectively to staff/HR collections only when the active tab requires them.
  // In Management tab with 2+ approved hotels and Unified ('all') scope, aggregate HR streams
  // across all approved branches under the same owner account.
  const approvedHotels = useMemo(
    () => hotels.filter((h) => h.status === 'approved'),
    [hotels]
  );
  const isUnifiedHrActive =
    portalTab === 'management' &&
    hrHotelScope === 'all' &&
    approvedHotels.length > 1;

  const hrTargetHotelIdsKey = useMemo(() => {
    if (isUnifiedHrActive) {
      return approvedHotels.map((h) => h.id).join('|');
    }
    if (activeHotelId && activeHotelStatus === 'approved') {
      return activeHotelId;
    }
    return '';
  }, [isUnifiedHrActive, approvedHotels, activeHotelId, activeHotelStatus]);

  const needsEmployees =
    portalTab === 'attendance' || portalTab === 'report' || portalTab === 'management';
  const needsAttendanceAndSchedules =
    portalTab === 'attendance' || portalTab === 'management';
  const needsLeaveRequests = portalTab === 'management';
  const needsShiftReports = portalTab === 'report' || portalTab === 'management';

  useEffect(() => {
    const targetIds = hrTargetHotelIdsKey ? hrTargetHotelIdsKey.split('|') : [];
    if (!userUid || targetIds.length === 0) {
      setEmployees([]);
      setStaffLoadError(null);
      return;
    }
    if (!needsEmployees) return;

    setStaffLoadError(null);
    if (targetIds.length === 1) {
      return subscribeToHotelEmployees(
        targetIds[0],
        userUid,
        (list) => setEmployees(list),
        (err) => setStaffLoadError(err instanceof Error ? err.message : String(err))
      );
    }

    const byHotel: Record<string, HotelEmployeeRecord[]> = {};
    const unsubs = targetIds.map((hid) =>
      subscribeToHotelEmployees(
        hid,
        userUid,
        (list) => {
          byHotel[hid] = list;
          setEmployees(
            mergeHotelRecordsById(byHotel, targetIds, (a, b) =>
              a.fullName.localeCompare(b.fullName)
            )
          );
        },
        (err) => setStaffLoadError(err instanceof Error ? err.message : String(err))
      )
    );
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [userUid, hrTargetHotelIdsKey, needsEmployees]);

  useEffect(() => {
    const targetIds = hrTargetHotelIdsKey ? hrTargetHotelIdsKey.split('|') : [];
    if (!userUid || targetIds.length === 0) {
      setAttendanceRecords([]);
      setWeekSchedules([]);
      return;
    }
    if (!needsAttendanceAndSchedules) return;

    if (targetIds.length === 1) {
      const unsubAttendance = subscribeToHotelAttendance(
        targetIds[0],
        userUid,
        (list) => setAttendanceRecords(list),
        (err) => setStaffLoadError(err instanceof Error ? err.message : String(err))
      );
      const unsubSchedules = subscribeToHotelWeekSchedules(
        targetIds[0],
        userUid,
        (list) => setWeekSchedules(list),
        (err) => setStaffLoadError(err instanceof Error ? err.message : String(err))
      );
      return () => {
        unsubAttendance();
        unsubSchedules();
      };
    }

    const attendanceByHotel: Record<string, EmployeeAttendanceRecord[]> = {};
    const schedulesByHotel: Record<string, EmployeeWeekScheduleRecord[]> = {};
    const unsubs: (() => void)[] = [];
    for (const hid of targetIds) {
      unsubs.push(
        subscribeToHotelAttendance(
          hid,
          userUid,
          (list) => {
            attendanceByHotel[hid] = list;
            setAttendanceRecords(
              mergeHotelRecordsById(attendanceByHotel, targetIds, (a, b) => {
                const dateCmp = b.dateKey.localeCompare(a.dateKey);
                if (dateCmp !== 0) return dateCmp;
                return (b.updatedAt?.getTime() ?? 0) - (a.updatedAt?.getTime() ?? 0);
              })
            );
          },
          (err) => setStaffLoadError(err instanceof Error ? err.message : String(err))
        )
      );
      unsubs.push(
        subscribeToHotelWeekSchedules(
          hid,
          userUid,
          (list) => {
            schedulesByHotel[hid] = list;
            setWeekSchedules(mergeHotelRecordsById(schedulesByHotel, targetIds));
          },
          (err) => setStaffLoadError(err instanceof Error ? err.message : String(err))
        )
      );
    }
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [userUid, hrTargetHotelIdsKey, needsAttendanceAndSchedules]);

  useEffect(() => {
    const targetIds = hrTargetHotelIdsKey ? hrTargetHotelIdsKey.split('|') : [];
    if (!userUid || targetIds.length === 0) {
      setLeaveRequests([]);
      return;
    }
    if (!needsLeaveRequests) return;

    if (targetIds.length === 1) {
      return subscribeToHotelLeaveRequests(
        targetIds[0],
        userUid,
        (list) => setLeaveRequests(list),
        (err) => setStaffLoadError(err instanceof Error ? err.message : String(err))
      );
    }

    const byHotel: Record<string, EmployeeLeaveRequestRecord[]> = {};
    const unsubs = targetIds.map((hid) =>
      subscribeToHotelLeaveRequests(
        hid,
        userUid,
        (list) => {
          byHotel[hid] = list;
          setLeaveRequests(
            mergeHotelRecordsById(
              byHotel,
              targetIds,
              (a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0)
            )
          );
        },
        (err) => setStaffLoadError(err instanceof Error ? err.message : String(err))
      )
    );
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [userUid, hrTargetHotelIdsKey, needsLeaveRequests]);

  useEffect(() => {
    const targetIds = hrTargetHotelIdsKey ? hrTargetHotelIdsKey.split('|') : [];
    if (!userUid || targetIds.length === 0) {
      setShiftReports([]);
      return;
    }
    if (!needsShiftReports) return;

    if (targetIds.length === 1) {
      return subscribeToHotelShiftReports(
        targetIds[0],
        userUid,
        (list) => setShiftReports(list),
        (err) => setStaffLoadError(err instanceof Error ? err.message : String(err))
      );
    }

    const byHotel: Record<string, EmployeeShiftReportRecord[]> = {};
    const unsubs = targetIds.map((hid) =>
      subscribeToHotelShiftReports(
        hid,
        userUid,
        (list) => {
          byHotel[hid] = list;
          setShiftReports(
            mergeHotelRecordsById(byHotel, targetIds, (a, b) => {
              const dateCmp = b.dateKey.localeCompare(a.dateKey);
              if (dateCmp !== 0) return dateCmp;
              return (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0);
            })
          );
        },
        (err) => setStaffLoadError(err instanceof Error ? err.message : String(err))
      )
    );
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [userUid, hrTargetHotelIdsKey, needsShiftReports]);

  const signInWithDemoHotelAccount = async () => {
    setAuthError(null);
    setResetSent(false);
    setSigningIn(true);
    try {
      try {
        await signInHotelWithEmail(DEMO_HOTEL_EMAIL, DEMO_HOTEL_FIREBASE_PASSWORD);
      } catch (signInErr) {
        const code =
          typeof signInErr === 'object' && signInErr !== null && 'code' in signInErr
            ? String((signInErr as { code?: unknown }).code)
            : '';
        if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
          await registerHotelWithEmail(DEMO_HOTEL_EMAIL, DEMO_HOTEL_FIREBASE_PASSWORD);
        } else {
          throw signInErr;
        }
      }
      setAuthPassword('');
      setAuthConfirmPassword('');
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      if (formatted) {
        setAuthError(formatted);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setResetSent(false);

    const normalizedLogin = toAsciiDigits(authEmail.trim());
    const normalizedPass = toAsciiDigits(authPassword.trim());
    if (authMode === 'signin' && normalizedLogin === '1' && normalizedPass === '1') {
      await signInWithDemoHotelAccount();
      return;
    }

    const cleanEmail = authEmail.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAuthError(t.hotelErrEmailInvalid);
      return;
    }
    if (authPassword.length < 6) {
      setAuthError(t.hotelAuthErrPasswordShort);
      return;
    }
    if (authMode === 'register' && authPassword !== authConfirmPassword) {
      setAuthError(t.hotelAuthErrPasswordMismatch);
      return;
    }

    setSigningIn(true);
    try {
      if (authMode === 'register') {
        await registerHotelWithEmail(cleanEmail, authPassword);
      } else {
        await signInHotelWithEmail(cleanEmail, authPassword);
      }
      setAuthPassword('');
      setAuthConfirmPassword('');
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      if (formatted) {
        setAuthError(formatted);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleForgotPassword = async () => {
    setAuthError(null);
    setResetSent(false);
    const cleanEmail = authEmail.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setAuthError(t.hotelErrEmailInvalid);
      return;
    }
    setSendingReset(true);
    try {
      await resetHotelPassword(cleanEmail);
      setResetSent(true);
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      if (formatted) {
        setAuthError(formatted);
      }
    } finally {
      setSendingReset(false);
    }
  };

  const handleSignOut = async () => {
    setUnlockedManagement(null);
    await signOut(auth);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setRegError(null);

    if (!regName.trim()) {
      setRegError(t.hotelErrNameRequired);
      return;
    }
    const normalizedPhone = normalizeHotelPhoneToWhatsApp(regPhone);
    if (normalizedPhone.length < 7 || normalizedPhone.length > 25) {
      setRegError(t.hotelErrPhoneInvalid);
      return;
    }
    const cleanEmail = normalizeEmail(regEmail);
    if (!isValidEmailFormat(cleanEmail)) {
      setRegError(t.hotelErrEmailInvalid);
      return;
    }

    if (
      unlockedManagement &&
      normalizeEmail(unlockedManagement.email) === cleanEmail
    ) {
      setRegError(t.hotelErrEmailDuplicateMgmt);
      return;
    }

    setRegSubmitting(true);
    try {
      const created = await registerHotel({
        name: regName,
        receptionPhone: regPhone,
        email: cleanEmail,
        ownerUid: user.uid,
        ownerEmail: user.email ?? cleanEmail,
        termsText: regTerms.trim() ? regTerms : defaultTermsTemplate,
        rooms: regRooms,
      });
      setHotels((prev) =>
        prev.some((h) => h.id === created.id) ? prev : [created, ...prev]
      );
      setRegName('');
      setRegRooms([]);
      setRegPhone('');
      setRegEmail(
        user.email && user.email.toLowerCase() !== DEMO_HOTEL_EMAIL
          ? user.email
          : ''
      );
      setRegTerms('');
      setShowAddHotelModal(false);
      setHotelAddedSuccessName(created.name);
      setSelectedHotelId(created.id);
      handleSelectPortalTab('info');
    } catch (err) {
      if (err instanceof EmailConflictError) {
        setRegError(
          err.reason === 'management_exists'
            ? t.hotelErrEmailDuplicateMgmt
            : t.hotelErrEmailDuplicateHotel
        );
      } else if (err instanceof OperationTimeoutError) {
        setRegError(t.hotelErrRegTimeout);
      } else {
        setRegError(t.hotelErrRegFailed);
      }
    } finally {
      setRegSubmitting(false);
    }
  };

  const handleSaveRooms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeHotel) return;
    setSavingRooms(true);
    setRoomsSavedMsg(false);
    setActionError(null);
    try {
      const saved = await updateHotelRooms(activeHotel.id, roomsDraft);
      syncedRoomsHotelRef.current = {
        id: activeHotel.id,
        key: saved.join('|'),
      };
      setRoomsDraft(saved);
      setRoomsSavedMsg(true);
      setTimeout(() => setRoomsSavedMsg(false), 3000);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to save hotel rooms.'
      );
    } finally {
      setSavingRooms(false);
    }
  };

  const handleSaveTerms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeHotel) return;
    setSavingTerms(true);
    setTermsSavedMsg(false);
    setActionError(null);
    try {
      await updateHotelTerms(activeHotel.id, termsDraft);
      syncedTermsHotelRef.current = {
        id: activeHotel.id,
        terms: termsDraft.trim().slice(0, HOTEL_TERMS_MAX_LENGTH),
      };
      setTermsSavedMsg(true);
      setTimeout(() => setTermsSavedMsg(false), 3000);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to save hotel terms.'
      );
    } finally {
      setSavingTerms(false);
    }
  };

  const handleSaveWelcomeTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeHotel) return;
    setSavingWelcomeTemplate(true);
    setWelcomeTemplateSavedMsg(false);
    setActionError(null);
    try {
      const cleaned = welcomeTemplateDraft.trim().slice(0, WELCOME_MESSAGE_MAX_LENGTH);
      await updateHotelWelcomeTemplate(activeHotel.id, cleaned);
      syncedWelcomeHotelRef.current = {
        id: activeHotel.id,
        template: cleaned,
      };
      setWelcomeTemplateSavedMsg(true);
      setTimeout(() => setWelcomeTemplateSavedMsg(false), 3000);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to save welcome template.'
      );
    } finally {
      setSavingWelcomeTemplate(false);
    }
  };

  const handleHotelBadgeFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessingHotelBadge(true);
    setHotelBadgeSavedMsg(false);
    setActionError(null);
    try {
      const processed = await processCardBadgeFile(file);
      setHotelBadgeDraft(processed);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not process image.');
    } finally {
      setProcessingHotelBadge(false);
    }
  };

  const handleSaveHotelBadge = async () => {
    if (!activeHotel) return;
    setSavingHotelBadge(true);
    setHotelBadgeSavedMsg(false);
    setActionError(null);
    try {
      await updateHotelCardBadge(activeHotel.id, hotelBadgeDraft, hotelBadgeShapeDraft);
      syncedBadgeHotelRef.current = {
        id: activeHotel.id,
        image: hotelBadgeDraft,
        shape: hotelBadgeShapeDraft,
      };
      setHotelBadgeSavedMsg(true);
      setTimeout(() => setHotelBadgeSavedMsg(false), 3000);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save card badge image.');
    } finally {
      setSavingHotelBadge(false);
    }
  };

  const handleSessionBadgeFileChange = async (
    sessionId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessingSessionBadgeId(sessionId);
    setActionError(null);
    try {
      const processed = await processCardBadgeFile(file);
      setSessionBadgeInputs((prev) => ({ ...prev, [sessionId]: processed }));
      setSessionBadgeShapeInputs((prev) => ({
        ...prev,
        [sessionId]: prev[sessionId] ?? activeHotel?.cardBadgeShape ?? 'square',
      }));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not process image.');
    } finally {
      setProcessingSessionBadgeId(null);
    }
  };

  const handleInsertPlaceholder = (token: string) => {
    const el = welcomeTemplateInputRef.current;
    setWelcomeTemplateSavedMsg(false);
    if (!el || typeof el.selectionStart !== 'number') {
      setWelcomeTemplateDraft((prev) =>
        `${prev}${prev && !prev.endsWith(' ') && !prev.endsWith('\n') ? ' ' : ''}${token}`.slice(
          0,
          WELCOME_MESSAGE_MAX_LENGTH
        )
      );
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd ?? start;
    const current = welcomeTemplateDraft;
    const nextValue = `${current.slice(0, start)}${token}${current.slice(end)}`.slice(
      0,
      WELCOME_MESSAGE_MAX_LENGTH
    );
    setWelcomeTemplateDraft(nextValue);
    requestAnimationFrame(() => {
      el.focus();
      const nextCaret = Math.min(start + token.length, nextValue.length);
      el.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const handleSaveEditedWelcome = async (sessionId: string) => {
    const draft = (editingWelcomeDrafts[sessionId] ?? '').trim();
    if (!draft) return;

    setSavingWelcomeSessionId(sessionId);
    setActionError(null);
    try {
      await updateApprovedWelcomeMessage(sessionId, draft);
      setEditingWelcomeSessionId((prev) => (prev === sessionId ? null : prev));
      setEditingWelcomeDrafts((prev) => {
        const next = { ...prev };
        delete next[sessionId];
        return next;
      });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to update welcome message.'
      );
    } finally {
      setSavingWelcomeSessionId(null);
    }
  };

  const handleCopyQrLink = async () => {
    if (!guestCheckinUrl) return;
    try {
      await navigator.clipboard.writeText(guestCheckinUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDownloadPoster = () => {
    const qrCanvas = qrCanvasRef.current;
    if (!qrCanvas || !activeHotel) return;

    const exportCanvas = document.createElement('canvas');
    const qrSize = qrCanvas.width;
    const padX = 56;
    const padTop = 92;
    const padBottom = 88;
    exportCanvas.width = qrSize + padX * 2;
    exportCanvas.height = qrSize + padTop + padBottom;

    const ctx = exportCanvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FAF7F2';
    ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);

    ctx.strokeStyle = '#C58B6D';
    ctx.lineWidth = 4;
    ctx.strokeRect(12, 12, exportCanvas.width - 24, exportCanvas.height - 24);

    ctx.fillStyle = '#2C2C2C';
    ctx.font = 'bold 22px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(activeHotel.name, exportCanvas.width / 2, 52);

    ctx.fillStyle = '#8C5338';
    ctx.font = '13px sans-serif';
    ctx.fillText(
      'تسجيل الدخول السريع للنزلاء · Guest Self Check-In',
      exportCanvas.width / 2,
      76
    );

    ctx.drawImage(qrCanvas, padX, padTop);

    ctx.fillStyle = '#2C2C2C';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText(
      'امسح الباركود لتجهيز بيانات الإقامة',
      exportCanvas.width / 2,
      padTop + qrSize + 36
    );
    ctx.fillStyle = '#685F58';
    ctx.font = '12px sans-serif';
    ctx.fillText(
      'Scan QR Code to submit check-in details',
      exportCanvas.width / 2,
      padTop + qrSize + 58
    );

    const pngUrl = exportCanvas.toDataURL('image/png');
    const link = document.createElement('a');
    link.href = pngUrl;
    link.download = `hotel-qr-${activeHotel.id}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const getDefaultWelcome = (hotelName: string, guestName: string, roomNumber: string) =>
    formatWelcomeMessageFromTemplate(activeHotel?.welcomeTemplate, {
      hotelName,
      guestName,
      roomNumber,
      lang,
    });

  const handleApproveGuest = async (session: CheckinSessionRecord) => {
    if (!activeHotel) return;
    void unlockAudioContext();
    const roomNumber = (roomInputs[session.id] ?? '').trim();
    if (!roomNumber) return;
    const configuredRooms = activeHotel.rooms ?? [];
    if (configuredRooms.length > 0 && !configuredRooms.includes(roomNumber)) {
      setActionError(t.hotelRoomSelectRequiredErr);
      return;
    }

    const pd = session.passportData;
    const hasLockedLoyalty =
      isBookingEligibleForLoyalty(pd.bookingSource) &&
      Boolean(session.appliedLoyaltyCode) &&
      typeof session.appliedLoyaltyReferencePrice === 'number' &&
      session.appliedLoyaltyReferencePrice > 0;
    const lockedLoyaltyPricing = hasLockedLoyalty
      ? calculateLoyaltyStepPricing(
          session.appliedLoyaltyReferencePrice as number,
          typeof session.appliedLoyaltyUseNumber === 'number' &&
            session.appliedLoyaltyUseNumber >= 1
            ? session.appliedLoyaltyUseNumber
            : 1
        )
      : null;

    const parsedOriginal = lockedLoyaltyPricing
      ? lockedLoyaltyPricing.originalPrice
      : parseValidPrice(priceInputs[session.id] ?? '');
    const parsedDiscounted = lockedLoyaltyPricing
      ? lockedLoyaltyPricing.discountedPrice
      : parseValidPrice(discountedPriceInputs[session.id] ?? '');
    if (
      parsedOriginal === null ||
      parsedOriginal <= 0 ||
      parsedDiscounted === null ||
      parsedDiscounted > parsedOriginal
    ) {
      setActionError(
        parsedOriginal !== null && parsedOriginal <= 0
          ? t.hotelPricingErrZeroOriginal
          : t.hotelPricingErrExceeds
      );
      return;
    }

    const welcomeText = (
      welcomeInputs[session.id] ??
      getDefaultWelcome(activeHotel.name, session.guestName, roomNumber)
    ).trim();
    if (!welcomeText) return;

    setApprovingId(session.id);
    setActionError(null);
    try {
      const customSessionBadge = sessionBadgeInputs[session.id] ?? null;
      const customSessionBadgeShape: CardBadgeShape | null = customSessionBadge
        ? (sessionBadgeShapeInputs[session.id] ?? activeHotel.cardBadgeShape ?? 'square')
        : null;

      await approveCheckinSession(
        session.id,
        roomNumber,
        welcomeText,
        parsedOriginal,
        parsedDiscounted,
        Boolean(breakfastInputs[session.id]),
        occasionInputs[session.id] ?? 'classic',
        giftNoteInputs[session.id] ?? '',
        customSessionBadge,
        customSessionBadgeShape
      );
      setRoomInputs((prev) => {
        const next = { ...prev };
        delete next[session.id];
        return next;
      });
      setPriceInputs((prev) => {
        const next = { ...prev };
        delete next[session.id];
        return next;
      });
      setDiscountedPriceInputs((prev) => {
        const next = { ...prev };
        delete next[session.id];
        return next;
      });
      setBreakfastInputs((prev) => {
        const next = { ...prev };
        delete next[session.id];
        return next;
      });
      setOccasionInputs((prev) => {
        const next = { ...prev };
        delete next[session.id];
        return next;
      });
      setGiftNoteInputs((prev) => {
        const next = { ...prev };
        delete next[session.id];
        return next;
      });
      setSessionBadgeInputs((prev) => {
        const next = { ...prev };
        delete next[session.id];
        return next;
      });
      setSessionBadgeShapeInputs((prev) => {
        const next = { ...prev };
        delete next[session.id];
        return next;
      });
      setWelcomeInputs((prev) => {
        const next = { ...prev };
        delete next[session.id];
        return next;
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'LOYALTY_CARD_EXHAUSTED') {
        setActionError(t.hotelLoyaltyErrExhausted);
      } else if (code === 'LOYALTY_CARD_NOT_FOUND') {
        setActionError(t.hotelLoyaltyErrNotFound);
      } else if (code === 'LOYALTY_CARD_WRONG_HOTEL') {
        setActionError(t.hotelLoyaltyErrWrongHotel);
      } else {
        setActionError(
          err instanceof Error ? err.message : 'Failed to approve guest check-in.'
        );
      }
    } finally {
      setApprovingId(null);
    }
  };

  const handleCancelGuestRequest = async (sessionId: string) => {
    setCancellingId(sessionId);
    setActionError(null);
    try {
      await cancelCheckinSession(sessionId);
      setConfirmCancelId((prev) => (prev === sessionId ? null : prev));
      setRoomInputs((prev) => {
        const next = { ...prev };
        delete next[sessionId];
        return next;
      });
      setPriceInputs((prev) => {
        const next = { ...prev };
        delete next[sessionId];
        return next;
      });
      setDiscountedPriceInputs((prev) => {
        const next = { ...prev };
        delete next[sessionId];
        return next;
      });
      setBreakfastInputs((prev) => {
        const next = { ...prev };
        delete next[sessionId];
        return next;
      });
      setWelcomeInputs((prev) => {
        const next = { ...prev };
        delete next[sessionId];
        return next;
      });
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to cancel guest check-in.'
      );
    } finally {
      setCancellingId(null);
    }
  };

  const handleRevokeLoyaltyCard = async (loyaltyCode: string, sessionId: string) => {
    const key = `${sessionId}::${loyaltyCode}`;
    setRevokingLoyaltyKey(key);
    setActionError(null);
    try {
      await revokeLoyaltyCard(loyaltyCode, sessionId);
      setConfirmRevokeLoyaltyKey((prev) => (prev === key ? null : prev));
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to cancel loyalty card.'
      );
    } finally {
      setRevokingLoyaltyKey(null);
    }
  };

  const pendingCount = useMemo(
    () => sessions.filter((s) => s.status === 'pending').length,
    [sessions]
  );
  const approvedCount = useMemo(
    () => sessions.filter((s) => s.status === 'approved').length,
    [sessions]
  );
  const cancelledCount = useMemo(
    () => sessions.filter((s) => s.status === 'cancelled').length,
    [sessions]
  );

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sessions.filter((s) => {
      if (activeTab === 'pending' && s.status !== 'pending') return false;
      if (activeTab === 'approved' && s.status !== 'approved') return false;
      if (activeTab === 'cancelled' && s.status !== 'cancelled') return false;
      if (!q) return true;
      return (
        s.guestName.toLowerCase().includes(q) ||
        s.nationality.toLowerCase().includes(q) ||
        (s.passportData.documentNumber ?? '').toLowerCase().includes(q) ||
        (s.passportData.mobileNumber ?? '').toLowerCase().includes(q) ||
        (s.roomNumber ?? '').toLowerCase().includes(q) ||
        (Array.isArray(s.passportData.companions) &&
          s.passportData.companions.some(
            (c) =>
              c.fullName.toLowerCase().includes(q) ||
              c.documentNumber.toLowerCase().includes(q)
          ))
      );
    });
  }, [sessions, activeTab, searchQuery]);

  const formatDate = (date: Date | null) => {
    if (!date) return '—';
    return date.toLocaleDateString(
      lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-US',
      {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }
    );
  };

  const formatTime = (date: Date | null) => {
    if (!date) return '—';
    return date.toLocaleTimeString(
      lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-US',
      {
        hour: '2-digit',
        minute: '2-digit',
      }
    );
  };

  if (!authReady) {
    return (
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
  }

  if (!user) {
    return (
      <section className="mx-auto max-w-md rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-6 shadow-[var(--shadow-card)] sm:p-8">
        <div className="text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[#C58B6D]/30 bg-[#E8A588]/20 text-[#8C5338]">
            <Building2 className="h-7 w-7" aria-hidden="true" />
          </div>
          <h2 className="text-xl font-bold text-[#2C2C2C] sm:text-2xl">
            {t.hotelSignInTitle}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#685F58]">
            {t.hotelSignInDesc}
          </p>
        </div>

        {accountDeletedNotice && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#2E6B47]/35 bg-[#2E6B47]/10 p-3.5 text-xs text-[#2E6B47]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="m-0 font-bold">{t.deleteAccountSuccessTitle}</p>
              <p className="mt-0.5 mb-0 text-[#2C2C2C]">{t.deleteAccountSuccessDesc}</p>
            </div>
          </div>
        )}

        {/* Mode Toggle: Sign In vs Create Account */}
        <div className="mt-5 grid grid-cols-2 rounded-2xl bg-[#F4EFEA] p-1">
          <button
            type="button"
            onClick={() => {
              setAuthMode('signin');
              setAuthError(null);
              setResetSent(false);
            }}
            className={`min-h-[42px] rounded-xl px-3 py-2 text-xs font-bold transition-all sm:text-sm ${
              authMode === 'signin'
                ? 'bg-[#FFFFFF] text-[#2C2C2C] shadow-sm'
                : 'text-[#685F58] hover:text-[#2C2C2C]'
            }`}
          >
            {t.hotelAuthTabSignIn}
          </button>
          <button
            type="button"
            onClick={() => {
              setAuthMode('register');
              setAuthError(null);
              setResetSent(false);
            }}
            className={`min-h-[42px] rounded-xl px-3 py-2 text-xs font-bold transition-all sm:text-sm ${
              authMode === 'register'
                ? 'bg-[#FFFFFF] text-[#2C2C2C] shadow-sm'
                : 'text-[#685F58] hover:text-[#2C2C2C]'
            }`}
          >
            {t.hotelAuthTabRegister}
          </button>
        </div>

        <form onSubmit={handleEmailAuthSubmit} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="hotel-auth-email"
              className="mb-1.5 block text-sm font-semibold text-[#2C2C2C]"
            >
              {authMode === 'signin' ? t.hotelAuthDemoLoginLabel : t.hotelAuthEmailLabel}
              <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
            </label>
            <input
              id="hotel-auth-email"
              type={authMode === 'signin' ? 'text' : 'email'}
              dir="auto"
              autoComplete="username"
              value={authEmail}
              onChange={(e) => {
                setAuthEmail(e.target.value);
                setAuthError(null);
              }}
              placeholder={
                authMode === 'signin'
                  ? t.hotelAuthDemoEmailPlaceholder
                  : t.hotelAuthEmailPlaceholder
              }
              className="min-h-[48px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2.5 text-sm leading-normal text-[#2C2C2C] placeholder:text-[#685F58]/75 focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
            />
          </div>

          <div>
            <label
              htmlFor="hotel-auth-password"
              className="mb-1.5 block text-sm font-semibold text-[#2C2C2C]"
            >
              {t.hotelAuthPasswordLabel}
              <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
            </label>
            <div className="flex min-h-[48px] w-full items-stretch overflow-hidden rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] focus-within:ring-2 focus-within:ring-[#C58B6D]">
              <input
                id="hotel-auth-password"
                type={showPassword ? 'text' : 'password'}
                dir="auto"
                autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                value={authPassword}
                onChange={(e) => {
                  setAuthPassword(e.target.value);
                  setAuthError(null);
                }}
                placeholder={t.hotelAuthPasswordPlaceholder}
                className="min-w-0 flex-1 bg-transparent px-3.5 py-2.5 text-sm leading-normal text-[#2C2C2C] placeholder:text-[#685F58]/75 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? t.passwordHideBtn : t.passwordShowBtn}
                className="inline-flex shrink-0 items-center justify-center gap-1 border-s border-[#2C2C2C]/10 bg-[#FAF7F2]/60 px-3.5 text-xs font-semibold text-[#685F58] transition-colors hover:bg-[#F4EFEA] hover:text-[#2C2C2C] whitespace-nowrap"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{showPassword ? t.passwordHideBtn : t.passwordShowBtn}</span>
              </button>
            </div>
          </div>

          {authMode === 'register' && (
            <div>
              <label
                htmlFor="hotel-auth-confirm-password"
                className="mb-1.5 block text-sm font-semibold text-[#2C2C2C]"
              >
                {t.hotelAuthConfirmPasswordLabel}
                <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
              </label>
              <input
                id="hotel-auth-confirm-password"
                type={showPassword ? 'text' : 'password'}
                dir="auto"
                autoComplete="new-password"
                value={authConfirmPassword}
                onChange={(e) => {
                  setAuthConfirmPassword(e.target.value);
                  setAuthError(null);
                }}
                placeholder={t.hotelAuthConfirmPasswordPlaceholder}
                className="min-h-[48px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2.5 text-sm leading-normal text-[#2C2C2C] placeholder:text-[#685F58]/75 focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
              />
            </div>
          )}

          {authError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3.5 py-2.5 text-xs font-medium text-[#9E3B33] sm:text-sm"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{authError}</span>
            </div>
          )}

          {resetSent && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-[#2E6B47]/30 bg-[#2E6B47]/10 px-3.5 py-2.5 text-xs font-medium text-[#2E6B47] sm:text-sm"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.hotelAuthResetSent}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={signingIn}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2C2C2C] px-5 py-3 text-sm font-bold text-[#FAF7F2] transition-all hover:bg-[#2C2C2C]/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C58B6D] disabled:opacity-60"
          >
            {signingIn ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#E8A588]" aria-hidden="true" />
            ) : authMode === 'register' ? (
              <UserPlus className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
            ) : (
              <LogIn className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
            )}
            <span>
              {signingIn
                ? authMode === 'register'
                  ? t.hotelAuthCreatingAccount
                  : t.hotelAuthSigningIn
                : authMode === 'register'
                  ? t.hotelAuthCreateAccountButton
                  : t.hotelSignInButton}
            </span>
          </button>

          {authMode === 'signin' && (
            <div className="text-center">
              <button
                type="button"
                disabled={sendingReset}
                onClick={handleForgotPassword}
                className="inline-flex min-h-[36px] items-center justify-center rounded-lg px-3 text-xs font-semibold text-[#8C5338] hover:underline disabled:opacity-50"
              >
                {sendingReset ? '...' : t.hotelAuthForgotPassword}
              </button>
            </div>
          )}
        </form>
      </section>
    );
  }

  const isAwaitingDemoProvision = Boolean(
    user &&
      user.email?.toLowerCase() === DEMO_HOTEL_EMAIL &&
      !hotels.some((h) => h.id === DEMO_HOTEL_ID) &&
      !demoProvisionFailed
  );

  if (loadingHotels || provisioningDemo || isAwaitingDemoProvision) {
    return (
      <div
        role="status"
        className="mx-auto flex max-w-md flex-col items-center justify-center gap-3 rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-8 text-center shadow-[var(--shadow-card)]"
      >
        <span
          aria-hidden="true"
          className="h-7 w-7 animate-spin rounded-full border-2 border-[#C58B6D]/35 border-t-[#8C5338]"
        />
        <p className="m-0 text-sm font-medium text-[#685F58]">
          {provisioningDemo || isAwaitingDemoProvision
            ? t.hotelAuthDemoPreparing
            : t.loadingHotelsData}
        </p>
      </div>
    );
  }

  const renderRegistrationForm = (
    insideManagement: boolean,
    options?: { isModal?: boolean; onCancel?: () => void }
  ) => {
    const isModal = Boolean(options?.isModal);
    const showAdditionalCopy = hotels.length > 0;
    return (
      <section
        className={
          isModal
            ? 'w-full'
            : insideManagement
              ? 'mx-auto max-w-xl rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-5 sm:p-6'
              : 'mx-auto max-w-xl rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-8'
        }
      >
        <div className="mb-5 flex items-start justify-between gap-3 border-b border-[#2C2C2C]/10 pb-4">
          <div>
            <h2 className="text-xl font-bold text-[#2C2C2C] sm:text-2xl">
              {showAdditionalCopy ? t.hotelAddModalTitle : t.hotelRegTitle}
            </h2>
            <p className="mt-1 text-sm text-[#685F58]">
              {showAdditionalCopy ? t.hotelAddModalDesc : t.hotelRegDesc}
            </p>
          </div>

          {!insideManagement && !isModal && (
            <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowDeleteAccountModal(true)}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/8 px-3 py-2 text-xs font-semibold text-[#9E3B33] hover:bg-[#9E3B33]/15"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.deleteAccountTriggerButton}</span>
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-3 py-2 text-xs font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.adminSignOutButton}</span>
              </button>
            </div>
          )}

          {isModal && options?.onCancel && (
            <button
              type="button"
              onClick={options.onCancel}
              className="inline-flex min-h-[38px] shrink-0 items-center justify-center rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 text-xs font-semibold text-[#685F58] hover:text-[#2C2C2C]"
            >
              {t.ownerCancelDelete}
            </button>
          )}
        </div>

        <form onSubmit={handleRegisterSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="hotel-reg-name"
              className="mb-1.5 block text-sm font-semibold text-[#2C2C2C]"
            >
              {t.hotelNameLabel}
              <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
            </label>
            <input
              id="hotel-reg-name"
              type="text"
              value={regName}
              onChange={(e) => {
                setRegName(e.target.value);
                setRegError(null);
              }}
              placeholder={t.hotelNamePlaceholder}
              maxLength={150}
              className="min-h-[48px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
            />
          </div>

          <HotelRoomsRangeEditor
            rooms={regRooms}
            onChange={(nextRooms) => {
              setRegRooms(nextRooms);
              setRegError(null);
            }}
            t={t}
            lang={lang}
            idPrefix={isModal ? 'hotel-modal-reg' : 'hotel-reg'}
            disabled={regSubmitting}
          />

          <div>
            <label
              htmlFor="hotel-reg-phone"
              className="mb-1.5 block text-sm font-semibold text-[#2C2C2C]"
            >
              {t.hotelPhoneLabel}
              <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
            </label>
            <PhoneNumberInput
              id="hotel-reg-phone"
              value={regPhone}
              onChange={(nextVal) => {
                setRegPhone(nextVal);
                setRegError(null);
              }}
              placeholder={t.hotelPhonePlaceholder}
              phoneAriaLabel={t.hotelPhoneLabel}
              dialCodeLabel={t.fieldDialCodeLabel}
              editLabel={t.fieldDialCodeEdit}
              lockLabel={t.fieldDialCodeDone}
              maxLength={21}
            />
          </div>

          <div>
            <label
              htmlFor="hotel-reg-email"
              className="mb-1.5 block text-sm font-semibold text-[#2C2C2C]"
            >
              {t.hotelEmailLabel}
              <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
            </label>
            <input
              id="hotel-reg-email"
              type="email"
              dir="ltr"
              value={regEmail}
              onChange={(e) => {
                setRegEmail(e.target.value);
                setRegError(null);
              }}
              placeholder={t.hotelEmailPlaceholder}
              maxLength={200}
              className="ltr-field min-h-[48px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
            />
            <p className="mt-1.5 text-xs text-[#685F58]">
              {showAdditionalCopy ? t.hotelEmailSameAccountHint : t.hotelEmailUniqueHint}
            </p>
          </div>

          <div>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="hotel-reg-terms"
                className="block text-sm font-semibold text-[#2C2C2C]"
              >
                {t.hotelTermsInputLabel}
              </label>
              <button
                type="button"
                onClick={() => setRegTerms(defaultTermsTemplate)}
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#2C2C2C]/15 bg-[#F4EFEA] px-2.5 py-1 text-xs font-semibold text-[#8C5338] hover:bg-[#E8A588]/20"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>{t.hotelTermsResetDefault}</span>
              </button>
            </div>
            <textarea
              id="hotel-reg-terms"
              rows={4}
              value={regTerms}
              onChange={(e) => setRegTerms(e.target.value)}
              placeholder={t.hotelTermsPlaceholder}
              maxLength={HOTEL_TERMS_MAX_LENGTH}
              className="w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2.5 text-sm leading-relaxed text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
            />
          </div>

          {regError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3.5 py-2.5 text-xs font-medium text-[#9E3B33] sm:text-sm"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{regError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="submit"
              disabled={regSubmitting}
              className="inline-flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[#2C2C2C] px-6 py-3 text-sm font-bold text-[#FAF7F2] shadow-sm transition-all hover:bg-[#2C2C2C]/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C58B6D] disabled:opacity-55"
            >
              {regSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#E8A588]" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
              )}
              <span>{regSubmitting ? t.hotelSubmittingReg : t.hotelSubmitRegButton}</span>
            </button>

            {hotels.length > 0 && (
              <button
                type="button"
                onClick={
                  options?.onCancel
                    ? options.onCancel
                    : () => handleSelectPortalTab('info')
                }
                className="inline-flex min-h-[50px] items-center justify-center rounded-2xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-5 py-3 text-sm font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20"
              >
                {t.ownerCancelDelete}
              </button>
            )}
          </div>
        </form>
      </section>
    );
  };

  const handleAccountDeleted = () => {
    if (user?.uid) {
      cachedOwnerHotelsByUid.delete(user.uid);
    }
    setShowDeleteAccountModal(false);
    setHotels([]);
    setSelectedHotelId(null);
    setUnlockedManagement(null);
    setAccountDeletedNotice(true);
  };

  if (hotels.length === 0 || !activeHotel) {
    return (
      <>
        {renderRegistrationForm(false)}
        {showDeleteAccountModal && user && (
          <DeleteAccountModal
            t={t}
            user={user}
            onClose={() => setShowDeleteAccountModal(false)}
            onDeleted={handleAccountDeleted}
          />
        )}
      </>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Hotel Account & Switcher Bar */}
      <section className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-6 print:hidden">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#685F58]">
              <span>{t.hotelPortalTitle}</span>
              <span aria-hidden="true">·</span>
              <span
                className={`font-bold ${
                  hotelIsOperational
                    ? 'text-[#2E6B47]'
                    : activeHotel.status === 'pending'
                      ? 'text-[#8C5338]'
                      : 'text-[#9E3B33]'
                }`}
              >
                {activeHotel.status === 'pending'
                  ? t.statusPending
                  : activeHotel.status === 'suspended'
                    ? t.statusSuspended
                    : hotelIsExpired
                      ? t.statusExpired
                      : t.statusActive}
              </span>
              {activeHotel.expiresAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {t.hotelExpiryLabel}: {formatDate(activeHotel.expiresAt)}
                  </span>
                </>
              )}
            </div>

            <h2 className="mt-1 text-xl font-bold text-[#2C2C2C] sm:text-2xl">
              {activeHotel.name}
            </h2>

            <div className="mt-1.5 flex flex-wrap items-center gap-4 text-xs text-[#685F58] sm:text-sm">
              {activeHotel.receptionPhone && (
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5 text-[#8C5338]" aria-hidden="true" />
                  <span className="ltr-field tabular-nums font-medium text-[#2C2C2C]">
                    +{activeHotel.receptionPhone}
                  </span>
                </span>
              )}
              {activeHotel.email && (
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-[#8C5338]" aria-hidden="true" />
                  <span className="ltr-field font-medium text-[#2C2C2C]">
                    {activeHotel.email}
                  </span>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hotels.length > 1 && (
              <select
                value={activeHotel.id}
                onChange={(e) => setSelectedHotelId(e.target.value)}
                aria-label={t.hotelSwitchLabel}
                className="min-h-[44px] rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 text-sm font-semibold text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
              >
                {hotels.map((h) => {
                  const statusLabel =
                    h.status === 'pending'
                      ? t.statusPending
                      : h.status === 'suspended'
                        ? t.statusSuspended
                        : isHotelExpired(h)
                          ? t.statusExpired
                          : t.statusActive;
                  return (
                    <option key={h.id} value={h.id}>
                      {h.name} — {statusLabel}
                    </option>
                  );
                })}
              </select>
            )}

            <button
              type="button"
              onClick={handleOpenAddHotelModal}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#C58B6D]/45 bg-[#E8A588]/18 px-3.5 py-2 text-xs font-bold text-[#8C5338] whitespace-nowrap transition-colors hover:bg-[#E8A588]/30"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{t.hotelAddAnotherButton}</span>
            </button>

            <button
              type="button"
              aria-pressed={portalTab === 'management'}
              onMouseEnter={() => {
                void loadManagementGateModule();
                void loadManagementHubModule();
              }}
              onFocus={() => {
                void loadManagementGateModule();
                void loadManagementHubModule();
              }}
              onClick={() =>
                handleOpenManagement(
                  activeHotel.status === 'approved' || approvedHotels.length > 0
                    ? undefined
                    : 'register'
                )
              }
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                portalTab === 'management'
                  ? 'border-[#2C2C2C] bg-[#2C2C2C] text-[#FAF7F2]'
                  : 'border-[#2C2C2C]/15 bg-[#F4EFEA] text-[#2C2C2C] hover:bg-[#E8A588]/20'
              }`}
            >
              <Settings
                className={`h-4 w-4 ${
                  portalTab === 'management' ? 'text-[#E8A588]' : 'text-[#8C5338]'
                }`}
                aria-hidden="true"
              />
              <span>{t.hotelManagementButton}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowDeleteAccountModal(true)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/8 px-3.5 py-2 text-xs font-semibold text-[#9E3B33] hover:bg-[#9E3B33]/15 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.deleteAccountTriggerButton}</span>
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-3.5 py-2 text-xs font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.adminSignOutButton}</span>
            </button>
          </div>
        </div>

        <div className="mt-4 border-t border-[#2C2C2C]/10 pt-4">
          <HotelEfficiencyStatsBar
            stats={hotelEfficiencyStats}
            lang={lang}
            t={t}
            className="w-full"
          />
        </div>
      </section>

      {hotelAddedSuccessName && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#2E6B47]/35 bg-[#2E6B47]/10 px-4 py-3 text-xs font-semibold text-[#2E6B47] sm:text-sm print:hidden"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>{hotelAddedSuccessName}</strong> — {t.hotelAddSuccessNotice}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setHotelAddedSuccessName(null)}
            className="rounded-lg border border-[#2E6B47]/25 bg-[#FFFFFF] px-2.5 py-1 text-xs font-bold text-[#2E6B47] hover:bg-[#2E6B47]/10"
          >
            {t.attCloseBtn}
          </button>
        </div>
      )}

      {showAddHotelModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t.hotelAddModalTitle}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#2C2C2C]/55 p-4 backdrop-blur-xs print:hidden"
        >
          <div className="my-auto max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-[#2C2C2C]/15 bg-[#FAF7F2] p-5 shadow-xl sm:p-7">
            {renderRegistrationForm(false, {
              isModal: true,
              onCancel: () => {
                setRegError(null);
                setShowAddHotelModal(false);
              },
            })}
          </div>
        </div>
      )}

      {showDeleteAccountModal && user && (
        <DeleteAccountModal
          t={t}
          user={user}
          onClose={() => setShowDeleteAccountModal(false)}
          onDeleted={handleAccountDeleted}
        />
      )}

      {/* Regulatory Compliance Red Warning Banner */}
      <div
        role="note"
        className="flex items-start gap-2.5 rounded-2xl border border-[#C62828]/35 bg-[#FEECEC] px-4 py-3 text-xs leading-relaxed text-[#8E1B1B] shadow-xs sm:items-center sm:text-sm print:hidden"
      >
        <AlertTriangle
          className="mt-0.5 h-5 w-5 shrink-0 text-[#C62828] sm:mt-0"
          aria-hidden="true"
        />
        <p className="m-0 font-medium">
          <strong className="font-bold text-[#7A1212]">
            {t.hotelComplianceDisclaimerLabel}{' '}
          </strong>
          {t.hotelComplianceDisclaimerText}
        </p>
      </div>

      {/* Main Hotel Portal Top Tab Bar: Hotel Details vs Employee Check-In Attendance */}
      {activeHotel.status === 'approved' && (
        <nav
          aria-label={t.hotelPortalTitle}
          className="flex flex-wrap gap-2 rounded-2xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-1.5 shadow-[var(--shadow-card)] print:hidden"
        >
          <button
            type="button"
            aria-current={portalTab === 'info' ? 'page' : undefined}
            onClick={() => handleSelectPortalTab('info')}
            className={`inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-all sm:flex-none sm:px-6 ${
              portalTab === 'info'
                ? 'bg-[#2C2C2C] text-[#FAF7F2] shadow-sm'
                : 'text-[#685F58] hover:bg-[#E8A588]/15 hover:text-[#2C2C2C]'
            }`}
          >
            <Building2
              className={`h-4 w-4 ${portalTab === 'info' ? 'text-[#E8A588]' : 'text-[#8C5338]'}`}
              aria-hidden="true"
            />
            <span>{t.hotelPortalTabInfo}</span>
          </button>

          <button
            type="button"
            aria-current={portalTab === 'attendance' ? 'page' : undefined}
            onMouseEnter={() => void loadAttendancePortalModule()}
            onFocus={() => void loadAttendancePortalModule()}
            onClick={() => handleSelectPortalTab('attendance')}
            className={`inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-all sm:flex-none sm:px-6 ${
              portalTab === 'attendance'
                ? 'bg-[#2C2C2C] text-[#FAF7F2] shadow-sm'
                : 'text-[#685F58] hover:bg-[#E8A588]/15 hover:text-[#2C2C2C]'
            }`}
          >
            <Users
              className={`h-4 w-4 ${
                portalTab === 'attendance' ? 'text-[#E8A588]' : 'text-[#8C5338]'
              }`}
              aria-hidden="true"
            />
            <span>{t.hotelPortalTabAttendance}</span>
          </button>

          <button
            type="button"
            aria-current={portalTab === 'report' ? 'page' : undefined}
            onMouseEnter={() => void loadShiftReportPortalModule()}
            onFocus={() => void loadShiftReportPortalModule()}
            onClick={() => handleSelectPortalTab('report')}
            className={`inline-flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-all sm:flex-none sm:px-6 ${
              portalTab === 'report'
                ? 'bg-[#2C2C2C] text-[#FAF7F2] shadow-sm'
                : 'text-[#685F58] hover:bg-[#E8A588]/15 hover:text-[#2C2C2C]'
            }`}
          >
            <ClipboardCheck
              className={`h-4 w-4 ${
                portalTab === 'report' ? 'text-[#E8A588]' : 'text-[#8C5338]'
              }`}
              aria-hidden="true"
            />
            <span>{t.hotelPortalTabReport}</span>
          </button>
        </nav>
      )}

      {/* Pending / Suspended / Expired States (shown outside Management Hub) */}
      {portalTab !== 'management' && activeHotel.status === 'pending' && (
        <section className="mx-auto max-w-2xl rounded-3xl border border-[#C58B6D]/40 bg-[#FAF7F2] p-6 text-center shadow-[var(--shadow-card)] sm:p-8">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E8A588]/25 text-[#8C5338]">
            <Clock className="h-7 w-7" aria-hidden="true" />
          </div>
          <h3 className="text-lg font-bold text-[#2C2C2C] sm:text-xl">
            {t.hotelPendingTitle}
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#685F58]">
            {t.hotelPendingDesc}
          </p>
        </section>
      )}

      {portalTab !== 'management' && activeHotel.status === 'suspended' && (
        <section className="mx-auto max-w-2xl rounded-3xl border border-[#9E3B33]/30 bg-[#FAF7F2] p-6 text-center shadow-[var(--shadow-card)] sm:p-8">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#9E3B33]/10 text-[#9E3B33]">
            <PauseCircle className="h-7 w-7" aria-hidden="true" />
          </div>
          <h3 className="text-lg font-bold text-[#2C2C2C] sm:text-xl">
            {t.hotelSuspendedTitle}
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#685F58]">
            {t.hotelSuspendedDesc}
          </p>
        </section>
      )}

      {portalTab !== 'management' && hotelIsExpired && (
        <section className="mx-auto max-w-2xl rounded-3xl border border-[#9E3B33]/30 bg-[#FAF7F2] p-6 text-center shadow-[var(--shadow-card)] sm:p-8">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#9E3B33]/10 text-[#9E3B33]">
            <AlertCircle className="h-7 w-7" aria-hidden="true" />
          </div>
          <h3 className="text-lg font-bold text-[#2C2C2C] sm:text-xl">
            {t.hotelExpiredTitle}
          </h3>
          <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[#685F58]">
            {t.hotelExpiredDesc}
          </p>
        </section>
      )}

      {/* Approved & Active Dedicated Hotel Page: Reception QR + Real-Time Guest Requests */}
      {activeHotel.status === 'approved' && portalTab === 'info' && (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12 print:hidden">
          {/* Left/Top Column: Dedicated Reception QR Code & Hotel Terms Editor */}
          {hotelIsOperational && (
            <div className="space-y-5 lg:sticky lg:top-20 lg:col-span-4">
              <section className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-6">
                <div className="flex items-center gap-2">
                  <QrCode className="h-5 w-5 text-[#8C5338]" aria-hidden="true" />
                  <h3 className="text-lg font-bold text-[#2C2C2C]">{t.hotelQrTitle}</h3>
                </div>

                <div className="my-5 flex justify-center rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-5">
                  <canvas ref={qrCanvasRef} className="max-w-full" />
                </div>

                <div className="mb-4 rounded-xl border border-[#2C2C2C]/10 bg-[#F4EFEA]/80 px-3 py-2 text-xs">
                  <span className="ltr-field block break-all font-mono text-[#2C2C2C]">
                    {guestCheckinUrl}
                  </span>
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={handleDownloadPoster}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2C2C2C] px-4 py-2.5 text-sm font-bold text-[#FAF7F2] transition-all hover:bg-[#2C2C2C]/90"
                  >
                    <Download className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
                    <span>{t.hotelQrDownload}</span>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleCopyQrLink}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-3 py-2 text-xs font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#2E6B47]" aria-hidden="true" />
                          <span>{t.hotelQrCopied}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t.hotelQrCopyLink}</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onPreviewGuestPage(activeHotel.id)}
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2] px-3 py-2 text-xs font-semibold text-[#8C5338] hover:bg-[#E8A588]/20"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.hotelQrPreviewGuest}</span>
                    </button>
                  </div>
                </div>
              </section>

              {/* Editable Hotel Rooms Card */}
              <section className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-5 w-5 text-[#8C5338]" aria-hidden="true" />
                    <h3 className="text-lg font-bold text-[#2C2C2C]">
                      {t.hotelRoomsSectionTitle}
                    </h3>
                  </div>
                  {!areRoomListsEqual(roomsDraft, activeHotel.rooms ?? []) && (
                    <span className="rounded-lg border border-[#C58B6D]/40 bg-[#E8A588]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#8C5338]">
                      {t.hotelRoomsUnsavedHint}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#685F58] sm:text-sm">
                  {t.hotelRoomsSectionDesc}
                </p>

                <form onSubmit={handleSaveRooms} className="mt-4 space-y-3">
                  <HotelRoomsRangeEditor
                    rooms={roomsDraft}
                    onChange={(nextRooms) => {
                      setRoomsDraft(nextRooms);
                      setRoomsSavedMsg(false);
                    }}
                    t={t}
                    lang={lang}
                    idPrefix={`hotel-settings-${activeHotel.id}`}
                    disabled={savingRooms}
                    hideTitle
                  />

                  {roomsSavedMsg && (
                    <div
                      role="status"
                      className="flex items-center gap-2 rounded-xl border border-[#2E6B47]/30 bg-[#2E6B47]/10 px-3 py-2 text-xs font-semibold text-[#2E6B47]"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t.hotelRoomsSavedSuccess}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={
                      savingRooms ||
                      areRoomListsEqual(roomsDraft, activeHotel.rooms ?? [])
                    }
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2C2C2C] px-4 py-2.5 text-sm font-bold text-[#FAF7F2] transition-all hover:bg-[#2C2C2C]/90 disabled:opacity-50"
                  >
                    {savingRooms ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#E8A588]" aria-hidden="true" />
                    ) : (
                      <Save className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
                    )}
                    <span>
                      {savingRooms ? t.hotelRoomsSavingButton : t.hotelRoomsSaveButton}
                    </span>
                  </button>
                </form>
              </section>

              {/* Editable Hotel Terms & Policies Card */}
              <section className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileText className="h-5 w-5 text-[#8C5338]" aria-hidden="true" />
                    <h3 className="text-lg font-bold text-[#2C2C2C]">
                      {t.hotelTermsSectionTitle}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTermsDraft(defaultTermsTemplate);
                      setTermsSavedMsg(false);
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-2.5 py-1 text-xs font-semibold text-[#8C5338] hover:bg-[#E8A588]/20"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.hotelTermsResetDefault}</span>
                  </button>
                </div>

                <form onSubmit={handleSaveTerms} className="mt-4 space-y-3">
                  <label htmlFor="hotel-terms-editor" className="sr-only">
                    {t.hotelTermsInputLabel}
                  </label>
                  <textarea
                    id="hotel-terms-editor"
                    rows={6}
                    value={termsDraft}
                    onChange={(e) => {
                      setTermsDraft(e.target.value);
                      setTermsSavedMsg(false);
                    }}
                    placeholder={t.hotelTermsPlaceholder}
                    maxLength={HOTEL_TERMS_MAX_LENGTH}
                    className="w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2.5 text-sm leading-relaxed text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                  />

                  {termsSavedMsg && (
                    <div
                      role="status"
                      className="flex items-center gap-2 rounded-xl border border-[#2E6B47]/30 bg-[#2E6B47]/10 px-3 py-2 text-xs font-semibold text-[#2E6B47]"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t.hotelTermsSavedSuccess}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingTerms}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2C2C2C] px-4 py-2.5 text-sm font-bold text-[#FAF7F2] transition-all hover:bg-[#2C2C2C]/90 disabled:opacity-60"
                  >
                    {savingTerms ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#E8A588]" aria-hidden="true" />
                    ) : (
                      <Save className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
                    )}
                    <span>
                      {savingTerms ? t.hotelTermsSavingButton : t.hotelTermsSaveButton}
                    </span>
                  </button>
                </form>
              </section>

              {/* Editable Hotel Default Welcome Message Card */}
              <section className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MessageSquareText className="h-5 w-5 text-[#8C5338]" aria-hidden="true" />
                    <h3 className="text-lg font-bold text-[#2C2C2C]">
                      {t.hotelWelcomeTemplateTitle}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setWelcomeTemplateDraft(defaultWelcomeTemplate);
                      setWelcomeTemplateSavedMsg(false);
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-2.5 py-1 text-xs font-semibold text-[#8C5338] hover:bg-[#E8A588]/20"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.hotelWelcomeTemplateResetDefault}</span>
                  </button>
                </div>

                <form onSubmit={handleSaveWelcomeTemplate} className="mt-4 space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-[#685F58]">
                      {t.hotelWelcomePlaceholdersLabel}
                    </span>
                    {[
                      {
                        label: t.hotelWelcomePlaceholderHotel,
                        token: lang === 'ar' ? '{الفندق}' : '{hotel}',
                      },
                      {
                        label: t.hotelWelcomePlaceholderGuest,
                        token: lang === 'ar' ? '{النزيل}' : '{guest}',
                      },
                      {
                        label: t.hotelWelcomePlaceholderRoom,
                        token: lang === 'ar' ? '{الغرفة}' : '{room}',
                      },
                    ].map((chip) => (
                      <button
                        key={chip.token}
                        type="button"
                        onClick={() => handleInsertPlaceholder(chip.token)}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#C58B6D]/35 bg-[#FFFFFF] px-2.5 py-1 text-xs font-semibold text-[#8C5338] hover:bg-[#E8A588]/15"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                        <span>{chip.label}</span>
                      </button>
                    ))}
                  </div>

                  <label htmlFor="hotel-welcome-template-editor" className="sr-only">
                    {t.hotelWelcomeTemplateInputLabel}
                  </label>
                  <textarea
                    ref={welcomeTemplateInputRef}
                    id="hotel-welcome-template-editor"
                    rows={4}
                    value={welcomeTemplateDraft}
                    onChange={(e) => {
                      setWelcomeTemplateDraft(e.target.value);
                      setWelcomeTemplateSavedMsg(false);
                    }}
                    placeholder={t.hotelWelcomeTemplatePlaceholder}
                    maxLength={WELCOME_MESSAGE_MAX_LENGTH}
                    className="w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2.5 text-sm leading-relaxed text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                  />
                  <div className="flex justify-end text-[11px] font-medium tabular-nums text-[#685F58]">
                    {welcomeTemplateDraft.length}/{WELCOME_MESSAGE_MAX_LENGTH}
                  </div>

                  {welcomeTemplateSavedMsg && (
                    <div
                      role="status"
                      className="flex items-center gap-2 rounded-xl border border-[#2E6B47]/30 bg-[#2E6B47]/10 px-3 py-2 text-xs font-semibold text-[#2E6B47]"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t.hotelWelcomeTemplateSavedSuccess}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={savingWelcomeTemplate}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2C2C2C] px-4 py-2.5 text-sm font-bold text-[#FAF7F2] transition-all hover:bg-[#2C2C2C]/90 disabled:opacity-60"
                  >
                    {savingWelcomeTemplate ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#E8A588]" aria-hidden="true" />
                    ) : (
                      <Save className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
                    )}
                    <span>
                      {savingWelcomeTemplate
                        ? t.hotelWelcomeTemplateSavingButton
                        : t.hotelWelcomeTemplateSaveButton}
                    </span>
                  </button>
                </form>
              </section>

              {/* Editable Hotel Default Event / Trend Badge Image Card */}
              <section className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-6">
                <h3 className="text-lg font-bold text-[#2C2C2C]">
                  {t.hotelBadgeSectionTitle}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#685F58] sm:text-sm">
                  {t.hotelBadgeSectionDesc}
                </p>

                <div className="mt-4 space-y-3.5">
                  {/* Live balanced preview: Hospitality Stamp at top-left, event image centered */}
                  <div
                    dir="ltr"
                    className="relative flex min-h-[124px] flex-col items-center justify-center rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] px-4 pb-4 pt-9"
                  >
                    <div className="pointer-events-none absolute left-2.5 top-2.5 flex h-12 w-12 -rotate-12 flex-col items-center justify-center rounded-full border border-dashed border-[#8C5338] bg-[#FAF7F2] px-0.5 text-center text-[#8C5338]">
                      <span className="text-[6.5px] font-bold leading-tight">
                        {t.hospitalityStampLabel}
                      </span>
                      <span className="my-0.5 block h-px w-7 bg-[#8C5338]/40" aria-hidden="true" />
                      <span className="max-w-[38px] truncate text-[6.5px] font-semibold">
                        {activeHotel.name}
                      </span>
                    </div>

                    {hotelBadgeDraft ? (
                      <div
                        className={`shrink-0 overflow-hidden border-2 border-[#C58B6D] bg-[#FFFFFF] shadow-xs ${
                          hotelBadgeShapeDraft === 'circle'
                            ? 'h-20 w-20 rounded-full'
                            : hotelBadgeShapeDraft === 'rectangle'
                              ? 'h-20 w-36 rounded-2xl'
                              : 'h-20 w-20 rounded-2xl'
                        }`}
                      >
                        <img
                          src={hotelBadgeDraft}
                          alt={t.hotelBadgePreviewAlt}
                          className="h-full w-full object-cover"
                        />
                      </div>
                    ) : (
                      <div
                        className={`flex shrink-0 items-center justify-center border border-dashed border-[#C58B6D]/60 bg-[#F4EFEA]/70 text-[10px] font-semibold text-[#685F58] ${
                          hotelBadgeShapeDraft === 'circle'
                            ? 'h-20 w-20 rounded-full'
                            : hotelBadgeShapeDraft === 'rectangle'
                              ? 'h-20 w-36 rounded-2xl'
                              : 'h-20 w-20 rounded-2xl'
                        }`}
                      >
                        {t.hotelBadgeUploadButton}
                      </div>
                    )}
                  </div>

                  {/* Frame Shape Selector (Circle / Rounded Square / Rounded Rectangle) */}
                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-[#685F58]">
                      {t.hotelBadgeShapeLabel}
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { key: 'circle', label: t.hotelBadgeShapeCircle },
                          { key: 'square', label: t.hotelBadgeShapeSquare },
                          { key: 'rectangle', label: t.hotelBadgeShapeRectangle },
                        ] as const
                      ).map((opt) => {
                        const active = hotelBadgeShapeDraft === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => {
                              setHotelBadgeShapeDraft(opt.key);
                              setHotelBadgeSavedMsg(false);
                            }}
                            className={`flex min-h-[42px] flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-bold transition-colors ${
                              active
                                ? 'border-[#8C5338] bg-[#E8A588]/20 text-[#8C5338]'
                                : 'border-[#2C2C2C]/15 bg-[#FFFFFF] text-[#685F58] hover:bg-[#F4EFEA]'
                            }`}
                          >
                            <svg
                              viewBox="0 0 28 18"
                              className="h-4 w-6"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              aria-hidden="true"
                            >
                              {opt.key === 'circle' ? (
                                <circle cx="14" cy="9" r="7" />
                              ) : opt.key === 'square' ? (
                                <rect x="7" y="2" width="14" height="14" rx="3.5" />
                              ) : (
                                <rect x="2" y="3" width="24" height="12" rx="3.5" />
                              )}
                            </svg>
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Upload / Change / Remove Controls */}
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex min-h-[42px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 py-2 text-xs font-bold text-[#2C2C2C] transition-colors hover:bg-[#E8A588]/15">
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        disabled={processingHotelBadge}
                        onChange={(e) => void handleHotelBadgeFileChange(e)}
                        className="sr-only"
                      />
                      <span>
                        {processingHotelBadge
                          ? t.hotelBadgeProcessing
                          : hotelBadgeDraft
                            ? t.hotelBadgeChangeButton
                            : t.hotelBadgeUploadButton}
                      </span>
                    </label>

                    {hotelBadgeDraft && (
                      <button
                        type="button"
                        onClick={() => {
                          setHotelBadgeDraft(null);
                          setHotelBadgeSavedMsg(false);
                        }}
                        className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3 py-2 text-xs font-bold text-[#9E3B33] hover:bg-[#9E3B33]/15"
                      >
                        {t.hotelBadgeRemoveButton}
                      </button>
                    )}
                  </div>

                  {hotelBadgeSavedMsg && (
                    <div
                      role="status"
                      className="flex items-center gap-2 rounded-xl border border-[#2E6B47]/30 bg-[#2E6B47]/10 px-3 py-2 text-xs font-semibold text-[#2E6B47]"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t.hotelBadgeSavedSuccess}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={savingHotelBadge || processingHotelBadge}
                    onClick={() => void handleSaveHotelBadge()}
                    className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2C2C2C] px-4 py-2.5 text-sm font-bold text-[#FAF7F2] transition-all hover:bg-[#2C2C2C]/90 disabled:opacity-60"
                  >
                    <span>
                      {savingHotelBadge ? t.hotelBadgeSavingButton : t.hotelBadgeSaveButton}
                    </span>
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* Right/Main Column: Incoming Guest Check-Ins */}
          <div className={hotelIsOperational ? 'space-y-4 lg:col-span-8' : 'space-y-4 lg:col-span-12'}>
            <section className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-lg font-bold text-[#2C2C2C] sm:text-xl">
                    {t.hotelRequestsTitle}
                  </h3>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await unlockAudioContext();
                      setSoundEnabled((prev) => !prev);
                    }}
                    aria-pressed={soundEnabled}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold whitespace-nowrap ${
                      soundEnabled
                        ? 'border-[#2E6B47]/35 bg-[#2E6B47]/10 text-[#2E6B47]'
                        : 'border-[#2C2C2C]/15 bg-[#F4EFEA] text-[#685F58]'
                    }`}
                  >
                    {soundEnabled ? (
                      <Bell className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <BellOff className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>{soundEnabled ? t.hotelSoundOn : t.hotelSoundOff}</span>
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await unlockAudioContext();
                      await playReceptionChime();
                    }}
                    title={lang === 'ar' ? 'تجربة صوت التنبيه' : 'Test alert sound'}
                    aria-label={lang === 'ar' ? 'تجربة صوت التنبيه' : 'Test alert sound'}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] text-[#8C5338] hover:bg-[#E8A588]/20"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="20"
                      height="20"
                      className="h-5 w-5 shrink-0"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                    </svg>
                  </button>
                </div>
              </div>

              <div className="mt-4 flex flex-col gap-3 border-t border-[#2C2C2C]/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="inline-flex flex-wrap rounded-xl bg-[#F4EFEA] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('pending');
                      setActionError(null);
                    }}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold whitespace-nowrap ${
                      activeTab === 'pending'
                        ? 'bg-[#FFFFFF] text-[#2C2C2C] shadow-sm'
                        : 'text-[#685F58] hover:text-[#2C2C2C]'
                    }`}
                  >
                    <span>{t.hotelTabPending}</span>
                    <span className="tabular-nums font-mono text-[#8C5338]">
                      ({pendingCount})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('approved');
                      setActionError(null);
                    }}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold whitespace-nowrap ${
                      activeTab === 'approved'
                        ? 'bg-[#FFFFFF] text-[#2C2C2C] shadow-sm'
                        : 'text-[#685F58] hover:text-[#2C2C2C]'
                    }`}
                  >
                    <span>{t.hotelTabApproved}</span>
                    <span className="tabular-nums font-mono text-[#2E6B47]">
                      ({approvedCount})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('cancelled');
                      setActionError(null);
                    }}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold whitespace-nowrap ${
                      activeTab === 'cancelled'
                        ? 'bg-[#FFFFFF] text-[#2C2C2C] shadow-sm'
                        : 'text-[#685F58] hover:text-[#2C2C2C]'
                    }`}
                  >
                    <span>{t.hotelTabCancelled}</span>
                    <span className="tabular-nums font-mono text-[#9E3B33]">
                      ({cancelledCount})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('all');
                      setActionError(null);
                    }}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold whitespace-nowrap ${
                      activeTab === 'all'
                        ? 'bg-[#FFFFFF] text-[#2C2C2C] shadow-sm'
                        : 'text-[#685F58] hover:text-[#2C2C2C]'
                    }`}
                  >
                    <span>{t.hotelTabAll}</span>
                    <span className="tabular-nums font-mono">({sessions.length})</span>
                  </button>
                </div>

                <div className="relative sm:w-64">
                  <Search
                    className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#685F58]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t.hotelSearchGuestsPlaceholder}
                    className="min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] pe-3 ps-9 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                  />
                </div>
              </div>
            </section>

            {actionError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 p-4 text-sm text-[#9E3B33]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p className="m-0 font-medium">{actionError}</p>
              </div>
            )}

            {filteredSessions.length === 0 ? (
              <div className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-10 text-center shadow-[var(--shadow-card)]">
                <CheckCircle2
                  className="mx-auto h-10 w-10 text-[#685F58]/50"
                  aria-hidden="true"
                />
                <p className="mt-3 text-sm font-medium text-[#685F58]">
                  {t.hotelEmptyRequests}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {filteredSessions.map((session) => {
                  const pd = session.passportData;
                  const isPending = session.status === 'pending';
                  const docTypeLabel = t.docTypes[pd.documentType] ?? pd.documentType;
                  const purposeLabel = pd.purposeOfVisit
                    ? pd.purposeOfVisit === 'other' && pd.otherPurposeDetail
                      ? `${t.purposes.other}: ${pd.otherPurposeDetail}`
                      : t.purposes[pd.purposeOfVisit] ?? pd.purposeOfVisit
                    : '—';
                  const bookingLabel = pd.bookingSource
                    ? t.bookingSources[pd.bookingSource] ?? pd.bookingSource
                    : '—';
                  const accompanying = (pd.familyMembers ?? []).filter(
                    (m) =>
                      m.id !== pd.primaryMemberId &&
                      (pd.accompanyingMemberIds ?? []).includes(m.id)
                  );
                  const roomVal = roomInputs[session.id] ?? '';
                  const priceRaw = priceInputs[session.id] ?? '';
                  const discountedRaw = discountedPriceInputs[session.id] ?? '';
                  const parsedRoomPrice = parseValidPrice(priceRaw);
                  const parsedDiscountedPrice = parseValidPrice(discountedRaw);
                  const hasAppliedLoyalty =
                    isBookingEligibleForLoyalty(pd.bookingSource) &&
                    Boolean(session.appliedLoyaltyCode) &&
                    typeof session.appliedLoyaltyReferencePrice === 'number' &&
                    session.appliedLoyaltyReferencePrice > 0;
                  const appliedLoyaltyRefPrice = hasAppliedLoyalty
                    ? session.appliedLoyaltyReferencePrice ?? null
                    : null;
                  const appliedLoyaltyUseNum =
                    hasAppliedLoyalty &&
                    typeof session.appliedLoyaltyUseNumber === 'number' &&
                    session.appliedLoyaltyUseNumber >= 1
                      ? session.appliedLoyaltyUseNumber
                      : 1;
                  const lockedLoyaltyPricing =
                    appliedLoyaltyRefPrice !== null
                      ? calculateLoyaltyStepPricing(
                          appliedLoyaltyRefPrice,
                          appliedLoyaltyUseNum
                        )
                      : null;
                  const isLoyaltyPriceLocked = lockedLoyaltyPricing !== null;
                  const displayedPriceRaw = lockedLoyaltyPricing
                    ? String(lockedLoyaltyPricing.originalPrice)
                    : priceRaw;
                  const displayedDiscountedRaw = lockedLoyaltyPricing
                    ? String(lockedLoyaltyPricing.discountedPrice)
                    : discountedRaw;
                  const autoDiscountPercent = lockedLoyaltyPricing
                    ? lockedLoyaltyPricing.discountPercent
                    : parsedRoomPrice !== null && parsedDiscountedPrice !== null
                      ? calculateDiscountPercent(parsedRoomPrice, parsedDiscountedPrice)
                      : null;
                  const pricingValidationError = isLoyaltyPriceLocked
                    ? null
                    : parsedRoomPrice !== null && parsedRoomPrice <= 0
                      ? t.hotelPricingErrZeroOriginal
                      : parsedRoomPrice !== null &&
                          parsedDiscountedPrice !== null &&
                          parsedDiscountedPrice > parsedRoomPrice
                        ? t.hotelPricingErrExceeds
                        : null;
                  const welcomeVal =
                    welcomeInputs[session.id] ??
                    getDefaultWelcome(activeHotel.name, session.guestName, roomVal);
                  const breakfastChecked = Boolean(breakfastInputs[session.id]);
                  const isApproving = approvingId === session.id;
                  const isCancelling = cancellingId === session.id;
                  const isConfirmingCancel = confirmCancelId === session.id;
                  const approvedFinalPrice =
                    typeof session.discountedPrice === 'number'
                      ? session.discountedPrice
                      : typeof session.roomPrice === 'number'
                        ? session.roomPrice
                        : null;
                  const guestWhatsAppText =
                    session.status === 'approved'
                      ? [
                          session.welcomeMessage ?? '',
                          `${t.approvedRoomLabel}: ${session.roomNumber ?? ''}`,
                          ...(approvedFinalPrice !== null
                            ? [`${t.approvedPriceLabel}: ${formatCurrencyPrice(approvedFinalPrice, lang)}`]
                            : []),
                          ...(typeof session.breakfastIncluded === 'boolean'
                            ? [
                                `${t.approvedBreakfastLabel}: ${
                                  session.breakfastIncluded
                                    ? t.approvedBreakfastIncluded
                                    : t.approvedBreakfastNotIncluded
                                }`,
                              ]
                            : []),
                        ]
                          .filter(Boolean)
                          .join('\n')
                      : '';
                  const guestWhatsAppUrl =
                    session.status === 'approved' && pd.mobileNumber
                      ? buildWhatsAppUrl(guestWhatsAppText, pd.mobileNumber)
                      : '';

                  const resolvedNationality = resolveNationalityForDocumentType(
                    pd.documentType ?? 'unknown',
                    session.nationality
                  );

                  return (
                    <article
                      key={session.id}
                      className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-6"
                    >
                      <div className="flex flex-col gap-3 border-b border-[#2C2C2C]/10 pb-4 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <h4 className="text-lg font-bold text-[#2C2C2C]">
                            {session.guestName}
                          </h4>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#685F58] sm:text-sm">
                            <span>{resolvedNationality || '—'}</span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {t.hotelSubmittedAtLabel} {formatTime(session.createdAt)}
                            </span>
                          </div>
                        </div>

                        {isPending && hasAppliedLoyalty && (
                          <div className="inline-flex items-center gap-2 self-start rounded-xl border border-[#2E6B47]/35 bg-[#2E6B47]/10 px-3.5 py-2 text-xs font-bold text-[#2E6B47]">
                            <span>★ {t.hotelLoyaltyPendingBadge}</span>
                            <span className="ltr-field font-mono">{session.appliedLoyaltyCode}</span>
                          </div>
                        )}
                        {session.status === 'approved' && session.roomNumber && (
                          <div className="inline-flex items-center gap-2 self-start rounded-xl border border-[#2E6B47]/30 bg-[#2E6B47]/10 px-3.5 py-2 text-sm font-bold text-[#2E6B47]">
                            <KeyRound className="h-4 w-4" aria-hidden="true" />
                            <span>{t.hotelAssignedRoomBadge}</span>
                            <span className="ltr-field tabular-nums">{session.roomNumber}</span>
                          </div>
                        )}
                        {session.status === 'cancelled' && (
                          <div className="inline-flex items-center gap-1.5 self-start rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3.5 py-2 text-xs font-bold text-[#9E3B33]">
                            <XCircle className="h-4 w-4" aria-hidden="true" />
                            <span>{t.hotelStatusCancelledBadge}</span>
                          </div>
                        )}
                      </div>

                      {/* Guest Document Details */}
                      <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3 text-start text-sm sm:grid-cols-2 lg:grid-cols-3">
                        <div>
                          <dt className="text-xs font-medium text-[#685F58]">{t.hotelDocLabel}</dt>
                          <dd className="mt-0.5 font-semibold text-[#2C2C2C]">
                            {docTypeLabel} ·{' '}
                            <span className="ltr-field inline-block tabular-nums font-mono">
                              {pd.documentNumber || '—'}
                            </span>
                          </dd>
                        </div>

                        <div>
                          <dt className="text-xs font-medium text-[#685F58]">
                            {t.hotelNationalityLabel}
                          </dt>
                          <dd className="mt-0.5 font-semibold text-[#2C2C2C]">
                            {resolvedNationality || '—'}
                          </dd>
                        </div>

                        <div>
                          <dt className="text-xs font-medium text-[#685F58]">{t.hotelDobLabel}</dt>
                          <dd className="mt-0.5 font-semibold text-[#2C2C2C]">
                            <span className="ltr-field inline-block tabular-nums">
                              {pd.dateOfBirth || '—'}
                            </span>
                          </dd>
                        </div>

                        <div>
                          <dt className="text-xs font-medium text-[#685F58]">{t.hotelMobileLabel}</dt>
                          <dd className="mt-0.5 font-semibold text-[#2C2C2C]">
                            <span className="ltr-field inline-block tabular-nums">
                              {pd.mobileNumber || '—'}
                            </span>
                          </dd>
                        </div>

                        {pd.expiryDate && (
                          <div>
                            <dt className="text-xs font-medium text-[#685F58]">
                              {t.hotelExpiryDocLabel}
                            </dt>
                            <dd className="mt-0.5 font-semibold text-[#2C2C2C]">
                              <span className="ltr-field inline-block tabular-nums">
                                {pd.expiryDate}
                              </span>
                            </dd>
                          </div>
                        )}

                        {pd.versionNumber && (
                          <div>
                            <dt className="text-xs font-medium text-[#685F58]">
                              {t.hotelVersionLabel}
                            </dt>
                            <dd className="mt-0.5 font-semibold text-[#2C2C2C]">
                              <span className="ltr-field inline-block tabular-nums">
                                {pd.versionNumber}
                              </span>
                            </dd>
                          </div>
                        )}

                        {(pd.borderNumber || pd.borderNumberUnknown) && (
                          <div>
                            <dt className="text-xs font-medium text-[#685F58]">
                              {t.hotelBorderLabel}
                            </dt>
                            <dd className="mt-0.5 font-semibold text-[#2C2C2C]">
                              {pd.borderNumber ? (
                                <span className="ltr-field inline-block tabular-nums">
                                  {pd.borderNumber}
                                </span>
                              ) : (
                                t.statusIncompleteData
                              )}
                            </dd>
                          </div>
                        )}

                        <div>
                          <dt className="text-xs font-medium text-[#685F58]">{t.hotelPurposeLabel}</dt>
                          <dd className="mt-0.5 font-semibold text-[#2C2C2C]">{purposeLabel}</dd>
                        </div>

                        <div>
                          <dt className="text-xs font-medium text-[#685F58]">{t.hotelBookingLabel}</dt>
                          <dd className="mt-0.5 font-semibold text-[#2C2C2C]">
                            {bookingLabel}
                            {pd.bookingReference ? (
                              <span className="ltr-field inline-block tabular-nums ms-1.5 font-mono text-xs text-[#685F58]">
                                ({pd.bookingReference})
                              </span>
                            ) : null}
                          </dd>
                        </div>
                      </dl>

                      {accompanying.length > 0 && (
                        <div className="mt-4 border-t border-[#2C2C2C]/10 pt-3 text-xs sm:text-sm">
                          <span className="font-semibold text-[#685F58]">
                            {t.hotelCompanionsLabel}{' '}
                          </span>
                          <span className="font-medium text-[#2C2C2C]">
                            {accompanying
                              .map((m) =>
                                [m.fullName, m.relationship, m.documentNumber, m.dateOfBirth]
                                  .filter(Boolean)
                                  .join(' · ')
                              )
                              .join(' | ')}
                          </span>
                        </div>
                      )}

                      {Array.isArray(pd.companions) && pd.companions.length > 0 && (
                        <div className="mt-4 space-y-2.5 border-t border-[#2C2C2C]/10 pt-3">
                          <div className="text-xs font-bold text-[#685F58] sm:text-sm">
                            {t.companionsHotelSectionTitle} ({pd.companions.length})
                          </div>
                          <div className="space-y-2.5">
                            {pd.companions.map((comp, compIdx) => {
                              const compDocLabel =
                                t.docTypes[comp.documentType] ?? t.docTypes.unknown;
                              const compNationality = resolveNationalityForDocumentType(
                                comp.documentType,
                                comp.nationality
                              );
                              return (
                                <div
                                  key={comp.id || compIdx}
                                  className="rounded-2xl border border-[#2C2C2C]/10 bg-[#F4EFEA]/75 p-3.5"
                                >
                                  <div className="text-xs font-bold text-[#2C2C2C] sm:text-sm">
                                    {t.companionsItemTitlePrefix} {compIdx + 1}:{' '}
                                    {comp.fullName || '—'}
                                  </div>
                                  <dl className="mt-2.5 grid grid-cols-1 gap-x-6 gap-y-2.5 text-start text-xs sm:grid-cols-2 lg:grid-cols-3 sm:text-sm">
                                    <div>
                                      <dt className="text-xs font-medium text-[#685F58]">
                                        {t.hotelDocLabel}
                                      </dt>
                                      <dd className="mt-0.5 font-semibold text-[#2C2C2C]">
                                        {compDocLabel} ·{' '}
                                        <span className="ltr-field inline-block tabular-nums font-mono">
                                          {comp.documentNumber || '—'}
                                        </span>
                                      </dd>
                                    </div>

                                    <div>
                                      <dt className="text-xs font-medium text-[#685F58]">
                                        {t.hotelNationalityLabel}
                                      </dt>
                                      <dd className="mt-0.5 font-semibold text-[#2C2C2C]">
                                        {compNationality || '—'}
                                      </dd>
                                    </div>

                                    <div>
                                      <dt className="text-xs font-medium text-[#685F58]">
                                        {t.hotelDobLabel}
                                      </dt>
                                      <dd className="mt-0.5 font-semibold text-[#2C2C2C]">
                                        <span className="ltr-field inline-block tabular-nums">
                                          {comp.dateOfBirth || '—'}
                                        </span>
                                      </dd>
                                    </div>

                                    {comp.expiryDate && (
                                      <div>
                                        <dt className="text-xs font-medium text-[#685F58]">
                                          {t.hotelExpiryDocLabel}
                                        </dt>
                                        <dd className="mt-0.5 font-semibold text-[#2C2C2C]">
                                          <span className="ltr-field inline-block tabular-nums">
                                            {comp.expiryDate}
                                          </span>
                                        </dd>
                                      </div>
                                    )}

                                    {comp.versionNumber && (
                                      <div>
                                        <dt className="text-xs font-medium text-[#685F58]">
                                          {t.hotelVersionLabel}
                                        </dt>
                                        <dd className="mt-0.5 font-semibold text-[#2C2C2C]">
                                          <span className="ltr-field inline-block tabular-nums">
                                            {comp.versionNumber}
                                          </span>
                                        </dd>
                                      </div>
                                    )}

                                    {(comp.borderNumber || comp.borderNumberUnknown) && (
                                      <div>
                                        <dt className="text-xs font-medium text-[#685F58]">
                                          {t.hotelBorderLabel}
                                        </dt>
                                        <dd className="mt-0.5 font-semibold text-[#2C2C2C]">
                                          {comp.borderNumber ? (
                                            <span className="ltr-field inline-block tabular-nums">
                                              {comp.borderNumber}
                                            </span>
                                          ) : (
                                            t.statusIncompleteData
                                          )}
                                        </dd>
                                      </div>
                                    )}

                                    {comp.mobileNumber && (
                                      <div>
                                        <dt className="text-xs font-medium text-[#685F58]">
                                          {t.hotelMobileLabel}
                                        </dt>
                                        <dd className="mt-0.5 font-semibold text-[#2C2C2C]">
                                          <span className="ltr-field inline-block tabular-nums">
                                            {comp.mobileNumber}
                                          </span>
                                        </dd>
                                      </div>
                                    )}
                                  </dl>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Approval Form: Room Number + Mandatory Pricing Box + Welcome Message */}
                      {isPending ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleApproveGuest(session);
                          }}
                          className="mt-5 space-y-3 border-t border-[#2C2C2C]/10 pt-4"
                        >
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                            <div className="sm:col-span-4">
                              <label
                                htmlFor={`room-${session.id}`}
                                className="mb-1 block text-xs font-semibold text-[#2C2C2C]"
                              >
                                {t.hotelRoomInputLabel}
                                <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
                              </label>
                              {(activeHotel.rooms?.length ?? 0) > 0 ? (
                                <select
                                  id={`room-${session.id}`}
                                  required
                                  value={
                                    activeHotel.rooms!.includes(roomVal) ? roomVal : ''
                                  }
                                  onChange={(e) => {
                                    const nextRoom = e.target.value;
                                    setRoomInputs((prev) => ({
                                      ...prev,
                                      [session.id]: nextRoom,
                                    }));
                                  }}
                                  className="min-h-[48px] w-full rounded-xl border border-[#2C2C2C]/20 bg-[#FFFFFF] px-3.5 py-2 text-sm font-bold tabular-nums text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                                >
                                  <option value="" disabled>
                                    {t.hotelRoomSelectPlaceholder}
                                  </option>
                                  {activeHotel.rooms!.map((roomOption) => (
                                    <option key={roomOption} value={roomOption}>
                                      {roomOption}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <>
                                  <input
                                    id={`room-${session.id}`}
                                    type="text"
                                    dir="ltr"
                                    required
                                    value={roomVal}
                                    onChange={(e) => {
                                      const nextRoom = e.target.value;
                                      setRoomInputs((prev) => ({
                                        ...prev,
                                        [session.id]: nextRoom,
                                      }));
                                    }}
                                    placeholder={t.hotelRoomPlaceholder}
                                    maxLength={40}
                                    className="ltr-field tabular-nums min-h-[48px] w-full rounded-xl border border-[#2C2C2C]/20 bg-[#FFFFFF] px-3.5 py-2 text-sm font-bold text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                                  />
                                  <p className="mt-1 text-[11px] leading-snug text-[#685F58]">
                                    {t.hotelRoomConfigureHint}
                                  </p>
                                </>
                              )}
                            </div>

                            <div className="sm:col-span-8">
                              <div className="mb-1 flex items-center justify-between gap-2">
                                <label
                                  htmlFor={`welcome-${session.id}`}
                                  className="block text-xs font-semibold text-[#2C2C2C]"
                                >
                                  {t.hotelWelcomeLabel}
                                  <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
                                </label>
                                {welcomeInputs[session.id] !== undefined && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setWelcomeInputs((prev) => {
                                        const next = { ...prev };
                                        delete next[session.id];
                                        return next;
                                      })
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold text-[#8C5338] hover:bg-[#E8A588]/15"
                                  >
                                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                                    <span>{t.hotelWelcomeResetTemplate}</span>
                                  </button>
                                )}
                              </div>
                              <textarea
                                id={`welcome-${session.id}`}
                                rows={3}
                                required
                                value={welcomeVal}
                                onChange={(e) =>
                                  setWelcomeInputs((prev) => ({
                                    ...prev,
                                    [session.id]: e.target.value,
                                  }))
                                }
                                placeholder={t.hotelWelcomePlaceholder}
                                maxLength={WELCOME_MESSAGE_MAX_LENGTH}
                                className="min-h-[68px] w-full rounded-xl border border-[#2C2C2C]/20 bg-[#FFFFFF] px-3.5 py-2 text-sm leading-relaxed text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                              />
                              <div className="mt-1 flex justify-end text-[11px] font-medium tabular-nums text-[#685F58]">
                                {welcomeVal.length}/{WELCOME_MESSAGE_MAX_LENGTH}
                              </div>
                            </div>
                          </div>

                          {/* Mandatory Room Pricing Box (Placed under Room Number) */}
                          <div className="rounded-2xl border border-[#C58B6D]/35 bg-[#FFFFFF]/80 p-3.5 sm:p-4">
                            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2C2C2C]">
                                <Banknote className="h-4 w-4 text-[#8C5338]" aria-hidden="true" />
                                <span>{t.hotelPricingBoxTitle}</span>
                                <span className="text-[#8C5338]">{t.requiredMark}</span>
                              </span>
                              <span className="text-[11px] font-medium text-[#685F58]">
                                {t.hotelDiscountInternalNote}
                              </span>
                            </div>

                            {hasAppliedLoyalty && appliedLoyaltyRefPrice !== null && (
                              <div className="mb-3 rounded-xl border border-[#2E6B47]/35 bg-[#2E6B47]/8 p-3 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="m-0 font-bold text-[#2E6B47]">
                                    ★ {t.hotelLoyaltyPanelTitle}
                                  </p>
                                  <span className="rounded-md border border-[#2E6B47]/30 bg-[#FFFFFF] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#2E6B47]">
                                    {t.hotelLoyaltyUseNumberPrefix} {appliedLoyaltyUseNum} / {LOYALTY_MAX_USES}
                                  </span>
                                </div>
                                <div className="mt-2 grid grid-cols-1 gap-1.5 text-[#2C2C2C] sm:grid-cols-2 lg:grid-cols-4">
                                  <div>
                                    <span className="text-[#685F58]">{t.hotelLoyaltyCodeLabel}: </span>
                                    <span className="ltr-field font-mono font-bold text-[#2E6B47]">
                                      {session.appliedLoyaltyCode}
                                    </span>
                                  </div>
                                  {session.appliedLoyaltyIssuerName && (
                                    <div>
                                      <span className="text-[#685F58]">{t.hotelLoyaltyIssuerLabel}: </span>
                                      <span className="font-semibold">
                                        {session.appliedLoyaltyIssuerName}
                                      </span>
                                    </div>
                                  )}
                                  <div>
                                    <span className="text-[#685F58]">{t.hotelLoyaltyPrevPriceLabel}: </span>
                                    <span className="tabular-nums font-bold">
                                      {formatCurrencyPrice(appliedLoyaltyRefPrice, lang)}
                                    </span>
                                  </div>
                                  {lockedLoyaltyPricing && (
                                    <div>
                                      <span className="text-[#685F58]">{t.hotelLoyaltyMaxCapLabel}: </span>
                                      <span className="tabular-nums font-bold text-[#2E6B47]">
                                        {formatCurrencyPrice(
                                          lockedLoyaltyPricing.discountedPrice,
                                          lang
                                        )}
                                      </span>
                                    </div>
                                  )}
                                </div>
                                <p className="mt-1.5 mb-0 text-[11px] font-medium text-[#685F58]">
                                  {t.hotelLoyaltyAutoAppliedHint}
                                </p>
                              </div>
                            )}

                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                              <div>
                                <div className="mb-1 flex items-center justify-between gap-2">
                                  <label
                                    htmlFor={`room-price-${session.id}`}
                                    className="block text-xs font-semibold text-[#2C2C2C]"
                                  >
                                    {t.hotelRoomPriceLabel}
                                    {!isLoyaltyPriceLocked && (
                                      <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
                                    )}
                                  </label>
                                  {isLoyaltyPriceLocked && (
                                    <span className="rounded-md bg-[#2E6B47]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#2E6B47]">
                                      {t.hotelLoyaltyLockedBadge}
                                    </span>
                                  )}
                                </div>
                                <input
                                  id={`room-price-${session.id}`}
                                  type="text"
                                  dir="ltr"
                                  inputMode="decimal"
                                  required
                                  readOnly={isLoyaltyPriceLocked}
                                  disabled={isLoyaltyPriceLocked}
                                  value={displayedPriceRaw}
                                  onChange={(e) => {
                                    if (isLoyaltyPriceLocked) return;
                                    const sanitized = sanitizeDecimalPriceInput(e.target.value);
                                    setPriceInputs((prev) => ({
                                      ...prev,
                                      [session.id]: sanitized,
                                    }));
                                  }}
                                  placeholder={t.hotelRoomPricePlaceholder}
                                  className={`ltr-field tabular-nums min-h-[46px] w-full rounded-xl border px-3.5 py-2 text-sm font-bold focus:outline-none ${
                                    isLoyaltyPriceLocked
                                      ? 'cursor-not-allowed border-[#2E6B47]/35 bg-[#2E6B47]/8 text-[#2E6B47]'
                                      : 'border-[#2C2C2C]/20 bg-[#FAF7F2] text-[#2C2C2C] focus:ring-2 focus:ring-[#C58B6D]'
                                  }`}
                                />
                              </div>

                              <div>
                                <div className="mb-1 flex items-center justify-between gap-2">
                                  <label
                                    htmlFor={`discounted-price-${session.id}`}
                                    className="block text-xs font-semibold text-[#2C2C2C]"
                                  >
                                    {t.hotelDiscountedPriceLabel}
                                    {!isLoyaltyPriceLocked && (
                                      <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
                                    )}
                                  </label>
                                  {isLoyaltyPriceLocked && (
                                    <span className="rounded-md bg-[#2E6B47]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#2E6B47]">
                                      {t.hotelLoyaltyLockedBadge}
                                    </span>
                                  )}
                                </div>
                                <input
                                  id={`discounted-price-${session.id}`}
                                  type="text"
                                  dir="ltr"
                                  inputMode="decimal"
                                  required
                                  readOnly={isLoyaltyPriceLocked}
                                  disabled={isLoyaltyPriceLocked}
                                  value={displayedDiscountedRaw}
                                  onChange={(e) => {
                                    if (isLoyaltyPriceLocked) return;
                                    const sanitized = sanitizeDecimalPriceInput(e.target.value);
                                    setDiscountedPriceInputs((prev) => ({
                                      ...prev,
                                      [session.id]: sanitized,
                                    }));
                                  }}
                                  placeholder={t.hotelDiscountedPricePlaceholder}
                                  className={`ltr-field tabular-nums min-h-[46px] w-full rounded-xl border px-3.5 py-2 text-sm font-bold focus:outline-none ${
                                    isLoyaltyPriceLocked
                                      ? 'cursor-not-allowed border-[#2E6B47]/35 bg-[#2E6B47]/8 text-[#2E6B47]'
                                      : 'border-[#2C2C2C]/20 bg-[#FAF7F2] text-[#2C2C2C] focus:ring-2 focus:ring-[#C58B6D]'
                                  }`}
                                />
                              </div>

                              <div>
                                <div className="mb-1 flex items-center justify-between gap-2">
                                  <span className="block text-xs font-semibold text-[#685F58]">
                                    {t.hotelDiscountPercentLabel}
                                  </span>
                                  {isLoyaltyPriceLocked && (
                                    <span className="rounded-md bg-[#2E6B47]/12 px-1.5 py-0.5 text-[10px] font-bold text-[#2E6B47]">
                                      {t.hotelLoyaltyLockedBadge}
                                    </span>
                                  )}
                                </div>
                                <div
                                  className={`flex min-h-[46px] items-center justify-between rounded-xl border px-3.5 py-2 text-sm font-bold ${
                                    isLoyaltyPriceLocked
                                      ? 'border-[#2E6B47]/35 bg-[#2E6B47]/8 text-[#2E6B47]'
                                      : 'border-[#2C2C2C]/15 bg-[#F4EFEA] text-[#8C5338]'
                                  }`}
                                >
                                  <span className="ltr-field tabular-nums">
                                    {autoDiscountPercent !== null
                                      ? `${autoDiscountPercent}%`
                                      : '—'}
                                  </span>
                                  <Percent className="h-4 w-4 shrink-0 opacity-75" aria-hidden="true" />
                                </div>
                              </div>
                            </div>

                            {pricingValidationError && (
                              <div
                                role="alert"
                                className="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-[#9E3B33]"
                              >
                                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>{pricingValidationError}</span>
                              </div>
                            )}

                            {/* Breakfast Inclusion Checkbox (after entering room pricing) */}
                            <div className="mt-3 border-t border-[#2C2C2C]/10 pt-3">
                              <label
                                htmlFor={`breakfast-${session.id}`}
                                className={`flex min-h-[46px] cursor-pointer flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 transition-colors ${
                                  breakfastChecked
                                    ? 'border-[#2E6B47]/40 bg-[#2E6B47]/10'
                                    : 'border-[#2C2C2C]/15 bg-[#FAF7F2] hover:bg-[#F4EFEA]'
                                }`}
                              >
                                <span className="flex items-center gap-2.5">
                                  <input
                                    id={`breakfast-${session.id}`}
                                    type="checkbox"
                                    checked={breakfastChecked}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      setBreakfastInputs((prev) => ({
                                        ...prev,
                                        [session.id]: checked,
                                      }));
                                    }}
                                    className="h-4 w-4 shrink-0 cursor-pointer accent-[#2E6B47]"
                                  />
                                  <Coffee
                                    className={`h-4 w-4 shrink-0 ${
                                      breakfastChecked ? 'text-[#2E6B47]' : 'text-[#8C5338]'
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <span className="text-xs font-bold text-[#2C2C2C] sm:text-sm">
                                    {t.hotelBreakfastCheckboxLabel}
                                  </span>
                                </span>
                                <span className="text-[11px] font-medium text-[#685F58]">
                                  {t.hotelBreakfastCheckboxHint}
                                </span>
                              </label>
                            </div>

                            {/* Optional Reception Keepsake Occasion & Gift Dedication */}
                            <div className="mt-3 border-t border-[#2C2C2C]/10 pt-3">
                              <p className="mb-2 text-xs font-bold text-[#8C5338]">
                                {t.hotelKeepsakeSectionLabel}
                              </p>
                              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                <div>
                                  <label
                                    htmlFor={`occasion-${session.id}`}
                                    className="mb-1 block text-[11px] font-semibold text-[#685F58]"
                                  >
                                    {t.hotelKeepsakeOccasionLabel}
                                  </label>
                                  <select
                                    id={`occasion-${session.id}`}
                                    value={occasionInputs[session.id] ?? 'classic'}
                                    onChange={(e) => {
                                      const val = e.target.value as GuestCardOccasion;
                                      setOccasionInputs((prev) => ({
                                        ...prev,
                                        [session.id]: val,
                                      }));
                                    }}
                                    className="min-h-[42px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 py-2 text-xs font-semibold text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                                  >
                                    <option value="classic">{t.occasionClassicLabel}</option>
                                    <option value="family">{t.occasionFamilyLabel}</option>
                                    <option value="honeymoon">{t.occasionHoneymoonLabel}</option>
                                    <option value="business">{t.occasionBusinessLabel}</option>
                                    <option value="celebration">{t.occasionCelebrationLabel}</option>
                                  </select>
                                </div>

                                <div>
                                  <label
                                    htmlFor={`gift-note-${session.id}`}
                                    className="mb-1 block text-[11px] font-semibold text-[#685F58]"
                                  >
                                    {t.hotelKeepsakeGiftNoteLabel}
                                  </label>
                                  <input
                                    id={`gift-note-${session.id}`}
                                    type="text"
                                    value={giftNoteInputs[session.id] ?? ''}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setGiftNoteInputs((prev) => ({
                                        ...prev,
                                        [session.id]: val,
                                      }));
                                    }}
                                    placeholder={t.hotelKeepsakeGiftNotePlaceholder}
                                    maxLength={GIFT_NOTE_MAX_LENGTH}
                                    className="min-h-[42px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 py-2 text-xs text-[#2C2C2C] placeholder:text-[#685F58]/70 focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                                  />
                                </div>
                              </div>

                              {/* Optional Per-Guest Image Beside Hospitality Stamp */}
                              <div className="mt-2.5 rounded-xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[11px] font-semibold text-[#685F58]">
                                    {t.hotelBadgeGuestLabel}
                                  </span>
                                  {!sessionBadgeInputs[session.id] && activeHotel.cardBadgeImage && (
                                    <span className="text-[10px] font-semibold text-[#2E6B47]">
                                      {t.hotelBadgeUsingHotelDefault}
                                    </span>
                                  )}
                                </div>

                                <div className="mt-2 flex flex-wrap items-center gap-2.5">
                                  {(sessionBadgeInputs[session.id] || activeHotel.cardBadgeImage) && (
                                    <div
                                      className={`shrink-0 overflow-hidden border border-[#C58B6D]/60 bg-[#FFFFFF] ${
                                        (sessionBadgeInputs[session.id]
                                          ? (sessionBadgeShapeInputs[session.id] ?? 'square')
                                          : (activeHotel.cardBadgeShape ?? 'square')) === 'circle'
                                          ? 'h-12 w-12 rounded-full'
                                          : (sessionBadgeInputs[session.id]
                                                ? (sessionBadgeShapeInputs[session.id] ?? 'square')
                                                : (activeHotel.cardBadgeShape ?? 'square')) ===
                                              'rectangle'
                                            ? 'h-12 w-20 rounded-xl'
                                            : 'h-12 w-12 rounded-xl'
                                      }`}
                                    >
                                      <img
                                        src={
                                          sessionBadgeInputs[session.id] ||
                                          activeHotel.cardBadgeImage ||
                                          ''
                                        }
                                        alt={t.hotelBadgePreviewAlt}
                                        className="h-full w-full object-cover"
                                      />
                                    </div>
                                  )}

                                  <label className="inline-flex min-h-[36px] cursor-pointer items-center justify-center rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 py-1.5 text-xs font-bold text-[#2C2C2C] hover:bg-[#E8A588]/15">
                                    <input
                                      type="file"
                                      accept="image/png,image/jpeg,image/webp,image/gif"
                                      disabled={processingSessionBadgeId === session.id}
                                      onChange={(e) =>
                                        void handleSessionBadgeFileChange(session.id, e)
                                      }
                                      className="sr-only"
                                    />
                                    <span>
                                      {processingSessionBadgeId === session.id
                                        ? t.hotelBadgeProcessing
                                        : sessionBadgeInputs[session.id]
                                          ? t.hotelBadgeChangeButton
                                          : t.hotelBadgeUploadButton}
                                    </span>
                                  </label>

                                  {sessionBadgeInputs[session.id] && (
                                    <>
                                      <select
                                        aria-label={t.hotelBadgeShapeLabel}
                                        value={sessionBadgeShapeInputs[session.id] ?? 'square'}
                                        onChange={(e) => {
                                          const shape = e.target.value as CardBadgeShape;
                                          setSessionBadgeShapeInputs((prev) => ({
                                            ...prev,
                                            [session.id]: shape,
                                          }));
                                        }}
                                        className="min-h-[36px] rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-2.5 py-1 text-xs font-semibold text-[#2C2C2C]"
                                      >
                                        <option value="circle">{t.hotelBadgeShapeCircle}</option>
                                        <option value="square">{t.hotelBadgeShapeSquare}</option>
                                        <option value="rectangle">{t.hotelBadgeShapeRectangle}</option>
                                      </select>

                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSessionBadgeInputs((prev) => {
                                            const next = { ...prev };
                                            delete next[session.id];
                                            return next;
                                          });
                                        }}
                                        className="inline-flex min-h-[36px] items-center justify-center rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-2.5 py-1 text-xs font-bold text-[#9E3B33]"
                                      >
                                        {t.hotelBadgeRemoveButton}
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                            <div className="flex flex-wrap items-center gap-2">
                              {isConfirmingCancel ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={isCancelling || isApproving}
                                    onClick={() => void handleCancelGuestRequest(session.id)}
                                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#9E3B33] px-4 py-2 text-xs font-bold text-[#FAF7F2] transition-colors hover:bg-[#9E3B33]/90 disabled:opacity-50"
                                  >
                                    {isCancelling ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                    ) : (
                                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                    )}
                                    <span>
                                      {isCancelling ? t.hotelCancellingButton : t.hotelConfirmCancelButton}
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isCancelling}
                                    onClick={() => setConfirmCancelId(null)}
                                    className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-3.5 py-2 text-xs font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20 disabled:opacity-50"
                                  >
                                    {t.ownerCancelDelete}
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isApproving || isCancelling}
                                  onClick={() => setConfirmCancelId(session.id)}
                                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-4 py-2 text-xs font-bold text-[#9E3B33] transition-colors hover:bg-[#9E3B33]/15 disabled:opacity-45"
                                >
                                  <XCircle className="h-4 w-4" aria-hidden="true" />
                                  <span>{t.hotelCancelRequestButton}</span>
                                </button>
                              )}
                            </div>

                            <button
                              type="submit"
                              disabled={
                                !roomVal.trim() ||
                                !welcomeVal.trim() ||
                                autoDiscountPercent === null ||
                                isApproving ||
                                isCancelling
                              }
                              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#2C2C2C] px-5 py-2.5 text-sm font-bold text-[#FAF7F2] transition-all hover:bg-[#2C2C2C]/90 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
                            >
                              {isApproving ? (
                                <Loader2
                                  className="h-4 w-4 animate-spin text-[#E8A588]"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Send className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
                              )}
                              <span>
                                {isApproving
                                  ? t.hotelApprovingButton
                                  : t.hotelApproveSendButton}
                              </span>
                            </button>
                          </div>
                        </form>
                      ) : session.status === 'cancelled' ? (
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#2C2C2C]/10 pt-3 text-xs text-[#9E3B33]">
                          <span className="inline-flex items-center gap-1.5 font-semibold">
                            <XCircle className="h-4 w-4" aria-hidden="true" />
                            <span>
                              {t.hotelCancelledAtLabel}{' '}
                              <span className="tabular-nums">
                                {formatTime(session.cancelledAt ?? null)}
                              </span>
                            </span>
                          </span>
                        </div>
                      ) : (
                        <div className="mt-4 space-y-3 border-t border-[#2C2C2C]/10 pt-4">
                          {(typeof session.roomPrice === 'number' ||
                            typeof session.discountedPrice === 'number' ||
                            typeof session.breakfastIncluded === 'boolean') && (
                            <dl
                              className={`grid grid-cols-1 gap-2 rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-3 text-xs sm:text-sm ${
                                typeof session.breakfastIncluded === 'boolean'
                                  ? 'sm:grid-cols-2 lg:grid-cols-4'
                                  : 'sm:grid-cols-3'
                              }`}
                            >
                              {typeof session.roomPrice === 'number' && (
                                <div>
                                  <dt className="text-xs font-medium text-[#685F58]">
                                    {t.hotelRoomPriceLabel}
                                  </dt>
                                  <dd className="tabular-nums mt-0.5 font-bold text-[#2C2C2C]">
                                    {formatCurrencyPrice(session.roomPrice, lang)}
                                  </dd>
                                </div>
                              )}
                              {typeof session.discountedPrice === 'number' && (
                                <div>
                                  <dt className="text-xs font-medium text-[#685F58]">
                                    {t.hotelDiscountedPriceLabel}
                                  </dt>
                                  <dd className="tabular-nums mt-0.5 font-bold text-[#2E6B47]">
                                    {formatCurrencyPrice(session.discountedPrice, lang)}
                                  </dd>
                                </div>
                              )}
                              {typeof session.discountPercent === 'number' && (
                                <div>
                                  <dt className="text-xs font-medium text-[#685F58]">
                                    {t.hotelDiscountPercentLabel}
                                  </dt>
                                  <dd className="mt-0.5 font-bold text-[#8C5338]">
                                    <span className="ltr-field inline-block tabular-nums">
                                      {session.discountPercent}%
                                    </span>
                                  </dd>
                                </div>
                              )}
                              {typeof session.breakfastIncluded === 'boolean' && (
                                <div>
                                  <dt className="text-xs font-medium text-[#685F58]">
                                    {t.approvedBreakfastLabel}
                                  </dt>
                                  <dd
                                    className={`mt-0.5 inline-flex items-center gap-1.5 font-bold ${
                                      session.breakfastIncluded
                                        ? 'text-[#2E6B47]'
                                        : 'text-[#685F58]'
                                    }`}
                                  >
                                    <Coffee className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                    <span>
                                      {session.breakfastIncluded
                                        ? t.approvedBreakfastIncluded
                                        : t.approvedBreakfastNotIncluded}
                                    </span>
                                  </dd>
                                </div>
                              )}
                            </dl>
                          )}

                          {(session.issuedLoyaltyCode || session.appliedLoyaltyCode) && (() => {
                            const targetLoyaltyCode =
                              session.issuedLoyaltyCode || session.appliedLoyaltyCode || '';
                            const liveCard = targetLoyaltyCode
                              ? loyaltyCardsByCode[targetLoyaltyCode]
                              : undefined;
                            const cardMaxUses = liveCard?.maxUses ?? LOYALTY_MAX_USES;
                            const cardUsedCount = liveCard?.usedCount ?? 0;
                            const cardRemainingUses = Math.max(0, cardMaxUses - cardUsedCount);
                            const isCardExhausted = Boolean(
                              liveCard && cardUsedCount >= cardMaxUses
                            );
                            const isCardRevoked =
                              Boolean(session.loyaltyCardRevoked) ||
                              Boolean(liveCard && !liveCard.isActive && !isCardExhausted);
                            const canRevokeCard =
                              Boolean(targetLoyaltyCode) && !isCardRevoked && !isCardExhausted;
                            const revokeKey = `${session.id}::${targetLoyaltyCode}`;
                            const isConfirmingRevoke = confirmRevokeLoyaltyKey === revokeKey;
                            const isRevokingNow = revokingLoyaltyKey === revokeKey;

                            return (
                              <div
                                className={`flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border px-3.5 py-2.5 text-xs ${
                                  isCardRevoked
                                    ? 'border-[#9E3B33]/30 bg-[#9E3B33]/8'
                                    : 'border-[#2E6B47]/25 bg-[#2E6B47]/6'
                                }`}
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  {session.issuedLoyaltyCode &&
                                    session.issuedLoyaltyCode !== session.appliedLoyaltyCode && (
                                      <span
                                        className={`inline-flex items-center gap-1.5 font-bold ${
                                          isCardRevoked ? 'text-[#9E3B33]' : 'text-[#2E6B47]'
                                        }`}
                                      >
                                        <span>★ {t.hotelLoyaltyIssuedLabel}:</span>
                                        <span
                                          className={`ltr-field font-mono rounded-md bg-[#FFFFFF] px-2 py-0.5 border ${
                                            isCardRevoked
                                              ? 'border-[#9E3B33]/30 line-through'
                                              : 'border-[#2E6B47]/25'
                                          }`}
                                        >
                                          {session.issuedLoyaltyCode}
                                        </span>
                                      </span>
                                    )}
                                  {session.appliedLoyaltyCode && (
                                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#8C5338]">
                                      <span>{t.hotelLoyaltyRedeemedLabel}:</span>
                                      <span
                                        className={`ltr-field font-mono font-bold ${
                                          isCardRevoked ? 'line-through text-[#9E3B33]' : ''
                                        }`}
                                      >
                                        {session.appliedLoyaltyCode}
                                      </span>
                                      {typeof session.appliedLoyaltyUseNumber === 'number' && (
                                        <span className="tabular-nums">
                                          ({t.hotelLoyaltyUseNumberPrefix}{' '}
                                          {session.appliedLoyaltyUseNumber}/{LOYALTY_MAX_USES})
                                        </span>
                                      )}
                                    </span>
                                  )}
                                  {isCardRevoked ? (
                                    <span className="inline-flex items-center rounded-md border border-[#9E3B33]/35 bg-[#FFFFFF] px-2 py-0.5 text-[11px] font-bold text-[#9E3B33]">
                                      {t.hotelLoyaltyRevokedBadge}
                                    </span>
                                  ) : isCardExhausted ? (
                                    <span className="inline-flex items-center rounded-md border border-[#2C2C2C]/20 bg-[#FFFFFF] px-2 py-0.5 text-[11px] font-bold text-[#685F58]">
                                      {t.loyaltyCardExhaustedBadge}
                                    </span>
                                  ) : liveCard ? (
                                    <span className="inline-flex items-center rounded-md border border-[#2E6B47]/25 bg-[#FFFFFF] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[#2E6B47]">
                                      {t.loyaltyCardRemainingLabel}: {cardRemainingUses}{' '}
                                      {t.loyaltyCardUsesOf} {cardMaxUses}
                                    </span>
                                  ) : null}
                                </div>

                                {canRevokeCard && (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {isConfirmingRevoke ? (
                                      <>
                                        <button
                                          type="button"
                                          disabled={isRevokingNow}
                                          onClick={() =>
                                            void handleRevokeLoyaltyCard(
                                              targetLoyaltyCode,
                                              session.id
                                            )
                                          }
                                          className="inline-flex min-h-[34px] items-center justify-center rounded-lg bg-[#9E3B33] px-3 py-1 text-[11px] font-bold text-[#FAF7F2] transition-colors hover:bg-[#9E3B33]/90 disabled:opacity-50"
                                        >
                                          {isRevokingNow
                                            ? t.hotelLoyaltyRevokingBtn
                                            : t.hotelLoyaltyRevokeConfirmBtn}
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isRevokingNow}
                                          onClick={() => setConfirmRevokeLoyaltyKey(null)}
                                          className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-[#2C2C2C]/15 bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#2C2C2C] hover:bg-[#F4EFEA] disabled:opacity-50"
                                        >
                                          {t.ownerCancelDelete}
                                        </button>
                                      </>
                                    ) : (
                                      <button
                                        type="button"
                                        title={t.hotelLoyaltyRevokeHint}
                                        onClick={() => setConfirmRevokeLoyaltyKey(revokeKey)}
                                        className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-[#9E3B33]/35 bg-[#FFFFFF] px-3 py-1 text-[11px] font-bold text-[#9E3B33] transition-colors hover:bg-[#9E3B33]/10"
                                      >
                                        {t.hotelLoyaltyRevokeBtn}
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })()}

                          {editingWelcomeSessionId === session.id ? (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                void handleSaveEditedWelcome(session.id);
                              }}
                              className="space-y-2.5 rounded-2xl border border-[#C58B6D]/35 bg-[#FFFFFF] p-3.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <label
                                  htmlFor={`edit-welcome-${session.id}`}
                                  className="text-xs font-bold text-[#2C2C2C]"
                                >
                                  {t.approvedWelcomeLabel}
                                </label>
                                <span className="text-[11px] font-medium tabular-nums text-[#685F58]">
                                  {(editingWelcomeDrafts[session.id] ?? '').length}/
                                  {WELCOME_MESSAGE_MAX_LENGTH}
                                </span>
                              </div>
                              <textarea
                                id={`edit-welcome-${session.id}`}
                                rows={3}
                                required
                                value={editingWelcomeDrafts[session.id] ?? ''}
                                onChange={(e) =>
                                  setEditingWelcomeDrafts((prev) => ({
                                    ...prev,
                                    [session.id]: e.target.value,
                                  }))
                                }
                                placeholder={t.hotelWelcomePlaceholder}
                                maxLength={WELCOME_MESSAGE_MAX_LENGTH}
                                className="w-full rounded-xl border border-[#2C2C2C]/20 bg-[#FAF7F2] px-3.5 py-2 text-sm leading-relaxed text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                              />
                              <div className="flex flex-wrap items-center justify-end gap-2">
                                <button
                                  type="button"
                                  disabled={savingWelcomeSessionId === session.id}
                                  onClick={() => {
                                    setEditingWelcomeSessionId(null);
                                    setEditingWelcomeDrafts((prev) => {
                                      const next = { ...prev };
                                      delete next[session.id];
                                      return next;
                                    });
                                  }}
                                  className="inline-flex min-h-[38px] items-center justify-center rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-3.5 py-1.5 text-xs font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20 disabled:opacity-50"
                                >
                                  {t.hotelCancelEditWelcomeButton}
                                </button>
                                <button
                                  type="submit"
                                  disabled={
                                    savingWelcomeSessionId === session.id ||
                                    !(editingWelcomeDrafts[session.id] ?? '').trim()
                                  }
                                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-[#2C2C2C] px-4 py-1.5 text-xs font-bold text-[#FAF7F2] hover:bg-[#2C2C2C]/90 disabled:opacity-45"
                                >
                                  {savingWelcomeSessionId === session.id ? (
                                    <Loader2
                                      className="h-3.5 w-3.5 animate-spin text-[#E8A588]"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <Save className="h-3.5 w-3.5 text-[#E8A588]" aria-hidden="true" />
                                  )}
                                  <span>
                                    {savingWelcomeSessionId === session.id
                                      ? t.hotelSavingWelcomeButton
                                      : t.hotelSaveWelcomeButton}
                                  </span>
                                </button>
                              </div>
                            </form>
                          ) : (
                            <div className="rounded-xl bg-[#F4EFEA] px-3.5 py-2.5 text-sm text-[#2C2C2C]">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-[#685F58]">
                                  {t.approvedWelcomeLabel}:
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingWelcomeSessionId(session.id);
                                    setEditingWelcomeDrafts((prev) => ({
                                      ...prev,
                                      [session.id]: session.welcomeMessage ?? '',
                                    }));
                                  }}
                                  className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#2C2C2C]/15 bg-[#FFFFFF] px-2.5 py-1 text-xs font-semibold text-[#8C5338] hover:bg-[#E8A588]/15"
                                >
                                  <Pencil className="h-3 w-3" aria-hidden="true" />
                                  <span>{t.hotelEditWelcomeButton}</span>
                                </button>
                              </div>
                              {session.welcomeMessage && (
                                <p className="m-0 mt-1.5 whitespace-pre-line leading-relaxed">
                                  {session.welcomeMessage}
                                </p>
                              )}
                            </div>
                          )}

                          {guestWhatsAppUrl && (
                            <a
                              href={guestWhatsAppUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-4 py-2 text-xs font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20"
                            >
                              <MessageCircle
                                className="h-4 w-4 text-[#2E6B47]"
                                aria-hidden="true"
                              />
                              <span>{t.hotelSendWhatsAppGuest}</span>
                            </a>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Employee-Only Daily Check-In / Check-Out Tab */}
      {activeHotel.status === 'approved' && portalTab === 'attendance' && (
        <Suspense
          fallback={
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
          }
        >
          <EmployeeCheckInPortal
            hotel={activeHotel}
            ownerUid={user.uid}
            employees={employees}
            attendanceRecords={attendanceRecords}
            weekSchedules={weekSchedules}
            loadError={staffLoadError}
            lang={lang}
            t={t}
          />
        </Suspense>
      )}

      {/* Employee Shift Report Tab */}
      {activeHotel.status === 'approved' && portalTab === 'report' && (
        <Suspense
          fallback={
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
          }
        >
          <EmployeeShiftReportPortal
            hotel={activeHotel}
            ownerUid={user.uid}
            employees={employees}
            shiftReports={shiftReports}
            loadError={staffLoadError}
            lang={lang}
            t={t}
          />
        </Suspense>
      )}

      {/* Dedicated Management Hub (?tab=management&subtab=register|employees|records|leaves|reports) */}
      {portalTab === 'management' && (
        <Suspense
          fallback={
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
          }
        >
          {unlockedManagement && unlockedManagement.ownerUid === user.uid ? (
            <HotelManagementHub
              hotel={activeHotel}
              ownerHotels={hotels}
              hrHotelScope={hrHotelScope}
              onChangeHrHotelScope={setHrHotelScope}
              onSelectHotelId={(nextId) => setSelectedHotelId(nextId)}
              ownerUid={user.uid}
              employees={employees}
              attendanceRecords={attendanceRecords}
              weekSchedules={weekSchedules}
              leaveRequests={leaveRequests}
              shiftReports={shiftReports}
              loadError={staffLoadError}
              subTab={mgmtSubTab}
              onSelectSubTab={handleSelectManagementSubTab}
              registerFormSlot={renderRegistrationForm(true)}
              guestSessionsCount={sessions.length}
              deletableSessionsCount={clearGuestPartition.deletableSessions.length}
              retainedSessionsCount={clearGuestPartition.retainedSessions.length}
              deletableLoyaltyCardsCount={clearGuestPartition.deletableLoyaltyCards.length}
              retainedLoyaltyCardsCount={clearGuestPartition.retainedLoyaltyCards.length}
              onGuestDataCleared={() => {
                setRoomInputs({});
                setPriceInputs({});
                setDiscountedPriceInputs({});
                setBreakfastInputs({});
                setOccasionInputs({});
                setGiftNoteInputs({});
                setSessionBadgeInputs({});
                setSessionBadgeShapeInputs({});
                setWelcomeInputs({});
                setEditingWelcomeSessionId(null);
                setEditingWelcomeDrafts({});
                setConfirmCancelId(null);
                setActionError(null);
              }}
              managementEmail={unlockedManagement.email}
              onLockManagement={() => {
                setUnlockedManagement(null);
                handleSelectPortalTab('info');
              }}
              lang={lang}
              t={t}
            />
          ) : (
            <HotelManagementAuthGate
              hotel={activeHotel}
              ownerUid={user.uid}
              allOwnerHotelIds={hotels.map((h) => h.id)}
              allOwnerHotelEmails={hotels.map((h) => h.email ?? '').filter(Boolean)}
              t={t}
              onUnlocked={(account) => {
                setUnlockedManagement({
                  ownerUid: user.uid,
                  email: account.email,
                });
              }}
              onCancel={() => handleSelectPortalTab('info')}
            />
          )}
        </Suspense>
      )}
    </div>
  );
}
