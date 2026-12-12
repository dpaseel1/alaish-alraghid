import { db } from "@/lib/db";

/**
 * يُستدعى يوميًا من Vercel Cron (راجع vercel.json) لتنفيذ استعلام بسيط على قاعدة البيانات،
 * حتى لا يوقف Supabase المشروع المجاني تلقائيًا بعد أسبوع بلا نشاط (وهو ما عطّل الموقع سابقًا).
 *
 * إن ضُبط متغير البيئة CRON_SECRET في Vercel، يرسل Vercel Cron تلقائيًا الترويسة
 * `Authorization: Bearer <CRON_SECRET>` ويُرفض أي طلب بدونها. بدونه يبقى المسار مفتوحًا،
 * وهو آمن لأنه لا يكشف أي بيانات (SELECT 1 فقط).
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false }, { status: 401 });
  }

  const start = Date.now();
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({ ok: true, ms: Date.now() - start });
  } catch {
    // 503 يُظهر الفشل في سجلات Cron بلوحة Vercel، دون تسريب تفاصيل الاتصال
    return Response.json({ ok: false, error: "database unreachable" }, { status: 503 });
  }
}
