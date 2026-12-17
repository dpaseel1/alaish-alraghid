-- حلقات مسارات التفسير تُصنَّف "تفسير" (منفصلة عن البرامج الأخرى)
UPDATE "Halaqa" SET "kind" = 'TAFSIR' WHERE "trackId" IN (SELECT "id" FROM "Track" WHERE "type" = 'TAFSIR');
