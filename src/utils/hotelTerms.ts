export const HOTEL_TERMS_MAX_LENGTH = 10000;

const LEGACY_DEFAULT_HOTEL_TERMS_AR = `1. الالتزام بمواعيد تسجيل الدخول والمغادرة المعتمدة لدى الفندق.
2. إبراز أصل الهوية الوطنية أو الإقامة أو جواز السفر عند الاستقبال لمطابقة البيانات.
3. المحافظة على الهدوء العام ومرافق الغرفة وعدم إتلاف الممتلكات.
4. يُمنع التدخين داخل الغرف غير المخصصة للتدخين وفق أنظمة الفندق.
5. يتحمل النزيل مسؤولية المرافقين والالتزام بسياسات الإلغاء والتمديد المعتمدة.`;

const LEGACY_DEFAULT_HOTEL_TERMS_EN = `1. Guests must adhere to the hotel's standard check-in and check-out times.
2. Original National ID, Iqama, or Passport must be presented at reception for verification.
3. Guests are expected to maintain quiet hours and take care of room furnishings and hotel property.
4. Smoking is prohibited inside non-smoking rooms in accordance with hotel regulations.
5. The primary guest is responsible for accompanying guests and adhering to extension and cancellation policies.`;

export const DEFAULT_HOTEL_TERMS_AR = `سياسات مرفق الضيافة السياحي

سياسة تسجيل الدخول والخروج:
1. يبدأ تسجيل الدخول من الساعة (04:00 مساءً)، ويكون تسجيل الخروج في موعد أقصاه الساعة (12:00 ظهراً).
2. تخضع طلبات تسجيل الدخول المبكر أو تسجيل الخروج المتأخر لتوافر الوحدات وموافقة المرفق.

سياسة تعديل الحجز:
1. تخضع الموافقة على تمديد مدة الإقامة لمدى توافر الوحدات، ويُحتسب السعر الإضافي حسب الأسعار المطبقة في تاريخ التعديل.
2. لا يُعد التعديل نافذاً إلا بعد موافقة المرفق.

سياسة مبلغ التأمين المسترد:
1. للمرفق حجز أو تحصيل مبلغ تأمين مسترد.
2. في حال تطبيق مبلغ التأمين تكون قيمته (50) ريالاً، ويتم حجزه أو تحصيله عن طريق (تحويل بنكي / كاش / بطاقة ائتمانية / وغيرها).
3. يُعاد المبلغ أو يُفرج عنه خلال مدة (3 أيام) من تاريخ تسجيل الخروج، بعد التحقق من سلامة الوحدة وعدم وجود تلفيات أو مبالغ مستحقة على السائح.

حالات الخصم من مبلغ التأمين:
1. يجوز الخصم من مبلغ التأمين في حال وجود تلفيات بالوحدة أو محتوياتها، وفقاً للآلية المعتمدة للمرفق والموقعة بين الأطراف والمتضمنة آلية إثبات التلفيات والمستندات المؤيدة للخصم.
2. يجوز الخصم في حال فقدان أي من ممتلكات المرفق، وذلك بحسب التكلفة الفعلية والمثبتة.
3. يتم إشعار السائح بسبب الخصم وقيمته من خلال وسائل التواصل المحددة.

---

التزامات مرفق الضيافة السياحي

1. الالتزام بتسجيل الدخول في الوحدة المطابقة للمواصفات والخدمات وفقاً لمستند الحجز الصادر من مرفق الضيافة السياحي، أو الصادر من منصة حجز إلكترونية تم عرض الخدمات من خلالها.
2. إصدار إيصال مالي باللغتين العربية والإنجليزية يتضمن تفصيل الخدمات وأسعارها، وتسليم السائح نسخة من الإيصال ومن مستند الحجز بعد التوقيع، وعدم خصم أي مبالغ من بطاقة السائح أو المطالبة بها بعد مغادرته وإغلاق الفاتورة.
3. المحافظة على سرية معلومات السائح وعدم استخدامها أو مشاركتها دون علمه، إلا في الحالات المحددة وفقاً للأنظمة واللوائح ذات العلاقة.
4. المحافظة على خصوصية السائح وأمنه وسلامته وممتلكاته أثناء الإقامة.
5. عدم الامتناع عن تسليم الأمتعة المودعة في الاستقبال أو الموجودة في الوحدة التي يشغلها خلال فترة إقامته، وإبلاغه بما يُعثر عليه من مفقودات والاحتفاظ بها مدة لا تقل عن ثلاثين (30) يوماً تبدأ من تاريخ إبلاغه، فإن تعذر إبلاغه فتُبلغ الجهات المختصة.
6. إبلاغ السائح بأي أعمال صيانة أو ما في حكمها، والتي ينتج عنها إزعاج أو ضوضاء قد تؤثر على جودة الإقامة، مع تحديد وقت البدء والانتهاء.
7. توفير وحدة بديلة في مكان قريب ومساوية لنوع المرفق وفئته أو درجة تصنيفه أو أعلى، أو إعادة المبالغ المستحقة وفقاً للأنظمة واللوائح، وذلك عند تأخر تسليم الوحدة لأكثر من ساعتين، أو حالات الإخلاء، أو انقطاع الخدمات الأساسية مثل الكهرباء والمياه ونحوها، أو إغلاق المرفق تنفيذاً لقرارات صادرة من الجهات المختصة.
8. إبلاغ السائح عند تعديل تصنيف مرفق الضيافة السياحي لفئة أو درجة أقل، وإشعاره بحقه في طلب إلغاء الحجز وإعادة المبالغ المالية المستحقة للمدة المتبقية، وفقاً للأنظمة واللوائح ذات العلاقة.
9. إبلاغ السائح بأي تعديل يطرأ على السياسات والتعليمات المتعلقة بالخدمات أو الإقامة بعد إتمام تسجيل الدخول، على ألا يكون التعديل جوهرياً أو مؤثراً في الخدمة المتفق عليها.

---

التزامات السائح

1. الالتزام بالأنظمة واللوائح المعمول بها في المملكة العربية السعودية.
2. الالتزام بالتعليمات والسياسات المتعلقة بضوابط الإقامة لمرفق الضيافة السياحي، ويحق لمرفق الضيافة السياحي في حال ثبت مخالفة السائح فسخ العقد مع مراعاة الأحكام النظامية ذات الصلة.
3. المحافظة على مكونات وسلامة الوحدة وجميع مرافق المرفق ومحتوياته وعدم التسبب في إتلافها.
4. احترام حقوق السياح وحرياتهم، وعدم القيام بأي تصرف من شأنه الإخلال براحتهم أو خصوصيتهم.
5. عدم التدخين في الأماكن العامة وغير المخصصة للتدخين داخل مرفق الضيافة السياحي.
6. إشعار مرفق الضيافة السياحي بالضيوف الذين يرغب السائح في استقبالهم داخل الوحدة، وتمكين المرفق من التحقق من بيانات هوياتهم وتسجيلها في نظام شموس قبل دخولهم، وفقاً للأنظمة والتعليمات ذات العلاقة، دون أخذ صور من وثائق هوياتهم.

---

فيما لم يرد به نصٌ في هذا العقد، تطبق أحكام نظام السياحة، ولائحة مرفق الضيافة السياحي، والأنظمة والتعليمات ذات العلاقة.

في حال وجود استفسارات أو شكاوى يمكن التواصل عبر المركز الموحد للسياحة (930).`;

export const DEFAULT_HOTEL_TERMS_EN = `Tourist Hospitality Facility Policies

Check-In and Check-Out Policy:
1. Check-in starts at 04:00 PM, and check-out must be completed no later than 12:00 PM (Noon).
2. Early check-in or late check-out requests are subject to unit availability and facility approval.

Booking Modification Policy:
1. Approval for extending the stay is subject to unit availability, and the additional rate is calculated based on the applicable rates on the date of modification.
2. Modifications are not effective until approved by the facility.

Refundable Security Deposit Policy:
1. The facility may hold or collect a refundable security deposit.
2. When applied, the security deposit amount is (50) SAR and may be held or collected via (bank transfer / cash / credit card / other).
3. The deposit is refunded or released within (3 days) of check-out after verifying the unit's condition and confirming there are no damages or outstanding dues.

Deductions from the Security Deposit:
1. Deductions may be made in the event of damage to the unit or its contents, in accordance with the facility's approved mechanism signed by both parties, including damage documentation and supporting evidence.
2. Deductions may be made for the loss of any facility property based on the actual documented cost.
3. The guest shall be notified of the reason for and amount of any deduction through the designated communication channels.

---

Hospitality Facility Obligations

1. Provide check-in to a unit matching the specifications and services stated in the booking document issued by the facility or the booking platform.
2. Issue a financial receipt in Arabic and English detailing services and prices, provide the guest with copies of the receipt and signed booking document, and refrain from charging the guest's card or claiming additional amounts after departure and invoice closure.
3. Maintain the confidentiality of guest information and not use or share it without consent, except as required by applicable laws and regulations.
4. Protect the guest's privacy, security, safety, and belongings during the stay.
5. Deliver luggage stored at reception or inside the occupied unit during the stay, notify the guest of any lost items found, and retain them for at least thirty (30) days from the date of notification, or report them to the competent authorities if the guest cannot be reached.
6. Notify the guest of any maintenance work or similar activities that may cause noise or disturbance affecting the stay, specifying start and end times.
7. Provide a comparable or higher-rated nearby alternative unit, or refund due amounts per regulations, in the event of unit handover delays exceeding two hours, evacuations, utility outages (electricity/water), or closure ordered by competent authorities.
8. Inform the guest if the facility's classification is downgraded, and advise them of their right to cancel and receive a refund for the remaining period per applicable regulations.
9. Notify the guest of any updates to stay policies or instructions after check-in, provided such updates are not material and do not affect the agreed service.

---

Guest Obligations

1. Comply with the laws and regulations in force in the Kingdom of Saudi Arabia.
2. Abide by the facility's stay guidelines and policies; if a violation is established, the facility may terminate the contract in accordance with applicable regulations.
3. Preserve the unit, its contents, and all facility amenities without causing damage.
4. Respect the rights and privacy of other guests and refrain from any conduct that disturbs their comfort.
5. Refrain from smoking in public areas and non-smoking areas within the hospitality facility.
6. Notify the facility of any visitors the guest wishes to receive in the unit and allow the facility to verify and register their ID details in the Shomoos system prior to entry, without taking copies of their ID documents.

---

For matters not specified in this contract, the Tourism Law, the Tourist Hospitality Facility Regulations, and related regulations shall apply.

For inquiries or complaints, please contact the Unified Tourism Call Center (930).`;

export function resolveHotelTermsText(
  storedTerms: string | undefined | null,
  lang: 'ar' | 'en'
): string {
  const defaultTemplate = lang === 'en' ? DEFAULT_HOTEL_TERMS_EN : DEFAULT_HOTEL_TERMS_AR;
  const normalized = (storedTerms ?? '').replace(/\r\n/g, '\n').trim();
  if (
    !normalized ||
    normalized === LEGACY_DEFAULT_HOTEL_TERMS_AR.trim() ||
    normalized === LEGACY_DEFAULT_HOTEL_TERMS_EN.trim()
  ) {
    return defaultTemplate;
  }
  return normalized;
}
