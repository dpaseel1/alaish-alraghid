import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, isAdminRole } from "@/lib/session";
import { db } from "@/lib/db";
import { buildHalaqaFinalReport, ATTENDANCE_THRESHOLD, type FinalReportStudent } from "@/lib/halaqaFinalReport";
import { formatRiyadhDate } from "@/lib/dateFormat";
import { HALAQA_DAYS, HALAQA_DAY_LABELS, type HalaqaDay } from "@/lib/halaqaDays";
import { StatCard } from "@/components/dashboard/StatCard";
import { PrintButton } from "@/components/reports/PrintButton";
import { BookIcon, CalendarIcon, TrophyIcon, ChartIcon } from "@/components/icons";

function parseDateParam(raw: string | undefined): Date | null {
  if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const d = new Date(`${raw}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function StudentsTable({ title, students, tone }: { title: string; students: FinalReportStudent[]; tone: "good" | "bad" }) {
  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden shadow-sm print:shadow-none print:break-inside-avoid">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700">
        <h2
          className={`font-semibold ${tone === "good" ? "text-emerald-700 dark:text-emerald-400" : "text-slate-700 dark:text-slate-200"}`}
        >
          {title} ({students.length})
        </h2>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-right">
              <th className="px-4 py-3 font-medium">#</th>
              <th className="px-4 py-3 font-medium">الطالبة</th>
              <th className="px-4 py-3 font-medium">نسبة الحضور</th>
              <th className="px-4 py-3 font-medium">حضرت</th>
              <th className="px-4 py-3 font-medium">غياب بعذر</th>
              <th className="px-4 py-3 font-medium">غياب بدون عذر</th>
              <th className="px-4 py-3 font-medium">بلا تسجيل</th>
              <th className="px-4 py-3 font-medium">الأوجه</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
            {students.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-slate-400 dark:text-slate-500">
                  لا توجد طالبات
                </td>
              </tr>
            )}
            {students.map((s, i) => (
              <tr key={s.id}>
                <td className="px-4 py-2.5 text-slate-400 dark:text-slate-500">{i + 1}</td>
                <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-100">{s.name}</td>
                <td className="px-4 py-2.5">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      s.qualified
                        ? "bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400"
                        : "bg-red-100 dark:bg-red-950/40 text-red-700 dark:text-red-400"
                    }`}
                  >
                    {s.rate}%
                  </span>
                </td>
                <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{s.present}</td>
                <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{s.excused}</td>
                <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{s.unexcused}</td>
                <td className="px-4 py-2.5 text-slate-400 dark:text-slate-500">{s.notRecorded}</td>
                <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{s.pagesMemorized}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default async function HalaqaFinalReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const { id } = await params;
  const { from: fromParam } = await searchParams;
  const user = await requireUser();

  const halaqa = await db.halaqa.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      days: true,
      quota: true,
      maxStudents: true,
      createdAt: true,
      endDate: true,
      trackId: true,
      teacherId: true,
      teacher: { select: { name: true } },
      track: { select: { name: true } },
    },
  });
  if (!halaqa) notFound();

  const canView =
    isAdminRole(user.role) ||
    (user.role === "SUPERVISOR" && !!user.supervisedTrackId && halaqa.trackId === user.supervisedTrackId) ||
    (user.role === "TEACHER" && halaqa.teacherId === user.id);
  if (!canView) {
    return (
      <div className="rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/40 p-6 text-red-700 dark:text-red-400">
        لا تملكين صلاحية عرض تقرير هذه الحلقة
      </div>
    );
  }

  const report = await buildHalaqaFinalReport(halaqa, parseDateParam(fromParam));
  const qualified = report.students.filter((s) => s.qualified);
  const notQualified = report.students.filter((s) => !s.qualified);
  const daysLabel = halaqa.days.length
    ? halaqa.days.map((d) => HALAQA_DAY_LABELS[d as HalaqaDay]).join("، ")
    : HALAQA_DAYS.slice(0, 5).map((d) => HALAQA_DAY_LABELS[d]).join("، ");

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <Link href={`/halaqat/${halaqa.id}`} className="text-sm text-brand hover:underline print:hidden">
            → العودة لصفحة الحلقة
          </Link>
          <h1 className="text-xl font-bold text-slate-800 dark:text-slate-100 mt-1">
            {report.isEnded ? "التقرير الختامي" : "تقرير الحضور حتى اليوم"} — {halaqa.name}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {halaqa.track?.name ? `${halaqa.track.name} · ` : ""}
            المعلمة: {halaqa.teacher?.name ?? "—"} · الأيام: {daysLabel}
            {halaqa.quota ? ` · النصاب: ${halaqa.quota}` : ""}
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            الفترة: من {formatRiyadhDate(report.from)} إلى {formatRiyadhDate(report.to)}
            {!report.isEnded && " (الحلقة لم تنتهِ بعد)"}
          </p>
        </div>
        <PrintButton label="طباعة / حفظ PDF" />
      </div>

      <form method="get" className="flex flex-wrap items-end gap-3 print:hidden">
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">احتساب الحضور من تاريخ</label>
          <input
            type="date"
            name="from"
            dir="ltr"
            defaultValue={report.from.toISOString().slice(0, 10)}
            className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
          />
        </div>
        <button
          type="submit"
          className="rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          تحديث
        </button>
      </form>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="عدد الجلسات المنعقدة" value={report.sessionsCount} icon={<CalendarIcon className="h-6 w-6" />} />
        <StatCard
          label="عدد الطالبات"
          value={halaqa.maxStudents ? `${report.students.length} / ${halaqa.maxStudents}` : report.students.length}
          icon={<BookIcon className="h-6 w-6" />}
        />
        <StatCard
          label={`حضرن أكثر من ${ATTENDANCE_THRESHOLD}٪`}
          value={`${qualified.length}${report.students.length ? ` (${Math.round((qualified.length / report.students.length) * 100)}٪)` : ""}`}
          icon={<TrophyIcon className="h-6 w-6" />}
        />
        <StatCard label="متوسط نسبة الحضور" value={`${report.averageRate}%`} icon={<ChartIcon className="h-6 w-6" />} />
      </div>

      {report.sessionsCount === 0 ? (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-6 text-amber-700 dark:text-amber-400">
          لا توجد جلسات مسجّل فيها حضور ضمن هذه الفترة، لذا لا يمكن حساب نسب الحضور.
        </div>
      ) : (
        <>
          <p className="text-xs text-slate-400 dark:text-slate-500">
            نسبة الحضور = عدد مرات الحضور ÷ عدد الجلسات المنعقدة ({report.sessionsCount}). الجلسة المنعقدة هي يوم سُجّل فيه
            حضور أو غياب لطالبة واحدة على الأقل.
          </p>
          <StudentsTable title={`الطالبات اللاتي حضرن أكثر من ${ATTENDANCE_THRESHOLD}٪`} students={qualified} tone="good" />
          <StudentsTable title={`الطالبات اللاتي حضرن ${ATTENDANCE_THRESHOLD}٪ فأقل`} students={notQualified} tone="bad" />
        </>
      )}
    </div>
  );
}
