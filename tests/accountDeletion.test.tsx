import { renderToStaticMarkup } from 'react-dom/server';
import type { User } from 'firebase/auth';
import { describe, expect, it, vi } from 'vitest';
import { DeleteAccountModal } from '../src/components/DeleteAccountModal';
import { DeleteAccountWebPage } from '../src/components/DeleteAccountWebPage';
import { PrivacyPolicyPage } from '../src/components/PrivacyPolicyPage';
import { ar } from '../src/i18n/ar';
import { en } from '../src/i18n/en';
import {
  SUPPORT_CONTACT_EMAIL,
  validateDeletionRequestInput,
} from '../src/services/accountDeletion';
import { DEMO_HOTEL_EMAIL } from '../src/services/hotels';

function decodeHtml(markup: string): string {
  return markup.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
}

function makeMockUser(overrides: Partial<User> = {}): User {
  return {
    uid: 'user_test_123',
    email: 'owner@testhotel.com',
    emailVerified: true,
    providerData: [{ providerId: 'password' }],
    ...overrides,
  } as unknown as User;
}

describe('App Store & Google Play account deletion and privacy compliance', () => {
  it('validates external deletion request inputs strictly', () => {
    expect(
      validateDeletionRequestInput({
        requesterType: 'guest_data',
        email: ' Guest@Example.com ',
      })
    ).toEqual({ valid: true, normalizedEmail: 'guest@example.com' });

    expect(
      validateDeletionRequestInput({
        requesterType: 'hotel_account',
        email: 'invalid-email',
      }).valid
    ).toBe(false);
  });

  it('renders DeleteAccountModal with permanent deletion scope, password re-auth input, and disabled submit by default', () => {
    const html = decodeHtml(
      renderToStaticMarkup(
        <DeleteAccountModal
          t={ar}
          user={makeMockUser()}
          onClose={vi.fn()}
          onDeleted={vi.fn()}
        />
      )
    );

    expect(html).toContain(ar.deleteAccountModalTitle);
    expect(html).toContain(ar.deleteAccountScopeHotel);
    expect(html).toContain(ar.deleteAccountScopeStaff);
    expect(html).toContain(ar.deleteAccountScopeGuests);
    expect(html).toContain(ar.deleteAccountPasswordLabel);
    expect(html).toContain(ar.deleteAccountConfirmCheckbox);
    expect(html).toContain('disabled=""');
  });

  it('protects the shared preview demo hotel account inside DeleteAccountModal', () => {
    const html = decodeHtml(
      renderToStaticMarkup(
        <DeleteAccountModal
          t={ar}
          user={makeMockUser({ email: DEMO_HOTEL_EMAIL })}
          onClose={vi.fn()}
          onDeleted={vi.fn()}
        />
      )
    );

    expect(html).toContain(ar.deleteAccountDemoProtectedErr);
    expect(html).not.toContain('type="submit"');
    expect(html).not.toContain('type="checkbox"');
  });

  it('renders Google Play external deletion web page with developer info, both tabs, and retention disclosure table', () => {
    const html = decodeHtml(
      renderToStaticMarkup(
        <DeleteAccountWebPage
          lang="en"
          t={en}
          onBackToApp={vi.fn()}
          onOpenPrivacyPolicy={vi.fn()}
        />
      )
    );

    expect(html).toContain(en.deleteWebPageTitle);
    expect(html).toContain(SUPPORT_CONTACT_EMAIL);
    expect(html).toContain(en.deleteWebInstantTab);
    expect(html).toContain(en.deleteWebRequestTab);
    expect(html).toContain(en.deleteWebDisclosureTitle);
    expect(html).toContain(en.deleteWebDisclosureRow4Action);
  });

  it('renders bilingual Privacy Policy page with transient document photo notice and support email', () => {
    const arHtml = decodeHtml(
      renderToStaticMarkup(
        <PrivacyPolicyPage
          lang="ar"
          t={ar}
          onBackToApp={vi.fn()}
          onOpenDeleteAccount={vi.fn()}
        />
      )
    );
    expect(arHtml).toContain(ar.privacyPageTitle);
    expect(arHtml).toContain(SUPPORT_CONTACT_EMAIL);

    const enHtml = decodeHtml(
      renderToStaticMarkup(
        <PrivacyPolicyPage
          lang="en"
          t={en}
          onBackToApp={vi.fn()}
          onOpenDeleteAccount={vi.fn()}
        />
      )
    );
    expect(enHtml).toContain(en.privacyPageTitle);
    expect(enHtml).toContain(SUPPORT_CONTACT_EMAIL);
  });
});
