"use client";

import { useTransition } from "react";
import { endHalaqaAction, reopenHalaqaAction } from "@/app/actions/halaqat";

const BUTTON_CLASS =
  "rounded-lg border px-4 py-2.5 text-sm font-medium transition disabled:opacity-50";

/** زر "إنهاء الحلقة" (أو "إعادة فتح الحلقة" إن كانت منتهية) في صفحة تفاصيل الحلقة */
export function EndHalaqaButton({
  halaqaId,
  name,
  isEnded,
}: {
  halaqaId: string;
  name: string;
  isEnded: boolean;
}) {
  const [pending, startTransition] = useTransition();

  if (isEnded) {
    return (
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!confirm(`هل تودين إعادة فتح حلقة "${name}"؟ سيُمسح تاريخ نهايتها وتعود متاحة لإدخال البيانات.`)) return;
          startTransition(async () => {
            const result = await reopenHalaqaAction(halaqaId);
            if (result?.error) alert(result.error);
          });
        }}
        className={`${BUTTON_CLASS} border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-800`}
      >
        {pending ? "..." : "إعادة فتح الحلقة"}
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (
          !confirm(
            `هل أنتِ متأكدة من إنهاء حلقة "${name}" اليوم؟\nستُقفل الحلقة عن إدخال أي بيانات بعد اليوم، ويظهر لك التقرير الختامي بنسب الحضور. يمكنك إعادة فتحها لاحقًا.`
          )
        )
          return;
        startTransition(async () => {
          const result = await endHalaqaAction(halaqaId);
          if (result?.error) alert(result.error);
        });
      }}
      className={`${BUTTON_CLASS} border-amber-300 dark:border-amber-900/60 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30`}
    >
      {pending ? "..." : "إنهاء الحلقة"}
    </button>
  );
}
