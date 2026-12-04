import type { TranslationKeys } from '../i18n/ar';
import type { Language } from '../types/guest';
import type { HotelEfficiencyStats } from '../utils/hotelStats';

interface HotelEfficiencyStatsProps {
  stats: HotelEfficiencyStats;
  lang: Language;
  t: TranslationKeys;
  loading?: boolean;
  compact?: boolean;
  className?: string;
}

export function HotelEfficiencyStatsBar({
  stats,
  lang,
  t,
  loading = false,
  compact = false,
  className = '',
}: HotelEfficiencyStatsProps) {
  const locale = lang === 'ar' ? 'ar-SA' : 'en-US';
  const formatCount = (val: number) => val.toLocaleString(locale);
  const formatAmount = (val: number) =>
    val.toLocaleString(locale, {
      minimumFractionDigits: Number.isInteger(val) ? 0 : 2,
      maximumFractionDigits: 2,
    });

  const items = [
    {
      key: 'loyaltyUses',
      label: t.hotelStatLoyaltyUses,
      value: formatCount(stats.loyaltyUsesCount),
      unit: null as string | null,
      valueColor: 'text-[#8C5338]',
    },
    {
      key: 'appUses',
      label: t.hotelStatAppUses,
      value: formatCount(stats.appUsesCount),
      unit: null as string | null,
      valueColor: 'text-[#2C2C2C]',
    },
    {
      key: 'guestsCount',
      label: t.hotelStatGuestsCount,
      value: formatCount(stats.guestsCount),
      unit: null as string | null,
      valueColor: 'text-[#2C2C2C]',
    },
    {
      key: 'loyaltyAmount',
      label: t.hotelStatLoyaltyAmount,
      value: formatAmount(stats.loyaltyTotalAmount),
      unit: t.shiftReportCurrencyUnit,
      valueColor: 'text-[#2E6B47]',
    },
  ];

  return (
    <dl
      aria-label={t.hotelStatsRegionLabel}
      className={`grid items-stretch ${
        compact ? 'grid-cols-2 gap-1.5' : 'grid-cols-2 gap-2 sm:grid-cols-4'
      } ${className}`.trim()}
    >
      {items.map((item) => (
        <div
          key={item.key}
          className={`flex h-full min-w-0 flex-col justify-between border border-[#2C2C2C]/10 bg-[#FFFFFF] text-center shadow-[0_1px_2px_rgba(44,44,44,0.04)] ${
            compact ? 'rounded-xl px-2 py-1.5' : 'rounded-2xl px-2.5 py-2'
          }`}
        >
          <dt
            className={`flex items-center justify-center text-balance font-semibold leading-snug text-[#685F58] ${
              compact
                ? 'min-h-[18px] text-[10px]'
                : 'min-h-[28px] text-[10px] leading-[1.35] sm:text-[10.5px]'
            }`}
          >
            {item.label}
          </dt>
          <dd
            className={`flex items-baseline justify-center gap-1 border-t border-[#2C2C2C]/8 tabular-nums font-extrabold leading-none tracking-tight ${
              compact ? 'mt-1 pt-1 text-sm' : 'mt-1.5 pt-1.5 text-base sm:text-lg'
            } ${item.valueColor}`}
          >
            {loading ? (
              <span
                aria-hidden="true"
                className="inline-block h-4 w-10 animate-pulse rounded bg-[#2C2C2C]/10"
              />
            ) : (
              <>
                <span className="truncate">{item.value}</span>
                {item.unit && (
                  <span className="shrink-0 text-[10px] font-bold text-[#685F58]">
                    {item.unit}
                  </span>
                )}
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
