import "server-only";
import * as XLSX from "xlsx";
import { db } from "@/lib/db";
import { riyadhToday } from "@/lib/timezone";
import type { StaffAttendanceStatus, User } from "@/generated/prisma/client";
import { STUDENT_ATTENDANCE_LABELS } from "@/lib/studentAttendance";
import { ROLE_LABELS } from "@/components/layout/nav-items";
import { HALAQA_KINDS, HALAQA_KIND_LABELS } from "@/lib/halaqaKind";
import type { HalaqaKind } from "@/generated/prisma/client";
import { displayDate } from "@/lib/displayDate";

type HalaqaWhere = Record<string, unknown>;
type StaffWhere = Record<string, unknown>;

const STAFF_ATTENDANCE_LABELS: Record<StaffAttendanceStatus, string> = {
  PRESENT: "حاضرة",
  ABSENT_EXCUSED: "غياب بعذر",
  ABSENT_UNEXCUSED: "غياب بدون عذر",
  LEAVE: "إجازة",
};

/**
 * يحدد نطاق الصلاحية على مستوى الطاقم (معلمات/مشرفات) لتصدير سجل حضورهن: المديرة
 * ترى كل الطاقم، والمشرفة ترى معلمات مسارها فقط (بنفس منطق صفحة /teachers)
 */
export function resolveStaffExportScope(user: User): { ok: true; staffWhere: StaffWhere } | { ok: false } {
  if (user.role === "ADMIN" || user.role === "DEVELOPER") {
    return { ok: true, staffWhere: { role: { in: ["TEACHER", "SUPERVISOR"] } } };
  }
  if (user.role === "SUPERVISOR") {
    if (!user.supervisedTrackId) return { ok: false };
    return {
      ok: true,
      staffWhere: { role: "TEACHER", teacherHalaqa: { trackId: user.supervisedTrackId } },
    };
  }
  return { ok: false };
}

export type ExportScope = {
  ok: true;
  halaqaWhere: HalaqaWhere;
  /** لاحقة اسم الملف حسب نوع الحلقات المصدَّرة (مثل " - حلقات القرآن")، أو "" لكل الأنواع */
  kindSuffix: string;
  fromDate: Date;
  toDate: Date;
};

/**
 * يحدد نطاق الصلاحية على مستوى الحلقات (نفس منطق صفحة /reports)، ويتحقق أن
 * halaqaId المطلوب (إن وجد) يقع ضمن نطاق المستخدم. يرجّع {ok:false} إن لم
 * يكن للمستخدم صلاحية وصول لأي بيانات (مثلًا معلمة بلا حلقة).
 */
export async function resolveExportScope(
  user: User,
  params: { halaqaId?: string; from?: string; to?: string; kind?: string | null }
): Promise<ExportScope | { ok: false }> {
  const halaqaWhere: HalaqaWhere = { isActive: true };
  // كل نوع (قرآن / تفسير / برامج أخرى) يُصدَّر في ملف مستقل؛ بدون kind تُصدَّر كل الأنواع
  const kind = params.kind && (HALAQA_KINDS as readonly string[]).includes(params.kind) ? (params.kind as HalaqaKind) : null;
  if (kind) halaqaWhere.kind = kind;
  let restrictedId: string | undefined;

  if (user.role === "SUPERVISOR") {
    if (!user.supervisedTrackId) return { ok: false };
    halaqaWhere.trackId = user.supervisedTrackId;
  } else if (user.role === "TEACHER") {
    const halaqa = await db.halaqa.findUnique({ where: { teacherId: user.id } });
    if (!halaqa) return { ok: false };
    restrictedId = halaqa.id;
  } else if (user.role !== "ADMIN" && user.role !== "DEVELOPER") {
    return { ok: false };
  }

  if (restrictedId) {
    if (params.halaqaId && params.halaqaId !== restrictedId) return { ok: false };
    halaqaWhere.id = restrictedId;
  } else if (params.halaqaId) {
    halaqaWhere.id = params.halaqaId;
  }

  // التواريخ مخزّنة كمنتصف ليل UTC ليوم الرياض، فالحدود تُحسب بـ UTC (لا بالتوقيت المحلي للسيرفر الذي كان يُزيح المدى بيوم)
  const parseDay = (raw: string | null | undefined) => {
    if (!raw || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
    const d = new Date(`${raw}T00:00:00.000Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  };
  const toDate = parseDay(params.to) ?? riyadhToday();
  toDate.setUTCHours(23, 59, 59, 999);
  const fromDate = parseDay(params.from) ?? new Date(toDate);
  if (!parseDay(params.from)) fromDate.setUTCDate(fromDate.getUTCDate() - 30);
  fromDate.setUTCHours(0, 0, 0, 0);

  return { ok: true, halaqaWhere, fromDate, toDate, kindSuffix: kind ? ` - ${HALAQA_KIND_LABELS[kind]}` : "" };
}

export async function buildStudentsRows(halaqaWhere: HalaqaWhere) {
  const halaqat = await db.halaqa.findMany({
    where: halaqaWhere,
    select: {
      name: true,
      students: {
        select: {
          name: true,
          nationality: true,
          memorizedPagesTotal: true,
          currentQuota: true,
          isActive: true,
        },
        orderBy: { name: "asc" },
      },
    },
    orderBy: [{ order: "asc" }, { name: "asc" }], // نفس الترتيب اليدوي في صفحة الحلقات
  });

  const rows: Record<string, string | number>[] = [];
  for (const h of halaqat) {
    for (const s of h.students) {
      rows.push({
        "الاسم": s.name,
        "الحلقة": h.name,
        "الجنسية": s.nationality,
        "إجمالي الأوجه المحفوظة": s.memorizedPagesTotal,
        "النصاب الحالي": s.currentQuota ?? "",
        "الحالة": s.isActive ? "نشطة" : "غير نشطة",
      });
    }
  }
  return rows;
}

export async function buildAttendanceRows(
  halaqaWhere: HalaqaWhere,
  fromDate: Date,
  toDate: Date,
  onlyAbsent = false
) {
  const records = await db.studentAttendance.findMany({
    where: {
      student: { isActive: true },
      attendanceLog: {
        date: { gte: fromDate, lte: toDate },
        halaqa: halaqaWhere,
      },
      ...(onlyAbsent ? { status: { in: ["ABSENT_EXCUSED", "ABSENT_UNEXCUSED"] as const } } : {}),
    },
    include: {
      student: { select: { name: true } },
      attendanceLog: { select: { date: true, halaqa: { select: { name: true } } } },
    },
    orderBy: { attendanceLog: { date: "desc" } },
  });

  return records.map((a) => ({
    "الطالبة": a.student.name,
    "الحلقة": a.attendanceLog.halaqa.name,
    "التاريخ": displayDate(a.attendanceLog.date),
    "الحالة": STUDENT_ATTENDANCE_LABELS[a.status],
    "سبب الغياب": a.reason ?? "",
  }));
}

export async function buildGradesRows(halaqaWhere: HalaqaWhere, fromDate: Date, toDate: Date) {
  const grades = await db.examGrade.findMany({
    where: {
      student: { isActive: true, halaqa: halaqaWhere },
      examDate: { gte: fromDate, lte: toDate },
    },
    include: {
      student: { select: { name: true, halaqa: { select: { name: true } } } },
    },
    orderBy: { examDate: "desc" },
  });

  return grades.map((g) => ({
    "الطالبة": g.student.name,
    "الحلقة": g.student.halaqa.name,
    "النصاب": g.quota,
    "الدرجة": g.grade,
    "من": g.maxGrade,
    "تاريخ الاختبار": displayDate(g.examDate),
  }));
}

export async function buildStaffNotRecordedRows(date: Date) {
  const staff = await db.user.findMany({
    where: { role: { in: ["TEACHER", "SUPERVISOR"] }, status: "ACTIVE" },
    select: { name: true, role: true, staffAttendance: { where: { date } } },
    orderBy: { name: "asc" },
  });

  return staff
    .filter((s) => s.staffAttendance.length === 0)
    .map((s) => ({ "الاسم": s.name, "الصفة": ROLE_LABELS[s.role] }));
}

/** يبني صفوف تصدير سجل حضور/غياب الطاقم (معلمات/مشرفات) ضمن نطاق تاريخ محدد */
export async function buildStaffAttendanceRows(staffWhere: StaffWhere, fromDate: Date, toDate: Date) {
  const records = await db.staffAttendance.findMany({
    where: {
      date: { gte: fromDate, lte: toDate },
      user: staffWhere,
    },
    include: {
      user: { select: { name: true, role: true } },
    },
    orderBy: [{ date: "desc" }, { user: { name: "asc" } }],
  });

  return records.map((a) => ({
    "الاسم": a.user.name,
    "الصفة": ROLE_LABELS[a.user.role],
    "التاريخ": displayDate(a.date),
    "الحالة": STAFF_ATTENDANCE_LABELS[a.status],
    "ملاحظة": a.note ?? "",
  }));
}

export function rowsToXlsxBuffer(sheets: { name: string; rows: Record<string, unknown>[] }[]): Buffer {
  const wb = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const data = sheet.rows.length ? sheet.rows : [{ "تنبيه": "لا توجد بيانات ضمن هذا النطاق" }];
    const ws = XLSX.utils.json_to_sheet(data);
    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31));
  }
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export const STUDENT_IMPORT_HEADERS = [
  "الاسم",
  "الجنسية",
  "رقم الهوية/الإقامة",
  "العمر",
  "المؤهل الدراسي",
  "مقر الإقامة",
  "مقدار الحفظ",
] as const;

export function buildStudentImportTemplateBuffer(): Buffer {
  const ws = XLSX.utils.aoa_to_sheet([[...STUDENT_IMPORT_HEADERS]]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "قالب استيراد الطالبات");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export function xlsxResponse(buffer: Buffer, fileName: string): Response {
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="export.xlsx"; filename*=UTF-8''${encodeURIComponent(
        fileName
      )}.xlsx`,
    },
  });
}
