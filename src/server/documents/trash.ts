import { rm } from "node:fs/promises";
import { and, eq, isNotNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { billingDoc, document, documentVersion } from "@/db/schema";
import { getSetting } from "@/lib/settings/store";
import { derivedPath, storageAvailable, storagePath } from "./storage";

/** Delete a file from the trash for good. Files of invoices and acts are financial records and stay. */
export async function purgeDocument(id: string) {
  const [d] = await db.select({ id: document.id }).from(document).where(and(eq(document.id, id), isNotNull(document.deletedAt)));
  if (!d || !storageAvailable()) return false;
  const [bill] = await db.select({ id: billingDoc.id }).from(billingDoc).where(eq(billingDoc.documentId, id)).limit(1);
  if (bill) return false;
  const versions = await db.select({ key: documentVersion.storageKey }).from(documentVersion).where(eq(documentVersion.documentId, id));
  await db.delete(document).where(eq(document.id, id));
  for (const v of versions) await rm(storagePath(v.key), { force: true });
  await rm(derivedPath(id, "thumb.webp"), { force: true });
  await rm(derivedPath(id, "preview.pdf"), { force: true });
  return true;
}

/** Daily: what has been in the trash longer than allowed. */
export async function purgeExpired() {
  const { trashDays } = (await getSetting("documents")).value;
  if (!trashDays) return { purged: 0 };
  const rows = await db.select({ id: document.id }).from(document)
    .where(and(isNotNull(document.deletedAt), lt(document.deletedAt, sql`now() - make_interval(days => ${trashDays})`))).limit(1000);
  let purged = 0;
  for (const r of rows) if (await purgeDocument(r.id)) purged++;
  return { purged };
}
