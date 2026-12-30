import { displayDate } from "@/lib/displayDate";

/** لا تستورد "server-only": تُستخدم من نافذة الدعوة (متصفح) ومن الخادم */

export function toArabicDigits(value: string): string {
  return value.replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
}

function parseIso(dateIso: string): Date {
  return new Date(`${dateIso}T00:00:00.000Z`);
}

/** "الأربعاء" */
export function arabicWeekday(dateIso: string): string {
  return new Intl.DateTimeFormat("ar", { timeZone: "UTC", weekday: "long" }).format(parseIso(dateIso));
}

/** "٢١ / ٧ / ١٤٤٨هـ" */
export function hijriNumeric(dateIso: string): string {
  const parts = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", {
    timeZone: "UTC",
    day: "numeric",
    month: "numeric",
    year: "numeric",
  }).formatToParts(parseIso(dateIso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return toArabicDigits(`${get("day")} / ${get("month")} / ${get("year")}هـ`);
}

/** "16:30" ← "٤:٣٠ مساءً" */
export function arabicTime(time: string): string {
  const [h, m] = time.split(":").map(Number);
  return toArabicDigits(`${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "صباحًا" : "مساءً"}`);
}

export function interviewSummary(dateIso: string, time: string): string {
  return `${arabicWeekday(dateIso)} ${hijriNumeric(dateIso)} (${displayDate(dateIso)}) الساعة ${arabicTime(time)}`;
}

export function buildInterviewMessage({ dateIso, time, link }: { dateIso: string; time: string; link: string }): string {
  return `صباح السرور أستاذتنا الفاضلة.. 🌿
وصلنا تسجيلك عبر الموقع الإلكتروني لمقرأة العيش الرغيد 📁
لإكمال إجراءات القبول، ستكون هناك مقابلة شخصية واختبار للتلاوة، وذلك وفق التفاصيل الآتية:
*اليوم*: ${arabicWeekday(dateIso)}
*التاريخ*: ${hijriNumeric(dateIso)}
*الوقت*: ${arabicTime(time)}
*رابط المقابلة*: ${link}

نرجو التكرم بتأكيد حضورك في الموعد المحدد، وفي حال وجود أي استفسار أو تعارض في الوقت فنعيد الجدولة بما يتناسب معك بإذن الله.

نسأل الله لكِ الفتح والتوفيق، وأن يجعلك على ثغر يحبه ويرضاه 📖🍃`;
}

/** رقم الجوال بصيغة واتساب الدولية (بلا + أو أصفار)، أو null إن لم تتضح دولته فتختار المرسِلة جهة الاتصال بنفسها */
export function toWhatsAppNumber(phone: string | null | undefined): string | null {
  const raw = (phone ?? "").trim();
  const digits = raw.replace(/\D/g, "");
  if (/^05\d{8}$/.test(digits)) return `966${digits.slice(1)}`;
  if (/^5\d{8}$/.test(digits)) return `966${digits}`;
  if (/^00[1-9]\d{8,13}$/.test(digits)) return digits.slice(2);
  if (raw.startsWith("+") && /^[1-9]\d{8,13}$/.test(digits)) return digits;
  if (/^9665\d{8}$/.test(digits)) return digits;
  return null;
}
