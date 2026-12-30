import Link from "next/link";

const TABS = [
  { href: "/honor-board", label: "لوحة الشرف" },
  { href: "/certificates", label: "الأرشيف والشهادات" },
  { href: "/achievements", label: "سجل الإنجازات" },
] as const;

/** تبويبات صفحات "التكريم والإنجازات" الثلاث، المجموعة تحت عنصر واحد في القائمة الجانبية */
export function RecognitionTabs({ current }: { current: (typeof TABS)[number]["href"] }) {
  return (
    <div className="inline-flex max-w-full overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1 print:hidden">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className={`shrink-0 rounded-lg px-4 py-1.5 text-sm font-medium transition ${
            t.href === current ? "bg-brand text-white" : "text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
