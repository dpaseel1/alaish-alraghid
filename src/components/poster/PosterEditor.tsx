"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  DEFAULT_POSTER_DESIGN,
  drawPoster,
  posterValuesFrom,
  type PosterDesign,
  type PosterNumbers,
  type PosterValues,
} from "@/lib/monthlyPoster";

const STORAGE_KEY = "monthly-poster-design";
const EXPORT_SCALE = 2;

function readDesign(): PosterDesign {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<PosterDesign>;
    return { ...DEFAULT_POSTER_DESIGN, ...saved };
  } catch {
    return DEFAULT_POSTER_DESIGN;
  }
}

function saveDesign(design: PosterDesign) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(design));
  } catch {
    // المساحة ممتلئة (شعار كبير) أو التخزين معطّل: يبقى التعديل في هذه الجلسة فقط
  }
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

const inputClass =
  "w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm";

function Group({ title, open = false, children }: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-sm">
      <summary className="cursor-pointer select-none px-5 py-3.5 font-semibold text-slate-800 dark:text-slate-100">{title}</summary>
      <div className="px-5 pb-5 space-y-3">{children}</div>
    </details>
  );
}

function Field({ label, value, onChange, ltr }: { label: string; value: string; onChange: (v: string) => void; ltr?: boolean }) {
  return (
    <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
      <span>{label}</span>
      <input data-keep-digits dir={ltr ? "ltr" : "rtl"} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass} />
    </label>
  );
}

export function PosterEditor({
  numbers,
  siteLogo,
  fileName,
}: {
  numbers: PosterNumbers;
  siteLogo: string;
  fileName: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [design, setDesignState] = useState(readDesign);
  const [values, setValues] = useState<PosterValues>(() => posterValuesFrom(numbers));
  const [assets, setAssets] = useState<{ family: string; logo: HTMLImageElement | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const logoSrc = design.logo ?? siteLogo;
  useEffect(() => {
    let cancelled = false;
    const css = getComputedStyle(document.body);
    const site = css.getPropertyValue("--font-plex-arabic").trim() || "sans-serif";
    const fallback = `${site}, sans-serif`;
    const family = `"Poster Thmanyah", ${fallback}`;
    void (async () => {
      // خط ثمانية قد لا يكون مثبّتًا على الجهاز: فشل تحميله متوقع ويُستخدم خط الموقع بدله
      const [logo] = await Promise.all([
        loadImage(logoSrc),
        document.fonts.load(`700 40px "Poster Thmanyah"`, "التقرير").catch(() => []),
        document.fonts.load(`400 40px "Poster Thmanyah"`, "التقرير").catch(() => []),
        document.fonts.load(`700 40px ${fallback}`, "التقرير ٣").catch(() => []),
        document.fonts.load(`400 40px ${fallback}`, "التقرير ٣ @a").catch(() => []),
      ]);
      if (!cancelled) setAssets({ family, logo });
    })();
    return () => {
      cancelled = true;
    };
  }, [logoSrc]);

  useEffect(() => {
    if (canvasRef.current && assets) drawPoster(canvasRef.current, design, values, assets);
  }, [design, values, assets]);

  function setDesign(patch: Partial<PosterDesign>) {
    const next = { ...design, ...patch };
    setDesignState(next);
    saveDesign(next);
  }
  const replaceAt = <T,>(list: T[], i: number, value: T) => list.map((v, k) => (k === i ? value : v));

  async function toBlob(): Promise<Blob | null> {
    if (!assets) return null;
    const canvas = document.createElement("canvas");
    drawPoster(canvas, design, values, { ...assets, scale: EXPORT_SCALE });
    return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  }

  async function download() {
    setError(null);
    const blob = await toBlob();
    if (!blob) return setError("تعذّر إنشاء الصورة، حاولي مرة أخرى");
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileName}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function share() {
    setError(null);
    const blob = await toBlob();
    if (!blob) return setError("تعذّر إنشاء الصورة، حاولي مرة أخرى");
    const file = new File([blob], `${fileName}.png`, { type: "image/png" });
    if (!navigator.canShare?.({ files: [file] })) return setError("المشاركة غير مدعومة في هذا المتصفح، استخدمي زر التحميل");
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError("تعذّرت المشاركة، استخدمي زر التحميل");
    }
  }

  const rankingFields = (key: "memorized" | "reviewed") =>
    values[key].map((row, i) => (
      <div key={i} className="grid grid-cols-[1fr_7rem] gap-2">
        <input
          data-keep-digits
          aria-label={`اسم الحلقة ${i + 1}`}
          placeholder={`الحلقة ${i + 1}`}
          value={row.name}
          onChange={(e) => setValues({ ...values, [key]: replaceAt(values[key], i, { ...row, name: e.target.value }) })}
          className={inputClass}
        />
        <input
          data-keep-digits
          aria-label={`عدد أوجه الحلقة ${i + 1}`}
          placeholder="الأوجه"
          value={row.value}
          onChange={(e) => setValues({ ...values, [key]: replaceAt(values[key], i, { ...row, value: e.target.value }) })}
          className={inputClass}
        />
      </div>
    ));

  const buttonClass = "rounded-lg border border-slate-300 dark:border-slate-600 px-4 py-2 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-700";

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] gap-6 items-start">
      <div className="space-y-4 order-2 lg:order-1">
        <Group title="الأرقام" open>
          {values.stats.map((v, i) => (
            <div key={i} className="grid grid-cols-3 gap-2">
              <Field label="الرقم" value={v} onChange={(x) => setValues({ ...values, stats: replaceAt(values.stats, i, x) })} />
              <Field label="داخل الشكل" value={design.badges[i]} onChange={(x) => setDesign({ badges: replaceAt(design.badges, i, x) })} />
              <Field label="الوصف" value={design.captions[i]} onChange={(x) => setDesign({ captions: replaceAt(design.captions, i, x) })} />
            </div>
          ))}
          <button type="button" onClick={() => setValues(posterValuesFrom(numbers))} className="text-sm text-brand hover:underline">
            رجّعي كل الأرقام والحلقات من الموقع
          </button>
        </Group>
        <Group title="العنوان والحساب" open>
          <Field label="العنوان" value={design.title} onChange={(title) => setDesign({ title })} />
          <Field label="السطر الثاني" value={design.subtitle} onChange={(subtitle) => setDesign({ subtitle })} />
          <Field label="حساب التواصل أسفل المنشور" ltr value={design.handle} onChange={(handle) => setDesign({ handle })} />
        </Group>
        <Group title="الحلقات الأعلى حفظًا">
          <Field label="عنوان القسم" value={design.memorizedTitle} onChange={(memorizedTitle) => setDesign({ memorizedTitle })} />
          {rankingFields("memorized")}
        </Group>
        <Group title="الحلقات الأعلى مراجعةً">
          <Field label="عنوان القسم" value={design.reviewedTitle} onChange={(reviewedTitle) => setDesign({ reviewedTitle })} />
          {rankingFields("reviewed")}
        </Group>
        <Group title="الحلقات الأكثر انتظامًا">
          <Field label="عنوان القسم" value={design.regularTitle} onChange={(regularTitle) => setDesign({ regularTitle })} />
          <div className="grid grid-cols-2 gap-2">
            {values.regular.map((name, i) => (
              <input
                key={i}
                data-keep-digits
                aria-label={`حلقة منتظمة ${i + 1}`}
                placeholder={`الحلقة ${i + 1}`}
                value={name}
                onChange={(e) => setValues({ ...values, regular: replaceAt(values.regular, i, e.target.value) })}
                className={inputClass}
              />
            ))}
          </div>
          <p className="text-xs text-slate-400 dark:text-slate-500">
            الترشيح التلقائي: أعلى نسبة حضور بين الحلقات اللي انعقدت ثلثي أيامها على الأقل. الخانة الفاضية ما تظهر.
          </p>
        </Group>
        <Group title="الألوان والشعار">
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ["primary", "الأساسي"],
                ["gold", "الذهبي"],
                ["background", "الخلفية"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <span>{label}</span>
                <input type="color" value={design[key]} onChange={(e) => setDesign({ [key]: e.target.value })} className="h-10 w-full rounded-lg border border-slate-300 dark:border-slate-600" />
              </label>
            ))}
          </div>
          <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <span>شعار مختلف (اختياري)</span>
            <input
              type="file"
              accept="image/*"
              className="block w-full text-sm"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => setDesign({ logo: String(reader.result) });
                reader.readAsDataURL(file);
              }}
            />
          </label>
          {design.logo && (
            <button type="button" onClick={() => setDesign({ logo: null })} className="text-sm text-brand hover:underline">
              الرجوع لشعار الموقع
            </button>
          )}
        </Group>
        <button
          type="button"
          onClick={() => {
            if (confirm("ترجيع النصوص والألوان والشعار لشكل القالب الأصلي؟")) setDesign(DEFAULT_POSTER_DESIGN);
          }}
          className="text-sm text-slate-500 dark:text-slate-400 hover:underline"
        >
          ترجيع التصميم الأصلي
        </button>
      </div>

      <div className="order-1 lg:order-2 lg:sticky lg:top-20 space-y-3">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="معاينة منشور التقرير الشهري"
          className="block w-full max-w-sm mx-auto h-auto rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm"
        />
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" onClick={download} disabled={!assets} className="rounded-lg bg-brand text-white text-sm font-medium px-5 py-2 hover:bg-brand-dark disabled:opacity-50">
            تحميل الصورة
          </button>
          <button type="button" onClick={share} disabled={!assets} className={buttonClass}>
            مشاركة
          </button>
        </div>
        {error && <p className="text-center text-xs text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </div>
  );
}
