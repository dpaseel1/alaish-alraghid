import { requireRole, isAdminRole } from "@/lib/session";
import { db } from "@/lib/db";
import {
  approveTeacherAction,
  rejectTeacherAction,
  suspendTeacherAction,
  reactivateTeacherAction,
  unrejectTeacherAction,
} from "@/app/actions/teachers";
import { RevealNationalId } from "@/components/teachers/RevealNationalId";
import { TeacherProfileButton } from "@/components/teachers/TeacherProfileButton";
import { ForceLogoutButton } from "@/components/ui/ForceLogoutButton";
import { VolunteerHoursCell } from "@/components/teachers/VolunteerHoursCell";
import { computeAttendanceDaysForTeachers } from "@/lib/volunteerHours";
import { ResetTeacherPasswordButton } from "@/components/teachers/ResetTeacherPasswordButton";
import { DeleteTeacherRequestButton } from "@/components/teachers/DeleteTeacherRequestButton";
import { InterviewInviteButton } from "@/components/teachers/InterviewInviteButton";
import {
  TeacherSearch,
  TeacherSearchFolder,
  TeacherSearchRow,
  TeacherSearchSection,
} from "@/components/teachers/TeacherSearch";
import { riyadhToday } from "@/lib/timezone";
import { formatRiyadhDateTime } from "@/lib/dateFormat";

const STATUS_STYLES: Record<string, string> = {
  PENDING: "bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400",
  ACTIVE: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400",
  SUSPENDED: "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400",
};

const STATUS_LABELS: Record<string, string> = {
  PENDING: "بانتظار الموافقة",
  ACTIVE: "مفعّلة",
  SUSPENDED: "موقوفة",
};

export default async function TeachersPage() {
  const user = await requireRole("ADMIN", "SUPERVISOR");

  const teachers = await db.user.findMany({
    where: {
      role: "TEACHER",
      // المشرفة ترى معلمات مسارها المعيّنات + المعلمات غير المعيّنات لأي حلقة بعد (مجموعة الطلبات المشتركة قبل التعيين)
      ...(user.role === "SUPERVISOR"
        ? { OR: [{ teacherHalaqa: { trackId: user.supervisedTrackId ?? "__no_track__" } }, { teacherHalaqa: null }] }
        : {}),
    },
    include: { teacherHalaqa: { select: { id: true, name: true } } },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
  });

  const pending = teachers.filter((t) => t.status === "PENDING");
  const rejected = teachers.filter((t) => t.status === "REJECTED"); // الأحدث تسجيلًا أولًا
  // النشطات والموقوفات في قائمتين منفصلتين. الأحدث دخولًا أولًا، ومن لم تدخل أبدًا في الآخر (ثم الأحدث تسجيلًا)
  const byLastSeen = (a: (typeof teachers)[number], b: (typeof teachers)[number]) =>
    (b.lastSeenAt?.getTime() ?? 0) - (a.lastSeenAt?.getTime() ?? 0) || b.createdAt.getTime() - a.createdAt.getTime();
  const active = teachers.filter((t) => t.status === "ACTIVE").sort(byLastSeen);
  const suspended = teachers.filter((t) => t.status === "SUSPENDED").sort(byLastSeen);

  // آخر دعوة مقابلة لكل متقدمة (من سجل الحركات)، حتى لا تُدعى مرتين من مشرفتين
  const inviteLogs =
    pending.length > 0
      ? await db.auditLog.findMany({
          where: { action: "TEACHER_INTERVIEW_INVITE", targetId: { in: pending.map((t) => t.id) } },
          select: { targetId: true, message: true },
          orderBy: { createdAt: "asc" },
        })
      : [];
  const inviteByTeacher = new Map(inviteLogs.map((l) => [l.targetId, l.message]));
  const todayIso = riyadhToday().toISOString().slice(0, 10);

  // احتساب الساعات التطوعية لكل المعلمات دفعة واحدة (بدل استعلام منفصل لكل معلمة) لتفادي N+1
  const attendanceDaysByTeacher = await computeAttendanceDaysForTeachers(teachers);
  const volunteerHoursByTeacher = new Map<string, number>();
  for (const t of teachers) {
    volunteerHoursByTeacher.set(t.id, (attendanceDaysByTeacher.get(t.id) ?? 0) + t.volunteerHoursAdjustment);
  }

  const searchText = (t: (typeof teachers)[number]) => `${t.name} ${t.phone ?? ""} ${t.teacherHalaqa?.name ?? ""}`;

  const renderTeachersTable = (list: typeof teachers) => (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-right">
            <th className="px-5 py-3 font-medium">الاسم</th>
            <th className="px-5 py-3 font-medium">رقم الهوية/الإقامة</th>
            <th className="px-5 py-3 font-medium">الحلقة</th>
            <th className="px-5 py-3 font-medium">الحالة</th>
            <th className="px-5 py-3 font-medium">آخر دخول</th>
            <th className="px-5 py-3 font-medium">الساعات التطوعية</th>
            <th className="px-5 py-3 font-medium">إجراءات</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
          {list.length === 0 && (
            <tr>
              <td colSpan={7} className="px-5 py-8 text-center text-slate-400 dark:text-slate-500">
                لا توجد معلمات بعد
              </td>
            </tr>
          )}
          {list.map((t) => (
            <TeacherSearchRow key={t.id} text={searchText(t)} className="hover:bg-slate-50 dark:hover:bg-slate-800">
              <td className="px-5 py-3 font-medium text-slate-800 dark:text-slate-100">{t.name}</td>
              <td className="px-5 py-3">
                {isAdminRole(user.role) ? (
                  <RevealNationalId userId={t.id} lastFour={t.nationalIdLastFour} />
                ) : (
                  <span dir="ltr" className="font-mono text-slate-400 dark:text-slate-500">
                    •••••{t.nationalIdLastFour}
                  </span>
                )}
              </td>
              <td className="px-5 py-3 text-slate-600 dark:text-slate-300">
                {t.teacherHalaqa?.name ?? "—"}
              </td>
              <td className="px-5 py-3">
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_STYLES[t.status]}`}
                >
                  {STATUS_LABELS[t.status]}
                </span>
                <TeacherProfileButton
                  name={t.name}
                  nationality={t.nationality}
                  age={t.age}
                  educationLevel={t.educationLevel}
                  residence={t.residence}
                  memorizedAmount={t.memorizedAmount}
                  experience={t.experience}
                  quranJourney={t.quranJourney}
                  editable={isAdminRole(user.role)}
                  userId={t.id}
                  phone={t.phone}
                />
              </td>
              <td className="px-5 py-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {t.lastSeenAt ? formatRiyadhDateTime(t.lastSeenAt) : "لم تدخل بعد"}
              </td>
              <td className="px-5 py-3">
                <VolunteerHoursCell userId={t.id} totalHours={volunteerHoursByTeacher.get(t.id) ?? 0} />
              </td>
              <td className="px-5 py-3">
                <div className="flex items-center gap-3 flex-wrap">
                  {t.status === "ACTIVE" && (
                    <form action={suspendTeacherAction.bind(null, t.id)}>
                      <button className="text-xs text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:underline">
                        إيقاف الحساب
                      </button>
                    </form>
                  )}
                  {t.status === "SUSPENDED" && (
                    <form action={reactivateTeacherAction.bind(null, t.id)}>
                      <button className="text-xs text-brand hover:underline">
                        إعادة التفعيل
                      </button>
                    </form>
                  )}
                  {isAdminRole(user.role) && <ResetTeacherPasswordButton userId={t.id} name={t.name} />}
                  {user.role === "DEVELOPER" && <ForceLogoutButton userId={t.id} name={t.name} />}
                </div>
              </td>
            </TeacherSearchRow>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-800 dark:text-slate-100">المعلمات</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          إدارة حسابات المعلمات وموافقة التسجيلات الجديدة
        </p>
      </div>

      <TeacherSearch searchTexts={teachers.map(searchText)}>
      {pending.length > 0 && (
        <TeacherSearchSection texts={pending.map(searchText)}>
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/30 overflow-hidden">
          <div className="px-5 py-4 border-b border-amber-200 dark:border-amber-900/50">
            <h2 className="font-semibold text-amber-800">
              طلبات بانتظار الموافقة ({pending.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400 text-right">
                  <th className="px-5 py-3 font-medium">الاسم</th>
                  <th className="px-5 py-3 font-medium">رقم الهوية/الإقامة</th>
                  <th className="px-5 py-3 font-medium">الجوال</th>
                  <th className="px-5 py-3 font-medium">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-100">
                {pending.map((t) => (
                  <TeacherSearchRow key={t.id} text={searchText(t)}>
                    <td className="px-5 py-3 font-medium text-slate-800 dark:text-slate-100">
                      {t.name}
                      {inviteByTeacher.has(t.id) && (
                        <span className="block text-xs font-normal text-emerald-700 dark:text-emerald-400 mt-1">
                          ✓ {inviteByTeacher.get(t.id)}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      {isAdminRole(user.role) ? (
                        <RevealNationalId userId={t.id} lastFour={t.nationalIdLastFour} />
                      ) : (
                        <span dir="ltr" className="font-mono text-slate-400 dark:text-slate-500">
                          •••••{t.nationalIdLastFour}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{t.phone ?? "—"}</td>
                    <td className="px-5 py-3 space-x-2 space-x-reverse">
                      <TeacherProfileButton
                        variant="solid"
                        name={t.name}
                        nationality={t.nationality}
                        age={t.age}
                        educationLevel={t.educationLevel}
                        residence={t.residence}
                        memorizedAmount={t.memorizedAmount}
                        experience={t.experience}
                        quranJourney={t.quranJourney}
                        editable={isAdminRole(user.role)}
                        userId={t.id}
                        phone={t.phone}
                      />
                      <InterviewInviteButton userId={t.id} name={t.name} phone={t.phone} todayIso={todayIso} />
                      <form action={approveTeacherAction.bind(null, t.id)} className="inline">
                        <button className="rounded-lg bg-emerald-600 text-white text-xs font-medium px-3 py-1.5 hover:bg-emerald-700">
                          موافقة
                        </button>
                      </form>
                      <form action={rejectTeacherAction.bind(null, t.id)} className="inline">
                        <button className="rounded-lg bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 text-xs font-medium px-3 py-1.5 hover:bg-red-100">
                          رفض
                        </button>
                      </form>
                      <DeleteTeacherRequestButton variant="solid" userId={t.id} name={t.name} />
                    </td>
                  </TeacherSearchRow>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        </TeacherSearchSection>
      )}

      <TeacherSearchSection texts={active.map(searchText)}>
      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden shadow-sm">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700">
          <h2 className="font-semibold text-slate-800 dark:text-slate-100">المعلمات النشطات ({active.length})</h2>
        </div>
        {renderTeachersTable(active)}
      </div>
      </TeacherSearchSection>

      {suspended.length > 0 && (
        <TeacherSearchSection texts={suspended.map(searchText)}>
        <TeacherSearchFolder className="group rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden shadow-sm">
          <summary className="flex cursor-pointer select-none items-center justify-between px-5 py-4 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/40 [&::-webkit-details-marker]:hidden">
            <span>📁 الحسابات الموقوفة ({suspended.length})</span>
            <span aria-hidden className="text-slate-400 transition-transform group-open:rotate-180">
              ▾
            </span>
          </summary>
          {renderTeachersTable(suspended)}
        </TeacherSearchFolder>
        </TeacherSearchSection>
      )}

      {rejected.length > 0 && (
        <TeacherSearchSection texts={rejected.map(searchText)}>
        <TeacherSearchFolder className="group rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden shadow-sm">
          <summary className="flex cursor-pointer select-none items-center justify-between px-5 py-4 font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700/40 [&::-webkit-details-marker]:hidden">
            <span>📁 الطلبات المرفوضة ({rejected.length})</span>
            <span aria-hidden className="text-slate-400 transition-transform group-open:rotate-180">
              ▾
            </span>
          </summary>
          <p className="border-t border-slate-200 dark:border-slate-700 px-5 py-3 text-xs text-slate-500 dark:text-slate-400">
            المرفوضة ما تقدر تسجّل من جديد بنفس رقم الهوية. إذا تبين تعطينها فرصة ثانية احذفي طلبها.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-right">
                  <th className="px-5 py-3 font-medium">الاسم</th>
                  <th className="px-5 py-3 font-medium">رقم الهوية/الإقامة</th>
                  <th className="px-5 py-3 font-medium">الجوال</th>
                  <th className="px-5 py-3 font-medium">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                {rejected.map((t) => (
                  <TeacherSearchRow key={t.id} text={searchText(t)}>
                    <td className="px-5 py-3 font-medium text-slate-800 dark:text-slate-100">{t.name}</td>
                    <td className="px-5 py-3">
                      {isAdminRole(user.role) ? (
                        <RevealNationalId userId={t.id} lastFour={t.nationalIdLastFour} />
                      ) : (
                        <span dir="ltr" className="font-mono text-slate-400 dark:text-slate-500">
                          •••••{t.nationalIdLastFour}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{t.phone ?? "—"}</td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3 flex-wrap">
                        <TeacherProfileButton
                          name={t.name}
                          nationality={t.nationality}
                          age={t.age}
                          educationLevel={t.educationLevel}
                          residence={t.residence}
                          memorizedAmount={t.memorizedAmount}
                          experience={t.experience}
                          quranJourney={t.quranJourney}
                          editable={isAdminRole(user.role)}
                          userId={t.id}
                          phone={t.phone}
                        />
                        <form action={unrejectTeacherAction.bind(null, t.id)}>
                          <button className="text-xs text-brand hover:underline">إلغاء الرفض وقبولها</button>
                        </form>
                        <DeleteTeacherRequestButton userId={t.id} name={t.name} />
                      </div>
                    </td>
                  </TeacherSearchRow>
                ))}
              </tbody>
            </table>
          </div>
        </TeacherSearchFolder>
        </TeacherSearchSection>
      )}
      </TeacherSearch>
    </div>
  );
}
