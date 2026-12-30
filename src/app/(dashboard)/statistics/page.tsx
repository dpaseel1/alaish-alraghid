import Link from "next/link";
import { requireUser } from "@/lib/session";
import { db } from "@/lib/db";
import { riyadhToday, riyadhWeekDays } from "@/lib/timezone";
import { HALAQA_DAYS } from "@/lib/halaqaDays";
import { round1 } from "@/lib/numbers";
import { StatCard } from "@/components/dashboard/StatCard";
import { TrendChart } from "@/components/statistics/TrendChart";
import { MemorizationChart } from "@/components/reports/MemorizationChart";
import { BookIcon, TrophyIcon, CalendarIcon, MosqueIcon, LogIcon, TeacherIcon } from "@/components/icons";
import { PrintButton } from "@/components/reports/PrintButton";
import { PeriodReport } from "@/components/statistics/PeriodReport";
import { HalaqaKindTabs } from "@/components/reports/HalaqaKindTabs";
import { parseHalaqaKind } from "@/lib/halaqaKind";
import { summarizeNationalities, type NationalitySummary } from "@/lib/nationality";

const WEEKS_COUNT = 12;

function weekStartUTC(d: Date): Date {
  const start = new Date(d);
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  start.setUTCHours(0, 0, 0, 0);
  return start;
}

function weekLabel(d: Date): string {
  const parts = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura", {
    timeZone: "UTC",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  return `${month}/${day}`;
}

function NationalityList({ summary }: { summary: NationalitySummary }) {
  return (
    <ul className="space-y-1">
      {summary.items.map((n) => (
        <li key={n.label} className="flex justify-between gap-3">
          <span>{n.label}</span>
          <span className="font-semibold">{n.count}</span>
        </li>
      ))}
      {summary.missing > 0 && (
        <li className="flex justify-between gap-3 text-slate-400 dark:text-slate-500">
          <span>غير مسجّلة</span>
          <span>{summary.missing}</span>
        </li>
      )}
      {summary.unknown.length > 0 && (
        <li className="text-xs text-amber-700 dark:text-amber-400">غير واضحة: {summary.unknown.join("، ")}</li>
      )}
    </ul>
  );
}

export default async function StatisticsPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; halaqaId?: string; from?: string; to?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const kind = parseHalaqaKind(params.kind);

  // إحصائيات كل نوع (قرآن / تفسير / برامج أخرى) مستقلة؛ المعلمة ترى حلقتها فقط أيًّا كان نوعها
  const halaqaScope: Record<string, unknown> = { isActive: true };
  if (user.role !== "TEACHER") halaqaScope.kind = kind;
  if (user.role === "SUPERVISOR") {
    halaqaScope.trackId = user.supervisedTrackId ?? "__no_track__";
  } else if (user.role === "TEACHER") {
    const own = await db.halaqa.findUnique({ where: { teacherId: user.id } });
    if (!own) {
      return (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-6 text-amber-700 dark:text-amber-400">
          لا توجد حلقة مرتبطة بحسابك بعد. تواصلي مع المشرفة أو المديرة.
        </div>
      );
    }
    halaqaScope.id = own.id;
  }

  const today = riyadhToday();
  const currentWeekStart = riyadhWeekDays()[0];
  const rangeStart = new Date(currentWeekStart);
  rangeStart.setUTCDate(rangeStart.getUTCDate() - 7 * (WEEKS_COUNT - 1));

  const [halaqat, students, memorizationRecords, attendanceRecords, submittedTodayLogs] = await Promise.all([
    db.halaqa.findMany({
      where: halaqaScope,
      select: {
        id: true,
        name: true,
        trackId: true,
        track: { select: { name: true, type: true } },
        days: true,
        endDate: true,
        teacher: { select: { id: true, status: true, nationality: true } },
      },
      orderBy: [{ order: "asc" }, { name: "asc" }], // نفس الترتيب اليدوي في صفحة الحلقات
    }),
    db.student.findMany({
      where: { isActive: true, halaqa: halaqaScope },
      select: { id: true, halaqaId: true, memorizedPagesTotal: true, reviewedPagesTotal: true, nationality: true },
    }),
    db.memorizationRecord.findMany({
      where: { date: { gte: rangeStart }, student: { isActive: true, halaqa: halaqaScope } },
      select: { date: true, pagesMemorized: true, student: { select: { halaqaId: true } } },
    }),
    db.studentAttendance.findMany({
      where: {
        student: { isActive: true },
        attendanceLog: { date: { gte: rangeStart }, halaqa: halaqaScope },
      },
      select: { status: true, attendanceLog: { select: { date: true } } },
    }),
    db.attendanceLog.findMany({
      where: { date: today, dataSubmitted: true, halaqa: halaqaScope },
      select: { halaqaId: true },
    }),
  ]);

  // حلقات مسارات الحفظ (أو بلا مسار) فقط: في مسارات المراجعة/التلاوة/التفسير خانة "الأوجه" تعني أوجه مراجعة أو
  // تلاوة أو تفسير، فدمجها مع الحفظ كان يضخّم "متوسط الأوجه المحفوظة" واتجاه الحفظ الأسبوعي
  const hifzHalaqaIds = new Set(
    halaqat.filter((h) => !h.track || h.track.type === "HIFZ").map((h) => h.id)
  );

  // ===== بطاقات KPI =====
  const totalStudents = students.length;
  const hifzStudents = students.filter((s) => hifzHalaqaIds.has(s.halaqaId));
  const avgPages = hifzStudents.length
    ? round1(hifzStudents.reduce((sum, s) => sum + s.memorizedPagesTotal, 0) / hifzStudents.length)
    : 0;
  const totalReviewedPages = round1(students.reduce((sum, s) => sum + s.reviewedPagesTotal, 0));

  const studentNationalities = summarizeNationalities(students.map((s) => s.nationality));
  // معلمات حلقات التبويب المختار (الحلقة لها معلمة واحدة، والمعلمة لها حلقة واحدة، فلا تكرار)
  const teacherNationalities = summarizeNationalities(
    halaqat.flatMap((h) => (h.teacher?.status === "ACTIVE" ? [h.teacher.nationality] : []))
  );

  const last30Start = new Date(today);
  last30Start.setUTCDate(last30Start.getUTCDate() - 29);
  const attendanceLast30 = attendanceRecords.filter(
    (a) => a.attendanceLog.date.getTime() >= last30Start.getTime()
  );
  const attendanceRate = attendanceLast30.length
    ? Math.round((attendanceLast30.filter((a) => a.status === "PRESENT").length / attendanceLast30.length) * 1000) / 10
    : 0;

  const submittedTodaySet = new Set(submittedTodayLogs.map((l) => l.halaqaId));
  const todayCode = HALAQA_DAYS[today.getUTCDay()];
  // حلقة منتهية (تاريخ نهايتها قبل اليوم) لا تنعقد اليوم، فلا تُحسب ضمن "لم تُسجّل بيانات اليوم"
  const scheduledToday = halaqat.filter((h) => {
    if (h.endDate && h.endDate.getTime() < today.getTime()) return false;
    const scheduledDays = h.days.length > 0 ? new Set(h.days) : null;
    return scheduledDays ? scheduledDays.has(todayCode) : today.getUTCDay() <= 4;
  });
  const submittedHalaqatToday = scheduledToday.filter((h) => submittedTodaySet.has(h.id));
  const unsubmittedHalaqatToday = scheduledToday.filter((h) => !submittedTodaySet.has(h.id));

  // ===== اتجاه الأداء عبر الوقت (12 أسبوعًا) =====
  const weekBuckets: { start: Date; label: string }[] = Array.from({ length: WEEKS_COUNT }, (_, i) => {
    const start = new Date(rangeStart);
    start.setUTCDate(start.getUTCDate() + i * 7);
    return { start, label: weekLabel(start) };
  });

  const pagesPerWeek = new Map<string, number>();
  const attendancePresentPerWeek = new Map<string, number>();
  const attendanceTotalPerWeek = new Map<string, number>();

  for (const r of memorizationRecords) {
    if (!hifzHalaqaIds.has(r.student.halaqaId)) continue;
    const key = weekStartUTC(r.date).toISOString();
    pagesPerWeek.set(key, (pagesPerWeek.get(key) ?? 0) + r.pagesMemorized);
  }
  for (const a of attendanceRecords) {
    const key = weekStartUTC(a.attendanceLog.date).toISOString();
    attendanceTotalPerWeek.set(key, (attendanceTotalPerWeek.get(key) ?? 0) + 1);
    if (a.status === "PRESENT") attendancePresentPerWeek.set(key, (attendancePresentPerWeek.get(key) ?? 0) + 1);
  }

  const performanceTrend = weekBuckets.map((w) => ({
    label: w.label,
    value: round1(pagesPerWeek.get(w.start.toISOString()) ?? 0),
  }));

  const attendanceTrend = weekBuckets.map((w) => {
    const key = w.start.toISOString();
    const total = attendanceTotalPerWeek.get(key) ?? 0;
    const present = attendancePresentPerWeek.get(key) ?? 0;
    return { label: w.label, value: total ? Math.round((present / total) * 1000) / 10 : 0 };
  });

  // ===== مقارنة الحلقات والمسارات =====
  const pagesByHalaqa = new Map<string, number>();
  for (const s of students) {
    pagesByHalaqa.set(s.halaqaId, (pagesByHalaqa.get(s.halaqaId) ?? 0) + s.memorizedPagesTotal);
  }
  const halaqaChartData = halaqat.map((h) => ({ name: h.name, value: round1(pagesByHalaqa.get(h.id) ?? 0) }));

  const pagesByTrack = new Map<string, number>();
  for (const h of halaqat) {
    const trackName = h.track?.name ?? "بدون مسار";
    pagesByTrack.set(trackName, (pagesByTrack.get(trackName) ?? 0) + (pagesByHalaqa.get(h.id) ?? 0));
  }
  const trackChartData = Array.from(pagesByTrack.entries()).map(([name, value]) => ({ name, value: round1(value) }));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800 dark:text-slate-100">الإحصاءات والتقارير</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            نظرة شاملة على الأداء والحضور، وتقارير الفترات والتصدير
          </p>
        </div>
        {user.role !== "TEACHER" && (
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Link
              href={`/statistics/poster?kind=${kind}`}
              className="rounded-lg bg-brand text-white text-sm font-medium px-4 py-2 hover:bg-brand-dark transition"
            >
              منشور التقرير الشهري
            </Link>
            <a href="#period" className="rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
              التصدير
            </a>
            <PrintButton />
          </div>
        )}
      </div>

      {user.role !== "TEACHER" && <HalaqaKindTabs current={kind} basePath="/statistics" params={{ from: params.from, to: params.to }} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <StatCard label="الطالبات النشطات" value={totalStudents} icon={<BookIcon className="h-6 w-6" />} />
        <StatCard
          label="متوسط الأوجه المحفوظة/طالبة (مسارات الحفظ)"
          value={avgPages}
          icon={<TrophyIcon className="h-6 w-6" />}
        />
        <StatCard
          label="إجمالي أوجه المراجعة"
          value={totalReviewedPages}
          icon={<BookIcon className="h-6 w-6" />}
        />
        <StatCard
          label="نسبة الحضور (٣٠ يوم)"
          value={`${attendanceRate}%`}
          icon={<CalendarIcon className="h-6 w-6" />}
        />
        <StatCard
          label="جنسيات الطالبات"
          value={studentNationalities.count}
          icon={<BookIcon className="h-6 w-6" />}
          detailsLabel="عرض الجنسيات"
          detailsContent={<NationalityList summary={studentNationalities} />}
        />
        {user.role !== "TEACHER" && (
          <StatCard
            label="جنسيات المعلمات"
            value={teacherNationalities.count}
            icon={<TeacherIcon className="h-6 w-6" />}
            detailsLabel="عرض الجنسيات"
            detailsContent={<NationalityList summary={teacherNationalities} />}
          />
        )}
        <StatCard label="الحلقات النشطة" value={halaqat.length} icon={<MosqueIcon className="h-6 w-6" />} />
        <StatCard
          label="حلقات سجلت بيانات اليوم"
          value={submittedHalaqatToday.length}
          icon={<MosqueIcon className="h-6 w-6" />}
          detailsLabel={submittedHalaqatToday.length > 0 ? "عرض الأسماء" : undefined}
          detailsContent={
            submittedHalaqatToday.length > 0 ? (
              <ul className="space-y-1 list-disc pr-4">
                {submittedHalaqatToday.map((h) => (
                  <li key={h.id}>{h.name}</li>
                ))}
              </ul>
            ) : undefined
          }
        />
        <StatCard
          label="حلقات لم تُسجّل بيانات اليوم"
          value={unsubmittedHalaqatToday.length}
          icon={<LogIcon className="h-6 w-6" />}
          detailsLabel={unsubmittedHalaqatToday.length > 0 ? "عرض الأسماء" : undefined}
          detailsContent={
            unsubmittedHalaqatToday.length > 0 ? (
              <ul className="space-y-1 list-disc pr-4">
                {unsubmittedHalaqatToday.map((h) => (
                  <li key={h.id}>{h.name}</li>
                ))}
              </ul>
            ) : undefined
          }
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-6 shadow-sm">
          <h2 className="font-semibold text-slate-800 dark:text-slate-100 mb-4">
            اتجاه الحفظ (الأوجه المحفوظة أسبوعيًا في مسارات الحفظ)
          </h2>
          <TrendChart data={performanceTrend} lineName="الأوجه المحفوظة" />
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-6 shadow-sm">
          <h2 className="font-semibold text-slate-800 dark:text-slate-100 mb-4">اتجاه نسبة الحضور أسبوعيًا</h2>
          <TrendChart data={attendanceTrend} lineName="نسبة الحضور" color="#b45309" valueSuffix="%" />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-6 shadow-sm">
          <h2 className="font-semibold text-slate-800 dark:text-slate-100 mb-4">
            مقارنة إجمالي الأوجه حسب الحلقة
          </h2>
          <MemorizationChart data={halaqaChartData} barName="إجمالي الأوجه" />
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-6 shadow-sm">
          <h2 className="font-semibold text-slate-800 dark:text-slate-100 mb-4">
            مقارنة إجمالي الأوجه حسب المسار
          </h2>
          <MemorizationChart data={trackChartData} barName="إجمالي الأوجه" color="#0369a1" />
        </div>
      </div>

      {user.role !== "TEACHER" && <PeriodReport user={user} kind={kind} params={params} />}
    </div>
  );
}
