// The visit in three acts (Engage, Result, Proof), then the wipe. Each stage's
// line and hold. {caste}, {line}, {test}, {proof} fill in. Lines are drafts.
export const STAGES = {
  // Engage
  idle:     { say: 'Sit. I have been waiting.' },
  seen:     { say: 'I see you. You have not been sorted.', hold: 4 },
  consent:  { say: 'Placing your phone means you agree to be sorted, in public.' },
  you:      { say: 'Good. Show me what you like.', patience: 25, guessAfter: 5, nudge: 'You have nothing to show me? Then I will guess.' },
  assessing:{ say: 'Noted.', fullAtReels: 30, fullAtSeconds: 180 },
  // Result
  sorted:   { say: 'You are {caste}. {line}', hold: 5 },
  // Proof
  task:     { say: '{test}', limit: 30 },
  proof:    { say: '{proof}', hold: 6 },
  // The wipe (the take-home QR shows here)
  // The wall keeps the visitor unless they press STOP here (Charlie, Nov 30).
  wipe:     { say: 'Deleting your data. Take your profile. The wall keeps you as I saw you. Press STOP to erase your face.', hold: 12,
              stop: 'Stopped. Deleting everything. Nothing kept.', left: 'Leave. You were nearly sorted. Nothing kept.',
              erase: 'Erased. Your face is gone from the wall. Nothing kept.' },
  reset:    { say: '', hold: 3 },
};

// The machine's claim about each caste, said at the verdict.
export const CONDITIONING = {
  Alpha: 'You are the most intelligent viewer in the room. Prove it.',
  Beta: 'You are reliable. Prove you are human.',
  Gamma: 'You are perceptive. Show me.',
  Delta: 'You are impulsive. Wait.',
  Epsilon: 'You will not be tested. You will be averaged.',
};

// The instruction each test opens with.
export const TESTS = {
  Alpha: 'Complete the pattern. Turn toward your answer. LIKE to confirm.',
  Beta: 'Select every image where this person looks interested.',
  Gamma: 'React when asked.',
  Delta: 'One reel now, or two if you wait fifteen seconds.',
  Epsilon: 'Hold still.',
};

export const LEAVE = {
  gone: 10,       // nobody seen this long (before the phone is down): back to idle
  lifted: 10,     // phone off the platform this long during a visit: it ends early
};

export const ORDER = ['idle', 'seen', 'consent', 'you', 'assessing', 'sorted', 'task', 'proof', 'wipe', 'reset'];
