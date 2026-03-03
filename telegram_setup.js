/**
 * Automated Telegram Setup — persistent session + BotFather automation
 */
require('dotenv').config();
const { chromium } = require('playwright-chromium');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const SESSION_DIR = path.join(__dirname, 'telegram_session');
const ENV_PATH    = path.join(__dirname, '.env');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = q => new Promise(r => rl.question(q, r));

async function typeInChat(page, text) {
  const sel = '[contenteditable="true"].input-message-input, .input-message-input[contenteditable], [contenteditable="true"][class*="input"]';
  await page.waitForSelector(sel, { timeout: 10000 });
  await page.click(sel);
  await page.waitForTimeout(300);
  // Clear first
  await page.keyboard.press('Control+A');
  await page.keyboard.press('Delete');
  for (const ch of text) {
    await page.keyboard.type(ch, { delay: 40 });
  }
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2500);
}

async function getLastIncomingMessage(page) {
  await page.waitForTimeout(1500);
  return page.evaluate(() => {
    const bubbles = [...document.querySelectorAll('.bubble.is-in .message, .bubble.is-in')];
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const t = bubbles[i].innerText?.trim();
      if (t && t.length > 5) return t;
    }
    return null;
  });
}

(async () => {
  console.log('\n╔════════════════════════════════════════════╗');
  console.log('║  AuctionRadar — Telegram Automated Setup   ║');
  console.log('╚════════════════════════════════════════════╝\n');

  const hourInput = await ask('⏰ Daily alert hour (0-23, default 8 = 8AM Central): ');
  const hour      = parseInt(hourInput) || 8;
  const savInput  = await ask('📊 Minimum savings % (default 80): ');
  const savings   = parseInt(savInput) || 80;

  console.log('\n🌐 Launching browser with persistent session...');
  const context = await chromium.launchPersistentContext(SESSION_DIR, {
    headless: false,
    args: ['--start-maximized'],
    viewport: null,
  });

  const page = await context.newPage();
  await page.goto('https://web.telegram.org/k/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);

  // ── Login check ───────────────────────────────────────
  const loggedIn = await page.$('.chatlist-chat, [class*="chat-list"] a, .im_dialogs_wrap');
  if (!loggedIn) {
    console.log('📱 Scan the QR code in the browser to log in...');
    console.log('   (This is the last time — session will be saved!)\n');
    // Bring window to front
    const { execSync } = require('child_process');
    try { execSync(`osascript -e 'tell application "System Events" to set frontmost of (first process whose name contains "Chrome for Testing") to true'`); } catch {}
    await page.waitForSelector('.chatlist-chat, [class*="chat-list"] a, [class*="dialogs"]', { timeout: 120000 });
    console.log('✅ Logged in! Session saved for future runs.\n');
  } else {
    console.log('✅ Already logged in (saved session)!\n');
  }

  await page.waitForTimeout(2000);

  // ── Open BotFather ─────────────────────────────────────
  console.log('🤖 Opening @BotFather...');
  await page.goto('https://web.telegram.org/k/#@BotFather', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);

  // Click START if shown
  const startBtn = await page.$('button.btn-primary:has-text("START"), button:has-text("START"), .reply-markup-button:has-text("/start")');
  if (startBtn) { await startBtn.click(); await page.waitForTimeout(2000); }

  // ── /newbot flow ───────────────────────────────────────
  console.log('📨 Sending /newbot...');
  await typeInChat(page, '/newbot');
  await page.waitForTimeout(3000);

  // Bot display name
  console.log('�� Setting display name: AuctionRadar...');
  await typeInChat(page, 'AuctionRadar');
  await page.waitForTimeout(3000);

  // Bot username — try unique ones
  const ts = Date.now().toString().slice(-6);
  const usernames = [`auctionradar${ts}_bot`, `ar_nellis${ts}_bot`, `dealradar${ts}_bot`];
  let botToken = null;
  let usedUsername = null;

  for (const uname of usernames) {
    console.log(`📨 Trying username: @${uname}...`);
    await typeInChat(page, uname);
    await page.waitForTimeout(4000);

    const reply = await getLastIncomingMessage(page);
    console.log(`   BotFather: ${(reply || '').substring(0, 100)}`);

    const match = (reply || '').match(/(\d{8,12}:[A-Za-z0-9_-]{35,})/);
    if (match) {
      botToken    = match[1];
      usedUsername = uname;
      console.log(`\n✅ Bot created: @${uname}`);
      console.log(`🔑 Token: ${botToken.substring(0, 20)}...`);
      break;
    }
    if ((reply || '').toLowerCase().includes('taken') || (reply || '').toLowerCase().includes('sorry')) {
      console.log('   Username taken, trying next...');
    }
  }

  if (!botToken) {
    console.log('\n⚠️  Auto-detection failed. Check the browser and paste the token:');
    botToken = (await ask('   Bot token: ')).trim();
  }

  // ── Get Chat ID by messaging the new bot ──────────────
  console.log('\n💬 Opening your new bot to get your Chat ID...');
  await page.goto(`https://web.telegram.org/k/#@${usedUsername}`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);

  const sb = await page.$('button:has-text("START"), button:has-text("Start"), .btn-primary');
  if (sb) { await sb.click(); await page.waitForTimeout(2000); }
  else { await typeInChat(page, '/start'); }

  await page.waitForTimeout(2000);

  // Fetch Chat ID via API
  console.log('📡 Fetching your Chat ID from Telegram API...');
  let chatId = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await page.evaluate(async (token) => {
      const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
      return r.json();
    }, botToken);

    if (res.ok && res.result.length > 0) {
      chatId = res.result[res.result.length - 1].message?.chat?.id;
      if (chatId) break;
    }
    await page.waitForTimeout(3000);
  }

  if (!chatId) {
    chatId = parseInt(await ask('⚠️  Could not auto-detect. Paste your Chat ID: '));
  }
  console.log(`✅ Chat ID: ${chatId}`);

  // ── Write .env ─────────────────────────────────────────
  const env = [
    `TELEGRAM_BOT_TOKEN=${botToken}`,
    `TELEGRAM_CHAT_ID=${chatId}`,
    `NELLIS_LOCATION=Dallas`,
    `MIN_SAVINGS_PCT=${savings}`,
    `DAILY_SCHEDULE_HOUR=${hour}`,
  ].join('\n') + '\n';

  fs.writeFileSync(ENV_PATH, env, { mode: 0o600 });
  console.log('✅ .env written (permissions: owner-only)\n');

  // ── Send confirmation ──────────────────────────────────
  const confirmRes = await page.evaluate(async ({ token, id }) => {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: id,
        text: '🎉 *AuctionRadar is ready!*\n\nSend me:\n/add baby carrier\n/add stroller\n/search — run now\n/help — all commands',
        parse_mode: 'Markdown'
      })
    });
    return r.json();
  }, { token: botToken, id: chatId });

  if (confirmRes.ok) console.log('📨 Confirmation sent — check your Telegram!\n');

  await context.close();

  console.log('╔════════════════════════════════════════════╗');
  console.log('║            Setup Complete! 🎉               ║');
  console.log('╠════════════════════════════════════════════╣');
  console.log(`║  Bot:          @${(usedUsername || 'yourbot').padEnd(26)}║`);
  console.log(`║  Daily at:     ${String(hour).padStart(2,'0')}:00 AM Central Time        ║`);
  console.log(`║  Min savings:  ${savings}%                          ║`);
  console.log('╠════════════════════════════════════════════╣');
  console.log('║  Run:  npm start                           ║');
  console.log('║  Then text bot: /add baby carrier          ║');
  console.log('╚════════════════════════════════════════════╝\n');

  rl.close();
})();
