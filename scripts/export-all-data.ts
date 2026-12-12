import "dotenv/config";
import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { db } from "../src/lib/db";

// الجلسات تُنقل أيضًا حتى لا تخرج المعلمات من حساباتهن عند تبديل قاعدة البيانات
const MODELS = [
  { name: "user", fetch: () => db.user.findMany() },
  { name: "session", fetch: () => db.session.findMany() },
  { name: "track", fetch: () => db.track.findMany() },
  { name: "program", fetch: () => db.program.findMany() },
  { name: "halaqa", fetch: () => db.halaqa.findMany() },
  { name: "student", fetch: () => db.student.findMany() },
  { name: "memorizationRecord", fetch: () => db.memorizationRecord.findMany() },
  { name: "examGrade", fetch: () => db.examGrade.findMany() },
  { name: "attendanceLog", fetch: () => db.attendanceLog.findMany() },
  { name: "studentAttendance", fetch: () => db.studentAttendance.findMany() },
  { name: "weeklyRecitation", fetch: () => db.weeklyRecitation.findMany() },
  { name: "staffAttendance", fetch: () => db.staffAttendance.findMany() },
  { name: "leaveRequest", fetch: () => db.leaveRequest.findMany() },
  { name: "appSettings", fetch: () => db.appSettings.findMany() },
  { name: "auditLog", fetch: () => db.auditLog.findMany() },
  { name: "certificateTemplate", fetch: () => db.certificateTemplate.findMany() },
] as const;

async function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = join(__dirname, "..", "backups", `neon-export-${stamp}`);
  mkdirSync(outDir, { recursive: true });

  console.log(`تصدير البيانات إلى: ${outDir}\n`);

  const summary: Record<string, number> = {};

  for (const { name, fetch } of MODELS) {
    const rows = await fetch();
    writeFileSync(join(outDir, `${name}.json`), JSON.stringify(rows, null, 2), "utf-8");
    summary[name] = rows.length;
    console.log(`✅ ${name}: ${rows.length} صف`);
  }

  writeFileSync(join(outDir, "_summary.json"), JSON.stringify(summary, null, 2), "utf-8");

  console.log("\n--- الملخص ---");
  console.table(summary);
  console.log(`\nتم حفظ كل شيء في: ${outDir}`);

  await db.$disconnect();
}

main().catch((e) => {
  console.error("فشل التصدير:", e);
  process.exit(1);
});
