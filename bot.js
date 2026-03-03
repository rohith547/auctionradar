const TelegramBot = require('node-telegram-bot-api');
const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID } = require('./config');
const { addKeyword, removeKeyword, listKeywords, clearWishlist } = require('./db');
const { scrapeDeals, scrapeAutoDeals } = require('./scraper');
const { sendDailyDigest, sendMessage } = require('./notify');

const bot = new TelegramBot(TELEGRAM_BOT_TOKEN, {
  polling: { interval: 2000, autoStart: false, params: { timeout: 10 } }
});

console.log('[Bot] AuctionRadar bot is running...');

// Skip any commands sent while bot was offline
bot.getUpdates({ offset: -1 }).then(() => {
  bot.startPolling();
}).catch(() => {
  bot.startPolling();
});

// ── Security: only respond to the owner ──────────────────
function isOwner(msg) {
  return msg.chat.id === TELEGRAM_CHAT_ID;
}

// ── /start ────────────────────────────────────────────────
bot.onText(/\/start/, (msg) => {
  if (!isOwner(msg)) return;
  bot.sendMessage(msg.chat.id,
    `👋 *Welcome to AuctionRadar!*\n\n` +
    `I'll search Nellis Auction (Dallas/Denton) daily and send you the best deals.\n\n` +
    `*Commands:*\n` +
    `/add <keyword> — Add item to wishlist\n` +
    `/remove <keyword> — Remove from wishlist\n` +
    `/list — Show your wishlist\n` +
    `/search — Search your wishlist now\n` +
    `/deals — 🔥 Auto best 5 deals (no wishlist needed)\n` +
    `/help — Show this message\n\n` +
    `📍 Location: Dallas, TX (pickup at Denton)\n` +
    `⏰ Daily digest: 8:00 AM`,
    { parse_mode: 'Markdown' }
  );
});

// ── /help ─────────────────────────────────────────────────
bot.onText(/\/help/, (msg) => {
  if (!isOwner(msg)) return;
  bot.sendMessage(msg.chat.id,
    `*AuctionRadar Commands:*\n\n` +
    `➕ /add baby carrier\n` +
    `➕ /add stroller min:70 _(custom min savings %)_\n` +
    `➖ /remove baby carrier\n` +
    `🗑️ /clear — remove ALL wishlist items\n` +
    `📋 /list — see your wishlist\n` +
    `🔍 /search — search wishlist now (~1-2 min)\n` +
    `🔥 /deals — auto best 5 deals, no wishlist needed\n` +
    `⏸ /pause — stop daily alerts\n` +
    `▶️ /resume — resume daily alerts`,
    { parse_mode: 'Markdown' }
  );
});

// ── /add <keyword> [min:<pct>] ────────────────────────────
bot.onText(/\/add (.+)/, (msg, match) => {
  if (!isOwner(msg)) return;
  const input = match[1].trim();

  // Parse optional min:<number> suffix  e.g. "stroller min:70"
  const minMatch = input.match(/\bmin:(\d+)\b/i);
  const minSavings = minMatch ? parseInt(minMatch[1]) : 80;
  const keyword = input.replace(/\bmin:\d+\b/i, '').trim();

  if (!keyword) {
    bot.sendMessage(msg.chat.id, '⚠️ Please provide a keyword. Example: /add baby carrier');
    return;
  }

  const added = addKeyword(keyword, minSavings);
  if (added) {
    bot.sendMessage(msg.chat.id,
      `✅ Added *"${keyword}"* to wishlist (min ${minSavings}% savings)\n` +
      `Use /list to see all keywords.`,
      { parse_mode: 'Markdown' }
    );
  } else {
    bot.sendMessage(msg.chat.id, `ℹ️ *"${keyword}"* is already in your wishlist.`, { parse_mode: 'Markdown' });
  }
});

// ── /remove <keyword> ─────────────────────────────────────
bot.onText(/\/remove (.+)/, (msg, match) => {
  if (!isOwner(msg)) return;
  const keyword = match[1].trim();
  const removed = removeKeyword(keyword);
  if (removed) {
    bot.sendMessage(msg.chat.id, `🗑️ Removed *"${keyword}"* from wishlist.\n\nUse /list to see what's left.`, { parse_mode: 'Markdown' });
  } else {
    bot.sendMessage(msg.chat.id, `⚠️ *"${keyword}"* not found.\n\nUse /list to see exact keywords.`, { parse_mode: 'Markdown' });
  }
});

// ── /clear (remove all wishlist items) ───────────────────
bot.onText(/\/clear/, (msg) => {
  if (!isOwner(msg)) return;
  const count = clearWishlist();
  if (count > 0) {
    bot.sendMessage(msg.chat.id, `🗑️ Cleared all *${count}* item${count > 1 ? 's' : ''} from your wishlist.\n\nUse /add <keyword> to start fresh.`, { parse_mode: 'Markdown' });
  } else {
    bot.sendMessage(msg.chat.id, '📋 Wishlist is already empty.');
  }
});

// ── /list ─────────────────────────────────────────────────
bot.onText(/\/list/, (msg) => {
  if (!isOwner(msg)) return;
  const keywords = listKeywords();
  if (keywords.length === 0) {
    bot.sendMessage(msg.chat.id, '📋 Your wishlist is empty.\n\nUse /add <keyword> to get started!');
    return;
  }
  const lines = keywords.map((k, i) => `${i + 1}. *${k.keyword}* — min ${k.min_savings}% off`).join('\n');
  bot.sendMessage(msg.chat.id,
    `📋 *Your Wishlist (${keywords.length} items):*\n\n${lines}\n\n_Use /remove <keyword> to delete_`,
    { parse_mode: 'Markdown' }
  );
});

// ── /search (manual trigger — uses wishlist) ──────────────
bot.onText(/\/search/, async (msg) => {
  if (!isOwner(msg)) return;
  const keywords = listKeywords();
  if (keywords.length === 0) {
    bot.sendMessage(msg.chat.id, '⚠️ Your wishlist is empty!\n\nUse /add <keyword> to add items, or use /deals for auto best deals.');
    return;
  }
  // Instant acknowledgement so user knows bot is alive
  await bot.sendMessage(msg.chat.id, `⏳ Got it! Searching ${keywords.length} keyword${keywords.length > 1 ? 's' : ''} on Nellis Auction...\n\n_This takes 1-2 min. Sit tight!_ ☕`, { parse_mode: 'Markdown' });
  try {
    const deals = await scrapeDeals(keywords);
    await sendDailyDigest(deals);
  } catch (err) {
    bot.sendMessage(msg.chat.id, `❌ Search failed: ${err.message}`);
    console.error('[Bot] Search error:', err);
  }
});

// ── /deals (auto best 5 — no wishlist needed) ────────────
bot.onText(/\/deals/, async (msg) => {
  if (!isOwner(msg)) return;
  // Instant acknowledgement
  await bot.sendMessage(msg.chat.id, `⏳ Got it! Scanning all baby/infant categories for the best 5 deals...\n\n_This takes 2-3 min. Sit tight!_ ☕`, { parse_mode: 'Markdown' });
  try {
    const deals = await scrapeAutoDeals();
    if (deals.length === 0) {
      bot.sendMessage(msg.chat.id, '😕 No standout deals found right now. Try again later or use /search with your wishlist.');
      return;
    }
    await sendDailyDigest(deals);
  } catch (err) {
    bot.sendMessage(msg.chat.id, `❌ Auto-deals failed: ${err.message}`);
    console.error('[Bot] Auto-deals error:', err);
  }
});

// ── Unknown commands ──────────────────────────────────────
bot.on('message', (msg) => {
  if (!isOwner(msg)) return;
  if (msg.text && !msg.text.startsWith('/')) {
    bot.sendMessage(msg.chat.id, `💬 Use /help to see available commands.`);
  }
});

bot.on('polling_error', (err) => {
  console.error('[Bot] Polling error:', err.message);
  if (err.code === 'EFATAL') {
    console.log('[Bot] Restarting polling in 5s...');
    setTimeout(() => bot.startPolling(), 5000);
  }
});

process.on('uncaughtException', (err) => console.error('[Bot] Uncaught exception:', err.message));
process.on('unhandledRejection', (err) => console.error('[Bot] Unhandled rejection:', err?.message || err));

module.exports = bot;
