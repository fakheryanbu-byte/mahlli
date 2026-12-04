import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CompanionsSection } from '../src/components/CompanionsSection';
import { ar } from '../src/i18n/ar';
import type { DocumentType } from '../src/types/guest';
import {
  applyExtractedDataToCompanion,
  buildCheckinPassportData,
  buildWhatsAppMessage,
  createEmptyCompanion,
  createEmptyGuestForm,
  validateGuestRequest,
} from '../src/utils/documentRules';

describe('CompanionsSection & Separate Companions Flow (National ID / Iqama / Passport)', () => {
  it('hides the companions section for unknown and family_register document types', () => {
    for (const docType of ['unknown', 'family_register'] as DocumentType[]) {
      const html = renderToStaticMarkup(
        <CompanionsSection
          primaryDocumentType={docType}
          companions={[]}
          attemptedSubmit={false}
          onAddCompanion={vi.fn()}
          onUpdateCompanion={vi.fn()}
          onRemoveCompanion={vi.fn()}
          t={ar}
        />
      );
      expect(html).toBe('');
    }
  });

  it('shows the companions section for national_id, iqama, and passport', () => {
    for (const docType of ['national_id', 'iqama', 'passport'] as DocumentType[]) {
      const html = renderToStaticMarkup(
        <CompanionsSection
          primaryDocumentType={docType}
          companions={[]}
          attemptedSubmit={false}
          onAddCompanion={vi.fn()}
          onUpdateCompanion={vi.fn()}
          onRemoveCompanion={vi.fn()}
          t={ar}
        />
      );
      expect(html).toContain(ar.companionsSectionTitle);
      expect(html).toContain(ar.companionsAddButton);
    }
  });

  it('shows the companions section for iqama and passport, and renders full companion fields when added', () => {
    const comp = {
      ...createEmptyCompanion('comp_1'),
      documentType: 'passport' as const,
      fullName: 'Sara Ali',
      documentNumber: 'P554433',
      nationality: 'الأردن',
      dateOfBirth: '1995-03-10',
      borderNumber: '3099887766',
    };

    const html = renderToStaticMarkup(
      <CompanionsSection
        primaryDocumentType="passport"
        companions={[comp]}
        attemptedSubmit={false}
        onAddCompanion={vi.fn()}
        onUpdateCompanion={vi.fn()}
        onRemoveCompanion={vi.fn()}
        t={ar}
      />
    );

    expect(html).toContain(ar.companionsSectionTitle);
    expect(html).toContain(ar.companionsReadDocButton);
    expect(html).toContain('Sara Ali');
    expect(html).toContain(ar.fieldBorderNumber);
  });

  it('validates, formats to WhatsApp, and serializes separate companions identically to primary guest rules', () => {
    const incompleteCompanion = {
      ...createEmptyCompanion('comp_1'),
      documentType: 'iqama' as const,
      fullName: 'طارق محمود',
      documentNumber: '2456789012',
      nationality: '', // missing nationality
      dateOfBirth: '1993-06-15',
      versionNumber: '', // missing version number for iqama
    };

    const baseForm = {
      ...createEmptyGuestForm(),
      documentType: 'iqama' as const,
      fullName: 'أحمد محمود',
      documentNumber: '2345678901',
      nationality: 'مصري',
      dateOfBirth: '1990-01-01',
      birthCalendar: 'gregorian' as const,
      versionNumber: '2',
      mobileNumber: '+966500000011',
      purposeOfVisit: 'tourism' as const,
      bookingSource: 'reception' as const,
      companions: [incompleteCompanion],
    };

    const invalidRes = validateGuestRequest(baseForm, true);
    expect(invalidRes.canOpenWhatsApp).toBe(false);
    expect(invalidRes.missingRequiredFields).toContain('companionsIncomplete');

    const extractedCompanion = applyExtractedDataToCompanion(incompleteCompanion, {
      documentType: 'iqama',
      fullName: 'طارق محمود',
      nameParts: { firstName: 'طارق', fatherName: 'محمود', grandfatherName: null, familyName: null },
      documentNumber: '2456789012',
      nationality: 'مصري',
      sex: 'male',
      dateOfBirth: '1993-06-15',
      birthCalendar: 'gregorian',
      expiryDate: '1449/02/01',
      expiryCalendar: 'hijri',
      versionNumber: '1',
      familyMembers: [],
      unreadableFields: [],
      warnings: [],
    });

    const completeForm = {
      ...baseForm,
      companions: [extractedCompanion],
    };

    const validRes = validateGuestRequest(completeForm, true);
    expect(validRes.canOpenWhatsApp).toBe(true);
    expect(validRes.missingRequiredFields).toEqual([]);

    const waMsg = buildWhatsAppMessage(completeForm);
    expect(waMsg).toContain('المرافقون / Companions:');
    expect(waMsg).toContain('طارق محمود');
    expect(waMsg).toContain('2456789012');
    expect(waMsg).toContain('مصري');

    const passportData = buildCheckinPassportData(completeForm);
    expect(passportData.companions).toHaveLength(1);
    expect(passportData.companions?.[0].fullName).toBe('طارق محمود');
    expect(passportData.companions?.[0].nationality).toBe('مصري');
  });
});
