"use client";

import { useState, type ReactNode } from "react";

/** يطوي الأدوات قليلة الاستخدام (إضافة طالبة، الاستيراد، الدرجات) حتى يبقى تسجيل اليوم وقائمة الطالبات أمام المعلمة.
 *  يُفتح تلقائيًا للحلقة الخالية من الطالبات، ولا يُغلق من نفسه بعد إضافة أول طالبة */
export function StudentToolsPanel({ defaultOpen, children }: { defaultOpen: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="space-y-4">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-3 rounded-2xl border border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-5 py-3.5 text-right hover:border-brand transition"
      >
        <span>
          <span className="font-semibold text-slate-700 dark:text-slate-200">أدوات إضافية</span>
          <span className="block text-xs text-slate-400 dark:text-slate-500 mt-0.5">
            إضافة طالبة، استيراد من Excel، درجات الاختبارات
          </span>
        </span>
        <span aria-hidden className={`text-slate-400 transition-transform ${open ? "rotate-180" : ""}`}>
          ▾
        </span>
      </button>
      {/* تبقى محمّلة عند الطي حتى لا يضيع ما كُتب في النماذج */}
      <div className={open ? "space-y-6" : "hidden"}>{children}</div>
    </div>
  );
}
