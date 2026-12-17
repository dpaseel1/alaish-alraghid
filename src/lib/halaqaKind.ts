import type { HalaqaKind } from "@/generated/prisma/client";

/** لا تستورد "server-only": يُستخدم من نموذج الحلقة (عميل) ومن الخادم */
export const HALAQA_KINDS = ["QURAN", "OTHER"] as const satisfies readonly HalaqaKind[];

export const HALAQA_KIND_LABELS: Record<HalaqaKind, string> = {
  QURAN: "حلقات القرآن",
  OTHER: "البرامج الأخرى",
};

export const HALAQA_KIND_HINTS: Record<HalaqaKind, string> = {
  QURAN: "حفظ أو مراجعة أو تلاوة",
  OTHER: "تفسير وبرامج العيش الرغيد الأخرى",
};

export function parseHalaqaKind(value: string | null | undefined): HalaqaKind {
  return value === "OTHER" ? "OTHER" : "QURAN";
}
