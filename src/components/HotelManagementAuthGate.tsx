import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogIn,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import type { TranslationKeys } from '../i18n/ar';
import {
  findOwnerManagementAccount,
  registerHotelManagementAccount,
  verifyHotelManagementSignIn,
} from '../services/hotels';
import type { HotelManagementAccount, HotelWithPrivate } from '../types/guest';
import {
  EmailConflictError,
  isValidEmailFormat,
  normalizeEmail,
  OperationTimeoutError,
} from '../utils/emailRegistry';

interface HotelManagementAuthGateProps {
  hotel: HotelWithPrivate;
  ownerUid: string;
  allOwnerHotelIds?: string[];
  allOwnerHotelEmails: string[];
  t: TranslationKeys;
  onUnlocked: (account: HotelManagementAccount) => void;
  onCancel: () => void;
}

type GateMode = 'loading' | 'register' | 'signin' | 'load_error';

export function HotelManagementAuthGate({
  hotel,
  ownerUid,
  allOwnerHotelIds,
  allOwnerHotelEmails,
  t,
  onUnlocked,
  onCancel,
}: HotelManagementAuthGateProps) {
  const [mode, setMode] = useState<GateMode>('loading');
  const [resolvedMgmtHotelId, setResolvedMgmtHotelId] = useState<string>(hotel.id);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ownerHotelIdsKey = (allOwnerHotelIds ?? [hotel.id]).join('|');

  const loadAccountState = useCallback(async () => {
    setMode('loading');
    setError(null);
    setPassword('');
    setConfirmPassword('');
    try {
      const candidateIds = ownerHotelIdsKey ? ownerHotelIdsKey.split('|') : [hotel.id];
      const existing = await findOwnerManagementAccount(hotel.id, candidateIds);
      setResolvedMgmtHotelId(existing ? existing.hotelId : hotel.id);
      setMode(existing ? 'signin' : 'register');
    } catch {
      setMode('load_error');
      setError(t.mgmtAuthErrLoadFailed);
    }
  }, [hotel.id, ownerHotelIdsKey, t.mgmtAuthErrLoadFailed]);

  useEffect(() => {
    let cancelled = false;
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setError(null);
    setMode('loading');

    const candidateIds = ownerHotelIdsKey ? ownerHotelIdsKey.split('|') : [hotel.id];
    void findOwnerManagementAccount(hotel.id, candidateIds)
      .then((existing) => {
        if (cancelled) return;
        setResolvedMgmtHotelId(existing ? existing.hotelId : hotel.id);
        setMode(existing ? 'signin' : 'register');
      })
      .catch(() => {
        if (cancelled) return;
        setMode('load_error');
        setError(t.mgmtAuthErrLoadFailed);
      });

    return () => {
      cancelled = true;
    };
  }, [hotel.id, ownerHotelIdsKey, t.mgmtAuthErrLoadFailed]);

  const mapErrorToLocalizedMessage = (err: unknown): string => {
    if (err instanceof EmailConflictError) {
      if (err.reason === 'same_as_hotel') return t.mgmtAuthErrSameAsHotel;
      if (err.reason === 'management_exists') return t.mgmtAuthErrDuplicateMgmt;
      return t.mgmtAuthErrDuplicateHotel;
    }
    if (err instanceof OperationTimeoutError) {
      return t.hotelErrRegTimeout;
    }
    if (err instanceof Error) {
      const msg = err.message;
      if (msg.includes('Too many')) {
        return msg;
      }
    }
    return mode === 'register'
      ? t.hotelErrRegFailed
      : t.mgmtAuthErrInvalidCredentials;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanEmail = normalizeEmail(email);
    if (!isValidEmailFormat(cleanEmail)) {
      setError(t.hotelErrEmailInvalid);
      return;
    }

    if (mode === 'register') {
      if (password.length < 6) {
        setError(t.hotelAuthErrPasswordShort);
        return;
      }
      if (password !== confirmPassword) {
        setError(t.hotelAuthErrPasswordMismatch);
        return;
      }

      const disallowedEmails = [
        hotel.email ?? '',
        hotel.ownerEmail ?? '',
        ...allOwnerHotelEmails,
      ].filter(Boolean);

      setSubmitting(true);
      try {
        const created = await registerHotelManagementAccount({
          hotelId: hotel.id,
          ownerUid,
          email: cleanEmail,
          password,
          disallowedHotelEmails: disallowedEmails,
        });
        setPassword('');
        setConfirmPassword('');
        onUnlocked(created);
      } catch (err) {
        setError(mapErrorToLocalizedMessage(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!password) {
      setError(t.hotelAuthErrPasswordShort);
      return;
    }

    setSubmitting(true);
    try {
      const result = await verifyHotelManagementSignIn({
        hotelId: resolvedMgmtHotelId,
        email: cleanEmail,
        password,
      });
      if (!result.ok) {
        if (result.reason === 'not_registered') {
          setMode('register');
          setError(null);
          return;
        }
        setError(t.mgmtAuthErrInvalidCredentials);
        return;
      }
      setPassword('');
      onUnlocked(result.account);
    } catch (err) {
      setError(mapErrorToLocalizedMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (mode === 'loading') {
    return (
      <section className="mx-auto flex max-w-md flex-col items-center justify-center rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-8 text-center shadow-[var(--shadow-card)]">
        <Loader2 className="h-7 w-7 animate-spin text-[#8C5338]" aria-hidden="true" />
        <p className="mt-3 text-sm font-medium text-[#685F58]">{t.mgmtAuthLoading}</p>
      </section>
    );
  }

  if (mode === 'load_error') {
    return (
      <section className="mx-auto max-w-md rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-6 text-center shadow-[var(--shadow-card)] sm:p-8">
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3.5 py-3 text-start text-xs font-medium text-[#9E3B33] sm:text-sm"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error ?? t.mgmtAuthErrLoadFailed}</span>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadAccountState()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#2C2C2C] px-5 py-2.5 text-sm font-bold text-[#FAF7F2] hover:bg-[#2C2C2C]/90"
          >
            <RefreshCw className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
            <span>{t.mgmtAuthRetryButton}</span>
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-4 py-2.5 text-sm font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20"
          >
            <span>{t.mgmtAuthBackButton}</span>
          </button>
        </div>
      </section>
    );
  }

  const isFirstTime = mode === 'register';

  return (
    <section className="mx-auto max-w-md rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-8">
      <div className="text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#C58B6D]/30 bg-[#E8A588]/20 text-[#8C5338]">
          <Lock className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="text-xl font-bold text-[#2C2C2C]">
          {isFirstTime ? t.mgmtAuthRegisterTitle : t.mgmtAuthSignInTitle}
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-[#685F58] sm:text-sm">
          {isFirstTime ? t.mgmtAuthRegisterDesc : t.mgmtAuthSignInDesc}
        </p>
      </div>

      {isFirstTime && hotel.email && (
        <div className="mt-4 rounded-xl border border-[#C58B6D]/30 bg-[#FFFFFF] px-3.5 py-2.5 text-xs text-[#685F58]">
          <span>{t.mgmtAuthHotelEmailNotice} </span>
          <span className="ltr-field font-semibold text-[#2C2C2C]">{hotel.email}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-5 space-y-4">
        <div>
          <label
            htmlFor="mgmt-auth-email"
            className="mb-1.5 block text-sm font-semibold text-[#2C2C2C]"
          >
            {t.mgmtAuthEmailLabel}
            <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
          </label>
          <input
            id="mgmt-auth-email"
            type="email"
            dir="ltr"
            autoComplete="username"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setError(null);
            }}
            placeholder={t.mgmtAuthEmailPlaceholder}
            maxLength={200}
            className="ltr-field min-h-[48px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
          />
        </div>

        <div>
          <label
            htmlFor="mgmt-auth-password"
            className="mb-1.5 block text-sm font-semibold text-[#2C2C2C]"
          >
            {t.mgmtAuthPasswordLabel}
            <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
          </label>
          <div className="flex min-h-[48px] w-full items-stretch overflow-hidden rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] focus-within:ring-2 focus-within:ring-[#C58B6D]">
            <input
              id="mgmt-auth-password"
              type={showPassword ? 'text' : 'password'}
              dir="auto"
              autoComplete={isFirstTime ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
              placeholder={t.mgmtAuthPasswordPlaceholder}
              maxLength={128}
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

        {isFirstTime && (
          <div>
            <label
              htmlFor="mgmt-auth-confirm-password"
              className="mb-1.5 block text-sm font-semibold text-[#2C2C2C]"
            >
              {t.mgmtAuthConfirmPasswordLabel}
              <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
            </label>
            <input
              id="mgmt-auth-confirm-password"
              type={showPassword ? 'text' : 'password'}
              dir="ltr"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                setError(null);
              }}
              placeholder={t.mgmtAuthConfirmPasswordPlaceholder}
              maxLength={128}
              className="ltr-field min-h-[48px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
            />
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3.5 py-2.5 text-xs font-medium text-[#9E3B33] sm:text-sm"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-2.5 pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2C2C2C] px-5 py-3 text-sm font-bold text-[#FAF7F2] transition-all hover:bg-[#2C2C2C]/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C58B6D] disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#E8A588]" aria-hidden="true" />
            ) : isFirstTime ? (
              <UserPlus className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
            ) : (
              <LogIn className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
            )}
            <span>
              {submitting
                ? isFirstTime
                  ? t.mgmtAuthRegistering
                  : t.mgmtAuthSigningIn
                : isFirstTime
                  ? t.mgmtAuthRegisterButton
                  : t.mgmtAuthSignInButton}
            </span>
          </button>

          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-4 py-2 text-xs font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20"
          >
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.mgmtAuthBackButton}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
