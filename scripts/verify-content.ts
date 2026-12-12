import "dotenv/config";
import { readFileSync } from "fs";
import { join } from "path";
import { createHash } from "crypto";
import { db } from "../src/lib/db";

function sha(s: string) {
  return createHash("sha256").update(s).digest("hex");
}

async function main() {
  const dir = join(__dirname, "..", "backups", process.argv[2]);

  const liveSettings = await db.appSettings.findUnique({ where: { id: "main" } });
  const exportedSettings = JSON.parse(readFileSync(join(dir, "appSettings.json"), "utf-8"))[0];
  console.log("appSettings.logoUrl length live/exported:", liveSettings?.logoUrl?.length ?? 0, exportedSettings?.logoUrl?.length ?? 0);
  console.log("appSettings.logoUrl hash match:", sha(liveSettings?.logoUrl ?? "") === sha(exportedSettings?.logoUrl ?? ""));

  const liveUsersWithAvatar = await db.user.findMany({ where: { avatarUrl: { not: null } }, select: { id: true, avatarUrl: true } });
  const exportedUsers = JSON.parse(readFileSync(join(dir, "user.json"), "utf-8"));
  let allMatch = true;
  for (const u of liveUsersWithAvatar) {
    const exported = exportedUsers.find((x: any) => x.id === u.id);
    const match = sha(exported?.avatarUrl ?? "") === sha(u.avatarUrl ?? "");
    if (!match) {
      allMatch = false;
      console.log(`❌ avatarUrl mismatch for user ${u.id}: live len=${u.avatarUrl?.length}, exported len=${exported?.avatarUrl?.length}`);
    }
  }
  console.log(`\nمستخدمين عندهم صورة: ${liveUsersWithAvatar.length}, كلهم مطابقين بالضبط (hash):`, allMatch);

  const liveTracks = await db.track.findMany({ where: { imageUrl: { not: null } }, select: { id: true, imageUrl: true } });
  const exportedTracks = JSON.parse(readFileSync(join(dir, "track.json"), "utf-8"));
  let tracksMatch = true;
  for (const t of liveTracks) {
    const exported = exportedTracks.find((x: any) => x.id === t.id);
    if (sha(exported?.imageUrl ?? "") !== sha(t.imageUrl ?? "")) tracksMatch = false;
  }
  console.log(`مسارات عندها صورة: ${liveTracks.length}, كلها مطابقة (hash):`, tracksMatch);

  await db.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
