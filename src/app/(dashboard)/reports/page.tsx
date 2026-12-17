import { requireRole } from "@/lib/session";
import { db } from "@/lib/db";
import { riyadhToday } from "@/lib/timezone";
import { MemorizationChart } from "@/components/reports/MemorizationChart";
import { PrintButton } from "@/components/reports/PrintButton";
import { ExportButton } from "@/components/export/ExportButton";
import { STUDENT_ATTENDANCE_LABELS } from "@/lib/studentAttendance";
import { formatRiyadhDate } from "@/lib/dateFormat";
import { round1 } from "@/lib/numbers";
import { HalaqaKindTabs } from "@/components/reports/HalaqaKindTabs";
import { parseHalaqaKind } from "@/lib/halaqaKind";

function toDateInputValue(d: Date) {
  return d.toISOString().slice(0, 10);
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ halaqaId?: string; from?: string; to?: string; kind?: string }>;
}) {
  const user = await requireRole("ADMIN", "SUPERVISOR");
  const params = await searchParams;

  // كل نوع (قرآن / تفسير / برامج أخرى) له تقاريره وتصديره المستقل
  const kind = parseHalaqaKind(params.kind);
  const halaqaScope = {
    kind,
    ...(user.role === "SUPERVISOR" ? { trackId: user.supervisedTrackId ?? "__no_track__" } : {}),
  };

  // كل التواريخ في القاعدة مخزّنة كمنتصف ليل UTC ليوم الرياض، فالتصفية تتم بتواريخ UTC مباشرة.
  // (سابقًا كانت setHours/setDate المحلية تُزيح المدى بيوم كامل حسب المنطقة الزمنية للسيرفر)
  const parseDateParam = (raw: string | undefined) => {
    if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
    const d = new Date(`${raw}T00:00:00.000Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  };
  const defaultTo = riyadhToday();
  const defaultFrom = new Date(defaultTo);
  defaultFrom.setUTCDate(defaultFrom.getUTCDate() - 30);

  const fromDate = parseDateParam(params.from) ?? defaultFrom;
  const toDate = parseDateParam(params.to) ?? defaultTo;

  const halaqaId = params.halaqaId || undefined;

  const absenteesWhere = {
    status: { in: ["ABSENT_EXCUSED" as const, "ABSENT_UNEXCUSED" as const] },
    student: { isActive: true },
    attendanceLog: {
      date: { gte: fromDate, lte: toDate },
      halaqa: { ...halaqaScope, ...(halaqaId ? { id: halaqaId } : {}) },
    },
  };

  const [halaqatForSelect, halaqat, absentees, absenteesCount, periodRecords] = await Promise.all([
    db.halaqa.findMany({
      where: { ...halaqaScope, isActive: true },
      select: { id: true, name: true },
      orderBy: [{ order: "asc" }, { name: "asc" }], // نفس الترتيب اليدوي في صفحة الحلقات
    }),
    db.halaqa.findMany({
      where: {
        ...halaqaScope,
        isActive: true,
        ...(halaqaId ? { id: halaqaId } : {}),
      },
      select: {
        id: true,
        name: true,
        students: {
          where: { isActive: true },
          select: { id: true, name: true },
        },
      },
      orderBy: [{ order: "asc" }, { name: "asc" }], // نفس الترتيب اليدوي في صفحة الحلقات
    }),
    db.studentAttendance.findMany({
      where: absenteesWhere,
      include: {
        student: { select: { name: true } },
        attendanceLog: { select: { date: true, halaqa: { select: { name: true } } } },
      },
      orderBy: { attendanceLog: { date: "desc" } },
      take: 500,
    }),
    db.studentAttendance.count({ where: absenteesWhere }),
    // الرسوم البيانية تعكس الفترة المختارة فعلًا (سابقًا كانت تعرض الإجمالي التراكمي منذ التسجيل مهما تغيّرت التواريخ)
    db.memorizationRecord.findMany({
      where: {
        date: { gte: fromDate, lte: toDate },
        student: { isActive: true, halaqa: { ...halaqaScope, isActive: true, ...(halaqaId ? { id: halaqaId } : {}) } },
      },
      select: { studentId: true, pagesMemorized: true },
    }),
  ]);

  const pagesByStudent = new Map<string, number>();
  for (const r of periodRecords) {
    pagesByStudent.set(r.studentId, (pagesByStudent.get(r.studentId) ?? 0) + r.pagesMemorized);
  }

  const halaqaChartData = halaqat.map((h) => ({
    name: h.name,
    value: round1(h.students.reduce((sum, s) => sum + (pagesByStudent.get(s.id) ?? 0), 0)),
  }));

  const exportQuery = new URLSearchParams({
    kind,
    ...(halaqaId ? { halaqaId } : {}),
    from: toDateInputValue(fromDate),
    to: toDateInputValue(toDate),
  }).toString();

  const singleHalaqa = halaqaId ? halaqat[0] : undefined;
  const studentChartData =
    singleHalaqa?.students
      .map((s) => ({ name: s.name, value: round1(pagesByStudent.get(s.id) ?? 0) }))
      .sort((a, b) => b.value - a.value) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800 dark:text-slate-100">التقارير والإحصائيات</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            مستوى التحصيل في الحفظ وقوائم الغياب القابلة للتصفية
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ExportButton href={`/api/export/students?${exportQuery}`} label="تصدير الطالبات" />
          <ExportButton href={`/api/export/attendance?${exportQuery}`} label="تصدير الحضور والغياب" />
          <ExportButton href={`/api/export/grades?${exportQuery}`} label="تصدير الدرجات" />
          <ExportButton href={`/api/export/all?${exportQuery}`} label="تصدير الكل" emphasize />
          <PrintButton />
        </div>
      </div>

      <HalaqaKindTabs current={kind} basePath="/reports" params={{ from: params.from, to: params.to }} />

      <form
        method="get"
        className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5 shadow-sm flex flex-wrap items-end gap-4 print:hidden"
      >
        <input type="hidden" name="kind" value={kind} />
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">الحلقة</label>
          <select
            name="halaqaId"
            defaultValue={halaqaId ?? ""}
            className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm bg-white dark:bg-slate-800"
          >
            <option value="">كل الحلقات</option>
            {halaqatForSelect.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">من تاريخ</label>
          <input
            type="date"
            name="from"
            defaultValue={toDateInputValue(fromDate)}
            className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">إلى تاريخ</label>
          <input
            type="date"
            name="to"
            defaultValue={toDateInputValue(toDate)}
            className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
          />
        </div>
        <button
          type="submit"
          className="rounded-lg bg-brand text-white text-sm font-medium px-5 py-2 hover:bg-brand-dark transition"
        >
          تصفية
        </button>
      </form>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-6 shadow-sm">
        <h2 className="font-semibold text-slate-800 dark:text-slate-100 mb-4">
          الأوجه المسجّلة حسب الحلقة خلال الفترة المختارة
        </h2>
        <MemorizationChart data={halaqaChartData} barName="الأوجه المسجّلة" />
      </div>

      {singleHalaqa && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-6 shadow-sm">
          <h2 className="font-semibold text-slate-800 dark:text-slate-100 mb-4">
            توزيع الأوجه بين طالبات {singleHalaqa.name} خلال الفترة
          </h2>
          <MemorizationChart
            data={studentChartData}
            barName="الأوجه المسجّلة"
            color="#b45309"
          />
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden shadow-sm">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700">
          <h2 className="font-semibold text-slate-800 dark:text-slate-100">
            قائمة الغياب ({absenteesCount}) — من {formatRiyadhDate(fromDate)} إلى{" "}
            {formatRiyadhDate(toDate)}
          </h2>
          {absenteesCount > absentees.length && (
            <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
              يُعرض أحدث {absentees.length} حالة فقط، وللقائمة الكاملة استخدمي &quot;تصدير الحضور والغياب&quot;
            </p>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-right">
                <th className="px-5 py-3 font-medium">الطالبة</th>
                <th className="px-5 py-3 font-medium">الحلقة</th>
                <th className="px-5 py-3 font-medium">التاريخ</th>
                <th className="px-5 py-3 font-medium">الحالة</th>
                <th className="px-5 py-3 font-medium">سبب الغياب</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {absentees.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-slate-400 dark:text-slate-500">
                    لا توجد حالات غياب مسجّلة في هذه الفترة
                  </td>
                </tr>
              )}
              {absentees.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800">
                  <td className="px-5 py-3 font-medium text-slate-800 dark:text-slate-100">
                    {a.student.name}
                  </td>
                  <td className="px-5 py-3 text-slate-600 dark:text-slate-300">
                    {a.attendanceLog.halaqa.name}
                  </td>
                  <td className="px-5 py-3 text-slate-600 dark:text-slate-300" dir="ltr">
                    {formatRiyadhDate(a.attendanceLog.date)}
                  </td>
                  <td className="px-5 py-3 text-slate-600 dark:text-slate-300">
                    {STUDENT_ATTENDANCE_LABELS[a.status]}
                  </td>
                  <td className="px-5 py-3 text-slate-600 dark:text-slate-300">
                    {a.reason ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
