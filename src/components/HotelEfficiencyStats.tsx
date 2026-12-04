import type { TranslationKeys } from '../i18n/ar';
import type { Language } from '../types/guest';
import type { HotelEfficiencyStats } from '../utils/hotelStats';

interface HotelEfficiencyStatsProps {
  stats: HotelEfficiencyStats;
  lang: Language;
  t: TranslationKeys;
  loading?: boolean;
  className?: string;
}

export function HotelEfficiencyStatsBar({
  stats,
  lang,
  t,
  loading = false,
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
      className={`grid grid-cols-2 items-stretch gap-2 sm:grid-cols-4 ${className}`.trim()}
    >
      {items.map((item) => (
        <div
          key={item.key}
          className="flex h-full min-w-0 flex-col justify-between rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] px-2.5 py-2 text-center shadow-[0_1px_2px_rgba(44,44,44,0.04)]"
        >
          <dt className="flex min-h-[28px] items-center justify-center text-balance text-[10px] font-semibold leading-[1.35] text-[#685F58] sm:text-[10.5px]">
            {item.label}
          </dt>
          <dd
            className={`mt-1.5 flex items-baseline justify-center gap-1 border-t border-[#2C2C2C]/8 pt-1.5 tabular-nums text-base font-extrabold leading-none tracking-tight sm:text-lg ${item.valueColor}`}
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
