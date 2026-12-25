import { kv } from '@vercel/kv';

// Runs the same player-stats sync the manual "Sync" button triggers, but server-side on a
// schedule. This is the heaviest of the three sync jobs (fetches all 32 team rosters plus
// individual game box scores), so it gets its own endpoint with its own time budget rather than
// sharing one with Survivor/Confidence.
export const config = { maxDuration: 60 };

const PRESEASON_DATE_RANGES = {
  101: { start: '20260813', end: '20260819' },
  102: { start: '20260820', end: '20260826' },
  103: { start: '20260827', end: '20260908' },
};

function defaultSeasonYear() {
  const now = new Date();
  const m = now.getMonth() + 1;
  return m <= 2 ? now.getFullYear() - 1 : now.getFullYear();
}

function buildScoreboardUrl(week, seasonYear) {
  const n = Number(week);
  if (n > 100) {
    const range = PRESEASON_DATE_RANGES[n];
    if (!range) return null;
    return `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?limit=1000&dates=${range.start}-${range.end}&seasontype=1`;
  }
  return `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?week=${n}&seasontype=2&dates=${seasonYear}`;
}

async function fetchWeekGameStatus(week, seasonYear) {
  const url = buildScoreboardUrl(week, seasonYear);
  if (!url) return {};
  const res = await fetch(url);
  if (!res.ok) throw new Error(`scoreboard fetch failed: ${res.status}`);
  const json = await res.json();
  const byTeam = {}; // teamAbbr -> { gameId, completed, started }
  (json.events || []).forEach(ev => {
    const comp = ev.competitions?.[0];
    const completed = !!comp?.status?.type?.completed;
    const started = ev.date ? Date.now() >= new Date(ev.date).getTime() : completed;
    (comp?.competitors || []).forEach(c => {
      const abbr = c.team?.abbreviation;
      if (abbr) byTeam[abbr] = { gameId: ev.id, completed, started };
    });
  });
  return byTeam;
}

// Ported from api/backup-to-sheets.js's fetchPlayerNameMap(), returning team instead of name.
const TEAM_IDS = {
  ARI: 22, ATL: 1, BAL: 33, BUF: 2, CAR: 29, CHI: 3, CIN: 4, CLE: 5,
  DAL: 6, DEN: 7, DET: 8, GB: 9, HOU: 34, IND: 11, JAX: 30, KC: 12,
  LV: 13, LAC: 24, LAR: 14, MIA: 15, MIN: 16, NE: 17, NO: 18, NYG: 19,
  NYJ: 20, PHI: 21, PIT: 23, SF: 25, SEA: 26, TB: 27, TEN: 10, WAS: 28,
};

async function fetchPlayerTeamMap() {
  const teamMap = {}; // athlete id -> team abbr
  const nameMap = {}; // athlete id -> full name
  const entries = Object.entries(TEAM_IDS);
  const BATCH_SIZE = 8;
  for (let i = 0; i < entries.length; i += BATCH_SIZE) {
    const batch = entries.slice(i, i + BATCH_SIZE);
    await Promise.all(batch.map(async ([abbr, teamId]) => {
      try {
        const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/football/nfl/teams/${teamId}/roster`);
        if (!r.ok) return;
        const json = await r.json();
        (json.athletes || []).forEach(group => {
          (group.items || []).forEach(a => {
            if (a.id) {
              teamMap[a.id] = abbr;
              nameMap[a.id] = a.fullName || a.displayName || null;
            }
          });
        });
      } catch (e) { /* best-effort — that team's players just won't be findable this run */ }
    }));
  }
  return { teamMap, nameMap };
}

// Case/punctuation-insensitive name comparison, since ESPN's play-by-play text formatting
// (e.g. apostrophes, periods) doesn't always exactly match the roster's own name formatting.
function namesMatch(a, b) {
  if (!a || !b) return false;
  const norm = s => s.toLowerCase().replace(/[^a-z\s]/g, '').trim();
  return norm(a) === norm(b);
}

// Ported from api/playerstats.js — kept in sync with that file's parsing logic.
async function fetchGameStats(gameId) {
  const commonHeaders = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Referer': 'https://www.espn.com/',
    'Origin': 'https://www.espn.com',
  };
  const urls = [
    `https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event=${encodeURIComponent(gameId)}`,
    `https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/summary?region=us&lang=en&contentorigin=espn&event=${encodeURIComponent(gameId)}`,
  ];
  let json = null;
  for (const url of urls) {
    try {
      const r = await fetch(url, { headers: commonHeaders });
      if (r.ok) { json = await r.json(); break; }
    } catch (e) { /* try next url */ }
  }
  if (!json) return { players: [], teams: [], scores: [], fieldGoals: [], defTds: [], defExtras: [], completed: false, scoringTds: [] };

  const players = [];
  try {
    (json?.boxscore?.players || []).forEach(teamBlock => {
      const teamAbbr = teamBlock.team?.abbreviation || null;
      (teamBlock.statistics || []).forEach(category => {
        const catName = category.name || category.type || 'unknown';
        const labels = category.labels || category.keys || [];
        (category.athletes || []).forEach(entry => {
          const athleteId = entry.athlete?.id || null;
          const statValues = entry.stats || [];
          const row = {};
          labels.forEach((label, i) => { row[label] = statValues[i]; });
          players.push({ playerId: athleteId, team: teamAbbr, category: catName, stats: row });
        });
      });
    });
  } catch (e) { /* players stays [] */ }

  const teams = [];
  try {
    (json?.boxscore?.teams || []).forEach(tb => {
      const abbr = tb.team?.abbreviation || null;
      const statMap = {};
      (tb.statistics || []).forEach(s => {
        const key = s.name || s.label || s.abbreviation || '';
        if (key) statMap[key] = s.displayValue ?? s.value;
      });
      teams.push({ abbr, stats: statMap });
    });
  } catch (e) { /* teams stays [] */ }

  const scores = [];
  try {
    (json?.header?.competitions?.[0]?.competitors || []).forEach(c => {
      scores.push({ abbr: c.team?.abbreviation || null, score: c.score != null ? Number(c.score) : null });
    });
  } catch (e) { /* scores stays [] */ }

  const fieldGoals = [];
  try {
    const candidatePlaySets = [
      json?.scoringPlays || [],
      [...(json?.drives?.previous || []), ...(json?.drives?.current ? [json.drives.current] : [])].flatMap(d => d?.plays || []),
      json?.plays || [],
    ];
    for (const plays of candidatePlaySets) {
      if (!plays || plays.length === 0) continue;
      plays.forEach(play => {
        const typeText = (play?.type?.text || play?.type?.abbreviation || '').toLowerCase();
        if (!typeText.includes('field goal')) return;
        const text = play?.text || '';
        // A scoring play, by definition, only lists kicks that actually counted - ESPN's real
        // text is plainly "[Kicker] 51 Yd Field Goal" with no "is good"/"field goal good"
        // qualifier at all, so requiring that wording (as this used to) meant every single
        // field goal was silently discarded before ever being counted. Only exclude a kick if
        // it's explicitly marked as failed - anything else here already scored.
        const isGood = play?.scoringPlay === true || !/no good|missed|blocked/i.test(text);
        if (!isGood) return;
        let yards = typeof play?.statYardage === 'number' ? play.statYardage : null;
        if (yards == null) {
          const m = text.match(/(\d+)\s*yd\.?\s*field\s*goal/i);
          if (m) yards = Number(m[1]);
        }
        if (yards == null || Number.isNaN(yards)) return;
        const kicker = (play?.participants || []).find(p => (p?.type || p?.athleteType || '').toLowerCase().includes('kick'))
          || (play?.participants || [])[0] || null;
        const playerId = kicker?.athlete?.id || null;
        // Confirmed-reliable fallback: ESPN's real text is literally "[Kicker Name] 51 Yd Field
        // Goal", so the name can be read directly even when participants isn't populated.
        const nameMatch = text.match(/^([A-Za-z.''\-\s]+?)\s+\d+\s*Yd\s*Field\s*Goal/i);
        const kickerName = nameMatch ? nameMatch[1].trim() : null;
        if (playerId || kickerName) fieldGoals.push({ playerId, kickerName, yards });
      });
      if (fieldGoals.length > 0) break;
    }
  } catch (e) { /* fieldGoals stays [] */ }


  // Defensive and special-teams touchdowns (interception/fumble returns, blocked kicks, punt and
  // kickoff returns). Read from ESPN's scoring plays; credited to the team that scored. Regular offensive
  // rushing, passing and receiving touchdowns are NOT counted here.
  const defTds = [];
  try {
    const idToAbbr = {};
    (json?.header?.competitions?.[0]?.competitors || []).forEach(c => { if (c.team?.id) idToAbbr[String(c.team.id)] = c.team.abbreviation; });
    (json?.scoringPlays || []).forEach(play => {
      const t = ((play?.type?.text || '') + ' ' + (play?.type?.abbreviation || '')).toLowerCase();
      const isTd = /touchdown|\btd\b/.test(t);
      // Defensive + special-teams TDs: INT/fumble returns, blocked or missed kick returns,
      // punt returns and kickoff returns. Plain rushing/passing/receiving TDs never match.
      const isDefOrST = /interception|\bint\b|fumble|blocked|missed|punt return|kickoff return|kick return|return/.test(t)
        && !/^\s*(rushing|passing|receiving)\b/.test(t);
      const txt = (play?.text || '').toLowerCase();
      const textDef = /intercept.*(for a touchdown|return.*touchdown)|fumble.*return.*touchdown|recover.*touchdown|blocked.*return.*touchdown|(punt|kickoff|kick) return.*touchdown/.test(txt) && !/pass from|run\b/.test(txt.split('intercept')[0]);
      if (!(isTd && isDefOrST) && !(isTd && textDef)) return;
      const abbr = idToAbbr[String(play?.team?.id)] || play?.team?.abbreviation || null;
      if (abbr) defTds.push({ abbr, type: play?.type?.text || 'Defensive TD' });
    });
  } catch (e) { /* defTds stays [] */ }

  // Defensive extras worth +2 each: a blocked punt / blocked field goal (credited to the team
  // that did NOT have the ball) and a safety (credited to the team that scored it).
  const defExtras = [];
  try {
    const comps = json?.header?.competitions?.[0]?.competitors || [];
    const idToAbbr2 = {};
    const abbrs = [];
    comps.forEach(c => { if (c.team?.id) idToAbbr2[String(c.team.id)] = c.team.abbreviation; if (c.team?.abbreviation) abbrs.push(c.team.abbreviation); });
    const seen = new Set();
    const isBlockedKick = (play) => {
      const t = (play?.type?.text || '').toLowerCase();
      const txt = (play?.text || '').toLowerCase();
      if (/extra point|\bpat\b|two-point|2-pt/.test(t + ' ' + txt)) return false;
      if (!/punt|field goal/.test(t)) return false;
      return /block/.test(t) || /block/.test(txt);
    };
    (json?.drives?.previous || []).concat(json?.drives?.current ? [json.drives.current] : []).forEach(drive => {
      const kickingTeam = drive?.team?.abbreviation || null;
      (drive?.plays || []).forEach(play => {
        const key = play?.id || (drive?.id + ':' + play?.sequenceNumber);
        if (isBlockedKick(play) && kickingTeam && abbrs.length === 2) {
          const blocker = abbrs.find(a => a !== kickingTeam);
          if (blocker && !seen.has('b' + key)) { seen.add('b' + key); defExtras.push({ abbr: blocker, type: 'Blocked kick', points: 2 }); }
        }
      });
    });
    (json?.scoringPlays || []).forEach(play => {
      const t = (play?.type?.text || '').toLowerCase();
      const abbr = idToAbbr2[String(play?.team?.id)] || play?.team?.abbreviation || null;
      if (!abbr) return;
      if (/safety/.test(t) && !seen.has('s' + play?.id)) { seen.add('s' + play?.id); defExtras.push({ abbr, type: 'Safety', points: 2 }); }
      // blocked kick returned for a TD: covered by drives above when present; otherwise count here
      if (isBlockedKick(play) && !seen.has('b' + play?.id) && !defExtras.some(e => e.type === 'Blocked kick' && e.abbr === abbr && seen.has('bsp' + abbr + play?.id))) {
        if (!(json?.drives?.previous || []).length) { seen.add('b' + play?.id); defExtras.push({ abbr, type: 'Blocked kick', points: 2 }); }
      }
    });
  } catch (e) { /* defExtras stays [] */ }

  // Fallback / cross-check from the box score: players' own TD columns in the interception,
  // defensive, kick-return and punt-return tables. If this finds more TDs for a team than the
  // scoring-play parse did, the difference is added so no defensive/ST touchdown is missed.

  // Defensive sacks credited to each team, from the defenders' own SACKS column. (The team
  // "sacksYardsLost" stat is sacks a team TOOK, i.e. the other defense's sacks.)
  let defSacks;
  try {
    players.forEach(p => {
      if (!/defensive/i.test(p.category || '') || !p.team || p.stats?.SACKS == null) return;
      defSacks = defSacks || {};
      defSacks[p.team] = (defSacks[p.team] || 0) + (parseFloat(p.stats.SACKS) || 0);
    });
  } catch (e) { /* defSacks stays undefined */ }
  const scoringTypes = [];
  try {
    (json?.scoringPlays || []).forEach(p => scoringTypes.push({ type: p?.type?.text || null, team: p?.team?.abbreviation || p?.team?.id || null, text: (p?.text || '').slice(0, 90) }));
    const byTeam = {};
    players.forEach(p => {
      const c = (p.category || '').toLowerCase();
      const td = Number(p.stats?.TD) || 0;
      if (!td || !p.team) return;
      const o = (byTeam[p.team] = byTeam[p.team] || { int: 0, def: 0, kr: 0, pr: 0 });
      if (c.includes('interception')) o.int += td;
      else if (c.includes('punt') && c.includes('return')) o.pr += td;
      else if (c.includes('kick') && c.includes('return')) o.kr += td;
      else if (c.includes('defensive')) o.def += td;
    });
    Object.entries(byTeam).forEach(([abbr, o]) => {
      const derived = Math.max(o.int, o.def) + o.kr + o.pr;
      const have = defTds.filter(d => d.abbr === abbr).length;
      for (let i = have; i < derived; i++) defTds.push({ abbr, type: 'Defensive/ST TD (box score)' });
    });
  } catch (e) { /* ignore */ }

  // Whether ESPN considers the game finished, and every touchdown's scorer + yardage (parsed
  // from scoring-play text like "Brian Thomas Jr. 12 Yd pass from Trevor Lawrence"). Used by the
  // Poultry Bowl pool for "TD scorer" picks and the longest-TD jackpot.
  let completed = false;
  try { completed = !!json?.header?.competitions?.[0]?.status?.type?.completed; } catch (e) { /* ignore */ }
  const scoringTds = [];
  try {
    const idToAbbr3 = {};
    (json?.header?.competitions?.[0]?.competitors || []).forEach(c => { if (c.team?.id) idToAbbr3[String(c.team.id)] = c.team.abbreviation; });
    (json?.scoringPlays || []).forEach(play => {
      const type = play?.type?.text || '';
      const txt = play?.text || '';
      if (!/touchdown/i.test(type) && play?.scoringType?.name !== 'touchdown') return;
      const m = txt.match(/^(.+?)\s+(\d+)\s*Yd\b/i);
      if (!m) return;
      scoringTds.push({
        name: m[1].trim(),
        yards: Number(m[2]),
        team: idToAbbr3[String(play?.team?.id)] || play?.team?.abbreviation || null,
        type,
        def: /interception|fumble|blocked/i.test(type),
      });
    });
  } catch (e) { /* scoringTds stays [] */ }

  return { players, teams, scores, fieldGoals, defTds, defExtras, scoringTypes, defSacks, completed, scoringTds };
}

function pickStat(stats, keys) {
  for (const k of keys) {
    if (stats[k] != null) {
      const raw = String(stats[k]);
      if (raw.includes('/')) {
        const made = parseFloat(raw.split('/')[0]);
        if (!isNaN(made)) return made;
      }
      const n = parseFloat(raw.replace(/[^0-9.\-]/g, ''));
      if (!isNaN(n)) return n;
    }
  }
  return 0;
}

function computeFantasyPoints(category, stats, exactFieldGoals) {
  const cat = (category || '').toLowerCase();
  if (cat.includes('pass')) {
    const yds = pickStat(stats, ['YDS', 'PASS YDS', 'PASSING YARDS']);
    const td = pickStat(stats, ['TD', 'PASS TD']);
    const int = pickStat(stats, ['INT', 'INTERCEPTIONS']);
    return yds / 25 + td * 6 + int * -2;
  }
  if (cat.includes('rush')) {
    const yds = pickStat(stats, ['YDS', 'RUSH YDS']);
    const td = pickStat(stats, ['TD', 'RUSH TD']);
    return yds / 10 + td * 6;
  }
  if (cat.includes('receiv')) {
    const rec = pickStat(stats, ['REC', 'RECEPTIONS']);
    const yds = pickStat(stats, ['YDS', 'REC YDS']);
    const td = pickStat(stats, ['TD', 'REC TD']);
    return rec * 1 + yds / 10 + td * 6;
  }
  if (cat.includes('fumbl')) {
    return pickStat(stats, ['LOST', 'FUM LOST']) * -2;
  }
  if (cat.includes('kick')) {
    const xpPoints = pickStat(stats, ['XP', 'PAT']) * 1;
    if (exactFieldGoals && exactFieldGoals.length > 0) {
      return exactFieldGoals.reduce((sum, yards) => sum + Math.max(yards / 10, 3.0), 0) + xpPoints;
    }
    const fgMade = pickStat(stats, ['FG', 'FGM']);
    const longFg = pickStat(stats, ['LONG']);
    const perFgPoints = longFg > 0 ? Math.max(longFg / 10, 3.0) : 3.0;
    return fgMade * perFgPoints + xpPoints;
  }
  return 0;
}

function pointsAllowedScore(pa) {
  if (pa === 0) return 10;
  if (pa <= 6) return 7;
  if (pa <= 13) return 4;
  if (pa <= 20) return 1;
  if (pa <= 27) return 0;
  if (pa <= 34) return -1;
  return -4;
}

function computeDstPoints(teamAbbr, gameResult) {
  let points = 0;
  const oppScore = gameResult.scores?.find(s => s.abbr !== teamAbbr);
  if (oppScore?.score != null) points += pointsAllowedScore(oppScore.score);
  const teamStats = gameResult.teams?.find(t => t.abbr === teamAbbr)?.stats || {};
  const oppStats = gameResult.teams?.find(t => t.abbr !== teamAbbr)?.stats || {};
  // ESPN's team stats are from each team's OFFENSE point of view: "interceptions" = thrown,
  // "fumblesLost" = fumbles lost, "sacksYardsLost" = sacks taken. So a defense's takeaways and
  // sacks come from the OPPONENT's numbers (sacks prefer the defenders' own SACKS column).
  const sacks = (gameResult.defSacks && gameResult.defSacks[teamAbbr] != null)
    ? gameResult.defSacks[teamAbbr]
    : pickStat(oppStats, ['sacksYardsLost', 'sacks', 'Sacks', 'totalSacks']);
  const ints = pickStat(oppStats, ['interceptions', 'Interceptions']);
  const fumRec = pickStat(oppStats, ['fumblesLost', 'FumblesLost']);
  points += sacks * 1 + ints * 2 + fumRec * 2;
  points += ((gameResult.defTds || []).filter(d => d.abbr === teamAbbr).length) * 6; // defensive/special-teams TD = +6
  points += ((gameResult.defExtras || []).filter(d => d.abbr === teamAbbr).reduce((s, d) => s + (d.points || 0), 0)); // blocked kick / safety = +2 each
  return points;
}

export default async function handler(req, res) {
  if (process.env.CRON_SECRET) {
    const authHeader = req.headers['authorization'] || '';
    const providedSecret = authHeader.replace(/^Bearer\s+/i, '') || req.query?.secret;
    if (providedSecret !== process.env.CRON_SECRET) {
      return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }
  }

  try {
    if (req.query?.debug) {
      const g = await fetchGameStats(String(req.query.debug));
      const teamsOut = (g.teams || []).map(t => ({ abbr: t.abbr, stats: t.stats }));
      const tdRows = (g.players || []).filter(p => p.stats && p.stats.TD != null && /interception|defensive|return/i.test(p.category || '')).map(p => ({ team: p.team, category: p.category, TD: p.stats.TD }));
      return res.status(200).json({ ok: true, scores: g.scores, defTds: g.defTds, defExtras: g.defExtras, scoringTypes: g.scoringTypes, tdRows, teamsOut,
        defSacks: g.defSacks, dstPoints: (g.scores || []).map(s => ({ abbr: s.abbr, points: computeDstPoints(s.abbr, g) })) });
    }
    const data = await kv.get('lineup-pool-v1');
    if (!data) return res.status(200).json({ ok: true, updated: 0, note: 'no pool data yet' });

    const seasonYear = defaultSeasonYear();
    const weeks = Object.keys(data.picks || {});
    if (weeks.length === 0) return res.status(200).json({ ok: true, updated: 0, note: 'no picks yet' });

    const { nameMap: playerNameMap } = await fetchPlayerTeamMap();
    const gameStatsCache = {};
    const next = { ...data, playerScores: { ...(data.playerScores || {}) } };
    let updated = 0;

    for (const week of weeks) {
      const gameStatus = await fetchWeekGameStatus(week, seasonYear);
      const nextWeekScores = { ...(next.playerScores[week] || {}) };
      let weekChanged = false;

      // Every game that's actually started this week, deduplicated by gameId — not just the
      // games containing a player someone in the pool happens to have picked. Computing stats
      // for the whole week's slate (not just picked players) is what lets PPG and weekly-score
      // history show real data for every player, not just whoever got rostered by somebody.
      const startedGameIds = new Set();
      Object.values(gameStatus).forEach(status => {
        if (status?.started) startedGameIds.add(status.gameId);
      });

      for (const gameId of startedGameIds) {
        if (!gameStatsCache[gameId]) gameStatsCache[gameId] = await fetchGameStats(gameId);
        const gameData = gameStatsCache[gameId];

        // Skill-position players — a player can have more than one stat-category row (e.g. a QB
        // who also rushed), so group by playerId first and sum across all of that player's rows.
        const rowsByPlayer = {};
        gameData.players.forEach(row => {
          if (!row.playerId) return;
          (rowsByPlayer[row.playerId] = rowsByPlayer[row.playerId] || []).push(row);
        });
        for (const [playerId, rows] of Object.entries(rowsByPlayer)) {
          const isKicker = rows.some(r => (r.category || '').toLowerCase().includes('kick'));
          let exactFGs = [];
          if (isKicker) {
            // Match by playerId first; fall back to matching the kicker's name directly against
            // this player's roster name, since the box score's own field-goal play text doesn't
            // always carry a resolved athlete id.
            const rosterName = playerNameMap[playerId];
            exactFGs = gameData.fieldGoals
              .filter(fg => fg.playerId === playerId || (rosterName && namesMatch(fg.kickerName, rosterName)))
              .map(fg => fg.yards);
          }
          let total = 0;
          rows.forEach(row => {
            total += computeFantasyPoints(row.category, row.stats, (row.category || '').toLowerCase().includes('kick') ? exactFGs : undefined);
          });
          const points = Math.round(total * 10) / 10;
          if (nextWeekScores[playerId] !== points) { nextWeekScores[playerId] = points; weekChanged = true; updated++; }
        }

        // D/ST — both teams in this game, not just one someone happened to pick.
        gameData.scores.forEach(s => {
          if (!s.abbr) return;
          const points = Math.round(computeDstPoints(s.abbr, gameData) * 10) / 10;
          if (nextWeekScores[s.abbr] !== points) { nextWeekScores[s.abbr] = points; weekChanged = true; updated++; }
        });
      }

      if (weekChanged) next.playerScores[week] = nextWeekScores;
    }

    if (updated > 0) {
      // Fetching box scores takes a while, and people keep making picks meanwhile — so re-read the pool right
      // before saving and change ONLY the scores, under the same lock the pool page saves use. (Saving the copy
      // read at the start used to wipe out any pick made during the sync.)
      const lockKey = 'lineup-pool-v1:lock';
      let got = null;
      for (let i = 0; i < 40 && !got; i++) {
        got = await kv.set(lockKey, '1', { nx: true, ex: 10 });
        if (!got) await new Promise(r => setTimeout(r, 100));
      }
      if (!got) return res.status(200).json({ ok: true, updated: 0, note: 'pool busy, will retry next run' });
      try {
        const latest = (await kv.get('lineup-pool-v1')) || data;
        const scores = { ...(latest.playerScores || {}) };
        for (const w of Object.keys(next.playerScores || {})) scores[w] = { ...(scores[w] || {}), ...next.playerScores[w] };
        await kv.set('lineup-pool-v1', { ...latest, playerScores: scores });
        await kv.set('lineup-pool-v1:rev', Date.now().toString(36)); // lets open pages notice the change
      } finally { await kv.del(lockKey); }
    }
    return res.status(200).json({ ok: true, syncedAt: new Date().toISOString(), updated });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
}

// Shared with api/sync-poultry.js (the Poultry Bowl pool uses the same stat parsing and scoring).
export { fetchGameStats, computeFantasyPoints, computeDstPoints, pickStat, namesMatch };
