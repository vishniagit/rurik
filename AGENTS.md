<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Рюрик — правила проекта

Рюрик — PWA для небольшой команды: CRM с карточками клиентов, почта (IMAP/SMTP существующих ящиков), документы, календарь, «Разбор входящих» с AI (Claude API), Telegram-бот. Работает на CompDeb (Debian 13), доступ только из WireGuard VPN 10.77.0.0/24. План — `docs/PLAN.md`, задания по этапам — `docs/briefs/`.

## Стек (не менять без решения в брифе)
- Next.js 16 App Router + TypeScript strict, React 19. Перед кодом читай нужный раздел в `node_modules/next/dist/docs/` (см. блок выше): в Next 16 `middleware` → `proxy.ts`, `cacheComponents` включён.
- Tailwind v4 + shadcn/ui (Radix), иконки lucide-react, темы next-themes.
- Postgres 17 + Drizzle ORM (`postgres` driver), миграции drizzle-kit в `drizzle/`, схема в `src/db/schema/`.
- Better Auth (email+пароль), роли `admin` | `manager`.
- Redis + BullMQ для фоновых задач (worker — отдельный процесс, `src/worker/`).
- Тесты: Vitest (unit), Playwright (e2e).

## Команды
- Сервисы: `docker compose -f compose.dev.yaml --env-file .env up -d` (Postgres :5432, Redis :6379 на 127.0.0.1).
- `pnpm dev` (слушает 0.0.0.0:3000, открывается в VPN по http://10.77.0.14:3000), `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm e2e`, `pnpm db:generate`, `pnpm db:migrate`.

## Правила
- Интерфейс полностью на русском. Даты/числа — локаль `ru-RU`, часовой пояс `Europe/Moscow`.
- Серверные компоненты по умолчанию; мутации — Server Actions или route handlers с проверкой сессии и роли на сервере. Ввод валидируется Zod.
- Каждая таблица с данными клиентов — с `created_at`, `updated_at`, `created_by`; удаление — мягкое (`deleted_at`), где это данные пользователей.
- Секреты только в `.env` (не в git, не в логах, не в отчётах). `.env` не редактировать — новые переменные добавлять в `.env.example` и упоминать в отчёте.
- Не коммитить: коммиты делает приёмщик после проверки. Отчёт о пакете — `docs/reports/<пакет>.md`: что сделано, как проверено (вывод команд), открытые вопросы.
- Перед сдачей должны проходить `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm e2e`.
- Дизайн: следуй `docs/DESIGN.md` (создаётся в P0). Доступность WCAG 2.2 AA, мобильная вёрстка с 360px.
