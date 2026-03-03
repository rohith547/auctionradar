const cron = require('node-cron');
const { scrapeDeals } = require('./scraper');
const { sendDailyDigest, sendMessage } = require('./notify');
const { listKeywords, cleanup } = require('./db');
const { DAILY_SCHEDULE_HOUR } = require('./config');

// Start the Telegram bot (for commands from phone)
require('./bot');

// ── Daily cron job ────────────────────────────────────────
// Runs once a day at configured hour (default 8:00 AM local time)
const cronExpression = `0 ${DAILY_SCHEDULE_HOUR} * * *`;
console.log(`[Scheduler] Daily search scheduled at ${DAILY_SCHEDULE_HOUR}:00 AM (cron: ${cronExpression})`);

cron.schedule(cronExpression, async () => {
  console.log(`[Scheduler] Running daily auction search...`);
  cleanup(); // Remove old seen items

  const keywords = listKeywords();
  if (keywords.length === 0) {
    console.log('[Scheduler] Wishlist is empty — skipping search.');
    return;
  }

  try {
    const deals = await scrapeDeals(keywords);
    await sendDailyDigest(deals);
    console.log(`[Scheduler] Done. Sent ${deals.length} deal(s).`);
  } catch (err) {
    console.error('[Scheduler] Error:', err.message);
    await sendMessage(`⚠️ AuctionRadar daily search failed:\n\`${err.message}\``);
  }
}, {
  timezone: 'America/Chicago' // Central Time (Denton, TX)
});

console.log('[AuctionRadar] ✅ Running! Bot is listening for commands.');
console.log('[AuctionRadar] Use Ctrl+C to stop.\n');
