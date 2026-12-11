// Turn order for a multi-agent discussion: round robin plus "@name" jumps.
// Pure functions, no imports, no mutation (runs in Node and in QuickJS).

const MAX_MEMBER_JUMPS = 2;
const BOUNDARY = /[\s.,:;!?)\]}"'，。：、；！？）]/;

export function newTurns(names, maxRounds = 3) {
  return { names: names.slice(), round: 1, maxRounds, spoken: [], jumps: [], memberJumps: 0, paused: false };
}

// Names written as "@name" followed by end, whitespace or punctuation.
// Returns names in order of appearance, deduplicated.
export function mentions(text, names) {
  const found = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "@") continue;
    for (const name of names) {
      if (!text.startsWith(name, i + 1)) continue;
      const next = text[i + 1 + name.length];
      if (next !== undefined && !BOUNDARY.test(next)) continue;
      if (!found.includes(name)) found.push(name);
      break;
    }
  }
  return found;
}

export function addMessage(t, from, text) {
  const jumps = t.jumps.slice();
  let memberJumps = t.memberJumps;
  for (const name of mentions(text, t.names)) {
    if (name === from) continue;
    if (from !== "owner" && memberJumps >= MAX_MEMBER_JUMPS) break;
    if (jumps.includes(name)) continue;
    jumps.push(name);
    if (from !== "owner") memberJumps++;
  }
  return { ...t, names: t.names.slice(), spoken: t.spoken.slice(), jumps, memberJumps };
}

export function nextSpeaker(t) {
  if (t.jumps.length > 0) {
    const name = t.jumps[0];
    const spoken = t.spoken.includes(name) ? t.spoken.slice() : t.spoken.concat(name);
    return { name, turns: { ...t, names: t.names.slice(), spoken, jumps: t.jumps.slice(1) } };
  }
  const name = t.names.find((n) => !t.spoken.includes(n));
  if (name !== undefined) {
    return { name, turns: { ...t, names: t.names.slice(), spoken: t.spoken.concat(name), jumps: [] } };
  }
  if (t.round >= t.maxRounds || t.names.length === 0) return { limit: true };
  const next = { ...t, names: t.names.slice(), round: t.round + 1, spoken: [], jumps: [], memberJumps: 0 };
  return nextSpeaker(next);
}

export function moreRound(t) {
  return { ...t, names: t.names.slice(), spoken: t.spoken.slice(), jumps: t.jumps.slice(), maxRounds: t.maxRounds + 1 };
}
