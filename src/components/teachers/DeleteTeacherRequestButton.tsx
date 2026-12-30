"use client";

import { useState, useTransition } from "react";
import { deleteTeacherRequestAction } from "@/app/actions/teachers";

/** حذف طلب تسجيل (منتظر أو مرفوض) نهائيًا، فتقدر صاحبته تسجّل من جديد بنفس رقم الهوية */
export function DeleteTeacherRequestButton({
  userId,
  name,
  variant = "link",
}: {
  userId: string;
  name: string;
  variant?: "solid" | "link";
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (!confirm(`حذف طلب "${name}" نهائيًا؟ تنحذف بياناتها، وتقدر تسجّل من جديد بنفس رقم الهوية.`)) return;
          setError(null);
          startTransition(async () => {
            const result = await deleteTeacherRequestAction(userId);
            if (result.error) setError(result.error);
          });
        }}
        className={
          variant === "solid"
            ? "rounded-lg border border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 text-xs font-medium px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50"
            : "text-xs text-red-600 dark:text-red-400 hover:underline disabled:opacity-50"
        }
      >
        {pending ? "..." : "حذف"}
      </button>
      {error && <span className="text-xs text-red-600 dark:text-red-400">{error}</span>}
    </>
  );
}
