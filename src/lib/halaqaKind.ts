import type { HalaqaKind } from "@/generated/prisma/client";

/** لا تستورد "server-only": يُستخدم من نموذج الحلقة (عميل) ومن الخادم */
export const HALAQA_KINDS = ["QURAN", "TAFSIR", "OTHER"] as const satisfies readonly HalaqaKind[];

export const HALAQA_KIND_LABELS: Record<HalaqaKind, string> = {
  QURAN: "حلقات القرآن",
  TAFSIR: "حلقات التفسير",
  OTHER: "البرامج الأخرى",
};

export const HALAQA_KIND_HINTS: Record<HalaqaKind, string> = {
  QURAN: "حفظ أو مراجعة أو تلاوة",
  TAFSIR: "تفسير القرآن",
  OTHER: "برامج العيش الرغيد الأخرى",
};

/** اسم ملف التصدير لكل نوع */
export const HALAQA_KIND_FILE_PREFIX: Record<HalaqaKind, string> = {
  QURAN: "حلقات_القرآن",
  TAFSIR: "حلقات_التفسير",
  OTHER: "البرامج_الأخرى",
};

export function parseHalaqaKind(value: string | null | undefined): HalaqaKind {
  return value === "TAFSIR" || value === "OTHER" ? value : "QURAN";
}
