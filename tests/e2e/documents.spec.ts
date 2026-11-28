import { expect, test } from "@playwright/test";
import { login, SHOTS } from "./helpers";

test("upload a PDF, extract its text, find it by content, open preview", async ({ page }) => {
  await login(page);
  await page.goto("/documents");
  await page.getByTestId("file-input").setInputFiles("tests/fixtures/dogovor.pdf");
  await expect(page.getByTestId("doc-dogovor.pdf")).toBeVisible();

  // Worker extracts text; search by a word that only exists inside the PDF.
  await expect(async () => {
    await page.goto("/documents?q=пармезан");
    await expect(page.getByTestId("doc-dogovor.pdf")).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 60_000 });
  await expect(page.getByText(/«пармезан»/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/documents-search.png` });

  await page.getByTestId("doc-dogovor.pdf").click();
  await expect(page.getByRole("heading", { level: 1, name: "dogovor.pdf" })).toBeVisible();
  await expect(page.locator('iframe[title="dogovor.pdf"]')).toBeVisible();
  const res = await page.request.get(page.url().replace(/\/documents\//, "/api/documents/") + "/file");
  expect(res.ok()).toBe(true);
  expect(res.headers()["content-type"]).toContain("application/pdf");
  expect(res.headers()["content-disposition"]).toContain("attachment");
  await page.getByText(/символов — показать/).click();
  await expect(page.getByText(/Договор поставки № 17/)).toBeVisible();
});

test("scanned image is recognised (OCR) and can be linked to a folder", async ({ page }) => {
  await login(page);
  await page.goto("/documents");
  page.once("dialog", (d) => d.accept("Счета"));
  await page.getByRole("button", { name: "Новая папка" }).click();
  await page.getByRole("button", { name: "Счета", exact: true }).click();
  await expect(page).toHaveURL(/folder=/);
  await expect(page.getByText(/в папке «Счета»/)).toBeVisible();
  await page.getByTestId("file-input").setInputFiles("tests/fixtures/schet-scan.png");
  await expect(page.getByTestId("doc-schet-scan.png")).toBeVisible();
  await expect(async () => {
    await page.goto("/documents?q=оплате");
    await expect(page.getByTestId("doc-schet-scan.png")).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 90_000 });
  await page.goto("/documents");
  await expect(page.getByRole("button", { name: /^Счета/ }).first()).toContainText("1");
  await page.screenshot({ path: `${SHOTS}/documents-grid.png` });
});

test("unauthenticated file access is refused", async ({ request }) => {
  const r = await request.get("/api/documents/00000000-0000-0000-0000-000000000000/file", { maxRedirects: 0 });
  expect([307, 401]).toContain(r.status());
});
