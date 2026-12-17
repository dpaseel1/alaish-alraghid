"use client";

import { useState } from "react";
import { Noto_Naskh_Arabic } from "next/font/google";
import { DownloadIcon } from "@/components/icons";
import type { SupervisorDashboardData } from "@/lib/supervisorDashboard";
import type { HalaqaKind } from "@/generated/prisma/client";
import { HALAQA_KIND_FILE_PREFIX } from "@/lib/halaqaKind";

// خط ملف حلقات القرآن: النيل غير متوفر في Google Fonts، فالبديل المعتمد نوتو نسخ عريض
const naskh = Noto_Naskh_Arabic({ weight: "700", subsets: ["arabic"], preload: false });

/** حلقات القرآن تُصدَّر بالتصميم المفصّل (A4 أفقي، صفحة لكل حلقة)، والتفسير والبرامج الأخرى بالتصدير العام - كل نوع في ملف مستقل */
export function SupervisorDashboardExportButton({ data, kind }: { data: SupervisorDashboardData; kind: HalaqaKind }) {
  const [busy, setBusy] = useState(false);

  async function handleClick() {
    setBusy(true);
    try {
      if (kind === "QURAN") {
        const { downloadQuranDashboardPdf } = await import("@/lib/exportQuranDashboardPdf");
        await downloadQuranDashboardPdf(data, naskh.style.fontFamily);
      } else {
        const { downloadSupervisorDashboardPdf } = await import("@/lib/exportSupervisorDashboardPdf");
        await downloadSupervisorDashboardPdf(data, HALAQA_KIND_FILE_PREFIX[kind]);
      }
    } catch (err) {
      console.error("Supervisor dashboard PDF export failed:", err);
      alert("تعذّر إنشاء ملف PDF، حاولي مرة أخرى");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={handleClick}
      className="inline-flex items-center gap-1.5 rounded-lg bg-brand text-white text-sm font-medium px-4 py-2 hover:bg-brand-dark transition print:hidden disabled:opacity-50"
    >
      <DownloadIcon className="h-4 w-4" />
      {busy ? "جاري التجهيز..." : "تصدير PDF"}
    </button>
  );
}
