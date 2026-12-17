/**
 * عرض التاريخ في الملفات المصدَّرة: اليوم ثم الشهر ثم السنة (17/12/2026) بدل صيغة ISO (2026-12-17).
 * يقبل نص ISO (yyyy-mm-dd) أو Date مخزّن كمنتصف ليل UTC ليوم الرياض. لا يستورد "server-only" لأنه يُستخدم في المتصفح أيضًا.
 */
export function displayDate(value: string | Date, sep = "/"): string {
  const iso = typeof value === "string" ? value.slice(0, 10) : value.toISOString().slice(0, 10);
  const [y, m, d] = iso.split("-");
  return [d, m, y].join(sep);
}

/** لأسماء الملفات: الشَّرطة بدل "/" لأن "/" غير مسموح في اسم الملف */
export const fileDate = (value: string | Date) => displayDate(value, "-");
