// Shared NFL team table (copy of the one in powerCore.js, kept separate so the Precision pool doesn't depend on the Power pool).
export const TEAMS = {
  ARI: ['Arizona Cardinals', 'NFC'], ATL: ['Atlanta Falcons', 'NFC'], BAL: ['Baltimore Ravens', 'AFC'], BUF: ['Buffalo Bills', 'AFC'],
  CAR: ['Carolina Panthers', 'NFC'], CHI: ['Chicago Bears', 'NFC'], CIN: ['Cincinnati Bengals', 'AFC'], CLE: ['Cleveland Browns', 'AFC'],
  DAL: ['Dallas Cowboys', 'NFC'], DEN: ['Denver Broncos', 'AFC'], DET: ['Detroit Lions', 'NFC'], GB: ['Green Bay Packers', 'NFC'],
  HOU: ['Houston Texans', 'AFC'], IND: ['Indianapolis Colts', 'AFC'], JAX: ['Jacksonville Jaguars', 'AFC'], KC: ['Kansas City Chiefs', 'AFC'],
  LV: ['Las Vegas Raiders', 'AFC'], LAC: ['Los Angeles Chargers', 'AFC'], LAR: ['Los Angeles Rams', 'NFC'], MIA: ['Miami Dolphins', 'AFC'],
  MIN: ['Minnesota Vikings', 'NFC'], NE: ['New England Patriots', 'AFC'], NO: ['New Orleans Saints', 'NFC'], NYG: ['New York Giants', 'NFC'],
  NYJ: ['New York Jets', 'AFC'], PHI: ['Philadelphia Eagles', 'NFC'], PIT: ['Pittsburgh Steelers', 'AFC'], SF: ['San Francisco 49ers', 'NFC'],
  SEA: ['Seattle Seahawks', 'NFC'], TB: ['Tampa Bay Buccaneers', 'NFC'], TEN: ['Tennessee Titans', 'AFC'], WAS: ['Washington Commanders', 'NFC'],
};
export const teamName = (abbr) => TEAMS[abbr]?.[0] || abbr;
export const logoUrl = (abbr) => `https://a.espncdn.com/i/teamlogos/nfl/500/${String(abbr).toLowerCase()}.png`;
