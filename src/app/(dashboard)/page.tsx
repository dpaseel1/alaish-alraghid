import Link from "next/link";
import { requireUser, isAdminRole } from "@/lib/session";
import { db } from "@/lib/db";
import { riyadhHijriMonthRange, riyadhToday } from "@/lib/timezone";
import { StatCard } from "@/components/dashboard/StatCard";
import { CircularProgress } from "@/components/dashboard/CircularProgress";
import { WelcomeBanner } from "@/components/dashboard/WelcomeBanner";
import { TodayStaffAttendanceCard } from "@/components/attendance/TodayStaffAttendanceCard";
import { MosqueIcon, BookIcon, TeacherIcon, CompassIcon, DotIcon, PenIcon, AwardIcon } from "@/components/icons";
import { DeleteTrackButton } from "@/components/tracks/DeleteTrackButton";
import { StudentNumbersRow } from "@/components/students/StudentNumbersRow";
import type { TrackType } from "@/generated/prisma/client";
import { TRACK_TYPES, TRACK_TYPE_PAGE_UNIT_LABELS, TRACK_TYPE_TOTAL_LABELS } from "@/lib/trackType";
import { computeVolunteerHours } from "@/lib/volunteerHours";
import { round1 } from "@/lib/numbers";

const ONLINE_THRESHOLD_MINUTES = 15;

export default async function HomePage() {
  const user = await requireUser();

  if (user.role === "TEACHER") {
    return <TeacherHome teacherId={user.id} volunteerHoursAdjustment={user.volunteerHoursAdjustment} />;
  }

  return (
    <AdminOrSupervisorHome
      trackId={user.role === "SUPERVISOR" ? (user.supervisedTrackId ?? undefined) : undefined}
      isAdmin={isAdminRole(user.role)}
    />
  );
}

async function AdminOrSupervisorHome({
  trackId,
  isAdmin,
}: {
  trackId?: string;
  isAdmin: boolean;
}) {
  // المشرفة ترى مسارها فقط (حتى لو لم يُعيَّن لها مسار بعد، لا تُعرض لها بيانات المسارات الأخرى). المديرة/الإدارية ترى كل المسارات
  const halaqaWhere = isAdmin ? (trackId ? { trackId } : {}) : { trackId: trackId ?? "__no_track__" };
  const onlineSince = new Date(Date.now() - ONLINE_THRESHOLD_MINUTES * 60 * 1000);

  const [activeHalaqatCount, totalStudents, onlineTeachers, tracks, halaqat, supervisorGroups] =
    await Promise.all([
      db.halaqa.count({ where: { ...halaqaWhere, isActive: true } }),
      // الطالبات في الحلقات النشطة فقط - نفس نطاق "عدد الحلقات النشطة" وبطاقات المسارات، حتى تتطابق الأرقام
      db.student.count({
        where: { isActive: true, halaqa: { ...halaqaWhere, isActive: true } },
      }),
      db.user.count({
        where: {
          role: "TEACHER",
          status: "ACTIVE",
          lastSeenAt: { gte: onlineSince },
          ...(isAdmin
            ? trackId
              ? { teacherHalaqa: { trackId } }
              : {}
            : { teacherHalaqa: { trackId: trackId ?? "__no_track__" } }),
        },
      }),
      db.track.findMany({
        where: isAdmin ? {} : { id: trackId ?? "__no_track__" },
        orderBy: { createdAt: "asc" },
      }),
      db.halaqa.findMany({
        // الحلقات المؤرشفة كانت تُحسب ضمن عدد حلقات وطالبات وأوجه كل مسار، فلا تتطابق مع "عدد الحلقات النشطة"
        where: { ...halaqaWhere, isActive: true },
        select: {
          id: true,
          trackId: true,
          teacherId: true,
          students: { where: { isActive: true }, select: { memorizedPagesTotal: true } },
        },
      }),
      db.user.groupBy({
        by: ["supervisedTrackId"],
        where: { role: "SUPERVISOR", status: "ACTIVE", supervisedTrackId: { not: null } },
        _count: { _all: true },
      }),
    ]);

  const supervisorsCountByTrack = new Map<string, number>();
  for (const g of supervisorGroups) {
    if (g.supervisedTrackId) supervisorsCountByTrack.set(g.supervisedTrackId, g._count._all);
  }

  type TrackStats = {
    id: string | null;
    name: string;
    imageUrl: string | null;
    type: TrackType;
    halaqatCount: number;
    teachersCount: number;
    supervisorsCount: number;
    studentsCount: number;
    memorizedTotal: number;
  };

  const statsByTrack = new Map<string | null, TrackStats>();
  for (const t of tracks) {
    statsByTrack.set(t.id, {
      id: t.id,
      name: t.name,
      imageUrl: t.imageUrl,
      type: t.type,
      halaqatCount: 0,
      teachersCount: 0,
      supervisorsCount: 0,
      studentsCount: 0,
      memorizedTotal: 0,
    });
  }

  const teacherSets = new Map<string | null, Set<string>>();

  for (const h of halaqat) {
    const key = h.trackId ?? null;
    if (!statsByTrack.has(key)) {
      statsByTrack.set(key, {
        id: key,
        name: "حلقات غير مصنّفة ضمن مسار",
        imageUrl: null,
        type: "HIFZ",
        halaqatCount: 0,
        teachersCount: 0,
        supervisorsCount: 0,
        studentsCount: 0,
        memorizedTotal: 0,
      });
    }
    const stats = statsByTrack.get(key)!;
    stats.halaqatCount += 1;
    stats.studentsCount += h.students.length;
    stats.memorizedTotal += h.students.reduce((sum, s) => sum + s.memorizedPagesTotal, 0);

    if (h.teacherId) {
      if (!teacherSets.has(key)) teacherSets.set(key, new Set());
      teacherSets.get(key)!.add(h.teacherId);
    }
  }

  for (const [key, stats] of statsByTrack) {
    stats.memorizedTotal = round1(stats.memorizedTotal);
    stats.teachersCount = teacherSets.get(key)?.size ?? 0;
    stats.supervisorsCount = key ? supervisorsCountByTrack.get(key) ?? 0 : 0;
  }

  const orderedStats = [
    ...tracks.map((t) => statsByTrack.get(t.id)!),
    ...(statsByTrack.has(null) ? [statsByTrack.get(null)!] : []),
  ];

  const memorizedTotalsByType = new Map<TrackType, number>();
  for (const stats of orderedStats) {
    memorizedTotalsByType.set(stats.type, round1((memorizedTotalsByType.get(stats.type) ?? 0) + stats.memorizedTotal));
  }

  return (
    <div className="space-y-6">
      <WelcomeBanner />

      <div>
        <h1 className="text-xl font-bold text-slate-800 dark:text-slate-100">الرئيسية</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">نظرة عامة على المسارات والحلقات والطالبات</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="عدد الحلقات النشطة" value={activeHalaqatCount} icon={<MosqueIcon className="h-6 w-6" />} />
        <StatCard label="إجمالي عدد الطالبات" value={totalStudents} icon={<BookIcon className="h-6 w-6" />} />
        <StatCard
          label="معلمات متصلات حاليًا"
          value={onlineTeachers}
          icon={<DotIcon className="h-3.5 w-3.5 text-emerald-500" />}
        />
        {TRACK_TYPES.filter((type) => memorizedTotalsByType.has(type)).map((type) => (
          <StatCard
            key={type}
            label={TRACK_TYPE_TOTAL_LABELS[type]}
            value={memorizedTotalsByType.get(type)!}
            icon={<BookIcon className="h-6 w-6" />}
          />
        ))}
      </div>

      <div>
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <h2 className="font-semibold text-slate-800 dark:text-slate-100">المسارات</h2>
          <div className="flex items-center gap-4">
            {isAdmin && (
              <Link href="/tracks/new" className="text-sm text-brand font-medium hover:underline">
                + إضافة مسار
              </Link>
            )}
            <Link href="/halaqat" className="text-sm text-brand font-medium hover:underline">
              عرض كل الحلقات
            </Link>
          </div>
        </div>

        {orderedStats.length === 0 && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-8 text-center text-slate-400 dark:text-slate-500">
            {!isAdmin && !trackId
              ? "لم يُعيَّن لحسابك مسار بعد. تواصلي مع المديرة لربط حسابك بمسار"
              : "لا توجد مسارات أو حلقات مضافة بعد"}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {orderedStats.map((t) => (
            <div
              key={t.id ?? "unassigned"}
              className="relative rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm hover:shadow-md hover:border-brand transition"
            >
              <Link href={`/tracks/${t.id ?? "unassigned"}`} className="block p-6">
                <div className="flex items-center gap-3 mb-4">
                  {t.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={t.imageUrl}
                      alt={t.name}
                      className="h-12 w-12 shrink-0 rounded-xl object-cover"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-light dark:bg-brand-dark/30 text-brand-dark dark:text-brand">
                      <CompassIcon className="h-6 w-6" />
                    </div>
                  )}
                  <h3 className="font-bold text-lg text-slate-800 dark:text-slate-100 pl-14">{t.name}</h3>
                </div>
                <div className="grid grid-cols-2 gap-y-2 text-sm text-slate-600 dark:text-slate-300">
                  <p className="flex items-center gap-1.5"><MosqueIcon className="h-4 w-4 shrink-0 text-slate-400" /> {t.halaqatCount} حلقة</p>
                  <p className="flex items-center gap-1.5"><BookIcon className="h-4 w-4 shrink-0 text-slate-400" /> {t.studentsCount} طالبة</p>
                  <p className="flex items-center gap-1.5"><TeacherIcon className="h-4 w-4 shrink-0 text-slate-400" /> {t.teachersCount} معلمة</p>
                  <p className="flex items-center gap-1.5"><CompassIcon className="h-4 w-4 shrink-0 text-slate-400" /> {t.supervisorsCount} مشرفة</p>
                  <p className="col-span-2 flex items-center gap-1.5"><BookIcon className="h-4 w-4 shrink-0 text-slate-400" /> {t.memorizedTotal} {TRACK_TYPE_PAGE_UNIT_LABELS[t.type]}</p>
                </div>
              </Link>
              {isAdmin && t.id && (
                <div className="absolute top-4 left-4 flex items-center gap-3">
                  <Link href={`/tracks/${t.id}/edit`} className="text-xs text-slate-400 hover:text-brand hover:underline">
                    تعديل
                  </Link>
                  <DeleteTrackButton
                    trackId={t.id}
                    name={t.name}
                    className="text-xs text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:underline"
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

async function TeacherHome({
  teacherId,
  volunteerHoursAdjustment,
}: {
  teacherId: string;
  volunteerHoursAdjustment: number;
}) {
  const halaqa = await db.halaqa.findUnique({
    where: { teacherId },
    include: {
      students: { where: { isActive: true }, orderBy: { name: "asc" } },
    },
  });

  if (!halaqa) {
    return (
      <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 p-6 text-amber-800">
        لم يتم تعيين حلقة لحسابك بعد. يرجى التواصل مع المديرة لربط حسابك
        بالحلقة الخاصة بك.
      </div>
    );
  }

  const { start: hijriMonthStart, end: hijriMonthEnd, monthLabel: hijriMonthLabel } = riyadhHijriMonthRange();
  const today = riyadhToday();
  const todayIso = today.toISOString().slice(0, 10);

  const [volunteerHours, memorizedAgg, reviewedAgg, recitationAgg, todayStaffAttendance] = await Promise.all([
    computeVolunteerHours(teacherId, halaqa.id, volunteerHoursAdjustment),
    db.memorizationRecord.aggregate({
      _sum: { pagesMemorized: true },
      where: { student: { halaqaId: halaqa.id }, date: { gte: hijriMonthStart, lt: hijriMonthEnd } },
    }),
    db.memorizationRecord.aggregate({
      _sum: { pagesReviewed: true },
      where: { student: { halaqaId: halaqa.id }, date: { gte: hijriMonthStart, lt: hijriMonthEnd } },
    }),
    db.weeklyRecitation.aggregate({
      _sum: { pagesRecorded: true },
      where: { student: { halaqaId: halaqa.id }, weekStart: { gte: hijriMonthStart, lt: hijriMonthEnd } },
    }),
    db.staffAttendance.findUnique({ where: { userId_date: { userId: teacherId, date: today } } }),
  ]);

  const pagesMemorizedThisMonth = round1(memorizedAgg._sum.pagesMemorized ?? 0);
  const pagesReviewedThisMonth = round1((reviewedAgg._sum.pagesReviewed ?? 0) + (recitationAgg._sum.pagesRecorded ?? 0));

  return (
    <div className="space-y-6">
      <WelcomeBanner />

      <div>
        <h1 className="text-xl font-bold text-slate-800 dark:text-slate-100">{halaqa.name}</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          {halaqa.time} · المشرفة: {halaqa.supervisorName ?? "—"}
        </p>
      </div>

      <div>
        <h2 className="font-semibold text-slate-800 dark:text-slate-100 mb-3">مؤشرات الإنجاز</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <CircularProgress
            label="ساعات التطوع"
            value={volunteerHours}
            unit="ساعة"
            milestone={50}
            colorClass="stroke-emerald-500"
            trackClass="stroke-emerald-100 dark:stroke-emerald-950/40"
            icon={<AwardIcon className="h-5 w-5 text-emerald-500" />}
          />
          <CircularProgress
            label="عدد أوجه الحفظ"
            periodLabel={`خلال شهر ${hijriMonthLabel}`}
            value={pagesMemorizedThisMonth}
            unit="وجه"
            milestone={604}
            colorClass="stroke-amber-500"
            trackClass="stroke-amber-100 dark:stroke-amber-950/40"
            icon={<BookIcon className="h-5 w-5 text-amber-500" />}
          />
          {halaqa.recitationEnabled && (
            <CircularProgress
              label="عدد أوجه المراجعة"
              periodLabel={`خلال شهر ${hijriMonthLabel}`}
              value={pagesReviewedThisMonth}
              unit="وجه"
              milestone={604}
              colorClass="stroke-violet-500"
              trackClass="stroke-violet-100 dark:stroke-violet-950/40"
              icon={<BookIcon className="h-5 w-5 text-violet-500" />}
            />
          )}
        </div>
      </div>

      <TodayStaffAttendanceCard todayIso={todayIso} status={todayStaffAttendance?.status} />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <StatCard label="عدد الطالبات" value={halaqa.students.length} icon={<BookIcon className="h-6 w-6" />} />
        <Link
          href="/students"
          className="rounded-2xl border border-brand bg-brand text-white p-5 flex items-center justify-center gap-2 font-medium shadow-sm hover:bg-brand-dark transition"
        >
          <PenIcon className="h-4 w-4" /> تسجيل بيانات اليوم
        </Link>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden shadow-sm">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700">
          <h2 className="font-semibold text-slate-800 dark:text-slate-100">طالبات الحلقة</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-right">
                <th className="px-5 py-3 font-medium">الاسم</th>
                <th className="px-5 py-3 font-medium">الجنسية</th>
                <th className="px-5 py-3 font-medium">إجمالي الأوجه المحفوظة</th>
                {halaqa.recitationEnabled && (
                  <th className="px-5 py-3 font-medium">عدد أوجه المراجعة</th>
                )}
                <th className="px-5 py-3 font-medium">النصاب الحالي</th>
                <th className="px-5 py-3 font-medium">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {halaqa.students.length === 0 && (
                <tr>
                  <td colSpan={halaqa.recitationEnabled ? 6 : 5} className="px-5 py-8 text-center text-slate-400 dark:text-slate-500">
                    لا توجد طالبات مضافات بعد
                  </td>
                </tr>
              )}
              {halaqa.students.map((s) => (
                <StudentNumbersRow key={s.id} student={s} showReviewedPages={halaqa.recitationEnabled} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
