// Pure logic: turns stored war weeks + current API data + settings into the
// state the website shows. No network access here, so it is easy to test.

const DAY = 24 * 60 * 60 * 1000;

// Supercell dates look like "20261215T094512.000Z".
export function parseCrDate(s) {
  if (!s) return null;
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/.exec(s);
  if (!m) return new Date(s).toISOString();
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])).toISOString();
}

export function weekId(seasonId, sectionIndex) {
  return `${seasonId}-${sectionIndex}`;
}

// Adds weeks from the river race log that we have not stored yet.
// The threshold valid at the time is stored with the week, so changing the
// minimum later does not rewrite old weeks.
export function mergeLog(history, logItems, clanTag, settings) {
  const weeks = { ...(history.weeks || {}) };
  let added = 0;
  for (const item of logItems || []) {
    const id = weekId(item.seasonId, item.sectionIndex);
    if (weeks[id]) continue;
    const standing = (item.standings || []).find((s) => s.clan && s.clan.tag === clanTag);
    if (!standing) continue;
    weeks[id] = {
      id,
      seasonId: item.seasonId,
      sectionIndex: item.sectionIndex,
      endedAt: parseCrDate(item.createdDate),
      rank: standing.rank,
      trophyChange: standing.trophyChange,
      clanFame: standing.clan.fame,
      threshold: settings.minFame,
      participants: (standing.clan.participants || []).map((p) => ({
        tag: p.tag,
        name: p.name,
        fame: p.fame || 0,
        decksUsed: p.decksUsed || 0,
      })),
    };
    added++;
  }
  return { history: { ...history, weeks }, added };
}

// Approximate start (Thursday) of a war week that ended at endedAt (Monday).
export function warStart(endedAt) {
  return new Date(endedAt).getTime() - 4 * DAY;
}

export function computeWarnings(weeksList, settings, memberTags) {
  const removed = new Set(settings.removedWarnings || []);
  const countFrom = settings.countFrom ? new Date(settings.countFrom).getTime() : 0;
  const warnings = [];
  for (const w of weeksList) {
    // Only wars that STARTED on or after countFrom are judged. A war runs
    // Thursday to Sunday and shows up in the log on Monday (endedAt), so it
    // started about 4 days before endedAt. The running war is never judged:
    // it is not in the log until it is over.
    if (warStart(w.endedAt) < countFrom) continue;
    for (const p of w.participants) {
      // Only judge people who are still in the clan.
      if (memberTags && !memberTags.has(p.tag)) continue;
      if (p.fame >= w.threshold) continue;
      const id = `${w.id}:${p.tag}`;
      if (removed.has(id)) continue;
      warnings.push({
        id, tag: p.tag, name: p.name, weekId: w.id, date: w.endedAt,
        fame: p.fame, threshold: w.threshold, decksUsed: p.decksUsed, manual: false,
      });
    }
  }
  for (const m of settings.manualWarnings || []) {
    if (memberTags && !memberTags.has(m.tag)) continue;
    warnings.push({
      id: m.id || `manual:${m.tag}:${m.date}`, tag: m.tag, name: m.name || m.tag,
      weekId: null, date: new Date(m.date).toISOString(), fame: null,
      threshold: null, note: m.note || '', manual: true,
    });
  }
  warnings.sort((a, b) => a.date.localeCompare(b.date));
  return warnings;
}

// ok: no recent warning; warned: one warning in the last windowDays;
// out: two warnings within windowDays of each other (latest one still recent).
export function memberStatus(memberWarnings, windowDays, now) {
  const win = windowDays * DAY;
  const ws = [...memberWarnings].sort((a, b) => a.date.localeCompare(b.date));
  if (!ws.length) return { status: 'ok', until: null };
  const last = ws[ws.length - 1];
  const lastT = new Date(last.date).getTime();
  if (ws.length >= 2) {
    const prevT = new Date(ws[ws.length - 2].date).getTime();
    if (lastT - prevT <= win && now - lastT <= 2 * win) return { status: 'out', until: null };
  }
  if (now - lastT <= win) {
    return { status: 'warned', until: new Date(lastT + win).toISOString() };
  }
  return { status: 'ok', until: null };
}

// Race standing = boat progress (fame). periodPoints are today's medals; they only
// decide the order while nobody has progress yet (war day 1).
function raceScore(c) {
  return c.fame || 0;
}

export function buildState({ clan, members, current, history, settings, now = Date.now() }) {
  const weeksList = Object.values(history.weeks || {}).sort((a, b) => a.endedAt.localeCompare(b.endedAt));
  const memberTags = new Set(members.map((m) => m.tag));
  const warnings = computeWarnings(weeksList, settings, memberTags);
  const recentWeeks = weeksList.slice(-8);

  const curParts = new Map(((current && current.clan && current.clan.participants) || []).map((p) => [p.tag, p]));

  const outMembers = members.map((m) => {
    const mw = warnings.filter((w) => w.tag === m.tag);
    const st = memberStatus(mw, settings.windowDays, now);
    const cp = curParts.get(m.tag);
    return {
      tag: m.tag,
      name: m.name,
      role: m.role,
      trophies: m.trophies,
      expLevel: m.expLevel,
      lastSeen: parseCrDate(m.lastSeen),
      donations: m.donations,
      status: st.status,
      warnedUntil: st.until,
      warnings: mw,
      weeks: recentWeeks.map((w) => {
        const p = w.participants.find((x) => x.tag === m.tag);
        return p ? { fame: p.fame, decksUsed: p.decksUsed, ok: p.fame >= w.threshold } : null;
      }),
      current: cp ? { fame: cp.fame || 0, decksUsed: cp.decksUsed || 0, decksUsedToday: cp.decksUsedToday || 0 } : { fame: 0, decksUsed: 0, decksUsedToday: 0 },
    };
  });

  return {
    updatedAt: new Date(now).toISOString(),
    settings: {
      minFame: settings.minFame, windowDays: settings.windowDays, countFrom: settings.countFrom,
    },
    clan: {
      tag: clan.tag, name: clan.name, description: clan.description,
      clanScore: clan.clanScore, clanWarTrophies: clan.clanWarTrophies,
      requiredTrophies: clan.requiredTrophies, donationsPerWeek: clan.donationsPerWeek,
      members: members.length, location: clan.location && clan.location.name,
    },
    current: current ? {
      state: current.state, periodType: current.periodType, periodIndex: current.periodIndex,
      // Monday=0 … Sunday=6 within the war week; war days are Thu–Sun (1–4).
      warDay: current.periodType === 'training' ? 0 : Math.max(1, Math.min(4, (current.periodIndex % 7) - 2)),
      fame: current.clan ? raceScore(current.clan) : 0,
      today: current.clan ? current.clan.periodPoints || 0 : 0,
      ranking: (current.clans || []).map((c) => ({ tag: c.tag, name: c.name, fame: raceScore(c), today: c.periodPoints || 0 }))
        .sort((a, b) => b.fame - a.fame || b.today - a.today),
    } : null,
    weeks: recentWeeks.map((w) => ({
      id: w.id, endedAt: w.endedAt, rank: w.rank, clanFame: w.clanFame,
      threshold: w.threshold, trophyChange: w.trophyChange,
    })),
    members: outMembers,
    warnings: warnings.slice().reverse(),
  };
}
