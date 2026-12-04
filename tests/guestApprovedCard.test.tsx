import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { GuestApprovedCard } from '../src/components/GuestApprovedCard';
import { ar } from '../src/i18n/ar';
import type { CheckinSessionRecord, HotelRecord } from '../src/types/guest';
import { buildCheckinPassportData, createEmptyGuestForm } from '../src/utils/documentRules';

vi.mock('../src/services/loyaltyCards', () => ({
  subscribeToLoyaltyCard: vi.fn(() => vi.fn()),
}));

describe('GuestApprovedCard — Approved Guest Screen Render Resilience', () => {
  const hotel: HotelRecord = {
    id: 'demo_hotel_1',
    name: 'فندق مهلي التجريبي',
    ownerUid: 'owner_1',
    status: 'approved',
    isActive: true,
    createdAt: null,
    updatedAt: null,
    expiresAt: null,
  };

  it('renders room number, price, welcome message, and issued loyalty card cleanly without crashing', () => {
    const baseForm = createEmptyGuestForm();
    const session: CheckinSessionRecord = {
      id: 'sess-207',
      hotelId: 'demo_hotel_1',
      hotelName: 'فندق مهلي التجريبي',
      hotelOwnerUid: 'owner_1',
      guestName: 'عبدالرحيم علي ابن سعيد القرشي المالكي',
      nationality: 'سعودي',
      passportData: {
        ...buildCheckinPassportData(baseForm),
        documentType: 'national_id',
        documentNumber: '1008592030',
        versionNumber: '5',
        dateOfBirth: '17/06/1977',
        expiryDate: '16/02/2034',
        mobileNumber: '+966562068816',
        purposeOfVisit: 'tourism',
        bookingSource: 'reception',
      },
      status: 'approved',
      roomNumber: '207',
      welcomeMessage: 'أهلاً بك في فندق مهلي التجريبي',
      roomPrice: 400,
      discountedPrice: 400,
      discountPercent: 0,
      breakfastIncluded: true,
      cardOccasion: 'classic',
      giftNote: null,
      issuedLoyaltyCode: 'ML-7K4P9Q',
      issuedLoyaltyMaxUses: 3,
      createdAt: new Date('2026-12-03T10:00:00Z'),
      approvedAt: new Date('2026-12-03T10:03:00Z'),
    };

    const html = renderToStaticMarkup(
      <GuestApprovedCard
        session={session}
        hotel={hotel}
        form={createEmptyGuestForm()}
        lang="ar"
        t={ar}
      />
    );

    expect(html).toContain('فندق مهلي التجريبي');
    expect(html).toContain('207');
    expect(html).toContain('أهلاً بك في فندق مهلي التجريبي');
    expect(html).toContain('ML-7K4P9Q');
    expect(html).toContain('360');
    expect(html).toContain('324');
    expect(html).toContain('292');
  });

  it('renders redeemed loyalty card with decremented remaining uses (2 of 3) immediately on first render', () => {
    const session: CheckinSessionRecord = {
      id: 'sess-redeem-208',
      hotelId: 'demo_hotel_1',
      hotelName: 'فندق مهلي التجريبي',
      hotelOwnerUid: 'owner_1',
      guestName: 'ضيف ولاء',
      nationality: 'سعودي',
      passportData: {} as CheckinSessionRecord['passportData'],
      status: 'approved',
      roomNumber: '208',
      welcomeMessage: null,
      roomPrice: 400,
      discountedPrice: 360,
      discountPercent: 10,
      breakfastIncluded: false,
      issuedLoyaltyCode: 'ML-7K4P9Q',
      issuedLoyaltyMaxUses: 3,
      appliedLoyaltyCode: 'ML-7K4P9Q',
      appliedLoyaltyReferencePrice: 400,
      appliedLoyaltyUseNumber: 1,
      createdAt: null,
      approvedAt: null,
    };

    const html = renderToStaticMarkup(
      <GuestApprovedCard
        session={session}
        hotel={hotel}
        form={createEmptyGuestForm()}
        lang="ar"
        t={ar}
      />
    );

    expect(html).toContain('208');
    expect(html).toContain('ML-7K4P9Q');
    expect(html).toContain('2 من 3');
  });

  it('shows cancelled badge and hides share/copy actions when loyalty card is revoked', () => {
    const session: CheckinSessionRecord = {
      id: 'sess-revoked-209',
      hotelId: 'demo_hotel_1',
      hotelName: 'فندق مهلي التجريبي',
      hotelOwnerUid: 'owner_1',
      guestName: 'ضيف استرداد',
      nationality: 'سعودي',
      passportData: {} as CheckinSessionRecord['passportData'],
      status: 'approved',
      roomNumber: '209',
      welcomeMessage: 'مرحباً بك',
      roomPrice: 400,
      discountedPrice: 400,
      discountPercent: 0,
      breakfastIncluded: false,
      issuedLoyaltyCode: 'ML-7K4P9Q',
      issuedLoyaltyMaxUses: 3,
      loyaltyCardRevoked: true,
      createdAt: null,
      approvedAt: null,
    };

    const html = renderToStaticMarkup(
      <GuestApprovedCard
        session={session}
        hotel={hotel}
        form={createEmptyGuestForm()}
        lang="ar"
        t={ar}
      />
    );

    expect(html).toContain('بطاقة الولاء ملغاة');
    expect(html).not.toContain('مشاركة بطاقة الولاء');
    expect(html).not.toContain('نسخ الكود');
  });
});
