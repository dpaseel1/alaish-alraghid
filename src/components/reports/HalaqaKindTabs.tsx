import Link from "next/link";
import { HALAQA_KINDS, HALAQA_KIND_LABELS } from "@/lib/halaqaKind";
import type { HalaqaKind } from "@/generated/prisma/client";

/** تبويبات "حلقات القرآن / حلقات التفسير / البرامج الأخرى": إحصائيات كل نوع مستقلة. تحافظ على باقي معاملات الرابط */
export function HalaqaKindTabs({
  current,
  basePath,
  params,
}: {
  current: HalaqaKind;
  basePath: string;
  params?: Record<string, string | undefined>;
}) {
  return (
    <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1 print:hidden">
      {HALAQA_KINDS.map((k) => {
        const qs = new URLSearchParams();
        for (const [key, v] of Object.entries(params ?? {})) if (v) qs.set(key, v);
        qs.set("kind", k);
        const active = k === current;
        return (
          <Link
            key={k}
            href={`${basePath}?${qs.toString()}`}
            className={`rounded-lg px-4 py-1.5 text-sm font-medium transition ${
              active ? "bg-brand text-white" : "text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700"
            }`}
          >
            {HALAQA_KIND_LABELS[k]}
          </Link>
        );
      })}
    </div>
  );
}
