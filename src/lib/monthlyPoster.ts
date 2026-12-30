import { toArabicDigits } from "@/lib/interviewInvite";

/** رسم منشور "التقرير الشهري" على canvas بمقاسات القالب المعتمد (1125×2000). لا تستورد "server-only": تعمل في المتصفح */
export const POSTER_WIDTH = 1125;
export const POSTER_HEIGHT = 2000;
export const POSTER_ROWS = 5;

export type PosterNumbers = {
  halaqat: number;
  memorized: number;
  reviewed: number;
  topMemorized: { name: string; value: number }[];
  topReviewed: { name: string; value: number }[];
  regular: string[];
};

/** كل ما هو ثابت من شهر لشهر (نصوص وألوان وشعار)، يُحفظ على جهاز المستخدمة */
export type PosterDesign = {
  title: string;
  subtitle: string;
  handle: string;
  badges: string[];
  captions: string[];
  memorizedTitle: string;
  reviewedTitle: string;
  regularTitle: string;
  primary: string;
  gold: string;
  background: string;
  /** شعار مرفوع بدل شعار الموقع */
  logo: string | null;
};

/** أرقام المنشور كنصوص، حتى يمكن كتابة أي شيء مكانها */
export type PosterValues = {
  stats: string[];
  memorized: { name: string; value: string }[];
  reviewed: { name: string; value: string }[];
  regular: string[];
};

export const DEFAULT_POSTER_DESIGN: PosterDesign = {
  title: "التقرير الشهري",
  subtitle: "لحلقات مقرأة العيش الرغيد",
  handle: "@alraged3",
  badges: ["حلقة", "حفظ", "مراجعة"],
  captions: ["عدد الحلقات", "وجه حفظ", "وجه مراجعة"],
  memorizedTitle: "الحلقات الأعلى حفظًا",
  reviewedTitle: "الحلقات الأعلى مراجعةً",
  regularTitle: "الحلقات الأكثر انتظامًا",
  primary: "#6b7d62",
  gold: "#b39a66",
  background: "#f9f5f0",
  logo: null,
};

const fmt = (n: number) => n.toLocaleString("en-US");

export function posterValuesFrom(n: PosterNumbers): PosterValues {
  const pad = <T,>(list: T[], empty: T) => Array.from({ length: POSTER_ROWS }, (_, i) => list[i] ?? empty);
  const rows = (list: PosterNumbers["topMemorized"]) =>
    pad(list.map((r) => ({ name: r.name, value: fmt(r.value) })), { name: "", value: "" });
  return {
    stats: [fmt(n.halaqat), fmt(n.memorized), fmt(n.reviewed)],
    memorized: rows(n.topMemorized),
    reviewed: rows(n.topReviewed),
    regular: pad(n.regular, ""),
  };
}

/** خلط لونين (نسبة 0 = الأول، 1 = الثاني)، لاشتقاق درجات التدرج من اللون الأساسي أيًّا كان */
function mix(a: string, b: string, ratio: number): string {
  const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [x, y] = [parse(a), parse(b)];
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * ratio)).join(",")})`;
}

function numeric(value: string): number {
  const latin = value.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[,٬،\s]/g, "").replace("٫", ".");
  const n = parseFloat(latin);
  return Number.isFinite(n) ? n : 0;
}

/** family: قيمة font-family جاهزة. logo: صورة الشعار محمّلة مسبقًا، أو null */
export function drawPoster(
  canvas: HTMLCanvasElement,
  design: PosterDesign,
  values: PosterValues,
  { family, logo, scale = 1 }: { family: string; logo: HTMLImageElement | null; scale?: number }
) {
  canvas.width = POSTER_WIDTH * scale;
  canvas.height = POSTER_HEIGHT * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  const { primary, gold, background } = design;
  const soft = mix(primary, "#ffffff", 0.2);
  const muted = mix(primary, "#ffffff", 0.22);
  const ink = mix(primary, "#000000", 0.42);
  const tint = mix(background, primary, 0.12);

  const polygon = (points: [number, number][], fill: string | CanvasGradient) => {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  /** يكتب النص ويصغّره إن تجاوز العرض المتاح، ويعيد عرضه الفعلي */
  const text = (
    value: string,
    x: number,
    y: number,
    opt: { size: number; color: string; max: number; strong?: boolean; align?: CanvasTextAlign; latin?: boolean }
  ): number => {
    const content = opt.latin ? value : toArabicDigits(value);
    const font = (size: number) => `${opt.strong ? 700 : 400} ${size}px ${family}`;
    ctx.direction = opt.latin ? "ltr" : "rtl";
    ctx.textAlign = opt.align ?? "right";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = opt.color;
    ctx.font = font(opt.size);
    let width = ctx.measureText(content).width;
    if (width > opt.max) {
      ctx.font = font((opt.size * opt.max) / width);
      width = ctx.measureText(content).width;
    }
    ctx.fillText(content, x, y);
    return width;
  };

  // ===== الخلفية والنقش =====
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  ctx.strokeStyle = gold;
  ctx.globalAlpha = 0.14;
  ctx.lineWidth = 2;
  for (let cx = 60; cx < POSTER_WIDTH + 125; cx += 125) {
    for (let cy = 566; cy < 1960; cy += 125) {
      ctx.beginPath();
      for (let k = 0; k < 14; k++) {
        const angle = -Math.PI / 2 + (k * Math.PI) / 7;
        const radius = k % 2 ? 40 : 60;
        ctx.lineTo(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle));
      }
      ctx.closePath();
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // ===== الترويسة =====
  polygon([[0, 0], [POSTER_WIDTH, 0], [POSTER_WIDTH, 544], [0, 686]], gold);
  const header = ctx.createLinearGradient(330, 0, 640, 620);
  header.addColorStop(0, primary);
  header.addColorStop(1, soft);
  polygon([[0, 0], [POSTER_WIDTH, 0], [POSTER_WIDTH, 504], [0, 646]], header);
  text(design.title, 1060, 240, { size: 112, color: background, max: 670, strong: true });
  text(design.subtitle, 1060, 350, { size: 56, color: background, max: 670 });

  ctx.beginPath();
  ctx.arc(199, 268, 151, 0, Math.PI * 2);
  ctx.fillStyle = gold;
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(199, 268, 144, 0, Math.PI * 2);
  ctx.fillStyle = background;
  ctx.fill();
  ctx.clip();
  if (logo) {
    const ratio = Math.max(296 / logo.naturalWidth, 296 / logo.naturalHeight);
    const [w, h] = [logo.naturalWidth * ratio, logo.naturalHeight * ratio];
    ctx.drawImage(logo, 199 - w / 2, 268 - h / 2, w, h);
  }
  ctx.restore();

  // ===== الأرقام الثلاثة =====
  const stat = (i: number, hexLeft: number, top: number, boxLeft: number) => {
    const boxRight = hexLeft + 20;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(boxLeft, top + 7, boxRight - boxLeft, 128);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(boxLeft, top + 8);
    ctx.lineTo(boxRight - 1.5, top + 8);
    ctx.lineTo(boxRight - 1.5, top + 133.5);
    ctx.lineTo(boxLeft, top + 133.5);
    ctx.stroke();
    polygon(
      [
        [hexLeft, top + 70.5],
        [hexLeft + 39, top],
        [hexLeft + 117, top],
        [hexLeft + 156, top + 70.5],
        [hexLeft + 117, top + 141],
        [hexLeft + 39, top + 141],
      ],
      primary
    );
    text(design.badges[i], hexLeft + 78, top + 80, { size: 34, color: background, max: 116, align: "center" });
    const inner = hexLeft - 29 - boxLeft - 15;
    text(values.stats[i], hexLeft - 28, top + 68, { size: 56, color: primary, max: inner, strong: true });
    text(design.captions[i], hexLeft - 28, top + 116, { size: 28, color: muted, max: inner });
  };
  stat(0, 886, 747, 583);
  stat(1, 386, 747, 83);
  stat(2, 719, 939, 250);

  // ===== قوائم الأعلى =====
  const heading = (value: string, right: number, baseline: number, max: number) => {
    const width = text(value, right, baseline, { size: 40, color: primary, max, strong: true });
    if (!value.trim()) return;
    ctx.fillStyle = gold;
    ctx.fillRect(right - width, baseline + 31, width, 3);
  };
  const ranking = (title: string, rows: PosterValues["memorized"], right: number) => {
    heading(title, right, 1171, 440);
    const largest = Math.max(...rows.map((r) => numeric(r.value)), 0);
    const [barLeft, barWidth] = [right - 357, 189];
    rows
      .filter((r) => r.name.trim() || r.value.trim())
      .forEach((r, i) => {
        const y = 1272 + i * 66;
        text(r.name, right, y + 10, { size: 32, color: ink, max: 158 });
        text(r.value, barLeft - 12, y + 9, { size: 26, color: primary, max: 82, strong: true });
        ctx.fillStyle = tint;
        ctx.beginPath();
        ctx.roundRect(barLeft, y - 16, barWidth, 32, 16);
        ctx.fill();
        const value = numeric(r.value);
        if (value > 0 && largest > 0) {
          // كما في القالب: أقل شريط 30% حتى يبقى ظاهرًا، والباقي بالتناسب مع الأعلى
          const width = barWidth * (0.3 + (0.7 * value) / largest);
          const fill = ctx.createLinearGradient(barLeft + barWidth, 0, barLeft + barWidth - width, 0);
          fill.addColorStop(0, primary);
          fill.addColorStop(1, soft);
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.roundRect(barLeft + barWidth - width, y - 16, width, 32, 16);
          ctx.fill();
        }
      });
  };
  ranking(design.memorizedTitle, values.memorized, 1041);
  ranking(design.reviewedTitle, values.reviewed, 536);

  // ===== الأكثر انتظامًا =====
  heading(design.regularTitle, 1041, 1673, 940);
  const chips = values.regular.map((c) => c.trim()).filter(Boolean).map(toArabicDigits);
  if (chips.length > 0) {
    const [gap, padding, available] = [15, 33, 958];
    let size = 32;
    let widths: number[] = [];
    let total = Infinity;
    while (total > available && size > 12) {
      ctx.font = `700 ${size}px ${family}`;
      widths = chips.map((c) => ctx.measureText(c).width + padding * 2);
      total = widths.reduce((a, b) => a + b, 0) + gap * (chips.length - 1);
      if (total > available) size -= 1;
    }
    let right = 1041;
    chips.forEach((c, i) => {
      ctx.beginPath();
      ctx.roundRect(right - widths[i], 1735, widths[i], 65, 32.5);
      ctx.fillStyle = tint;
      ctx.fill();
      ctx.strokeStyle = gold;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      text(c, right - widths[i] / 2, 1777, { size, color: ink, max: widths[i], strong: true, align: "center" });
      right -= widths[i] + gap;
    });
  }

  // ===== التذييل =====
  polygon([[0, 1876], [110, 1906], [0, 1912]], gold);
  polygon([[0, 1906], [POSTER_WIDTH, 1844], [POSTER_WIDTH, POSTER_HEIGHT], [0, POSTER_HEIGHT]], primary);
  text(design.handle, POSTER_WIDTH / 2, 1968, { size: 46, color: background, max: 900, align: "center", latin: true });
}
