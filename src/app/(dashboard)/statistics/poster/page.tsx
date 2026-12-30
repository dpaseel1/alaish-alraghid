import Link from "next/link";
import { requireRole } from "@/lib/session";
import { recentHijriMonths, riyadhToday } from "@/lib/timezone";
import { getSiteSettings } from "@/lib/settings";
import { parseHalaqaKind } from "@/lib/halaqaKind";
import { displayDate, fileDate } from "@/lib/displayDate";
import { buildPosterNumbers } from "@/lib/monthlyPosterData";
import { HalaqaKindTabs } from "@/components/reports/HalaqaKindTabs";
import { PosterEditorLoader } from "@/components/poster/PosterEditorLoader";

function parseDate(raw: string | undefined): Date | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const d = new Date(`${raw}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const toIso = (d: Date) => d.toISOString().slice(0, 10);

export default async function PosterPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; from?: string; to?: string }>;
}) {
  const user = await requireRole("ADMIN", "SUPERVISOR");
  const params = await searchParams;
  const kind = parseHalaqaKind(params.kind);
  const months = recentHijriMonths(12);
  const today = riyadhToday();

  // الشهر الهجري الحالي افتراضيًا، أو أي مدى صحيح (بداية قبل النهاية)
  let from = parseDate(params.from) ?? months[0].from;
  let to = parseDate(params.to) ?? months[0].to;
  if (to > today) to = today;
  if (from > to) ({ from, to } = months[0]);
  const month = months.find((m) => +m.from === +from && +m.to === +to);

  const [numbers, settings] = await Promise.all([buildPosterNumbers(user, kind, from, to), getSiteSettings()]);
  const dateClass = "rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm";

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/statistics?kind=${kind}`} className="text-sm text-brand hover:underline">
          → الإحصاءات والتقارير
        </Link>
        <h1 className="text-xl font-bold text-slate-800 dark:text-slate-100 mt-2">منشور التقرير الشهري</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          الأرقام من الموقع للفترة {displayDate(from)} إلى {displayDate(to)}
          {month ? ` (${month.label})` : ""}، وتقدرين تعدلين كل شيء قبل التحميل
        </p>
      </div>

      <HalaqaKindTabs current={kind} basePath="/statistics/poster" params={{ from: params.from, to: params.to }} />

      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap gap-2">
          {months.slice(0, 6).map((m) => (
            <Link
              key={toIso(m.from)}
              href={`/statistics/poster?kind=${kind}&from=${toIso(m.from)}&to=${toIso(m.to)}`}
              className={`rounded-full px-3 py-1.5 text-xs font-medium ${
                m === month ? "bg-brand text-white" : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600"
              }`}
            >
              {m.label}
            </Link>
          ))}
        </div>
        <form method="get" className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="kind" value={kind} />
          <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <span className="block">أو من تاريخ</span>
            <input type="date" name="from" key={toIso(from)} defaultValue={toIso(from)} max={toIso(today)} className={dateClass} />
          </label>
          <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <span className="block">إلى تاريخ</span>
            <input type="date" name="to" key={toIso(to)} defaultValue={toIso(to)} max={toIso(today)} className={dateClass} />
          </label>
          <button type="submit" className="rounded-lg bg-brand text-white text-sm font-medium px-5 py-2 hover:bg-brand-dark">
            اعرضي أرقام الفترة
          </button>
        </form>
      </div>

      <PosterEditorLoader
        key={`${kind}-${toIso(from)}-${toIso(to)}`}
        numbers={numbers}
        siteLogo={settings?.logoUrl ?? "/certificate/logo-alaish.png"}
        fileName={`التقرير-الشهري-${month ? month.label.replace(/\s+/g, "-") : `${fileDate(from)}_${fileDate(to)}`}`}
      />
    </div>
  );
}
