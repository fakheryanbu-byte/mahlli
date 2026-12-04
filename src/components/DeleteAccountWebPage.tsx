import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  Loader2,
  Mail,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { TranslationKeys } from '../i18n/ar';
import type { Language } from '../types/guest';
import {
  auth,
  formatFirebaseAuthError,
  isCurrentUserPasswordProvider,
} from '../lib/firebase';
import {
  AccountDeletionError,
  DEVELOPER_DISPLAY_NAME_AR,
  DEVELOPER_DISPLAY_NAME_EN,
  permanentlyDeleteSignedInHotelAccount,
  signInAndPermanentlyDeleteHotelAccount,
  submitExternalDeletionRequest,
  SUPPORT_CONTACT_EMAIL,
  type DeletionRequesterType,
} from '../services/accountDeletion';
import { DEMO_HOTEL_EMAIL } from '../services/hotels';

interface DeleteAccountWebPageProps {
  lang: Language;
  t: TranslationKeys;
  onBackToApp: () => void;
  onOpenPrivacyPolicy: () => void;
}

export function DeleteAccountWebPage({
  lang,
  t,
  onBackToApp,
  onOpenPrivacyPolicy,
}: DeleteAccountWebPageProps) {
  const isAr = lang === 'ar';
  const BackIcon = isAr ? ArrowRight : ArrowLeft;
  const developerName = isAr ? DEVELOPER_DISPLAY_NAME_AR : DEVELOPER_DISPLAY_NAME_EN;

  const [signedInUser, setSignedInUser] = useState<User | null>(() => auth.currentUser);
  const [activeTab, setActiveTab] = useState<'instant' | 'request'>('instant');

  // Instant self-service deletion form
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [instantError, setInstantError] = useState<string | null>(null);
  const [instantSuccess, setInstantSuccess] = useState(false);

  // Manual external deletion request form (for guests or users who cannot sign in)
  const [requesterType, setRequesterType] = useState<DeletionRequesterType>('guest_data');
  const [reqEmail, setReqEmail] = useState('');
  const [reqPhone, setReqPhone] = useState('');
  const [reqHotelName, setReqHotelName] = useState('');
  const [reqDetails, setReqDetails] = useState('');
  const [submittingReq, setSubmittingReq] = useState(false);
  const [reqError, setReqError] = useState<string | null>(null);
  const [reqSuccessId, setReqSuccessId] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setSignedInUser(u);
    });
    return () => unsub();
  }, []);

  const signedInIsDemo = signedInUser?.email?.toLowerCase() === DEMO_HOTEL_EMAIL;
  const signedInHasPassword = isCurrentUserPasswordProvider(signedInUser);

  const handleInstantDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    setInstantError(null);

    if (!confirmed) {
      setInstantError(t.deleteAccountConfirmRequiredErr);
      return;
    }

    setDeleting(true);
    try {
      if (signedInUser) {
        if (signedInIsDemo) {
          setInstantError(t.deleteAccountDemoProtectedErr);
          return;
        }
        if (signedInHasPassword && !password) {
          setInstantError(t.deleteAccountPasswordRequiredErr);
          return;
        }
        await permanentlyDeleteSignedInHotelAccount({
          password: signedInHasPassword ? password : undefined,
        });
      } else {
        if (!email.trim() || !password) {
          setInstantError(t.deleteAccountPasswordRequiredErr);
          return;
        }
        await signInAndPermanentlyDeleteHotelAccount({
          email: email.trim(),
          password,
        });
      }

      setInstantSuccess(true);
      setEmail('');
      setPassword('');
      setConfirmed(false);
    } catch (err) {
      if (err instanceof AccountDeletionError) {
        if (err.code === 'DEMO_ACCOUNT_PROTECTED') {
          setInstantError(t.deleteAccountDemoProtectedErr);
        } else if (err.code === 'REAUTH_FAILED') {
          const cause = (err as unknown as { cause?: unknown }).cause ?? err;
          setInstantError(formatFirebaseAuthError(cause) ?? err.message);
        } else {
          setInstantError(formatFirebaseAuthError(err) ?? err.message);
        }
      } else {
        setInstantError(formatFirebaseAuthError(err) ?? 'Failed to delete account.');
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleSubmitManualRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setReqError(null);
    setSubmittingReq(true);
    try {
      const refId = await submitExternalDeletionRequest({
        requesterType,
        email: reqEmail,
        phone: reqPhone,
        hotelName: reqHotelName,
        details: reqDetails,
      });
      setReqSuccessId(refId);
      setReqEmail('');
      setReqPhone('');
      setReqHotelName('');
      setReqDetails('');
    } catch (err) {
      setReqError(
        err instanceof Error ? err.message : 'Failed to submit deletion request.'
      );
    } finally {
      setSubmittingReq(false);
    }
  };

  const disclosureRows = [
    {
      data: t.deleteWebDisclosureRow1Data,
      action: t.deleteWebDisclosureRow1Action,
      retention: t.deleteWebDisclosureRow1Retention,
    },
    {
      data: t.deleteWebDisclosureRow2Data,
      action: t.deleteWebDisclosureRow2Action,
      retention: t.deleteWebDisclosureRow2Retention,
    },
    {
      data: t.deleteWebDisclosureRow3Data,
      action: t.deleteWebDisclosureRow3Action,
      retention: t.deleteWebDisclosureRow3Retention,
    },
    {
      data: t.deleteWebDisclosureRow4Data,
      action: t.deleteWebDisclosureRow4Action,
      retention: t.deleteWebDisclosureRow4Retention,
    },
    {
      data: t.deleteWebDisclosureRow5Data,
      action: t.deleteWebDisclosureRow5Action,
      retention: t.deleteWebDisclosureRow5Retention,
    },
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToApp}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2] px-3.5 py-2 text-xs font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20"
        >
          <BackIcon className="h-4 w-4 text-[#8C5338]" aria-hidden="true" />
          <span>{t.legalBackToAppButton}</span>
        </button>

        <button
          type="button"
          onClick={onOpenPrivacyPolicy}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2] px-3.5 py-2 text-xs font-semibold text-[#8C5338] hover:bg-[#E8A588]/20"
        >
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.footerPrivacyPolicyLink}</span>
        </button>
      </div>

      {/* Main Header & App/Developer Identity (Required by Google Play) */}
      <section className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-6 shadow-[var(--shadow-card)] sm:p-8">
        <div className="border-b border-[#2C2C2C]/10 pb-5">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-[#9E3B33]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>{developerName}</span>
          </div>
          <h1 className="mt-2 text-2xl font-bold text-[#2C2C2C] sm:text-3xl">
            {t.deleteWebPageTitle}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#685F58]">
            {t.deleteWebPageSubtitle}
          </p>

          <dl className="mt-4 grid grid-cols-1 gap-2 rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-3.5 text-xs sm:grid-cols-2">
            <div>
              <dt className="text-[#685F58]">{t.deleteWebDeveloperLabel}</dt>
              <dd className="mt-0.5 font-bold text-[#2C2C2C]">{developerName}</dd>
            </div>
            <div>
              <dt className="text-[#685F58]">{t.deleteWebSupportLabel}</dt>
              <dd className="mt-0.5">
                <a
                  href={`mailto:${SUPPORT_CONTACT_EMAIL}`}
                  className="ltr-field inline-flex items-center gap-1 font-bold text-[#8C5338] hover:underline"
                >
                  <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{SUPPORT_CONTACT_EMAIL}</span>
                </a>
              </dd>
            </div>
          </dl>
        </div>

        {/* Mode Switcher: Instant Self-Service Deletion vs Manual Data Request */}
        <div className="mt-5 grid grid-cols-1 gap-2 rounded-2xl bg-[#F4EFEA] p-1.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setActiveTab('instant')}
            className={`min-h-[44px] rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
              activeTab === 'instant'
                ? 'bg-[#2C2C2C] text-[#FAF7F2] shadow-xs'
                : 'text-[#685F58] hover:text-[#2C2C2C]'
            }`}
          >
            {t.deleteWebInstantTab}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('request')}
            className={`min-h-[44px] rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
              activeTab === 'request'
                ? 'bg-[#2C2C2C] text-[#FAF7F2] shadow-xs'
                : 'text-[#685F58] hover:text-[#2C2C2C]'
            }`}
          >
            {t.deleteWebRequestTab}
          </button>
        </div>

        {/* Tab 1: Instant Permanent Hotel Account Deletion */}
        {activeTab === 'instant' && (
          <div className="mt-5">
            {instantSuccess ? (
              <div
                role="status"
                className="rounded-2xl border border-[#2E6B47]/35 bg-[#2E6B47]/10 p-5 text-center"
              >
                <CheckCircle2
                  className="mx-auto h-10 w-10 text-[#2E6B47]"
                  aria-hidden="true"
                />
                <h2 className="mt-3 text-lg font-bold text-[#2E6B47]">
                  {t.deleteAccountSuccessTitle}
                </h2>
                <p className="mt-1.5 text-sm text-[#2C2C2C]">
                  {t.deleteAccountSuccessDesc}
                </p>
              </div>
            ) : (
              <form onSubmit={handleInstantDelete} className="space-y-4">
                <p className="m-0 text-xs leading-relaxed text-[#685F58]">
                  {t.deleteWebInstantDesc}
                </p>

                {signedInUser ? (
                  <div className="rounded-xl border border-[#2C2C2C]/10 bg-[#FFFFFF] px-3.5 py-2.5 text-xs text-[#685F58]">
                    <span>{t.deleteWebInstantSignedInNote} </span>
                    <span className="ltr-field font-bold text-[#2C2C2C]">
                      {signedInUser.email}
                    </span>
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor="web-delete-email"
                      className="mb-1.5 block text-xs font-semibold text-[#2C2C2C]"
                    >
                      {t.deleteWebInstantEmailLabel}
                    </label>
                    <input
                      id="web-delete-email"
                      type="email"
                      dir="ltr"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setInstantError(null);
                      }}
                      placeholder={t.deleteWebInstantEmailPlaceholder}
                      className="ltr-field min-h-[46px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#9E3B33]"
                    />
                  </div>
                )}

                {(!signedInUser || signedInHasPassword) && !signedInIsDemo && (
                  <div>
                    <label
                      htmlFor="web-delete-password"
                      className="mb-1.5 block text-xs font-semibold text-[#2C2C2C]"
                    >
                      {t.deleteAccountPasswordLabel}
                    </label>
                    <div className="flex min-h-[46px] w-full items-stretch overflow-hidden rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] focus-within:ring-2 focus-within:ring-[#9E3B33]">
                      <input
                        id="web-delete-password"
                        type={showPassword ? 'text' : 'password'}
                        dir="auto"
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          setInstantError(null);
                        }}
                        placeholder={t.deleteAccountPasswordPlaceholder}
                        className="min-w-0 flex-1 bg-transparent px-3.5 py-2 text-sm leading-normal text-[#2C2C2C] placeholder:text-[#685F58]/75 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? t.passwordHideBtn : t.passwordShowBtn}
                        className="inline-flex shrink-0 items-center justify-center gap-1 border-s border-[#2C2C2C]/10 bg-[#FAF7F2]/60 px-3 text-xs font-semibold text-[#685F58] transition-colors hover:bg-[#F4EFEA] hover:text-[#2C2C2C] whitespace-nowrap"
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
                )}

                {signedInUser && !signedInHasPassword && !signedInIsDemo && (
                  <p className="m-0 rounded-xl border border-[#2C2C2C]/10 bg-[#FFFFFF] px-3.5 py-2.5 text-xs text-[#685F58]">
                    {t.deleteAccountGoogleReauthHint}
                  </p>
                )}

                {signedInIsDemo ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-[#C58B6D]/40 bg-[#E8A588]/15 p-3 text-xs font-medium text-[#8C5338]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t.deleteAccountDemoProtectedErr}</span>
                  </div>
                ) : (
                  <>
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#9E3B33]/25 bg-[#9E3B33]/6 p-3.5 text-xs leading-relaxed text-[#2C2C2C]">
                      <input
                        type="checkbox"
                        checked={confirmed}
                        onChange={(e) => {
                          setConfirmed(e.target.checked);
                          setInstantError(null);
                        }}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[#9E3B33]"
                      />
                      <span className="font-semibold">
                        {t.deleteAccountConfirmCheckbox}
                      </span>
                    </label>

                    {instantError && (
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-xl border border-[#9E3B33]/35 bg-[#9E3B33]/10 p-3 text-xs font-medium text-[#9E3B33]"
                      >
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{instantError}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={deleting || !confirmed}
                      className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#9E3B33] px-5 py-2.5 text-sm font-bold text-[#FFFFFF] hover:bg-[#9E3B33]/90 disabled:opacity-45"
                    >
                      {deleting ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>
                        {deleting
                          ? t.deleteAccountDeletingButton
                          : t.deleteAccountConfirmButton}
                      </span>
                    </button>
                  </>
                )}
              </form>
            )}
          </div>
        )}

        {/* Tab 2: Manual Data Deletion Request (Guests / Users unable to sign in) */}
        {activeTab === 'request' && (
          <div className="mt-5">
            {reqSuccessId ? (
              <div
                role="status"
                className="rounded-2xl border border-[#2E6B47]/35 bg-[#2E6B47]/10 p-5 text-center"
              >
                <CheckCircle2
                  className="mx-auto h-10 w-10 text-[#2E6B47]"
                  aria-hidden="true"
                />
                <h2 className="mt-3 text-lg font-bold text-[#2E6B47]">
                  {t.deleteWebRequestSuccessTitle}
                </h2>
                <p className="mt-1.5 text-sm text-[#2C2C2C]">
                  {t.deleteWebRequestSuccessDesc}
                </p>
                <p className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-[#2E6B47]/25 bg-[#FFFFFF] px-3 py-1.5 text-xs font-semibold text-[#2C2C2C]">
                  <span>{t.deleteWebRequestRefLabel}</span>
                  <span className="ltr-field font-mono text-[#2E6B47]">{reqSuccessId}</span>
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmitManualRequest} className="space-y-4">
                <p className="m-0 text-xs leading-relaxed text-[#685F58]">
                  {t.deleteWebRequestDesc}
                </p>

                <div>
                  <label
                    htmlFor="req-type"
                    className="mb-1.5 block text-xs font-semibold text-[#2C2C2C]"
                  >
                    {t.deleteWebRequesterTypeLabel}
                  </label>
                  <select
                    id="req-type"
                    value={requesterType}
                    onChange={(e) =>
                      setRequesterType(e.target.value as DeletionRequesterType)
                    }
                    className="min-h-[46px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 text-sm font-medium text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                  >
                    <option value="guest_data">{t.deleteWebRequesterGuest}</option>
                    <option value="hotel_account">{t.deleteWebRequesterHotel}</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="req-email"
                      className="mb-1.5 block text-xs font-semibold text-[#2C2C2C]"
                    >
                      {t.deleteWebRequestEmailLabel}
                      <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
                    </label>
                    <input
                      id="req-email"
                      type="email"
                      dir="ltr"
                      required
                      maxLength={200}
                      value={reqEmail}
                      onChange={(e) => {
                        setReqEmail(e.target.value);
                        setReqError(null);
                      }}
                      placeholder={t.deleteWebInstantEmailPlaceholder}
                      className="ltr-field min-h-[46px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="req-phone"
                      className="mb-1.5 block text-xs font-semibold text-[#2C2C2C]"
                    >
                      {t.deleteWebRequestPhoneLabel}
                    </label>
                    <input
                      id="req-phone"
                      type="tel"
                      dir="ltr"
                      maxLength={30}
                      value={reqPhone}
                      onChange={(e) => setReqPhone(e.target.value)}
                      placeholder="+9665XXXXXXXX"
                      className="ltr-field min-h-[46px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="req-hotel-name"
                    className="mb-1.5 block text-xs font-semibold text-[#2C2C2C]"
                  >
                    {t.deleteWebRequestHotelNameLabel}
                  </label>
                  <input
                    id="req-hotel-name"
                    type="text"
                    maxLength={150}
                    value={reqHotelName}
                    onChange={(e) => setReqHotelName(e.target.value)}
                    className="min-h-[46px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="req-details"
                    className="mb-1.5 block text-xs font-semibold text-[#2C2C2C]"
                  >
                    {t.deleteWebRequestDetailsLabel}
                  </label>
                  <textarea
                    id="req-details"
                    rows={3}
                    maxLength={1000}
                    value={reqDetails}
                    onChange={(e) => setReqDetails(e.target.value)}
                    placeholder={t.deleteWebRequestDetailsPlaceholder}
                    className="w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
                  />
                </div>

                {reqError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-[#9E3B33]/35 bg-[#9E3B33]/10 p-3 text-xs font-medium text-[#9E3B33]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{reqError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submittingReq || !reqEmail.trim()}
                  className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2C2C2C] px-5 py-2.5 text-sm font-bold text-[#FAF7F2] hover:bg-[#2C2C2C]/90 disabled:opacity-45"
                >
                  {submittingReq ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#E8A588]" aria-hidden="true" />
                  ) : (
                    <Send className="h-4 w-4 text-[#E8A588]" aria-hidden="true" />
                  )}
                  <span>
                    {submittingReq
                      ? t.deleteWebRequestSubmittingBtn
                      : t.deleteWebRequestSubmitBtn}
                  </span>
                </button>

                <p className="m-0 text-center text-xs text-[#685F58]">
                  {t.deleteWebDirectEmailHint}{' '}
                  <a
                    href={`mailto:${SUPPORT_CONTACT_EMAIL}`}
                    className="ltr-field font-bold text-[#8C5338] hover:underline"
                  >
                    {SUPPORT_CONTACT_EMAIL}
                  </a>
                </p>
              </form>
            )}
          </div>
        )}
      </section>

      {/* Mandatory Google Play Data Deletion & Retention Disclosure Table */}
      <section className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-5 shadow-[var(--shadow-card)] sm:p-6">
        <h2 className="text-base font-bold text-[#2C2C2C]">
          {t.deleteWebDisclosureTitle}
        </h2>
        <div className="mt-3 overflow-x-auto rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF]">
          <table className="w-full border-collapse text-start text-xs">
            <thead>
              <tr className="border-b border-[#2C2C2C]/10 bg-[#F4EFEA] text-[#685F58]">
                <th className="px-3.5 py-2.5 font-bold">{t.deleteWebDisclosureColData}</th>
                <th className="px-3.5 py-2.5 font-bold">{t.deleteWebDisclosureColAction}</th>
                <th className="px-3.5 py-2.5 font-bold">{t.deleteWebDisclosureColRetention}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2C2C2C]/8">
              {disclosureRows.map((row) => (
                <tr key={row.data}>
                  <td className="px-3.5 py-2.5 font-semibold text-[#2C2C2C]">{row.data}</td>
                  <td className="px-3.5 py-2.5 text-[#685F58]">{row.action}</td>
                  <td className="px-3.5 py-2.5 font-semibold text-[#2E6B47] whitespace-nowrap">
                    {row.retention}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
