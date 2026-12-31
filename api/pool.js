import { kv } from '@vercel/kv';

const ALLOWED_KEYS = new Set(['survivor-pool-v1', 'revival-survivor-pool-v1', 'confidence-pool-v1', 'lineup-pool-v1', 'admin-config', 'player-props-v1', 'poultry-bowl-v1', 'poultry-bowl-beta-v1', 'site-archive-v1', 'site-release-v1']);


// The ticker message rides along inside the whole-pool save, so an older copy open in another tab/phone used to
// put the previous message back. Each ticker edit is stamped (tickerAt); a save only changes the stored ticker
// if its stamp is newer than the stored one.
function protectTicker(merged, stored) {
  if (!stored || typeof stored !== 'object' || !merged || typeof merged !== 'object') return merged;
  const inT = Number(merged.tickerAt) || 0, stT = Number(stored.tickerAt) || 0;
  if (stT > inT) {
    return { ...merged, tickerMessage: stored.tickerMessage ?? '', tickerAt: stored.tickerAt };
  }
  return merged;
}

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

// Confidence pool: the page stamps every pick it changes (entry._t['w.<gameId>'], entry._t.order / tiebreaker / confirmedSignature).
// If the copy we already have stored has a NEWER stamp for the same slot, a stale browser can't overwrite it. Unstamped data behaves as before.
function applyConfidenceStamps(merged, incoming, stored) {
  if (!stored || typeof stored !== 'object') return merged;
  const picks = { ...(merged.picks || {}) };
  for (const [week, byPid] of Object.entries(stored.picks || {})) {
    if (!picks[week]) continue;
    const inWeek = { ...picks[week] };
    for (const [pid, old] of Object.entries(byPid || {})) {
      const cur = inWeek[pid]; const inc = incoming?.picks?.[week]?.[pid];
      if (!cur || !inc || !old) continue;
      const ta = inc._t || {}, tb = old._t || {};
      const e = { ...cur, winners: { ...(cur.winners || {}) } };
      const t = { ...tb, ...ta };
      for (const g of new Set([...Object.keys(old.winners || {}), ...Object.keys(inc.winners || {})])) {
        const k = 'w.' + g;
        if ((tb[k] || 0) > (ta[k] || 0) && !blank(old.winners?.[g])) { e.winners[g] = old.winners[g]; t[k] = tb[k]; }
        else if (ta[k] || tb[k]) t[k] = Math.max(ta[k] || 0, tb[k] || 0);
      }
      for (const f of ['order', 'tiebreaker', 'confirmedSignature']) {
        if ((tb[f] || 0) > (ta[f] || 0) && !blank(old[f])) { e[f] = old[f]; t[f] = tb[f]; }
        else if (ta[f] || tb[f]) t[f] = Math.max(ta[f] || 0, tb[f] || 0);
      }
      if (Object.keys(t).length) e._t = t;
      inWeek[pid] = e;
    }
    picks[week] = inWeek;
  }
  return { ...merged, picks };
}

// ---- Lineup, Survivor and Icebox pools: per-field "newest change wins" merge ----
// Every browser saves the WHOLE pool, so a phone or tab holding an older copy used to overwrite other people's
// newer picks the moment it saved anything (even just its own pick). The page now stamps every slot it changes
// (entry._t[slot] = time) and this merge keeps, slot by slot, whichever side changed last. A save can also never
// drop a stored entry just because the sender hadn't seen it yet. Deliberate wipes arrive as __clears.
function sameVal(x, y) { return JSON.stringify(x === undefined ? null : x) === JSON.stringify(y === undefined ? null : y); }
function mergeStampedPicks(incoming, stored, clears, survivorMode) {
  const ip = (incoming && incoming.picks) || {};
  let sp = (stored && stored.picks) || {};
  clears = clears || {};
  if (clears.all) sp = {};
  else if (Array.isArray(clears.weeks) && clears.weeks.length) { sp = { ...sp }; for (const w of clears.weeks) delete sp[w]; }
  const removed = new Set(clears.removeIds || []);
  const out = {};
  for (const week of new Set([...Object.keys(sp), ...Object.keys(ip)])) {
    const inW = ip[week] || {}, stW = sp[week] || {};
    const outW = {};
    for (const pid of new Set([...Object.keys(inW), ...Object.keys(stW)])) {
      if (removed.has(pid)) continue;
      const a = inW[pid], b = stW[pid];
      if (!a) { outW[pid] = b; continue; }   // sender hadn't seen this entry yet — keep what is stored
      if (!b) { outW[pid] = a; continue; }
      const ta = a._t || {}, tb = b._t || {};
      const e = {}, t = {};
      // Survivor pools: a result (win/loss) belongs to the team it was recorded for. If the two sides disagree about
      // WHICH TEAM was picked, the side whose team changed last also supplies the result; if they agree, the newest result wins.
      const teamUseB = survivorMode && 'team' in a && 'team' in b && !sameVal(a.team, b.team) && (tb.team || 0) > (ta.team || 0);
      const teamsDiffer = survivorMode && 'team' in a && 'team' in b && !sameVal(a.team, b.team);
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (k === '_t') continue;
        const hasA = k in a, hasB = k in b;
        let useB;
        if (!hasA) useB = true;
        else if (!hasB) useB = false;
        else if (survivorMode && teamsDiffer && (k === 'team' || k === 'result')) useB = teamUseB;
        else if (sameVal(a[k], b[k])) useB = false;
        else useB = (tb[k] || 0) > (ta[k] || 0);
        e[k] = useB ? b[k] : a[k];
        const stamp = useB ? tb[k] : ta[k];
        if (stamp) t[k] = stamp;
      }
      if (Object.keys(t).length) e._t = t;
      outW[pid] = e;
    }
    if (Object.keys(outW).length) out[week] = outW;
  }
  return out;
}

const STAMPED_KEYS = new Set(['lineup-pool-v1', 'survivor-pool-v1', 'revival-survivor-pool-v1']);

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
      if (STAMPED_KEYS.has(key) || key === 'confidence-pool-v1') {
        // Every page saves the WHOLE pool, so two people saving at nearly the same moment (or a phone
        // holding an older copy) used to wipe out whatever the other one had just picked. Now the
        // read-merge-write happens here, one save at a time, and a save can never erase a pick that is
        // already stored.
        const lockKey = key + ':lock';
        let mergedPicks = null;
        let got = null;
        for (let i = 0; i < 40 && !got; i++) {
          got = await kv.set(lockKey, '1', { nx: true, ex: 10 });
          if (!got) await new Promise(r => setTimeout(r, 100));
        }
        if (!got) return res.status(503).json({ error: 'Busy — try again' });
        try {
          const stored = await kv.get(key);
          let merged;
          if (STAMPED_KEYS.has(key)) {
            const { __clears, ...doc } = body;
            merged = { ...doc, picks: mergeStampedPicks(doc, stored, __clears, key !== 'lineup-pool-v1') };
          } else { merged = applyConfidenceStamps(protectPicks(body, stored), body, stored); mergedPicks = merged.picks; }
          merged = protectTicker(merged, stored);
          await kv.set(key, merged);
          await kv.set(key + ':rev', rev);
          if (STAMPED_KEYS.has(key)) mergedPicks = merged.picks;
        } finally { await kv.del(lockKey); }
        // (stamped pools) hand back the merged picks so the page shows what is really stored, not its own older copy
        return res.status(200).json(mergedPicks ? { ok: true, rev, picks: mergedPicks } : { ok: true, rev });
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
