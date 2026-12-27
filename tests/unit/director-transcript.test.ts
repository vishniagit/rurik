import { existsSync } from "node:fs";
import { readFile, truncate, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_MEETING_BYTES, MAX_MEETING_SECONDS, MAX_MEETING_TEXT } from "@/lib/director/transcript";
import { MAX_VOICE_SECONDS } from "@/lib/voice/limits";

// Keep real streaming, temporary files and validation. Only the local binaries and settings are simulated.
const fake = vi.hoisted(() => ({ run: vi.fn(), installed: true }));
vi.mock("@/lib/settings/store", () => ({
  getSetting: async () => ({ value: { whisperModel: "small", whisperDevice: "cpu" } }),
}));
vi.mock("node:child_process", () => ({ execFile: fake.run }));
vi.mock("node:fs", async importOriginal => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return {
    ...fs,
    existsSync: (path: string) => /(?:whisper-cli|ggml-small.bin|ffmpeg)(?:\.exe)?$/.test(path) ? fake.installed : fs.existsSync(path),
  };
});

import { transcribeMeeting } from "@/server/director/transcript";
import { transcribe } from "@/server/telegram/transcribe";

const request = (body: BodyInit | null = "sample", headers = {}, signal?: AbortSignal) =>
  new Request("http://localhost/api/director/transcript", {
    method: "POST", duplex: "half", headers: { "content-type": "audio/webm;codecs=opus", ...headers }, body, signal,
  } as RequestInit);

let duration: number;
let transcript: string;
let temporary: string[];
beforeEach(() => {
  duration = MAX_VOICE_SECONDS + 1;
  transcript = "  Утвердили план. \r\n[музыка]\r\nПоручи Ивану проверить договор.";
  temporary = [];
  fake.installed = true;
  fake.run.mockReset().mockImplementation(
    (bin: string, args: string[], _options: object, callback: (err?: unknown) => void) => {
      async function execute() {
        if (bin === "ffmpeg") {
          const wav = args.at(-1)!;
          temporary.push(dirname(wav));
          const original = args[args.indexOf("-i")+1];
          if (original !== "voice-input") {
            temporary.push(dirname(original));
            expect(await readFile(original,"utf8")).toBe("sample");
          }
          await writeFile(wav, "");
          await truncate(wav, duration * 32000 + 78);
        } else {
          await writeFile(args[args.indexOf("-of")+1]+".txt", transcript);
        }
      }
      void execute().then(() => callback(), callback);
    },
  );
});
afterEach(() => {
  for (const dir of temporary) expect(existsSync(dir)).toBe(false);
});

describe("Локальная расшифровка встречи", () => {
  it("оставляет текст для проверки, сохраняет строки и ограничивает оба процесса", async () => {
    const r = await transcribeMeeting(request());
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toContain("no-store");
    expect(await r.json()).toEqual({ text: "Утвердили план.\nПоручи Ивану проверить договор." });
    expect(fake.run).toHaveBeenCalledTimes(2);
    const [[,decode,ffmpeg],[,whisper,options]] = fake.run.mock.calls;
    expect(decode[decode.indexOf("-protocol_whitelist")+1]).toBe("file");
    expect(decode[decode.indexOf("-t")+1]).toBe(String(MAX_MEETING_SECONDS + 1));
    expect(whisper[whisper.indexOf("-t")+1]).toBe("4");
    expect(options.signal).toBe(ffmpeg.signal);
    expect(options.timeout).toBeGreaterThan(0);
    expect(temporary).toHaveLength(2);
  });
  it("различает лимиты встречи и короткой диктовки", async () => {
    await expect(transcribe("voice-input","small","cpu",{uploadedRecording:true})).rejects.toThrow("трёх минут");
    duration = MAX_MEETING_SECONDS + 1;
    const r = await transcribeMeeting(request());
    expect(r.status).toBe(422);
    expect((await r.json()).error).toContain("30 минут");
    expect(fake.run.mock.calls.map(x=>x[0])).toEqual(["ffmpeg","ffmpeg"]);
  });
  it("проверяет тип и длину до запуска локальных программ, в том числе без Content-Length", async () => {
    expect((await transcribeMeeting(request(null))).status).toBe(400);
    expect((await transcribeMeeting(request("sample",{"content-type":"text/plain"}))).status).toBe(415);
    expect((await transcribeMeeting(request("sample",{"content-length":"-2"}))).status).toBe(400);
    expect((await transcribeMeeting(request("sample",{"content-length":"12"}))).status).toBe(400);
    expect((await transcribeMeeting(request("sample",{"content-length":String(MAX_MEETING_BYTES + 1)}))).status).toBe(413);
    const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(MAX_MEETING_BYTES + 1)); c.close(); } });
    expect((await transcribeMeeting(request(stream))).status).toBe(413);
    expect(fake.run).not.toHaveBeenCalled();
  });
  it("не запускает распознавание без локальной модели", async () => {
    fake.installed = false;
    const r = await transcribeMeeting(request());
    expect(r.status).toBe(503);
    expect(fake.run).not.toHaveBeenCalled();
  });
  it("не выдаёт шум или обрезанный результат за расшифровку", async () => {
    transcript = "[Музыка]\n(шум)";
    expect((await transcribeMeeting(request())).status).toBe(422);
    transcript = "а".repeat(MAX_MEETING_TEXT + 1);
    expect((await transcribeMeeting(request())).status).toBe(422);
  });
  it("прерывает чтение запроса при отключении пользователя и освобождает очередь", async () => {
    const controller = new AbortController();
    const cancelled = vi.fn();
    const body = new ReadableStream({ cancel: cancelled });
    const pending = transcribeMeeting(request(body,{},controller.signal));
    expect((await transcribeMeeting(request())).status).toBe(429);
    await vi.waitFor(() => expect(body.locked).toBe(true));
    controller.abort();
    expect((await pending).status).toBe(499);
    expect(cancelled).toHaveBeenCalledOnce();
    expect(fake.run).not.toHaveBeenCalled();
  });
  it("отменяет обработку и не возвращает внутренние детали процесса", async () => {
    const controller = new AbortController();
    fake.run.mockImplementationOnce((_cmd,args,opts,done) => {
      temporary.push(dirname(args[args.indexOf("-i")+1]),dirname(args.at(-1)));
      opts.signal.addEventListener("abort",()=>done(new Error("secret path")));
      controller.abort();
    });
    const r = await transcribeMeeting(request("sample",{"content-type":"audio/mp4"},controller.signal));
    expect(r.status).toBe(499);
    expect(await r.text()).not.toContain("secret");
    expect(temporary).toHaveLength(2);
    expect((await transcribeMeeting(request())).status).toBe(200);
  });
});
