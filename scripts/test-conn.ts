import { db } from "@/lib/db";

async function main() {
  const start = Date.now();
  const result = await db.$queryRaw`SELECT 1 as ok`;
  console.log("Connection OK:", result, "in", Date.now() - start, "ms");
  await db.$disconnect();
}

main().catch((e) => {
  console.error("Connection FAILED:", e.message);
  process.exit(1);
});
