"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { normalizeArabicName } from "@/lib/arabicName";
import { normalizeDigits } from "@/lib/numbers";

const QueryContext = createContext<string[]>([]);

/** توحيد الكتابة (همزات، تاء مربوطة، تشكيل، أرقام) حتى تُطابق "اسراء" "إسراء" */
const normalize = (value: string) => normalizeArabicName(normalizeDigits(value)).toLowerCase();

/** كل كلمات البحث موجودة في النص بأي ترتيب، فيمكن البحث بالاسم الأول والأخير فقط */
const matches = (text: string, words: string[]) => {
  const target = normalize(text);
  return words.every((w) => target.includes(w));
};

/** خانة البحث في صفحة المعلمات، وتصفّي كل القوائم داخلها. searchTexts: نصوص كل المعلمات لعرض عدد النتائج */
export function TeacherSearch({ searchTexts, children }: { searchTexts: string[]; children: ReactNode }) {
  const [query, setQuery] = useState("");
  const words = normalize(query).split(" ").filter(Boolean);
  const count = words.length > 0 ? searchTexts.filter((t) => matches(t, words)).length : null;

  return (
    <QueryContext value={words}>
      <div className="space-y-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ابحثي باسم المعلمة أو الجوال أو الحلقة"
          aria-label="البحث في المعلمات"
          className="w-full max-w-md rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm"
        />
        <p role="status" className="text-xs text-slate-500 dark:text-slate-400">
          {count === null ? "" : count === 0 ? "ما فيه معلمة تطابق البحث" : `عدد النتائج: ${count}`}
        </p>
      </div>
      {children}
    </QueryContext>
  );
}

/** صف معلمة: يُخفى (ولا يُزال، حتى لا تضيع نافذة مفتوحة أو تعديل) إن لم يطابق البحث */
export function TeacherSearchRow({ text, className = "", children }: { text: string; className?: string; children: ReactNode }) {
  const words = useContext(QueryContext);
  return <tr className={matches(text, words) ? className : "hidden"}>{children}</tr>;
}

/** قائمة كاملة: تختفي أثناء البحث إن لم يكن فيها أي نتيجة */
export function TeacherSearchSection({ texts, children }: { texts: string[]; children: ReactNode }) {
  const words = useContext(QueryContext);
  const visible = words.length === 0 || texts.some((t) => matches(t, words));
  return <div className={visible ? "" : "hidden"}>{children}</div>;
}

/** مجلد مطوي (الموقوفات/المرفوضات): يُفتح تلقائيًا أثناء البحث، ثم يرجع لحالته بعد مسحه */
export function TeacherSearchFolder({ className, children }: { className: string; children: ReactNode }) {
  const searching = useContext(QueryContext).length > 0;
  const [open, setOpen] = useState(false);
  return (
    <details
      open={searching || open}
      onToggle={(e) => {
        if (!searching) setOpen(e.currentTarget.open);
      }}
      className={className}
    >
      {children}
    </details>
  );
}
