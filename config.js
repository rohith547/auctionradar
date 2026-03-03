require('dotenv').config();

module.exports = {
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
  TELEGRAM_CHAT_ID:   parseInt(process.env.TELEGRAM_CHAT_ID),
  NELLIS_LOCATION:    process.env.NELLIS_LOCATION || 'Dallas',
  MIN_SAVINGS_PCT:    parseInt(process.env.MIN_SAVINGS_PCT) || 80,
  // Run daily at this hour (24h format, local time)
  DAILY_SCHEDULE_HOUR: parseInt(process.env.DAILY_SCHEDULE_HOUR) || 8,
};
