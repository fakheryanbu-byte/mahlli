import { useRef, useState, type ChangeEvent } from 'react';
import { AlertCircle } from 'lucide-react';
import type { TranslationKeys } from '../i18n/ar';
import type {
  CompanionGuest,
  DocumentType,
  ExtractedDocumentData,
  SexType,
} from '../types/guest';
import {
  applyExtractedDataToCompanion,
  DEFAULT_SAUDI_NATIONALITY,
  getFieldVisibility,
  isSaudiOnlyDocumentType,
  normalizeDateInput,
  normalizeMobileInput,
  supportsSeparateCompanions,
  switchCompanionDocumentType,
  toAsciiDigits,
  validateCompanionGuest,
} from '../utils/documentRules';
import {
  isSupportedImageFile,
  MAX_IMAGE_BYTES,
  prepareImageForUpload,
} from '../utils/imageUtils';
import { PhoneNumberInput } from './PhoneNumberInput';

interface CompanionReadStatus {
  isReading: boolean;
  readSucceeded: boolean;
  readError: string | null;
  warnings: string[];
  unreadableFields: string[];
  locked: Partial<Record<keyof CompanionGuest, boolean>>;
}

interface CompanionsSectionProps {
  primaryDocumentType: DocumentType;
  companions: CompanionGuest[];
  attemptedSubmit: boolean;
  onAddCompanion: () => void;
  onUpdateCompanion: (companionId: string, next: CompanionGuest) => void;
  onRemoveCompanion: (companionId: string) => void;
  t: TranslationKeys;
}

const EMPTY_STATUS: CompanionReadStatus = {
  isReading: false,
  readSucceeded: false,
  readError: null,
  warnings: [],
  unreadableFields: [],
  locked: {},
};

export function CompanionsSection({
  primaryDocumentType,
  companions,
  attemptedSubmit,
  onAddCompanion,
  onUpdateCompanion,
  onRemoveCompanion,
  t,
}: CompanionsSectionProps) {
  const [statusById, setStatusById] = useState<Record<string, CompanionReadStatus>>({});

  const fileInputsRef = useRef<Record<string, HTMLInputElement | null>>({});

  if (!supportsSeparateCompanions(primaryDocumentType)) {
    return null;
  }

  const updateStatus = (
    companionId: string,
    updater: (prev: CompanionReadStatus) => CompanionReadStatus
  ) => {
    setStatusById((prev) => ({
      ...prev,
      [companionId]: updater(prev[companionId] ?? EMPTY_STATUS),
    }));
  };

  const handleSelectCompanionFile =
    (companion: CompanionGuest) => async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;

      if (!isSupportedImageFile(file)) {
        updateStatus(companion.id, (prev) => ({
          ...prev,
          readError: t.errInvalidFileType,
          readSucceeded: false,
        }));
        return;
      }

      if (file.size > MAX_IMAGE_BYTES) {
        updateStatus(companion.id, (prev) => ({
          ...prev,
          readError: t.errFileTooLarge,
          readSucceeded: false,
        }));
        return;
      }

      updateStatus(companion.id, (prev) => ({
        ...prev,
        isReading: true,
        readError: null,
        warnings: [],
        unreadableFields: [],
      }));

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 45000);

      try {
        const prepared = await prepareImageForUpload(file);
        const response = await fetch('/api/analyze-document', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            images: [{ mimeType: prepared.mimeType, base64: prepared.base64 }],
          }),
          signal: controller.signal,
        });

        if (response.status === 413) {
          updateStatus(companion.id, (prev) => ({
            ...prev,
            isReading: false,
            readError: t.errFileTooLarge,
          }));
          return;
        }

        const contentType = response.headers.get('content-type') ?? '';
        if (!contentType.includes('application/json')) {
          updateStatus(companion.id, (prev) => ({
            ...prev,
            isReading: false,
            readError: t.errServerFailed,
          }));
          return;
        }

        const payload = (await response.json().catch(() => null)) as
          | { data?: ExtractedDocumentData; code?: string }
          | null;

        if (!response.ok || !payload || !payload.data || typeof payload.data !== 'object') {
          let errMsg = t.errServerFailed;
          if (payload?.code === 'FILE_TOO_LARGE') errMsg = t.errFileTooLarge;
          else if (payload?.code === 'GEMINI_QUOTA_EXCEEDED') errMsg = t.errGeminiQuotaExceeded;
          else if (response.status === 429 || payload?.code === 'RATE_LIMITED') {
            errMsg = t.errRateLimited;
          } else if (payload?.code === 'GEMINI_NOT_CONFIGURED') {
            errMsg = t.errGeminiNotConfigured;
          } else if (payload?.code === 'GEMINI_AUTH_ERROR') {
            errMsg = t.errGeminiAuth;
          }
          updateStatus(companion.id, (prev) => ({
            ...prev,
            isReading: false,
            readError: errMsg,
          }));
          return;
        }

        const extracted = payload.data;
        const nextCompanion = applyExtractedDataToCompanion(companion, extracted);
        onUpdateCompanion(companion.id, nextCompanion);

        const nextLocked: Partial<Record<keyof CompanionGuest, boolean>> = {
          documentType:
            extracted.documentType !== 'unknown' && extracted.documentType !== 'family_register',
          fullName: Boolean(extracted.fullName?.trim()),
          documentNumber: Boolean(extracted.documentNumber?.trim()),
          nationality:
            isSaudiOnlyDocumentType(nextCompanion.documentType) ||
            Boolean(extracted.nationality?.trim()),
          sex: Boolean(extracted.sex),
          dateOfBirth: Boolean(extracted.dateOfBirth?.trim()),
          expiryDate: Boolean(extracted.expiryDate?.trim()),
          versionNumber: Boolean(extracted.versionNumber?.trim()),
        };

        updateStatus(companion.id, () => ({
          isReading: false,
          readSucceeded: true,
          readError: null,
          warnings: Array.isArray(extracted.warnings) ? extracted.warnings : [],
          unreadableFields: Array.isArray(extracted.unreadableFields)
            ? extracted.unreadableFields
            : [],
          locked: nextLocked,
        }));
      } catch {
        updateStatus(companion.id, (prev) => ({
          ...prev,
          isReading: false,
          readError: t.errServerFailed,
        }));
      } finally {
        window.clearTimeout(timeoutId);
      }
    };

  const handleRemove = (companionId: string) => {
    setStatusById((prev) => {
      const next = { ...prev };
      delete next[companionId];
      return next;
    });
    onRemoveCompanion(companionId);
  };

  return (
    <section
      aria-labelledby="companions-section-title"
      className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-4 shadow-[var(--shadow-card)] sm:rounded-3xl sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2
            id="companions-section-title"
            className="text-lg font-bold text-[#2C2C2C] sm:text-xl"
          >
            {t.companionsSectionTitle}
          </h2>
          <p className="m-0 mt-1 text-xs leading-relaxed text-[#685F58] sm:text-sm">
            {t.companionsSectionHint}
          </p>
        </div>

        <button
          type="button"
          onClick={onAddCompanion}
          className="inline-flex min-h-[46px] shrink-0 items-center justify-center gap-2 rounded-2xl bg-[#2C2C2C] px-4 py-2.5 text-xs font-bold text-[#FAF7F2] transition-all hover:bg-[#2C2C2C]/90 active:scale-[0.99] sm:text-sm"
        >
          <span>+ {t.companionsAddButton}</span>
        </button>
      </div>

      {companions.length > 0 && (
        <div className="mt-5 space-y-5">
          {companions.map((companion, idx) => {
            const status = statusById[companion.id] ?? EMPTY_STATUS;
            const vis = getFieldVisibility(companion.documentType);
            const isSaudiAuto = isSaudiOnlyDocumentType(companion.documentType);
            const effectiveNationality = isSaudiAuto
              ? DEFAULT_SAUDI_NATIONALITY
              : companion.nationality;
            const isNationalityLocked = isSaudiAuto || Boolean(status.locked.nationality);

            const compValidation = validateCompanionGuest(companion);
            const showErrors =
              attemptedSubmit || status.readSucceeded || companion.documentType !== 'unknown';
            const missingSet = new Set(showErrors ? compValidation.missingFields : []);

            const inputClass = (fieldKey: string, isLocked = false) =>
              `min-h-[46px] w-full min-w-0 max-w-full rounded-xl border px-3 py-2 text-base text-[#2C2C2C] transition-colors sm:px-3.5 sm:text-sm ${
                isLocked
                  ? 'cursor-default border-[#2C2C2C]/10 bg-[#F4EFEA]/85 focus:outline-none'
                  : missingSet.has(fieldKey)
                    ? 'border-[#C58B6D] bg-[#E8A588]/15 focus:outline-none focus:ring-2 focus:ring-[#C58B6D]'
                    : 'border-[#2C2C2C]/15 bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#C58B6D]'
              }`;

            const renderLabel = (label: string, fieldKey: string, required = false) => (
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-[#2C2C2C] sm:text-sm">
                  {label}
                  {required && <span className="ms-1 text-[#8C5338]">{t.requiredMark}</span>}
                </label>
                {missingSet.has(fieldKey) && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#8C5338]">
                    <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.missingBadge}</span>
                  </span>
                )}
              </div>
            );

            return (
              <div
                key={companion.id}
                className="rounded-2xl border border-[#2C2C2C]/12 bg-[#FFFFFF]/70 p-4 sm:p-5"
              >
                {/* Companion Header */}
                <div className="mb-4 flex items-center justify-between gap-2 border-b border-[#2C2C2C]/10 pb-3">
                  <span className="inline-flex items-center rounded-xl bg-[#2C2C2C] px-3 py-1 text-xs font-bold text-[#FAF7F2]">
                    {t.companionsItemTitlePrefix} {idx + 1}
                  </span>

                  <button
                    type="button"
                    onClick={() => handleRemove(companion.id)}
                    disabled={status.isReading}
                    className="inline-flex min-h-[40px] items-center rounded-xl px-3 py-1.5 text-xs font-semibold text-[#9E3B33] transition-colors hover:bg-[#9E3B33]/10 disabled:opacity-50"
                  >
                    {t.companionsRemoveButton}
                  </button>
                </div>

                {/* Direct Native Image Picker Input (Take Photo / Photo Library / Choose File) */}
                <input
                  ref={(el) => {
                    fileInputsRef.current[companion.id] = el;
                  }}
                  type="file"
                  accept="image/*"
                  onChange={handleSelectCompanionFile(companion)}
                  className="hidden"
                  aria-hidden="true"
                />

                {/* Step 1: Companion Document Reading */}
                <div className="mb-4 space-y-2.5">
                  <button
                    type="button"
                    disabled={status.isReading}
                    onClick={() => fileInputsRef.current[companion.id]?.click()}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2C2C2C] px-4 py-2.5 text-sm font-semibold text-[#FAF7F2] transition-all hover:bg-[#2C2C2C]/90 active:scale-[0.99] disabled:opacity-50"
                  >
                    <span>
                      {status.isReading ? t.readingDocument : t.companionsReadDocButton}
                    </span>
                  </button>

                  {status.isReading && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="rounded-xl border border-[#C58B6D]/40 bg-[#E8A588]/20 px-3.5 py-2.5 text-xs font-semibold text-[#2C2C2C]"
                    >
                      {t.readingDocument}
                    </div>
                  )}

                  {!status.isReading && status.readSucceeded && !status.readError && (
                    <div
                      role="status"
                      className="rounded-xl border border-[#2E6B47]/25 bg-[#2E6B47]/10 px-3.5 py-2.5 text-xs font-semibold text-[#2C2C2C]"
                    >
                      {t.readingComplete}
                    </div>
                  )}

                  {!status.isReading && status.readError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/10 px-3.5 py-2.5 text-xs font-semibold text-[#9E3B33]"
                    >
                      {status.readError}
                    </div>
                  )}
                </div>

                {/* Step 2: Companion Details (same fields & conditional rules as primary guest) */}
                <div className="space-y-3.5">
                  {/* Document Type */}
                  <div>
                    {renderLabel(t.fieldDocumentType, 'documentType', true)}
                    <select
                      value={companion.documentType}
                      disabled={Boolean(status.locked.documentType)}
                      onChange={(e) => {
                        if (!status.locked.documentType) {
                          onUpdateCompanion(
                            companion.id,
                            switchCompanionDocumentType(
                              companion,
                              e.target.value as DocumentType
                            )
                          );
                        }
                      }}
                      className={inputClass('documentType', Boolean(status.locked.documentType))}
                    >
                      <option value="unknown">{t.docTypes.unknown}</option>
                      <option value="iqama">{t.docTypes.iqama}</option>
                      <option value="passport">{t.docTypes.passport}</option>
                      <option value="national_id">{t.docTypes.national_id}</option>
                    </select>
                  </div>

                  {/* Full Name */}
                  <div>
                    {renderLabel(t.fieldFullName, 'fullName', true)}
                    <input
                      type="text"
                      value={companion.fullName}
                      readOnly={Boolean(status.locked.fullName)}
                      aria-readonly={Boolean(status.locked.fullName)}
                      onChange={(e) => {
                        if (!status.locked.fullName) {
                          onUpdateCompanion(companion.id, {
                            ...companion,
                            fullName: e.target.value,
                          });
                        }
                      }}
                      placeholder={t.fieldFullNamePlaceholder}
                      className={inputClass('fullName', Boolean(status.locked.fullName))}
                    />
                  </div>

                  {/* Document Number + Date of Birth */}
                  <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
                    <div className="min-w-0">
                      {renderLabel(t.fieldDocumentNumber, 'documentNumber', true)}
                      <input
                        type="text"
                        dir="ltr"
                        value={companion.documentNumber}
                        readOnly={Boolean(status.locked.documentNumber)}
                        aria-readonly={Boolean(status.locked.documentNumber)}
                        onChange={(e) => {
                          if (!status.locked.documentNumber) {
                            onUpdateCompanion(companion.id, {
                              ...companion,
                              documentNumber: toAsciiDigits(e.target.value),
                            });
                          }
                        }}
                        placeholder={t.fieldDocumentNumberPlaceholder}
                        className={`${inputClass('documentNumber', Boolean(status.locked.documentNumber))} ltr-field tabular-nums`}
                      />
                    </div>

                    <div className="min-w-0">
                      {renderLabel(t.fieldDateOfBirth, 'dateOfBirth', true)}
                      <input
                        type="text"
                        dir="ltr"
                        value={companion.dateOfBirth}
                        readOnly={Boolean(status.locked.dateOfBirth)}
                        aria-readonly={Boolean(status.locked.dateOfBirth)}
                        onChange={(e) => {
                          if (status.locked.dateOfBirth) return;
                          const nextDob = toAsciiDigits(e.target.value);
                          const { inferredCalendar } = normalizeDateInput(nextDob);
                          onUpdateCompanion(companion.id, {
                            ...companion,
                            dateOfBirth: nextDob,
                            birthCalendar: inferredCalendar ?? companion.birthCalendar,
                          });
                        }}
                        onBlur={() => {
                          if (status.locked.dateOfBirth) return;
                          const { formatted, inferredCalendar } = normalizeDateInput(
                            companion.dateOfBirth
                          );
                          if (
                            formatted !== companion.dateOfBirth ||
                            (inferredCalendar && inferredCalendar !== companion.birthCalendar)
                          ) {
                            onUpdateCompanion(companion.id, {
                              ...companion,
                              dateOfBirth: formatted,
                              birthCalendar: inferredCalendar ?? companion.birthCalendar,
                            });
                          }
                        }}
                        placeholder={t.fieldDatePlaceholder}
                        className={`${inputClass('dateOfBirth', Boolean(status.locked.dateOfBirth))} ltr-field tabular-nums`}
                      />
                    </div>
                  </div>

                  {/* Nationality + Sex */}
                  <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
                    <div className="min-w-0">
                      {renderLabel(t.fieldNationality, 'nationality', true)}
                      <input
                        type="text"
                        value={effectiveNationality}
                        readOnly={isNationalityLocked}
                        aria-readonly={isNationalityLocked}
                        onChange={(e) => {
                          if (!isNationalityLocked) {
                            onUpdateCompanion(companion.id, {
                              ...companion,
                              nationality: e.target.value,
                            });
                          }
                        }}
                        placeholder={t.fieldNationalityPlaceholder}
                        className={inputClass('nationality', isNationalityLocked)}
                      />
                    </div>

                    <div className="min-w-0">
                      {renderLabel(t.fieldSex, 'sex', false)}
                      <select
                        value={companion.sex}
                        disabled={Boolean(status.locked.sex)}
                        onChange={(e) => {
                          if (!status.locked.sex) {
                            onUpdateCompanion(companion.id, {
                              ...companion,
                              sex: e.target.value as SexType,
                            });
                          }
                        }}
                        className={inputClass('sex', Boolean(status.locked.sex))}
                      >
                        <option value="">{t.sexSelect}</option>
                        <option value="male">{t.sexMale}</option>
                        <option value="female">{t.sexFemale}</option>
                      </select>
                    </div>
                  </div>

                  {/* Expiry Date + Version Number */}
                  {(vis.showExpiryDate || vis.showVersionNumber) && (
                    <div
                      className={`grid gap-2.5 sm:gap-4 ${
                        vis.showExpiryDate && vis.showVersionNumber ? 'grid-cols-2' : 'grid-cols-1'
                      }`}
                    >
                      {vis.showExpiryDate && (
                        <div className="min-w-0">
                          {renderLabel(t.fieldExpiryDate, 'expiryDate', false)}
                          <input
                            type="text"
                            dir="ltr"
                            value={companion.expiryDate}
                            readOnly={Boolean(status.locked.expiryDate)}
                            aria-readonly={Boolean(status.locked.expiryDate)}
                            onChange={(e) => {
                              if (status.locked.expiryDate) return;
                              const nextExpiry = toAsciiDigits(e.target.value);
                              const { inferredCalendar } = normalizeDateInput(nextExpiry);
                              onUpdateCompanion(companion.id, {
                                ...companion,
                                expiryDate: nextExpiry,
                                expiryCalendar: inferredCalendar ?? companion.expiryCalendar,
                              });
                            }}
                            onBlur={() => {
                              if (status.locked.expiryDate) return;
                              const { formatted, inferredCalendar } = normalizeDateInput(
                                companion.expiryDate
                              );
                              if (
                                formatted !== companion.expiryDate ||
                                (inferredCalendar && inferredCalendar !== companion.expiryCalendar)
                              ) {
                                onUpdateCompanion(companion.id, {
                                  ...companion,
                                  expiryDate: formatted,
                                  expiryCalendar: inferredCalendar ?? companion.expiryCalendar,
                                });
                              }
                            }}
                            placeholder={t.fieldDatePlaceholder}
                            className={`${inputClass('expiryDate', Boolean(status.locked.expiryDate))} ltr-field tabular-nums`}
                          />
                        </div>
                      )}

                      {vis.showVersionNumber && (
                        <div className="min-w-0">
                          {renderLabel(
                            t.fieldVersionNumber,
                            'versionNumber',
                            vis.requireVersionNumber
                          )}
                          <input
                            type="text"
                            dir="ltr"
                            inputMode="numeric"
                            value={companion.versionNumber}
                            readOnly={Boolean(status.locked.versionNumber)}
                            aria-readonly={Boolean(status.locked.versionNumber)}
                            onChange={(e) => {
                              if (!status.locked.versionNumber) {
                                onUpdateCompanion(companion.id, {
                                  ...companion,
                                  versionNumber: toAsciiDigits(e.target.value),
                                });
                              }
                            }}
                            placeholder={t.fieldVersionPlaceholder}
                            className={`${inputClass('versionNumber', Boolean(status.locked.versionNumber))} ltr-field tabular-nums`}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Border Number (Passport only) */}
                  {vis.showBorderNumber && (
                    <div className="rounded-2xl border border-[#C58B6D]/40 bg-[#E8A588]/10 p-3.5">
                      {renderLabel(
                        t.fieldBorderNumber,
                        'borderNumber',
                        !companion.borderNumberUnknown
                      )}
                      <input
                        type="text"
                        dir="ltr"
                        inputMode="numeric"
                        disabled={companion.borderNumberUnknown}
                        value={companion.borderNumber}
                        onChange={(e) =>
                          onUpdateCompanion(companion.id, {
                            ...companion,
                            borderNumber: toAsciiDigits(e.target.value),
                          })
                        }
                        placeholder={t.fieldBorderPlaceholder}
                        className={`${inputClass('borderNumber')} ltr-field tabular-nums disabled:opacity-50`}
                      />
                      <p className="m-0 mt-1.5 text-xs font-medium text-[#8C5338]">
                        {t.borderHelperText}
                      </p>
                      <label className="mt-2 flex min-h-[42px] cursor-pointer items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={companion.borderNumberUnknown}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            onUpdateCompanion(companion.id, {
                              ...companion,
                              borderNumberUnknown: checked,
                              borderNumber: checked ? '' : companion.borderNumber,
                            });
                          }}
                          className="h-5 w-5 shrink-0 accent-[#C58B6D]"
                        />
                        <span className="text-xs font-semibold text-[#2C2C2C] sm:text-sm">
                          {t.borderUnknownCheckbox}
                        </span>
                      </label>
                    </div>
                  )}

                  {/* Optional Mobile Number */}
                  <div>
                    {renderLabel(t.companionsMobileOptionalLabel, 'mobileNumber', false)}
                    <PhoneNumberInput
                      id={`companion-mobile-${companion.id}`}
                      value={companion.mobileNumber}
                      onChange={(nextVal) =>
                        onUpdateCompanion(companion.id, {
                          ...companion,
                          mobileNumber: nextVal,
                        })
                      }
                      onBlur={() => {
                        const normalized = normalizeMobileInput(companion.mobileNumber);
                        if (normalized !== companion.mobileNumber) {
                          onUpdateCompanion(companion.id, {
                            ...companion,
                            mobileNumber: normalized,
                          });
                        }
                      }}
                      placeholder={t.fieldMobilePlaceholder}
                      phoneAriaLabel={t.companionsMobileOptionalLabel}
                      dialCodeLabel={t.fieldDialCodeLabel}
                      editLabel={t.fieldDialCodeEdit}
                      lockLabel={t.fieldDialCodeDone}
                      hasError={missingSet.has('mobileNumber')}
                    />
                  </div>
                </div>
              </div>
            );
          })}

          <button
            type="button"
            onClick={onAddCompanion}
            className="flex min-h-[46px] w-full items-center justify-center rounded-2xl border border-dashed border-[#C58B6D] bg-[#F4EFEA]/80 px-4 py-2.5 text-xs font-bold text-[#2C2C2C] transition-colors hover:bg-[#E8A588]/20 sm:text-sm"
          >
            + {t.companionsAddAnotherButton}
          </button>
        </div>
      )}
    </section>
  );
}
