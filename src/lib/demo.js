// Demo mode: a transcript (and canned verdict) from a text file instead of the
// microphone, so the full flow runs with zero keys and no Tamil speaker present.

let cache = null;

export async function loadDemoCase(index, live = false) {
  if (!cache) {
    const res = await fetch('/demo/transcripts.json');
    cache = await res.json();
  }
  const i = ((index % cache.length) + cache.length) % cache.length;
  return { ...cache[i], live };
}
