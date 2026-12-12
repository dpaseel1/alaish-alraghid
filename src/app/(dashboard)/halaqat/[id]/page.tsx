import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, isAdminRole } from "@/lib/session";
import { db } from "@/lib/db";
import { RevealNationalId } from "@/components/teachers/RevealNationalId";
import { Avatar } from "@/components/ui/Avatar";
import { DeleteHalaqaButton } from "@/components/halaqat/DeleteHalaqaButton";
import { ToggleHalaqaActiveButton } from "@/components/halaqat/ToggleHalaqaActiveButton";
import { EndHalaqaButton } from "@/components/halaqat/EndHalaqaButton";
import { StudentNumbersRow } from "@/components/students/StudentNumbersRow";
import { HALAQA_DAYS, HALAQA_DAY_LABELS, type HalaqaDay } from "@/lib/halaqaDays";
import { riyadhFullWeekDays, riyadhToday } from "@/lib/timezone";
import { STUDENT_ATTENDANCE_LABELS } from "@/lib/studentAttendance";
import type { StudentAttendanceStatus } from "@/generated/prisma/client";

export default async function HalaqaDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireUser();

  const halaqa = await db.halaqa.findUnique({
    where: { id },
    include: {
      teacher: {
        select: {
          name: true,
          avatarUrl: true,
          phone: true,
          nationality: true,
          nationalIdLastFour: true,
          age: true,
          educationLevel: true,
          residence: true,
          memorizedAmount: true,
        },
      },
      track: { select: { id: true, name: true } },
      students: { where: { isActive: true }, orderBy: { name: "asc" } },
    },
  });

  if (!halaqa) notFound();

  const canManage =
    isAdminRole(user.role) ||
    (user.role === "SUPERVISOR" && !!user.supervisedTrackId && halaqa.trackId === user.supervisedTrackId) ||
    (user.role === "TEACHER" && halaqa.teacherId === user.id);

  if (
    user.role === "SUPERVISOR" &&
    (!user.supervisedTrackId || halaqa.trackId !== user.supervisedTrackId)
  ) {
    // مشرفة تحاول الدخول لحلقة ليست تحت إشرافها
    return (
      <div className="rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/40 p-6 text-red-700 dark:text-red-400">
        لا تملكين صلاحية عرض هذه الحلقة
      </div>
    );
  }
  if (user.role === "TEACHER" && halaqa.teacherId !== user.id) {
    return (
      <div className="rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/40 p-6 text-red-700 dark:text-red-400">
        لا تملكين صلاحية عرض هذه الحلقة
      </div>
    );
  }

  const scheduledDays = halaqa.days.length > 0 ? new Set(halaqa.days) : null;
  const fullWeek = riyadhFullWeekDays();
  const today = riyadhToday();
  // لا تُعرض أعمدة أيام مستقبلية لم تحن بعد ضمن أسبوع الحلقة الحالي
  const weekDayDates = (
    scheduledDays ? fullWeek.filter((d) => scheduledDays.has(HALAQA_DAYS[d.getUTCDay()])) : fullWeek.slice(0, 5)
  ).filter((d) => d.getTime() <= today.getTime());
  const weekDays = weekDayDates.map((d) => ({
    iso: d.toISOString().slice(0, 10),
    label: HALAQA_DAY_LABELS[HALAQA_DAYS[d.getUTCDay()] as HalaqaDay],
  }));

  const weekLogs = await db.attendanceLog.findMany({
    where: { halaqaId: halaqa.id, date: { in: weekDayDates } },
    include: { studentAttendance: true },
  });

  const weekAttendance: Record<string, Record<string, { status: StudentAttendanceStatus; reason: string | null }>> =
    {};
  for (const log of weekLogs) {
    const dateIso = log.date.toISOString().slice(0, 10);
    for (const a of log.studentAttendance) {
      weekAttendance[a.studentId] = weekAttendance[a.studentId] ?? {};
      weekAttendance[a.studentId][dateIso] = { status: a.status, reason: a.reason };
    }
  }

  const isEnded = !!halaqa.endDate && halaqa.endDate.getTime() <= today.getTime();

  const ATTENDANCE_BADGE_CLASS: Record<StudentAttendanceStatus, string> = {
    PRESENT: "bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400",
    ABSENT_EXCUSED: "bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400",
    ABSENT_UNEXCUSED: "bg-red-100 dark:bg-red-950/40 text-red-700 dark:text-red-400",
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
            {halaqa.name}
            {!halaqa.isActive && (
              <span className="rounded-full px-2.5 py-1 text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                مؤرشفة
              </span>
            )}
            {isEnded && (
              <span className="rounded-full px-2.5 py-1 text-xs font-medium bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400">
                منتهية
              </span>
            )}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {halaqa.time}
            {halaqa.days.length > 0 && ` · ${halaqa.days.map((d) => HALAQA_DAY_LABELS[d as HalaqaDay]).join("، ")}`}
            {halaqa.track && (
              <>
                {" "}
                ·{" "}
                <Link href={`/tracks/${halaqa.track.id}`} className="text-brand hover:underline">
                  {halaqa.track.name}
                </Link>
              </>
            )}
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            عدد الطالبات: {halaqa.students.length}
            {halaqa.maxStudents ? ` من ${halaqa.maxStudents}` : ""}
            {halaqa.quota && ` · النصاب: ${halaqa.quota}`}
            {halaqa.endDate && ` · تاريخ النهاية: ${halaqa.endDate.toISOString().slice(0, 10)}`}
          </p>
        </div>
        {canManage && (
          <Link
            href={`/halaqat/${halaqa.id}/final-report`}
            className="rounded-lg bg-brand text-white px-4 py-2.5 text-sm font-medium hover:bg-brand-dark transition"
          >
            {isEnded ? "التقرير الختامي" : "تقرير الحضور حتى اليوم"}
          </Link>
        )}
        {canManage && (isAdminRole(user.role) || user.role === "SUPERVISOR") && (
          <div className="flex items-center gap-3 flex-wrap">
            <EndHalaqaButton halaqaId={halaqa.id} name={halaqa.name} isEnded={isEnded} />
            <Link
              href={`/halaqat/${halaqa.id}/edit`}
              className="rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2.5 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition"
            >
              تعديل الحلقة
            </Link>
            <ToggleHalaqaActiveButton
              halaqaId={halaqa.id}
              name={halaqa.name}
              isActive={halaqa.isActive}
              className="rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2.5 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition disabled:opacity-50"
            />
            <DeleteHalaqaButton
              halaqaId={halaqa.id}
              name={halaqa.name}
              className="rounded-lg border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 px-4 py-2.5 text-sm font-medium hover:bg-red-50 dark:hover:bg-red-950/30 transition disabled:opacity-50"
            />
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5 shadow-sm">
          <h2 className="font-semibold text-slate-800 dark:text-slate-100 mb-3">بيانات المعلمة</h2>
          {halaqa.teacher ? (
            <>
              <div className="flex items-center gap-3 mb-4">
                <Avatar name={halaqa.teacher.name} avatarUrl={halaqa.teacher.avatarUrl} size={48} />
                <span className="font-medium text-slate-800 dark:text-slate-100">{halaqa.teacher.name}</span>
              </div>
              <dl className="grid grid-cols-2 gap-y-2 text-sm">

              <dt className="text-slate-400 dark:text-slate-500">رقم الجوال</dt>
              <dd dir="ltr" className="text-slate-700 dark:text-slate-200 text-right">
                {halaqa.teacher.phone ?? "—"}
              </dd>

              <dt className="text-slate-400 dark:text-slate-500">الجنسية</dt>
              <dd className="text-slate-700 dark:text-slate-200">{halaqa.teacher.nationality ?? "—"}</dd>

              <dt className="text-slate-400 dark:text-slate-500">رقم الهوية/الإقامة</dt>
              <dd>
                {isAdminRole(user.role) && halaqa.teacherId ? (
                  <RevealNationalId userId={halaqa.teacherId} lastFour={halaqa.teacher.nationalIdLastFour} />
                ) : (
                  <span dir="ltr" className="font-mono text-slate-400 dark:text-slate-500">
                    •••••{halaqa.teacher.nationalIdLastFour}
                  </span>
                )}
              </dd>

              <dt className="text-slate-400 dark:text-slate-500">العمر</dt>
              <dd className="text-slate-700 dark:text-slate-200">{halaqa.teacher.age ?? "—"}</dd>

              <dt className="text-slate-400 dark:text-slate-500">المؤهل الدراسي</dt>
              <dd className="text-slate-700 dark:text-slate-200">{halaqa.teacher.educationLevel ?? "—"}</dd>

              <dt className="text-slate-400 dark:text-slate-500">مقر الإقامة</dt>
              <dd className="text-slate-700 dark:text-slate-200">{halaqa.teacher.residence ?? "—"}</dd>

              <dt className="text-slate-400 dark:text-slate-500">مقدار الحفظ</dt>
              <dd className="text-slate-700 dark:text-slate-200">{halaqa.teacher.memorizedAmount ?? "—"}</dd>
              </dl>
            </>
          ) : (
            <p className="text-sm text-slate-400 dark:text-slate-500">لم يتم تعيين معلمة لهذه الحلقة بعد</p>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-5 shadow-sm">
          <h2 className="font-semibold text-slate-800 dark:text-slate-100 mb-3">بيانات المشرفة</h2>
          <p className="text-sm text-slate-700 dark:text-slate-200">
            {halaqa.supervisorName ?? (
              <span className="text-slate-400 dark:text-slate-500">لم يتم تحديد مشرفة لهذه الحلقة بعد</span>
            )}
          </p>
          {halaqa.track && (
            <Link
              href={`/tracks/${halaqa.track.id}`}
              className="inline-block mt-3 text-xs text-brand hover:underline"
            >
              عرض مشرفات المسار
            </Link>
          )}
        </div>
      </div>

      {weekDays.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden shadow-sm">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700">
            <h2 className="font-semibold text-slate-800 dark:text-slate-100">الحضور والغياب هذا الأسبوع</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-right">
                  <th className="px-5 py-3 font-medium">الطالبة</th>
                  {weekDays.map((day) => (
                    <th key={day.iso} className="px-3 py-3 font-medium text-center">
                      {day.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {halaqa.students.length === 0 && (
                  <tr>
                    <td colSpan={1 + weekDays.length} className="px-5 py-8 text-center text-slate-400 dark:text-slate-500">
                      لا توجد طالبات مضافات بعد
                    </td>
                  </tr>
                )}
                {halaqa.students.map((s) => (
                  <tr key={s.id}>
                    <td className="px-5 py-3 font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap">
                      {s.name}
                    </td>
                    {weekDays.map((day) => {
                      const record = weekAttendance[s.id]?.[day.iso];
                      return (
                        <td key={day.iso} className="px-3 py-3 text-center">
                          {record ? (
                            <span
                              title={record.reason ?? undefined}
                              className={`inline-block rounded-full px-2 py-1 text-xs font-medium ${ATTENDANCE_BADGE_CLASS[record.status]}`}
                            >
                              {STUDENT_ATTENDANCE_LABELS[record.status]}
                            </span>
                          ) : (
                            <span className="text-slate-300 dark:text-slate-600">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden shadow-sm">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between">
          <h2 className="font-semibold text-slate-800 dark:text-slate-100">
            طالبات الحلقة ({halaqa.students.length})
          </h2>
          <div className="flex items-center gap-4">
            <Link href="/students" className="text-sm text-brand font-medium hover:underline">
              إدارة الطالبات
            </Link>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-right">
                <th className="px-5 py-3 font-medium">الاسم</th>
                <th className="px-5 py-3 font-medium">الجنسية</th>
                <th className="px-5 py-3 font-medium">إجمالي الأوجه المحفوظة</th>
                {halaqa.recitationEnabled && (
                  <th className="px-5 py-3 font-medium">إجمالي أوجه المراجعة</th>
                )}
                <th className="px-5 py-3 font-medium">النصاب الحالي</th>
                {canManage && <th className="px-5 py-3 font-medium">إجراءات</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
              {halaqa.students.length === 0 && (
                <tr>
                  <td
                    colSpan={4 + (halaqa.recitationEnabled ? 1 : 0) + (canManage ? 1 : 0)}
                    className="px-5 py-8 text-center text-slate-400 dark:text-slate-500"
                  >
                    لا توجد طالبات مضافات بعد
                  </td>
                </tr>
              )}
              {halaqa.students.map((s) =>
                canManage ? (
                  <StudentNumbersRow key={s.id} student={s} showReviewedPages={halaqa.recitationEnabled} />
                ) : (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800">
                    <td className="px-5 py-3 font-medium text-slate-800 dark:text-slate-100">{s.name}</td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{s.nationality}</td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{s.memorizedPagesTotal}</td>
                    {halaqa.recitationEnabled && (
                      <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{s.reviewedPagesTotal}</td>
                    )}
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{s.currentQuota ?? "—"}</td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
