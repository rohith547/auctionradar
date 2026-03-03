const Database = require('better-sqlite3');
const path = require('path');

const db = new Database(process.env.DB_PATH || path.join(__dirname, 'auctionradar.db'));

// Initialize tables
db.exec(`
  CREATE TABLE IF NOT EXISTS wishlist (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    keyword    TEXT NOT NULL COLLATE NOCASE,
    min_savings INT DEFAULT 80,
    active     INTEGER DEFAULT 1,
    added_at   TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS seen_items (
    item_id    TEXT PRIMARY KEY,
    title      TEXT,
    alerted_at TEXT DEFAULT (datetime('now'))
  );
`);

// ── Wishlist ─────────────────────────────────────────────
function addKeyword(keyword, minSavings = 80) {
  const exists = db.prepare('SELECT id FROM wishlist WHERE keyword = ? AND active = 1').get(keyword);
  if (exists) return false;
  db.prepare('INSERT INTO wishlist (keyword, min_savings) VALUES (?, ?)').run(keyword, minSavings);
  return true;
}

function removeKeyword(keyword) {
  const result = db.prepare('UPDATE wishlist SET active = 0 WHERE keyword = ? AND active = 1').run(keyword);
  return result.changes > 0;
}

function listKeywords() {
  return db.prepare('SELECT keyword, min_savings FROM wishlist WHERE active = 1 ORDER BY added_at').all();
}

function clearWishlist() {
  const result = db.prepare('UPDATE wishlist SET active = 0 WHERE active = 1').run();
  return result.changes;
}

// ── Seen items (deduplication — don't alert same item twice per day) ──
function wasAlertedToday(itemId) {
  const row = db.prepare(
    "SELECT 1 FROM seen_items WHERE item_id = ? AND alerted_at >= date('now')"
  ).get(itemId);
  return !!row;
}

function markAlerted(itemId, title) {
  db.prepare('INSERT OR REPLACE INTO seen_items (item_id, title, alerted_at) VALUES (?, ?, datetime("now"))').run(itemId, title);
}

// Clean up seen items older than 7 days
function cleanup() {
  db.prepare("DELETE FROM seen_items WHERE alerted_at < date('now', '-7 days')").run();
}

module.exports = { addKeyword, removeKeyword, listKeywords, clearWishlist, wasAlertedToday, markAlerted, cleanup };
