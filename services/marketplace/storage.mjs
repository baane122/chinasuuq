import { DatabaseSync } from 'node:sqlite';

export function openLedger(filename = ':memory:') {
  const db = new DatabaseSync(filename, { enableDoubleQuotedStringLiterals: false });
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS checkout (
      order_id TEXT PRIMARY KEY, snapshot TEXT NOT NULL, amount INTEGER NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('opening','open','paid','review')), sid TEXT UNIQUE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS wallet_intents (
      order_id TEXT PRIMARY KEY REFERENCES checkout(order_id),
      method TEXT NOT NULL, account_tag TEXT NOT NULL,
      last_result TEXT NOT NULL CHECK(last_result IN ('review','pending','failed','insufficient','paid'))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS deliveries (
      event_id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES checkout(order_id), sid TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS payment_events (
      order_id TEXT PRIMARY KEY REFERENCES checkout(order_id), sid TEXT UNIQUE NOT NULL, amount INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS budgets (
      provider TEXT PRIMARY KEY CHECK(provider IN ('apify','apish')),
      granted INTEGER NOT NULL CHECK(granted >= 0),
      reserved INTEGER NOT NULL CHECK(reserved >= 0 AND reserved <= granted),
      expires_at INTEGER NOT NULL
    ) STRICT;
    -- Keep the existing two-provider ledger and its CHECK constraint intact.
    CREATE TABLE IF NOT EXISTS dataguru_budget (
      provider TEXT PRIMARY KEY CHECK(provider='dataguru'),
      granted INTEGER NOT NULL CHECK(granted BETWEEN 0 AND 1000000),
      reserved INTEGER NOT NULL CHECK(reserved BETWEEN 0 AND granted),
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS meter (
      id INTEGER PRIMARY KEY, created_at INTEGER NOT NULL, provider TEXT NOT NULL, market TEXT NOT NULL,
      kind TEXT NOT NULL, ceiling INTEGER NOT NULL, outcome TEXT NOT NULL
    ) STRICT;
  `);
  return db;
}

export function transaction(db, operation) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const value = operation();
    if (value && typeof value.then === 'function') throw new Error('Use synchronous transaction');
    db.exec('COMMIT');
    return value;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Table names only come from this fixed pair, never from a request.
const budgetTable = provider => provider === 'dataguru' ? 'dataguru_budget' : 'budgets';

export function budgetFor(db, provider) {
  return db.prepare(`SELECT * FROM ${budgetTable(provider)} WHERE provider=?`).get(provider);
}

// Call from a trusted operator task after confirming the account is on a free-only plan.
// Only the first grant in a billing interval succeeds, including across process restarts.
export function grantFreeAllowance(db, { provider, units, expiresAt, freeOnlyConfirmed }) {
  const max = provider === 'apify' ? 5_000_000 : provider === 'apish' ? 1_000 :
    provider === 'dataguru' ? 1_000_000 : 0;
  const now = Date.now();
  if (freeOnlyConfirmed !== true || !Number.isSafeInteger(units) || units < 1 || units > max ||
    !Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt - now > 32 * 86_400_000)
    throw new Error('Free allowance unconfirmed or out of range');
  const result = db.prepare(`INSERT INTO ${budgetTable(provider)} VALUES (?, ?, 0, ?)
    ON CONFLICT(provider) DO UPDATE SET granted=excluded.granted, reserved=0, expires_at=excluded.expires_at
    WHERE expires_at<=?`).run(provider, units, expiresAt, now);
  if (!result.changes) throw new Error('Current allowance still active');
}

export function stopProvider(db, provider) {
  db.prepare(`UPDATE ${budgetTable(provider)} SET granted=reserved WHERE provider=?`).run(provider);
}

export function reserve(db, { provider, market, kind, ceiling }) {
  if (!Number.isSafeInteger(ceiling) || ceiling < 1) throw new Error('Invalid reservation');
  return transaction(db, () => {
    const now = Date.now();
    const result = db.prepare(`UPDATE ${budgetTable(provider)} SET reserved=reserved+?
      WHERE provider=? AND granted-reserved>=? AND expires_at>?`).run(ceiling, provider, ceiling, now + 120_000);
    if (!result.changes) return null;
    return db.prepare(`INSERT INTO meter(created_at,provider,market,kind,ceiling,outcome)
      VALUES (?,?,?,?,?,'reserved')`).run(now, provider, market, kind, ceiling).lastInsertRowid;
  });
}

export function usage(db) {
  const budgets = db.prepare(`SELECT provider,granted,reserved,granted-reserved AS remaining,expires_at AS expiresAt
    FROM (SELECT * FROM budgets UNION ALL SELECT * FROM dataguru_budget)`).all();
  const counts = db.prepare('SELECT provider,market,kind,outcome,count(*) AS calls FROM meter GROUP BY provider,market,kind,outcome').all();
  return { budgets, lifetimeCalls: counts };
}
