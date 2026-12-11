import { beforeEach, describe, expect, it, vi } from "vitest";

const { apiUser, transcribe, whisperStatus } = vi.hoisted(() => ({
  apiUser: vi.fn(),
  transcribe: vi.fn(),
  whisperStatus: vi.fn(),
}));
vi.mock("@/server/api-auth", () => ({ apiUser }));
vi.mock("@/lib/settings/store", () => ({ getSetting: async () => ({ value: { whisperModel: "small", whisperDevice: "cpu" } }) }));
vi.mock("@/server/telegram/transcribe", () => ({ transcribe, whisperStatus, VoiceRecordingError: class extends Error {} }));

import { POST as inboxVoice } from "@/app/api/inbox/voice/route";
import { POST as leaderVoice } from "@/app/api/m/voice/route";
import { MAX_VOICE_BYTES } from "@/lib/voice/limits";

function recording(headers = { "content-type": "audio/ogg" }) {
  return new Request("http://localhost/api/inbox/voice", { method: "POST", headers, body: "recording" });
}

beforeEach(() => {
  vi.resetAllMocks();
  apiUser.mockResolvedValue({ role: "manager" });
  whisperStatus.mockReturnValue({ binary: true, model: true });
  transcribe.mockResolvedValue("  Согласовали смету. [музыка]   ");
});

describe("inbox dictation", () => {
  it("rejects anonymous and read-only users and keeps the leader route admin-only", async () => {
    apiUser.mockResolvedValueOnce(null).mockResolvedValueOnce({ role: "observer" });
    expect((await inboxVoice(recording())).status).toBe(401);
    expect((await inboxVoice(recording())).status).toBe(403);
    expect((await leaderVoice(recording())).status).toBe(403);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("returns cleaned, editable text to a manager", async () => {
    const result = await inboxVoice(recording());
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toBe("no-store");
    expect(await result.json()).toEqual({ text: "Согласовали смету." });
    expect(transcribe).toHaveBeenCalledOnce();
  });

  it("rejects unsupported and oversized requests, including without Content-Length", async () => {
    expect((await inboxVoice(recording({ "content-type": "text/plain" }))).status).toBe(415);
    const oversized = new Request("http://localhost/api/inbox/voice", { method: "POST", body: new Uint8Array(MAX_VOICE_BYTES + 1) });
    expect(oversized.headers.has("content-length")).toBe(false);
    expect((await inboxVoice(oversized)).status).toBe(413);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("reports missing Whisper without attempting recognition", async () => {
    whisperStatus.mockReturnValue({ binary: true, model: false });
    expect((await inboxVoice(recording())).status).toBe(503);
    expect(transcribe).not.toHaveBeenCalled();
  });
});
