import { useMemo, useRef, useState } from 'react';
import type { TranslationKeys } from '../i18n/ar';
import type { Language } from '../types/guest';
import {
  expandRoomRange,
  groupRoomsIntoRanges,
  MAX_HOTEL_ROOMS,
  MAX_ROOM_RANGE_SPAN,
  mergeHotelRooms,
  removeHotelRooms,
  sanitizeRoomNumericInput,
} from '../utils/hotelRooms';

interface HotelRoomsRangeEditorProps {
  rooms: string[];
  onChange: (nextRooms: string[]) => void;
  t: TranslationKeys;
  lang: Language;
  idPrefix: string;
  disabled?: boolean;
  hideTitle?: boolean;
}

export function HotelRoomsRangeEditor({
  rooms,
  onChange,
  t,
  lang,
  idPrefix,
  disabled = false,
  hideTitle = false,
}: HotelRoomsRangeEditorProps) {
  const [fromValue, setFromValue] = useState('');
  const [toValue, setToValue] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showIndividual, setShowIndividual] = useState(false);

  const fromInputRef = useRef<HTMLInputElement | null>(null);
  const toInputRef = useRef<HTMLInputElement | null>(null);

  const rangeGroups = useMemo(() => groupRoomsIntoRanges(rooms), [rooms]);

  const handleAddRange = () => {
    if (disabled) return;
    setErrorMsg(null);

    const expanded = expandRoomRange(fromValue, toValue);
    if (!expanded.ok) {
      if (expanded.reason === 'invalid_from') {
        setErrorMsg(t.hotelRoomsErrInvalidFrom);
      } else if (expanded.reason === 'invalid_to') {
        setErrorMsg(t.hotelRoomsErrInvalidTo);
      } else if (expanded.reason === 'reversed_range') {
        setErrorMsg(t.hotelRoomsErrReversedRange);
      } else {
        setErrorMsg(
          t.hotelRoomsErrRangeTooLarge.replace('{max}', String(MAX_ROOM_RANGE_SPAN))
        );
      }
      return;
    }

    const merged = mergeHotelRooms(rooms, expanded.rooms);
    if (merged.overflow) {
      setErrorMsg(
        t.hotelRoomsErrMaxTotal.replace('{max}', String(MAX_HOTEL_ROOMS))
      );
      if (merged.addedCount === 0) {
        return;
      }
    }

    onChange(merged.rooms);
    setFromValue('');
    setToValue('');
    fromInputRef.current?.focus();
  };

  const handleRemoveGroup = (groupRooms: string[]) => {
    if (disabled) return;
    setErrorMsg(null);
    onChange(removeHotelRooms(rooms, groupRooms));
  };

  const handleRemoveSingleRoom = (roomNumber: string) => {
    if (disabled) return;
    setErrorMsg(null);
    onChange(removeHotelRooms(rooms, [roomNumber]));
  };

  const handleClearAll = () => {
    if (disabled) return;
    setErrorMsg(null);
    setShowIndividual(false);
    onChange([]);
  };

  const fromId = `${idPrefix}-rooms-from`;
  const toId = `${idPrefix}-rooms-to`;
  const countUnit =
    lang === 'ar'
      ? t.hotelRoomsCountUnit
      : rooms.length === 1
        ? t.hotelRoomsCountUnitSingle
        : t.hotelRoomsCountUnit;

  return (
    <div className="rounded-2xl border border-[#2C2C2C]/12 bg-[#F8F4EE] p-3.5 sm:p-4">
      {(!hideTitle || rooms.length > 0) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {!hideTitle ? (
            <span className="text-sm font-bold text-[#2C2C2C]">
              {t.hotelRoomsFieldTitle}
            </span>
          ) : (
            <span className="text-xs font-semibold text-[#685F58]">
              {t.hotelRoomsHelperHint}
            </span>
          )}
          {rooms.length > 0 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={disabled}
                onClick={() => setShowIndividual((prev) => !prev)}
                className="whitespace-nowrap rounded-lg border border-[#2C2C2C]/15 bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#8C5338] hover:bg-[#E8A588]/15 disabled:opacity-50"
              >
                {showIndividual ? t.hotelRoomsHideListBtn : t.hotelRoomsShowListBtn}
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={handleClearAll}
                className="whitespace-nowrap rounded-lg border border-[#9E3B33]/25 bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#9E3B33] hover:bg-[#9E3B33]/10 disabled:opacity-50"
              >
                {t.hotelRoomsClearAllBtn}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Row 1: From (من) & To (إلى) — always spacious 2-column row */}
      <div className="grid grid-cols-2 gap-2.5">
        <div>
          <label
            htmlFor={fromId}
            className="mb-1 block text-xs font-semibold text-[#2C2C2C]"
          >
            {t.hotelRoomsFromLabel}
          </label>
          <input
            ref={fromInputRef}
            id={fromId}
            type="text"
            inputMode="numeric"
            dir="ltr"
            disabled={disabled}
            value={fromValue}
            onChange={(e) => {
              setFromValue(sanitizeRoomNumericInput(e.target.value));
              setErrorMsg(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (toValue.trim()) {
                  handleAddRange();
                } else {
                  toInputRef.current?.focus();
                }
              }
            }}
            placeholder={t.hotelRoomsFromPlaceholder}
            aria-label={t.hotelRoomsFromLabel}
            className="ltr-field tabular-nums min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 py-2 text-center text-sm font-bold text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D] disabled:opacity-60"
          />
        </div>

        <div>
          <label
            htmlFor={toId}
            className="mb-1 block text-xs font-semibold text-[#2C2C2C]"
          >
            {t.hotelRoomsToLabel}
          </label>
          <input
            ref={toInputRef}
            id={toId}
            type="text"
            inputMode="numeric"
            dir="ltr"
            disabled={disabled}
            value={toValue}
            onChange={(e) => {
              setToValue(sanitizeRoomNumericInput(e.target.value));
              setErrorMsg(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddRange();
              }
            }}
            placeholder={t.hotelRoomsToPlaceholder}
            aria-label={t.hotelRoomsToLabel}
            className="ltr-field tabular-nums min-h-[44px] w-full rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-3 py-2 text-center text-sm font-bold text-[#2C2C2C] focus:outline-none focus:ring-2 focus:ring-[#C58B6D] disabled:opacity-60"
          />
        </div>
      </div>

      {/* Row 2: Add Button (+ أضف الغرف) & Running Total Counter (عدد الغرف المضافة) */}
      <div className="mt-2.5 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          disabled={disabled}
          onClick={handleAddRange}
          className="inline-flex min-h-[48px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#2C2C2C] px-3 py-2 text-sm font-bold text-[#FAF7F2] shadow-sm transition-all hover:bg-[#2C2C2C]/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C58B6D] disabled:opacity-55"
        >
          <span className="text-base font-black leading-none text-[#E8A588]" aria-hidden="true">
            +
          </span>
          <span>{t.hotelRoomsAddButton}</span>
        </button>

        <div
          role="status"
          aria-live="polite"
          className="flex min-h-[48px] w-full flex-col items-center justify-center rounded-xl border border-[#C58B6D]/40 bg-[#FFFFFF] px-2.5 py-1.5 text-center"
        >
          <span className="whitespace-nowrap text-[11px] font-semibold leading-tight text-[#685F58]">
            {t.hotelRoomsAddedCountLabel}
          </span>
          <div className="mt-0.5 flex items-baseline justify-center gap-1 leading-tight">
            <span
              dir="ltr"
              className="tabular-nums text-sm font-extrabold text-[#2C2C2C]"
            >
              {rooms.length}
            </span>
            <span className="text-xs font-semibold text-[#685F58]">
              {countUnit}
            </span>
          </div>
        </div>
      </div>

      {!hideTitle && (
        <p className="mt-2 text-xs text-[#685F58]">
          {t.hotelRoomsHelperHint}
        </p>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="mt-2.5 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3 py-2 text-xs font-semibold text-[#9E3B33]"
        >
          {errorMsg}
        </div>
      )}

      {/* Compact added range summary chips */}
      {rangeGroups.length > 0 && (
        <div className="mt-3 border-t border-[#2C2C2C]/10 pt-3">
          <div className="flex flex-wrap gap-1.5">
            {rangeGroups.map((group) => {
              const label =
                group.start === group.end
                  ? group.start
                  : `${group.start} – ${group.end}`;
              return (
                <span
                  key={`${group.start}-${group.end}`}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#2C2C2C]/15 bg-[#FFFFFF] px-2.5 py-1 text-xs font-bold text-[#2C2C2C]"
                >
                  <span dir="ltr" className="tabular-nums">
                    {label}
                  </span>
                  {group.count > 1 && (
                    <span
                      dir="ltr"
                      className="tabular-nums rounded-md bg-[#F4EFEA] px-1.5 py-0.5 text-[11px] font-semibold text-[#8C5338]"
                    >
                      ({group.count})
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => handleRemoveGroup(group.rooms)}
                    aria-label={`${t.hotelRoomsRemoveRangeAria} ${label}`}
                    className="ms-0.5 inline-flex h-5 w-5 items-center justify-center rounded-md text-xs font-bold text-[#9E3B33] hover:bg-[#9E3B33]/10 disabled:opacity-40"
                  >
                    ×
                  </button>
                </span>
              );
            })}
          </div>

          {showIndividual && (
            <div className="mt-2.5 max-h-40 overflow-y-auto rounded-xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-2.5">
              <div className="flex flex-wrap gap-1.5">
                {rooms.map((roomNumber) => (
                  <span
                    key={roomNumber}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#2C2C2C]/12 bg-[#FAF7F2] px-2 py-0.5 text-xs font-semibold text-[#2C2C2C]"
                  >
                    <span dir="ltr" className="tabular-nums">
                      {roomNumber}
                    </span>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handleRemoveSingleRoom(roomNumber)}
                      aria-label={`${t.hotelRoomsRemoveSingleAria} ${roomNumber}`}
                      className="text-xs font-bold text-[#9E3B33] hover:opacity-75 disabled:opacity-40"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
