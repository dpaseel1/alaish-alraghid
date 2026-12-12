const ARABIC_INDIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const EXTENDED_ARABIC_INDIC_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/** يحوّل أي أرقام عربية/فارسية داخل نص إلى أرقام إنجليزية (0-9) */
export function normalizeDigits(value: string): string {
  return value.replace(/[٠-٩۰-۹]/g, (digit) => {
    const arabicIndex = ARABIC_INDIC_DIGITS.indexOf(digit);
    if (arabicIndex !== -1) return String(arabicIndex);
    const extendedIndex = EXTENDED_ARABIC_INDIC_DIGITS.indexOf(digit);
    return String(extendedIndex);
  });
}

/** كنورمالايز الأرقام العربية + تحويل الفاصلة (عربية أو إنجليزية) إلى نقطة عشرية، لحقول الكسور (الأوجه المحفوظة/المراجعة)
 *  يشمل التحويل الفاصلة الإنجليزية (,) والفاصلة العربية (،) والفاصلة العشرية العربية (٫) التي تُنتجها لوحات المفاتيح
 *  ولوحات الأرقام العربية على الجوال بدل النقطة العادية */
export function normalizeDecimal(value: string): string {
  return normalizeDigits(value).replace(/[,،٫]/g, ".");
}

/** تقريب لخانة عشرية واحدة - يمنع ظهور أرقام مثل 12.499999999 الناتجة عن جمع الكسور العشرية (أنصاف وأرباع الأوجه) */
export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
