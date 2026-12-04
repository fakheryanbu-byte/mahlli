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
  t,
  loading = false,
  compact = false,
  className = '',
}: HotelEfficiencyStatsProps) {
  const formatCount = (val: number) => val.toLocaleString('en-US');
  const formatAmount = (val: number) =>
    val.toLocaleString('en-US', {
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
        compact ? 'grid-cols-2 gap-1.5' : 'grid-cols-2 gap-2.5 sm:grid-cols-4'
      } ${className}`.trim()}
    >
      {items.map((item) => (
        <div
          key={item.key}
          className={`flex h-full min-w-0 flex-col justify-between border border-[#2C2C2C]/10 bg-[#FFFFFF] text-center shadow-[0_1px_2px_rgba(44,44,44,0.04)] ${
            compact ? 'rounded-xl px-2 py-2' : 'rounded-2xl px-3 py-2.5'
          }`}
        >
          <dt
            className={`flex items-center justify-center text-balance font-semibold leading-snug text-[#685F58] ${
              compact
                ? 'min-h-[18px] text-[10.5px]'
                : 'min-h-[22px] text-xs'
            }`}
          >
            {item.label}
          </dt>
          <dd
            className={`flex flex-wrap items-baseline justify-center gap-x-1 gap-y-0.5 border-t border-[#2C2C2C]/8 tabular-nums font-extrabold leading-tight tracking-tight ${
              compact ? 'mt-1.5 pt-1.5 text-sm' : 'mt-2 pt-2 text-lg sm:text-xl'
            } ${item.valueColor}`}
          >
            {loading ? (
              <span
                aria-hidden="true"
                className="inline-block h-4 w-12 animate-pulse rounded bg-[#2C2C2C]/10"
              />
            ) : (
              <>
                <span className="ltr-field whitespace-nowrap">{item.value}</span>
                {item.unit && (
                  <span
                    className={`shrink-0 font-bold text-[#685F58] ${
                      compact ? 'text-[10px]' : 'text-xs'
                    }`}
                  >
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
