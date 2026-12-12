import "dotenv/config";
import { readFileSync } from "fs";
import { join } from "path";
import { db } from "../src/lib/db";

// الترتيب مهم: الآباء قبل الأبناء (نفس ترتيب علاقات المفاتيح الأجنبية في schema.prisma)
const MODELS = [
  { name: "track", create: (data: any[]) => db.track.createMany({ data, skipDuplicates: true }) },
  { name: "user", create: (data: any[]) => db.user.createMany({ data, skipDuplicates: true }) },
  { name: "session", create: (data: any[]) => db.session.createMany({ data, skipDuplicates: true }) },
  { name: "program", create: (data: any[]) => db.program.createMany({ data, skipDuplicates: true }) },
  { name: "halaqa", create: (data: any[]) => db.halaqa.createMany({ data, skipDuplicates: true }) },
  { name: "student", create: (data: any[]) => db.student.createMany({ data, skipDuplicates: true }) },
  { name: "memorizationRecord", create: (data: any[]) => db.memorizationRecord.createMany({ data, skipDuplicates: true }) },
  { name: "examGrade", create: (data: any[]) => db.examGrade.createMany({ data, skipDuplicates: true }) },
  { name: "attendanceLog", create: (data: any[]) => db.attendanceLog.createMany({ data, skipDuplicates: true }) },
  { name: "studentAttendance", create: (data: any[]) => db.studentAttendance.createMany({ data, skipDuplicates: true }) },
  { name: "weeklyRecitation", create: (data: any[]) => db.weeklyRecitation.createMany({ data, skipDuplicates: true }) },
  { name: "staffAttendance", create: (data: any[]) => db.staffAttendance.createMany({ data, skipDuplicates: true }) },
  { name: "leaveRequest", create: (data: any[]) => db.leaveRequest.createMany({ data, skipDuplicates: true }) },
  { name: "appSettings", create: (data: any[]) => db.appSettings.createMany({ data, skipDuplicates: true }) },
  { name: "auditLog", create: (data: any[]) => db.auditLog.createMany({ data, skipDuplicates: true }) },
  { name: "certificateTemplate", create: (data: any[]) => db.certificateTemplate.createMany({ data, skipDuplicates: true }) },
] as const;

function reviveDates(rows: any[]): any[] {
  const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
  return rows.map((row) => {
    const out: any = {};
    for (const [k, v] of Object.entries(row)) {
      out[k] = typeof v === "string" && ISO_RE.test(v) ? new Date(v) : v;
    }
    return out;
  });
}

async function main() {
  const dirArg = process.argv[2];
  if (!dirArg) {
    console.error("استخدمي: npx tsx scripts/import-all-data.ts <مجلد التصدير داخل backups>");
    process.exit(1);
  }
  const dir = join(__dirname, "..", "backups", dirArg);

  for (const { name, create } of MODELS) {
    const raw = readFileSync(join(dir, `${name}.json`), "utf-8");
    const rows = reviveDates(JSON.parse(raw));
    if (rows.length === 0) {
      console.log(`⏭️  ${name}: 0 صف، تخطّي`);
      continue;
    }
    const result = await create(rows);
    console.log(`✅ ${name}: أُدرج ${result.count} من أصل ${rows.length}`);
  }

  await db.$disconnect();
}

main().catch((e) => {
  console.error("فشل الاستيراد:", e);
  process.exit(1);
});
