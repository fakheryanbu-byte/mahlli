import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { BOOKING_SOURCES, DEFAULT_VISIT_PURPOSES } from '../config/visitOptions';
import type { TranslationKeys } from '../i18n/ar';
import type {
  BookingSourceId,
  GuestFormData,
  Language,
  LoyaltyCardRecord,
  VisitPurposeId,
} from '../types/guest';
import { formatCurrencyPrice } from '../utils/documentRules';
import {
  calculateLoyaltyMaxPrice,
  calculateLoyaltyTierPrices,
  getRemainingLoyaltyUses,
} from '../utils/loyaltyRules';

interface VisitBookingSectionProps {
  form: GuestFormData;
  missingFields: Set<string>;
  onSelectPurpose: (purpose: VisitPurposeId) => void;
  onChangeOtherPurpose: (detail: string) => void;
  onSelectBookingSource: (source: BookingSourceId) => void;
  onChangeBookingReference: (ref: string) => void;
  isQrGuestMode?: boolean;
  loyaltyCodeInput?: string;
  onChangeLoyaltyCode?: (value: string) => void;
  onVerifyLoyaltyCode?: () => void;
  onClearLoyaltyCode?: () => void;
  loyaltyChecking?: boolean;
  validatedLoyaltyCard?: LoyaltyCardRecord | null;
  loyaltyError?: string | null;
  lang?: Language;
  t: TranslationKeys;
}

export function VisitBookingSection({
  form,
  missingFields,
  onSelectPurpose,
  onChangeOtherPurpose,
  onSelectBookingSource,
  onChangeBookingReference,
  isQrGuestMode = false,
  loyaltyCodeInput = '',
  onChangeLoyaltyCode,
  onVerifyLoyaltyCode,
  onClearLoyaltyCode,
  loyaltyChecking = false,
  validatedLoyaltyCard = null,
  loyaltyError = null,
  lang = 'ar',
  t,
}: VisitBookingSectionProps) {
  const enabledPurposes = DEFAULT_VISIT_PURPOSES.filter((p) => p.enabled);
  const validatedNextUseNumber = validatedLoyaltyCard
    ? Math.min(validatedLoyaltyCard.maxUses, validatedLoyaltyCard.usedCount + 1)
    : 1;
  const validatedMaxCap = validatedLoyaltyCard
    ? calculateLoyaltyMaxPrice(
        validatedLoyaltyCard.referencePrice,
        validatedLoyaltyCard.discountPercent,
        validatedNextUseNumber
      )
    : null;
  const validatedTierPrices = validatedLoyaltyCard
    ? calculateLoyaltyTierPrices(
        validatedLoyaltyCard.referencePrice,
        validatedLoyaltyCard.maxUses,
        validatedLoyaltyCard.discountPercent
      )
    : [];
  const validatedRemainingUses = validatedLoyaltyCard
    ? getRemainingLoyaltyUses(
        validatedLoyaltyCard.usedCount,
        validatedLoyaltyCard.maxUses
      )
    : 0;
  const tierLabels = [
    t.loyaltyCardTierFirst,
    t.loyaltyCardTierSecond,
    t.loyaltyCardTierThird,
  ];

  return (
    <section
      aria-labelledby="visit-section-title"
      className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-4 shadow-[var(--shadow-card)] sm:rounded-3xl sm:p-6"
    >
      <div className="mb-4">
        <h2
          id="visit-section-title"
          className="text-lg font-bold text-[#2C2C2C] sm:text-xl"
        >
          {t.sectionVisitTitle}
        </h2>
      </div>

      {/* Purpose of Visit */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-[#2C2C2C]">
            {t.fieldPurposeOfVisit}
            <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
          </span>
          {missingFields.has('purposeOfVisit') && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#8C5338]">
              <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.missingBadge}</span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {enabledPurposes.map((item) => {
            const isSelected = form.purposeOfVisit === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectPurpose(item.id)}
                className={`min-h-[48px] rounded-2xl border px-3 py-2.5 text-center text-xs font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C58B6D] active:scale-[0.99] sm:text-sm ${
                  isSelected
                    ? 'border-[#C58B6D] bg-[#E8A588]/30 text-[#2C2C2C] shadow-sm'
                    : 'border-[#2C2C2C]/10 bg-[#F4EFEA]/70 text-[#2C2C2C] hover:border-[#C58B6D]/60 hover:bg-[#F4EFEA]'
                }`}
              >
                {t.purposes[item.id]}
              </button>
            );
          })}
        </div>

        {form.purposeOfVisit === 'other' && (
          <div className="pt-1">
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold text-[#2C2C2C]">
                {t.fieldOtherPurpose}
                <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
              </label>
              {missingFields.has('otherPurposeDetail') && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#8C5338]">
                  <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.missingBadge}</span>
                </span>
              )}
            </div>
            <input
              type="text"
              value={form.otherPurposeDetail}
              onChange={(e) => onChangeOtherPurpose(e.target.value)}
              placeholder={t.fieldOtherPurposePlaceholder}
              className={`min-h-[48px] w-full rounded-xl border px-3.5 py-2.5 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D] ${
                missingFields.has('otherPurposeDetail')
                  ? 'border-[#C58B6D] bg-[#E8A588]/15'
                  : 'border-[#2C2C2C]/15 bg-[#FFFFFF]'
              }`}
            />
          </div>
        )}

      </div>

      {/* Booking Source */}
      <div className="mt-6 space-y-3 border-t border-[#2C2C2C]/10 pt-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-[#2C2C2C]">
            {t.fieldBookingSource}
            <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>
          </span>
          {missingFields.has('bookingSource') && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#8C5338]">
              <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.missingBadge}</span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {BOOKING_SOURCES.map((source) => {
            const isSelected = form.bookingSource === source;
            return (
              <button
                key={source}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectBookingSource(source)}
                className={`min-h-[48px] rounded-2xl border px-4 py-2.5 text-center text-sm font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C58B6D] active:scale-[0.99] ${
                  isSelected
                    ? 'border-[#C58B6D] bg-[#E8A588]/30 text-[#2C2C2C] shadow-sm'
                    : 'border-[#2C2C2C]/10 bg-[#F4EFEA]/70 text-[#2C2C2C] hover:border-[#C58B6D]/60 hover:bg-[#F4EFEA]'
                }`}
              >
                {t.bookingSources[source]}
              </button>
            );
          })}
        </div>

        {form.bookingSource === 'booking_com' && (
          <div className="space-y-2.5 pt-1">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[#2C2C2C]">
                {t.fieldBookingReference}
              </label>
              <input
                type="text"
                dir="ltr"
                value={form.bookingReference}
                onChange={(e) => onChangeBookingReference(e.target.value)}
                placeholder={t.fieldBookingReferencePlaceholder}
                className="ltr-field tabular-nums min-h-[48px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]"
              />
            </div>

            {isQrGuestMode && (
              <p className="m-0 rounded-xl border border-[#2C2C2C]/10 bg-[#F4EFEA]/80 px-3 py-2 text-xs font-medium text-[#685F58]">
                {t.loyaltyNotForOnlineNotice}
              </p>
            )}
          </div>
        )}

        {/* Reception-Only Optional Loyalty Card Input */}
        {isQrGuestMode &&
          form.bookingSource === 'reception' &&
          onChangeLoyaltyCode &&
          onVerifyLoyaltyCode && (
            <div className="mt-2 rounded-2xl border border-[#2E6B47]/25 bg-[#2E6B47]/5 p-3.5 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="guest-loyalty-code-input"
                  className="text-xs font-bold text-[#2E6B47] sm:text-sm"
                >
                  {t.loyaltySectionTitle}
                </label>
                <span className="text-[11px] font-semibold text-[#685F58]">
                  {t.loyaltyVerifiedValidityTag}
                </span>
              </div>

              <p className="mt-1 text-xs leading-relaxed text-[#685F58]">
                {t.loyaltyReceptionOnlyHint}
              </p>

              <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                <input
                  id="guest-loyalty-code-input"
                  type="text"
                  dir="ltr"
                  value={loyaltyCodeInput}
                  onChange={(e) => onChangeLoyaltyCode(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      onVerifyLoyaltyCode();
                    }
                  }}
                  placeholder={t.loyaltyCodePlaceholder}
                  maxLength={20}
                  className="ltr-field tabular-nums min-h-[46px] flex-1 rounded-xl border border-[#2C2C2C]/18 bg-[#FFFFFF] px-3.5 py-2 font-mono text-sm font-bold uppercase text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#2E6B47]"
                />
                <button
                  type="button"
                  disabled={loyaltyChecking || !loyaltyCodeInput.trim()}
                  onClick={onVerifyLoyaltyCode}
                  className="inline-flex min-h-[46px] shrink-0 items-center justify-center gap-2 rounded-xl bg-[#2E6B47] px-4 py-2 text-xs font-bold text-[#FAF7F2] transition-colors hover:bg-[#2E6B47]/90 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
                >
                  {loyaltyChecking && (
                    <span
                      aria-hidden="true"
                      className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#FAF7F2]/40 border-t-[#FAF7F2]"
                    />
                  )}
                  <span>
                    {loyaltyChecking ? t.loyaltyVerifyingBtn : t.loyaltyVerifyBtn}
                  </span>
                </button>
              </div>

              {loyaltyError && (
                <div
                  role="alert"
                  className="mt-2.5 flex items-center gap-2 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3 py-2 text-xs font-semibold text-[#9E3B33]"
                >
                  <span>{loyaltyError}</span>
                </div>
              )}

              {validatedLoyaltyCard && (
                <div
                  role="status"
                  className="mt-3 rounded-xl border border-[#2E6B47]/35 bg-[#FFFFFF] p-3 text-xs sm:text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-[#2E6B47]">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>{t.loyaltyVerifiedTitle}</span>
                    </span>
                    {onClearLoyaltyCode && (
                      <button
                        type="button"
                        onClick={onClearLoyaltyCode}
                        className="text-xs font-semibold text-[#8C5338] underline-offset-2 hover:underline"
                      >
                        {t.loyaltyClearBtn}
                      </button>
                    )}
                  </div>

                  <div className="mt-2 grid grid-cols-1 gap-1.5 text-xs text-[#2C2C2C] sm:grid-cols-2">
                    <div>
                      <span className="text-[#685F58]">{t.loyaltyCardCodeLabel}: </span>
                      <span className="ltr-field font-mono font-bold text-[#2E6B47]">
                        {validatedLoyaltyCard.code}
                      </span>
                    </div>
                    {validatedMaxCap !== null && (
                      <div>
                        <span className="text-[#685F58]">{t.loyaltyVerifiedCapLabel} </span>
                        <span className="tabular-nums font-bold text-[#2E6B47]">
                          {formatCurrencyPrice(validatedMaxCap, lang)}
                        </span>
                      </div>
                    )}
                    <div>
                      <span className="text-[#685F58]">{t.loyaltyVerifiedUsesLabel} </span>
                      <span className="tabular-nums font-bold">
                        {validatedRemainingUses} {t.loyaltyCardUsesOf}{' '}
                        {validatedLoyaltyCard.maxUses}
                      </span>
                    </div>
                    {validatedLoyaltyCard.issuerGuestName && (
                      <div>
                        <span className="text-[#685F58]">
                          {t.loyaltyVerifiedIssuerLabel}{' '}
                        </span>
                        <span className="font-semibold">
                          {validatedLoyaltyCard.issuerGuestName}
                        </span>
                      </div>
                    )}
                  </div>

                  {validatedTierPrices.length > 0 && (
                    <div className="mt-2.5 grid grid-cols-3 gap-1.5 border-t border-[#2E6B47]/15 pt-2.5 text-center">
                      {validatedTierPrices.map((price, idx) => {
                        const stepNum = idx + 1;
                        const isUsed = stepNum <= validatedLoyaltyCard.usedCount;
                        const isCurrent = stepNum === validatedNextUseNumber;
                        return (
                          <div
                            key={stepNum}
                            className={`rounded-lg border px-2 py-1.5 ${
                              isCurrent
                                ? 'border-[#2E6B47] bg-[#2E6B47]/10'
                                : isUsed
                                  ? 'border-[#2C2C2C]/10 bg-[#F4EFEA] opacity-55'
                                  : 'border-[#2C2C2C]/12 bg-[#FAF7F2]'
                            }`}
                          >
                            <span className="block text-[10px] font-semibold text-[#685F58]">
                              {tierLabels[idx] ?? `#${stepNum}`}
                            </span>
                            <span
                              className={`tabular-nums block text-xs font-extrabold ${
                                isUsed
                                  ? 'line-through text-[#685F58]'
                                  : isCurrent
                                    ? 'text-[#2E6B47]'
                                    : 'text-[#2C2C2C]'
                              }`}
                            >
                              {formatCurrencyPrice(price, lang)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
      </div>
    </section>
  );
}
