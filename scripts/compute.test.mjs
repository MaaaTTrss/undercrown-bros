import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCrDate, mergeLog, computeWarnings, memberStatus, buildState } from './compute.mjs';

const settings = { clanTag: '#C', minFame: 1500, windowDays: 21, countFrom: '2026-01-01', removedWarnings: [], manualWarnings: [] };

function logItem(section, date, parts) {
  return { seasonId: 100, sectionIndex: section, createdDate: date, standings: [
    { rank: 1, trophyChange: 20, clan: { tag: '#C', name: 'C', fame: 10000, participants: parts } },
    { rank: 2, clan: { tag: '#X', name: 'X', fame: 9000, participants: [] } },
  ] };
}

test('parseCrDate', () => {
  assert.equal(parseCrDate('20261215T094512.000Z'), '2026-12-15T09:45:12.000Z');
});

test('mergeLog stores weeks once with the threshold at the time', () => {
  const items = [logItem(0, '20261201T100000.000Z', [{ tag: '#A', name: 'A', fame: 2000 }])];
  const r1 = mergeLog({ weeks: {} }, items, '#C', settings);
  assert.equal(r1.added, 1);
  const r2 = mergeLog(r1.history, items, '#C', { ...settings, minFame: 3000 });
  assert.equal(r2.added, 0);
  assert.equal(r2.history.weeks['100-0'].threshold, 1500);
});

test('warnings, removal, countFrom and members filter', () => {
  const weeks = [
    { id: 'w1', endedAt: '2025-12-01T00:00:00Z', threshold: 1500, participants: [{ tag: '#A', name: 'A', fame: 0 }] },
    { id: 'w2', endedAt: '2026-02-01T00:00:00Z', threshold: 1500, participants: [
      { tag: '#A', name: 'A', fame: 1499 }, { tag: '#B', name: 'B', fame: 1500 }, { tag: '#Gone', name: 'G', fame: 0 } ] },
    { id: 'w3', endedAt: '2026-02-08T00:00:00Z', threshold: 1500, participants: [{ tag: '#A', name: 'A', fame: 100 }] },
  ];
  const members = new Set(['#A', '#B']);
  let ws = computeWarnings(weeks, settings, members);
  assert.deepEqual(ws.map((w) => w.id), ['w2:#A', 'w3:#A']);
  ws = computeWarnings(weeks, { ...settings, removedWarnings: ['w3:#A'] }, members);
  assert.deepEqual(ws.map((w) => w.id), ['w2:#A']);
});

test('memberStatus', () => {
  const d = (s) => ({ date: new Date(s).toISOString() });
  const now = new Date('2026-02-10').getTime();
  assert.equal(memberStatus([], 21, now).status, 'ok');
  assert.equal(memberStatus([d('2026-02-08')], 21, now).status, 'warned');
  assert.equal(memberStatus([d('2026-01-01')], 21, now).status, 'ok');
  assert.equal(memberStatus([d('2026-02-01'), d('2026-02-08')], 21, now).status, 'out');
  // Two warnings but more than 3 weeks apart: only a warning.
  assert.equal(memberStatus([d('2026-01-01'), d('2026-02-08')], 21, now).status, 'warned');
});

test('buildState end to end', () => {
  const items = [
    logItem(1, '20260208T100000.000Z', [{ tag: '#A', name: 'A', fame: 100, decksUsed: 2 }, { tag: '#B', name: 'B', fame: 2400, decksUsed: 16 }]),
    logItem(0, '20260201T100000.000Z', [{ tag: '#A', name: 'A', fame: 900, decksUsed: 8 }, { tag: '#B', name: 'B', fame: 2000, decksUsed: 16 }]),
  ];
  const { history } = mergeLog({ weeks: {} }, items, '#C', settings);
  const st = buildState({
    clan: { tag: '#C', name: 'C' },
    members: [{ tag: '#A', name: 'A', role: 'member' }, { tag: '#B', name: 'B', role: 'leader' }],
    current: { clan: { fame: 500, participants: [{ tag: '#B', fame: 500, decksUsed: 4 }] }, clans: [] },
    history, settings, now: new Date('2026-02-10').getTime(),
  });
  const a = st.members.find((m) => m.tag === '#A');
  const b = st.members.find((m) => m.tag === '#B');
  assert.equal(a.status, 'out');
  assert.equal(b.status, 'ok');
  assert.equal(b.current.fame, 500);
  assert.equal(a.weeks.length, 2);
  assert.equal(st.warnings.length, 2);
});

test('countFrom: only wars that started on or after the date count', () => {
  const s2 = { ...settings, countFrom: '2026-12-14' };
  const weeks = [
    // War Thu 10.12. - Sun 13.12., logged Mon 14.12.: before the start date.
    { id: 'old', endedAt: '2026-12-14T09:40:05Z', threshold: 1500, participants: [{ tag: '#A', name: 'A', fame: 0 }] },
    // War Thu 17.12. - Sun 20.12., logged Mon 21.12.: counts.
    { id: 'new', endedAt: '2026-12-21T09:40:05Z', threshold: 1500, participants: [{ tag: '#A', name: 'A', fame: 0 }] },
  ];
  assert.deepEqual(computeWarnings(weeks, s2, new Set(['#A'])).map((w) => w.weekId), ['new']);
});
