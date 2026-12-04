import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DocumentCapture } from '../src/components/DocumentCapture';
import { ar } from '../src/i18n/ar';
import type { DocumentType } from '../src/types/guest';

function renderDocumentCapture(documentType: DocumentType) {
  return renderToStaticMarkup(
    <DocumentCapture
      documentType={documentType}
      frontImage={null}
      backImage={null}
      geminiConsent={false}
      isReading={false}
      readSucceeded={false}
      readError={null}
      warnings={[]}
      unreadableFields={[]}
      onSelectImage={vi.fn()}
      onRemoveImage={vi.fn()}
      onToggleConsent={vi.fn()}
      onAnalyzeNow={vi.fn()}
      t={ar}
    />
  );
}

describe('DocumentCapture — Unified Button & Conditional Family Register Back Side', () => {
  it('renders a single front read button without the duplicate choose-file button', () => {
    const html = renderDocumentCapture('unknown');
    expect(html).toContain(ar.takePhoto);
    expect(html).not.toContain(ar.chooseFromGallery);
  });

  it('hides the back-side / extra-page section for non-family-register document types', () => {
    for (const docType of ['unknown', 'national_id', 'iqama', 'passport'] as const) {
      const html = renderDocumentCapture(docType);
      expect(html).not.toContain(ar.backSideLabel);
      expect(html).not.toContain(ar.addBackSide);
    }
  });

  it('shows the back-side / extra-page section only when documentType is family_register, with a single button', () => {
    const html = renderDocumentCapture('family_register');
    expect(html).toContain(ar.backSideLabel);
    expect(html).toContain(ar.addBackSide);
    expect(html).not.toContain(ar.chooseFromGallery);
  });

  it('uses a direct native image picker (accept="image/*") without capture attribute or intermediate picker popup', () => {
    const html = renderDocumentCapture('unknown');
    expect(html).toContain('accept="image/*"');
    expect(html).not.toContain('capture=');
    expect(html).not.toContain(ar.docSourcePickerTitle);
    expect(html).not.toContain(ar.frontSideLabel);
  });
});
