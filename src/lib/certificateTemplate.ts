import "server-only";
import { unstable_cache } from "next/cache";
import { db } from "@/lib/db";
import type { CertificateLayout } from "@/lib/certificateRender";

/**
 * القالب النشط لخلفية الشهادة. مخزَّن مؤقتًا لأن backgroundUrl صورة كاملة
 * (قد تتجاوز الميجابايت) وبدون تخزين مؤقت تُنقل كاملة من القاعدة مع كل زيارة لصفحة الشهادات.
 */
export const getActiveCertificateTemplate = unstable_cache(
  async (): Promise<{
    backgroundUrl: string;
    layout: CertificateLayout;
  } | null> => {
    const template = await db.certificateTemplate.findFirst({ where: { isActive: true } });
    if (!template) return null;
    return { backgroundUrl: template.backgroundUrl, layout: template.layout as unknown as CertificateLayout };
  },
  ["active-certificate-template"],
  { tags: ["certificate-template"], revalidate: 3600 }
);
