import type { TranslationKeys } from '../i18n/ar';
import type { Language } from '../types/guest';
import { AdminAuthGate } from './AdminAuthGate';
import { OwnerDashboard } from './OwnerDashboard';

interface OwnerPortalSectionProps {
  lang: Language;
  t: TranslationKeys;
}

export function OwnerPortalSection({ lang, t }: OwnerPortalSectionProps) {
  return (
    <AdminAuthGate t={t}>
      {(user, handleSignOut) => (
        <OwnerDashboard
          lang={lang}
          t={t}
          adminEmail={user.email}
          onSignOut={handleSignOut}
        />
      )}
    </AdminAuthGate>
  );
}
