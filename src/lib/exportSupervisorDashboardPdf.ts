/**
 * تصدير لوحة الإشراف والمتابعة كملف PDF بالعرض (Landscape)، بنفس أسلوب src/lib/exportPdf.ts
 * (رسم يدوي على <canvas> ثم jsPDF بدون html2canvas)، مع دعم تقسيم أعمدة الأيام على عدة صفحات
 * عند تجاوزها لعرض الصفحة، وتكرار الأعمدة المجمَّدة (#, الاسم, الحضور%) في كل صفحة تقسيم.
 * يجب استدعاؤها من مكوّن عميل فقط (تعتمد على document/window). لا تُنفّذ أي استعلام قاعدة بيانات
 * بنفسها - تستقبل بيانات التقرير الجاهزة (نفس شكل SupervisorDashboardData) كمُعامل.
 */
import type { HalaqaReport, StudentRow, SupervisorDashboardData } from "@/lib/supervisorDashboard";
import { dayLabelForIso, cellText } from "@/lib/supervisorDashboardFormat";
import { TRACK_TYPE_LABELS } from "@/lib/trackType";
import { displayDate, fileDate } from "@/lib/displayDate";

const PAGE_W = 1754;
const PAGE_H = 1240;
const MARGIN = 50;
const FONT_STACK = "Tahoma, Arial, 'Segoe UI', sans-serif";
const HEADER_ROW_H = 46;
const BODY_ROW_H = 32;
const FROZEN_NUM_W = 38;
const FROZEN_NAME_W = 180;
const FROZEN_RATE_W = 72;
const TOTALS_COL_W = 100;
const MIN_DAY_COL_W = 76;

function truncateToWidth(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let result = text;
  while (result.length > 1 && ctx.measureText(result + "…").width > maxWidth) {
    result = result.slice(0, -1);
  }
  return result + "…";
}

type Col = {
  width: number;
  headerLines: string[];
  get: (s: StudentRow, index: number) => string;
};

export async function downloadSupervisorDashboardPdf(data: SupervisorDashboardData, filePrefix = "لوحة_الإشراف") {
  const { jsPDF } = await import("jspdf");

  const pdf = new jsPDF({ orientation: "landscape", unit: "px", format: [PAGE_W, PAGE_H], compress: true });

  let canvas = document.createElement("canvas");
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  let ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  let y = MARGIN;
  let pageCount = 0;

  function startPage() {
    if (pageCount > 0) pdf.addPage([PAGE_W, PAGE_H], "landscape");
    pageCount += 1;
    canvas = document.createElement("canvas");
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    ctx.direction = "rtl";
    ctx.textBaseline = "middle";
    y = MARGIN;
  }

  /** روابط داخلية (الملف تفاعلي): الصفحة الهدف قد لا تُعرف إلا بعد رسم ما بعدها، فتُحفظ وتُضاف في النهاية */
  type LinkTarget = { kind: "page"; page: number } | { kind: "halaqa"; index: number } | { kind: "notes" };
  const links: { page: number; x: number; y: number; w: number; h: number; to: LinkTarget }[] = [];
  const halaqaStartPage: number[] = [];
  let notesStartPage = 0;
  const addLink = (x: number, yy: number, w: number, h: number, to: LinkTarget) =>
    links.push({ page: pageCount, x, y: yy, w, h, to });

  /** زر تنقل صغير أعلى يسار الصفحة؛ يرجّع عرضه لوضع الزر التالي بجانبه */
  function navButton(label: string, to: LinkTarget, xLeft: number) {
    ctx.font = `700 15px ${FONT_STACK}`;
    const w = ctx.measureText(label).width + 24;
    const h = 30;
    const top = 14;
    ctx.fillStyle = "#f5f9fd";
    ctx.strokeStyle = "#cfdceb";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(xLeft, top, w, h, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#1d5f95";
    ctx.textAlign = "center";
    ctx.fillText(label, xLeft + w / 2, top + h / 2 + 1);
    addLink(xLeft, top, w, h, to);
    return w;
  }

  function flushPage() {
    const imgData = canvas.toDataURL("image/jpeg", 0.95);
    pdf.addImage(imgData, "JPEG", 0, 0, PAGE_W, PAGE_H);
  }

  function drawHeaderRow(cols: Col[], lefts: number[]) {
    ctx.font = `700 14px ${FONT_STACK}`;
    cols.forEach((c, i) => {
      const left = lefts[i];
      ctx.fillStyle = "#f1f5f9";
      ctx.fillRect(left, y, c.width, HEADER_ROW_H);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.strokeRect(left, y, c.width, HEADER_ROW_H);
      ctx.fillStyle = "#0f172a";
      ctx.textAlign = "center";
      const lineH = HEADER_ROW_H / c.headerLines.length;
      c.headerLines.forEach((line, li) => {
        const label = truncateToWidth(ctx, line, c.width - 8);
        ctx.fillText(label, left + c.width / 2, y + lineH * li + lineH / 2 + 1);
      });
    });
    y += HEADER_ROW_H;
  }

  function drawTable(h: HalaqaReport, chunkDates: string[], showTotals: boolean, dayColW: number) {
    const cols: Col[] = [
      { width: FROZEN_NUM_W, headerLines: ["#"], get: (_s, i) => String(i + 1) },
      { width: FROZEN_NAME_W, headerLines: ["الاسم"], get: (s) => s.name },
      { width: FROZEN_RATE_W, headerLines: ["الحضور%"], get: (s) => `${s.attendance.rate}%` },
    ];
    chunkDates.forEach((dateIso) => {
      cols.push({
        width: dayColW,
        headerLines: [dayLabelForIso(dateIso), displayDate(dateIso)],
        get: (s) => {
          const cell = s.cells.find((c) => c.dateIso === dateIso);
          return cell ? cellText(cell) : "—";
        },
      });
    });
    if (showTotals) {
      cols.push({ width: TOTALS_COL_W, headerLines: ["إجمالي", "الحفظ"], get: (s) => String(s.totals.memorized) });
      cols.push({ width: TOTALS_COL_W, headerLines: ["مراجعة", "يومية"], get: (s) => String(s.totals.dailyReviewed) });
      cols.push({ width: TOTALS_COL_W, headerLines: ["إجمالي", "السرد"], get: (s) => String(s.totals.sard) });
      cols.push({ width: TOTALS_COL_W, headerLines: ["مراجعة", "كلية"], get: (s) => String(s.totals.reviewTotal) });
    }

    let cursor = PAGE_W - MARGIN;
    const lefts = cols.map((c) => {
      cursor -= c.width;
      return cursor;
    });

    drawHeaderRow(cols, lefts);

    if (h.students.length === 0) {
      ctx.font = `400 15px ${FONT_STACK}`;
      ctx.fillStyle = "#94a3b8";
      ctx.textAlign = "right";
      ctx.fillText("لا توجد طالبات مسجّلات في هذه الحلقة", PAGE_W - MARGIN, y + 20);
      y += 40;
      return;
    }

    ctx.font = `400 13px ${FONT_STACK}`;
    h.students.forEach((s, idx) => {
      if (y + BODY_ROW_H > PAGE_H - MARGIN) {
        flushPage();
        startPage();
        ctx.font = `700 18px ${FONT_STACK}`;
        ctx.textAlign = "right";
        ctx.fillText(`${h.name} — تابع`, PAGE_W - MARGIN, y + 12);
        y += 34;
        drawHeaderRow(cols, lefts);
        ctx.font = `400 13px ${FONT_STACK}`;
      }
      cols.forEach((c, i) => {
        const left = lefts[i];
        const text = c.get(s, idx);
        ctx.strokeStyle = "#e2e8f0";
        ctx.lineWidth = 1;
        ctx.strokeRect(left, y, c.width, BODY_ROW_H);
        ctx.fillStyle = "#334155";
        ctx.textAlign = "center";
        const label = truncateToWidth(ctx, text, c.width - 8);
        ctx.fillText(label, left + c.width / 2, y + BODY_ROW_H / 2 + 1);
      });
      y += BODY_ROW_H;
    });
    y += 20;
  }

  function renderHalaqaSection(h: HalaqaReport) {
    flushPage();
    startPage();
    halaqaStartPage.push(pageCount);
    const navW = navButton("↩ الملخص", { kind: "page", page: 1 }, MARGIN);
    navButton("التنبيهات", { kind: "notes" }, MARGIN + navW + 10);

    ctx.fillStyle = "#0f172a";
    ctx.font = `700 26px ${FONT_STACK}`;
    ctx.textAlign = "right";
    ctx.fillText(h.name, PAGE_W - MARGIN, y + 14);
    y += 36;

    ctx.font = `400 16px ${FONT_STACK}`;
    ctx.fillStyle = "#475569";
    const trackLabel = h.trackType ? `${h.trackName ?? "بلا مسار"} (${TRACK_TYPE_LABELS[h.trackType]})` : h.trackName ?? "بلا مسار";
    ctx.fillText(
      `${trackLabel} — المعلمة: ${h.teacherName ?? "غير محددة"} — أيام الانعقاد: ${h.daysLabel} — يوم السرد: ${h.narrationDayLabel}`,
      PAGE_W - MARGIN,
      y + 10
    );
    y += 28;

    const t = h.teacherAttendance;
    ctx.fillText(
      `التزام المعلمة: ${t.rate}% — حضور ${t.present} | غياب بعذر ${t.excused} | غياب بدون عذر ${t.unexcused} | إجازة ${t.leave}`,
      PAGE_W - MARGIN,
      y + 10
    );
    y += 34;

    const availableW = PAGE_W - MARGIN * 2 - FROZEN_NUM_W - FROZEN_NAME_W - FROZEN_RATE_W;
    const totalsCount = 4;
    const totalsW = totalsCount * TOTALS_COL_W;
    const dayColsAreaW = Math.max(availableW - totalsW, MIN_DAY_COL_W);
    const maxDayCols = Math.max(3, Math.floor(dayColsAreaW / MIN_DAY_COL_W));
    const dayColW = dayColsAreaW / maxDayCols;

    const chunks: string[][] = [];
    for (let i = 0; i < h.meetingDates.length; i += maxDayCols) {
      chunks.push(h.meetingDates.slice(i, i + maxDayCols));
    }
    if (chunks.length === 0) chunks.push([]);

    chunks.forEach((chunkDates, idx) => {
      if (idx > 0) {
        flushPage();
        startPage();
        ctx.fillStyle = "#0f172a";
        ctx.font = `700 22px ${FONT_STACK}`;
        ctx.textAlign = "right";
        ctx.fillText(`${h.name} — تابع الأعمدة`, PAGE_W - MARGIN, y + 12);
        y += 34;
      }
      if (chunkDates.length > 0) {
        ctx.font = `400 14px ${FONT_STACK}`;
        ctx.fillStyle = "#64748b";
        ctx.textAlign = "right";
        ctx.fillText(
          `الأعمدة المعروضة في هذه الصفحة: من ${chunkDates[0]} إلى ${chunkDates[chunkDates.length - 1]}`,
          PAGE_W - MARGIN,
          y + 8
        );
        y += 26;
      }
      drawTable(h, chunkDates, idx === chunks.length - 1, dayColW);
    });
  }

  startPage();

  ctx.fillStyle = "#0f172a";
  ctx.font = `700 34px ${FONT_STACK}`;
  ctx.textAlign = "right";
  ctx.fillText("لوحة الإشراف والمتابعة الشاملة", PAGE_W - MARGIN, y + 16);
  y += 48;

  ctx.font = `400 18px ${FONT_STACK}`;
  ctx.fillStyle = "#64748b";
  ctx.fillText(`من ${displayDate(data.from)} إلى ${displayDate(data.to)}`, PAGE_W - MARGIN, y + 10);
  y += 46;

  const s = data.summary;
  ctx.font = `400 18px ${FONT_STACK}`;
  ctx.fillStyle = "#334155";
  ctx.fillText(
    `عدد الطالبات: ${s.totalStudents}   |   عدد المعلمات: ${s.totalTeachers}   |   إجمالي أوجه الحفظ: ${s.totalMemorized}   |   إجمالي المراجعة الكلية: ${s.totalReview}   |   إجمالي السرد المستقل: ${s.totalSardIndependent}`,
    PAGE_W - MARGIN,
    y + 10
  );
  y += 40;

  if (data.halaqat.length === 0) {
    ctx.font = `400 18px ${FONT_STACK}`;
    ctx.fillStyle = "#94a3b8";
    ctx.fillText("لا توجد حلقات مطابقة لخيارات التصفية الحالية", PAGE_W - MARGIN, y + 20);
  } else {
    navButton("الملاحظات والتنبيهات ←", { kind: "notes" }, MARGIN);
    drawSummaryTable();
  }

  // الترتيب: الملخص ← صفحات الحلقات ← الملاحظات والتنبيهات
  for (const h of data.halaqat) {
    renderHalaqaSection(h);
  }
  if (data.halaqat.length > 0) renderNotes();

  flushPage();
  for (const l of links) {
    const page =
      l.to.kind === "page" ? l.to.page : l.to.kind === "notes" ? notesStartPage : halaqaStartPage[l.to.index];
    if (!page) continue;
    pdf.setPage(l.page);
    pdf.link(l.x, l.y, l.w, l.h, { pageNumber: page });
  }

  /** جدول ملخص الحلقات في الصفحة الأولى؛ كل صف ينقل لصفحة الحلقة */
  function drawSummaryTable() {
    const cols = [
      { label: "الحلقة", w: 300 },
      { label: "المعلمة", w: 330 },
      { label: "عدد الطالبات", w: 150 },
      { label: "نسبة حضور الطالبات", w: 200 },
      { label: "التزام المعلمة", w: 200 },
      { label: "الحالة", w: 200 },
    ];
    const tableW = cols.reduce((a, c) => a + c.w, 0);
    const scale = (PAGE_W - MARGIN * 2) / tableW;
    cols.forEach((c) => (c.w *= scale));
    const rowH = Math.min(BODY_ROW_H, (PAGE_H - MARGIN - 40 - y) / (data.halaqat.length + 1));
    const fontPx = Math.max(10, Math.min(15, rowH * 0.5));
    const cell = (left: number, w: number, fill: string) => {
      ctx.fillStyle = fill;
      ctx.fillRect(left, y, w, rowH);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 1;
      ctx.strokeRect(left, y, w, rowH);
    };
    let x = PAGE_W - MARGIN;
    ctx.font = `700 ${fontPx}px ${FONT_STACK}`;
    for (const c of cols) {
      cell(x - c.w, c.w, "#eef4fa");
      ctx.fillStyle = "#c0392b";
      ctx.textAlign = "center";
      ctx.fillText(c.label, x - c.w / 2, y + rowH / 2 + 1);
      x -= c.w;
    }
    y += rowH;
    data.halaqat.forEach((h, i) => {
      const vals = [
        h.name,
        h.teacherName ?? "—",
        String(h.students.length),
        h.hasData ? `${h.studentsRate}%` : "—",
        `${h.teacherAttendance.rate}%`,
        h.hasData ? "مُدخلة" : "لم تُدخل بياناتها",
      ];
      let cx = PAGE_W - MARGIN;
      ctx.font = `700 ${fontPx}px ${FONT_STACK}`;
      cols.forEach((c, ci) => {
        cell(cx - c.w, c.w, i % 2 ? "#f4f4f4" : "#ffffff");
        ctx.fillStyle = ci === 0 ? "#1d5f95" : ci === 5 && !h.hasData ? "#c0392b" : "#222222";
        if (ci <= 1) {
          ctx.textAlign = "right";
          ctx.fillText(truncateToWidth(ctx, vals[ci], c.w - 12), cx - 6, y + rowH / 2 + 1);
        } else {
          ctx.textAlign = "center";
          ctx.fillText(vals[ci], cx - c.w / 2, y + rowH / 2 + 1);
        }
        cx -= c.w;
      });
      addLink(MARGIN, y, PAGE_W - MARGIN * 2, rowH, { kind: "halaqa", index: i });
      y += rowH;
    });
    ctx.font = `400 14px ${FONT_STACK}`;
    ctx.fillStyle = "#666666";
    ctx.textAlign = "center";
    ctx.fillText("اضغطي على أي حلقة للانتقال لصفحتها، وفي كل صفحة زر للرجوع للملخص", PAGE_W / 2, y + 18);
  }

  /** صفحة الملاحظات والأسئلة ونواقص البيانات (بعد صفحات الحلقات)، تكمل في صفحات تالية عند الامتلاء */
  function renderNotes() {
    const short = (iso: string) => `${dayLabelForIso(iso)} ${displayDate(iso)}`;
    const notes = data.halaqat.flatMap((h) => h.notes.map((n) => `${h.name} (${short(n.dateIso)}): ${n.text}`));
    const questions = data.halaqat.flatMap((h) =>
      h.questions.map((q) => `${h.name} — ${h.teacherName ?? ""} (${short(q.dateIso)}): ${q.text}`)
    );
    const errors: string[] = [];
    for (const h of data.halaqat) {
      if (!h.hasData) {
        errors.push(`${h.name}: لم تُدخل بياناتها في هذه الفترة`);
        continue;
      }
      for (const d of h.meetingDates) {
        const state = h.dayStates.find((st) => st.dateIso === d)?.state;
        if (state === "CANCELLED" || state === "TEACHER_ABSENT") continue;
        const missing = h.students.filter((st) => st.cells.find((c) => c.dateIso === d)?.status === "NO_DATA").length;
        if (missing === h.students.length && missing > 0) errors.push(`${h.name}: ${short(d)} لم تُدخل بياناته`);
        else if (missing > 0) errors.push(`${h.name}: ${short(d)} — ${missing} طالبة بلا تحضير`);
      }
    }

    const notesPageStart = () => {
      flushPage();
      startPage();
      navButton("↩ الملخص", { kind: "page", page: 1 }, MARGIN);
      ctx.fillStyle = "#1d5f95";
      ctx.font = `700 30px ${FONT_STACK}`;
      ctx.textAlign = "center";
      ctx.fillText(notesStartPage ? "الملاحظات والتنبيهات (تابع)" : "الملاحظات والتنبيهات", PAGE_W / 2, y + 16);
      y += 50;
    };
    notesPageStart();
    notesStartPage = pageCount;

    const LINE_H = 24;
    const wrap = (text: string, maxW: number) => {
      const out: string[] = [];
      let line = "";
      for (const word of text.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width > maxW && line) {
          out.push(line);
          line = word;
        } else line = next;
      }
      if (line) out.push(line);
      return out;
    };
    const section = (title: string, items: string[], empty: string) => {
      if (y + 70 > PAGE_H - MARGIN) notesPageStart();
      ctx.font = `700 20px ${FONT_STACK}`;
      ctx.fillStyle = "#c0392b";
      ctx.textAlign = "right";
      ctx.fillText(title, PAGE_W - MARGIN, y + 12);
      y += 34;
      ctx.font = `400 16px ${FONT_STACK}`;
      const list = items.length ? items : [empty];
      for (const item of list) {
        for (const [li, line] of wrap(item, PAGE_W - MARGIN * 2 - 30).entries()) {
          if (y + LINE_H > PAGE_H - MARGIN) {
            notesPageStart();
            ctx.font = `400 16px ${FONT_STACK}`;
          }
          ctx.fillStyle = items.length ? "#222222" : "#94a3b8";
          ctx.textAlign = "right";
          ctx.fillText(li === 0 ? `• ${line}` : line, PAGE_W - MARGIN - (li === 0 ? 0 : 18), y + 10);
          y += LINE_H;
        }
      }
      y += 20;
    };
    section("ملاحظات المعلمات", notes, "لا توجد ملاحظات");
    section("الأسئلة العامة", questions, "لا توجد أسئلة");
    section("أخطاء ونواقص البيانات", errors, "لا توجد أخطاء");
  }

  pdf.save(`${filePrefix}_${fileDate(data.from)}_${fileDate(data.to)}.pdf`);
}
