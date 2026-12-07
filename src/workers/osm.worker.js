/**
 * Off-main-thread OSM gzip loader & JSON parser.
 * Fetches /data/jakpus.json.gz, decompresses via DecompressionStream('gzip'), and parses JSON
 * off the main thread so startup stays responsive across desktop and mobile browsers.
 */
async function gunzipToText(buf) {
  const u8 = new Uint8Array(buf);
  const isGz = u8.length >= 2 && u8[0] === 0x1f && u8[1] === 0x8b;
  if (!isGz) return new TextDecoder().decode(u8);
  const ds = new DecompressionStream('gzip');
  const stream = new Blob([buf]).stream().pipeThrough(ds);
  return new Response(stream).text();
}

self.onmessage = async (ev) => {
  const t0 = performance.now();
  try {
    const { url } = ev.data || {};
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
    const tFetch = performance.now();
    const buf = await res.arrayBuffer();
    const text = await gunzipToText(buf);
    const tDecomp = performance.now();
    const data = JSON.parse(text);
    const tParse = performance.now();
    self.postMessage({
      ok: true,
      data,
      metrics: {
        fetchMs: Math.round(tFetch - t0),
        decompMs: Math.round(tDecomp - tFetch),
        parseMs: Math.round(tParse - tDecomp),
        totalMs: Math.round(tParse - t0),
      },
    });
  } catch (err) {
    self.postMessage({ ok: false, error: err?.message || String(err) });
  }
};
