import { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Eye,
  EyeOff,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { TranslationKeys } from '../i18n/ar';
import {
  formatFirebaseAuthError,
  isCurrentUserPasswordProvider,
} from '../lib/firebase';
import {
  AccountDeletionError,
  permanentlyDeleteSignedInHotelAccount,
} from '../services/accountDeletion';
import { DEMO_HOTEL_EMAIL } from '../services/hotels';

interface DeleteAccountModalProps {
  t: TranslationKeys;
  user: User;
  onClose: () => void;
  onDeleted: () => void;
}

export function DeleteAccountModal({
  t,
  user,
  onClose,
  onDeleted,
}: DeleteAccountModalProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPasswordAccount = isCurrentUserPasswordProvider(user);
  const isDemoAccount = user.email?.toLowerCase() === DEMO_HOTEL_EMAIL;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isDemoAccount) {
      setError(t.deleteAccountDemoProtectedErr);
      return;
    }
    if (!confirmed) {
      setError(t.deleteAccountConfirmRequiredErr);
      return;
    }
    if (isPasswordAccount && !password) {
      setError(t.deleteAccountPasswordRequiredErr);
      return;
    }

    setDeleting(true);
    try {
      await permanentlyDeleteSignedInHotelAccount({
        password: isPasswordAccount ? password : undefined,
      });
      onDeleted();
    } catch (err) {
      if (err instanceof AccountDeletionError) {
        if (err.code === 'DEMO_ACCOUNT_PROTECTED') {
          setError(t.deleteAccountDemoProtectedErr);
        } else if (err.code === 'REAUTH_FAILED') {
          const cause = (err as unknown as { cause?: unknown }).cause ?? err;
          setError(formatFirebaseAuthError(cause) ?? err.message);
        } else {
          setError(formatFirebaseAuthError(err) ?? err.message);
        }
      } else {
        setError(formatFirebaseAuthError(err) ?? 'Failed to delete account.');
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-account-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2C2C2C]/55 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg rounded-3xl border border-[#9E3B33]/30 bg-[#FAF7F2] p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-[#2C2C2C]/10 pb-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#9E3B33]/12 text-[#9E3B33]">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="delete-account-modal-title"
                className="text-lg font-bold text-[#9E3B33]"
              >
                {t.deleteAccountModalTitle}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#685F58]">
                {t.deleteAccountModalSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={deleting}
            onClick={onClose}
            aria-label={t.deleteAccountCancelButton}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#2C2C2C]/10 bg-[#FFFFFF] text-[#685F58] hover:text-[#2C2C2C] disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="rounded-2xl border border-[#9E3B33]/20 bg-[#FFFFFF] p-3.5 text-xs text-[#2C2C2C]">
            <p className="m-0 font-bold text-[#9E3B33]">{t.deleteAccountScopeTitle}</p>
            <ul className="mt-2 list-disc space-y-1.5 ps-5 leading-relaxed text-[#685F58]">
              <li>{t.deleteAccountScopeHotel}</li>
              <li>{t.deleteAccountScopeStaff}</li>
              <li>{t.deleteAccountScopeGuests}</li>
              <li>{t.deleteAccountScopeAuth}</li>
            </ul>
          </div>

          {user.email && (
            <div className="rounded-xl border border-[#2C2C2C]/10 bg-[#F4EFEA] px-3.5 py-2 text-xs text-[#685F58]">
              <span className="font-medium">{t.deleteWebInstantSignedInNote} </span>
              <span className="ltr-field font-bold text-[#2C2C2C]">{user.email}</span>
            </div>
          )}

          {isDemoAccount ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#C58B6D]/40 bg-[#E8A588]/15 p-3 text-xs font-medium text-[#8C5338]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t.deleteAccountDemoProtectedErr}</span>
            </div>
          ) : (
            <>
              {isPasswordAccount ? (
                <div>
                  <label
                    htmlFor="delete-account-password"
                    className="mb-1.5 block text-xs font-semibold text-[#2C2C2C]"
                  >
                    {t.deleteAccountPasswordLabel}
                  </label>
                  <div className="flex min-h-[44px] w-full items-stretch overflow-hidden rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] focus-within:ring-2 focus-within:ring-[#9E3B33]">
                    <input
                      id="delete-account-password"
                      type={showPassword ? 'text' : 'password'}
                      dir="auto"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setError(null);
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
              ) : (
                <p className="m-0 rounded-xl border border-[#2C2C2C]/10 bg-[#FFFFFF] px-3.5 py-2.5 text-xs leading-relaxed text-[#685F58]">
                  {t.deleteAccountGoogleReauthHint}
                </p>
              )}

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#9E3B33]/25 bg-[#9E3B33]/5 p-3 text-xs leading-relaxed text-[#2C2C2C]">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => {
                    setConfirmed(e.target.checked);
                    setError(null);
                  }}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[#9E3B33]"
                />
                <span className="font-semibold">{t.deleteAccountConfirmCheckbox}</span>
              </label>
            </>
          )}

          {error && !isDemoAccount && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#9E3B33]/35 bg-[#9E3B33]/10 p-3 text-xs font-medium text-[#9E3B33]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#2C2C2C]/10 pt-4">
            <button
              type="button"
              disabled={deleting}
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#2C2C2C]/15 bg-[#F4EFEA] px-4 py-2 text-xs font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20 disabled:opacity-50"
            >
              {t.deleteAccountCancelButton}
            </button>

            {!isDemoAccount && (
              <button
                type="submit"
                disabled={deleting || !confirmed || (isPasswordAccount && !password)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#9E3B33] px-4 py-2 text-xs font-bold text-[#FFFFFF] hover:bg-[#9E3B33]/90 disabled:opacity-45"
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
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
