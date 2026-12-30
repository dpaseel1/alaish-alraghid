"use client";

import dynamic from "next/dynamic";

/** المحرر يقرأ التصميم المحفوظ من المتصفح ويرسم على canvas، فلا معنى لرسمه في الخادم */
export const PosterEditorLoader = dynamic(() => import("./PosterEditor").then((m) => m.PosterEditor), {
  ssr: false,
  loading: () => <p className="text-sm text-slate-500 dark:text-slate-400">جاري تجهيز المنشور...</p>,
});
