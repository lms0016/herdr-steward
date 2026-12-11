// Files of one discussion (Node only): paths, atomic state writes, the one-writer lock, the inbox.
// "Alive" always means a beat younger than STALE_MS, never a pid.

import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

export const BEAT_MS = Number(process.env.STEWARD_CHAT_BEAT_MS) || 5000;
export const STALE_MS = Number(process.env.STEWARD_CHAT_STALE_MS) || 30000;

export function pathsOf(statePath) {
  const abs = path.resolve(statePath);
  const base = abs.replace(/\.json$/i, "");
  return { state: abs, record: `${base}.md`, inbox: `${base}.inbox`, lock: `${base}.lock`, slug: path.basename(base) };
}

export const randomId = (bytes = 8) => randomBytes(bytes).toString("hex");

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// Write to a temp file next to the target, then rename. Windows: a reader holding the target
// open makes rename fail with EPERM/EBUSY, so retry up to 5 times 100 ms apart.
export function writeAtomic(file, text) {
  const tmp = `${file}.${randomId(4)}.tmp`;
  fs.writeFileSync(tmp, text);
  for (let i = 0; ; i++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (e) {
      if (i >= 5 || (e.code !== "EPERM" && e.code !== "EBUSY")) {
        fs.rmSync(tmp, { force: true });
        throw e;
      }
      sleepSync(100);
    }
  }
}

export function readState(statePath) {
  return JSON.parse(fs.readFileSync(statePath, "utf8"));
}

export function writeState(statePath, state) {
  writeAtomic(statePath, JSON.stringify(state, null, 2) + "\n");
}

function readLock(lockPath) {
  try {
    const raw = fs.readFileSync(lockPath, "utf8");
    try {
      return JSON.parse(raw);
    } catch {
      // Being written right now: its mtime stands in for `started`.
      return { id: null, started: fs.statSync(lockPath).mtimeMs };
    }
  } catch {
    return null;
  }
}

// The lock is alive when its holder beat (state.runner, same id) or created it (`started`)
// less than STALE_MS ago. `started` covers the moment between creating the lock and the first beat.
function lockAlive(p, lock, now) {
  let beat = 0;
  try {
    const r = readState(p.state).runner;
    if (r && lock.id && r.id === lock.id) beat = Number(r.beat) || 0;
  } catch {
    // unreadable state: only `started` counts
  }
  return now - Math.max(beat, Number(lock.started) || 0) < STALE_MS;
}

// Take the lock. Returns our id, or null when another holder is alive.
export function acquire(p) {
  const id = randomId();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const fd = fs.openSync(p.lock, "wx");
      fs.writeSync(fd, JSON.stringify({ id, pid: process.pid, started: Date.now() }));
      fs.closeSync(fd);
      // Read it back: a racing taker may have moved our fresh lock aside meanwhile.
      return owns(p, id) ? id : null;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    const lock = readLock(p.lock);
    if (!lock) continue; // released meanwhile
    if (lockAlive(p, lock, Date.now())) return null;
    if (!takeOver(p, lock)) return null;
  }
  return null;
}

// Move the stale lock aside under a unique name (only one racer's rename can win), then check
// it is the lock we judged stale. If another taker's fresh lock was moved instead, put it back.
function takeOver(p, stale) {
  const aside = `${p.lock}.${randomId(4)}.stale`;
  try {
    fs.renameSync(p.lock, aside);
  } catch {
    return true; // gone already: just try to create it again
  }
  const moved = readLock(aside);
  if (moved && moved.id !== stale.id) {
    try {
      fs.writeFileSync(p.lock, JSON.stringify(moved), { flag: "wx" });
    } catch {
      // a third taker got in: the moved holder sees owns() fail and stops
    }
    fs.rmSync(aside, { force: true });
    return false;
  }
  fs.rmSync(aside, { force: true });
  return true;
}

export function owns(p, id) {
  const lock = readLock(p.lock);
  return !!lock && lock.id === id;
}

export function release(p, id) {
  if (owns(p, id)) fs.rmSync(p.lock, { force: true });
}

// One message per file, `{ts}-{rand}.json`, written as .tmp then renamed so readers never see half a file.
export function drop(p, msg) {
  fs.mkdirSync(p.inbox, { recursive: true });
  const name = `${String(Date.now()).padStart(15, "0")}-${randomId(4)}.json`;
  const file = path.join(p.inbox, name);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(msg));
  fs.renameSync(`${file}.tmp`, file);
  return name;
}

// Inbox messages in name order: [{ file, msg }]; unreadable ones come back with msg null.
export function inbox(p) {
  let names;
  try {
    names = fs.readdirSync(p.inbox).filter((n) => n.endsWith(".json")).sort();
  } catch {
    return [];
  }
  return names.map((n) => {
    const file = path.join(p.inbox, n);
    try {
      return { file, msg: JSON.parse(fs.readFileSync(file, "utf8")) };
    } catch {
      return { file, msg: null };
    }
  });
}
