-- نوع الحلقة (قرآن / برامج أخرى)
CREATE TYPE "HalaqaKind" AS ENUM ('QURAN', 'OTHER');
ALTER TABLE "Halaqa" ADD COLUMN "kind" "HalaqaKind" NOT NULL DEFAULT 'QURAN';
-- حلقات مسارات التفسير الحالية تُصنَّف "برامج أخرى"
UPDATE "Halaqa" SET "kind" = 'OTHER' WHERE "trackId" IN (SELECT "id" FROM "Track" WHERE "type" = 'TAFSIR');

-- تفاصيل يوم الحلقة
ALTER TABLE "AttendanceLog" ADD COLUMN "cancelled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "substituteName" TEXT,
  ADD COLUMN "notes" TEXT,
  ADD COLUMN "question" TEXT;

-- تفاصيل حضور الطالبة
ALTER TABLE "StudentAttendance" ADD COLUMN "distinguished" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "makeup" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "late" BOOLEAN NOT NULL DEFAULT false;
