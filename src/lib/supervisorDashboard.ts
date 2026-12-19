import "server-only";
import { db } from "@/lib/db";
import { HALAQA_DAYS, DEFAULT_HALAQA_DAYS, HALAQA_DAY_LABELS, NARRATION_DAY, type HalaqaDay } from "@/lib/halaqaDays";
import { riyadhToday } from "@/lib/timezone";
import { round1 } from "@/lib/numbers";
import type { HalaqaKind, TrackType, User } from "@/generated/prisma/client";

function toIso(d: Date) {
  return d.toISOString().slice(0, 10);
}

/** بداية أسبوع (الأحد) لتاريخ عشوائي بتوقيت UTC-منتصف-ليل، مثل riyadhWeekStart لكن لأي تاريخ وليس اليوم فقط */
function weekStartOf(date: Date): Date {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/** كل التواريخ ضمن [from,to] (شاملة) التي توافق أيام انعقاد الحلقة، أو الأحد-الخميس افتراضيًا.
 *  لا تتجاوز اليوم الحالي أبدًا حتى لو تجاوزه to (تفاديًا لعرض أيام انعقاد مستقبلية لم تنعقد بعد) */
function enumerateMeetingDates(days: string[], from: Date, to: Date): Date[] {
  const scheduledDays = new Set<HalaqaDay>((days.length > 0 ? days : DEFAULT_HALAQA_DAYS) as HalaqaDay[]);
  const today = riyadhToday();
  const effectiveTo = to.getTime() > today.getTime() ? today : to;
  const dates: Date[] = [];
  const cursor = new Date(from);
  while (cursor.getTime() <= effectiveTo.getTime()) {
    const code = HALAQA_DAYS[cursor.getUTCDay()];
    if (scheduledDays.has(code)) dates.push(new Date(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

export type DayCellStatus = "PRESENT" | "ABSENT_EXCUSED" | "ABSENT_UNEXCUSED" | "NO_DATA";

/** حالة يوم الحلقة نفسه من سجل اليوم: انعقدت / اعتذار المعلمة / لا توجد حلقة، أو null إن لم يُفتح سجل لليوم */
export type DayState = "HELD" | "TEACHER_ABSENT" | "CANCELLED" | null;

export type DayCell = {
  dateIso: string;
  status: DayCellStatus;
  dayState: DayState;
  distinguished: boolean;
  makeup: boolean;
  late: boolean;
  pagesMemorized: number | null;
  pagesReviewed: number | null;
  isNarrationDay: boolean;
  sardPages: number | null;
};

export type StudentRow = {
  id: string;
  name: string;
  attendance: { present: number; excused: number; unexcused: number; rate: number };
  cells: DayCell[];
  /** سرد كل خميس ضمن المدى (مفتاحه تاريخ الخميس): عدد الأوجه إن سردت، 0 إن سُجّل أنها لم تسرد، null إن لم يُسجَّل شيء */
  sardByThursday: Record<string, number | null>;
  totals: { memorized: number; dailyReviewed: number; sard: number; reviewTotal: number };
};

export type HalaqaReport = {
  id: string;
  name: string;
  kind: HalaqaKind;
  /** هل أُدخلت للحلقة أي بيانات (حضور أو حفظ) ضمن المدى */
  hasData: boolean;
  /** نسبة حضور الطالبات في الحلقة (مجموع الحضور / مجموع التحضير) */
  studentsRate: number;
  dayStates: { dateIso: string; state: DayState; substituteName: string | null }[];
  notes: { dateIso: string; text: string }[];
  questions: { dateIso: string; text: string }[];
  absences: { excused: { name: string; dateIso: string; reason: string | null }[]; unexcused: { name: string; dateIso: string }[] };
  lateArrivals: { name: string; dateIso: string }[];
  newStudents: string[];
  withdrawnStudents: string[];
  trackName: string | null;
  trackType: TrackType | null;
  teacherName: string | null;
  daysLabel: string;
  narrationDayLabel: string;
  teacherAttendance: { present: number; excused: number; unexcused: number; leave: number; rate: number };
  meetingDates: string[];
  students: StudentRow[];
  halaqaTotals: { studentsCount: number; memorized: number; dailyReviewed: number; sard: number; reviewTotal: number };
};

export type SupervisorDashboardData = {
  from: string;
  to: string;
  summary: {
    totalStudents: number;
    totalTeachers: number;
    totalMemorized: number;
    totalReview: number;
    totalSardIndependent: number;
  };
  halaqat: HalaqaReport[];
};

export async function buildSupervisorDashboard({
  user,
  halaqaId,
  trackId,
  kind,
  from,
  to,
}: {
  user: User;
  halaqaId?: string | null;
  trackId?: string | null;
  /** نوع واحد فقط: قرآن / تفسير / برامج أخرى (بدونه: كل الحلقات) */
  kind?: HalaqaKind | null;
  from: Date;
  to: Date;
}): Promise<SupervisorDashboardData> {
  const trackScopeWhere = user.role === "SUPERVISOR" ? { trackId: user.supervisedTrackId ?? "__no_track__" } : trackId ? { trackId } : {};

  const kindWhere = kind ? { kind } : {};
  const halaqat = await db.halaqa.findMany({
    where: halaqaId ? { id: halaqaId, ...trackScopeWhere, ...kindWhere } : { isActive: true, ...trackScopeWhere, ...kindWhere },
    select: {
      id: true,
      name: true,
      kind: true,
      days: true,
      teacherId: true,
      teacher: { select: { id: true, name: true } },
      track: { select: { name: true, type: true } },
      students: {
        orderBy: { name: "asc" },
        select: { id: true, name: true, isActive: true, createdAt: true },
      },
    },
    orderBy: [{ order: "asc" }, { name: "asc" }],
  });

  const halaqaIds = halaqat.map((h) => h.id);
  const inactiveIds = halaqat.flatMap((h) => h.students.filter((s) => !s.isActive).map((s) => s.id));
  const studentIds = halaqat.flatMap((h) => h.students.filter((s) => s.isActive).map((s) => s.id));
  const rangeEnd = new Date(to);
  rangeEnd.setUTCDate(rangeEnd.getUTCDate() + 1); // نهاية اليوم الأخير (للطوابع الزمنية الكاملة)
  const teacherIds = [...new Set(halaqat.map((h) => h.teacherId).filter((id): id is string => !!id))];

  // نحسب مسبقًا التواريخ الفعلية لكل حلقة، لتفادي أي استعلام داخل الحلقة (N+1)
  const meetingDatesByHalaqa = new Map<string, Date[]>();
  for (const h of halaqat) {
    meetingDatesByHalaqa.set(h.id, enumerateMeetingDates(h.days, from, to));
  }

  // يوم السرد ثابت (الخميس) لكل الحلقات بغض النظر عن أيامها الفعلية، لذا تُحسب أسابيعه بمعزل عن meetingDates
  // الخاصة بكل حلقة - وإلا لن يظهر أي سرد أبدًا لحلقة أيامها لا تشمل الخميس (كحلقة تنعقد السبت فقط)
  const narrationDatesInRange = enumerateMeetingDates([NARRATION_DAY], from, to);
  const narrationWeekStarts = new Set<string>(narrationDatesInRange.map((d) => weekStartOf(d).toISOString()));

  const [memoRecords, attendanceRecords, weeklyRecitations, staffAttendance, dayLogs, withdrawals] = await Promise.all([
    studentIds.length > 0
      ? db.memorizationRecord.findMany({
          where: { studentId: { in: studentIds }, date: { gte: from, lte: to } },
          select: { studentId: true, date: true, pagesMemorized: true, pagesReviewed: true },
        })
      : Promise.resolve([]),
    studentIds.length > 0
      ? db.studentAttendance.findMany({
          where: { studentId: { in: studentIds }, attendanceLog: { date: { gte: from, lte: to } } },
          select: {
            studentId: true,
            status: true,
            reason: true,
            distinguished: true,
            makeup: true,
            late: true,
            attendanceLog: { select: { date: true } },
          },
        })
      : Promise.resolve([]),
    studentIds.length > 0 && narrationWeekStarts.size > 0
      ? db.weeklyRecitation.findMany({
          where: { studentId: { in: studentIds }, weekStart: { in: [...narrationWeekStarts].map((iso) => new Date(iso)) } },
          select: { studentId: true, weekStart: true, recited: true, pagesRecorded: true },
        })
      : Promise.resolve([]),
    teacherIds.length > 0
      ? db.staffAttendance.findMany({
          where: { userId: { in: teacherIds }, date: { gte: from, lte: to } },
          select: { userId: true, status: true, date: true },
        })
      : Promise.resolve([]),
    halaqaIds.length > 0
      ? db.attendanceLog.findMany({
          where: { halaqaId: { in: halaqaIds }, date: { gte: from, lte: to } },
          select: { halaqaId: true, date: true, teacherPresent: true, cancelled: true, substituteName: true, notes: true, question: true },
          orderBy: { date: "asc" },
        })
      : Promise.resolve([]),
    // المنسحبات: طالبات أُرشفن (حُذفن من الحلقة) خلال المدى - من سجل الحركات لأنه يحفظ وقت الأرشفة بدقة
    inactiveIds.length > 0
      ? db.auditLog.findMany({
          where: { action: "STUDENT_DELETE", targetId: { in: inactiveIds }, createdAt: { gte: from, lt: rangeEnd } },
          select: { targetId: true },
        })
      : Promise.resolve([]),
  ]);
  const withdrawnIds = new Set(withdrawals.map((w) => w.targetId));
  const dayLogByKey = new Map<string, (typeof dayLogs)[number]>();
  for (const l of dayLogs) dayLogByKey.set(`${l.halaqaId}_${toIso(l.date)}`, l);

  const memoByKey = new Map<string, { pagesMemorized: number; pagesReviewed: number }>();
  // إجماليات كل طالبة من كل سجلاتها ضمن المدى، لا من خلايا أيام الانعقاد الحالية فقط: السجلات المُدخلة في يوم خارج
  // أيام الحلقة الحالية (مثلًا قبل تعديل أيامها) كانت تسقط من المجموع فتنقص الأرقام عن الواقع
  const memoTotalsByStudent = new Map<string, { memorized: number; reviewed: number }>();
  for (const r of memoRecords) {
    memoByKey.set(`${r.studentId}_${toIso(r.date)}`, { pagesMemorized: r.pagesMemorized, pagesReviewed: r.pagesReviewed });
    const t = memoTotalsByStudent.get(r.studentId) ?? { memorized: 0, reviewed: 0 };
    t.memorized += r.pagesMemorized;
    t.reviewed += r.pagesReviewed;
    memoTotalsByStudent.set(r.studentId, t);
  }
  const attendanceByKey = new Map<string, (typeof attendanceRecords)[number]>();
  for (const a of attendanceRecords) {
    attendanceByKey.set(`${a.studentId}_${toIso(a.attendanceLog.date)}`, a);
  }
  const weeklyRecByKey = new Map<string, { recited: boolean; pagesRecorded: number }>();
  for (const w of weeklyRecitations) {
    weeklyRecByKey.set(`${w.studentId}_${w.weekStart.toISOString()}`, { recited: w.recited, pagesRecorded: w.pagesRecorded });
  }

  let summaryStudents = 0;
  let summaryMemorized = 0;
  let summaryReview = 0;
  let summarySard = 0;
  const summaryTeacherIds = new Set<string>();

  const halaqaReports: HalaqaReport[] = halaqat.map((h) => {
    const meetingDates = meetingDatesByHalaqa.get(h.id) ?? [];
    const scheduledLabels = (h.days.length > 0 ? h.days : DEFAULT_HALAQA_DAYS)
      .map((d) => HALAQA_DAY_LABELS[d as HalaqaDay])
      .join("، ");

    const teacherStaffAttendance = h.teacherId ? staffAttendance.filter((s) => s.userId === h.teacherId) : [];
    const tPresent = teacherStaffAttendance.filter((s) => s.status === "PRESENT").length;
    const tExcused = teacherStaffAttendance.filter((s) => s.status === "ABSENT_EXCUSED").length;
    const tUnexcused = teacherStaffAttendance.filter((s) => s.status === "ABSENT_UNEXCUSED").length;
    const tLeave = teacherStaffAttendance.filter((s) => s.status === "LEAVE").length;
    const tTotal = teacherStaffAttendance.length;

    let halaqaMemorized = 0;
    let halaqaDailyReviewed = 0;
    let halaqaSard = 0;

    const halaqaLogs = dayLogs.filter((l) => l.halaqaId === h.id);
    // حضور المعلمة الذاتي (صفحة الحضور والإجازات) مربوط بحالة يوم الحلقة: غيابها بعذر/بدون عذر أو إجازتها
    // يعني "اعتذار المعلمة" لا "لم تُدخل البيانات"، وحضورها يعني أن الحلقة انعقدت
    const teacherStatusByDate = new Map(teacherStaffAttendance.map((s) => [toIso(s.date), s.status]));
    const dayStateOf = (dateIso: string): DayState => {
      const l = dayLogByKey.get(`${h.id}_${dateIso}`);
      if (l?.cancelled) return "CANCELLED";
      const teacherStatus = teacherStatusByDate.get(dateIso);
      if (teacherStatus && teacherStatus !== "PRESENT") return "TEACHER_ABSENT";
      if (l) return l.teacherPresent ? "HELD" : "TEACHER_ABSENT";
      return teacherStatus === "PRESENT" ? "HELD" : null;
    };
    const excusedList: HalaqaReport["absences"]["excused"] = [];
    const unexcusedList: HalaqaReport["absences"]["unexcused"] = [];
    const lateList: HalaqaReport["lateArrivals"] = [];
    let hasData = false;

    const activeStudents = h.students.filter((s) => s.isActive);
    const students: StudentRow[] = activeStudents.map((s) => {
      let present = 0;
      let excused = 0;
      let unexcused = 0;
      const memoTotals = memoTotalsByStudent.get(s.id);
      const memorized = round1(memoTotals?.memorized ?? 0);
      const dailyReviewed = round1(memoTotals?.reviewed ?? 0);
      let sard = 0;

      const cells: DayCell[] = meetingDates.map((date) => {
        const dateIso = toIso(date);
        const key = `${s.id}_${dateIso}`;
        const att = attendanceByKey.get(key);
        const status: DayCellStatus = att?.status ?? "NO_DATA";
        if (status === "PRESENT") present++;
        else if (status === "ABSENT_EXCUSED") {
          excused++;
          excusedList.push({ name: s.name, dateIso, reason: att?.reason ?? null });
        } else if (status === "ABSENT_UNEXCUSED") {
          unexcused++;
          unexcusedList.push({ name: s.name, dateIso });
        }
        if (att) hasData = true;
        if (att?.status === "PRESENT" && att.late) lateList.push({ name: s.name, dateIso });

        const memo = memoByKey.get(key);
        if (memo) hasData = true;
        const pagesMemorized = memo?.pagesMemorized ?? null;
        const pagesReviewed = memo?.pagesReviewed ?? null;

        const isNarrationDay = HALAQA_DAYS[date.getUTCDay()] === NARRATION_DAY;
        let sardPages: number | null = null;
        if (isNarrationDay) {
          const rec = weeklyRecByKey.get(`${s.id}_${weekStartOf(date).toISOString()}`);
          sardPages = rec?.recited ? rec.pagesRecorded : 0;
        }

        return {
          dateIso,
          status,
          dayState: dayStateOf(dateIso),
          distinguished: att?.status === "PRESENT" && att.distinguished,
          makeup: att?.status === "PRESENT" && att.makeup,
          late: att?.status === "PRESENT" && att.late,
          pagesMemorized,
          pagesReviewed,
          isNarrationDay,
          sardPages,
        };
      });

      // إجمالي السرد يُحسب من أسابيع الخميس ضمن المدى كاملةً (بمعزل عن أيام انعقاد الحلقة)، تفاديًا لتصفير السرد
      // في الحلقات التي لا ينعقد الخميس من ضمن أيامها
      for (const weekIso of narrationWeekStarts) {
        const rec = weeklyRecByKey.get(`${s.id}_${weekIso}`);
        if (rec?.recited) sard += rec.pagesRecorded;
      }
      const sardByThursday: Record<string, number | null> = {};
      for (const thu of narrationDatesInRange) {
        const rec = weeklyRecByKey.get(`${s.id}_${weekStartOf(thu).toISOString()}`);
        sardByThursday[toIso(thu)] = rec ? (rec.recited ? round1(rec.pagesRecorded) : 0) : null;
      }

      const attendanceTotal = present + excused + unexcused;
      halaqaMemorized += memorized;
      halaqaDailyReviewed += dailyReviewed;
      halaqaSard += sard;

      return {
        id: s.id,
        name: s.name,
        attendance: {
          present,
          excused,
          unexcused,
          rate: attendanceTotal ? Math.round((present / attendanceTotal) * 1000) / 10 : 0,
        },
        cells,
        sardByThursday,
        totals: { memorized, dailyReviewed, sard: round1(sard), reviewTotal: round1(dailyReviewed + sard) },
      };
    });

    summaryStudents += students.length;
    summaryMemorized += halaqaMemorized;
    summaryReview += halaqaDailyReviewed + halaqaSard;
    summarySard += halaqaSard;
    if (h.teacherId) summaryTeacherIds.add(h.teacherId);

    const attSum = students.reduce(
      (acc, st) => ({ present: acc.present + st.attendance.present, total: acc.total + st.attendance.present + st.attendance.excused + st.attendance.unexcused }),
      { present: 0, total: 0 }
    );
    if (activeStudents.some((st) => memoTotalsByStudent.has(st.id))) hasData = true;

    return {
      id: h.id,
      name: h.name,
      kind: h.kind,
      hasData,
      studentsRate: attSum.total ? Math.round((attSum.present / attSum.total) * 1000) / 10 : 0,
      dayStates: meetingDates.map((d) => {
        const dateIso = toIso(d);
        return { dateIso, state: dayStateOf(dateIso), substituteName: dayLogByKey.get(`${h.id}_${dateIso}`)?.substituteName ?? null };
      }),
      notes: halaqaLogs.filter((l) => l.notes).map((l) => ({ dateIso: toIso(l.date), text: l.notes! })),
      questions: halaqaLogs.filter((l) => l.question).map((l) => ({ dateIso: toIso(l.date), text: l.question! })),
      absences: { excused: excusedList, unexcused: unexcusedList },
      lateArrivals: lateList,
      newStudents: activeStudents.filter((st) => st.createdAt >= from && st.createdAt < rangeEnd).map((st) => st.name),
      withdrawnStudents: h.students.filter((st) => !st.isActive && withdrawnIds.has(st.id)).map((st) => st.name),
      trackName: h.track?.name ?? null,
      trackType: h.track?.type ?? null,
      teacherName: h.teacher?.name ?? null,
      daysLabel: scheduledLabels,
      narrationDayLabel: HALAQA_DAY_LABELS[NARRATION_DAY],
      teacherAttendance: {
        present: tPresent,
        excused: tExcused,
        unexcused: tUnexcused,
        leave: tLeave,
        rate: tTotal ? Math.round((tPresent / tTotal) * 1000) / 10 : 0,
      },
      meetingDates: meetingDates.map(toIso),
      students,
      halaqaTotals: {
        studentsCount: students.length,
        memorized: round1(halaqaMemorized),
        dailyReviewed: round1(halaqaDailyReviewed),
        sard: round1(halaqaSard),
        reviewTotal: round1(halaqaDailyReviewed + halaqaSard),
      },
    };
  });

  return {
    from: toIso(from),
    to: toIso(to),
    summary: {
      totalStudents: summaryStudents,
      totalTeachers: summaryTeacherIds.size,
      totalMemorized: round1(summaryMemorized),
      totalReview: round1(summaryReview),
      totalSardIndependent: round1(summarySard),
    },
    halaqat: halaqaReports,
  };
}
