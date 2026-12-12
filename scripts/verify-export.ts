import "dotenv/config";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { db } from "../src/lib/db";

const MODELS = [
  { name: "user", count: () => db.user.count() },
  { name: "session", count: () => db.session.count() },
  { name: "track", count: () => db.track.count() },
  { name: "program", count: () => db.program.count() },
  { name: "halaqa", count: () => db.halaqa.count() },
  { name: "student", count: () => db.student.count() },
  { name: "memorizationRecord", count: () => db.memorizationRecord.count() },
  { name: "examGrade", count: () => db.examGrade.count() },
  { name: "attendanceLog", count: () => db.attendanceLog.count() },
  { name: "studentAttendance", count: () => db.studentAttendance.count() },
  { name: "weeklyRecitation", count: () => db.weeklyRecitation.count() },
  { name: "staffAttendance", count: () => db.staffAttendance.count() },
  { name: "leaveRequest", count: () => db.leaveRequest.count() },
  { name: "appSettings", count: () => db.appSettings.count() },
  { name: "auditLog", count: () => db.auditLog.count() },
  { name: "certificateTemplate", count: () => db.certificateTemplate.count() },
] as const;

async function main() {
  const dirArg = process.argv[2];
  if (!dirArg) {
    console.error("استخدمي: npx tsx scripts/verify-export.ts <مسار مجلد التصدير>");
    process.exit(1);
  }
  const backupsRoot = join(__dirname, "..", "backups");
  const exportDir = dirArg.startsWith("/") ? dirArg : join(backupsRoot, dirArg);

  let allMatch = true;
  const rows: { name: string; live: number; exported: number; match: boolean; jsonValid: boolean }[] = [];

  for (const { name, count } of MODELS) {
    const liveCount = await count();
    const filePath = join(exportDir, `${name}.json`);
    let exportedCount = -1;
    let jsonValid = false;
    try {
      const raw = readFileSync(filePath, "utf-8");
      const parsed = JSON.parse(raw);
      jsonValid = Array.isArray(parsed);
      exportedCount = Array.isArray(parsed) ? parsed.length : -1;
    } catch (e) {
      jsonValid = false;
    }
    const match = liveCount === exportedCount && jsonValid;
    if (!match) allMatch = false;
    rows.push({ name, live: liveCount, exported: exportedCount, match, jsonValid });
  }

  console.table(rows);

  const files = readdirSync(exportDir);
  console.log(`\nعدد الملفات في مجلد التصدير: ${files.length}`);
  console.log(allMatch ? "\n✅ كل الجداول مطابقة تمامًا (نفس العدد الحي = نفس عدد الصفوف المصدَّرة، وكل ملف JSON صالح)." : "\n❌ فيه تعارض! راجعي الجدول أعلاه.");

  await db.$disconnect();
  process.exit(allMatch ? 0 : 1);
}

main().catch((e) => {
  console.error("فشل التحقق:", e);
  process.exit(1);
});
