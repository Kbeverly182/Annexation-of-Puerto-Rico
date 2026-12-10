// The Jones League rules, as text, shown on the landing page and the Rules tab. (Edit here to change both.)
export const JONES_RULES = [
  {
    heading: 'Your roster',
    body: ['8 spots: QB, RB, RB, WR, WR, TE, K, D/ST. There is no bench, so you can never have more players at a position than you have spots. You can have an open spot (for example after dropping a player whose team was eliminated) and fill it later.'],
  },
  {
    heading: 'Scoring (full points — no decimals)',
    body: [
      '1 point for every 10 yards rushing or receiving. 1 point for every 25 yards passing. Each type is rounded down on its own, so 29 rushing yards + 55 receiving yards = 2 + 5 = 7 points, not 8.',
      '6 points for every touchdown. 2 points for a 2-point conversion (passing, rushing or receiving).',
      '−1 for each interception thrown. −1 for each lost fumble.',
      'Kickers: 3 points for a field goal under 40 yards, 4 for 40–49 yards, 5 for 50+ yards, and 1 for each extra point.',
      'D/ST: 10 points for a shutout (zero points allowed — once a team scores on the defense this drops to zero), 6 for a defensive or special-teams touchdown, 2 for a safety, 2 for each interception and each fumble recovery, and 1 for each sack.',
    ],
  },
  {
    heading: 'How your team score works',
    body: [
      'Your team score is the total points from your 8 positions (QB, RB, RB, WR, WR, TE, K, D/ST). The highest team total after the Super Bowl wins.',
      'Within a position, games do NOT add up across the playoffs:',
      'Each position scores its best single game while the player was on your roster. If Josh Allen scores 26 in round one and 24 in round two, your QB total is 26 — not 50.',
      'For RB and WR (two spots each) it is your two best different players. If Davante Adams scores 18 and Parker Washington scores 5 in round one and they repeat it in round two, you cannot use Adams’ 18 in both spots — it is still 18 and 5.',
      'Add the eight position scores together and that is your team total.',
    ],
  },
  {
    heading: 'Free agents & waivers',
    body: [
      'Free agent: any player nobody owns whose NFL team has not started playing yet this week. You can add a free agent instantly — you drop a player of the same position (rosters have exact spots), and the add happens right away.',
      'On waivers: once a player’s NFL team starts playing in a given week, he goes on waivers. He stays there until the weekly waiver run on Wednesday at 3:00 AM ET. Anyone nobody claims at that run becomes a free agent again — until his team plays again.',
      'Dropped players: any player you drop (by a free add or by winning a claim) goes on waivers for 24 hours. Claims for him are processed exactly 24 hours after he was dropped. If his team has already played that week, he stays on waivers until Wednesday’s run instead.',
      'A claim is an add + a drop of the same position — or an add that drops nobody, as long as you have an open spot at that position when the claim is processed. You can also just drop a player with no add. You can queue as many claims as you like and rank them. The lowest score picks first, then the next lowest, and so on. Each pass through the order, every team gets one successful claim (its highest-ranked claim that is still available), and passes repeat until everyone’s claims are used up.',
      'Your claims are ONE list, tried in order across all positions (#1 first). The same dropped player can appear in several claims anywhere in the list. Example: #1 drop RB-A for the best RB, #2 drop your WR for the best WR, #3 drop RB-A for the second-best RB. If #1 fails, #2 is tried in the same round — so you get the best WR before you ever settle for the second-best RB. If #1 wins, RB-A is gone, so #3 is skipped automatically.',
      'You never lose a player for nothing: a claim only goes through if you get the player you asked for. A claim that comes after a better choice for the same dropped player waits until that better choice has had its turn (for example, if your first choice is on waivers until Wednesday, a later claim dropping the same player waits for that Wednesday run).',
      'First round only (Wild Card weekend): because some teams are on a bye, “lowest score” is measured as your total divided by the number of your positions that played, so the order is fair. For example, 80 points from 8 positions (10.0 each) picks ahead of 79 points from 7 positions (11.3 each). Every round after that, the order is simply the lowest total first. Ties go to the team with fewer positions played, then to the league’s tiebreak order.',
    ],
  },
  {
    heading: 'Trades',
    body: [
      'Trades open right after the last game of the week and stay open until the next round kicks off. One team offers, the other accepts or declines. Trades can be uneven (2 for 1), but nobody may end up with more players at a position than they have spots for. Whoever would go over drops a player before the trade, or names who they will drop as part of the trade (the proposer when making the offer, the other team when accepting). Players dropped that way go on 24-hour waivers like any other drop.',
      'No trade may have a contingency — the trade is at face value. No money can be offered and no post-trade agreements can be made.',
    ],
  },
  {
    heading: 'Money',
    body: ['$40 per team. Payouts are approximately 65% / 20% / 10% (the actual payouts are set before the draft based on the number of teams).'],
  },
];
