import { kv } from '@vercel/kv';

const ALLOWED_KEYS = new Set(['survivor-pool-v1', 'revival-survivor-pool-v1', 'confidence-pool-v1', 'lineup-pool-v1', 'admin-config', 'player-props-v1', 'poultry-bowl-v1', 'poultry-bowl-beta-v1']);


const blank = (v) => v == null || v === '' || (Array.isArray(v) && v.length === 0);

// Keeps anything already stored that the incoming copy is missing (picks, order, tiebreaker, results,
// entrants). Changing a pick to a different team still works; only a pick going from "set" to "empty"
// (which is what a stale or colliding save looks like) is refused.
function protectPicks(incoming, stored) {
  if (!stored || typeof stored !== 'object') return incoming;
  const out = { ...incoming };
  const live = new Set((incoming.participants || []).map(p => p.id));
  const picks = { ...(incoming.picks || {}) };
  for (const [week, byPid] of Object.entries(stored.picks || {})) {
    const inWeek = { ...(picks[week] || {}) };
    for (const [pid, old] of Object.entries(byPid || {})) {
      if (!live.has(pid)) continue; // entrant was removed on purpose
      const cur = inWeek[pid];
      if (!cur) { inWeek[pid] = old; continue; }
      const e = { ...cur };
      e.winners = { ...(old.winners || {}), ...(cur.winners || {}) };
      for (const g of Object.keys(e.winners)) if (blank(e.winners[g]) && !blank(old.winners?.[g])) e.winners[g] = old.winners[g];
      if (blank(e.order) && !blank(old.order)) e.order = old.order;
      if (blank(e.tiebreaker) && !blank(old.tiebreaker)) e.tiebreaker = old.tiebreaker;
      if (blank(e.confirmedSignature) && !blank(old.confirmedSignature)) e.confirmedSignature = old.confirmedSignature;
      inWeek[pid] = e;
    }
    picks[week] = inWeek;
  }
  out.picks = picks;
  const results = { ...(incoming.results || {}) };
  for (const [week, games] of Object.entries(stored.results || {})) results[week] = { ...games, ...(results[week] || {}) };
  out.results = results;
  return out;
}

function resolveKey(req) {
  const key = req.query?.key;
  if (typeof key === 'string' && ALLOWED_KEYS.has(key)) return key;
  return 'survivor-pool-v1';
}

export default async function handler(req, res) {
  const key = resolveKey(req);

  if (req.method === 'GET') {
    try {
      // Cheap "has anything changed?" check: pages poll this tiny revision marker and only download
      // the full pool when it moves. (Re-downloading every pool every few seconds from every open
      // tab is what blew through the database's monthly bandwidth allowance.)
      if (req.query?.rev) {
        const revOnly = await kv.get(key + ':rev');
        return res.status(200).json({ rev: revOnly == null ? null : String(revOnly) });
      }
      const rev = await kv.get(key + ':rev'); // read BEFORE the data, so a change in between is simply caught on the next check
      const data = await kv.get(key);
      return res.status(200).json({ data: data || null, rev: rev == null ? null : String(rev) });
    } catch (e) {
      // Log the real reason (visible in Vercel → Logs) and include the short message so an outage
      // can be diagnosed straight from the browser instead of guessing.
      console.error('[api/pool] read failed for key', key, '-', e && (e.message || e));
      return res.status(500).json({ error: 'Failed to read pool data', detail: String((e && e.message) || e).slice(0, 300) });
    }
  }

  if (req.method === 'POST') {
    try {
      const body = req.body;
      if (!body || typeof body !== 'object') {
        return res.status(400).json({ error: 'Invalid pool data' });
      }
      const rev = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      if (key === 'confidence-pool-v1') {
        // Every page saves the WHOLE pool, so two people saving at nearly the same moment (or a phone
        // holding an older copy) used to wipe out whatever the other one had just picked. Now the
        // read-merge-write happens here, one save at a time, and a save can never erase a pick that is
        // already stored.
        const lockKey = key + ':lock';
        let got = null;
        for (let i = 0; i < 40 && !got; i++) {
          got = await kv.set(lockKey, '1', { nx: true, ex: 10 });
          if (!got) await new Promise(r => setTimeout(r, 100));
        }
        if (!got) return res.status(503).json({ error: 'Busy — try again' });
        try {
          const stored = await kv.get(key);
          const merged = protectPicks(body, stored);
          await kv.set(key, merged);
          await kv.set(key + ':rev', rev);
        } finally { await kv.del(lockKey); }
        return res.status(200).json({ ok: true, rev });
      }
      await kv.set(key, body);
      await kv.set(key + ':rev', rev);
      return res.status(200).json({ ok: true, rev });
    } catch (e) {
      console.error('[api/pool] save failed for key', key, '-', e && (e.message || e));
      return res.status(500).json({ error: 'Failed to save pool data', detail: String((e && e.message) || e).slice(0, 300) });
    }
  }

  res.setHeader('Allow', ['GET', 'POST']);
  return res.status(405).end('Method Not Allowed');
}
