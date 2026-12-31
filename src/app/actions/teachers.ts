"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/session";
import { decryptNationalId, hashPassword } from "@/lib/crypto";
import { logAudit } from "@/lib/audit";
import { passwordSchema, nameSchema, optionalQuranJourneySchema, requiredProfileFields } from "@/lib/validation";
import { normalizeDigits } from "@/lib/numbers";
import { interviewSummary } from "@/lib/interviewInvite";
import { fileToAvatarDataUrl } from "@/lib/avatar";
import { computeAttendanceDays } from "@/lib/volunteerHours";

export type TeacherActionState = { error?: string; success?: string };

/** تتحقق أن الفاعلة (مشرفة) تملك صلاحية إدارة هذه المعلمة: إما معلمة بلا حلقة بعد (مجموعة الطلبات المشتركة
 *  قبل التعيين)، أو معلمة معيّنة لحلقة ضمن مسار المشرفة نفسه. ترفض أي تلاعب بمعلمة معيّنة لمسار آخر */
async function requireTeacherInScope(actor: { role: string; supervisedTrackId: string | null }, userId: string) {
  const teacher = await db.user.findUnique({
    where: { id: userId },
    include: { teacherHalaqa: { select: { trackId: true } } },
  });
  if (!teacher || teacher.role !== "TEACHER") return null;
  if (actor.role === "SUPERVISOR" && teacher.teacherHalaqa && teacher.teacherHalaqa.trackId !== actor.supervisedTrackId) {
    return null;
  }
  return teacher;
}

export async function approveTeacherAction(userId: string) {
  const actor = await requireRole("ADMIN", "SUPERVISOR");
  const target = await requireTeacherInScope(actor, userId);
  if (!target) return;
  const teacher = await db.user.update({
    where: { id: userId },
    data: { status: "ACTIVE" },
  });
  await logAudit({
    actor,
    action: "TEACHER_APPROVE",
    targetType: "User",
    targetId: teacher.id,
    targetLabel: teacher.name,
    message: "وافقت على طلب تسجيل المعلمة",
  });
  revalidatePath("/teachers");
}

export async function rejectTeacherAction(userId: string) {
  const actor = await requireRole("ADMIN", "SUPERVISOR");
  const target = await requireTeacherInScope(actor, userId);
  if (!target) return;
  const teacher = await db.user.update({
    where: { id: userId },
    data: { status: "REJECTED" },
  });
  await logAudit({
    actor,
    action: "TEACHER_REJECT",
    targetType: "User",
    targetId: teacher.id,
    targetLabel: teacher.name,
    message: "رفضت طلب تسجيل المعلمة",
  });
  revalidatePath("/teachers");
}

/**
 * حذف طلب تسجيل نهائيًا (بخلاف الرفض الذي يُبقي الحساب فيمنع التسجيل بنفس رقم الهوية).
 * للطلبات المنتظرة والمرفوضة فقط، ولا يُحذف حساب له حلقة أو سجل حضور/إجازات.
 */
export async function deleteTeacherRequestAction(userId: string): Promise<{ error?: string }> {
  const actor = await requireRole("ADMIN", "SUPERVISOR");
  const target = await requireTeacherInScope(actor, userId);
  if (!target) return { error: "الطلب غير موجود" };

  // الشروط داخل أمر الحذف نفسه، حتى لا يُحذف حساب وافقت عليه مشرفة أخرى في نفس اللحظة
  const { count } = await db.user.deleteMany({
    where: {
      id: userId,
      role: "TEACHER",
      status: { in: ["PENDING", "REJECTED"] },
      teacherHalaqa: null,
      staffAttendance: { none: {} },
      leaveRequests: { none: {} },
    },
  });
  if (count === 0) return { error: "لا يمكن الحذف: الحساب مفعّل أو له سجلات سابقة" };

  await logAudit({
    actor,
    action: "TEACHER_REQUEST_DELETE",
    targetType: "User",
    targetId: target.id,
    targetLabel: target.name,
    message: "حذفت طلب تسجيل المعلمة نهائيًا (يمكنها التسجيل من جديد)",
  });
  revalidatePath("/teachers");
  return {};
}

/** تسجّل أن رسالة دعوة المقابلة جُهّزت لمتقدمة منتظرة (الإرسال نفسه من واتساب المرسِلة، فلا يمكن للموقع تأكيده) */
export async function logInterviewInviteAction(userId: string, dateIso: string, time: string) {
  const actor = await requireRole("ADMIN", "SUPERVISOR");
  const parsed = z
    .object({ dateIso: z.iso.date(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) })
    .safeParse({ dateIso, time });
  if (!parsed.success) return;
  const target = await requireTeacherInScope(actor, userId);
  if (!target || target.status !== "PENDING") return;
  await logAudit({
    actor,
    action: "TEACHER_INTERVIEW_INVITE",
    targetType: "User",
    targetId: target.id,
    targetLabel: target.name,
    message: `جُهّزت دعوة المقابلة: ${interviewSummary(parsed.data.dateIso, parsed.data.time)}`,
  });
  revalidatePath("/teachers");
}

export async function unrejectTeacherAction(userId: string) {
  const actor = await requireRole("ADMIN", "SUPERVISOR");
  const target = await requireTeacherInScope(actor, userId);
  if (!target) return;
  const teacher = await db.user.update({
    where: { id: userId },
    data: { status: "ACTIVE" },
  });
  await logAudit({
    actor,
    action: "TEACHER_UNREJECT",
    targetType: "User",
    targetId: teacher.id,
    targetLabel: teacher.name,
    message: "ألغت رفض طلب تسجيل المعلمة ووافقت عليها",
  });
  revalidatePath("/teachers");
}

export async function suspendTeacherAction(userId: string) {
  const actor = await requireRole("ADMIN", "SUPERVISOR");
  const target = await requireTeacherInScope(actor, userId);
  if (!target) return;
  const teacher = await db.user.update({
    where: { id: userId },
    data: { status: "SUSPENDED" },
  });
  await logAudit({
    actor,
    action: "TEACHER_SUSPEND",
    targetType: "User",
    targetId: teacher.id,
    targetLabel: teacher.name,
    message: "أوقفت حساب المعلمة",
  });
  revalidatePath("/teachers");
}

export async function reactivateTeacherAction(userId: string) {
  const actor = await requireRole("ADMIN", "SUPERVISOR");
  const target = await requireTeacherInScope(actor, userId);
  if (!target) return;
  const teacher = await db.user.update({
    where: { id: userId },
    data: { status: "ACTIVE" },
  });
  await logAudit({
    actor,
    action: "TEACHER_REACTIVATE",
    targetType: "User",
    targetId: teacher.id,
    targetLabel: teacher.name,
    message: "أعادت تفعيل حساب المعلمة",
  });
  revalidatePath("/teachers");
}

/** المديرة فقط تقدر تكشف رقم الهوية/الإقامة الكامل - يُستخدم عند الحاجة فقط (مثل التوثيق) */
export async function revealNationalIdAction(
  userId: string
): Promise<{ nationalId: string } | { error: string }> {
  await requireRole("ADMIN");
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) return { error: "المستخدم غير موجود" };
  try {
    return { nationalId: decryptNationalId(user.nationalIdEncrypted) };
  } catch {
    return { error: "تعذّر فك تشفير رقم الهوية/الإقامة" };
  }
}

const volunteerTotalHoursSchema = z.preprocess(
  (v) => (typeof v === "string" ? normalizeDigits(v) : v),
  z.coerce.number().int("الرجاء إدخال رقم صحيح").min(0, "لا يمكن أن يكون العدد أقل من صفر")
);

/**
 * تعدّل إجمالي الساعات التطوعية الظاهر لمعلمة مباشرة (زيادة أو نقصان) - متاح للمشرفة على مسارها وللمديرة على الجميع.
 * العميل يرسل الإجمالي المطلوب نفسه (وليس قيمة تعديل منفصلة)، وهنا نحسب فرق `volunteerHoursAdjustment` الداخلي
 * اللازم (بناءً على عدد أيام الحضور المحسوبة تلقائيًا وقت الحفظ) ليصبح الإجمالي الفعلي مساويًا تمامًا لما طلبته المديرة
 */
export async function adjustTeacherVolunteerHoursAction(
  userId: string,
  _prev: TeacherActionState | undefined,
  formData: FormData
): Promise<TeacherActionState> {
  const actor = await requireRole("ADMIN", "SUPERVISOR");

  const teacher = await db.user.findUnique({
    where: { id: userId },
    include: { teacherHalaqa: { select: { id: true, trackId: true } } },
  });
  if (!teacher || teacher.role !== "TEACHER") return { error: "المعلمة غير موجودة" };

  if (actor.role === "SUPERVISOR" && teacher.teacherHalaqa?.trackId !== actor.supervisedTrackId) {
    return { error: "لا تملكين صلاحية تعديل بيانات هذه المعلمة" };
  }

  const parsed = volunteerTotalHoursSchema.safeParse(formData.get("totalHours"));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  }

  const attendanceDays = teacher.teacherHalaqa
    ? await computeAttendanceDays(teacher.id, teacher.teacherHalaqa.id)
    : 0;
  const newAdjustment = parsed.data - attendanceDays;

  await db.user.update({
    where: { id: userId },
    data: { volunteerHoursAdjustment: newAdjustment },
  });

  await logAudit({
    actor,
    action: "TEACHER_VOLUNTEER_HOURS_ADJUST",
    targetType: "User",
    targetId: teacher.id,
    targetLabel: teacher.name,
    message: `عدّلت إجمالي الساعات التطوعية للمعلمة إلى ${parsed.data} ساعة`,
  });

  revalidatePath("/teachers");
  revalidatePath("/");
  return { success: "تم تحديث الساعات التطوعية" };
}

/** المديرة فقط تقدر تغيّر رمز مرور معلمة مباشرة (دون حاجة لكلمة المرور الحالية) */
export async function adminResetTeacherPasswordAction(
  userId: string,
  _prev: TeacherActionState | undefined,
  formData: FormData
): Promise<TeacherActionState> {
  const actor = await requireRole("ADMIN");

  const teacher = await db.user.findUnique({ where: { id: userId } });
  if (!teacher || teacher.role !== "TEACHER") return { error: "المعلمة غير موجودة" };

  const parsed = passwordSchema.safeParse(formData.get("newPassword"));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "كلمة المرور غير صحيحة" };
  }

  await db.user.update({
    where: { id: userId },
    data: { passwordHash: await hashPassword(parsed.data) },
  });

  await logAudit({
    actor,
    action: "TEACHER_PASSWORD_RESET",
    targetType: "User",
    targetId: teacher.id,
    targetLabel: teacher.name,
    message: "غيّرت رمز مرور المعلمة",
  });

  revalidatePath("/teachers");
  return { success: "تم تغيير رمز المرور بنجاح" };
}

const adminUpdateProfileSchema = z.object({
  name: nameSchema,
  phone: z.string().trim().optional().or(z.literal("")),
  ...requiredProfileFields,
  quranJourney: optionalQuranJourneySchema,
});

/** المديرة فقط تقدر تعدّل البيانات الشخصية للمعلمة (الاسم، الجوال، والبيانات الإضافية) دون حاجة لصلاحيات المطورة */
export async function adminUpdateTeacherProfileAction(
  userId: string,
  _prev: TeacherActionState | undefined,
  formData: FormData
): Promise<TeacherActionState> {
  const actor = await requireRole("ADMIN");

  const teacher = await db.user.findUnique({ where: { id: userId } });
  if (!teacher || teacher.role !== "TEACHER") return { error: "المعلمة غير موجودة" };

  const parsed = adminUpdateProfileSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone"),
    nationality: formData.get("nationality"),
    age: formData.get("age"),
    educationLevel: formData.get("educationLevel"),
    residence: formData.get("residence"),
    memorizedAmount: formData.get("memorizedAmount"),
    experience: formData.get("experience"),
    quranJourney: formData.get("quranJourney") ?? undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "بيانات غير صحيحة" };
  }

  const { dataUrl: avatarUrl, error: avatarError } = await fileToAvatarDataUrl(
    formData.get("avatar")
  );
  if (avatarError) return { error: avatarError };

  const { name, phone, nationality, age, educationLevel, residence, memorizedAmount, experience, quranJourney } =
    parsed.data;

  await db.user.update({
    where: { id: userId },
    data: {
      name,
      phone: phone || null,
      nationality,
      age,
      educationLevel,
      residence,
      memorizedAmount,
      experience,
      ...(quranJourney !== undefined ? { quranJourney: quranJourney || null } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
    },
  });

  await logAudit({
    actor,
    action: "TEACHER_PROFILE_UPDATE_BY_ADMIN",
    targetType: "User",
    targetId: teacher.id,
    targetLabel: name,
    message: `عدّلت المديرة البيانات الشخصية للمعلمة "${teacher.name}"`,
  });

  revalidatePath("/teachers");
  return { success: "تم حفظ التعديلات بنجاح" };
}
