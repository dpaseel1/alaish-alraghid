"use server";

import { revalidatePath } from "next/cache";
import * as XLSX from "xlsx";
import { db } from "@/lib/db";
import { requireRole, requireUser, isAdminRole } from "@/lib/session";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { riyadhToday, riyadhFullWeekDays, riyadhWeekStart } from "@/lib/timezone";
import { HALAQA_DAYS, DEFAULT_HALAQA_DAYS } from "@/lib/halaqaDays";
import { requiredStudentProfileFields, nameSchema } from "@/lib/validation";
import { STUDENT_IMPORT_FIELDS, type StudentImportFieldKey } from "@/lib/studentImportFields";
import { encryptNationalId, decryptNationalId, lastFourOf } from "@/lib/crypto";
import { normalizeDigits, normalizeDecimal } from "@/lib/numbers";
import type { StudentAttendanceStatus } from "@/generated/prisma/client";
import { STUDENT_ATTENDANCE_STATUSES, STUDENT_ATTENDANCE_LABELS } from "@/lib/studentAttendance";

export type StudentActionState = { error?: string; success?: string; warning?: string };

const studentSchema = z.object({
  name: nameSchema,
  nationality: z.string().trim().min(2, "الرجاء تحديد الجنسية"),
  halaqaId: z.string().min(1, "الرجاء اختيار الحلقة"),
  currentQuota: z.string().trim().optional().or(z.literal("")),
  ...requiredStudentProfileFields,
});

/** الأيام المسموح بها لتسجيل الحضور: أيام انعقاد الحلقة المحددة ضمن أسبوع معيّن (الحالي افتراضيًا، أو أسبوع سابق عبر weekOffset)،
 *  أو الأسبوع الدراسي الافتراضي (الأحد-الخميس) إن لم تُحدَّد أيام */
function getValidHalaqaDates(days: string[], weekOffset = 0): number[] {
  const scheduledDays = days.length > 0 ? new Set(days) : null;
  const fullWeek = riyadhFullWeekDays(weekOffset);
  return (
    scheduledDays ? fullWeek.filter((d) => scheduledDays.has(HALAQA_DAYS[d.getUTCDay()])) : fullWeek.slice(0, 5)
  ).map((d) => d.getTime());
}

/** تحوّل قيمة weekOffset القادمة من الفورم لعدد صحيح آمن (لا تتجاوز أسبوع المستقبل، وبحد أقصى 5 سنوات للخلف) */
function parseWeekOffset(raw: FormDataEntryValue | null): number {
  const n = Math.trunc(Number(raw ?? 0));
  if (!Number.isFinite(n)) return 0;
  return Math.min(0, Math.max(-260, n));
}

async function assertHalaqaAccess(halaqaId: string) {
  const user = await requireUser();
  const halaqa = await db.halaqa.findUnique({ where: { id: halaqaId } });
  if (!halaqa) return { user, ok: false as const };

  if (isAdminRole(user.role)) return { user, ok: true as const, halaqa };
  if (user.role === "SUPERVISOR")
    return { user, ok: halaqa.trackId != null && halaqa.trackId === user.supervisedTrackId, halaqa };
  if (user.role === "TEACHER")
    return { user, ok: halaqa.teacherId === user.id, halaqa };
  return { user, ok: false as const, halaqa };
}

/**
 * تحدد "حلقة المشغِّلة" التي تُدخِل عليها بيانات اليوم/الاستيراد: المعلمة تعمل على حلقتها المرتبطة بحسابها تلقائيًا،
 * والمشرفة تعمل على أي حلقة ضمن مسارها تُرسَل صراحةً عبر حقل halaqaId (لعدم وجود حلقة واحدة مرتبطة بحسابها مباشرة)
 */
async function resolveOperatorHalaqa(formData: FormData) {
  const user = await requireRole("TEACHER", "SUPERVISOR");

  if (user.role === "TEACHER") {
    const halaqa = await db.halaqa.findUnique({
      where: { teacherId: user.id },
      include: { students: { where: { isActive: true } } },
    });
    if (!halaqa) return { error: "لا توجد حلقة مرتبطة بحسابك" as const };
    return { user, halaqa };
  }

  const halaqaId = String(formData.get("halaqaId") ?? "");
  if (!halaqaId) return { error: "الرجاء تحديد الحلقة" as const };

  const halaqa = await db.halaqa.findUnique({
    where: { id: halaqaId },
    include: { students: { where: { isActive: true } } },
  });
  if (!halaqa || halaqa.trackId == null || halaqa.trackId !== user.supervisedTrackId) {
    return { error: "لا تملكين صلاحية الوصول لهذه الحلقة" as const };
  }
  return { user, halaqa };
}

/** المقاعد المتبقية في حلقة لها حد أقصى لعدد الطالبات (maxStudents)، أو null إن لم يُحدَّد لها حد */
async function remainingSeats(halaqaId: string): Promise<number | null> {
  const halaqa = await db.halaqa.findUnique({ where: { id: halaqaId }, select: { maxStudents: true } });
  if (!halaqa?.maxStudents) return null;
  const current = await db.student.count({ where: { halaqaId, isActive: true } });
  return Math.max(0, halaqa.maxStudents - current);
}

export async function createStudentAction(
  _prev: StudentActionState | undefined,
  formData: FormData
): Promise<StudentActionState> {
  await requireRole("ADMIN", "SUPERVISOR", "TEACHER");

  const parsed = studentSchema.safeParse({
    name: formData.get("name"),
    nationality: formData.get("nationality"),
    halaqaId: formData.get("halaqaId"),
    currentQuota: formData.get("currentQuota"),
    nationalId: formData.get("nationalId"),
    age: formData.get("age"),
    educationLevel: formData.get("educationLevel"),
    residence: formData.get("residence"),
    memorizedAmount: formData.get("memorizedAmount"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  }

  const { ok, user } = await assertHalaqaAccess(parsed.data.halaqaId);
  if (!ok) return { error: "لا تملكين صلاحية الإضافة لهذه الحلقة" };

  if ((await remainingSeats(parsed.data.halaqaId)) === 0) {
    return { error: "اكتمل عدد طالبات هذه الحلقة. عدّلي الحد الأقصى من صفحة تعديل الحلقة إن أردتِ الإضافة" };
  }

  const student = await db.student.create({
    data: {
      name: parsed.data.name,
      nationality: parsed.data.nationality,
      halaqaId: parsed.data.halaqaId,
      currentQuota: parsed.data.currentQuota || null,
      nationalIdEncrypted: encryptNationalId(parsed.data.nationalId),
      nationalIdLastFour: lastFourOf(parsed.data.nationalId),
      age: parsed.data.age,
      educationLevel: parsed.data.educationLevel,
      residence: parsed.data.residence,
      memorizedAmount: parsed.data.memorizedAmount,
    },
  });

  await logAudit({
    actor: user,
    action: "STUDENT_CREATE",
    targetType: "Student",
    targetId: student.id,
    targetLabel: student.name,
    message: "أضافت طالبة جديدة",
  });

  revalidatePath("/students");
  revalidatePath("/");
  return { success: "تمت إضافة الطالبة بنجاح" };
}

export async function updateStudentAction(
  studentId: string,
  _prev: StudentActionState | undefined,
  formData: FormData
): Promise<StudentActionState> {
  await requireRole("ADMIN", "SUPERVISOR", "TEACHER");

  const student = await db.student.findUnique({ where: { id: studentId } });
  if (!student) return { error: "الطالبة غير موجودة" };

  const { ok, user } = await assertHalaqaAccess(student.halaqaId);
  if (!ok) return { error: "لا تملكين صلاحية تعديل بيانات هذه الطالبة" };

  const parsed = studentSchema
    .omit({ halaqaId: true })
    .safeParse({
      name: formData.get("name"),
      nationality: formData.get("nationality"),
      currentQuota: formData.get("currentQuota"),
      nationalId: formData.get("nationalId"),
      age: formData.get("age"),
      educationLevel: formData.get("educationLevel"),
      residence: formData.get("residence"),
      memorizedAmount: formData.get("memorizedAmount"),
    });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  }

  await db.student.update({
    where: { id: studentId },
    data: {
      name: parsed.data.name,
      nationality: parsed.data.nationality,
      currentQuota: parsed.data.currentQuota || null,
      nationalIdEncrypted: encryptNationalId(parsed.data.nationalId),
      nationalIdLastFour: lastFourOf(parsed.data.nationalId),
      age: parsed.data.age,
      educationLevel: parsed.data.educationLevel,
      residence: parsed.data.residence,
      memorizedAmount: parsed.data.memorizedAmount,
    },
  });

  await logAudit({
    actor: user,
    action: "STUDENT_UPDATE",
    targetType: "Student",
    targetId: student.id,
    targetLabel: parsed.data.name,
    message: "عدّلت بيانات الطالبة",
  });

  revalidatePath("/students");
  return { success: "تم تحديث بيانات الطالبة" };
}

export async function deleteStudentAction(studentId: string) {
  await requireRole("ADMIN", "SUPERVISOR", "TEACHER");
  const student = await db.student.findUnique({ where: { id: studentId } });
  if (!student) return;
  const { ok, user } = await assertHalaqaAccess(student.halaqaId);
  if (!ok) return;

  await db.student.update({ where: { id: studentId }, data: { isActive: false } });

  await logAudit({
    actor: user,
    action: "STUDENT_DELETE",
    targetType: "Student",
    targetId: student.id,
    targetLabel: student.name,
    message: "حذفت الطالبة",
  });

  revalidatePath("/students");
  revalidatePath("/");
}

export async function reactivateStudentAction(studentId: string) {
  await requireRole("ADMIN", "SUPERVISOR", "TEACHER");
  const student = await db.student.findUnique({ where: { id: studentId } });
  if (!student) return;
  const { ok, user } = await assertHalaqaAccess(student.halaqaId);
  if (!ok) return;

  await db.student.update({ where: { id: studentId }, data: { isActive: true } });

  await logAudit({
    actor: user,
    action: "STUDENT_REACTIVATE",
    targetType: "Student",
    targetId: student.id,
    targetLabel: student.name,
    message: "استعادت الطالبة من الأرشيف",
  });

  revalidatePath("/students");
  revalidatePath("/");
}

/** حذف نهائي للطالبة وكل سجلاتها المرتبطة (بخلاف الأرشفة)، متاح للمديرة والمشرفة فقط */
export async function permanentlyDeleteStudentAction(studentId: string): Promise<{ error?: string }> {
  await requireRole("ADMIN", "SUPERVISOR");

  const student = await db.student.findUnique({ where: { id: studentId } });
  if (!student) return { error: "الطالبة غير موجودة" };

  const { ok, user } = await assertHalaqaAccess(student.halaqaId);
  if (!ok) return { error: "لا تملكين صلاحية حذف هذه الطالبة" };

  await db.$transaction([
    db.memorizationRecord.deleteMany({ where: { studentId } }),
    db.examGrade.deleteMany({ where: { studentId } }),
    db.studentAttendance.deleteMany({ where: { studentId } }),
    db.weeklyRecitation.deleteMany({ where: { studentId } }),
    db.student.delete({ where: { id: studentId } }),
  ]);

  await logAudit({
    actor: user,
    action: "STUDENT_PERMANENT_DELETE",
    targetType: "Student",
    targetId: studentId,
    targetLabel: student.name,
    message: "حذفت الطالبة نهائيًا مع جميع سجلاتها",
  });

  revalidatePath("/students");
  revalidatePath("/");
  revalidatePath("/statistics");
  revalidatePath("/certificates");
  revalidatePath("/honor-board");
  revalidatePath("/statistics");
  return {};
}

const moveStudentSchema = z.object({
  studentId: z.string().min(1),
  targetHalaqaId: z.string().min(1, "الرجاء اختيار الحلقة"),
});

/** نقل طالبة إلى حلقة أخرى ضمن نطاق صلاحية المستخدمة (كل الحلقات للمديرة، حلقات مسارها فقط للمشرفة) */
export async function moveStudentAction(
  _prev: StudentActionState | undefined,
  formData: FormData
): Promise<StudentActionState> {
  await requireRole("ADMIN", "SUPERVISOR");

  const parsed = moveStudentSchema.safeParse({
    studentId: formData.get("studentId"),
    targetHalaqaId: formData.get("targetHalaqaId"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  }
  const { studentId, targetHalaqaId } = parsed.data;

  const student = await db.student.findUnique({ where: { id: studentId } });
  if (!student) return { error: "الطالبة غير موجودة" };
  if (student.halaqaId === targetHalaqaId) {
    return { error: "الطالبة موجودة بالفعل في هذه الحلقة" };
  }

  const { ok: sourceOk } = await assertHalaqaAccess(student.halaqaId);
  if (!sourceOk) return { error: "لا تملكين صلاحية نقل هذه الطالبة" };

  const { ok: targetOk, user } = await assertHalaqaAccess(targetHalaqaId);
  if (!targetOk) return { error: "لا تملكين صلاحية النقل إلى هذه الحلقة" };

  if ((await remainingSeats(targetHalaqaId)) === 0) {
    return { error: "اكتمل عدد طالبات الحلقة المستهدفة، لا يمكن النقل إليها" };
  }

  const [sourceHalaqa, targetHalaqa] = await Promise.all([
    db.halaqa.findUnique({ where: { id: student.halaqaId }, select: { name: true } }),
    db.halaqa.findUnique({ where: { id: targetHalaqaId }, select: { name: true } }),
  ]);

  await db.student.update({ where: { id: studentId }, data: { halaqaId: targetHalaqaId } });

  await logAudit({
    actor: user,
    action: "STUDENT_MOVE",
    targetType: "Student",
    targetId: student.id,
    targetLabel: student.name,
    message: `نقلت الطالبة من حلقة ${sourceHalaqa?.name ?? "—"} إلى حلقة ${targetHalaqa?.name ?? "—"}`,
  });

  revalidatePath("/students");
  revalidatePath("/");
  revalidatePath("/statistics");
  revalidatePath("/statistics");
  return { success: "تم نقل الطالبة بنجاح" };
}

export type ImportStudentsResult = {
  successCount: number;
  failures: { row: number; message: string }[];
  error?: string;
};

/** استيراد طالبات دفعة واحدة من ملف Excel لحلقة محددة (نفس تحقق الإضافة اليدوية لكل صف) */
export async function importStudentsAction(
  _prev: ImportStudentsResult | undefined,
  formData: FormData
): Promise<ImportStudentsResult> {
  await requireRole("ADMIN", "SUPERVISOR", "TEACHER");

  const halaqaId = String(formData.get("halaqaId") ?? "");
  const { ok, user, halaqa } = await assertHalaqaAccess(halaqaId);
  if (!ok || !halaqa) return { successCount: 0, failures: [], error: "لا تملكين صلاحية الإضافة لهذه الحلقة" };

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { successCount: 0, failures: [], error: "الرجاء اختيار ملف Excel" };
  }

  let columnMapping: Record<StudentImportFieldKey, number>;
  try {
    const parsedMapping = JSON.parse(String(formData.get("columnMapping") ?? ""));
    if (!STUDENT_IMPORT_FIELDS.every((f) => typeof parsedMapping[f.key] === "number")) throw new Error();
    columnMapping = parsedMapping;
  } catch {
    return { successCount: 0, failures: [], error: "تعذّر التعرف على أعمدة الملف، أعيدي رفعه" };
  }

  let dataRows: unknown[][];
  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const wb = XLSX.read(buffer, { type: "buffer" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" });
    dataRows = rawRows.slice(1); // تجاهل صف الرأس
  } catch {
    return { successCount: 0, failures: [], error: "تعذّر قراءة الملف، تأكدي أنه بصيغة Excel صحيحة" };
  }

  const importRowSchema = studentSchema.omit({ halaqaId: true, currentQuota: true });
  const failures: { row: number; message: string }[] = [];
  let successCount = 0;
  let seatsLeft = await remainingSeats(halaqaId);

  // خلايا Excel الرقمية (مثل رقم الهوية) تُقرأ كأرقام JS لا كنصوص، فتُحوَّل لنص هنا
  // كي تتوافق مع مخططات zod التي تتوقع نصوصًا (نفس ما يُدخله المستخدم يدويًا من نموذج HTML)
  const cell = (v: unknown): string => (v === undefined || v === null ? "" : String(v).trim());

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    const parsed = importRowSchema.safeParse({
      name: cell(row[columnMapping.name]),
      nationality: cell(row[columnMapping.nationality]),
      nationalId: cell(row[columnMapping.nationalId]),
      age: cell(row[columnMapping.age]),
      educationLevel: cell(row[columnMapping.educationLevel]),
      residence: cell(row[columnMapping.residence]),
      memorizedAmount: cell(row[columnMapping.memorizedAmount]),
    });

    if (!parsed.success) {
      failures.push({ row: i + 2, message: parsed.error.issues[0]?.message ?? "بيانات غير صحيحة" });
      continue;
    }

    if (seatsLeft !== null && seatsLeft <= 0) {
      failures.push({ row: i + 2, message: "لم تُضَف: اكتمل عدد طالبات الحلقة" });
      continue;
    }

    await db.student.create({
      data: {
        name: parsed.data.name,
        nationality: parsed.data.nationality,
        halaqaId,
        nationalIdEncrypted: encryptNationalId(parsed.data.nationalId),
        nationalIdLastFour: lastFourOf(parsed.data.nationalId),
        age: parsed.data.age,
        educationLevel: parsed.data.educationLevel,
        residence: parsed.data.residence,
        memorizedAmount: parsed.data.memorizedAmount,
      },
    });
    successCount++;
    if (seatsLeft !== null) seatsLeft--;
  }

  await logAudit({
    actor: user,
    action: "STUDENT_IMPORT",
    targetType: "Halaqa",
    targetId: halaqa.id,
    targetLabel: halaqa.name,
    message: `استوردت ${successCount} طالبة من ملف Excel إلى حلقة ${halaqa.name}${
      failures.length ? ` (${failures.length} صف مرفوض)` : ""
    }`,
  });

  revalidatePath("/students");
  revalidatePath("/");
  return { successCount, failures };
}

/** تُطبّق منطق الدلتا الموحّد على سجل تسميع يوم واحد لطالبة واحدة: تحديث السجل + رصيد الطالبة بمقدار الفرق فقط */
async function upsertMemorizationDelta({
  studentId,
  date,
  pages,
  quota,
  pagesReviewed,
  enteredById,
}: {
  studentId: string;
  date: Date;
  pages: number;
  quota: string;
  pagesReviewed: number;
  enteredById: string;
}) {
  const existing = await db.memorizationRecord.findUnique({
    where: { studentId_date: { studentId, date } },
  });
  const delta = pages - (existing?.pagesMemorized ?? 0);
  const deltaReviewed = pagesReviewed - (existing?.pagesReviewed ?? 0);

  await db.$transaction([
    db.memorizationRecord.upsert({
      where: { studentId_date: { studentId, date } },
      create: { studentId, date, pagesMemorized: pages, pagesReviewed, quota: quota || null, enteredById },
      update: { pagesMemorized: pages, pagesReviewed, quota: quota || null, enteredById },
    }),
    db.student.update({
      where: { id: studentId },
      data: {
        memorizedPagesTotal: { increment: delta },
        reviewedPagesTotal: { increment: deltaReviewed },
        ...(quota ? { currentQuota: quota } : {}),
      },
    }),
  ]);
}

/**
 * تسجيل بيانات الأسبوع: الأوجه المحفوظة/النصاب/أوجه المراجعة لكل طالبات الحلقة دفعة واحدة.
 * الحلقات ذات النصاب الموحّد (uniformQuota): إدخال واحد لليوم الحالي فقط لكل الطالبات (بلا تغيير عن السابق).
 * باقي الحلقات: مصفوفة (طالبة × يوم) تغطي كل أيام انعقاد الحلقة من بداية الأسبوع حتى اليوم الحالي (الأيام
 * المستقبلية تُرفض دائمًا من السيرفر بصرف النظر عمّا يُرسله العميل، لمنع التلاعب بقفل الأيام القادمة)
 */
export async function submitWeeklyDataAction(
  _prev: StudentActionState | undefined,
  formData: FormData
): Promise<StudentActionState> {
  const resolved = await resolveOperatorHalaqa(formData);
  if ("error" in resolved) return { error: resolved.error };
  const { user, halaqa } = resolved;

  const today = riyadhToday();
  const invalidCells: string[] = [];

  if (halaqa.uniformQuota) {
    // تاريخ الإدخال: "اليوم" افتراضيًا، أو تاريخ سابق تختاره المعلمة (لتدارك يوم فاتها) بشرط ألا يتجاوز اليوم
    // الحالي وأن يطابق أحد أيام انعقاد الحلقة (أو الأحد-الخميس الافتراضية إن لم تُحدَّد أيام)
    const entryDateRaw = String(formData.get("entryDate") ?? "").trim();
    const entryDate = entryDateRaw ? new Date(entryDateRaw) : today;
    const scheduledDays = halaqa.days.length > 0 ? new Set(halaqa.days) : new Set(DEFAULT_HALAQA_DAYS);
    const entryDateValid =
      !Number.isNaN(entryDate.getTime()) &&
      entryDate.getTime() <= today.getTime() &&
      scheduledDays.has(HALAQA_DAYS[entryDate.getUTCDay()]);
    if (entryDateRaw && !entryDateValid) {
      return { error: "الرجاء اختيار تاريخ صحيح من أيام انعقاد الحلقة ولا يتجاوز اليوم الحالي" };
    }
    const targetDate = entryDateValid ? entryDate : today;
    if (halaqa.endDate && targetDate.getTime() > halaqa.endDate.getTime()) {
      return { error: "انتهت هذه الحلقة، ولا يمكن إدخال بيانات بعد تاريخ نهايتها" };
    }

    const targetLog = await db.attendanceLog.upsert({
      where: { halaqaId_date: { halaqaId: halaqa.id, date: targetDate } },
      create: {
        halaqaId: halaqa.id,
        date: targetDate,
        teacherPresent: true,
        dataSubmitted: true,
        submittedAt: new Date(),
      },
      update: { dataSubmitted: true, submittedAt: new Date() },
      include: { studentAttendance: { select: { studentId: true, status: true } } },
    });
    // الطالبة المسجّل غيابها في هذا اليوم لا تُحسب لها أوجه النصاب الموحّد (سابقًا كانت تُضاف لكل الطالبات
    // حتى الغائبات، فتتضخم أرقام الحفظ والإحصائيات)
    const absentIds = new Set(
      targetLog.studentAttendance.filter((a) => a.status !== "PRESENT").map((a) => a.studentId)
    );

    const uniformQuotaRaw = String(formData.get("quota") ?? "").trim();
    const uniformQuotaNormalized = uniformQuotaRaw ? normalizeDecimal(uniformQuotaRaw).trim() : "";

    // قيمة الأوجه مشتركة بين كل الطالبات، فإن كانت غير صالحة نتجاهلها للجميع (مرة وحدة) بدل رفض الحفظ بالكامل
    let sharedPages = 0;
    if (uniformQuotaNormalized) {
      const parsedPages = Number(uniformQuotaNormalized);
      if (Number.isFinite(parsedPages) && parsedPages >= 0) {
        sharedPages = parsedPages;
      } else {
        invalidCells.push(`عدد الأوجه المضافة اليوم لكل الطالبات ("${uniformQuotaRaw}")`);
      }
    }

    const entries: {
      student: (typeof halaqa.students)[number];
      pages: number;
      quota: string;
      pagesReviewed: number;
    }[] = [];
    for (const student of halaqa.students) {
      const quota = uniformQuotaRaw;

      const pagesReviewedRaw = halaqa.recitationEnabled ? formData.get(`pagesReviewed_${student.id}`) : null;
      const pagesReviewedStr = pagesReviewedRaw ? normalizeDecimal(String(pagesReviewedRaw)).trim() : "";
      let pagesReviewed = 0;
      if (pagesReviewedStr) {
        const parsedReviewed = Number(pagesReviewedStr);
        if (Number.isFinite(parsedReviewed) && parsedReviewed >= 0) {
          pagesReviewed = parsedReviewed;
        } else {
          invalidCells.push(`عدد أوجه المراجعة لـ"${student.name}"`);
        }
      }

      const isAbsent = absentIds.has(student.id);
      entries.push({ student, pages: isAbsent ? 0 : sharedPages, quota, pagesReviewed: isAbsent ? 0 : pagesReviewed });
    }

    for (const { student, pages, quota, pagesReviewed } of entries) {
      if (pages > 0 || pagesReviewed > 0 || absentIds.has(student.id)) {
        // للغائبة: يُصفَّر سجل اليوم إن وُجد (يصحّح الإجمالي تلقائيًا بمقدار الفرق) مع حفظ النصاب
        await upsertMemorizationDelta({
          studentId: student.id,
          date: targetDate,
          pages,
          quota,
          pagesReviewed,
          enteredById: user.id,
        });
      } else if (quota) {
        // النصاب أُدخل لكن ما أُدخل عدد أوجه لهذه الطالبة اليوم — يُحفظ النصاب بلا التأثير على
        // عدد الأوجه المحفوظة سابقًا لهذا اليوم إن وُجد
        await db.memorizationRecord.upsert({
          where: { studentId_date: { studentId: student.id, date: targetDate } },
          create: { studentId: student.id, date: targetDate, pagesMemorized: 0, quota, enteredById: user.id },
          update: { quota, enteredById: user.id },
        });
        await db.student.update({ where: { id: student.id }, data: { currentQuota: quota } });
      }
    }
  } else {
    // الأسبوع المستهدف: الحالي افتراضيًا، أو أسبوع سابق تختاره المعلمة من أزرار التنقل (لتدارك أسبوع فاتها)
    const weekOffset = parseWeekOffset(formData.get("weekOffset"));

    // إعادة تحقق مستقلة عن العميل: الأيام القابلة للتعديل = أيام انعقاد الحلقة ∩ (اليوم الحالي فما قبل)
    // ولا يتجاوز تاريخ نهاية الحلقة إن انتهت (الحلقة المنتهية مقفلة عن الإدخال بعد نهايتها)
    const editableDates = getValidHalaqaDates(halaqa.days, weekOffset)
      .filter((t) => t <= today.getTime() && (!halaqa.endDate || t <= halaqa.endDate.getTime()))
      .map((t) => new Date(t));
    if (editableDates.length === 0) {
      return { error: "لا يوجد يوم من أيام انعقاد الحلقة قابل للتعديل ضمن هذا الأسبوع" };
    }

    const entries: {
      studentId: string;
      name: string;
      date: Date;
      dateIso: string;
      pages: number;
      quota: string;
      pagesReviewed: number;
    }[] = [];
    for (const date of editableDates) {
      const dateIso = date.toISOString().slice(0, 10);
      for (const student of halaqa.students) {
        const pagesRaw = formData.get(`pages_${student.id}_${dateIso}`);
        const quotaRaw = formData.get(`quota_${student.id}_${dateIso}`);
        const pagesStr = pagesRaw ? normalizeDecimal(String(pagesRaw)).trim() : "";
        const quota = quotaRaw ? String(quotaRaw).trim() : "";

        const pagesReviewedRaw = halaqa.recitationEnabled
          ? formData.get(`pagesReviewed_${student.id}_${dateIso}`)
          : null;
        const pagesReviewedStr = pagesReviewedRaw ? normalizeDecimal(String(pagesReviewedRaw)).trim() : "";
        let pagesReviewed = 0;
        if (pagesReviewedStr) {
          const parsedReviewed = Number(pagesReviewedStr);
          if (Number.isFinite(parsedReviewed) && parsedReviewed >= 0) {
            pagesReviewed = parsedReviewed;
          } else {
            invalidCells.push(`عدد أوجه المراجعة لـ"${student.name}" ليوم ${dateIso}`);
          }
        }

        let pages = 0;
        if (pagesStr) {
          const parsedPages = Number(pagesStr);
          if (Number.isFinite(parsedPages) && parsedPages >= 0) {
            pages = parsedPages;
          } else {
            invalidCells.push(`عدد الأوجه المحفوظة لـ"${student.name}" ليوم ${dateIso}`);
          }
        }

        if (pages > 0 || pagesReviewed > 0 || quota) {
          entries.push({ studentId: student.id, name: student.name, date, dateIso, pages, quota, pagesReviewed });
        }
      }
    }

    // يُعلَّم اليوم الحالي "مُرسَل" دائمًا فقط عند تعديل الأسبوع الحالي فعليًا، حتى لا يتأثر تنبيه
    // "تم الإرسال اليوم" بتعديل أسبوع سابق لا يمس بيانات اليوم
    const touchedDates = new Set<string>(weekOffset === 0 ? [today.toISOString().slice(0, 10)] : []);
    for (const e of entries) {
      touchedDates.add(e.dateIso);
      await upsertMemorizationDelta({
        studentId: e.studentId,
        date: e.date,
        pages: e.pages,
        quota: e.quota,
        pagesReviewed: e.pagesReviewed,
        enteredById: user.id,
      });
    }

    for (const dateIso of touchedDates) {
      const date = new Date(dateIso);
      await db.attendanceLog.upsert({
        where: { halaqaId_date: { halaqaId: halaqa.id, date } },
        create: { halaqaId: halaqa.id, date, teacherPresent: true, dataSubmitted: true, submittedAt: new Date() },
        update: { dataSubmitted: true, submittedAt: new Date() },
      });
    }
  }

  await logAudit({
    actor: user,
    action: "DAILY_DATA_SUBMIT",
    targetType: "Halaqa",
    targetId: halaqa.id,
    targetLabel: halaqa.name,
    message: `سجّلت بيانات الحضور والحفظ الأسبوعية (${halaqa.students.length} طالبة)`,
  });

  revalidatePath("/students");
  revalidatePath("/");
  revalidatePath("/statistics");

  if (invalidCells.length > 0) {
    return {
      success: "تم حفظ باقي البيانات بنجاح",
      warning: `تم تجاهل القيم التالية لأنها غير صالحة، الرجاء مراجعتها وإعادة إدخالها: ${invalidCells.join("، ")}`,
    };
  }
  return { success: "تم حفظ البيانات بنجاح" };
}

const digitsNumber = (min: number) =>
  z.preprocess(
    (v) => (typeof v === "string" ? normalizeDigits(v) : v),
    z.coerce.number().min(min)
  );

// لحقول الأوجه المحفوظة/المراجعة التي تدعم الكسور العشرية (تقبل الفاصلة "," كبديل للنقطة ".")
const decimalNumber = (min: number) =>
  z.preprocess(
    (v) => (typeof v === "string" ? normalizeDecimal(v) : v),
    z.coerce.number().min(min)
  );

const studentNumbersSchema = z.object({
  memorizedPagesTotal: decimalNumber(0),
  reviewedPagesTotal: decimalNumber(0),
  currentQuota: z.string().trim().optional().or(z.literal("")),
});

/** تعديل مباشر لإجمالي الأوجه المحفوظة وعدد أوجه المراجعة والنصاب الحالي لطالبة (لتصحيح الأرقام يدويًا) */
export async function updateStudentNumbersAction(
  studentId: string,
  _prev: StudentActionState | undefined,
  formData: FormData
): Promise<StudentActionState> {
  await requireRole("ADMIN", "SUPERVISOR", "TEACHER");

  const student = await db.student.findUnique({ where: { id: studentId } });
  if (!student) return { error: "الطالبة غير موجودة" };

  const { ok, user } = await assertHalaqaAccess(student.halaqaId);
  if (!ok) return { error: "لا تملكين صلاحية تعديل بيانات هذه الطالبة" };

  const parsed = studentNumbersSchema.safeParse({
    memorizedPagesTotal: formData.get("memorizedPagesTotal"),
    reviewedPagesTotal: formData.get("reviewedPagesTotal"),
    currentQuota: formData.get("currentQuota"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  }

  await db.student.update({
    where: { id: studentId },
    data: {
      memorizedPagesTotal: parsed.data.memorizedPagesTotal,
      reviewedPagesTotal: parsed.data.reviewedPagesTotal,
      currentQuota: parsed.data.currentQuota || null,
    },
  });

  await logAudit({
    actor: user,
    action: "STUDENT_NUMBERS_UPDATE",
    targetType: "Student",
    targetId: student.id,
    targetLabel: student.name,
    message: `عدّلت إجمالي الأوجه المحفوظة إلى ${parsed.data.memorizedPagesTotal} وعدد أوجه المراجعة إلى ${parsed.data.reviewedPagesTotal} والنصاب الحالي إلى ${parsed.data.currentQuota || "—"}`,
  });

  revalidatePath("/students");
  revalidatePath("/");
  revalidatePath("/halaqat");
  return { success: "تم تحديث بيانات الطالبة" };
}

const memorizationRecordSchema = z.object({
  pagesMemorized: decimalNumber(0),
  pagesReviewed: decimalNumber(0),
  quota: z.string().trim().optional().or(z.literal("")),
});

/** تعديل مباشر لسجل تسميع يومي سابق (الأوجه المحفوظة وأوجه المراجعة والنصاب) من صفحة الأرشيف، مع تصحيح إجمالي الطالبة تلقائيًا بمقدار الفرق فقط */
export async function updateMemorizationRecordAction(
  recordId: string,
  _prev: StudentActionState | undefined,
  formData: FormData
): Promise<StudentActionState> {
  await requireRole("ADMIN", "SUPERVISOR", "TEACHER");

  const record = await db.memorizationRecord.findUnique({
    where: { id: recordId },
    include: { student: true },
  });
  if (!record) return { error: "السجل غير موجود" };

  const { ok, user } = await assertHalaqaAccess(record.student.halaqaId);
  if (!ok) return { error: "لا تملكين صلاحية تعديل هذا السجل" };

  const parsed = memorizationRecordSchema.safeParse({
    pagesMemorized: formData.get("pagesMemorized"),
    pagesReviewed: formData.get("pagesReviewed") ?? record.pagesReviewed,
    quota: formData.get("quota"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  }

  const delta = parsed.data.pagesMemorized - record.pagesMemorized;
  const deltaReviewed = parsed.data.pagesReviewed - record.pagesReviewed;

  await db.$transaction([
    db.memorizationRecord.update({
      where: { id: recordId },
      data: {
        pagesMemorized: parsed.data.pagesMemorized,
        pagesReviewed: parsed.data.pagesReviewed,
        quota: parsed.data.quota || null,
      },
    }),
    db.student.update({
      where: { id: record.studentId },
      data: {
        memorizedPagesTotal: { increment: delta },
        reviewedPagesTotal: { increment: deltaReviewed },
      },
    }),
  ]);

  await logAudit({
    actor: user,
    action: "MEMORIZATION_RECORD_UPDATE",
    targetType: "Student",
    targetId: record.student.id,
    targetLabel: record.student.name,
    message: `عدّلت سجل تسميع يوم ${record.date.toISOString().slice(0, 10)} من ${record.pagesMemorized} إلى ${parsed.data.pagesMemorized} وجهًا (النصاب: ${parsed.data.quota || "—"})`,
  });

  revalidatePath("/certificates");
  revalidatePath("/students");
  revalidatePath("/");

  return { success: "تم تحديث السجل" };
}

const examGradeSchema = z.object({
  studentId: z.string().min(1),
  quota: z.string().trim().min(1, "الرجاء تحديد النصاب"),
  grade: digitsNumber(0),
  maxGrade: digitsNumber(1).default(100),
  examDate: z.string().min(1, "الرجاء تحديد تاريخ الاختبار"),
});

export async function addExamGradeAction(
  _prev: StudentActionState | undefined,
  formData: FormData
): Promise<StudentActionState> {
  const user = await requireRole("ADMIN", "SUPERVISOR", "TEACHER");

  const parsed = examGradeSchema.safeParse({
    studentId: formData.get("studentId"),
    quota: formData.get("quota"),
    grade: formData.get("grade"),
    maxGrade: formData.get("maxGrade") || 100,
    examDate: formData.get("examDate"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  }

  const student = await db.student.findUnique({
    where: { id: parsed.data.studentId },
  });
  if (!student) return { error: "الطالبة غير موجودة" };
  const { ok } = await assertHalaqaAccess(student.halaqaId);
  if (!ok) return { error: "لا تملكين صلاحية إضافة درجة لهذه الطالبة" };

  await db.examGrade.create({
    data: {
      studentId: parsed.data.studentId,
      quota: parsed.data.quota,
      grade: parsed.data.grade,
      maxGrade: parsed.data.maxGrade,
      examDate: new Date(parsed.data.examDate),
      enteredById: user.id,
    },
  });

  await logAudit({
    actor: user,
    action: "STUDENT_GRADE_ADD",
    targetType: "Student",
    targetId: student.id,
    targetLabel: student.name,
    message: `سجّلت درجة اختبار (${parsed.data.quota}: ${parsed.data.grade}/${parsed.data.maxGrade}) للطالبة`,
  });

  revalidatePath("/students");
  revalidatePath("/statistics");
  revalidatePath("/certificates");
  return { success: "تم تسجيل الدرجة بنجاح" };
}

/** المديرة/المشرفة فقط تقدر تكشف رقم هوية/إقامة الطالبة الكامل */
export async function revealStudentNationalIdAction(
  studentId: string
): Promise<{ nationalId: string } | { error: string }> {
  await requireRole("ADMIN", "SUPERVISOR");
  const student = await db.student.findUnique({ where: { id: studentId } });
  if (!student) return { error: "الطالبة غير موجودة" };
  if (!student.nationalIdEncrypted) return { error: "لا يوجد رقم هوية مسجّل لهذه الطالبة" };
  try {
    return { nationalId: decryptNationalId(student.nationalIdEncrypted) };
  } catch {
    return { error: "تعذّر فك تشفير رقم الهوية/الإقامة" };
  }
}

/**
 * تبديل حضور/غياب طالبة ليوم واحد ضمن الأسبوع الحالي، مقيّد بأيام انعقاد الحلقة المحددة (وقد تشمل الجمعة/السبت)
 * إن حُدِّدت، وإلا فالأسبوع الدراسي الافتراضي (الأحد-الخميس). حالة "غياب بعذر" تتطلب سبب إجباري (نص غير فارغ)،
 * ويُحفظ معها؛ باقي الحالات لا تحتفظ بأي سبب (يُمسح تلقائيًا)
 */
export async function toggleStudentAttendanceAction(
  studentId: string,
  dateIso: string,
  status: StudentAttendanceStatus,
  reason?: string
) {
  if (!STUDENT_ATTENDANCE_STATUSES.includes(status)) return;

  const trimmedReason = reason?.trim() || "";
  if (status === "ABSENT_EXCUSED" && !trimmedReason) return; // السبب إجباري لحالة الغياب بعذر

  const student = await db.student.findUnique({
    where: { id: studentId },
    include: { halaqa: true },
  });
  if (!student) return;

  const { ok, user } = await assertHalaqaAccess(student.halaqaId);
  if (!ok) return;

  // يُسمح بتحضير أي يوم سابق (لا يُحصر بالأسبوع الحالي) بشرط أن يطابق أحد أيام انعقاد الحلقة ولا يتجاوز اليوم الحالي
  const date = new Date(dateIso);
  const scheduledDays = student.halaqa.days.length > 0 ? new Set(student.halaqa.days) : new Set(DEFAULT_HALAQA_DAYS);
  if (Number.isNaN(date.getTime())) return;
  if (!scheduledDays.has(HALAQA_DAYS[date.getUTCDay()])) return; // منع التلاعب بتواريخ خارج أيام انعقاد الحلقة
  if (date.getTime() > riyadhToday().getTime()) return; // منع تحضير يوم مستقبلي لم يحن بعد
  if (student.halaqa.endDate && date.getTime() > student.halaqa.endDate.getTime()) return; // الحلقة منتهية

  const attendanceLog = await db.attendanceLog.upsert({
    where: { halaqaId_date: { halaqaId: student.halaqaId, date } },
    create: {
      halaqaId: student.halaqaId,
      date,
      teacherPresent: true,
      dataSubmitted: true,
      submittedAt: new Date(),
    },
    update: { dataSubmitted: true, submittedAt: new Date() },
  });

  const existing = await db.studentAttendance.findUnique({
    where: {
      attendanceLogId_studentId: {
        attendanceLogId: attendanceLog.id,
        studentId,
      },
    },
  });

  // إعادة الضغط على نفس الحالة تُلغي التحضير (مسح) — إلا لحالة "غياب بعذر" لأن الضغط عليها
  // مجددًا يعني تعديل نص السبب، لا إلغاء التحضير
  const shouldClear = existing?.status === status && status !== "ABSENT_EXCUSED";
  const newReason = status === "ABSENT_EXCUSED" ? trimmedReason : null;

  if (shouldClear) {
    await db.studentAttendance.delete({ where: { id: existing!.id } });
  } else {
    await db.studentAttendance.upsert({
      where: {
        attendanceLogId_studentId: {
          attendanceLogId: attendanceLog.id,
          studentId,
        },
      },
      create: { attendanceLogId: attendanceLog.id, studentId, status, reason: newReason },
      // التميّز والتأخر والتعويض صفات للحاضرة فقط، فتُمسح عند تحويلها لغياب
      update: { status, reason: newReason, ...(status !== "PRESENT" ? { distinguished: false, late: false, makeup: false } : {}) },
    });
  }

  await logAudit({
    actor: user,
    action: "STUDENT_ATTENDANCE_TOGGLE",
    targetType: "Student",
    targetId: student.id,
    targetLabel: student.name,
    message: shouldClear
      ? `أزالت تحضير الطالبة ليوم ${dateIso}`
      : `سجّلت (${STUDENT_ATTENDANCE_LABELS[status]}${newReason ? `: ${newReason}` : ""}) للطالبة ليوم ${dateIso}`,
  });

  revalidatePath("/students");
  revalidatePath("/");
  revalidatePath("/honor-board");
}

/** تبديل حالة "سرد" الطالبة لأسبوع معيّن (خانة أسبوعية واحدة، منفصلة عن خانة "عدد أوجه المراجعة" اليومية).
 *  weekOffset بالأسابيع نسبةً للأسبوع الحالي (0 = الحالي) لتعديل سرد أسبوع سابق */
export async function toggleStudentRecitationAction(studentId: string, recited: boolean, weekOffset = 0) {
  const student = await db.student.findUnique({
    where: { id: studentId },
    include: { halaqa: true },
  });
  if (!student) return;

  const { ok, user } = await assertHalaqaAccess(student.halaqaId);
  if (!ok) return;
  if (!student.halaqa.recitationEnabled) return;
  if (!Number.isFinite(weekOffset) || weekOffset > 0) return; // منع سرد أسبوع مستقبلي

  const weekStart = riyadhWeekStart(Math.max(-260, Math.trunc(weekOffset)));
  const weekEnd = new Date(weekStart);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
  if (student.halaqa.endDate && weekStart.getTime() > student.halaqa.endDate.getTime()) return; // الحلقة منتهية

  const existing = await db.weeklyRecitation.findUnique({
    where: { studentId_weekStart: { studentId, weekStart } },
  });

  let pagesRecorded = 0;
  if (recited) {
    const agg = await db.memorizationRecord.aggregate({
      _sum: { pagesMemorized: true },
      where: { studentId, date: { gte: weekStart, lt: weekEnd } },
    });
    pagesRecorded = agg._sum.pagesMemorized ?? 0;
  }
  const pagesDelta = pagesRecorded - (existing?.pagesRecorded ?? 0);

  await db.weeklyRecitation.upsert({
    where: { studentId_weekStart: { studentId, weekStart } },
    create: { studentId, weekStart, recited, pagesRecorded, recordedById: user.id },
    update: { recited, pagesRecorded, recordedById: user.id },
  });

  if (pagesDelta !== 0) {
    await db.student.update({
      where: { id: studentId },
      data: { reviewedPagesTotal: { increment: pagesDelta } },
    });
  }

  await logAudit({
    actor: user,
    action: "STUDENT_RECITATION_TOGGLE",
    targetType: "Student",
    targetId: student.id,
    targetLabel: student.name,
    message: `${recited ? "سجّلت" : "ألغت"} سرد الطالبة لأسبوع ${weekStart.toISOString().slice(0, 10)}`,
  });

  revalidatePath("/students");
  revalidatePath("/");
  revalidatePath("/statistics");
  revalidatePath("/supervisor-dashboard");
}

export type ImportAttendanceResult = {
  successCount: number;
  absentCount: number;
  failures: { row: number; message: string }[];
  error?: string;
};

/**
 * استيراد حضور يوم واحد لكل طالبات الحلقة من ملف Excel (مثل استبانات مايكروسوفت فورمز): تُطابَق أسماء الملف مع طالبات
 * الحلقة في المتصفح مسبقًا (مطابقة تلقائية + مراجعة يدوية)، فيصل هذا الإجراء بقائمة معرّفات الطالبات المطابَقة (الحاضرات) جاهزة.
 * كل طالبة نشطة في الحلقة لم تُطابَق ضمن الملف تُسجَّل تلقائيًا "غياب بدون عذر" لنفس اليوم.
 */
export async function importAttendanceExcelAction(
  _prev: ImportAttendanceResult | undefined,
  formData: FormData
): Promise<ImportAttendanceResult> {
  const resolved = await resolveOperatorHalaqa(formData);
  if ("error" in resolved) return { successCount: 0, absentCount: 0, failures: [], error: resolved.error };
  const { user, halaqa } = resolved;

  // بخلاف شبكة التحضير اليومية، استيراد الحضور من Excel يسمح باختيار أي أسبوع سابق (لا يُحصر بالأسبوع الحالي)،
  // فيُتحقق فقط من أن التاريخ من أيام انعقاد الحلقة ولا يتجاوز اليوم الحالي
  const dateIso = String(formData.get("dateIso") ?? "");
  const date = new Date(dateIso);
  const today = riyadhToday();
  const scheduledDays = halaqa.days.length > 0 ? new Set(halaqa.days) : new Set(DEFAULT_HALAQA_DAYS);
  const isValidDate =
    !Number.isNaN(date.getTime()) &&
    date.getTime() <= today.getTime() &&
    scheduledDays.has(HALAQA_DAYS[date.getUTCDay()]);
  if (!dateIso || !isValidDate) {
    return {
      successCount: 0,
      absentCount: 0,
      failures: [],
      error: "الرجاء اختيار تاريخ صحيح من أيام انعقاد الحلقة ولا يتجاوز اليوم الحالي",
    };
  }

  let presentStudentIds: string[];
  try {
    const parsed = JSON.parse(String(formData.get("presentStudentIds") ?? "[]"));
    if (!Array.isArray(parsed)) throw new Error();
    presentStudentIds = parsed.filter((v): v is string => typeof v === "string");
  } catch {
    return { successCount: 0, absentCount: 0, failures: [], error: "بيانات المطابقة غير صحيحة" };
  }

  const rosterIds = new Set(halaqa.students.map((s) => s.id));
  const presentIds = [...new Set(presentStudentIds.filter((id) => rosterIds.has(id)))];
  if (presentIds.length === 0) {
    return {
      successCount: 0,
      absentCount: 0,
      failures: [],
      error: "لم تتم مطابقة أي طالبة من الملف، تأكدي من المطابقة ثم أعيدي المحاولة",
    };
  }

  const presentSet = new Set(presentIds);
  const absentIds = halaqa.students.filter((s) => !presentSet.has(s.id)).map((s) => s.id);

  const attendanceLog = await db.attendanceLog.upsert({
    where: { halaqaId_date: { halaqaId: halaqa.id, date } },
    create: { halaqaId: halaqa.id, date, teacherPresent: true, dataSubmitted: true, submittedAt: new Date() },
    update: { dataSubmitted: true, submittedAt: new Date() },
  });

  const results: { studentId: string; status: StudentAttendanceStatus }[] = [
    ...presentIds.map((studentId) => ({ studentId, status: "PRESENT" as const })),
    ...absentIds.map((studentId) => ({ studentId, status: "ABSENT_UNEXCUSED" as const })),
  ];

  await Promise.all(
    results.map((r) =>
      db.studentAttendance.upsert({
        where: { attendanceLogId_studentId: { attendanceLogId: attendanceLog.id, studentId: r.studentId } },
        create: { attendanceLogId: attendanceLog.id, studentId: r.studentId, status: r.status },
        update: { status: r.status },
      })
    )
  );

  await logAudit({
    actor: user,
    action: "STUDENT_ATTENDANCE_IMPORT",
    targetType: "Halaqa",
    targetId: halaqa.id,
    targetLabel: halaqa.name,
    message: `استوردت حضور ${presentIds.length} طالبة من ملف Excel ليوم ${dateIso} (${absentIds.length} غياب بدون عذر تلقائيًا)`,
  });

  revalidatePath("/students");
  revalidatePath("/");
  revalidatePath("/honor-board");

  return { successCount: presentIds.length, absentCount: absentIds.length, failures: [] };
}



/** يتحقق أن التاريخ يوم انعقاد صالح للحلقة: ليس مستقبليًا، ولا بعد نهايتها، ومن أيام انعقادها */
function isValidMeetingDate(halaqa: { days: string[]; endDate: Date | null }, date: Date) {
  if (Number.isNaN(date.getTime())) return false;
  const scheduledDays = halaqa.days.length > 0 ? new Set(halaqa.days) : new Set<string>(DEFAULT_HALAQA_DAYS);
  if (!scheduledDays.has(HALAQA_DAYS[date.getUTCDay()])) return false;
  if (date.getTime() > riyadhToday().getTime()) return false;
  if (halaqa.endDate && date.getTime() > halaqa.endDate.getTime()) return false;
  return true;
}

const ATTENDANCE_DETAIL_LABELS = { distinguished: "متميزة", late: "متأخرة", makeup: "حضور تعويضي" } as const;
export type AttendanceDetailField = keyof typeof ATTENDANCE_DETAIL_LABELS;

/** تبديل صفة إضافية لحضور الطالبة في يوم معيّن (متميزة / متأخرة / تعويض). تُسجَّل الطالبة حاضرةً تلقائيًا إن لم تُحضَّر بعد */
export async function setStudentAttendanceDetailAction(
  studentId: string,
  dateIso: string,
  field: AttendanceDetailField,
  value: boolean
) {
  if (!(field in ATTENDANCE_DETAIL_LABELS)) return;
  const student = await db.student.findUnique({ where: { id: studentId }, include: { halaqa: true } });
  if (!student) return;
  const { ok, user } = await assertHalaqaAccess(student.halaqaId);
  if (!ok) return;

  const date = new Date(dateIso);
  if (!isValidMeetingDate(student.halaqa, date)) return;

  const log = await db.attendanceLog.upsert({
    where: { halaqaId_date: { halaqaId: student.halaqaId, date } },
    create: { halaqaId: student.halaqaId, date, teacherPresent: true, dataSubmitted: true, submittedAt: new Date() },
    update: { dataSubmitted: true, submittedAt: new Date() },
  });
  if (log.cancelled) return; // لا تُسجَّل تفاصيل حضور ليوم "لا توجد حلقة"

  await db.studentAttendance.upsert({
    where: { attendanceLogId_studentId: { attendanceLogId: log.id, studentId } },
    create: { attendanceLogId: log.id, studentId, status: "PRESENT", [field]: value },
    update: { status: "PRESENT", reason: null, [field]: value },
  });

  await logAudit({
    actor: user,
    action: "STUDENT_ATTENDANCE_TOGGLE",
    targetType: "Student",
    targetId: student.id,
    targetLabel: student.name,
    message: `${value ? "سجّلت" : "ألغت"} (${ATTENDANCE_DETAIL_LABELS[field]}) للطالبة ليوم ${dateIso}`,
  });

  revalidatePath("/students");
}

export type HalaqaDayStatus = "HELD" | "TEACHER_ABSENT" | "CANCELLED";

/** حفظ تفاصيل يوم الحلقة: حالة اليوم (انعقدت / اعتذار المعلمة / لا توجد حلقة)، والمعلمة البديلة، والملاحظات، وسؤال للإشراف */
export async function saveHalaqaDayAction(
  _prev: StudentActionState | undefined,
  formData: FormData
): Promise<StudentActionState> {
  const user = await requireUser();
  const halaqaId = String(formData.get("halaqaId") ?? "");
  const dateIso = String(formData.get("date") ?? "");
  if (!halaqaId || !dateIso) return { error: "بيانات اليوم ناقصة" };

  const { ok, halaqa } = await assertHalaqaAccess(halaqaId);
  if (!ok || !halaqa) return { error: "لا تملكين صلاحية الوصول لهذه الحلقة" };

  const date = new Date(dateIso);
  if (!isValidMeetingDate(halaqa, date)) return { error: "الرجاء اختيار يوم من أيام انعقاد الحلقة ولا يتجاوز اليوم الحالي" };

  const statusRaw = String(formData.get("dayStatus") ?? "HELD");
  const dayStatus: HalaqaDayStatus = statusRaw === "TEACHER_ABSENT" || statusRaw === "CANCELLED" ? statusRaw : "HELD";
  const clean = (key: string, max: number) => {
    const v = String(formData.get(key) ?? "").trim().slice(0, max);
    return v || null;
  };
  const substituteName = dayStatus === "CANCELLED" ? null : clean("substituteName", 100);
  const notes = clean("notes", 1000);
  const question = clean("question", 1000);

  const data = {
    teacherPresent: dayStatus !== "TEACHER_ABSENT",
    cancelled: dayStatus === "CANCELLED",
    substituteName,
    notes,
    question,
  };
  await db.attendanceLog.upsert({
    where: { halaqaId_date: { halaqaId, date } },
    create: { halaqaId, date, ...data },
    update: data,
  });

  await logAudit({
    actor: user,
    action: "HALAQA_DAY_DETAILS",
    targetType: "Halaqa",
    targetId: halaqaId,
    targetLabel: halaqa.name,
    message: `حدّثت تفاصيل يوم ${dateIso}${dayStatus === "CANCELLED" ? " (لا توجد حلقة)" : dayStatus === "TEACHER_ABSENT" ? " (اعتذار المعلمة)" : ""}`,
  });

  revalidatePath("/students");
  revalidatePath("/supervisor-dashboard");
  return { success: "تم حفظ تفاصيل اليوم" };
}
