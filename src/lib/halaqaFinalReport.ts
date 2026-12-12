import "server-only";
import { db } from "@/lib/db";
import { riyadhToday } from "@/lib/timezone";
import { getSiteSettings } from "@/lib/settings";
import { round1 } from "@/lib/numbers";

/** الحد الأدنى (حصريًا) لنسبة الحضور التي تُعتبر بها الطالبة "ملتزمة" في التقرير الختامي */
export const ATTENDANCE_THRESHOLD = 50;

export type FinalReportStudent = {
  id: string;
  name: string;
  present: number;
  excused: number;
  unexcused: number;
  /** جلسات انعقدت ولم يُسجَّل لها فيها حضور ولا غياب */
  notRecorded: number;
  /** نسبة الحضور من إجمالي الجلسات المنعقدة */
  rate: number;
  pagesMemorized: number;
  qualified: boolean;
};

export type FinalReport = {
  from: Date;
  to: Date;
  isEnded: boolean;
  sessionsCount: number;
  sessionDates: Date[];
  students: FinalReportStudent[];
  qualifiedCount: number;
  averageRate: number;
};

function utcMidnight(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/**
 * التقرير الختامي لحلقة: نسبة حضور كل طالبة من الجلسات التي انعقدت فعلًا.
 * - "الجلسة المنعقدة" = يوم سُجّل فيه حضور/غياب لطالبة واحدة على الأقل من الحلقة (لا مجرد يوم مجدول)،
 *   حتى لا تُحسب أيام الإجازات أو الأيام التي لم تنعقد فيها الحلقة غيابًا على الطالبات.
 * - المدى: من `from` (أو بداية الفصل من الإعدادات، أو تاريخ إنشاء الحلقة) إلى تاريخ نهاية الحلقة (أو اليوم إن لم تنتهِ).
 * - الطالبة "ملتزمة" إذا كانت نسبة حضورها أكثر من 50٪.
 */
export async function buildHalaqaFinalReport(
  halaqa: { id: string; createdAt: Date; endDate: Date | null },
  fromOverride?: Date | null
): Promise<FinalReport> {
  const today = riyadhToday();
  const isEnded = !!halaqa.endDate && halaqa.endDate.getTime() <= today.getTime();
  const to = halaqa.endDate && halaqa.endDate.getTime() < today.getTime() ? halaqa.endDate : today;

  let from = fromOverride ?? null;
  if (!from) {
    const settings = await getSiteSettings();
    const termStart = settings?.termStartDate ? new Date(settings.termStartDate) : null;
    from = termStart && termStart.getTime() <= to.getTime() ? termStart : utcMidnight(halaqa.createdAt);
  }

  const [students, logs, records] = await Promise.all([
    db.student.findMany({
      where: { halaqaId: halaqa.id, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.attendanceLog.findMany({
      where: { halaqaId: halaqa.id, date: { gte: from, lte: to }, studentAttendance: { some: {} } },
      select: { date: true, studentAttendance: { select: { studentId: true, status: true } } },
      orderBy: { date: "asc" },
    }),
    db.memorizationRecord.findMany({
      where: { student: { halaqaId: halaqa.id, isActive: true }, date: { gte: from, lte: to } },
      select: { studentId: true, pagesMemorized: true },
    }),
  ]);

  const sessionsCount = logs.length;
  const pagesByStudent = new Map<string, number>();
  for (const r of records) pagesByStudent.set(r.studentId, (pagesByStudent.get(r.studentId) ?? 0) + r.pagesMemorized);

  const counts = new Map<string, { present: number; excused: number; unexcused: number }>();
  for (const log of logs) {
    for (const a of log.studentAttendance) {
      const c = counts.get(a.studentId) ?? { present: 0, excused: 0, unexcused: 0 };
      if (a.status === "PRESENT") c.present++;
      else if (a.status === "ABSENT_EXCUSED") c.excused++;
      else c.unexcused++;
      counts.set(a.studentId, c);
    }
  }

  const reportStudents: FinalReportStudent[] = students
    .map((s) => {
      const c = counts.get(s.id) ?? { present: 0, excused: 0, unexcused: 0 };
      const rate = sessionsCount ? round1((c.present / sessionsCount) * 100) : 0;
      return {
        id: s.id,
        name: s.name,
        ...c,
        notRecorded: Math.max(0, sessionsCount - c.present - c.excused - c.unexcused),
        rate,
        pagesMemorized: round1(pagesByStudent.get(s.id) ?? 0),
        qualified: rate > ATTENDANCE_THRESHOLD,
      };
    })
    .sort((a, b) => b.rate - a.rate || a.name.localeCompare(b.name, "ar"));

  const qualifiedCount = reportStudents.filter((s) => s.qualified).length;
  const averageRate = reportStudents.length
    ? round1(reportStudents.reduce((sum, s) => sum + s.rate, 0) / reportStudents.length)
    : 0;

  return {
    from,
    to,
    isEnded,
    sessionsCount,
    sessionDates: logs.map((l) => l.date),
    students: reportStudents,
    qualifiedCount,
    averageRate,
  };
}
