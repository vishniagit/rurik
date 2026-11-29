import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { telegramAccount, telegramLinkCode } from "@/db/schema";

/** Pending links and invitations stop working. */
export async function dropTelegramCodes(userId: string) {
  await db.delete(telegramLinkCode).where(eq(telegramLinkCode.userId, userId));
}

/** The person's Telegram can no longer sign in or act as them. */
export async function dropTelegram(userId: string) {
  await dropTelegramCodes(userId);
  await db.delete(telegramAccount).where(eq(telegramAccount.userId, userId));
}
