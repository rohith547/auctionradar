const TelegramBot = require('node-telegram-bot-api');
const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID } = require('./config');

let _bot = null;

function getBot() {
  if (!_bot) {
    _bot = new TelegramBot(TELEGRAM_BOT_TOKEN, { polling: false });
  }
  return _bot;
}

/**
 * Send a plain text message to the owner's chat.
 */
async function sendMessage(text) {
  try {
    await getBot().sendMessage(TELEGRAM_CHAT_ID, text, { parse_mode: 'Markdown', disable_web_page_preview: true });
  } catch (err) {
    // Fallback: strip markdown and send as plain text
    try {
      const plain = text.replace(/[_*`\[]/g, '');
      await getBot().sendMessage(TELEGRAM_CHAT_ID, plain, { disable_web_page_preview: true });
    } catch (e) {
      console.error('[Notify] Failed to send message:', e.message);
    }
  }
}

/**
 * Format and send the daily deal digest.
 */
async function sendDailyDigest(deals) {
  const today = new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

  if (deals.length === 0) {
    await sendMessage(
      `🛒 *AuctionRadar — ${today}*\n\nNo matching deals found today at Dallas/Denton.\nCheck back tomorrow or /add more keywords!`
    );
    return;
  }

  // Header
  let msg = `🛒 *AuctionRadar Daily Deals — ${today}*\n`;
  msg += `📍 Dallas/Denton | 🔥 ${deals.length} deal${deals.length > 1 ? 's' : ''} found\n`;
  msg += `${'─'.repeat(30)}\n\n`;

  deals.forEach((deal, i) => {
    const title = deal.title.length > 60 ? deal.title.substring(0, 57) + '...' : deal.title;
    const closing = deal.hoursLeft ? `⏰ Closes in ${deal.hoursLeft}h` : '⏰ Closing today';
    const dealBadge = deal.score >= 80 ? '🔥' : deal.score >= 65 ? '⭐' : '✅';

    msg += `${dealBadge} *${i + 1}. ${escapeMarkdown(title)}*\n`;
    msg += `💰 *$${deal.currentPrice}* bid  |  Retail $${deal.retailPrice}  |  *${deal.savings}% off*\n`;
    msg += `🏷️ _${deal.matchedKeyword}_  |  Bids: ${deal.bids}  |  Score: ${deal.score}/100  |  ${closing}\n`;
    msg += `🔗 [View Item](${deal.href})\n\n`;
  });

  msg += `${'─'.repeat(30)}\n`;
  msg += `💡 _Remember: +15% buyer's premium at checkout_\n`;
  msg += `📝 /list to see your wishlist | /add <keyword> to add more`;

  // Telegram has a 4096 char limit — split if needed
  if (msg.length <= 4096) {
    await sendMessage(msg);
  } else {
    // Send in chunks of max 10 deals per message
    await sendMessage(`🛒 *AuctionRadar Daily Deals — ${today}*\n📍 Dallas/Denton | 🔥 ${deals.length} deals found`);
    for (let i = 0; i < deals.length; i += 5) {
      const chunk = deals.slice(i, i + 5);
      let chunkMsg = '';
      chunk.forEach((deal, idx) => {
        const title = deal.title.length > 60 ? deal.title.substring(0, 57) + '...' : deal.title;
        const badge = deal.savings >= 95 ? '🔥' : deal.savings >= 90 ? '⭐' : '✅';
        chunkMsg += `${badge} *${i + idx + 1}. ${escapeMarkdown(title)}*\n`;
        chunkMsg += `💰 *$${deal.currentPrice}* | Retail $${deal.retailPrice} | *${deal.savings}% off* | ${deal.bids} bids\n`;
        chunkMsg += `🔗 [View Item](${deal.href})\n\n`;
      });
      await sendMessage(chunkMsg);
    }
  }
}

function escapeMarkdown(text) {
  // Escape all Telegram MarkdownV1 special chars
  return String(text).replace(/[_*`[]/g, '\\$&');
}

module.exports = { sendMessage, sendDailyDigest };
