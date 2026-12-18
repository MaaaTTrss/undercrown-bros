// UndercrownBros. Live-Helfer (Cloudflare Worker)
//
// Was macht diese Datei?
// Wenn jemand die Clan-Seite öffnet, fragt die Seite hier nach den aktuellen Daten.
// Dieser Helfer holt sie frisch von Clash Royale (über den RoyaleAPI-Proxy) und gibt
// sie an die Seite weiter. Der API-Schlüssel bleibt dabei hier geheim (Einstellung
// "CR_API_KEY" im Worker) und ist für Besucher der Seite nie sichtbar.
//
// Damit nicht jeder Seitenaufruf Clash Royale fragt, merkt sich der Helfer die
// Antwort 60 Sekunden lang. Supercell aktualisiert die Werte selbst nur alle paar
// Minuten, schneller geht es also ohnehin nicht.
//
// Der Helfer beantwortet nur Fragen zu unserem Clan, damit niemand den Schlüssel
// für andere Dinge missbrauchen kann.

const CLAN_TAG = '#C2C2V8C';
const API = 'https://proxy.royaleapi.dev/v1';
const CACHE_SECONDS = 60;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS, ...extra },
  });
}

async function api(path, key) {
  const res = await fetch(API + path, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${path} -> ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function fetchClan(key) {
  const tag = encodeURIComponent(CLAN_TAG);
  const [clan, members, current, log] = await Promise.all([
    api(`/clans/${tag}`, key),
    api(`/clans/${tag}/members?limit=50`, key),
    api(`/clans/${tag}/currentriverrace`, key).catch(() => null),
    api(`/clans/${tag}/riverracelog?limit=5`, key).catch(() => null),
  ]);
  return {
    fetchedAt: new Date().toISOString(),
    clan,
    members: members.items || [],
    current,
    log: log ? log.items || [] : [],
  };
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (request.method !== 'GET') return json({ error: 'Nur GET erlaubt' }, 405);
    if (!env.CR_API_KEY) return json({ error: 'CR_API_KEY fehlt im Worker' }, 500);

    // Gemerkte Antwort der letzten 60 Sekunden verwenden, wenn es eine gibt.
    const cache = caches.default;
    const cacheKey = new Request(new URL('/clan', request.url).toString());
    const hit = await cache.match(cacheKey);
    if (hit) return hit;

    try {
      const data = await fetchClan(env.CR_API_KEY);
      const res = json(data, 200, { 'Cache-Control': `public, max-age=${CACHE_SECONDS}` });
      ctx.waitUntil(cache.put(cacheKey, res.clone()));
      return res;
    } catch (e) {
      return json({ error: String(e.message || e) }, 502);
    }
  },
};
