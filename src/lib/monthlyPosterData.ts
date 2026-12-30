import "server-only";
import { buildSupervisorDashboard } from "@/lib/supervisorDashboard";
import type { HalaqaKind, User } from "@/generated/prisma/client";
import type { PosterNumbers } from "@/lib/monthlyPoster";

const TOP_COUNT = 5;

/** أرقام منشور التقرير الشهري من نفس حسابات لوحة الإشراف والمتابعة، حتى تتطابق مع ملف PDF لنفس الفترة */
export async function buildPosterNumbers(user: User, kind: HalaqaKind, from: Date, to: Date): Promise<PosterNumbers> {
  const data = await buildSupervisorDashboard({ user, kind, from, to });
  const shortName = (name: string) => name.replace(/^حلقة\s+/, "").replace(/(\p{L})(\d)/gu, "$1 $2").trim();
  const top = (value: (h: (typeof data.halaqat)[number]) => number) =>
    data.halaqat
      .map((h) => ({ name: shortName(h.name), value: Math.round(value(h)) }))
      .filter((r) => r.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, TOP_COUNT);

  // الأكثر انتظامًا: أعلى نسبة حضور للطالبات بين الحلقات التي انعقدت ثلثي أيامها المقررة على الأقل، فلا تتصدر
  // حلقة انعقدت يومين فقط بحضور كامل. تُعرض الخمس الأولى بترتيب الحلقات اليدوي
  const regularity = (h: (typeof data.halaqat)[number]) => {
    const held = h.dayStates.filter((d) => d.state === "HELD").length;
    return h.meetingDates.length > 0 && held / h.meetingDates.length >= 2 / 3 ? h.studentsRate : 0;
  };
  const regularIds = new Set(
    [...data.halaqat]
      .filter((h) => regularity(h) > 0)
      .sort((a, b) => regularity(b) - regularity(a))
      .slice(0, TOP_COUNT)
      .map((h) => h.id)
  );

  return {
    halaqat: data.halaqat.length,
    memorized: Math.round(data.summary.totalMemorized),
    reviewed: Math.round(data.summary.totalReview),
    topMemorized: top((h) => h.halaqaTotals.memorized),
    topReviewed: top((h) => h.halaqaTotals.reviewTotal),
    regular: data.halaqat.filter((h) => regularIds.has(h.id)).map((h) => shortName(h.name)),
  };
}
