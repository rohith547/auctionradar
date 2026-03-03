require('dotenv').config();
const https  = require('https');
const fs     = require('fs');
const path   = require('path');
const readline = require('readline');

const ENV_PATH = path.join(__dirname, '.env');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = q => new Promise(r => rl.question(q, r));

function apiCall(token, method, body = null) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const opts = {
      hostname: 'api.telegram.org',
      path: `/bot${token}/${method}`,
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}
    };
    const req = https.request(opts, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => resolve(JSON.parse(d)));
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

(async () => {
  console.log('\n╔════════════════════════════════════════════╗');
  console.log('║    AuctionRadar — Quick Token Setup        ║');
  console.log('╚════════════════════════════════════════════╝\n');

  console.log('📱 In Telegram, do these 3 steps:');
  console.log('   1. Search @BotFather → tap it');
  console.log('   2. Send:  /newbot');
  console.log('   3. Name:  AuctionRadar');
  console.log('   4. Username: e.g.  auctionradar_myname_bot  (must end in _bot)');
  console.log('   5. Copy the TOKEN BotFather gives you\n');

  const token = (await ask('🔑 Paste your bot token here: ')).trim();
  if (!token.match(/^\d+:[A-Za-z0-9_-]+$/)) {
    console.log('❌ Invalid token format. Please try again.'); rl.close(); return;
  }

  // Validate token
  const me = await apiCall(token, 'getMe');
  if (!me.ok) { console.log('❌ Token rejected by Telegram:', me.description); rl.close(); return; }
  console.log(`✅ Bot verified: @${me.result.username}\n`);

  // Get Chat ID
  console.log('💬 Now send ANY message to your bot in Telegram (e.g. "hello")');
  await ask('   [Press Enter after sending the message] ');

  let chatId = null;
  for (let i = 0; i < 3; i++) {
    const updates = await apiCall(token, 'getUpdates');
    if (updates.ok && updates.result.length > 0) {
      chatId = updates.result[updates.result.length - 1].message?.chat?.id;
      if (chatId) break;
    }
    if (i < 2) { process.stdout.write('   Retrying...'); await new Promise(r => setTimeout(r, 3000)); }
  }

  if (!chatId) { chatId = parseInt(await ask('⚠️  Could not detect. Paste Chat ID: ')); }
  console.log(`✅ Chat ID: ${chatId}\n`);

  // Config
  const hourIn = await ask('⏰ Daily alert hour (default 8 = 8AM Central): ');
  const hour   = parseInt(hourIn) || 8;
  const savIn  = await ask('📊 Min savings % to show (default 80): ');
  const savings = parseInt(savIn) || 80;

  // Write .env
  const env = [
    `TELEGRAM_BOT_TOKEN=${token}`,
    `TELEGRAM_CHAT_ID=${chatId}`,
    `NELLIS_LOCATION=Dallas`,
    `MIN_SAVINGS_PCT=${savings}`,
    `DAILY_SCHEDULE_HOUR=${hour}`,
  ].join('\n') + '\n';
  fs.writeFileSync(ENV_PATH, env, { mode: 0o600 });
  console.log('✅ .env saved (private, owner-only permissions)\n');

  // Send confirmation
  const msg = await apiCall(token, 'sendMessage', {
    chat_id: chatId,
    parse_mode: 'Markdown',
    text: `🎉 *AuctionRadar is live!*\n\n📍 Location: Dallas/Denton TX\n⏰ Daily digest: ${String(hour).padStart(2,'0')}:00 AM Central\n📊 Min savings: ${savings}% off\n\n*Commands:*\n/add baby carrier\n/add stroller\n/search — run right now\n/list — your wishlist\n/help — all commands`
  });

  if (msg.ok) console.log('📨 Setup message sent — check your Telegram!\n');

  console.log('╔════════════════════════════════════════════╗');
  console.log('║            Setup Complete! 🎉               ║');
  console.log('╠════════════════════════════════════════════╣');
  console.log(`║  Bot: @${me.result.username.padEnd(34)}║`);
  console.log(`║  Daily: ${String(hour).padStart(2,'0')}:00 AM Central Time           ║`);
  console.log(`║  Min savings: ${savings}%                          ║`);
  console.log('╠════════════════════════════════════════════╣');
  console.log('║  Start app:  npm start                     ║');
  console.log('║  Test now:   text /search to your bot      ║');
  console.log('╚════════════════════════════════════════════╝\n');

  rl.close();
})();
