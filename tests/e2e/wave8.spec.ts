import { rmSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { TEST_FILES } from "../../playwright.config";
import { login, logout } from "./helpers";

const AI_KEY = "sk-ant-test-key-0123456789abcdefghij";
const MOVED = "/srv/ryurik/storage-e2e";

async function newClient(page: Page, name: string, inn?: string) {
  await page.goto("/clients");
  await page.getByRole("button", { name: "Контрагент", exact: true }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Название", { exact: true }).fill(name);
  if (inn) await d.getByLabel("ИНН").fill(inn);
  await d.getByRole("button", { name: "Создать" }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  return page.url();
}

const upload = async (page: Page, query: Record<string, string>, body: string | Buffer, type = "text/plain") => {
  const res = await page.request.post(`/api/documents/upload?${new URLSearchParams(query)}`, { data: body, headers: { "content-type": type } });
  return { status: res.status(), json: (await res.json()) as { id?: string; error?: string } };
};

const filing = (page: Page) => page.getByTestId("filing");

async function opened(page: Page, id: string, check: () => Promise<void>) {
  await expect(async () => {
    await page.goto(`/documents/${id}`);
    await check();
  }).toPass({ timeout: 60_000 });
}

test("client folders: files find their client by text and digest, suggestions, rights, trash, limits, moving storage", async ({ page }) => {
  test.setTimeout(400_000);
  const stamp = Date.now() % 100_000;
  const vega = `ООО Папочная Вега ${stamp}`;
  const sirius = `ООО Сириус Архивный ${stamp}`;
  const inn = `50${String(Date.now()).slice(-8)}`;
  await login(page);
  await page.goto("/settings/integrations");
  await page.getByLabel("API-ключ").fill(AI_KEY);
  await page.locator("form").filter({ has: page.getByLabel("API-ключ") }).getByRole("button", { name: "Сохранить и проверить" }).click();
  await expect(page.getByText(/Ключ работает, модель/)).toBeVisible({ timeout: 15_000 });
  const vegaUrl = await newClient(page, vega, inn);
  await newClient(page, sirius);

  // 1. ИНН in the text: linked without asking. 2. Claude is sure. 3. Claude is not sure: a suggestion.
  const byInn = (await upload(page, { filename: "скан-1.txt" }, `Реквизиты стороны: ИНН ${inn}. Прочие условия.`)).json.id!;
  const bySense = (await upload(page, { filename: "заметки.txt" }, `Обсуждали воронку. Про клиента: ООО Сириус. точно.`)).json.id!;
  const unsure = (await upload(page, { filename: "черновик.txt" }, `Набросок. Про клиента: ООО Сириус. неуверен.`)).json.id!;
  await opened(page, byInn, async () => {
    await expect(filing(page)).toContainText(`в тексте ИНН ${inn}`, { timeout: 2000 });
    await expect(page.getByRole("link", { name: `Клиент: ${vega}` })).toBeVisible({ timeout: 2000 });
  });
  await opened(page, bySense, async () => {
    await expect(filing(page)).toContainText("Клиент определён автоматически (Claude)", { timeout: 2000 });
    await expect(filing(page)).toContainText("Сводка файла для проверки.", { timeout: 2000 });
    await expect(page.getByRole("link", { name: `Клиент: ${sirius}` })).toBeVisible({ timeout: 2000 });
  });
  await opened(page, unsure, async () => expect(filing(page)).toContainText(`Похоже на «${sirius}»`, { timeout: 2000 }));
  await page.goto("/documents?folder=suggested");
  await page.getByTestId("suggestion").filter({ hasText: "черновик.txt" }).getByRole("button", { name: "Да, это он" }).click();
  await expect(page.getByText("Файл привязан к клиенту")).toBeVisible();

  // Folders: «Клиенты» → client → subfolder chosen by the digest.
  await page.goto("/documents");
  await page.getByRole("button", { name: "Клиенты" }).click();
  await page.getByTestId("client-folder").filter({ hasText: sirius }).click();
  await expect(page.getByRole("group", { name: "Подпапки" }).getByRole("button", { name: /Материалы/ })).toBeVisible();
  await expect(page.getByTestId("doc-заметки.txt")).toBeVisible();
  await expect(page.getByTestId("doc-черновик.txt")).toBeVisible();
  await page.goto(vegaUrl);
  await page.getByRole("tab", { name: /Документы/ }).click();
  await expect(page.getByRole("link", { name: "Папка клиента →" })).toBeVisible();

  // Rights: Sirius's folder for admins only — a manager sees neither the folder nor the files.
  await page.goto("/settings/users");
  const email = `docs-${Date.now()}@ryurik.local`;
  await page.getByRole("button", { name: "Добавить" }).click();
  await page.getByLabel("Имя").fill("Архивариус");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Создать" }).click();
  const password = (await page.getByTestId("secret-password").textContent())!.trim();
  await page.getByRole("button", { name: "Готово" }).click();
  await page.goto("/documents");
  await page.getByRole("button", { name: "Клиенты" }).click();
  await page.getByTestId("client-folder").filter({ hasText: sirius }).click();
  await page.getByRole("button", { name: "Доступ", exact: true }).click();
  await page.getByRole("radio", { name: "Только администраторы" }).check();
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByRole("button", { name: "Доступ: ограничен" })).toBeVisible();
  await logout(page);
  await login(page, email, password);
  await page.goto("/documents");
  await expect(page.getByTestId("doc-скан-1.txt")).toBeVisible();
  await expect(page.getByTestId("doc-заметки.txt")).toHaveCount(0);
  expect((await page.goto(`/documents/${bySense}`))!.status()).toBe(404);
  expect((await page.request.get(`/api/documents/${bySense}/file`)).status()).toBe(404);
  expect((await upload(page, { filename: "новая.txt", documentId: bySense }, "подмена")).status).toBe(403);

  // Limit: 1 MB for this person.
  await logout(page);
  await login(page);
  await page.goto("/settings/documents");
  await page.getByLabel("Личный лимит, МБ: Архивариус").fill("1");
  await page.getByRole("button", { name: "Сохранить лимиты" }).click();
  await expect(page.getByText("Лимиты и срок корзины сохранены")).toBeVisible();
  await logout(page);
  await login(page, email, password);
  const big = await upload(page, { filename: "большой.bin" }, Buffer.alloc(2 * 1024 * 1024, 1), "application/octet-stream");
  expect(big.status).toBe(413);
  expect(big.json.error).toContain("лимит хранилища");

  // Trash: delete, restore, delete for good.
  await logout(page);
  await login(page);
  await page.goto(`/documents/${byInn}`);
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Удалить документ" }).click();
  await expect(page).toHaveURL(/\/documents$/);
  await page.goto("/documents/trash");
  await page.getByTestId("trash-row").filter({ hasText: "скан-1.txt" }).getByRole("button", { name: "Восстановить" }).click();
  await expect(page.getByText("Документ восстановлен")).toBeVisible();
  await page.goto(`/documents/${byInn}`);
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Удалить документ" }).click();
  await expect(page).toHaveURL(/\/documents$/);
  await page.goto("/documents/trash");
  page.once("dialog", (d) => void d.accept());
  await page.getByTestId("trash-row").filter({ hasText: "скан-1.txt" }).getByRole("button", { name: "Навсегда" }).click();
  await expect(page.getByText("Удалено окончательно: 1")).toBeVisible();

  // Moving the storage: copied, checked, switched; files keep opening, new ones go to the new place.
  await page.goto("/settings/documents");
  await page.getByLabel("Перенести файлы в другую папку или на другой диск").fill("/etc/ryurik");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Перенести", exact: true }).click();
  await expect(page.getByText("Папка должна быть в", { exact: false }).first()).toBeVisible();
  await page.getByLabel("Перенести файлы в другую папку или на другой диск").fill(MOVED);
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Перенести", exact: true }).click();
  try {
    await expect(async () => {
      await page.goto("/settings/documents");
      await expect(page.getByTestId("move-state")).toContainText("Файлы перенесены", { timeout: 2000 });
    }).toPass({ timeout: 60_000 });
    await expect(page.getByTestId("storage-dir")).toHaveText(MOVED);
    expect((await page.request.get(`/api/documents/${bySense}/file`)).status()).toBe(200);
    const after = (await upload(page, { filename: "после-переноса.txt" }, "новый файл")).json.id!;
    expect(await (await page.request.get(`/api/documents/${after}/file`)).text()).toBe("новый файл");
  } finally {
    // Later specs use the usual folder again.
    rmSync(`${TEST_FILES}.location`, { force: true });
  }
});

test("a consultation's materials land in the client folder", async ({ page }) => {
  test.setTimeout(180_000);
  await login(page);
  const name = `ИП Материалов ${Date.now() % 100_000}`;
  const url = await newClient(page, name);
  await page.getByTestId("client-consulting").getByRole("button", { name: "Записать" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Тема").fill("Разбор материалов");
  await d.getByRole("button", { name: "Записать" }).click();
  await page.getByTestId("client-consulting").getByRole("link", { name: /Разбор материалов/ }).click();
  const files = page.getByTestId("consultation-files");
  await files.locator('input[type="file"]').first().setInputFiles({ name: "план.txt", mimeType: "text/plain", buffer: Buffer.from("план работ") });
  await expect(files.getByRole("link", { name: /план\.txt/ })).toBeVisible({ timeout: 30_000 });
  await expect(async () => {
    await page.goto(url);
    await page.getByRole("tab", { name: /Документы/ }).click();
    await expect(page.getByRole("link", { name: /план\.txt.*Консультации/ })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 60_000 });
});
