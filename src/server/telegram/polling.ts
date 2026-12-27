import type { Bot } from "grammy";

type Settings = { token: string | null; proxy: string | null };
type Binding = Settings & { client: Bot; ready: boolean; ended: boolean };

/** The worker calls sync every 30s. grammY retries temporary failures inside start();
 * a settled start() instead needs a new polling loop, even if the settings did not change. */
export class TeamPolling {
  private current: Binding | null = null;
  private syncing: Promise<void> | null = null;

  constructor(
    private readonly read: () => Promise<Settings>,
    private readonly build: (token: string, proxy: string | null) => Bot,
    private readonly menu: (bot: Bot) => Promise<void>,
  ) {}

  /** Outbound jobs must still attempt delivery while polling is reconnecting. */
  get client() {
    return this.current?.client ?? null;
  }

  get running() {
    return this.current?.ready ? this.current.client : null;
  }

  sync() {
    this.syncing ??= this.update().finally(() => { this.syncing = null; });
    return this.syncing;
  }

  private async update() {
    const { token, proxy } = await this.read();
    const previous = this.current;
    if (previous && !previous.ended && previous.token === token && previous.proxy === proxy) return;
    this.current = null;
    if (previous?.client.isRunning()) await previous.client.stop().catch(() => undefined);
    if (!token) return;
    const binding = { token, proxy, client: this.build(token, proxy), ready: false, ended: false };
    this.current = binding;
    void this.poll(binding);
  }

  private async poll(binding: Binding) {
    try {
      // grammY calls deleteWebhook during start. Never detach another service's webhook.
      const hook = await binding.client.api.getWebhookInfo();
      if (this.current !== binding) return;
      if (hook.url !== "") {
        console.warn("Telegram: приём сообщений остановлен, проверьте webhook бота сотрудников.");
        return;
      }
      await binding.client.start({
        drop_pending_updates: false,
        allowed_updates: ["message", "edited_message", "callback_query"],
        onStart: () => {
          if (this.current !== binding) return;
          binding.ready = true;
          // A slow Telegram menu update must not block processing incoming messages.
          void this.menu(binding.client).catch(() => console.warn("Telegram: не удалось обновить меню."));
        },
      });
    } catch (error) {
      if (this.current === binding) {
        const code = (error as { error_code?: unknown } | null)?.error_code;
        const cause = code === 409 ? "конфликт с другим обработчиком" : code === 401 ? "токен отклонён" : "ошибка связи";
        console.warn(`Telegram: ${cause}, повтор при следующей проверке.`);
      }
    } finally {
      binding.ready = false;
      binding.ended = true;
    }
  }
}
