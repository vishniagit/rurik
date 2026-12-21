import { afterEach, expect, it, vi } from "vitest";
import { localChat, resolveLocal } from "@/server/assistant/local-model";
import { wav } from "@/app/(app)/day/conversation";

afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
const base="http://10.77.0.4:8888/v1";
function setup() {
  vi.stubEnv("RURIK_LOCAL_LLM","1");
  vi.stubEnv("RURIK_LLM_TOKEN","");
  vi.stubEnv("RURIK_LLM_MODEL","");
  const http=vi.fn<typeof fetch>();
  vi.stubGlobal("fetch",http);
  return http;
}
it("sends the conversation only to the selected local server and refuses redirects",async()=>{
  const http=setup();
  http.mockResolvedValueOnce(Response.json({data:[{id:"embedding"},{id:"test-instruct"}]}))
      .mockResolvedValueOnce(new Response(null,{status:422}))
      .mockResolvedValueOnce(Response.json({choices:[{message:{content:'{"answer":"ok"}'}}]}));
  expect((await resolveLocal(true)).model).toBe("test-instruct");
  const result=await localChat([{role:"user",content:"Тест."}]);
  expect(result.text).toBe('{"answer":"ok"}');
  expect(http.mock.calls.map(c=>c[0])).toEqual([base+"/models",base+"/chat/completions",base+"/chat/completions"]);
  for(const [,opts] of http.mock.calls)expect(opts?.redirect).toBe("error");
});
it("does not use a cloud provider when the server is offline",async()=>{
  const http=setup();
  http.mockRejectedValue(new Error("offline"));
  await expect(resolveLocal(true)).rejects.toThrow("10.77.0.4");
  expect(http).toHaveBeenCalledTimes(1);
});
it("creates a 16-bit mono WAV at the microphone sample rate",async()=>{
  const blob=wav([Float32Array.of(0,0.5,-1)],48000);
  const bytes=new DataView(await blob.arrayBuffer());
  expect(blob.type).toBe("audio/wav");
  expect(bytes.byteLength).toBe(50);
  expect(bytes.getUint16(22,true)).toBe(1);
  expect(bytes.getUint32(24,true)).toBe(48000);
  expect(bytes.getUint32(40,true)).toBe(6);
  expect(bytes.getInt16(48,true)).toBe(-32767);
});
