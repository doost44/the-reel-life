// The 11 stages of a visit: what the machine says, and how long each holds.
// Lines are drafts (see the visit wireframe). {caste}, {line}, {region} fill in.
export const STAGES = {
  idle:     { say: 'Sit. I have been waiting.' },
  seen:     { say: 'I see you. You have not been sorted.', hold: 4 },
  consent:  { say: 'Placing your phone means you agree to be sorted.' },
  you:      { say: 'Good. Show me what you like.', patience: 25, nudge: 'You have nothing to show me? Then I will guess.' },
  assessing:{ say: 'Noted.', fullAtReels: 30, fullAtSeconds: 180 },
  sorted:   { say: 'You are {caste}. {line}', hold: 5 },
  task:     { say: '{task}', limit: 30 },
  return:   { say: 'This was you. The caste stays.', hold: 3 },
  receipt:  { say: '', hold: 8 },
  wipe:     { say: 'Deleting you. It does not matter. The caste is full.', hold: 5 },
  reset:    { say: '', hold: 3 },
};

export const CONDITIONING = {
  Alpha: 'You were chosen. Choose for them.',
  Beta: 'Betas are needed. Betas are glad to be needed.',
  Gamma: 'You watched without reacting. React now.',
  Delta: 'Attention is all we ask. Give it.',
  Epsilon: 'You do not need to understand. Hold still.',
};

export const TASKS = {
  Alpha: 'Promote one of them. Press LIKE.',
  Beta: 'Rate what the lower castes will watch.',
  Gamma: 'Smile. Bigger. Again.',
  Delta: 'Watch to the end.',
  Epsilon: 'Hold still. For training.',
};

export const LEAVE = {
  gone: 10,       // nobody seen this long (before the phone is down): back to idle
  lifted: 10,     // phone off the platform this long during a visit: it ends early
};

export const ORDER = ['idle', 'seen', 'consent', 'you', 'assessing', 'sorted', 'task', 'return', 'receipt', 'wipe', 'reset'];
