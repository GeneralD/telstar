// NDJSON line stream reader — the container listener's progress channel.
// Bounded line size: the stream is external input, so a runaway peer can't
// grow an unbounded buffer (external-input discipline).
const MAX_LINE_BYTES = 64 * 1024;

export async function* ndjsonLines(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<unknown, void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    // Sequential by design: a stream reader can only consume in order.
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      if (buffer.length > MAX_LINE_BYTES && !buffer.includes("\n"))
        throw new Error("ndjson line exceeds 64KiB");
      let cut = buffer.indexOf("\n");
      while (cut >= 0) {
        const line = buffer.slice(0, cut);
        buffer = buffer.slice(cut + 1);
        if (line.trim()) yield JSON.parse(line);
        cut = buffer.indexOf("\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) yield JSON.parse(buffer);
  } finally {
    reader.releaseLock();
  }
}
