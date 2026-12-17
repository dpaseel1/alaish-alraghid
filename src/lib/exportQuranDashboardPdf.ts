/**
 * تصدير لوحة الإشراف والمتابعة لحلقات القرآن: ملف PDF واحد A4 أفقي (297×210 مم)، اتجاه من اليمين لليسار.
 * الصفحة 1 ملخص (مؤشرات + جدول كل الحلقات)، الصفحة 2 ملاحظات وأسئلة وأخطاء، ثم صفحة واحدة لكل حلقة.
 * يُرسم كل شيء يدويًا على <canvas> (لدعم تشكيل الحروف العربية) ثم يُضاف كصورة لـ jsPDF.
 * يُستدعى من مكوّن عميل فقط. لا يُجري أي استعلام: يستقبل بيانات لوحة الإشراف الجاهزة.
 */
import type { DayCell, HalaqaReport, StudentRow, SupervisorDashboardData } from "@/lib/supervisorDashboard";
import { HALAQA_DAYS, HALAQA_DAY_LABELS, NARRATION_DAY } from "@/lib/halaqaDays";
import { displayDate, fileDate } from "@/lib/displayDate";

// ===== المقاسات (مم) والدقة =====
const PAGE_W_MM = 297;
const PAGE_H_MM = 210;
const DPI = 200;
const S = DPI / 25.4; // بكسل لكل مم
const MARGIN_TOP = 9;
const MARGIN_BOTTOM = 8;
const MARGIN_X = 11;
const CONTENT_W = PAGE_W_MM - MARGIN_X * 2;
const ROW_H = 5.6;
const PT = 0.3528; // مم لكل نقطة

// ===== الألوان =====
const C = {
  text: "#222222",
  title: "#1d5f95",
  sub: "#666666",
  head: "#c0392b",
  border: "#b5b5b5",
  zebra: "#f4f4f4",
  weekHeadBg: "#eef4fa",
  totalsHeadBg: "#fbefee",
  teacherRowBg: "#f7fafd",
  kpiBg: "#f5f9fd",
  kpiBorder: "#cfdceb",
  notesBg: "#fffaf9",
  notesBorder: "#e3c9c6",
  qBg: "#fbfdff",
  qBorder: "#e0e6ee",
  green: "#1e7b34",
  amber: "#b07a00",
  red: "#c0392b",
};

type CellStyle = { bg: string; fg: string; dashed?: boolean; hatched?: boolean };
const CELL: Record<string, CellStyle> = {
  present: { bg: "#e6f4e9", fg: "#1e7b34" },
  distinguished: { bg: "#2f7d4a", fg: "#ffffff" },
  makeup: { bg: "#d9f1f1", fg: "#0b6b6b" },
  excused: { bg: "#fdf0cc", fg: "#8a5a00" },
  unexcused: { bg: "#d0473b", fg: "#ffffff" },
  teacherAbsent: { bg: "#d9dde6", fg: "#333333" },
  noSession: { bg: "#e8e8e8", fg: "#555555" },
  missing: { bg: "#ffffff", fg: "#c0392b", dashed: true },
  notHeld: { bg: "#ffffff", fg: "#999999", hatched: true },
};
const LEGEND: { key: keyof typeof CELL; label: string }[] = [
  { key: "present", label: "حاضرة" },
  { key: "distinguished", label: "حاضرة متميزة" },
  { key: "makeup", label: "تعويض" },
  { key: "excused", label: "غياب بعذر" },
  { key: "unexcused", label: "غياب بدون عذر" },
  { key: "teacherAbsent", label: "اعتذار المعلمة" },
  { key: "noSession", label: "لا توجد حلقة" },
  { key: "missing", label: "بيانات ناقصة" },
  { key: "notHeld", label: "يوم غير معقود" },
];

const fmt = (n: number) => String(Math.round(n * 10) / 10);
const rateColor = (r: number) => (r > 90 ? C.green : r >= 70 ? C.amber : C.red);

function dayLabel(iso: string) {
  return HALAQA_DAY_LABELS[HALAQA_DAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]];
}
function shortDate(iso: string) {
  const [, m, d] = iso.split("-");
  return `${Number(d)}/${Number(m)}`;
}

/** كل أيام المدى التي تُعرض كأعمدة: أيام انعقاد الحلقة + الأحد-الخميس (الأيام غير المعقودة تظهر مخططة) */
function columnDates(h: HalaqaReport, from: string, to: string): string[] {
  const out: string[] = [];
  const meeting = new Set(h.meetingDates);
  const cursor = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (cursor <= end) {
    const iso = cursor.toISOString().slice(0, 10);
    const dow = cursor.getUTCDay();
    if (meeting.has(iso) || dow <= 4) out.push(iso);
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

export async function downloadQuranDashboardPdf(data: SupervisorDashboardData, fontFamily?: string) {
  const { jsPDF } = await import("jspdf");
  const family = fontFamily ? `${fontFamily}, Tahoma, Arial, sans-serif` : "Tahoma, Arial, sans-serif";
  if (fontFamily && typeof document !== "undefined" && document.fonts) {
    try {
      await document.fonts.load(`700 40px ${fontFamily}`, "بسم الله");
    } catch {
      /* نكمل بالخط البديل */
    }
  }

  const W = Math.round(PAGE_W_MM * S);
  const H = Math.round(PAGE_H_MM * S);
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
  let pages = 0;
  let canvas!: HTMLCanvasElement;
  let ctx!: CanvasRenderingContext2D;

  const px = (mm: number) => mm * S;
  const font = (pt: number) => `700 ${px(pt * PT)}px ${family}`;
  /** خط بحجم يتسع للنص داخل عرض محدد (بدون قطع): يُصغَّر الخط بدل حذف الحروف */
  const fitFont = (text: string, maxWmm: number, pt: number, minPt = 4.5) => {
    let size = pt;
    ctx.font = font(size);
    while (size > minPt && ctx.measureText(text).width > px(maxWmm)) {
      size -= 0.25;
      ctx.font = font(size);
    }
    return size;
  };

  function newPage() {
    if (pages > 0) flush();
    pages++;
    canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.direction = "rtl";
    ctx.textBaseline = "middle";
  }
  /** روابط داخلية للصفحة الحالية (الملف تفاعلي): تُضاف فوق صورة الصفحة عند تثبيتها */
  let pageLinks: { x: number; y: number; w: number; h: number; page: number }[] = [];
  function flush() {
    if (pages > 1) pdf.addPage("a4", "landscape");
    pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, PAGE_W_MM, PAGE_H_MM);
    for (const l of pageLinks) pdf.link(l.x, l.y, l.w, l.h, { pageNumber: l.page });
    pageLinks = [];
  }
  const linkTo = (x: number, y: number, w: number, h: number, page: number) => pageLinks.push({ x, y, w, h, page });
  /** زر تنقل صغير أعلى يسار الصفحة؛ يرجّع عرضه لوضع الزر التالي بجانبه */
  function navButton(label: string, page: number, xLeft: number) {
    ctx.font = font(8);
    const w = ctx.measureText(label).width / S + 5;
    roundRect(xLeft, MARGIN_TOP + 1, w, 5.6, C.kpiBg, C.kpiBorder, 1.2);
    text(label, xLeft + w / 2, MARGIN_TOP + 3.9, { pt: 8, color: C.title });
    linkTo(xLeft, MARGIN_TOP + 1, w, 5.6, page);
    return w;
  }

  /** x بالمم من يسار الصفحة */
  function text(t: string, xMm: number, yMm: number, opts: { pt?: number; color?: string; align?: CanvasTextAlign; maxW?: number } = {}) {
    const pt = opts.pt ?? 9;
    if (opts.maxW) fitFont(t, opts.maxW, pt);
    else ctx.font = font(pt);
    ctx.fillStyle = opts.color ?? C.text;
    ctx.textAlign = opts.align ?? "center";
    ctx.fillText(t, px(xMm), px(yMm));
  }
  function rect(x: number, y: number, w: number, h: number, fill?: string, stroke = C.border, lw = 0.15) {
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fillRect(px(x), px(y), px(w), px(h));
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = px(lw);
      ctx.strokeRect(px(x), px(y), px(w), px(h));
    }
  }
  function roundRect(x: number, y: number, w: number, h: number, fill: string, stroke: string, r = 1.6) {
    ctx.beginPath();
    ctx.roundRect(px(x), px(y), px(w), px(h), px(r));
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = px(0.25);
    ctx.stroke();
  }
  function styledCell(x: number, y: number, w: number, h: number, st: CellStyle) {
    rect(x, y, w, h, st.bg, C.border);
    if (st.hatched) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(px(x), px(y), px(w), px(h));
      ctx.clip();
      ctx.strokeStyle = "#d4d4d4";
      ctx.lineWidth = px(0.18);
      for (let d = -h; d < w; d += 1.4) {
        ctx.beginPath();
        ctx.moveTo(px(x + d), px(y + h));
        ctx.lineTo(px(x + d + h), px(y));
        ctx.stroke();
      }
      ctx.restore();
      rect(x, y, w, h, undefined, C.border);
    }
    if (st.dashed) {
      ctx.save();
      ctx.setLineDash([px(0.8), px(0.5)]);
      ctx.strokeStyle = C.red;
      ctx.lineWidth = px(0.3);
      ctx.strokeRect(px(x + 0.25), px(y + 0.25), px(w - 0.5), px(h - 0.5));
      ctx.restore();
    }
  }

  function pageTitle(title: string) {
    text(title, PAGE_W_MM / 2, MARGIN_TOP + 4.5, { pt: 24, color: C.title, maxW: CONTENT_W });
    text(`الأسبوع: من ${displayDate(data.from)} إلى ${displayDate(data.to)}`, PAGE_W_MM / 2, MARGIN_TOP + 11, { pt: 9, color: C.sub });
    return MARGIN_TOP + 15;
  }

  /** مفتاح الرموز أسفل كل صفحة */
  function legend() {
    const y = PAGE_H_MM - MARGIN_BOTTOM - 3.2;
    const sw = 4.2;
    const h = 3.2;
    ctx.font = font(7);
    const items = LEGEND.map((l) => ({ ...l, w: sw + 1.2 + ctx.measureText(l.label).width / S + 3.5 }));
    const total = items.reduce((a, b) => a + b.w, 0);
    let x = PAGE_W_MM / 2 + total / 2; // يبدأ من اليمين
    for (const it of items) {
      styledCell(x - sw, y, sw, h, CELL[it.key]);
      text(it.label, x - sw - 1.2, y + h / 2 + 0.1, { pt: 7, color: C.text, align: "right" });
      x -= it.w;
    }
  }

  const teacherRate = (h: HalaqaReport) => {
    const t = h.teacherAttendance;
    if (t.present + t.excused + t.unexcused + t.leave > 0) return t.rate;
    const held = h.dayStates.filter((d) => d.state === "HELD").length;
    const absent = h.dayStates.filter((d) => d.state === "TEACHER_ABSENT").length;
    return held + absent > 0 ? Math.round((held / (held + absent)) * 1000) / 10 : null;
  };

  // ================= الصفحة 1: الملخص =================
  newPage();
  let y = pageTitle("لوحة الإشراف والمتابعة — حلقات القرآن");
  const halaqat = data.halaqat;
  // أرقام الصفحات ثابتة: الملخص 1، ثم صفحة لكل حلقة، ثم الملاحظات والتنبيهات
  const halaqaPage = (i: number) => 2 + i;
  const notesPage = 2 + halaqat.length;
  navButton("الملاحظات والتنبيهات ←", notesPage, MARGIN_X);
  const withData = halaqat.filter((h) => h.hasData);
  const allStudents = halaqat.reduce((a, h) => a + h.students.length, 0);
  const totalAtt = halaqat.reduce(
    (acc, h) => {
      for (const s of h.students) {
        acc.p += s.attendance.present;
        acc.t += s.attendance.present + s.attendance.excused + s.attendance.unexcused;
      }
      return acc;
    },
    { p: 0, t: 0 }
  );
  const tRates = halaqat.map(teacherRate).filter((r): r is number => r !== null);
  const kpis: [string, string][] = [
    ["عدد الحلقات", String(halaqat.length)],
    ["عدد الطالبات", String(allStudents)],
    ["عدد المعلمات", String(data.summary.totalTeachers)],
    ["إجمالي الحفظ (وجه)", fmt(data.summary.totalMemorized)],
    ["إجمالي المراجعة (وجه)", fmt(data.summary.totalReview)],
    ["نسبة حضور الطالبات", totalAtt.t ? `${fmt((totalAtt.p / totalAtt.t) * 100)}%` : "—"],
    ["نسبة حضور المعلمات", tRates.length ? `${fmt(tRates.reduce((a, b) => a + b, 0) / tRates.length)}%` : "—"],
    ["حلقات لم تُدخل بياناتها", String(halaqat.length - withData.length)],
  ];
  const gap = 2.5;
  const kw = (CONTENT_W - gap * (kpis.length - 1)) / kpis.length;
  const kh = 15;
  kpis.forEach(([label, value], i) => {
    const x = PAGE_W_MM - MARGIN_X - (i + 1) * kw - i * gap;
    roundRect(x, y, kw, kh, C.kpiBg, C.kpiBorder);
    text(label, x + kw / 2, y + 4, { pt: 8, color: C.head, maxW: kw - 2 });
    text(value, x + kw / 2, y + 10.2, { pt: 17, color: C.title, maxW: kw - 2 });
  });
  y += kh + 4;

  // جدول كل الحلقات
  const sumCols: { label: string; w: number }[] = [
    { label: "الحلقة", w: 50 },
    { label: "المعلمة", w: 60 },
    { label: "عدد الطالبات", w: 27 },
    { label: "الحفظ", w: 30 },
    { label: "المراجعة", w: 30 },
    { label: "نسبة الطالبات", w: 39 },
    { label: "نسبة المعلمة", w: 39 },
  ];
  const sumScale = CONTENT_W / sumCols.reduce((a, c) => a + c.w, 0);
  sumCols.forEach((c) => (c.w *= sumScale));
  const sumAvail = PAGE_H_MM - MARGIN_BOTTOM - 8 - y;
  const sumRowH = Math.min(ROW_H, sumAvail / (halaqat.length + 1));
  const sumPt = Math.min(9, (sumRowH * 0.62) / PT);
  let x = PAGE_W_MM - MARGIN_X;
  for (const c of sumCols) {
    rect(x - c.w, y, c.w, sumRowH, C.weekHeadBg);
    text(c.label, x - c.w / 2, y + sumRowH / 2, { pt: sumPt, color: C.head, maxW: c.w - 1 });
    x -= c.w;
  }
  y += sumRowH;
  halaqat.forEach((h, i) => {
    const faded = !h.hasData;
    const tr = teacherRate(h);
    const vals: { t: string; color?: string }[] = faded
      ? [{ t: h.name }, { t: h.teacherName ?? "—" }, { t: String(h.students.length) }, { t: "لم تُدخل بياناتها" }]
      : [
          { t: h.name },
          { t: h.teacherName ?? "—" },
          { t: String(h.students.length) },
          { t: fmt(h.halaqaTotals.memorized), color: C.title },
          { t: fmt(h.halaqaTotals.reviewTotal), color: C.title },
          { t: `${fmt(h.studentsRate)}%`, color: rateColor(h.studentsRate) },
          { t: tr === null ? "—" : `${fmt(tr)}%`, color: tr === null ? C.sub : rateColor(tr) },
        ];
    let cx = PAGE_W_MM - MARGIN_X;
    const bg = i % 2 === 1 ? C.zebra : "#ffffff";
    if (faded) ctx.globalAlpha = 0.45;
    sumCols.forEach((c, ci) => {
      if (faded && ci === 3) {
        const rest = sumCols.slice(3).reduce((a, b) => a + b.w, 0);
        rect(cx - rest, y, rest, sumRowH, bg);
        text("لم تُدخل بياناتها", cx - rest / 2, y + sumRowH / 2, { pt: sumPt, color: C.sub });
        cx -= rest;
        return;
      }
      if (faded && ci > 3) return;
      rect(cx - c.w, y, c.w, sumRowH, bg);
      const v = vals[ci];
      if (ci <= 1) text(v.t, cx - 1.2, y + sumRowH / 2, { pt: sumPt, align: "right", maxW: c.w - 2.4, color: ci === 0 ? C.title : v.color });
      else text(v.t, cx - c.w / 2, y + sumRowH / 2, { pt: sumPt, color: v.color });
      cx -= c.w;
    });
    ctx.globalAlpha = 1;
    linkTo(MARGIN_X, y, CONTENT_W, sumRowH, halaqaPage(i));
    y += sumRowH;
  });
  text("اضغطي على أي حلقة للانتقال لصفحتها، وفي كل صفحة زر للرجوع للملخص", PAGE_W_MM / 2, y + 3, { pt: 7.5, color: C.sub });
  legend();

  // ================= صفحة لكل حلقة =================
  for (const h of halaqat) renderHalaqa(h);

  // ================= بعد الحلقات: الملاحظات والأسئلة والتنبيهات =================
  newPage();
  y = pageTitle("الملاحظات والأسئلة والأخطاء");
  navButton("↩ الملخص", 1, MARGIN_X);
  const notes = halaqat.flatMap((h) => h.notes.map((n) => `${h.name} (${dayLabel(n.dateIso)} ${shortDate(n.dateIso)}): ${n.text}`));
  const questions = halaqat.flatMap((h) => h.questions.map((q) => ({ who: `${h.name} — ${h.teacherName ?? ""}`, d: q.dateIso, t: q.text })));
  const errors: string[] = [];
  for (const h of halaqat) {
    if (!h.hasData) {
      errors.push(`${h.name}: لم تُدخل بياناتها لهذا الأسبوع`);
      continue;
    }
    for (const d of h.meetingDates) {
      const state = h.dayStates.find((s) => s.dateIso === d)?.state;
      if (state === "CANCELLED" || state === "TEACHER_ABSENT") continue;
      const missing = h.students.filter((s) => s.cells.find((c) => c.dateIso === d)?.status === "NO_DATA").length;
      if (missing === h.students.length && missing > 0) errors.push(`${h.name}: ${dayLabel(d)} ${shortDate(d)} لم تُدخل بياناته`);
      else if (missing > 0) errors.push(`${h.name}: ${dayLabel(d)} ${shortDate(d)} — ${missing} طالبة بلا تحضير`);
      const absentWithPages = h.students.filter((s) => {
        const c = s.cells.find((cc) => cc.dateIso === d);
        return c && (c.status === "ABSENT_EXCUSED" || c.status === "ABSENT_UNEXCUSED") && ((c.pagesMemorized ?? 0) > 0 || (c.pagesReviewed ?? 0) > 0);
      });
      for (const s of absentWithPages) errors.push(`${h.name}: ${s.name} مسجّلة غائبة ولها أوجه يوم ${dayLabel(d)} ${shortDate(d)}`);
    }
  }

  /** صندوق نصوص متعدد الأسطر؛ يكمل في صفحة جديدة عند امتلاء الصفحة */
  function listBox(title: string, lines: string[], bg: string, border: string, empty: string) {
    const lineH = 4.6;
    const pad = 2.5;
    const items = lines.length ? lines : [empty];
    let idx = 0;
    let first = true;
    while (idx < items.length || first) {
      const avail = PAGE_H_MM - MARGIN_BOTTOM - 8 - y;
      if (avail < 16) {
        legend();
        newPage();
        y = pageTitle("الملاحظات والأسئلة والأخطاء (تابع)");
        navButton("↩ الملخص", 1, MARGIN_X);
        continue;
      }
      // تجهيز الأسطر مع الالتفاف
      ctx.font = font(9);
      const wrapped: string[] = [];
      let j = idx;
      const maxLines = Math.floor((avail - 8 - pad) / lineH);
      while (j < items.length && wrapped.length < maxLines) {
        const words = `• ${items[j]}`.split(" ");
        let line = "";
        const out: string[] = [];
        for (const w of words) {
          const test = line ? `${line} ${w}` : w;
          if (ctx.measureText(test).width > px(CONTENT_W - pad * 2) && line) {
            out.push(line);
            line = w;
          } else line = test;
        }
        if (line) out.push(line);
        if (wrapped.length + out.length > maxLines && wrapped.length > 0) break;
        wrapped.push(...out.slice(0, maxLines - wrapped.length));
        j++;
      }
      const boxH = 7 + wrapped.length * lineH + pad;
      roundRect(MARGIN_X, y, CONTENT_W, boxH, bg, border);
      text(first ? title : `${title} (تابع)`, PAGE_W_MM - MARGIN_X - pad, y + 3.8, { pt: 10, color: C.head, align: "right" });
      wrapped.forEach((l, li) =>
        text(l, PAGE_W_MM - MARGIN_X - pad, y + 8.5 + li * lineH, { pt: 9, align: "right", color: lines.length ? C.text : C.sub })
      );
      y += boxH + 3;
      idx = j;
      first = false;
    }
  }
  listBox("ملاحظات المعلمات", notes, C.notesBg, C.notesBorder, "لا توجد ملاحظات");
  // الأسئلة العامة: مربع لكل سؤال
  if (questions.length === 0) listBox("الأسئلة العامة", [], C.qBg, C.qBorder, "لا توجد أسئلة");
  else listBox("الأسئلة العامة", questions.map((q) => `${q.who} (${dayLabel(q.d)} ${shortDate(q.d)}): ${q.t}`), C.qBg, C.qBorder, "");
  listBox("أخطاء ونواقص البيانات", errors, C.notesBg, C.notesBorder, "لا توجد أخطاء");
  legend();


  flush();
  pdf.save(`حلقات_القرآن_${fileDate(data.from)}_${fileDate(data.to)}.pdf`);

  function renderHalaqa(h: HalaqaReport) {
    newPage();
    let yy = pageTitle(h.name);
    const navW = navButton("↩ الملخص", 1, MARGIN_X);
    navButton("التنبيهات", 2 + halaqat.length, MARGIN_X + navW + 1.5);

    // سطر المعلمة وحضورها
    const held = h.dayStates.filter((d) => d.state === "HELD").length;
    const tAbs = h.dayStates.filter((d) => d.state === "TEACHER_ABSENT").length;
    const cancelled = h.dayStates.filter((d) => d.state === "CANCELLED").length;
    const tr = teacherRate(h);
    const teacherLine = `المعلمة: ${h.teacherName ?? "غير محددة"}   |   حضورها: ${held} يوم${tAbs ? ` — اعتذار ${tAbs}` : ""}${cancelled ? ` — لا توجد حلقة ${cancelled}` : ""}${tr !== null ? `   |   النسبة: ${fmt(tr)}%` : ""}   |   عدد الطالبات: ${h.students.length}`;
    text(teacherLine, PAGE_W_MM / 2, yy + 1, { pt: 9.5, maxW: CONTENT_W });
    yy += 4.5;

    // الأعمدة
    const dates = columnDates(h, data.from, data.to);
    const scheduled = new Set<string>(h.meetingDates);
    type Sub = { date: string; kind: "mem" | "rev" | "sard"; label: string };
    const subs: Sub[] = [];
    const groups: { date: string; count: number; meeting: boolean }[] = [];
    for (const d of dates) {
      const isThu = HALAQA_DAYS[new Date(`${d}T00:00:00Z`).getUTCDay()] === NARRATION_DAY;
      const meeting = scheduled.has(d);
      let count = 0;
      if (meeting) {
        subs.push({ date: d, kind: "mem", label: "حفظ" }, { date: d, kind: "rev", label: "مراجعة" });
        count += 2;
      }
      if (isThu) {
        subs.push({ date: d, kind: "sard", label: "سرد" });
        count += 1;
      }
      if (!meeting && !isThu) {
        subs.push({ date: d, kind: "mem", label: "—" });
        count += 1;
      }
      groups.push({ date: d, count, meeting });
    }
    const totals = [
      { label: "الحفظ", get: (s: StudentRow) => fmt(s.totals.memorized) },
      { label: "المراجعة", get: (s: StudentRow) => fmt(s.totals.dailyReviewed) },
      { label: "السرد", get: (s: StudentRow) => fmt(s.totals.sard) },
      { label: "الحضور", get: (s: StudentRow) => `${fmt(s.attendance.rate)}%` },
    ];

    // ارتفاعات: مربعات الأسفل + مفتاح الرموز ثابتة، والباقي للجدول
    const boxesH = 27;
    const tableAvail = PAGE_H_MM - MARGIN_BOTTOM - 7 - boxesH - 2 - yy;
    const rows = h.students.length + 2 /* إجمالي + المعلمة */ + 2 /* رأس */;
    const rh = Math.min(ROW_H, tableAvail / rows);
    const basePt = Math.min(9, (rh * 0.62) / PT);

    // عرض الاسم حسب أطول اسم (بحد أدنى وأقصى) - بدون قطع
    ctx.font = font(basePt);
    const longest = Math.max(...h.students.map((s) => ctx.measureText(s.name).width / S), 20);
    const numW = 6;
    const nameW = Math.min(Math.max(longest + 3, 34), 58);
    const totalsW = 13;
    const subW = (CONTENT_W - numW - nameW - totalsW * totals.length) / Math.max(subs.length, 1);

    // رأس الجدول (صفان)
    let cx = PAGE_W_MM - MARGIN_X;
    const headY = yy;
    rect(cx - numW, headY, numW, rh * 2, C.weekHeadBg);
    text("#", cx - numW / 2, headY + rh, { pt: basePt, color: C.head });
    cx -= numW;
    rect(cx - nameW, headY, nameW, rh * 2, C.weekHeadBg);
    text("اسم الطالبة", cx - nameW / 2, headY + rh, { pt: basePt, color: C.head });
    cx -= nameW;
    for (const g of groups) {
      const gw = subW * g.count;
      rect(cx - gw, headY, gw, rh, C.weekHeadBg);
      text(`${dayLabel(g.date)} ${shortDate(g.date)}`, cx - gw / 2, headY + rh / 2, { pt: basePt, color: C.title, maxW: gw - 1 });
      cx -= gw;
    }
    const totalsGW = totalsW * totals.length;
    rect(cx - totalsGW, headY, totalsGW, rh, C.totalsHeadBg);
    text("الإجماليات", cx - totalsGW / 2, headY + rh / 2, { pt: basePt, color: C.head });
    // الصف الثاني
    cx = PAGE_W_MM - MARGIN_X - numW - nameW;
    for (const sb of subs) {
      rect(cx - subW, headY + rh, subW, rh, C.weekHeadBg);
      text(sb.label, cx - subW / 2, headY + rh * 1.5, { pt: basePt * 0.9, color: C.head, maxW: subW - 0.6 });
      cx -= subW;
    }
    for (const t of totals) {
      rect(cx - totalsW, headY + rh, totalsW, rh, C.totalsHeadBg);
      text(t.label, cx - totalsW / 2, headY + rh * 1.5, { pt: basePt * 0.9, color: C.head, maxW: totalsW - 0.6 });
      cx -= totalsW;
    }
    yy = headY + rh * 2;

    const cellStyleFor = (c: DayCell | undefined, date: string): CellStyle => {
      if (!scheduled.has(date)) return CELL.notHeld;
      const state = h.dayStates.find((d) => d.dateIso === date)?.state;
      if (state === "CANCELLED") return CELL.noSession;
      if (state === "TEACHER_ABSENT" && (!c || c.status === "NO_DATA")) return CELL.teacherAbsent;
      if (!c || c.status === "NO_DATA") return CELL.missing;
      if (c.status === "ABSENT_EXCUSED") return CELL.excused;
      if (c.status === "ABSENT_UNEXCUSED") return CELL.unexcused;
      if (c.distinguished) return CELL.distinguished;
      if (c.makeup) return CELL.makeup;
      return CELL.present;
    };

    if (h.students.length === 0) {
      text("لا توجد طالبات مسجّلات في هذه الحلقة", PAGE_W_MM / 2, yy + 5, { pt: 10, color: C.sub });
      yy += 10;
    }
    h.students.forEach((s, i) => {
      let x0 = PAGE_W_MM - MARGIN_X;
      const zebra = i % 2 === 1 ? C.zebra : "#ffffff";
      rect(x0 - numW, yy, numW, rh, zebra);
      text(String(i + 1), x0 - numW / 2, yy + rh / 2, { pt: basePt });
      x0 -= numW;
      rect(x0 - nameW, yy, nameW, rh, zebra);
      text(s.name + (s.cells.some((c) => c.late) ? " ⏱" : ""), x0 - 1.2, yy + rh / 2, { pt: basePt, align: "right", maxW: nameW - 2.4 });
      x0 -= nameW;
      for (const sb of subs) {
        const isThu = sb.kind === "sard";
        const cell = s.cells.find((c) => c.dateIso === sb.date);
        let st: CellStyle;
        let label = "";
        if (isThu) {
          const v = s.sardByThursday[sb.date];
          st = scheduled.has(sb.date) ? cellStyleFor(cell, sb.date) : v === null || v === undefined ? CELL.notHeld : { bg: zebra, fg: C.title };
          if (v !== null && v !== undefined) label = v > 0 ? fmt(v) : "لم تسرد";
        } else {
          st = cellStyleFor(cell, sb.date);
          if (st === CELL.excused) label = sb.kind === "mem" ? "بعذر" : "";
          else if (st === CELL.unexcused) label = sb.kind === "mem" ? "غياب" : "";
          else if (st === CELL.teacherAbsent) label = sb.kind === "mem" ? "اعتذار" : "";
          else if (st === CELL.noSession) label = sb.kind === "mem" ? "لا حلقة" : "";
          else if (st === CELL.missing || st === CELL.notHeld) label = "";
          else {
            const v = sb.kind === "mem" ? cell?.pagesMemorized : cell?.pagesReviewed;
            label = v === null || v === undefined ? (sb.kind === "mem" ? "✓" : "") : fmt(v);
          }
        }
        styledCell(x0 - subW, yy, subW, rh, st);
        if (label) text(label, x0 - subW / 2, yy + rh / 2, { pt: basePt, color: st.fg, maxW: subW - 0.6 });
        x0 -= subW;
      }
      for (const t of totals) {
        rect(x0 - totalsW, yy, totalsW, rh, zebra);
        const v = t.get(s);
        const color = t.label === "الحضور" ? rateColor(s.attendance.rate) : C.title;
        text(v, x0 - totalsW / 2, yy + rh / 2, { pt: basePt, color, maxW: totalsW - 0.6 });
        x0 -= totalsW;
      }
      yy += rh;
    });

    // إجمالي الحلقة (مجموع بدون متوسط؛ كل طالبة مرة واحدة)
    {
      let x0 = PAGE_W_MM - MARGIN_X;
      const w = numW + nameW;
      rect(x0 - w, yy, w, rh, C.totalsHeadBg);
      text(`إجمالي الحلقة (${h.students.length} طالبة)`, x0 - 1.2, yy + rh / 2, { pt: basePt, align: "right", color: C.head, maxW: w - 2.4 });
      x0 -= w;
      for (const sb of subs) {
        let sum = 0;
        let any = false;
        for (const s of h.students) {
          if (sb.kind === "sard") {
            const v = s.sardByThursday[sb.date];
            if (v) {
              sum += v;
              any = true;
            }
          } else {
            const c = s.cells.find((cc) => cc.dateIso === sb.date);
            const v = sb.kind === "mem" ? c?.pagesMemorized : c?.pagesReviewed;
            if (v) {
              sum += v;
              any = true;
            }
          }
        }
        rect(x0 - subW, yy, subW, rh, "#ffffff");
        if (any) text(fmt(sum), x0 - subW / 2, yy + rh / 2, { pt: basePt, color: C.title, maxW: subW - 0.6 });
        x0 -= subW;
      }
      const tv = [fmt(h.halaqaTotals.memorized), fmt(h.halaqaTotals.dailyReviewed), fmt(h.halaqaTotals.sard), `${fmt(h.studentsRate)}%`];
      tv.forEach((v, i) => {
        rect(x0 - totalsW, yy, totalsW, rh, "#ffffff");
        text(v, x0 - totalsW / 2, yy + rh / 2, { pt: basePt, color: i === 3 ? rateColor(h.studentsRate) : C.title, maxW: totalsW - 0.6 });
        x0 -= totalsW;
      });
      yy += rh;
    }

    // صف المعلمة: حد علوي أزرق سميك وخلفية فاتحة
    {
      let x0 = PAGE_W_MM - MARGIN_X;
      const w = numW + nameW;
      rect(x0 - w, yy, w, rh, C.teacherRowBg);
      text(`المعلمة: ${h.teacherName ?? "—"}`, x0 - 1.2, yy + rh / 2, { pt: basePt, align: "right", color: C.title, maxW: w - 2.4 });
      x0 -= w;
      for (const g of groups) {
        const gw = subW * g.count;
        const ds = h.dayStates.find((d) => d.dateIso === g.date);
        let st: CellStyle = CELL.notHeld;
        let label = "";
        if (g.meeting) {
          if (ds?.state === "TEACHER_ABSENT") {
            st = CELL.teacherAbsent;
            label = ds.substituteName ? `اعتذار — البديلة: ${ds.substituteName}` : "اعتذار";
          } else if (ds?.state === "CANCELLED") {
            st = CELL.noSession;
            label = "لا توجد حلقة";
          } else if (ds?.state === "HELD") {
            st = CELL.present;
            label = ds.substituteName ? `البديلة: ${ds.substituteName}` : "حاضرة";
          } else {
            st = CELL.missing;
          }
        }
        styledCell(x0 - gw, yy, gw, rh, st);
        if (label) text(label, x0 - gw / 2, yy + rh / 2, { pt: basePt * 0.9, color: st.fg, maxW: gw - 0.8 });
        x0 -= gw;
      }
      rect(x0 - totalsGW, yy, totalsGW, rh, C.teacherRowBg);
      text(tr === null ? "—" : `${fmt(tr)}%`, x0 - totalsGW / 2, yy + rh / 2, { pt: basePt, color: tr === null ? C.sub : rateColor(tr) });
      // الحد العلوي الأزرق السميك
      ctx.strokeStyle = C.title;
      ctx.lineWidth = px(0.6);
      ctx.beginPath();
      ctx.moveTo(px(MARGIN_X), px(yy));
      ctx.lineTo(px(PAGE_W_MM - MARGIN_X), px(yy));
      ctx.stroke();
      yy += rh;
    }

    // مربعات الأسفل: الغائبات بعذر/بدون عذر، التأخر، البديلة، الجديدات، المنسحبات
    // المربعات تأتي بعد الجدول مباشرة وتتمدد في المساحة المتبقية (بحد أقصى معقول) بدل ترك فراغ فوقها
    const by = yy + 4;
    const boxesHFinal = Math.max(boxesH, Math.min(48, PAGE_H_MM - MARGIN_BOTTOM - 7 - by));
    const groupByName = (list: { name: string; dateIso: string; reason?: string | null }[]) => {
      const m = new Map<string, string[]>();
      for (const it of list) {
        const arr = m.get(it.name) ?? [];
        arr.push(shortDate(it.dateIso) + (it.reason ? ` (${it.reason})` : ""));
        m.set(it.name, arr);
      }
      return [...m].map(([n, ds]) => `${n}: ${ds.join("، ")}`);
    };
    const subsList = h.dayStates.filter((d) => d.substituteName).map((d) => `${d.substituteName} (${dayLabel(d.dateIso)} ${shortDate(d.dateIso)})`);
    const boxes: { title: string; lines: string[] }[] = [
      { title: "غياب بعذر", lines: groupByName(h.absences.excused) },
      { title: "غياب بدون عذر", lines: groupByName(h.absences.unexcused) },
      { title: "التأخر", lines: groupByName(h.lateArrivals) },
      { title: "المعلمة البديلة", lines: subsList },
      { title: "الجديدات", lines: h.newStudents },
      { title: "المنسحبات", lines: h.withdrawnStudents },
    ];
    const bgap = 2;
    const bw = (CONTENT_W - bgap * (boxes.length - 1)) / boxes.length;
    boxes.forEach((b, i) => {
      const bx = PAGE_W_MM - MARGIN_X - (i + 1) * bw - i * bgap;
      const isAbs = i < 2;
      roundRect(bx, by, bw, boxesHFinal, isAbs ? C.notesBg : C.qBg, isAbs ? C.notesBorder : C.qBorder);
      text(`${b.title} (${b.lines.length})`, bx + bw - 1.5, by + 3.2, { pt: 8.5, color: C.head, align: "right", maxW: bw - 3 });
      const lines = b.lines.length ? b.lines : ["لا يوجد"];
      const lineH = Math.min(3.6, (boxesHFinal - 6.5) / lines.length);
      const pt = Math.min(7.5, (lineH * 0.8) / PT);
      lines.forEach((l, li) =>
        text(l, bx + bw - 1.5, by + 6.8 + li * lineH, { pt, align: "right", maxW: bw - 3, color: b.lines.length ? C.text : C.sub })
      );
    });

    legend();
  }
}
