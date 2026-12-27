/** Sends something slow, and passes on each step as it arrives. Gives back what came out, or throws words to show. */
export async function follow<S, T>(path: string, body: object, step: (s: S) => void): Promise<T> {
  const lost = "The connection dropped. Check it, then try again.";
  let res: Response;
  try {
    res = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error(lost);
  }
  if (!res.ok || !res.body) {
    const said = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(said?.error ?? "That did not work. Please try again.");
  }
  const reader = res.body.getReader(),
    words = new TextDecoder();
  let left = "";
  for (;;) {
    const part = await reader.read().catch(() => {
      throw new Error(lost);
    });
    left += words.decode(part.value, { stream: !part.done });
    const lines = left.split("\n");
    left = lines.pop()!;
    for (const line of lines) {
      if (!line) continue;
      const x = JSON.parse(line) as { step?: S; done?: T; error?: string };
      if (x.error) throw new Error(x.error);
      if (x.step !== undefined) step(x.step);
      if ("done" in x) return x.done as T;
    }
    if (part.done) throw new Error(lost);
  }
}
