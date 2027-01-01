import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchSecret } from "./api";

const id = "public-id-01";
const payload = {
  id, ciphertext: "test-ciphertext", iv: "test-iv", expiresAt: 1_900_000_000_000,
  viewCount: 1, maxViews: 2, burned: false,
};
const read = () => fetchSecret(id, new AbortController().signal);

afterEach(() => vi.unstubAllGlobals());

describe("explicit reveal", () => {
  it("sends only an independent attempt for each activation", async () => {
    const request = vi.fn<typeof fetch>(async () => Response.json(payload));
    vi.stubGlobal("fetch", request);
    expect(await read()).toEqual({kind:"ok",data:payload});
    expect(await read()).toEqual({kind:"ok",data:payload});
    expect(request).toHaveBeenCalledTimes(2);
    const attempts = request.mock.calls.map(([url, options]) => {
      expect(url).toBe("/api/secrets/" + id + "/reveal");
      expect(options).toMatchObject({
        method: "POST", credentials: "omit", mode: "same-origin", cache: "no-store",
        redirect: "error", referrerPolicy: "no-referrer",
      });
      expect(options?.body).toBeUndefined();
      const value = new Headers(options?.headers).get("X-SecretDrop-Reveal");
      expect(value).toMatch(/^[A-Za-z0-9_-]{22}$/);
      return value;
    });
    expect(attempts[0]).not.toBe(attempts[1]);
  });

  it.each([
    [200, "counted", '{"ciphertext":', "lost"],
    [200, "", '{"ciphertext":', "error"],
    [200, "counted", JSON.stringify({...payload,id:"different-id"}), "lost"],
    [200, "counted", JSON.stringify({...payload,burned:true}), "lost"],
    [200, "counted", JSON.stringify({...payload,viewCount:0}), "lost"],
    [200, "counted", "null", "lost"],
    [409, "counted", "", "lost"],
    [409, "", "", "error"],
    [429, "not-counted", "", "limited"],
    [429, "", "", "error"],
    [502, "", "", "error"],
    [404, "", "<html>Proxy</html>", "error"],
    [410, "", '{"error":"Secret expired"}', "expired"],
    [410, "", '{"error":"Secret already burned"}', "burned"],
  ] as const)("handles %i %s responses without a second fetch", async (status,mark,body,kind) => {
    const request = vi.fn(async () => new Response(body, {
      status, headers: { "X-SecretDrop-Read": mark },
    }));
    vi.stubGlobal("fetch",request);
    expect(await read()).toEqual({kind});
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    [200, "counted", "1", "lastLost"],
    [409, "counted", "1", "lastLost"],
    [409, "counted", "", "lost"],
    [502, "counted", "1", "error"],
    [200, "", "1", "error"],
    [200, "counted", "0", "lost"],
  ] as const)("uses final receipts only on confirmed responses %i %s %s", async (status, marker, last, kind) => {
    const counted = vi.fn();
    const request = vi.fn(async () => new Response("{", {
      status, headers: { "X-SecretDrop-Read": marker, "X-SecretDrop-Last": last },
    }));
    vi.stubGlobal("fetch", request);
    expect(await fetchSecret(id, new AbortController().signal, counted)).toEqual({kind});
    expect(request).toHaveBeenCalledTimes(1);
    if (kind === "error") expect(counted).not.toHaveBeenCalled();
    else expect(counted).toHaveBeenCalledWith(kind);
  });

  it("records a confirmed final read before an interrupted body settles", async () => {
    const source = new ReadableStream<Uint8Array>({ start(controller) { controller.error(new Error("interrupted")); } });
    const receipt = vi.fn();
    vi.stubGlobal("fetch", async () => new Response(source, {
      headers: { "X-SecretDrop-Read": "counted", "X-SecretDrop-Last": "1" },
    }));
    expect(await fetchSecret(id, new AbortController().signal, receipt)).toEqual({kind:"lastLost"});
    expect(receipt).toHaveBeenCalledWith("lastLost");
  });

  it("never retries after a transport failure", async () => {
    const request = vi.fn().mockRejectedValue(new TypeError("connection interrupted"));
    vi.stubGlobal("fetch",request);
    await expect(read()).rejects.toThrow("connection interrupted");
    expect(request).toHaveBeenCalledTimes(1);
  });
});
