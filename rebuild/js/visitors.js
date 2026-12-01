// Five fake visitors, one per caste profile. Each is a list of reels:
// [seconds watched, liked, category]. These stand in until the group's
// scrolling recordings arrive, then real sessions join them.
const C = ['Food', 'Beauty / fashion', 'Money / luxury', 'Comedy / memes', 'Pets / cute', 'Fitness / sport', 'Outrage / news', 'Travel / scenery', 'Music / dance'];
const make = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
export const VISITORS = {
  // Watches long, likes a lot, sticks to food and fitness.
  Alpha: make(30, (i) => ({ watched: 7 + (i % 3), liked: i % 2 === 0, category: i % 4 === 0 ? 'Fitness / sport' : 'Food' })),
  // Steady, middling, a bit of everything.
  Beta: make(30, (i) => ({ watched: 4 + (i % 3), liked: i % 5 === 0, category: C[i % 9] })),
  // Watches everything, almost never likes.
  Gamma: make(30, (i) => ({ watched: 6 + (i % 3), liked: i === 10, category: C[i % 9] })),
  // Swipes past most, likes now and then.
  Delta: make(30, (i) => ({ watched: i % 3 === 0 ? 5 : 1, liked: i % 9 === 0, category: C[(i * 2) % 9] })),
  // Skips nearly everything.
  Epsilon: make(30, (i) => ({ watched: i % 7 === 0 ? 3 : 0.8, liked: false, category: C[i % 9] })),
};
