"use client";

import { useActionState } from "react";
import type { HalaqaActionState } from "@/app/actions/halaqat";
import { HALAQA_CATEGORIES, HALAQA_CATEGORY_LABELS } from "@/lib/halaqaCategory";
import { HALAQA_DAYS, HALAQA_DAY_LABELS } from "@/lib/halaqaDays";
import { HALAQA_KINDS, HALAQA_KIND_LABELS, HALAQA_KIND_HINTS } from "@/lib/halaqaKind";
import type { HalaqaCategory, HalaqaKind } from "@/generated/prisma/client";

type Option = { id: string; name: string };

export function HalaqaForm({
  action,
  teachers,
  tracks,
  isAdmin,
  initial,
}: {
  action: (
    prev: HalaqaActionState | undefined,
    formData: FormData
  ) => Promise<HalaqaActionState>;
  teachers: Option[];
  tracks: Option[];
  isAdmin: boolean;
  initial?: {
    name: string;
    time: string;
    category?: HalaqaCategory | null;
    kind?: HalaqaKind;
    teacherId: string | null;
    supervisorName?: string | null;
    trackId?: string | null;
    days?: string[];
    recitationEnabled?: boolean;
    uniformQuota?: boolean;
    endDate?: string | null;
    quota?: string | null;
    maxStudents?: number | null;
  };
}) {
  const [state, formAction, pending] = useActionState(action, undefined);

  return (
    <form action={formAction} className="space-y-4 max-w-lg">
      {state?.error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400 text-sm px-4 py-3">
          {state.error}
        </div>
      )}

      <div>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
          اسم الحلقة
        </label>
        <input
          name="name"
          required
          defaultValue={initial?.name}
          className="w-full rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand"
          placeholder="مثال: حلقة النور"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
          وقت الحلقة
        </label>
        <input
          name="time"
          required
          defaultValue={initial?.time}
          className="w-full rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand"
          placeholder="مثال: بعد صلاة العصر"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
          أيام الحلقة
        </label>
        <div className="flex flex-wrap gap-3">
          {HALAQA_DAYS.map((d) => (
            <label
              key={d}
              className="flex items-center gap-1.5 text-sm text-slate-700 dark:text-slate-200 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 cursor-pointer"
            >
              <input
                type="checkbox"
                name="days"
                value={d}
                defaultChecked={initial?.days?.includes(d)}
              />
              {HALAQA_DAY_LABELS[d]}
            </label>
          ))}
        </div>
        <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
          اختاري يومًا واحدًا أو أكثر (إن لم تختاري شيئًا تُعتبر الحلقة من الأحد إلى الخميس)
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
            نصاب الحلقة (اختياري)
          </label>
          <input
            name="quota"
            defaultValue={initial?.quota ?? ""}
            maxLength={200}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand"
            placeholder="مثال: تفسير جزء عمّ"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
            عدد الطالبات (الحد الأقصى، اختياري)
          </label>
          <input
            type="number"
            name="maxStudents"
            min={1}
            max={1000}
            dir="ltr"
            defaultValue={initial?.maxStudents ?? ""}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand"
            placeholder="مثال: 50"
          />
        </div>
        <p className="sm:col-span-2 text-xs text-slate-400 dark:text-slate-500 -mt-2">
          عند تحديد عدد الطالبات، لا يمكن إضافة أو نقل طالبات للحلقة بعد اكتماله
        </p>
      </div>

      <div>
        <label className="flex items-center gap-1.5 text-sm text-slate-700 dark:text-slate-200 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 cursor-pointer w-fit">
          <input
            type="checkbox"
            name="recitationEnabled"
            defaultChecked={initial?.recitationEnabled}
          />
          تفعيل خانة المراجعة
        </label>
        <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
          عند التفعيل، تظهر للمعلمة خانة يومية لتسجيل عدد أوجه المراجعة لكل طالبة، بجانب خانة الأوجه المحفوظة
        </p>
      </div>

      <div>
        <label className="flex items-center gap-1.5 text-sm text-slate-700 dark:text-slate-200 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 cursor-pointer w-fit">
          <input
            type="checkbox"
            name="uniformQuota"
            defaultChecked={initial?.uniformQuota}
          />
          نصاب موحّد لكل الطالبات
        </label>
        <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
          عند التفعيل، يُدخل نصاب واحد فقط في بيانات اليوم ويُطبَّق تلقائيًا على كل طالبات الحلقة، بدل نصاب مستقل لكل طالبة
        </p>
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
          تاريخ نهاية الحلقة (اختياري)
        </label>
        <input
          type="date"
          name="endDate"
          dir="ltr"
          defaultValue={initial?.endDate ?? ""}
          className="w-full rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand"
        />
        <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
          عند تحديده، تُستثنى من استحقاق الشهادات كل طالبة لم تحضر ولو يومًا واحدًا طوال الحلقة
        </p>
      </div>

      <fieldset>
        <legend className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
          نوع الحلقة
        </legend>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {HALAQA_KINDS.map((k) => (
            <label
              key={k}
              className="flex items-start gap-2 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2.5 cursor-pointer has-[:checked]:border-brand has-[:checked]:bg-brand/5"
            >
              <input type="radio" name="kind" value={k} required defaultChecked={initial?.kind === k} className="mt-1" />
              <span>
                <span className="block text-sm font-medium text-slate-800 dark:text-slate-100">{HALAQA_KIND_LABELS[k]}</span>
                <span className="block text-xs text-slate-500 dark:text-slate-400">{HALAQA_KIND_HINTS[k]}</span>
              </span>
            </label>
          ))}
        </div>
        <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">
          يحدد في أي ملف إحصائيات تظهر الحلقة: لكل نوع إحصائياته وملف تصديره المستقل
        </p>
      </fieldset>

      <div>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
          تصنيف الحلقة
        </label>
        <select
          name="category"
          required
          defaultValue={initial?.category ?? ""}
          className="w-full rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2.5 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand"
        >
          <option value="" disabled>
            اختاري تصنيف الحلقة
          </option>
          {HALAQA_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {HALAQA_CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
          المعلمة المسؤولة
        </label>
        <select
          name="teacherId"
          defaultValue={initial?.teacherId ?? ""}
          className="w-full rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand"
        >
          <option value="">بدون تعيين حاليًا</option>
          {teachers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>

      {isAdmin ? (
        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
            المسار
          </label>
          <select
            name="trackId"
            defaultValue={initial?.trackId ?? ""}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2.5 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand"
          >
            <option value="">بدون مسار حاليًا</option>
            {tracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
            المسار
          </label>
          <p className="text-sm text-slate-500 dark:text-slate-400 px-4 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-900">
            سيُنشأ ضمن مسارك الحالي
          </p>
        </div>
      )}

      <div>
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
          مشرفة الحلقة
        </label>
        <input
          name="supervisorName"
          defaultValue={initial?.supervisorName ?? ""}
          className="w-full rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-brand focus:border-brand"
          placeholder="اسم مشرفة الحلقة (اختياري)"
        />
      </div>

      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-brand text-white font-medium px-6 py-2.5 hover:bg-brand-dark transition disabled:opacity-60"
      >
        {pending ? "جاري الحفظ..." : "حفظ"}
      </button>
    </form>
  );
}
