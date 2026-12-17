"use client";

import { useActionState, useState } from "react";
import { saveHalaqaDayAction, type HalaqaDayStatus, type StudentActionState } from "@/app/actions/students";

export type HalaqaDayDetails = {
  status: HalaqaDayStatus;
  substituteName: string | null;
  notes: string | null;
  question: string | null;
};

const STATUS_LABELS: Record<HalaqaDayStatus, string> = {
  HELD: "انعقدت الحلقة",
  TEACHER_ABSENT: "اعتذار المعلمة",
  CANCELLED: "لا توجد حلقة",
};

/** تفاصيل أيام الأسبوع المعروض: حالة اليوم، والمعلمة البديلة، والملاحظات، وسؤال للإشراف (تظهر في تقرير لوحة الإشراف) */
export function HalaqaDayDetailsPanel({
  halaqaId,
  weekDays,
  details,
}: {
  halaqaId: string;
  weekDays: { iso: string; label: string }[];
  details: Record<string, HalaqaDayDetails>;
}) {
  const [openIso, setOpenIso] = useState<string | null>(null);

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">تفاصيل أيام الحلقة</h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          حالة كل يوم، والمعلمة البديلة، والملاحظات والأسئلة للإشراف. تظهر في تقرير لوحة الإشراف
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {weekDays.map((day) => {
          const d = details[day.iso];
          const badge =
            d?.status === "CANCELLED"
              ? "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
              : d?.status === "TEACHER_ABSENT"
                ? "bg-indigo-100 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                : "bg-white text-slate-700 dark:bg-slate-800 dark:text-slate-200";
          const hasExtra = !!(d?.notes || d?.question || d?.substituteName);
          return (
            <button
              key={day.iso}
              type="button"
              onClick={() => setOpenIso(openIso === day.iso ? null : day.iso)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${badge} ${
                openIso === day.iso ? "border-brand ring-1 ring-brand" : "border-slate-300 dark:border-slate-600"
              }`}
            >
              {day.label}
              {d && d.status !== "HELD" && <span className="mr-1">· {STATUS_LABELS[d.status]}</span>}
              {hasExtra && <span className="mr-1 text-brand">●</span>}
            </button>
          );
        })}
      </div>
      {openIso && (
        <DayForm
          key={openIso}
          halaqaId={halaqaId}
          dateIso={openIso}
          label={weekDays.find((d) => d.iso === openIso)?.label ?? openIso}
          initial={details[openIso]}
        />
      )}
    </div>
  );
}

function DayForm({
  halaqaId,
  dateIso,
  label,
  initial,
}: {
  halaqaId: string;
  dateIso: string;
  label: string;
  initial?: HalaqaDayDetails;
}) {
  const [state, formAction, pending] = useActionState<StudentActionState | undefined, FormData>(saveHalaqaDayAction, undefined);
  const [status, setStatus] = useState<HalaqaDayStatus>(initial?.status ?? "HELD");
  const inputCls =
    "w-full rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm bg-white dark:bg-slate-800";

  return (
    <form action={formAction} className="space-y-3 rounded-lg bg-slate-50 dark:bg-slate-900 p-3">
      <input type="hidden" name="halaqaId" value={halaqaId} />
      <input type="hidden" name="date" value={dateIso} />
      <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
        {label} <span dir="ltr">{dateIso}</span>
      </p>

      <div className="flex flex-wrap gap-2">
        {(Object.keys(STATUS_LABELS) as HalaqaDayStatus[]).map((s) => (
          <label
            key={s}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-xs cursor-pointer has-[:checked]:border-brand has-[:checked]:bg-brand/5"
          >
            <input type="radio" name="dayStatus" value={s} checked={status === s} onChange={() => setStatus(s)} />
            {STATUS_LABELS[s]}
          </label>
        ))}
      </div>

      {status !== "CANCELLED" && (
        <div>
          <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">المعلمة البديلة (إن وُجدت)</label>
          <input name="substituteName" maxLength={100} defaultValue={initial?.substituteName ?? ""} className={inputCls} />
        </div>
      )}
      <div>
        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">ملاحظات</label>
        <textarea name="notes" rows={2} maxLength={1000} defaultValue={initial?.notes ?? ""} className={inputCls} />
      </div>
      <div>
        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">سؤال أو استفسار للإشراف</label>
        <textarea name="question" rows={2} maxLength={1000} defaultValue={initial?.question ?? ""} className={inputCls} />
      </div>

      {state?.error && <p className="text-xs text-red-600 dark:text-red-400">{state.error}</p>}
      {state?.success && <p className="text-xs text-emerald-700 dark:text-emerald-400">{state.success}</p>}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-brand text-white text-sm font-medium px-5 py-2 hover:bg-brand-dark transition disabled:opacity-60"
      >
        {pending ? "جاري الحفظ..." : "حفظ تفاصيل اليوم"}
      </button>
    </form>
  );
}
