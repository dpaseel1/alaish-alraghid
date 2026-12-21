"use client";

import { useActionState, useOptimistic, useState, useTransition } from "react";
import {
  submitWeeklyDataAction,
  toggleStudentAttendanceAction,
  toggleStudentRecitationAction,
  setStudentAttendanceDetailAction,
  type AttendanceDetailField,
  type StudentActionState,
} from "@/app/actions/students";
import { CheckIcon, XIcon } from "@/components/icons";
import { normalizeDecimal } from "@/lib/numbers";
import type { StudentAttendanceStatus } from "@/generated/prisma/client";

type Student = {
  id: string;
  name: string;
  memorizedPagesTotal: number;
};

type WeekDay = {
  iso: string;
  label: string;
};

type AttendanceRecord = {
  status: StudentAttendanceStatus;
  reason: string | null;
  distinguished?: boolean;
  late?: boolean;
  makeup?: boolean;
};

const DETAIL_CHIPS: { field: AttendanceDetailField; label: string; on: string }[] = [
  { field: "distinguished", label: "متميزة", on: "bg-emerald-700 text-white" },
  { field: "late", label: "تأخر", on: "bg-orange-500 text-white" },
  { field: "makeup", label: "تعويض", on: "bg-teal-600 text-white" },
];

const initialState: StudentActionState = {};

const IS_ABSENT = (status: StudentAttendanceStatus | undefined) =>
  status === "ABSENT_EXCUSED" || status === "ABSENT_UNEXCUSED";

function seedMatrix(
  students: Student[],
  weekDays: WeekDay[],
  values?: Record<string, Record<string, number | string>>
): Record<string, Record<string, string>> {
  const result: Record<string, Record<string, string>> = {};
  for (const s of students) {
    result[s.id] = {};
    for (const day of weekDays) {
      const v = values?.[s.id]?.[day.iso];
      result[s.id][day.iso] = v === undefined || v === null || v === "" ? "" : String(v);
    }
  }
  return result;
}

export function DailyDataForm({
  halaqaId,
  students,
  weekDays,
  todayIso,
  weekAttendance,
  weekRecitation,
  recitationEnabled,
  uniformQuota,
  alreadySubmitted,
  weekPages,
  weekQuota,
  weekPagesReviewed,
  weekOffset = 0,
}: {
  halaqaId?: string;
  students: Student[];
  weekDays: WeekDay[];
  todayIso: string;
  weekAttendance: Record<string, Record<string, AttendanceRecord>>;
  weekRecitation?: Record<string, boolean>;
  recitationEnabled?: boolean;
  uniformQuota?: boolean;
  alreadySubmitted: boolean;
  weekPages?: Record<string, Record<string, number>>;
  weekQuota?: Record<string, Record<string, string>>;
  weekPagesReviewed?: Record<string, Record<string, number>>;
  /** الأسبوع المعروض نسبةً للأسبوع الحالي (0 = الحالي، -1 = الأسبوع الماضي، ...) */
  weekOffset?: number;
}) {
  const [state, formAction, pending] = useActionState(
    submitWeeklyDataAction,
    initialState
  );

  const isLocked = (dateIso: string) => dateIso > todayIso;

  // يوم الإدخال الافتراضي: اليوم الحقيقي عند عرض الأسبوع الحالي، أو آخر يوم انعقاد ضمن الأسبوع المعروض لو كان سابقًا
  const defaultEntryIso = weekOffset === 0 ? todayIso : weekDays[weekDays.length - 1]?.iso ?? todayIso;

  // وضع النصاب الموحّد: خانة إدخال واحدة لتاريخ محدد (اليوم افتراضيًا، أو تاريخ سابق تختاره المعلمة) تُطبَّق على كل الطالبات
  const [entryDate, setEntryDate] = useState(defaultEntryIso);
  const [uniformQuotaValue, setUniformQuotaValue] = useState(
    Object.values(weekQuota ?? {})
      .map((byDate) => byDate[defaultEntryIso])
      .find((v) => v !== undefined) ?? ""
  );
  const uniformQuotaNumber = Number(normalizeDecimal(uniformQuotaValue));
  const uniformQuotaValid = uniformQuotaValue.trim() !== "" && Number.isFinite(uniformQuotaNumber);

  // الجدول الأسبوعي الموحّد (غير النصاب الموحّد): خانات controlled لتمكين أداة التعبئة السريعة
  const [pagesState, setPagesState] = useState(() => seedMatrix(students, weekDays, weekPages));
  const [quotaState, setQuotaState] = useState(() => seedMatrix(students, weekDays, weekQuota));
  const [reviewedState, setReviewedState] = useState(() => seedMatrix(students, weekDays, weekPagesReviewed));
  const [bulkFillValue, setBulkFillValue] = useState("");

  const setCell = (
    setter: React.Dispatch<React.SetStateAction<Record<string, Record<string, string>>>>,
    studentId: string,
    dateIso: string,
    value: string
  ) => {
    setter((prev) => ({ ...prev, [studentId]: { ...prev[studentId], [dateIso]: value } }));
  };

  const applyBulkFillToToday = () => {
    const normalized = normalizeDecimal(bulkFillValue).trim();
    setPagesState((prev) => {
      const next = { ...prev };
      for (const s of students) next[s.id] = { ...next[s.id], [defaultEntryIso]: normalized };
      return next;
    });
  };

  return (
    <div className="space-y-6">
      {students.length > 0 && weekDays.length === 0 && (
        <p className="text-sm text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 rounded-lg px-4 py-3">
          {weekOffset === 0
            ? "لم يحن بعد يوم انعقاد الحلقة هذا الأسبوع، لذا تظهر شبكة التحضير بعد حلول موعد الدرس لا قبله."
            : "لا يوجد يوم من أيام انعقاد الحلقة ضمن هذا الأسبوع، لذا لا تظهر شبكة تحضير له."}
        </p>
      )}

      {uniformQuota ? (
        <>
          {students.length > 0 && weekDays.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-right">
                    <th className="px-4 py-2 font-medium">الطالبة</th>
                    <th className="px-4 py-2 font-medium">الحضور الأسبوعي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {students.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-2 font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap">
                        {s.name}
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {weekDays.map((day) => {
                            const current = weekAttendance[s.id]?.[day.iso];
                            const locked = isLocked(day.iso);
                            return (
                              <AttendanceDayCell
                                key={day.iso}
                                studentId={s.id}
                                day={day}
                                current={current}
                                locked={locked}
                              />
                            );
                          })}
                          {recitationEnabled && (
                            <RecitationCell studentId={s.id} recited={weekRecitation?.[s.id] ?? null} weekOffset={weekOffset} />
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {students.length > 0 && weekDays.length > 0 && recitationEnabled && (
            <RecitationHint />
          )}

          <form action={formAction} className="space-y-4">
            {halaqaId && <input type="hidden" name="halaqaId" value={halaqaId} />}
            <FormMessages alreadySubmitted={alreadySubmitted} state={state} />

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">تاريخ الإدخال</label>
              <input
                type="date"
                dir="ltr"
                name="entryDate"
                value={entryDate}
                max={todayIso}
                onChange={(e) => setEntryDate(e.target.value)}
                className="w-48 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
              />
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                اليوم افتراضيًا، ويمكن اختيار تاريخ سابق لتدارك يوم انعقاد فاتك تسجيله
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                عدد الأوجه المضافة لكل الطالبات بتاريخ الإدخال أعلاه
              </label>
              <input
                dir="ltr"
                name="quota"
                value={uniformQuotaValue}
                onChange={(e) => setUniformQuotaValue(e.target.value)}
                className="w-48 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm"
                placeholder="اختياري"
              />
              <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
                يُضاف هذا الرقم تلقائيًا فوق رصيد كل طالبة المحفوظ سابقًا (لا يُستبدل به)
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-right">
                    <th className="px-4 py-2 font-medium">الطالبة</th>
                    <th className="px-4 py-2 font-medium">عدد الأوجه</th>
                    <th className="px-4 py-2 font-medium">المتوقع بعد الإدخال</th>
                    {recitationEnabled && <th className="px-4 py-2 font-medium">عدد أوجه المراجعة</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                  {students.length === 0 && (
                    <tr>
                      <td
                        colSpan={3 + (recitationEnabled ? 1 : 0)}
                        className="px-4 py-6 text-center text-slate-400 dark:text-slate-500"
                      >
                        لا توجد طالبات في حلقتك بعد
                      </td>
                    </tr>
                  )}
                  {students.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-2 font-medium text-slate-800 dark:text-slate-100">{s.name}</td>
                      <td className="px-4 py-2 text-slate-500 dark:text-slate-400">{s.memorizedPagesTotal}</td>
                      <td className="px-4 py-2 font-medium text-brand">
                        {uniformQuotaValid ? s.memorizedPagesTotal + uniformQuotaNumber : "—"}
                      </td>
                      {recitationEnabled && (
                        <td className="px-4 py-2">
                          <input
                            key={entryDate}
                            dir="ltr"
                            name={`pagesReviewed_${s.id}`}
                            defaultValue={weekPagesReviewed?.[s.id]?.[entryDate] ?? ""}
                            className="w-24 rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1.5 text-sm"
                            placeholder="0"
                          />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <SaveButton show={students.length > 0} pending={pending} />
          </form>
        </>
      ) : (
        <>
          {students.length > 0 && weekDays.length > 0 && (
            <div className="flex items-end gap-2 flex-wrap">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  تعبئة سريعة لأوجه {weekOffset === 0 ? "اليوم" : "آخر يوم بالأسبوع المعروض"} لكل الطالبات
                </label>
                <input
                  dir="ltr"
                  value={bulkFillValue}
                  onChange={(e) => setBulkFillValue(e.target.value)}
                  className="w-32 rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1.5 text-sm"
                  placeholder="مثلاً 2"
                />
              </div>
              <button
                type="button"
                onClick={applyBulkFillToToday}
                className="rounded-lg border border-brand text-brand text-sm font-medium px-3 py-1.5 hover:bg-brand/5 transition"
              >
                تطبيق على الكل
              </button>
              <p className="text-xs text-slate-400 dark:text-slate-500 basis-full">
                تُطبَّق فقط على عمود {weekOffset === 0 ? "اليوم الحالي" : "آخر يوم ضمن الأسبوع المعروض"}، وتبقى خانة كل طالبة قابلة للتعديل الفردي قبل الحفظ
              </p>
            </div>
          )}

          <form action={formAction} className="space-y-4">
            {halaqaId && <input type="hidden" name="halaqaId" value={halaqaId} />}
            <input type="hidden" name="weekOffset" value={weekOffset} />
            <FormMessages alreadySubmitted={alreadySubmitted} state={state} />

            {students.length > 0 && weekDays.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-900 text-slate-500 dark:text-slate-400 text-right">
                      <th className="px-4 py-2 font-medium sticky right-0 bg-slate-50 dark:bg-slate-900 z-10 whitespace-nowrap">
                        الطالبة
                      </th>
                      <th className="px-3 py-2 font-medium text-center whitespace-nowrap">عدد الأوجه</th>
                      {weekDays.map((day) => (
                        <th key={day.iso} className="px-2 py-2 font-medium text-center min-w-[130px]">
                          {day.label}
                        </th>
                      ))}
                      {recitationEnabled && (
                        <th className="px-3 py-2 font-medium text-center whitespace-nowrap">السرد</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-700">
                    {students.map((s) => (
                      <tr key={s.id}>
                        <td className="px-4 py-2 font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap sticky right-0 bg-white dark:bg-slate-800 z-10">
                          {s.name}
                        </td>
                        <td className="px-3 py-2 text-center text-slate-500 dark:text-slate-400">
                          {s.memorizedPagesTotal}
                        </td>
                        {weekDays.map((day) => {
                          const record = weekAttendance[s.id]?.[day.iso];
                          const locked = isLocked(day.iso);
                          const inputsDisabled = locked || IS_ABSENT(record?.status);
                          return (
                            <td key={day.iso} className={`px-2 py-2 align-top ${locked ? "opacity-40" : ""}`}>
                              <div className="flex flex-col items-center gap-1.5">
                                <AttendanceDayCell studentId={s.id} day={day} current={record} locked={locked} />
                                <input
                                  dir="ltr"
                                  name={`pages_${s.id}_${day.iso}`}
                                  value={pagesState[s.id]?.[day.iso] ?? ""}
                                  onChange={(e) => setCell(setPagesState, s.id, day.iso, e.target.value)}
                                  disabled={inputsDisabled}
                                  className="w-20 rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1 text-xs disabled:opacity-50 disabled:cursor-not-allowed"
                                  placeholder="أوجه"
                                  title="عدد الأوجه المحفوظة"
                                />
                                <input
                                  type="text"
                                  name={`quota_${s.id}_${day.iso}`}
                                  value={quotaState[s.id]?.[day.iso] ?? ""}
                                  onChange={(e) => setCell(setQuotaState, s.id, day.iso, e.target.value)}
                                  disabled={inputsDisabled}
                                  className="w-20 rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1 text-xs disabled:opacity-50 disabled:cursor-not-allowed"
                                  placeholder="النصاب"
                                  title="النصاب"
                                />
                                {recitationEnabled && (
                                  <input
                                    dir="ltr"
                                    name={`pagesReviewed_${s.id}_${day.iso}`}
                                    value={reviewedState[s.id]?.[day.iso] ?? ""}
                                    onChange={(e) => setCell(setReviewedState, s.id, day.iso, e.target.value)}
                                    disabled={inputsDisabled}
                                    className="w-20 rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1 text-xs disabled:opacity-50 disabled:cursor-not-allowed"
                                    placeholder="مراجعة"
                                    title="عدد أوجه المراجعة"
                                  />
                                )}
                              </div>
                            </td>
                          );
                        })}
                        {recitationEnabled && (
                          <td className="px-3 py-2 text-center">
                            <RecitationCell studentId={s.id} recited={weekRecitation?.[s.id] ?? null} weekOffset={weekOffset} />
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {students.length > 0 && weekDays.length > 0 && recitationEnabled && <RecitationHint />}

            <SaveButton show={students.length > 0} pending={pending} />
          </form>
        </>
      )}
    </div>
  );
}

function FormMessages({
  alreadySubmitted,
  state,
}: {
  alreadySubmitted: boolean;
  state: StudentActionState;
}) {
  return (
    <>
      {alreadySubmitted && !state?.success && (
        <div className="rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/50 text-blue-700 dark:text-blue-400 text-sm px-4 py-3">
          تم تسجيل بيانات هذا الأسبوع مسبقًا، يمكنك تعديلها وإعادة الحفظ.
        </div>
      )}
      {state?.success && (
        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 text-emerald-800 text-sm px-4 py-3">
          {state.success}
        </div>
      )}
      {state?.warning && (
        <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 text-amber-800 dark:text-amber-400 text-sm px-4 py-3">
          {state.warning}
        </div>
      )}
      {state?.error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400 text-sm px-4 py-3">
          {state.error}
        </div>
      )}
    </>
  );
}

function SaveButton({ show, pending }: { show: boolean; pending: boolean }) {
  if (!show) return null;
  return (
    <button
      type="submit"
      disabled={pending}
      className="rounded-lg bg-brand text-white font-medium px-6 py-2.5 hover:bg-brand-dark transition disabled:opacity-60"
    >
      {pending ? "جاري الحفظ..." : "حفظ"}
    </button>
  );
}

function RecitationHint() {
  return (
    <p className="text-xs text-slate-400 dark:text-slate-500">
      خانة <span className="text-violet-600 dark:text-violet-400 font-bold">السرد</span> أسبوعية ومستقلة عن
      &quot;عدد أوجه المراجعة&quot; اليومية، وتُحتسب بمجموع الأوجه المحفوظة خلال الأسبوع
    </p>
  );
}

function AttendanceDayCell({
  studentId,
  day,
  current,
  locked,
}: {
  studentId: string;
  day: WeekDay;
  current: AttendanceRecord | undefined;
  locked: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [showReasonInput, setShowReasonInput] = useState(false);
  const [reasonDraft, setReasonDraft] = useState(current?.reason ?? "");

  const setStatus = (status: StudentAttendanceStatus, reason?: string) =>
    startTransition(() => {
      toggleStudentAttendanceAction(studentId, day.iso, status, reason);
    });

  const openReasonInput = () => {
    setReasonDraft(current?.reason ?? "");
    setShowReasonInput(true);
  };

  const confirmExcused = () => {
    const trimmed = reasonDraft.trim();
    if (!trimmed) return;
    setStatus("ABSENT_EXCUSED", trimmed);
    setShowReasonInput(false);
  };

  return (
    <div className="flex flex-col items-center gap-1">
      <span className="text-[10px] text-slate-400 dark:text-slate-500">{day.label}</span>
      <div className="flex flex-col items-center gap-1">
        <div className="flex items-center rounded-lg overflow-hidden border border-slate-200 dark:border-slate-600">
          <button
            type="button"
            title="حضور"
            disabled={locked || pending}
            onClick={() => {
              setShowReasonInput(false);
              setStatus("PRESENT");
            }}
            className={
              current?.status === "PRESENT"
                ? "flex h-7 w-7 items-center justify-center bg-emerald-600 text-white disabled:cursor-not-allowed"
                : "flex h-7 w-7 items-center justify-center bg-white dark:bg-slate-800 text-slate-300 dark:text-slate-600 hover:enabled:bg-emerald-50 dark:hover:enabled:bg-emerald-950/30 hover:enabled:text-emerald-600 disabled:cursor-not-allowed"
            }
          >
            <CheckIcon className="h-4 w-4" />
          </button>
          <button
            type="button"
            title="غياب"
            disabled={locked || pending}
            onClick={() => {
              setShowReasonInput(false);
              setStatus("ABSENT_UNEXCUSED");
            }}
            className={
              IS_ABSENT(current?.status)
                ? "flex h-7 w-7 items-center justify-center bg-red-600 text-white disabled:cursor-not-allowed"
                : "flex h-7 w-7 items-center justify-center bg-white dark:bg-slate-800 text-slate-300 dark:text-slate-600 hover:enabled:bg-red-50 dark:hover:enabled:bg-red-950/30 hover:enabled:text-red-600 disabled:cursor-not-allowed"
            }
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>
        {current?.status === "PRESENT" && !locked && (
          <div className="flex items-center gap-0.5">
            {DETAIL_CHIPS.map((c) => {
              const active = !!current[c.field];
              return (
                <button
                  key={c.field}
                  type="button"
                  disabled={pending}
                  title={active ? `إلغاء: ${c.label}` : c.label}
                  onClick={() =>
                    startTransition(() => {
                      setStudentAttendanceDetailAction(studentId, day.iso, c.field, !active);
                    })
                  }
                  className={`rounded px-1 py-0.5 text-[9px] font-medium border border-slate-200 dark:border-slate-600 ${
                    active ? c.on : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:bg-slate-50"
                  }`}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        )}
        {IS_ABSENT(current?.status) && !locked && (
          <>
            {showReasonInput ? (
              <div className="flex flex-col items-center gap-1 w-28">
                <input
                  type="text"
                  value={reasonDraft}
                  onChange={(e) => setReasonDraft(e.target.value)}
                  placeholder="سبب الغياب (إجباري)"
                  autoFocus
                  className="w-full rounded-md border border-amber-300 dark:border-amber-700 px-1.5 py-1 text-[10px] bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                />
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={pending || !reasonDraft.trim()}
                    onClick={confirmExcused}
                    className="rounded bg-amber-600 text-white text-[10px] font-medium px-2 py-0.5 disabled:opacity-50"
                  >
                    حفظ
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowReasonInput(false)}
                    className="text-[10px] text-slate-500 dark:text-slate-400 hover:underline"
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center rounded-md overflow-hidden border border-slate-200 dark:border-slate-600 text-[10px]">
                  <button
                    type="button"
                    title="غياب بعذر"
                    disabled={pending}
                    onClick={openReasonInput}
                    className={`px-1.5 py-0.5 font-medium ${
                      current?.status === "ABSENT_EXCUSED"
                        ? "bg-amber-600 text-white"
                        : "bg-white dark:bg-slate-800 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                    }`}
                  >
                    بعذر
                  </button>
                  <button
                    type="button"
                    title="غياب بدون عذر"
                    disabled={pending}
                    onClick={() => setStatus("ABSENT_UNEXCUSED")}
                    className={`px-1.5 py-0.5 font-medium ${
                      current?.status === "ABSENT_UNEXCUSED"
                        ? "bg-red-600 text-white"
                        : "bg-white dark:bg-slate-800 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                    }`}
                  >
                    بدون
                  </button>
                </div>
                {current?.status === "ABSENT_EXCUSED" && current.reason && (
                  <button
                    type="button"
                    onClick={openReasonInput}
                    title={`سبب الغياب: ${current.reason} (اضغطي للتعديل)`}
                    className="max-w-[90px] truncate text-[9px] text-amber-700 dark:text-amber-400 underline decoration-dotted"
                  >
                    {current.reason}
                  </button>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function RecitationCell({
  studentId,
  recited,
  weekOffset = 0,
}: {
  studentId: string;
  /** null = لم يُسجَّل السرد بعد (كان يظهر سابقًا كأنه "لم تسرد"، فلا يتغير شيء ظاهريًا عند الضغط على ✗) */
  recited: boolean | null;
  weekOffset?: number;
}) {
  const [pending, startTransition] = useTransition();
  // تحديث فوري للزر قبل رجوع السيرفر، ويرجع لقيمة السيرفر إن اختلفت بعد التحديث
  const [optimistic, setOptimistic] = useOptimistic(recited, (_old, next: boolean) => next);
  const setRecited = (value: boolean) =>
    startTransition(async () => {
      setOptimistic(value);
      await toggleStudentRecitationAction(studentId, value, weekOffset);
    });

  return (
    <div className="flex flex-col items-center gap-1">
      <span className="text-[10px] text-violet-600 dark:text-violet-400 font-medium">السرد</span>
      <div className={`flex items-center rounded-lg overflow-hidden border border-slate-200 dark:border-slate-600 ${pending ? "opacity-70" : ""}`}>
        <button
          type="button"
          title="سردت"
          aria-pressed={optimistic === true}
          disabled={pending}
          onClick={() => setRecited(true)}
          className={
            optimistic === true
              ? "flex h-7 w-7 items-center justify-center bg-violet-600 text-white"
              : "flex h-7 w-7 items-center justify-center bg-white dark:bg-slate-800 text-slate-300 dark:text-slate-600 hover:bg-violet-50 dark:hover:bg-violet-950/30 hover:text-violet-600"
          }
        >
          <CheckIcon className="h-4 w-4" />
        </button>
        <button
          type="button"
          title="لم تسرد"
          aria-pressed={optimistic === false}
          disabled={pending}
          onClick={() => setRecited(false)}
          className={
            optimistic === false
              ? "flex h-7 w-7 items-center justify-center bg-red-500 text-white"
              : "flex h-7 w-7 items-center justify-center bg-white dark:bg-slate-800 text-slate-300 dark:text-slate-600 hover:bg-red-50 dark:hover:bg-red-950/30 hover:text-red-500"
          }
        >
          <XIcon className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
