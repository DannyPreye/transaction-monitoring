import { afterEach, describe, expect, it, vi } from "vitest";
import { follow } from "@/lib/steps";
import { Refused } from "@/server/access";
import { inSteps } from "@/server/stream";

// It stops server code from reaching a browser. There is no browser here.
vi.mock("server-only", () => ({}));
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("slow work, reported in steps", () => {
  it("keeps the connection alive while nothing happens, and still gives the answer", async () => {
    vi.useFakeTimers();
    const res = inSteps<string, number>(async (say) => {
        say("Writing");
        await wait(35_000);
        return 7;
      }),
      raw = res.clone().text(),
      steps: string[] = [];
    vi.stubGlobal("fetch", async () => res);
    const answer = follow<string, number>("/anything", {}, (s) => steps.push(s));
    await vi.advanceTimersByTimeAsync(36_000);
    expect(await answer).toBe(7);
    expect(steps).toEqual(["Writing"]);
    expect(await raw).toBe('{"step":"Writing"}\n\n\n\n{"done":7}\n');
  });
  it("tells an expected problem in words, and hides an unexpected one", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {}),
      saying = (e: Error) =>
        inSteps(async () => {
          throw e;
        }).text();
    expect(await saying(new Refused("Type a question."))).toBe('{"error":"Type a question."}\n');
    expect(await saying(new Error("password=secret"))).toBe('{"error":"That did not work. Please try again."}\n');
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });
});
