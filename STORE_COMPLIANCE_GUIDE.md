# دليل الامتثال لمتاجر التطبيقات (App Store & Google Play) — منصة «أُقي | Oqi»

هذا الدليل جاهز للاستخدام المباشر عند تعبئة نماذج النشر في **Apple App Store Connect** و**Google Play Console**.

---

## 1. الروابط الرسمية المطلوبة في المتجرين

استبدل `<YOUR_DOMAIN>` بنطاق التطبيق النهائي (مثلاً النطاق المنشور أو `https://ais-pre-gxr54vrmknuwgv2db25cnf-39123668093.europe-west1.run.app`):

| الحقل في المتجر | الرابط الجاهز |
| :--- | :--- |
| **Privacy Policy URL** (App Store & Google Play) | `https://<YOUR_DOMAIN>/privacy` |
| **Delete Account URL** (Google Play Console) | `https://<YOUR_DOMAIN>/delete-account` |
| **Support & Privacy Email** | `Fakheryanbu@gmail.com` |
| **Developer / Operator Name** | `منصة أُقي لإدارة الضيافة وتسجيل النزلاء` / `Oqi Hospitality` |

> ملاحظة: يدعم التطبيق أيضاً صيغة الاستعلام `/?page=privacy` و`/?page=delete-account` كبديل متوافق في جميع بيئات الاستضافة.

---

## 2. حذف الحساب داخل التطبيق — App Store Guideline 5.1.1(v)

- **المسار داخل التطبيق:** بعد تسجيل الدخول في «قسم الفنادق»، يتوفر زر **«حذف الحساب»** في الشريط العلوي (في جميع الحالات: نشط، بانتظار الموافقة، موقوف، أو منتهي) وكذلك في شاشة تسجيل الفندق الأولى للحسابات الجديدة.
- **التحقق الأمني:** يُطلب من المستخدم تأكيد عدم إمكانية التراجع + إعادة إدخال كلمة المرور (أو إعادة توثيق Google).
- **نتيجة التنفيذ:** حذف نهائي وفوري لملف الفندق، بيانات التواصل والإدارة، الموظفين، الجداول، الحضور، الإجازات، تقارير الورديات، طلبات النزلاء، بطاقات الولاء، تحرير البريد الإلكتروني، وحذف الحساب من Firebase Authentication بالكامل.

---

## 3. دليل تعبئة نموذج أمان البيانات — Google Play Data Safety

### الأسئلة العامة (Overview)
- **Does your app collect or share any of the required user data types?** → **Yes** (يجمع بيانات لتشغيل التطبيق، ولا يشاركها مع أطراف إعلانية).
- **Is all of the user data collected by your app encrypted in transit?** → **Yes** (`HTTPS / TLS`).
- **Which of the following methods of account creation does your app support?** → **Email and password** (وكذلك **Google OAuth** للإدارة).
- **Do you provide a way for users to request that their data is deleted?** → **Yes**
  - **Delete account URL:** `https://<YOUR_DOMAIN>/delete-account`
  - **In-app account deletion:** متوفر بالكامل من داخل حساب الفندق.

### أنواع البيانات (Data Types)
1. **Personal info → Name**
   - Collected: **Yes** | Shared: **No** | Ephemeral: **No**
   - Required/Optional: Required for check-in & staff profiles
   - Purpose: **App functionality**
2. **Personal info → Email address**
   - Collected: **Yes** | Shared: **No** | Ephemeral: **No**
   - Purpose: **App functionality**, **Account management**
3. **Personal info → Phone number**
   - Collected: **Yes** | Shared: **No** | Ephemeral: **No**
   - Purpose: **App functionality**
4. **Personal info → User IDs / Other info (Government ID / Passport text fields)**
   - Collected: **Yes** | Shared: **No** | Ephemeral: **No**
   - Purpose: **App functionality**, **Account management**
5. **Photos and videos → Photos**
   - Collected: **Yes (Processed ephemerally only)** | Shared: **No** | **Processed ephemerally: Yes**
   - التوضيح: صور الهوية/الجواز تُعالج مؤقتاً في الذاكرة لاستخراج النص فقط ولا تُخزّن أبداً في الخادم أو قاعدة البيانات.
6. **Advertising / Tracking / Analytics**
   - **No** (لا يوجد إعلانات أو تتبع عبر التطبيقات).

---

## 4. دليل تعبئة خصوصية التطبيق — Apple App Store (App Privacy)

- **Data Linked to You (App Functionality):**
  - Contact Info: **Name**, **Email Address**, **Phone Number**
  - Identifiers: **User ID**
  - Sensitive / Government Info (Guest Check-In text fields): **Other User Content / Identifiers** — Purpose: **App Functionality only** (not used for tracking).
- **Data Used to Track You:** **None**
- **Photos (ID scan):** **Processed ephemerally (not stored)** — يُذكر في ملاحظات المراجعة أن الصورة لا تُحفظ على الخادم إطلاقاً.

---

## 5. نصوص أذونات الكاميرا (iOS Info.plist & Android)

- **العربية:** `تستخدم منصة أُقي الكاميرا فقط لمسح وثيقة الهوية أو الإقامة أو جواز السفر لتعبئة بيانات تسجيل الدخول تلقائياً، ولا يتم حفظ أي نسخة من صورة الوثيقة.`
- **English (`NSCameraUsageDescription`):** `Oqi uses the camera solely to scan your ID, Iqama, or passport to auto-fill check-in fields. No copy of your document photo is stored.`

---

## 6. قائمة التحقق قبل إرسال النسخة للمتجرين

- [ ] تعيين حساب اختباري مخصص لمراجعي App Store وGoogle Play في ملاحظات المراجعة (وإزالة اختصار الحساب التجريبي `demo_hotel_1` من الواجهة قبل الإطلاق التجاري العام).
- [ ] التحقق من فتح الرابطين `/privacy` و`/delete-account` من متصفح خارجي (بدون تسجيل دخول).
- [ ] اختبار إنشاء حساب فندق جديد ثم حذفه نهائياً من داخل التطبيق ومن صفحة `/delete-account`.
