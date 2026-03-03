/**
 * AuctionRadar Setup Script
 * Run once: node setup.js
 * Guides you through getting your Telegram bot token and chat ID.
 */
const readline = require('readline');
const fs = require('fs');
const path = require('path');
const https = require('https');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise(resolve => rl.question(q, resolve));

async function getUpdates(token) {
  return new Promise((resolve, reject) => {
    https.get(`https://api.telegram.org/bot${token}/getUpdates`, (res) => {
      let data = '';
      res.on('data', chunk => (data += chunk));
      res.on('end', () => {
        try { resolve(JSON.parse(data)); }
        catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

async function sendTest(token, chatId) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ chat_id: chatId, text: '✅ AuctionRadar is connected! Setup complete.' });
    const opts = {
      hostname: 'api.telegram.org',
      path: `/bot${token}/sendMessage`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    };
    const req = https.request(opts, (res) => {
      let data = '';
      res.on('data', c => (data += c));
      res.on('end', () => resolve(JSON.parse(data)));
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

(async () => {
  console.log('\n╔══════════════════════════════════════╗');
  console.log('║     AuctionRadar — First-Time Setup  ║');
  console.log('╚══════════════════════════════════════╝\n');

  // Check if .env already exists
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    const overwrite = await ask('⚠️  .env already exists. Overwrite? (y/N): ');
    if (overwrite.toLowerCase() !== 'y') {
      console.log('Setup cancelled.');
      rl.close();
      return;
    }
  }

  console.log('📱 STEP 1: Create a Telegram Bot');
  console.log('─────────────────────────────────');
  console.log('1. Open Telegram on your phone');
  console.log('2. Search for @BotFather and start a chat');
  console.log('3. Send: /newbot');
  console.log('4. Give your bot a name (e.g. "My Auction Radar")');
  console.log('5. Give it a username (e.g. "myauctionradar_bot")');
  console.log('6. BotFather will give you a TOKEN like: 123456789:ABCdef...\n');

  const token = await ask('🔑 Paste your bot token here: ');
  const cleanToken = token.trim();

  if (!cleanToken.match(/^\d+:[A-Za-z0-9_-]+$/)) {
    console.log('\n❌ That doesn\'t look like a valid bot token. Please try again.');
    rl.close();
    return;
  }

  console.log('\n📱 STEP 2: Get Your Chat ID');
  console.log('────────────────────────────');
  console.log('1. In Telegram, search for your bot by its username');
  console.log('2. Start a chat with it and send any message (e.g. "hello")');
  console.log('3. Press Enter here when done...');
  await ask('   [Press Enter after messaging your bot] ');

  console.log('\n🔍 Fetching your Chat ID...');
  try {
    const updates = await getUpdates(cleanToken);
    if (!updates.ok || updates.result.length === 0) {
      console.log('❌ No messages found. Make sure you sent a message to your bot first.');
      rl.close();
      return;
    }

    const chatId = updates.result[updates.result.length - 1].message.chat.id;
    console.log(`✅ Found your Chat ID: ${chatId}`);

    console.log('\n⚙️  STEP 3: Configuration');
    console.log('──────────────────────────');
    const hourInput = await ask('⏰ What hour to send daily deals? (0-23, default 8 = 8AM): ');
    const hour = parseInt(hourInput) || 8;

    const savingsInput = await ask('📊 Minimum savings % to show deals? (default 80): ');
    const savings = parseInt(savingsInput) || 80;

    // Write .env
    const envContent = [
      `TELEGRAM_BOT_TOKEN=${cleanToken}`,
      `TELEGRAM_CHAT_ID=${chatId}`,
      `NELLIS_LOCATION=Dallas`,
      `MIN_SAVINGS_PCT=${savings}`,
      `DAILY_SCHEDULE_HOUR=${hour}`,
    ].join('\n') + '\n';

    fs.writeFileSync(envPath, envContent);
    console.log('\n✅ .env file created securely.');

    // Send test message
    console.log('📨 Sending test message to your Telegram...');
    const result = await sendTest(cleanToken, chatId);
    if (result.ok) {
      console.log('✅ Test message sent! Check your Telegram.\n');
    } else {
      console.log('⚠️  Could not send test message:', result.description);
    }

    console.log('╔══════════════════════════════════════╗');
    console.log('║          Setup Complete! 🎉           ║');
    console.log('╠══════════════════════════════════════╣');
    console.log(`║  Daily alerts: ${String(hour).padStart(2,'0')}:00 AM (Central)     ║`);
    console.log(`║  Min savings:  ${savings}%                    ║`);
    console.log('║                                      ║');
    console.log('║  Start the app:  npm start           ║');
    console.log('║  Then in Telegram, send your bot:    ║');
    console.log('║  /add baby carrier                   ║');
    console.log('║  /add stroller                       ║');
    console.log('║  /search  (to test now)              ║');
    console.log('╚══════════════════════════════════════╝\n');

  } catch (err) {
    console.log('\n❌ Error:', err.message);
  }

  rl.close();
})();
