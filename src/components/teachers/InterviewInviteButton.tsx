"use client";

import { useState } from "react";
import { logInterviewInviteAction } from "@/app/actions/teachers";
import { buildInterviewMessage, interviewSummary, toWhatsAppNumber } from "@/lib/interviewInvite";

const STORAGE_KEY = "interview-invite";
const DEFAULT_TIME = "16:30";

type Props = { userId: string; name: string; phone: string | null; todayIso: string };

/** دعوة المقابلة للمتقدمة: تُجهّز الرسالة (اليوم والتاريخ الهجري تلقائيًا) وتفتح محادثتها في واتساب جاهزة للإرسال */
export function InterviewInviteButton(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-lg bg-brand text-white text-xs font-medium px-3 py-1.5 hover:bg-brand-dark"
      >
        دعوة للمقابلة
      </button>
      {open && <InviteDialog {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

/** آخر موعد ورابط استُخدما على هذا الجهاز، حتى لا يُعاد إدخالهما لكل متقدمة. الرابط لا يُكتب في الكود لأن المستودع عام */
function readSaved(todayIso: string) {
  let saved: { dateIso?: string; time?: string; link?: string } = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
  } catch {
    // تخزين المتصفح معطّل أو تالف: نبدأ بالقيم الافتراضية
  }
  return {
    dateIso: saved.dateIso && saved.dateIso >= todayIso ? saved.dateIso : todayIso,
    time: saved.time || DEFAULT_TIME,
    link: saved.link ?? "",
  };
}

function InviteDialog({ userId, name, phone, todayIso, onClose }: Props & { onClose: () => void }) {
  const [details, setDetails] = useState(() => readSaved(todayIso));
  const [message, setMessage] = useState(() => buildInterviewMessage(details));
  const [copied, setCopied] = useState(false);

  const number = toWhatsAppNumber(phone);
  const ready = !!details.dateIso && !!details.time && /^https?:\/\/\S+$/.test(details.link.trim());

  function update(patch: Partial<typeof details>) {
    const next = { ...details, ...patch };
    setDetails(next);
    setCopied(false);
    if (next.dateIso && next.time) setMessage(buildInterviewMessage({ ...next, link: next.link.trim() }));
  }

  function remember() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(details));
    } catch {
      // لا يمنع الإرسال
    }
    void logInterviewInviteAction(userId, details.dateIso, details.time);
  }

  const inputClass =
    "w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 text-right whitespace-normal" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`دعوة ${name} للمقابلة`}
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-xl p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold text-slate-800 dark:text-slate-100">دعوة {name} للمقابلة</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {details.dateIso && details.time ? interviewSummary(details.dateIso, details.time) : "حدّدي التاريخ والوقت"}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="text-slate-400 hover:text-slate-600">
            ✕
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <span>التاريخ</span>
            <input type="date" min={todayIso} value={details.dateIso} onChange={(e) => update({ dateIso: e.target.value })} className={inputClass} />
          </label>
          <label className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <span>الوقت</span>
            <input type="time" value={details.time} onChange={(e) => update({ time: e.target.value })} className={inputClass} />
          </label>
          <label className="col-span-2 text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <span>رابط المقابلة (ينحفظ على جهازك للمرات الجاية)</span>
            <input type="url" dir="ltr" placeholder="https://" value={details.link} onChange={(e) => update({ link: e.target.value })} className={inputClass} />
          </label>
        </div>

        <label className="block text-xs text-slate-600 dark:text-slate-300 space-y-1">
          <span>نص الرسالة (تقدرين تعدلينه قبل الإرسال؛ تغيير الموعد يعيد كتابته)</span>
          <textarea
            rows={12}
            data-keep-digits
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setCopied(false);
            }}
            className={`${inputClass} leading-6`}
          />
        </label>

        {!number && (
          <p className="text-xs text-amber-700 dark:text-amber-400">
            رقم الجوال {phone ? `(${phone}) غير واضح الدولة` : "غير مسجّل"}، فبيفتح واتساب وتختارين المحادثة بنفسك.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {ready ? (
            <a
              href={`https://wa.me/${number ?? ""}?text=${encodeURIComponent(message)}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={remember}
              className="rounded-lg bg-emerald-600 text-white text-sm font-medium px-4 py-2 hover:bg-emerald-700"
            >
              فتح واتساب بالرسالة
            </a>
          ) : (
            <span className="rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400 text-sm px-4 py-2">
              أكملي الموعد والرابط أولًا
            </span>
          )}
          <button
            type="button"
            disabled={!ready}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(message);
                setCopied(true);
                remember();
              } catch {
                alert("تعذّر النسخ، انسخي النص يدويًا");
              }
            }}
            className="rounded-lg border border-slate-300 dark:border-slate-600 text-sm px-4 py-2 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
          >
            {copied ? "تم النسخ ✓" : "نسخ الرسالة"}
          </button>
        </div>
      </div>
    </div>
  );
}
