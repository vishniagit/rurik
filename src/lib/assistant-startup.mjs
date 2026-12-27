// Set the temporary default before Next or dotenv can load an older .env.
// An explicit launch setting takes precedence. Keep the isolated E2E provider intact.
if (process.env.RYURIK_E2E !== "1") process.env.RURIK_LOCAL_LLM ??= "paused";
