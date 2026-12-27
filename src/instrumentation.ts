// The director process owns one long-polling client. Never poll from CRM, builds or the secondary listener.
export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NEXT_PHASE !== "phase-production-build" &&
    process.env.RURIK_SURFACE === "director" &&
    process.env.RURIK_DIRECTOR_BOT_POLLING !== "0"
  ) {
    const { startDirectorBot } = await import("./server/director-telegram");
    startDirectorBot();
  }
}
