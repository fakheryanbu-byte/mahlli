import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  Building2,
  CheckCircle2,
  ImageDown,
  KeyRound,
  Loader2,
  MessageSquareQuote,
} from 'lucide-react';
import type { TranslationKeys } from '../i18n/ar';
import type {
  CardBadgeShape,
  CheckinSessionRecord,
  GuestCardOccasion,
  GuestFormData,
  HotelRecord,
  Language,
  LoyaltyCardRecord,
} from '../types/guest';
import {
  getOccasionPalette,
  saveApprovalImageToDevice,
} from '../utils/approvalImage';
import { buildWhatsAppUrl, formatCurrencyPrice } from '../utils/documentRules';
import {
  buildLoyaltyShareMessage,
  buildLoyaltyShareUrl,
  calculateLoyaltyTierPrices,
  getRemainingLoyaltyUses,
  LOYALTY_MAX_USES,
} from '../utils/loyaltyRules';

interface GuestApprovedCardProps {
  session: CheckinSessionRecord;
  hotel: HotelRecord | null;
  form: GuestFormData;
  lang: Language;
  t: TranslationKeys;
}

function getOccasionSubtitle(occasion: GuestCardOccasion, t: TranslationKeys): string {
  switch (occasion) {
    case 'family':
      return t.occasionFamilySubtitle;
    case 'honeymoon':
      return t.occasionHoneymoonSubtitle;
    case 'business':
      return t.occasionBusinessSubtitle;
    case 'celebration':
      return t.occasionCelebrationSubtitle;
    default:
      return t.occasionClassicSubtitle;
  }
}

export function GuestApprovedCard({
  session,
  hotel,
  form,
  lang,
  t,
}: GuestApprovedCardProps) {
  const [savingImage, setSavingImage] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [liveLoyaltyCard, setLiveLoyaltyCard] = useState<LoyaltyCardRecord | null>(null);
  const [loyaltyFeedback, setLoyaltyFeedback] = useState<string | null>(null);

  const hotelName = hotel?.name || session.hotelName || '';
  const hotelId = hotel?.id || session.hotelId || '';
  const guestName = session.guestName || form?.fullName?.trim() || '';
  const roomNumber = session.roomNumber ?? '';
  const guestVisiblePrice =
    typeof session.discountedPrice === 'number'
      ? session.discountedPrice
      : typeof session.roomPrice === 'number'
        ? session.roomPrice
        : null;

  const issuedLoyaltyCode = session.issuedLoyaltyCode ?? null;
  const isShowingRedeemedCard = Boolean(
    issuedLoyaltyCode &&
      session.appliedLoyaltyCode &&
      issuedLoyaltyCode === session.appliedLoyaltyCode
  );
  const issuedLoyaltyMaxUses =
    liveLoyaltyCard?.maxUses ?? session.issuedLoyaltyMaxUses ?? LOYALTY_MAX_USES;
  const fallbackLoyaltyUsedCount =
    isShowingRedeemedCard && typeof session.appliedLoyaltyUseNumber === 'number'
      ? session.appliedLoyaltyUseNumber
      : 0;
  const loyaltyUsedCount = liveLoyaltyCard?.usedCount ?? fallbackLoyaltyUsedCount;
  const loyaltyRemainingUses = getRemainingLoyaltyUses(
    loyaltyUsedCount,
    issuedLoyaltyMaxUses
  );
  const isLoyaltyRevoked =
    Boolean(session.loyaltyCardRevoked) ||
    Boolean(
      liveLoyaltyCard &&
        !liveLoyaltyCard.isActive &&
        liveLoyaltyCard.usedCount < issuedLoyaltyMaxUses
    );
  const loyaltyReferencePrice =
    liveLoyaltyCard?.referencePrice && liveLoyaltyCard.referencePrice > 0
      ? liveLoyaltyCard.referencePrice
      : isShowingRedeemedCard &&
          typeof session.appliedLoyaltyReferencePrice === 'number' &&
          session.appliedLoyaltyReferencePrice > 0
        ? session.appliedLoyaltyReferencePrice
        : guestVisiblePrice;
  const loyaltyTierPrices =
    loyaltyReferencePrice !== null
      ? calculateLoyaltyTierPrices(loyaltyReferencePrice, issuedLoyaltyMaxUses)
      : [];
  const tierLabels = [
    t.loyaltyCardTierFirst,
    t.loyaltyCardTierSecond,
    t.loyaltyCardTierThird,
  ];
  const nextTierIndex = loyaltyUsedCount < issuedLoyaltyMaxUses ? loyaltyUsedCount : -1;

  useEffect(() => {
    if (!issuedLoyaltyCode) {
      setLiveLoyaltyCard(null);
      return;
    }
    let cancelled = false;
    let unsub: (() => void) | null = null;
    void import('../services/loyaltyCards')
      .then(({ subscribeToLoyaltyCard }) => {
        if (cancelled) return;
        unsub = subscribeToLoyaltyCard(
          issuedLoyaltyCode,
          (card) => {
            if (!cancelled) {
              setLiveLoyaltyCard(card);
            }
          },
          () => {
            // Keep fallback values from session if snapshot momentarily fails
          }
        );
      })
      .catch(() => {
        // Keep fallback values from session if loyalty service fails to load
      });
    return () => {
      cancelled = true;
      if (unsub) {
        try {
          unsub();
        } catch {
          // Ignore unsubscribe errors
        }
      }
    };
  }, [issuedLoyaltyCode]);

  const hasBreakfastInfo = typeof session.breakfastIncluded === 'boolean';
  const breakfastIncluded = session.breakfastIncluded === true;
  const cardOccasion: GuestCardOccasion = session.cardOccasion ?? 'classic';
  const giftNote = typeof session.giftNote === 'string' ? session.giftNote.trim() : '';
  const cardBadgeImage = session.cardBadgeImage || hotel?.cardBadgeImage || null;
  const cardBadgeShape: CardBadgeShape =
    session.cardBadgeImage
      ? (session.cardBadgeShape ?? 'square')
      : (hotel?.cardBadgeShape ?? 'square');
  const occasionSubtitle = getOccasionSubtitle(cardOccasion, t);
  const palette = getOccasionPalette(cardOccasion);

  const rawApprovedAt = session.approvedAt;
  const stampDateObj =
    rawApprovedAt instanceof Date && !Number.isNaN(rawApprovedAt.getTime())
      ? rawApprovedAt
      : new Date();
  let formattedStampDate = '';
  try {
    formattedStampDate = stampDateObj.toLocaleDateString(
      lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-US',
      {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }
    );
  } catch {
    formattedStampDate = stampDateObj.toISOString().slice(0, 10);
  }

  const welcomeMessage =
    (typeof session.welcomeMessage === 'string' ? session.welcomeMessage.trim() : '') ||
    (lang === 'ar'
      ? `مرحباً بك في ${hotelName}، ${guestName}! تم تأكيد حجزك وتخصيص غرفة رقم ${roomNumber} لك. نتمنى لك إقامة سعيدة!`
      : `Welcome to ${hotelName}, ${guestName}! Your booking is confirmed and you have been assigned Room ${roomNumber}. Have a great stay!`);

  const showTemporarySavedNotice = (message: string) => {
    setSavedNotice(message);
    setTimeout(() => {
      setSavedNotice((prev) => (prev === message ? null : prev));
    }, 3800);
  };

  const showTemporaryLoyaltyFeedback = (message: string) => {
    setLoyaltyFeedback(message);
    setTimeout(() => {
      setLoyaltyFeedback((prev) => (prev === message ? null : prev));
    }, 3200);
  };

  const handleCopyLoyaltyCode = async () => {
    if (!issuedLoyaltyCode) return;
    try {
      await navigator.clipboard.writeText(issuedLoyaltyCode);
      showTemporaryLoyaltyFeedback(t.loyaltyCardCopiedNotice);
    } catch {
      // Ignore clipboard permission denial
    }
  };

  const handleShareLoyaltyCard = async () => {
    if (!issuedLoyaltyCode || !hotelId) return;
    const origin =
      typeof window !== 'undefined' ? window.location.origin : '';
    const shareUrl = buildLoyaltyShareUrl(origin, hotelId, issuedLoyaltyCode);
    const tierPricesText = loyaltyTierPrices.map((price) =>
      formatCurrencyPrice(price, lang)
    );
    const shareMessage = buildLoyaltyShareMessage({
      hotelName,
      loyaltyCode: issuedLoyaltyCode,
      tierPricesText,
      shareUrl,
      remainingUses: loyaltyRemainingUses,
      maxUses: issuedLoyaltyMaxUses,
      lang,
    });

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: t.loyaltyCardTitle,
          text: shareMessage,
        });
        showTemporaryLoyaltyFeedback(t.loyaltyCardSharedNotice);
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        // Fall through to WhatsApp link fallback
      }
    }

    const whatsappUrl = buildWhatsAppUrl(shareMessage);
    if (whatsappUrl && typeof document !== 'undefined') {
      const anchor = document.createElement('a');
      anchor.href = whatsappUrl;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      showTemporaryLoyaltyFeedback(t.loyaltyCardSharedNotice);
    } else if (typeof navigator !== 'undefined' && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(shareMessage);
        showTemporaryLoyaltyFeedback(t.loyaltyCardCopiedNotice);
      } catch {
        // Ignore clipboard failure
      }
    }
  };

  const handleSaveApprovalImage = async () => {
    setSavingImage(true);
    setSavedNotice(null);
    setImageError(null);
    try {
      const loyaltyImageMeta =
        issuedLoyaltyCode && !isLoyaltyRevoked
          ? {
            title: t.loyaltyCardTitle,
            code: issuedLoyaltyCode,
            capLine:
              loyaltyTierPrices.length > 0
                ? loyaltyTierPrices
                    .map(
                      (price, idx) =>
                        `${tierLabels[idx] ?? `#${idx + 1}`}: ${formatCurrencyPrice(price, lang)}`
                    )
                    .join(' · ')
                : t.loyaltyCardSubtitle,
            rulesLine: t.loyaltyImageRulesLine,
          }
        : null;

      const outcome = await saveApprovalImageToDevice({
        hotelName,
        guestName,
        roomNumber,
        welcomeMessage,
        guestVisiblePrice,
        breakfastIncluded: hasBreakfastInfo ? breakfastIncluded : null,
        cardOccasion,
        giftNote: giftNote || null,
        cardBadgeImage,
        cardBadgeShape,
        loyaltyCard: loyaltyImageMeta,
        stayRules: [
          { icon: 'lock', text: t.approvedRuleManualLock },
          { icon: 'no_smoking', text: t.approvedRuleNoSmoking },
          { icon: 'exit', text: t.approvedRuleCheckoutTime },
        ],
        sessionId: session.id,
        approvedAt: session.approvedAt,
        lang,
        labels: {
          approvedTitle: t.approvedTitle,
          approvedRoomLabel: t.approvedRoomLabel,
          approvedPriceLabel: t.approvedPriceLabel,
          approvedBreakfastLabel: t.approvedBreakfastLabel,
          breakfastIncludedText: t.approvedBreakfastIncluded,
          breakfastNotIncludedText: t.approvedBreakfastNotIncluded,
          approvedWelcomeLabel: t.approvedWelcomeLabel,
          guestLabel: t.waitingGuestLabel,
          sessionLabel: t.waitingSessionIdLabel,
          stampLabel: t.hospitalityStampLabel,
          giftNoteLabel: t.keepsakeGiftLabel,
          occasionSubtitle,
          keepsakeGuestTitle: t.keepsakeGuestTitle,
          keepsakeFooterLine: t.keepsakeFooterLine,
        },
      });
      if (outcome !== 'cancelled') {
        showTemporarySavedNotice(t.approvalImageSaved);
      }
    } catch {
      setImageError(t.approvalImageSaveError);
    } finally {
      setSavingImage(false);
    }
  };

  return (
    <section
      aria-live="polite"
      className="relative mx-auto max-w-xl overflow-hidden rounded-3xl border border-[#2E6B47]/30 bg-[#FAF7F2] p-6 text-center shadow-[var(--shadow-card)] sm:p-10"
    >
      {/* Circular Hospitality Stamp Seal (top-left corner) */}
      <div
        dir="ltr"
        className="pointer-events-none absolute left-3 top-3 flex h-[74px] w-[74px] -rotate-12 flex-col items-center justify-center rounded-full border-2 border-dashed bg-[#FAF7F2]/95 px-1.5 text-center shadow-xs sm:left-6 sm:top-6 sm:h-[84px] sm:w-[84px]"
        style={{
          borderColor: palette.stampInk,
          color: palette.stampInk,
        }}
      >
        <span className="text-[8px] font-bold leading-tight tracking-wide opacity-90 sm:text-[9px]">
          {t.hospitalityStampLabel}
        </span>
        <span
          className="my-0.5 block h-px w-10 opacity-40 sm:w-12"
          style={{ backgroundColor: palette.stampInk }}
          aria-hidden="true"
        />
        <span className="text-[9px] font-extrabold leading-tight sm:text-[10px]">
          {formattedStampDate}
        </span>
        <span
          className="my-0.5 block h-px w-10 opacity-40 sm:w-12"
          style={{ backgroundColor: palette.stampInk }}
          aria-hidden="true"
        />
        <span className="max-w-[58px] truncate text-[7.5px] font-semibold opacity-85 sm:max-w-[68px] sm:text-[8px]">
          {hotelName}
        </span>
      </div>

      <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-[#2E6B47]/25 bg-[#2E6B47]/10 text-[#2E6B47]">
        <CheckCircle2 className="h-9 w-9" aria-hidden="true" />
      </div>

      <p className="m-0 text-xs font-semibold tracking-wide text-[#2E6B47] sm:text-sm">
        {t.approvedTitle}
      </p>

      {hotelName && (
        <div className="mt-2 inline-flex items-center justify-center gap-1.5 text-sm font-bold text-[#685F58]">
          <Building2 className="h-4 w-4 text-[#8C5338]" aria-hidden="true" />
          <span>{hotelName}</span>
        </div>
      )}

      {cardOccasion !== 'classic' && (
        <p
          className="mt-1.5 text-xs font-bold tracking-wide"
          style={{ color: palette.accent }}
        >
          ✦ {occasionSubtitle} ✦
        </p>
      )}

      {/* Prominent Assigned Room & Room Price Display (Discount % is strictly never shown to guests) */}
      <div
        className={`mx-auto mt-5 grid gap-3 ${
          guestVisiblePrice !== null
            ? 'max-w-md grid-cols-1 sm:grid-cols-2'
            : 'max-w-xs grid-cols-1'
        }`}
      >
        <div className="rounded-2xl border border-[#2E6B47]/25 bg-[#2E6B47]/8 px-5 py-4">
          <div className="flex items-center justify-center gap-2 text-xs font-semibold text-[#685F58]">
            <KeyRound className="h-4 w-4 text-[#2E6B47]" aria-hidden="true" />
            <span>{t.approvedRoomLabel}</span>
          </div>
          <div className="ltr-field tabular-nums mt-1 text-3xl font-bold tracking-tight text-[#2C2C2C] sm:text-4xl">
            {roomNumber}
          </div>
        </div>

        {guestVisiblePrice !== null && (
          <div className="rounded-2xl border border-[#C58B6D]/35 bg-[#E8A588]/15 px-5 py-4">
            <div className="flex items-center justify-center gap-2 text-xs font-semibold text-[#685F58]">
              <Banknote className="h-4 w-4 text-[#8C5338]" aria-hidden="true" />
              <span>{t.approvedPriceLabel}</span>
            </div>
            <div className="tabular-nums mt-1 text-2xl font-bold tracking-tight text-[#2C2C2C] sm:text-3xl">
              {formatCurrencyPrice(guestVisiblePrice, lang)}
            </div>
          </div>
        )}
      </div>

      {hasBreakfastInfo && (
        <div
          className={`mx-auto mt-3 flex max-w-md items-center gap-3 rounded-2xl border px-4 py-3 ${
            breakfastIncluded
              ? 'justify-center border-[#2E6B47]/30 bg-[#2E6B47]/10'
              : 'justify-between border-[#2C2C2C]/12 bg-[#F4EFEA]'
          }`}
        >
          {!breakfastIncluded && (
            <span className="text-xs font-semibold text-[#685F58] sm:text-sm">
              {t.approvedBreakfastLabel}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-2.5 font-bold ${
              breakfastIncluded
                ? 'text-base text-[#2E6B47] sm:text-lg'
                : 'text-xs text-[#685F58] sm:text-sm'
            }`}
          >
            {breakfastIncluded && (
              <span
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#2E6B47]/25 bg-[#2E6B47]/12 text-[#2E6B47]"
                aria-hidden="true"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-5 w-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M17 8h1a4 4 0 1 1 0 8h-1" />
                  <path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z" />
                  <line x1="6" y1="2" x2="6" y2="4" />
                  <line x1="10" y1="2" x2="10" y2="4" />
                  <line x1="14" y1="2" x2="14" y2="4" />
                </svg>
              </span>
            )}
            <span>
              {breakfastIncluded
                ? t.approvedBreakfastIncluded
                : t.approvedBreakfastNotIncluded}
            </span>
          </span>
        </div>
      )}

      {/* Custom Welcome Message & Optional Reception Gift Dedication */}
      <div className="mt-5 rounded-2xl border border-[#2C2C2C]/10 bg-[#F4EFEA] p-4 text-start sm:p-5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#8C5338]">
          <MessageSquareQuote className="h-4 w-4" aria-hidden="true" />
          <span>{t.approvedWelcomeLabel}</span>
        </div>
        <p className="mt-2 whitespace-pre-line text-sm font-bold leading-relaxed text-[#2C2C2C] sm:text-base">
          {welcomeMessage}
        </p>

        {giftNote && (
          <div className="mt-3.5 border-t border-[#8C5338]/18 pt-3">
            <div className="flex items-center gap-2 text-xs font-bold" style={{ color: palette.accent }}>
              <span
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-current/25 bg-white/70"
                aria-hidden="true"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z" />
                </svg>
              </span>
              <span>{t.keepsakeGiftLabel}</span>
            </div>
            <p className="mt-1.5 whitespace-pre-line text-xs font-semibold leading-relaxed text-[#2C2C2C] sm:text-sm">
              {giftNote}
            </p>
          </div>
        )}
      </div>

      {/* Optional Event/Trend Image centered cleanly between Welcome/Gift and Loyalty/Stay Guidelines */}
      {cardBadgeImage && (
        <div className="my-4 flex items-center justify-center">
          <div
            className={`shrink-0 overflow-hidden border-2 bg-[#FFFFFF] shadow-sm ${
              cardBadgeShape === 'circle'
                ? 'h-24 w-24 rounded-full'
                : cardBadgeShape === 'rectangle'
                  ? 'h-24 w-44 rounded-2xl'
                  : 'h-24 w-24 rounded-2xl'
            }`}
            style={{ borderColor: palette.gold }}
          >
            <img
              src={cardBadgeImage}
              alt={t.hotelBadgePreviewAlt}
              className="h-full w-full object-cover"
            />
          </div>
        </div>
      )}

      {/* Reception-Only Loyalty Card Box (10% discount · 3 uses · Open validity) */}
      {issuedLoyaltyCode && (
        <div
          className={`${cardBadgeImage ? '' : 'mt-4 '}rounded-2xl border-2 p-4 text-start sm:p-5 ${
            isLoyaltyRevoked
              ? 'border-[#9E3B33]/35 bg-[#9E3B33]/6'
              : 'border-[#2E6B47]/35 bg-[#2E6B47]/8'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p
                className={`m-0 text-sm font-extrabold sm:text-base ${
                  isLoyaltyRevoked ? 'text-[#9E3B33]' : 'text-[#2E6B47]'
                }`}
              >
                ★ {t.loyaltyCardTitle}
              </p>
              <p className="mt-0.5 text-xs font-semibold text-[#685F58]">
                {t.loyaltyCardSubtitle}
              </p>
            </div>
            <span
              className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums ${
                !isLoyaltyRevoked && loyaltyRemainingUses > 0
                  ? 'border-[#2E6B47]/30 bg-[#FFFFFF] text-[#2E6B47]'
                  : 'border-[#9E3B33]/30 bg-[#9E3B33]/10 text-[#9E3B33]'
              }`}
            >
              {isLoyaltyRevoked
                ? t.loyaltyCardRevokedBadge
                : loyaltyRemainingUses > 0
                  ? `${t.loyaltyCardRemainingLabel}: ${loyaltyRemainingUses} ${t.loyaltyCardUsesOf} ${issuedLoyaltyMaxUses}`
                  : t.loyaltyCardExhaustedBadge}
            </span>
          </div>

          <div
            className={`mt-3 rounded-xl border bg-[#FFFFFF] px-3.5 py-2.5 text-center ${
              isLoyaltyRevoked ? 'border-[#9E3B33]/25' : 'border-[#2E6B47]/25'
            }`}
          >
            <span className="block text-[11px] font-semibold text-[#685F58]">
              {t.loyaltyCardCodeLabel}
            </span>
            <span
              className={`ltr-field mt-0.5 block font-mono text-lg font-extrabold tracking-wider ${
                isLoyaltyRevoked ? 'line-through text-[#9E3B33]' : 'text-[#2E6B47]'
              }`}
            >
              {issuedLoyaltyCode}
            </span>
          </div>

          {!isLoyaltyRevoked && loyaltyTierPrices.length > 0 && (
            <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
              {loyaltyTierPrices.map((price, idx) => {
                const isUsed = idx < loyaltyUsedCount;
                const isNext = idx === nextTierIndex;
                return (
                  <div
                    key={idx}
                    className={`rounded-xl border px-2 py-2.5 ${
                      isNext
                        ? 'border-[#2E6B47] bg-[#FFFFFF] shadow-xs'
                        : isUsed
                          ? 'border-[#2C2C2C]/10 bg-[#F4EFEA]/80 opacity-60'
                          : 'border-[#C58B6D]/30 bg-[#FFFFFF]/90'
                    }`}
                  >
                    <span className="block text-[11px] font-bold text-[#685F58]">
                      {tierLabels[idx] ?? `#${idx + 1}`}
                    </span>
                    <span
                      className={`tabular-nums mt-0.5 block text-sm font-extrabold sm:text-base ${
                        isUsed
                          ? 'line-through text-[#685F58]'
                          : isNext
                            ? 'text-[#2E6B47]'
                            : 'text-[#8C5338]'
                      }`}
                    >
                      {formatCurrencyPrice(price, lang)}
                    </span>
                    <span className="mt-0.5 block text-[10px] font-semibold text-[#685F58]">
                      {isUsed
                        ? t.loyaltyCardTierUsedTag
                        : isNext
                          ? `${t.loyaltyCardPerNight} · ${t.loyaltyCardTierNextTag}`
                          : t.loyaltyCardPerNight}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {!isLoyaltyRevoked && loyaltyRemainingUses > 0 && (
            <>
              <p className="mt-2.5 text-xs leading-relaxed text-[#2C2C2C]">
                {t.loyaltyCardShareHint}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleShareLoyaltyCard()}
                  className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#2C2C2C] px-4 py-2 text-xs font-bold text-[#FAF7F2] transition-colors hover:bg-[#2C2C2C]/90 sm:text-sm"
                >
                  <span>{t.loyaltyCardShareBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyLoyaltyCode()}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#2E6B47]/35 bg-[#FFFFFF] px-4 py-2 text-xs font-bold text-[#2E6B47] transition-colors hover:bg-[#2E6B47]/10 sm:text-sm"
                >
                  <span>{t.loyaltyCardCopyBtn}</span>
                </button>
              </div>
            </>
          )}

          {loyaltyFeedback && (
            <p
              role="status"
              className="mt-2 mb-0 text-center text-xs font-bold text-[#2E6B47]"
            >
              {loyaltyFeedback}
            </p>
          )}
        </div>
      )}

      {/* Important Stay Guidelines (with crisp visible icons above action buttons) */}
      <ul
        className={`${cardBadgeImage && !issuedLoyaltyCode ? '' : 'mt-4 '}space-y-2.5 rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4 text-start sm:p-5`}
      >
        <li className="flex items-center gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#8C5338]/25 bg-[#E8A588]/20 text-[#8C5338]"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="4" y="11" width="16" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
              <circle cx="12" cy="16" r="1.2" fill="currentColor" stroke="none" />
            </svg>
          </span>
          <span className="text-xs font-bold leading-snug text-[#2C2C2C] sm:text-sm">
            {t.approvedRuleManualLock}
          </span>
        </li>

        <li className="flex items-center gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#9E3B33]/25 bg-[#9E3B33]/10 text-[#9E3B33]"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="9.5" />
              <path d="M6.5 14h8.5" />
              <path d="M17.5 14h1" />
              <path d="M16 11.2c0-1.1.8-1.5.8-2.4" />
              <line x1="5.3" y1="5.3" x2="18.7" y2="18.7" />
            </svg>
          </span>
          <span className="text-xs font-bold leading-snug text-[#2C2C2C] sm:text-sm">
            {t.approvedRuleNoSmoking}
          </span>
        </li>

        <li className="flex items-center gap-3">
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#2E6B47]/25 bg-[#2E6B47]/10 text-[#2E6B47]"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
          </span>
          <span className="text-xs font-bold leading-snug text-[#2C2C2C] sm:text-sm">
            {t.approvedRuleCheckoutTime}
          </span>
        </li>
      </ul>

      {savedNotice && (
        <div
          role="status"
          className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-[#2E6B47]/30 bg-[#2E6B47]/10 px-3.5 py-2.5 text-xs font-semibold text-[#2E6B47]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{savedNotice}</span>
        </div>
      )}

      {imageError && (
        <div
          role="alert"
          className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3.5 py-2.5 text-xs font-semibold text-[#9E3B33]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{imageError}</span>
        </div>
      )}

      {/* Single Green Save Check-In Keepsake Card (9:16) Button */}
      <div className="mt-6 flex items-center justify-center">
        <button
          type="button"
          disabled={savingImage}
          onClick={handleSaveApprovalImage}
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#2E6B47]/35 bg-[#2E6B47] px-6 py-2.5 text-sm font-bold text-[#FAF7F2] transition-colors hover:bg-[#2E6B47]/90 disabled:opacity-60"
        >
          {savingImage ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <ImageDown className="h-4 w-4" aria-hidden="true" />
          )}
          <span>
            {savingImage ? t.savingApprovalImageButton : t.saveApprovalImageButton}
          </span>
        </button>
      </div>
    </section>
  );
}
