import { ArrowLeft, ArrowRight, Mail, ShieldCheck, Trash2 } from 'lucide-react';
import type { TranslationKeys } from '../i18n/ar';
import type { Language } from '../types/guest';
import {
  DEVELOPER_DISPLAY_NAME_AR,
  DEVELOPER_DISPLAY_NAME_EN,
  SUPPORT_CONTACT_EMAIL,
} from '../services/accountDeletion';

interface PrivacyPolicyPageProps {
  lang: Language;
  t: TranslationKeys;
  onBackToApp: () => void;
  onOpenDeleteAccount: () => void;
}

export function PrivacyPolicyPage({
  lang,
  t,
  onBackToApp,
  onOpenDeleteAccount,
}: PrivacyPolicyPageProps) {
  const isAr = lang === 'ar';
  const BackIcon = isAr ? ArrowRight : ArrowLeft;
  const developerName = isAr ? DEVELOPER_DISPLAY_NAME_AR : DEVELOPER_DISPLAY_NAME_EN;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToApp}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#2C2C2C]/15 bg-[#FAF7F2] px-3.5 py-2 text-xs font-semibold text-[#2C2C2C] hover:bg-[#E8A588]/20"
        >
          <BackIcon className="h-4 w-4 text-[#8C5338]" aria-hidden="true" />
          <span>{t.legalBackToAppButton}</span>
        </button>

        <button
          type="button"
          onClick={onOpenDeleteAccount}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#9E3B33]/30 bg-[#9E3B33]/8 px-3.5 py-2 text-xs font-semibold text-[#9E3B33] hover:bg-[#9E3B33]/15"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.footerDeleteAccountLink}</span>
        </button>
      </div>

      <article className="rounded-3xl border border-[#2C2C2C]/10 bg-[#FAF7F2] p-6 shadow-[var(--shadow-card)] sm:p-8">
        <header className="border-b border-[#2C2C2C]/10 pb-5">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-[#8C5338]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>{developerName}</span>
          </div>
          <h1 className="mt-2 text-2xl font-bold text-[#2C2C2C] sm:text-3xl">
            {t.privacyPageTitle}
          </h1>
          <p className="mt-1.5 text-xs font-medium text-[#685F58]">
            {t.privacyPageUpdatedLabel}
          </p>
        </header>

        {isAr ? (
          <div className="mt-6 space-y-6 text-sm leading-relaxed text-[#2C2C2C]">
            <section className="space-y-2">
              <h2 className="text-base font-bold text-[#2C2C2C]">1. نظرة عامة والتزامنا بخصوصيتك</h2>
              <p className="m-0 text-[#685F58]">
                تحترم منصة <strong>«أُقي»</strong> ({DEVELOPER_DISPLAY_NAME_AR}) خصوصية النزلاء
                والمنشآت الفندقية وتلتزم بحماية البيانات الشخصية وفق أعلى معايير الأمان ومتطلبات
                متاجر التطبيقات (App Store وGoogle Play). توضّح هذه السياسة البيانات التي نعالجها،
                وكيف نستخدمها، وكيف يمكنك حذف حسابك وبياناتك في أي وقت.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-[#2C2C2C]">2. البيانات التي نجمعها والغرض منها</h2>
              <ul className="list-disc space-y-1.5 ps-5 text-[#685F58]">
                <li>
                  <strong className="text-[#2C2C2C]">بيانات تسجيل دخول النزلاء:</strong> الاسم،
                  الجنسية، نوع ورقم الوثيقة وتواريخها، رقم الجوال، وبيانات المرافقين أو أفراد الأسرة
                  المسجّلين — تُستخدم حصراً لتجهيز وإرسال طلب تسجيل الدخول إلى استقبال الفندق المختار
                  وإصدار بطاقة التأكيد والولاء.
                </li>
                <li>
                  <strong className="text-[#2C2C2C]">صور الوثائق (معالجة مؤقتة دون تخزين):</strong> عند
                  التقاط صورة للهوية الوطنية أو الإقامة أو جواز السفر أو سجل الأسرة، تُرسل الصورة بشكل
                  مشفر لاستخراج البيانات النصية فقط ولا يتم حفظ أو تخزين أي نسخة من صورة الوثيقة على
                  خوادمنا أو في قاعدة البيانات.
                </li>
                <li>
                  <strong className="text-[#2C2C2C]">بيانات حسابات الفنادق والموظفين:</strong> اسم
                  الفندق، البريد الإلكتروني، رقم جوال الاستقبال، بيانات الموظفين وجداول الدوام وسجلات
                  الحضور والإجازات وتقارير الورديات — تُستخدم حصراً لتشغيل بوابة الفندق وإدارة العمليات
                  الداخلية.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-[#2C2C2C]">3. استخدام الكاميرا</h2>
              <p className="m-0 text-[#685F58]">
                يطلب التطبيق إذن الكاميرا فقط عندما يختار المستخدم مسح وثيقة الهوية/الجواز لتعبئة
                الحقول النصية تلقائياً، ولا يتم تشغيل الكاميرا في الخلفية أو حفظ الصور الملتقطة في
                خوادمنا.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-[#2C2C2C]">4. مشاركة البيانات والأطراف الثالثة</h2>
              <p className="m-0 text-[#685F58]">
                لا نبيع بياناتك الشخصية ولا نشاركها مع أي جهات إعلانية أو تسويقية. تُعالج البيانات فقط
                عبر مزوّدي البنية التحتية المعتمدين لتشغيل التطبيق (Google Firebase للمصادقة وقاعدة
                البيانات المعزولة لكل فندق، وخدمة استخراج النص اللحظية بدون تخزين الصور).
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-[#2C2C2C]">5. أمان البيانات وحمايتها</h2>
              <p className="m-0 text-[#685F58]">
                تُنقل جميع البيانات عبر اتصالات مشفّرة (HTTPS/TLS)، وتُعزل بيانات كل فندق بقواعد وصول
                صارمة تضمن عدم اطلاع أي فندق على بيانات فندق آخر، كما تُشفّر كلمات المرور بخوارزميات
                تجزئة آمنة.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-[#2C2C2C]">6. حقوقك وحذف الحساب والبيانات</h2>
              <p className="m-0 text-[#685F58]">
                يمكن لأي صاحب فندق حذف حسابه وكافة البيانات المرتبطة به نهائياً وفوراً من داخل
                التطبيق عبر زر <strong>«حذف الحساب»</strong>، أو في أي وقت عبر صفحة الويب المخصصة
                لحذف الحساب والبيانات حتى بعد إزالة التطبيق. كما يمكن للنزلاء طلب حذف بيانات تسجيل
                دخولهم عبر نفس الصفحة أو بمراسلتنا مباشرة.
              </p>
            </section>

            <section className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4">
              <h2 className="text-sm font-bold text-[#2C2C2C]">7. التواصل والدعم</h2>
              <p className="mt-1 mb-0 text-xs text-[#685F58]">
                لأي استفسار يتعلق بالخصوصية أو طلب حذف البيانات، يمكنك التواصل معنا مباشرة عبر:
              </p>
              <a
                href={`mailto:${SUPPORT_CONTACT_EMAIL}`}
                className="ltr-field mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-[#8C5338] hover:underline"
              >
                <Mail className="h-4 w-4" aria-hidden="true" />
                <span>{SUPPORT_CONTACT_EMAIL}</span>
              </a>
            </section>
          </div>
        ) : (
          <div className="mt-6 space-y-6 text-sm leading-relaxed text-[#2C2C2C]">
            <section className="space-y-2">
              <h2 className="text-base font-bold text-[#2C2C2C]">1. Overview & Commitment</h2>
              <p className="m-0 text-[#685F58]">
                <strong>Oqi</strong> ({DEVELOPER_DISPLAY_NAME_EN}) respects the privacy of hotel
                guests and hospitality operators and is committed to protecting personal data in
                compliance with App Store and Google Play user data policies. This policy explains what
                data we process, why we use it, and how you can permanently delete your account and
                data at any time.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-[#2C2C2C]">2. Data We Process & Purpose</h2>
              <ul className="list-disc space-y-1.5 ps-5 text-[#685F58]">
                <li>
                  <strong className="text-[#2C2C2C]">Guest Check-In Information:</strong> Full name,
                  nationality, ID/Iqama/Passport document fields, mobile number, and accompanying
                  guests — used solely to prepare and transmit check-in details to the selected hotel
                  reception and issue digital confirmation and loyalty cards.
                </li>
                <li>
                  <strong className="text-[#2C2C2C]">Document Images (Transient OCR Only):</strong>{' '}
                  When you capture a photo of an ID, Iqama, passport, or family register, the image is
                  transmitted over an encrypted connection solely to extract text fields and is{' '}
                  <strong>never stored</strong> on our servers or in our database.
                </li>
                <li>
                  <strong className="text-[#2C2C2C]">Hotel Account & Operations Data:</strong> Hotel
                  name, contact email, reception phone number, staff profiles, shift schedules,
                  attendance records, leave requests, and shift reports — used solely for hotel portal
                  authentication and operations management.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-[#2C2C2C]">3. Camera Permission</h2>
              <p className="m-0 text-[#685F58]">
                Camera access is requested only when you actively choose to scan an identity document
                to auto-fill check-in fields. The camera is never used in the background and captured
                document images are never saved on our servers.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-[#2C2C2C]">4. Data Sharing & Third Parties</h2>
              <p className="m-0 text-[#685F58]">
                We never sell personal data or share it with third-party advertisers or trackers. Data
                is processed strictly by essential infrastructure providers (Google Firebase for
                authentication and tenant-isolated cloud storage, and transient AI text extraction
                without image retention).
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-[#2C2C2C]">5. Security & Encryption</h2>
              <p className="m-0 text-[#685F58]">
                All data is encrypted in transit via HTTPS/TLS. Every hotel account is strictly isolated
                using server-enforced database security rules, and management passwords are protected
                using salted cryptographic hashing.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="text-base font-bold text-[#2C2C2C]">
                6. Your Rights & Permanent Account Deletion
              </h2>
              <p className="m-0 text-[#685F58]">
                Hotel account owners can permanently delete their account and all associated data
                immediately from inside the app via <strong>“Delete Account”</strong>, or at any time
                via our external web deletion page even after uninstalling the app. Guests may also
                request deletion of their check-in records via the same page or by emailing us.
              </p>
            </section>

            <section className="rounded-2xl border border-[#2C2C2C]/10 bg-[#FFFFFF] p-4">
              <h2 className="text-sm font-bold text-[#2C2C2C]">7. Contact & Support</h2>
              <p className="mt-1 mb-0 text-xs text-[#685F58]">
                For privacy inquiries or data deletion assistance, contact us at:
              </p>
              <a
                href={`mailto:${SUPPORT_CONTACT_EMAIL}`}
                className="ltr-field mt-2 inline-flex items-center gap-1.5 text-sm font-bold text-[#8C5338] hover:underline"
              >
                <Mail className="h-4 w-4" aria-hidden="true" />
                <span>{SUPPORT_CONTACT_EMAIL}</span>
              </a>
            </section>
          </div>
        )}
      </article>
    </div>
  );
}
