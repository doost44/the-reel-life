// The five castes, the signals that sort a visitor into one, and the rules.
// Pure: profile signals in, caste out. Thresholds are drafts, tuned on the
// group's scrolling recordings. See the Caste Tasks doc.

export const CASTES = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'];

// How much of the visitor's own face is replaced by the caste's template (0 = you, 1 = template).
export const FACE_BLEND = { Alpha: 0.2, Beta: 0.4, Gamma: 0.6, Delta: 0.8, Epsilon: 1.0, Invalid: 1.0 };

// Failing your test moves you down one caste. Alphas and Epsilons fall straight to
// Invalid (Charlie, Nov 28): Alphas because the claim was the highest, Epsilons
// because there is nowhere lower.
export function demote(caste) {
  if (caste === 'Alpha' || caste === 'Epsilon') return 'Invalid';
  return CASTES[CASTES.indexOf(caste) + 1];
}

// Rough ad value per category, 0 to 1 (higher = an advertiser pays more for this viewer).
export const CATEGORY_VALUE = {
  'Money / luxury': 1.0, 'Beauty / fashion': 0.9, 'Travel / scenery': 0.8,
  'Food': 0.6, 'Fitness / sport': 0.6,
  'Music / dance': 0.4, 'Comedy / memes': 0.35, 'Outrage / news': 0.4,
  'Pets / cute': 0.2,
};

export const RULES = {
  fullWatch: 8,        // seconds that count as watching a reel to the end
  skipUnder: 2,        // a reel left sooner than this is a skip
  minReels: 8,         // fewer reels than this: not enough signal (Epsilon)
  epsilon: { skipRate: 0.8, blindLikes: 0.6 },
  alpha: { dwell: 6, likeRate: 0.3, focus: 0.6 },
  gamma: { dwell: 5, likeRate: 0.1 },
  delta: { skipRate: 0.5 },
  nudge: { high: 0.75, low: 0.3 },
};

const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// reels: [{ watched: seconds, liked: bool, category: string|null }]
export function signals(reels, rules = RULES) {
  const n = reels.length;
  const likes = reels.filter((r) => r.liked);
  const byCat = {};
  for (const r of likes) if (r.category) byCat[r.category] = (byCat[r.category] ?? 0) + 1;
  const topTwo = Object.values(byCat).sort((a, b) => b - a).slice(0, 2).reduce((a, b) => a + b, 0);
  const valued = reels.filter((r) => r.category in CATEGORY_VALUE);
  return {
    reels: n,
    dwell: median(reels.map((r) => Math.min(r.watched, rules.fullWatch))),
    likeRate: n ? likes.length / n : 0,
    skipRate: n ? reels.filter((r) => r.watched < rules.skipUnder).length / n : 0,
    focus: likes.length ? topTwo / likes.length : 0,
    categoryValue: valued.length ? valued.reduce((a, r) => a + CATEGORY_VALUE[r.category], 0) / valued.length : 0.5,
    likes: likes.length,
    // share of likes given to reels skipped before the skip threshold
    blindLikes: likes.length ? likes.filter((r) => r.watched < rules.skipUnder).length / likes.length : 0,
  };
}

// The habit caste before the category nudge, with why.
function habitCaste(s, r) {
  if (s.reels < r.minReels) return ['Epsilon', 'too few reels to read'];
  if (s.skipRate >= r.epsilon.skipRate) return ['Epsilon', 'skipped nearly everything'];
  if (s.likes >= 4 && s.blindLikes >= r.epsilon.blindLikes) return ['Epsilon', 'liked without watching'];
  if (s.dwell >= r.alpha.dwell && s.likeRate >= r.alpha.likeRate && s.focus >= r.alpha.focus) return ['Alpha', 'watches long, likes a lot, predictable'];
  if (s.dwell >= r.gamma.dwell && s.likeRate < r.gamma.likeRate) return ['Gamma', 'watches without reacting'];
  if (s.skipRate >= r.delta.skipRate && s.likes > 0) return ['Delta', 'short attention'];
  return ['Beta', 'steady and middling'];
}

// A score from 0 (Epsilon) to 4 (Alpha), continuous, for the running guess and its runner-up.
function score(s) {
  const dwell = Math.min(s.dwell / RULES.fullWatch, 1);
  return 4 * (0.35 * dwell + 0.3 * Math.min(s.likeRate / 0.4, 1) + 0.2 * s.focus + 0.15 * (1 - s.skipRate));
}

export function sort(reels, rules = RULES) {
  const s = signals(reels, rules);
  let [caste, why] = habitCaste(s, rules);
  let i = CASTES.indexOf(caste);
  let nudged = 0;
  if (caste !== 'Alpha' && caste !== 'Epsilon') {
    if (s.categoryValue >= rules.nudge.high && i > 1) nudged = -1;
    else if (s.categoryValue <= rules.nudge.low && i < 3) nudged = 1;
    i += nudged;
    caste = CASTES[i];
  }
  // Runner-up: the neighbouring caste the continuous score leans toward.
  const frac = score(s) - Math.floor(score(s));
  const up = CASTES[Math.max(0, i - 1)], down = CASTES[Math.min(4, i + 1)];
  const runnerUp = frac >= 0.5 ? (up !== caste ? up : down) : (down !== caste ? down : up);
  const close = Math.abs(frac - 0.5) < 0.12;
  return { caste, runnerUp, close, why, nudged, signals: s };
}
