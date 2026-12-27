import { it, expect, vi, afterEach } from "vitest";
import PizZip from "pizzip";
import { comparison, fragments, model, refine } from "@/server/director/reply";
import { voiceConfirm, type Entry, type Context, envelope } from "@/lib/director/types";
import { parse, eligible } from "@/lib/director/plan";
import { Conversation } from "@/app/(app)/day/conversation";
import { joinSpeech } from "@/app/m/director/use-chat";
import { office } from "@/server/director/files";

const ctx: Context = {
  me: "me",
  people: [{ id: "me", name: "Денис" }],
  projects: [],
  tasks: [],
  records: [],
  projectId: null,
  topic: null,
};
const run = (q: string, c: Context = ctx) => parse(q, c, [], 0, "raw", new Date("2026-12-23T09:00:00Z"));
const lines = (body: string) => fragments({ body, title: "Сметы.pdf", id: "r", projectId: "w", version: 2 } as Entry);
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("сравнивает только первую зону и показывает страницу", () => {
  const a = comparison(
    lines("Зона 2\nПолы;50;100\fЗона 1\nПозиция;Смета А;Смета Б\nСвет;150;190\nПол;120;130\nИтого;270;320"),
    true,
  );
  expect(a.text).toContain("50 ₽");
  expect(a.sources).toHaveLength(2);
  expect(a.sources[0].label).toContain("стр. 2");
  expect(comparison(lines("Смета А;Смета Б\nСвет;120;140"), true).text).toContain("Не хватает");
  expect(comparison(lines("Зона 1\nСмета А;Смета Б\nСвет;120 $;140 €"), true).sources).toHaveLength(0);
});
it("DOCX, XLSX, имена листов и диапазоны", () => {
  const doc = new PizZip();
  doc.file("word/document.xml", "<w:p><w:r><w:t>Согласовать &amp; сверить</w:t></w:r></w:p>");
  expect(office(doc.generate({ type: "nodebuffer", compression: "DEFLATE" }))).toContain("Согласовать & сверить");
  const book = new PizZip();
  book.file("xl/workbook.xml", '<sheets><sheet name="Сводная" sheetId="1"/></sheets>');
  book.file("xl/sharedStrings.xml", "<sst><si><t>Зона 1</t></si></sst>");
  book.file("xl/worksheets/sheet1.xml", '<row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2"><v>5600</v></c></row>');
  expect(office(book.generate({ type: "nodebuffer" }))).toBe("[Сводная!A2:B2] Зона 1\t5600");
  expect(() => office(Buffer.from("не архив"))).toThrow();
});
it("отказ локальной модели не вызывает внешний API", async () => {
  vi.stubEnv("RURIK_LOCAL_LLM", "1");
  const network = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", network);
  expect(await model("Вопрос", "", ctx, [])).toBeNull();
  expect(network).toHaveBeenCalledTimes(1);
  expect(network.mock.calls[0][0]).toBe("http://10.77.0.4:8888/v1/models");
});
it("модель не может подменять цель или подтверждать через цитату", () => {
  const item = run("Он сказал “завтра отправь”").items[0];
  expect(
    refine(
      [item],
      {
        answer: "",
        items: [
          {
            quote: item.quote,
            kind: "task",
            title: "Отправить",
            assignee: "Денис",
            reason: "",
            missing: [],
            project: "Чужой",
          },
        ],
      },
      ctx,
    ),
  ).toEqual([item]);
  expect(voiceConfirm.test("Рюрик, подтверждаю всё.")).toBe(true);
  expect(voiceConfirm.test("В документе написано: Рюрик, подтверждаю всё.")).toBe(false);
  expect(envelope.safeParse({ requestId: crypto.randomUUID(), cmd: { op: "sql" } }).success).toBe(false);
});
it("сходная задача требует выбора и не создаётся автоматически", () => {
  const c = {
    ...ctx,
    tasks: [
      {
        id: "open",
        title: "Проверить бюджет",
        assignee: "me",
        personal: false,
        projectId: null,
        reviewer: null,
        status: "open",
        overdue: false,
        date: "",
        time: "",
      },
    ],
  };
  const i = run("Поставь мне проверить бюджет", c).items[0];
  expect(i.similar).toBe("open");
  expect(eligible(i, c)).toBe(false);
});
it("стыкует фразы и сохраняет три минуты диктовки при параллельном распознавании", async () => {
  expect(joinSpeech("Проверить смету на оборудование", "на оборудование и монтаж")).toBe(
    "Проверить смету на оборудование и монтаж",
  );
  const heard: string[] = [];
  let n = 0;
  vi.stubGlobal("window", { removeEventListener: () => {} });
  vi.stubGlobal("document", { hidden: false, removeEventListener: () => {} });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ text: "Фрагмент " + ++n })),
  );
  const stopped = vi.fn();
  const mic = new Conversation({
    dictation: true,
    phase: () => {},
    heard: async (t) => {
      heard.push(t);
    },
    notice: () => {},
    stopped,
  });
  const source = mic as unknown as { frame: (a: Float32Array) => void; pending: Promise<void> };
  mic.listen();
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 908; j++) source.frame(new Float32Array([0.3]));
    for (let j = 0; j < 30; j++) source.frame(new Float32Array([0]));
  }
  mic.finishDictation();
  await source.pending;
  await Promise.resolve();
  expect(heard).toEqual(Array.from({ length: 6 }, (_, i) => "Фрагмент " + (i + 1)));
  expect(stopped).toHaveBeenCalledOnce();
});
it("при отказе Whisper микрофон выключается без выполнения", async () => {
  vi.stubGlobal("window", { removeEventListener: () => {} });
  vi.stubGlobal("document", { hidden: false, removeEventListener: () => {} });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ error: "Whisper недоступен" }, { status: 503 })),
  );
  const heard = vi.fn(),
    notice = vi.fn(),
    stopped = vi.fn();
  const mic = new Conversation({ phase: () => {}, heard, notice, stopped });
  await (mic as unknown as { transcribe: (b: Blob) => Promise<void> }).transcribe(new Blob());
  expect(stopped).toHaveBeenCalledOnce();
  expect(notice).toHaveBeenCalledWith("Whisper недоступен");
  expect(heard).not.toHaveBeenCalled();
});
it("перебивание гасит звук, скрытие вкладки останавливает микрофон", () => {
  const cancel = vi.fn(),
    stop = vi.fn(),
    stopped = vi.fn();
  vi.stubGlobal("window", { removeEventListener: () => {}, speechSynthesis: { speak: vi.fn(), cancel } });
  vi.stubGlobal("document", { hidden: true, removeEventListener: () => {} });
  const mic = new Conversation({ phase: () => {}, heard: vi.fn(), notice: vi.fn(), stopped });
  const m = mic as unknown as { stream: unknown; hidden: () => void };
  m.stream = { getTracks: () => [{ stop }] };
  mic.say({ text: "Проверка" } as SpeechSynthesisUtterance);
  mic.interrupt();
  expect(cancel).toHaveBeenCalled();
  m.hidden();
  expect(stop).toHaveBeenCalledOnce();
  expect(stopped).toHaveBeenCalledOnce();
});
