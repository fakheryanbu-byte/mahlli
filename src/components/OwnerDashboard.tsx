import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  MessageCircle,
  PauseCircle,
  Phone,
  PlayCircle,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type { TranslationKeys } from '../i18n/ar';
import {
  changeSignedInUserPassword,
  formatFirebaseAuthError,
} from '../lib/firebase';
import { subscribeToAllCheckinSessionsForAdmin } from '../services/checkinSessions';
import {
  approveOrRenewHotel,
  deleteHotel,
  reactivateHotel,
  subscribeToAllHotelsForAdmin,
  suspendHotel,
} from '../services/hotels';
import {
  deleteDeletionRequestRecord,
  markDeletionRequestCompleted,
  subscribeToDeletionRequestsForAdmin,
  type DeletionRequestRecord,
} from '../services/accountDeletion';
import { subscribeToAllLoyaltyCardsForAdmin } from '../services/loyaltyCards';
import type {
  CheckinSessionRecord,
  HotelWithPrivate,
  Language,
  LoyaltyCardRecord,
} from '../types/guest';
import {
  buildWhatsAppUrl,
  isHotelExpired,
  isHotelOperational,
  sanitizeWhatsAppNumber,
} from '../utils/documentRules';
import {
  EMPTY_HOTEL_EFFICIENCY_STATS,
  groupEfficiencyStatsByHotel,
  sumEfficiencyStats,
} from '../utils/hotelStats';
import { HotelEfficiencyStatsBar } from './HotelEfficiencyStats';

interface OwnerDashboardProps {
  lang: Language;
  t: TranslationKeys;
  adminEmail: string | null;
  onSignOut: () => Promise<void>;
}

export function OwnerDashboard({
  lang,
  t,
  adminEmail,
  onSignOut,
}: OwnerDashboardProps) {
  const [hotels, setHotels] = useState<HotelWithPrivate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [allSessions, setAllSessions] = useState<CheckinSessionRecord[]>([]);
  const [allLoyaltyCards, setAllLoyaltyCards] = useState<LoyaltyCardRecord[]>([]);
  const [loadingStats, setLoadingStats] = useState(true);

  const [filter, setFilter] = useState<'all' | 'pending' | 'active' | 'stopped'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [durationDays, setDurationDays] = useState<number>(30);
  const [busyHotelId, setBusyHotelId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [showPasswordPanel, setShowPasswordPanel] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState(false);

  const [deletionRequests, setDeletionRequests] = useState<DeletionRequestRecord[]>([]);
  const [showDeletionRequests, setShowDeletionRequests] = useState(false);
  const [busyDeletionReqId, setBusyDeletionReqId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeToAllHotelsForAdmin(
      (list) => {
        setHotels(list);
        setLoading(false);
        setError(null);
      },
      (err) => {
        setLoading(false);
        setError(err instanceof Error ? err.message : 'Failed to load hotels.');
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    let sessionsLoaded = false;
    let cardsLoaded = false;
    const markReady = () => {
      if (sessionsLoaded && cardsLoaded) {
        setLoadingStats(false);
      }
    };

    const unsubSessions = subscribeToAllCheckinSessionsForAdmin(
      (list) => {
        setAllSessions(list);
        sessionsLoaded = true;
        markReady();
      },
      () => {
        sessionsLoaded = true;
        markReady();
      }
    );

    const unsubCards = subscribeToAllLoyaltyCardsForAdmin(
      (list) => {
        setAllLoyaltyCards(list);
        cardsLoaded = true;
        markReady();
      },
      () => {
        cardsLoaded = true;
        markReady();
      }
    );

    const unsubDeletionReqs = subscribeToDeletionRequestsForAdmin(
      (list) => setDeletionRequests(list),
      () => {
        // Ignore transient permission errors if not yet loaded
      }
    );

    return () => {
      unsubSessions();
      unsubCards();
      unsubDeletionReqs();
    };
  }, []);

  const pendingDeletionRequestsCount = useMemo(
    () => deletionRequests.filter((r) => r.status === 'pending').length,
    [deletionRequests]
  );

  const efficiencyStatsByHotel = useMemo(
    () => groupEfficiencyStatsByHotel(allSessions, allLoyaltyCards, hotels),
    [allSessions, allLoyaltyCards, hotels]
  );

  const totalEfficiencyStats = useMemo(
    () =>
      sumEfficiencyStats(
        hotels.map((h) => efficiencyStatsByHotel[h.id] ?? EMPTY_HOTEL_EFFICIENCY_STATS)
      ),
    [hotels, efficiencyStatsByHotel]
  );

  const formatAggregateCount = (val: number) => val.toLocaleString('en-US');
  const formatAggregateAmount = (val: number) =>
    val.toLocaleString('en-US', {
      minimumFractionDigits: Number.isInteger(val) ? 0 : 2,
      maximumFractionDigits: 2,
    });

  const stats = useMemo(() => {
    let pending = 0;
    let active = 0;
    let stopped = 0;
    for (const h of hotels) {
      if (h.status === 'pending') pending += 1;
      else if (isHotelOperational(h)) active += 1;
      else stopped += 1;
    }
    return {
      total: hotels.length,
      pending,
      active,
      stopped,
    };
  }, [hotels]);

  const filteredHotels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return hotels.filter((h) => {
      if (filter === 'pending' && h.status !== 'pending') return false;
      if (filter === 'active' && !isHotelOperational(h)) return false;
      if (filter === 'stopped' && (h.status === 'pending' || isHotelOperational(h))) {
        return false;
      }
      if (!q) return true;
      return (
        h.name.toLowerCase().includes(q) ||
        (h.email ?? '').toLowerCase().includes(q) ||
        (h.receptionPhone ?? '').toLowerCase().includes(q)
      );
    });
  }, [hotels, filter, searchQuery]);

  const handleAction = async (hotelId: string, fn: () => Promise<void>) => {
    setBusyHotelId(hotelId);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setBusyHotelId(null);
    }
  };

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

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(false);

    if (!currentPassword) {
      setPasswordError(t.hotelAuthErrPasswordShort);
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError(t.hotelAuthErrPasswordShort);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError(t.hotelAuthErrPasswordMismatch);
      return;
    }

    setSavingPassword(true);
    try {
      await changeSignedInUserPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordSuccess(true);
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      setPasswordError(formatted ?? 'Failed to update password.');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Summary Metrics */}
      <section className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-bold text-[#2C2C2C] sm:text-2xl">
              {t.ownerDashboardTitle}
            </h2>
            <p className="mt-1 text-sm text-[#685F58]">{t.ownerDashboardDesc}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {adminEmail && (
              <span className="ltr-field text-xs font-medium text-[#685F58]">
                {adminEmail}
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowDeletionRequests((prev) => !prev)}
              aria-expanded={showDeletionRequests}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#9E3B33]/30 bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#9E3B33] hover:bg-[#9E3B33]/10 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.ownerDeletionRequestsBtn}</span>
              {pendingDeletionRequestsCount > 0 && (
                <span className="tabular-nums inline-flex h-5 min-w-[20px] items-center justify-center rounded-md bg-[#9E3B33] px-1.5 text-[11px] font-bold text-[#FFFFFF]">
                  {pendingDeletionRequestsCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowPasswordPanel((prev) => !prev);
                setPasswordError(null);
                setPasswordSuccess(false);
              }}
              aria-expanded={showPasswordPanel}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#C58B6D]/45 bg-[#FFFFFF] px-3.5 py-2 text-xs font-semibold text-[#8C5338] hover:bg-[#E8A588]/20 whitespace-nowrap"
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.ownerChangePasswordButton}</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-3.5 py-2 text-xs font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.adminSignOutButton}</span>
            </button>
          </div>
        </div>

        {showPasswordPanel && (
          <form
            onSubmit={handleChangePassword}
            className="mt-5 rounded-2xl border border-[#C58B6D]/35 bg-[#FFFFFF] p-4 sm:p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-[#2C2C2C]">
                  {t.ownerChangePasswordTitle}
                </h3>
                <p className="mt-0.5 text-xs text-[#685F58]">
                  {t.ownerChangePasswordDesc}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPasswords((prev) => !prev)}
                aria-label={showPasswords ? t.passwordHideBtn : t.passwordShowBtn}
                className="inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1 rounded-lg border border-[#2C2C2C]/10 bg-[#FAF7F2] px-3 text-xs font-semibold text-[#685F58] hover:text-[#2C2C2C]"
              >
                {showPasswords ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{showPasswords ? t.passwordHideBtn : t.passwordShowBtn}</span>
              </button>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="owner-current-password"
                  className="mb-1 block text-xs font-semibold text-[#2C2C2C]"
                >
                  {t.ownerCurrentPasswordLabel}
                </label>
                <input
                  id="owner-current-password"
                  type={showPasswords ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => {
                    setCurrentPassword(e.target.value);
                    setPasswordError(null);
                  }}
                  placeholder={t.ownerCurrentPasswordPlaceholder}
                  className="ltr-field min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2] px-3 py-2 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                />
              </div>

              <div>
                <label
                  htmlFor="owner-new-password"
                  className="mb-1 block text-xs font-semibold text-[#2C2C2C]"
                >
                  {t.ownerNewPasswordLabel}
                </label>
                <input
                  id="owner-new-password"
                  type={showPasswords ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setPasswordError(null);
                  }}
                  placeholder={t.ownerNewPasswordPlaceholder}
                  className="ltr-field min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2] px-3 py-2 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                />
              </div>

              <div>
                <label
                  htmlFor="owner-confirm-new-password"
                  className="mb-1 block text-xs font-semibold text-[#2C2C2C]"
                >
                  {t.ownerConfirmNewPasswordLabel}
                </label>
                <input
                  id="owner-confirm-new-password"
                  type={showPasswords ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="new-password"
                  value={confirmNewPassword}
                  onChange={(e) => {
                    setConfirmNewPassword(e.target.value);
                    setPasswordError(null);
                  }}
                  placeholder={t.hotelAuthConfirmPasswordPlaceholder}
                  className="ltr-field min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2] px-3 py-2 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                />
              </div>
            </div>

            {passwordError && (
              <div
                role="alert"
                className="mt-3 flex items-start gap-2 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3 py-2 text-xs font-medium text-[#9E3B33]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{passwordError}</span>
              </div>
            )}

            {passwordSuccess && (
              <div
                role="status"
                className="mt-3 flex items-start gap-2 rounded-xl border border-[#2E6B47]/30 bg-[#2E6B47]/10 px-3 py-2 text-xs font-medium text-[#2E6B47]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.ownerPasswordChangedSuccess}</span>
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={savingPassword}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#2C2C2C] px-4 py-2 text-xs font-bold text-[#FAF7F2] hover:bg-[#2C2C2C]/90 disabled:opacity-60"
              >
                {savingPassword ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E8A588]" aria-hidden="true" />
                ) : (
                  <KeyRound className="h-3.5 w-3.5 text-[#E8A588]" aria-hidden="true" />
                )}
                <span>
                  {savingPassword
                    ? t.ownerSavingPasswordButton
                    : t.ownerSavePasswordButton}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowPasswordPanel(false);
                  setCurrentPassword('');
                  setNewPassword('');
                  setConfirmNewPassword('');
                  setPasswordError(null);
                  setPasswordSuccess(false);
                }}
                className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-4 py-2 text-xs font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20"
              >
                {t.ownerCancelDelete}
              </button>
            </div>
          </form>
        )}

        {showDeletionRequests && (
          <div className="mt-5 rounded-2xl border border-[#9E3B33]/25 bg-[#FFFFFF] p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 border-b border-[#2C2C2C]/10 pb-3">
              <h3 className="text-sm font-bold text-[#2C2C2C]">
                {t.ownerDeletionRequestsTitle}
              </h3>
              <button
                type="button"
                onClick={() => setShowDeletionRequests(false)}
                className="text-xs font-semibold text-[#685F58] hover:text-[#2C2C2C]"
              >
                {t.ownerCancelDelete}
              </button>
            </div>

            {deletionRequests.length === 0 ? (
              <p className="mt-3 mb-0 text-xs text-[#685F58]">
                {t.ownerDeletionRequestsEmpty}
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {deletionRequests.map((req) => {
                  const isBusy = busyDeletionReqId === req.id;
                  return (
                    <div
                      key={req.id}
                      className="flex flex-col gap-2.5 rounded-xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`font-bold ${
                              req.status === 'completed'
                                ? 'text-[#2E6B47]'
                                : 'text-[#9E3B33]'
                            }`}
                          >
                            {req.status === 'completed'
                              ? t.ownerDeletionRequestStatusDone
                              : t.ownerDeletionRequestStatusPending}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#2C2C2C]">
                            {req.requesterType === 'guest_data'
                              ? t.deleteWebRequesterGuest
                              : t.deleteWebRequesterHotel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums text-[#685F58]">
                            {formatDate(req.createdAt)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[#2C2C2C]">
                          <span className="ltr-field font-semibold">{req.email}</span>
                          {req.phone && (
                            <span className="ltr-field text-[#685F58]">{req.phone}</span>
                          )}
                          {req.hotelName && (
                            <span className="text-[#685F58]">{req.hotelName}</span>
                          )}
                        </div>
                        {req.details && (
                          <p className="m-0 text-[#685F58]">{req.details}</p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {req.status !== 'completed' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyDeletionReqId(req.id);
                              try {
                                await markDeletionRequestCompleted(req.id);
                              } finally {
                                setBusyDeletionReqId(null);
                              }
                            }}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#2E6B47] px-3 py-1 text-xs font-bold text-[#FFFFFF] hover:bg-[#2E6B47]/90 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t.ownerDeletionRequestMarkDone}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyDeletionReqId(req.id);
                            try {
                              await deleteDeletionRequestRecord(req.id);
                            } finally {
                              setBusyDeletionReqId(null);
                            }
                          }}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#9E3B33]/25 bg-[#9E3B33]/8 px-2.5 py-1 text-xs font-semibold text-[#9E3B33] hover:bg-[#9E3B33]/15 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t.ownerDeleteButton}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 4-column flat stats strip */}
        <dl className="mt-5 grid grid-cols-2 divide-y divide-[#2C2C2C]/10 border-t border-[#2C2C2C]/10 pt-4 sm:grid-cols-4 sm:divide-x sm:divide-y-0 rtl:sm:divide-x-reverse">
          <div className="px-3 py-2">
            <dt className="text-xs font-medium text-[#685F58]">{t.ownerMetricTotal}</dt>
            <dd className="tabular-nums mt-1 text-2xl font-bold text-[#2C2C2C]">
              {stats.total}
            </dd>
          </div>
          <div className="px-3 py-2">
            <dt className="text-xs font-medium text-[#8C5338]">{t.ownerMetricPending}</dt>
            <dd className="tabular-nums mt-1 text-2xl font-bold text-[#8C5338]">
              {stats.pending}
            </dd>
          </div>
          <div className="px-3 py-2">
            <dt className="text-xs font-medium text-[#2E6B47]">{t.ownerMetricActive}</dt>
            <dd className="tabular-nums mt-1 text-2xl font-bold text-[#2E6B47]">
              {stats.active}
            </dd>
          </div>
          <div className="px-3 py-2">
            <dt className="text-xs font-medium text-[#9E3B33]">{t.ownerMetricStopped}</dt>
            <dd className="tabular-nums mt-1 text-2xl font-bold text-[#9E3B33]">
              {stats.stopped}
            </dd>
          </div>
        </dl>

        {/* Aggregate Efficiency Stats Strip Across All Hotels */}
        <div className="mt-4 border-t border-[#2C2C2C]/10 pt-4">
          <p className="mb-2 px-3 text-[11px] font-semibold text-[#685F58]">
            {t.ownerAggregateStatsTitle}
          </p>
          <dl
            aria-label={t.ownerAggregateStatsTitle}
            className="grid grid-cols-2 divide-y divide-[#2C2C2C]/10 sm:grid-cols-4 sm:divide-x sm:divide-y-0 rtl:sm:divide-x-reverse"
          >
            <div className="px-3 py-2">
              <dt className="text-[11px] font-medium leading-snug text-[#8C5338] sm:text-xs">
                {t.hotelStatLoyaltyUses}
              </dt>
              <dd className="tabular-nums mt-1 text-xl font-bold text-[#8C5338] sm:text-2xl">
                {loadingStats ? (
                  <span
                    aria-hidden="true"
                    className="inline-block h-6 w-12 animate-pulse rounded bg-[#2C2C2C]/10"
                  />
                ) : (
                  formatAggregateCount(totalEfficiencyStats.loyaltyUsesCount)
                )}
              </dd>
            </div>

            <div className="px-3 py-2">
              <dt className="text-[11px] font-medium leading-snug text-[#685F58] sm:text-xs">
                {t.hotelStatAppUses}
              </dt>
              <dd className="tabular-nums mt-1 text-xl font-bold text-[#2C2C2C] sm:text-2xl">
                {loadingStats ? (
                  <span
                    aria-hidden="true"
                    className="inline-block h-6 w-12 animate-pulse rounded bg-[#2C2C2C]/10"
                  />
                ) : (
                  formatAggregateCount(totalEfficiencyStats.appUsesCount)
                )}
              </dd>
            </div>

            <div className="px-3 py-2">
              <dt className="text-[11px] font-medium leading-snug text-[#685F58] sm:text-xs">
                {t.hotelStatGuestsCount}
              </dt>
              <dd className="tabular-nums mt-1 text-xl font-bold text-[#2C2C2C] sm:text-2xl">
                {loadingStats ? (
                  <span
                    aria-hidden="true"
                    className="inline-block h-6 w-12 animate-pulse rounded bg-[#2C2C2C]/10"
                  />
                ) : (
                  formatAggregateCount(totalEfficiencyStats.guestsCount)
                )}
              </dd>
            </div>

            <div className="px-3 py-2">
              <dt className="text-[11px] font-medium leading-snug text-[#2E6B47] sm:text-xs">
                {t.hotelStatLoyaltyAmount}
              </dt>
              <dd className="tabular-nums mt-1 flex items-baseline gap-1.5 text-xl font-bold text-[#2E6B47] sm:text-2xl">
                {loadingStats ? (
                  <span
                    aria-hidden="true"
                    className="inline-block h-6 w-20 animate-pulse rounded bg-[#2C2C2C]/10"
                  />
                ) : (
                  <>
                    <span>{formatAggregateAmount(totalEfficiencyStats.loyaltyTotalAmount)}</span>
                    <span className="text-xs font-bold text-[#685F58]">
                      {t.shiftReportCurrencyUnit}
                    </span>
                  </>
                )}
              </dd>
            </div>
          </dl>
        </div>

        {/* Controls Bar: Filters + Search + Subscription Duration */}
        <div className="mt-5 flex flex-col gap-3 border-t border-[#2C2C2C]/10 pt-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="inline-flex flex-wrap rounded-xl bg-[#F4EFEA] p-1">
            {(
              [
                ['all', t.ownerFilterAll],
                ['pending', t.ownerFilterPending],
                ['active', t.ownerFilterActive],
                ['stopped', t.ownerFilterStopped],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                  filter === key
                    ? 'bg-[#FFFFFF] text-[#2C2C2C] shadow-sm'
                    : 'text-[#685F58] hover:text-[#2C2C2C]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative sm:w-64">
              <Search
                className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#685F58]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.ownerSearchPlaceholder}
                className="min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] pe-3 ps-9 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
              />
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="owner-duration-select"
                className="text-xs font-semibold text-[#685F58] whitespace-nowrap"
              >
                {t.ownerDurationLabel}
              </label>
              <select
                id="owner-duration-select"
                value={durationDays}
                onChange={(e) => setDurationDays(Number(e.target.value))}
                className="min-h-[44px] rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 text-xs font-semibold text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
              >
                <option value={30}>{t.ownerDuration30}</option>
                <option value={90}>{t.ownerDuration90}</option>
                <option value={365}>{t.ownerDuration365}</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 p-4 text-sm text-[#9E3B33]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="m-0 font-medium">{error}</p>
        </div>
      )}

      {loading ? (
        <div
          role="status"
          className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-10 text-center shadow-[var(--shadow-card)]"
        >
          <span
            aria-hidden="true"
            className="h-7 w-7 animate-spin rounded-full border-2 border-[#C58B6D]/35 border-t-[#8C5338]"
          />
          <p className="m-0 text-sm font-medium text-[#685F58]">{t.loadingHotelsData}</p>
        </div>
      ) : filteredHotels.length === 0 ? (
        <div className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-10 text-center shadow-[var(--shadow-card)]">
          <Building2 className="mx-auto h-10 w-10 text-[#685F58]/50" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-[#685F58]">{t.ownerEmptyHotels}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredHotels.map((hotel) => {
            const operational = isHotelOperational(hotel);
            const expired = isHotelExpired(hotel);
            const isBusy = busyHotelId === hotel.id;
            const hotelStats =
              efficiencyStatsByHotel[hotel.id] ?? EMPTY_HOTEL_EFFICIENCY_STATS;

            const statusLabel =
              hotel.status === 'pending'
                ? t.statusPending
                : hotel.status === 'suspended'
                  ? t.statusSuspended
                  : expired
                    ? t.statusExpired
                    : t.statusActive;

            const statusColor =
              hotel.status === 'pending'
                ? 'text-[#8C5338]'
                : operational
                  ? 'text-[#2E6B47]'
                  : 'text-[#9E3B33]';

            const hotelEmail = (hotel.email || hotel.ownerEmail || '').trim();
            const hotelWhatsAppDigits = sanitizeWhatsAppNumber(hotel.receptionPhone);
            const contactGreeting =
              lang === 'ar'
                ? `${t.ownerContactGreeting} ${hotel.name}،\n`
                : `${t.ownerContactGreeting} ${hotel.name},\n`;
            const emailHref = hotelEmail
              ? `mailto:${encodeURIComponent(hotelEmail)}?subject=${encodeURIComponent(
                  `${t.ownerEmailSubjectPrefix} — ${hotel.name}`
                )}&body=${encodeURIComponent(contactGreeting)}`
              : null;
            const whatsappHref = hotelWhatsAppDigits
              ? buildWhatsAppUrl(contactGreeting, hotelWhatsAppDigits)
              : null;

            return (
              <article
                key={hotel.id}
                className="flex h-full flex-col justify-between rounded-2xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-4 shadow-[var(--shadow-card)]"
              >
                <div>
                  <div className="min-w-0">
                    <h3
                      title={hotel.name}
                      className="truncate text-base font-bold text-[#2C2C2C]"
                    >
                      {hotel.name}
                    </h3>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#685F58]">
                      <span className={`font-bold ${statusColor}`}>{statusLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {t.ownerCreatedAtLabel} {formatDate(hotel.createdAt)}
                      </span>
                    </div>
                  </div>

                  <HotelEfficiencyStatsBar
                    stats={hotelStats}
                    lang={lang}
                    t={t}
                    loading={loadingStats}
                    compact
                    className="mt-3 w-full"
                  />

                  <dl className="mt-3 space-y-1.5 border-t border-[#2C2C2C]/10 pt-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="inline-flex shrink-0 items-center gap-1.5 text-[#685F58]">
                        <Phone className="h-3.5 w-3.5 text-[#8C5338]" aria-hidden="true" />
                        <span>{t.hotelPhoneLabel}</span>
                      </dt>
                      <dd className="ltr-field tabular-nums font-semibold text-[#2C2C2C]">
                        {hotel.receptionPhone ? `+${hotel.receptionPhone}` : '—'}
                      </dd>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <dt className="inline-flex shrink-0 items-center gap-1.5 text-[#685F58]">
                        <Mail className="h-3.5 w-3.5 text-[#8C5338]" aria-hidden="true" />
                        <span>{t.hotelEmailLabel}</span>
                      </dt>
                      <dd
                        title={hotel.email || hotel.ownerEmail || ''}
                        className="ltr-field min-w-0 truncate font-semibold text-[#2C2C2C]"
                      >
                        {hotel.email || hotel.ownerEmail || '—'}
                      </dd>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <dt className="inline-flex shrink-0 items-center gap-1.5 text-[#685F58]">
                        <CalendarClock
                          className="h-3.5 w-3.5 text-[#8C5338]"
                          aria-hidden="true"
                        />
                        <span>{t.ownerExpiresAtLabel}</span>
                      </dt>
                      <dd className="tabular-nums font-semibold text-[#2C2C2C]">
                        {formatDate(hotel.expiresAt)}
                      </dd>
                    </div>
                  </dl>

                  {/* Direct Contact Buttons: Email & WhatsApp */}
                  <div className="mt-3 grid grid-cols-2 gap-1.5 border-t border-[#2C2C2C]/10 pt-3">
                    {emailHref ? (
                      <a
                        href={emailHref}
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#C58B6D]/45 bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-semibold text-[#8C5338] transition-colors hover:bg-[#E8A588]/20 whitespace-nowrap"
                      >
                        <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{t.ownerSendEmailButton}</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#2C2C2C]/10 bg-[#F4EFEA] px-2.5 py-1.5 text-xs font-semibold text-[#685F58] opacity-50 whitespace-nowrap"
                      >
                        <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{t.ownerSendEmailButton}</span>
                      </button>
                    )}

                    {whatsappHref ? (
                      <a
                        href={whatsappHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#2E6B47]/35 bg-[#2E6B47]/10 px-2.5 py-1.5 text-xs font-semibold text-[#2E6B47] transition-colors hover:bg-[#2E6B47]/20 whitespace-nowrap"
                      >
                        <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{t.ownerSendWhatsAppButton}</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#2C2C2C]/10 bg-[#F4EFEA] px-2.5 py-1.5 text-xs font-semibold text-[#685F58] opacity-50 whitespace-nowrap"
                      >
                        <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{t.ownerSendWhatsAppButton}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Owner Action Controls: Approve, Renew, Suspend/Reactivate, Delete */}
                <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#2C2C2C]/10 pt-3">
                  {hotel.status === 'pending' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleAction(hotel.id, () =>
                          approveOrRenewHotel(hotel.id, durationDays, null)
                        )
                      }
                      className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#2C2C2C] px-3 py-1.5 text-xs font-bold text-[#FAF7F2] hover:bg-[#2C2C2C]/90 disabled:opacity-50 whitespace-nowrap"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#E8A588]" aria-hidden="true" />
                      <span>{t.ownerApproveButton}</span>
                    </button>
                  )}

                  {hotel.status !== 'pending' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleAction(hotel.id, () =>
                          approveOrRenewHotel(hotel.id, durationDays, hotel.expiresAt)
                        )
                      }
                      className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#2C2C2C] px-3 py-1.5 text-xs font-bold text-[#FAF7F2] hover:bg-[#2C2C2C]/90 disabled:opacity-50 whitespace-nowrap"
                    >
                      <RefreshCw className="h-3.5 w-3.5 text-[#E8A588]" aria-hidden="true" />
                      <span>{t.ownerRenewButton}</span>
                    </button>
                  )}

                  {hotel.status === 'approved' && hotel.isActive && !expired && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleAction(hotel.id, () => suspendHotel(hotel.id))
                      }
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-[#C58B6D]/45 bg-[#E8A588]/20 px-2.5 py-1.5 text-xs font-semibold text-[#8C5338] hover:bg-[#E8A588]/35 disabled:opacity-50 whitespace-nowrap"
                    >
                      <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.ownerSuspendButton}</span>
                    </button>
                  )}

                  {hotel.status === 'suspended' && !expired && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleAction(hotel.id, () => reactivateHotel(hotel.id))
                      }
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-[#2E6B47]/35 bg-[#2E6B47]/10 px-2.5 py-1.5 text-xs font-semibold text-[#2E6B47] hover:bg-[#2E6B47]/20 disabled:opacity-50 whitespace-nowrap"
                    >
                      <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.ownerReactivateButton}</span>
                    </button>
                  )}

                  {confirmDeleteId === hotel.id ? (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleAction(hotel.id, async () => {
                            await deleteHotel(hotel.id);
                            setConfirmDeleteId(null);
                          })
                        }
                        className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl bg-[#9E3B33] px-2.5 py-1.5 text-xs font-bold text-[#FFFFFF] hover:bg-[#9E3B33]/90 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t.ownerConfirmDelete}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="inline-flex min-h-[38px] items-center justify-center rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-2.5 py-1.5 text-xs font-semibold text-[#2C2C2C] whitespace-nowrap"
                      >
                        {t.ownerCancelDelete}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmDeleteId(hotel.id)}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-[#9E3B33]/25 bg-[#9E3B33]/8 px-2.5 py-1.5 text-xs font-semibold text-[#9E3B33] hover:bg-[#9E3B33]/15 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.ownerDeleteButton}</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
