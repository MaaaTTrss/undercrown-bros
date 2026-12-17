// Fetches clan data from the Clash Royale API (through the RoyaleAPI proxy,
// whose IP 45.79.218.79 must be allowed on the API key) and writes:
//   data/history.json  every finished war week we have seen (kept forever)
//   data/state.json    what the website shows
// Needs the CR_API_KEY environment variable.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mergeLog, buildState } from './compute.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = process.env.CR_API_BASE || 'https://proxy.royaleapi.dev/v1';
const KEY = process.env.CR_API_KEY;

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(path.join(root, file), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}

async function writeJson(file, data) {
  await fs.writeFile(path.join(root, file), JSON.stringify(data, null, 2) + '\n');
}

async function api(p) {
  const res = await fetch(API + p, { headers: { Authorization: `Bearer ${KEY}`, Accept: 'application/json' } });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`API ${p} -> ${res.status}: ${body.slice(0, 300)}`);
  }
  return res.json();
}

// Optional: post new warnings to a Discord channel (DISCORD_WEBHOOK secret).
async function notifyDiscord(previous, state) {
  const hook = process.env.DISCORD_WEBHOOK;
  if (!hook) return;
  const known = new Set((previous.warnings || []).map((w) => w.id));
  const fresh = state.warnings.filter((w) => !known.has(w.id));
  if (!fresh.length) return;
  const status = new Map(state.members.map((m) => [m.tag, m.status]));
  const lines = fresh.map((w) => {
    const out = status.get(w.tag) === 'out';
    const pts = w.fame != null ? ` (${w.fame}/${w.threshold} Punkte)` : (w.note ? ` (${w.note})` : '');
    return `${out ? '❌' : '⚠️'} **${w.name}**${pts}${out ? ' – 2. Mahnung, raus!' : ' – Mahnung'}`;
  });
  const res = await fetch(hook, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'UndercrownBros Tracker', content: lines.join('\n').slice(0, 1900) }),
  });
  if (!res.ok) console.warn('Discord:', res.status);
}

async function main() {
  if (!KEY) {
    console.error('CR_API_KEY fehlt. Bitte als GitHub-Secret hinterlegen.');
    process.exit(1);
  }
  const settings = await readJson('settings.json', {});
  const tag = encodeURIComponent(settings.clanTag);
  const [clan, membersRes, current, log] = await Promise.all([
    api(`/clans/${tag}`),
    api(`/clans/${tag}/members?limit=50`),
    api(`/clans/${tag}/currentriverrace`).catch((e) => { console.warn(e.message); return null; }),
    api(`/clans/${tag}/riverracelog?limit=20`),
  ]);

  const history = await readJson('data/history.json', { weeks: {} });
  const { history: merged, added } = mergeLog(history, log.items, settings.clanTag, settings);
  if (added) await writeJson('data/history.json', merged);

  const previous = await readJson('data/state.json', null);
  const state = buildState({ clan, members: membersRes.items || [], current, history: merged, settings });
  await writeJson('data/state.json', state);
  if (previous) await notifyDiscord(previous, state);
  console.log(`OK: ${state.members.length} Mitglieder, ${Object.keys(merged.weeks).length} Wochen gespeichert (${added} neu), ${state.warnings.length} Mahnungen.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
