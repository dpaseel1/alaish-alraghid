import { redirect } from "next/navigation";

/** دُمجت صفحة التقارير في لوحة الإحصاءات؛ يبقى الرابط القديم يعمل بنفس التصفية */
export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const qs = new URLSearchParams();
  for (const [key, v] of Object.entries(await searchParams)) if (typeof v === "string") qs.set(key, v);
  redirect(`/statistics${qs.size ? `?${qs}` : ""}`);
}
