import "server-only";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/db";

/**
 * إعدادات الموقع العامة (صف وحيد). ترجع null إن لم يُخصَّص شعار بعد.
 * مخزَّنة مؤقتًا لأنها تُقرأ في كل صفحة (كل الـ layouts) وتحتوي شعار الموقع
 * كصورة كاملة - بدون هذا التخزين المؤقت يُعاد نقل الشعار كاملًا مع كل طلب.
 */
export const getSiteSettings = unstable_cache(
  async () => db.appSettings.findUnique({ where: { id: "main" } }),
  ["app-settings"],
  { tags: ["app-settings"], revalidate: 3600 }
);
