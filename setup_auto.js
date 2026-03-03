/**
 * AuctionRadar — Automated Telegram Setup via Playwright
 * Opens Telegram Web, creates a bot via @BotFather, gets your Chat ID, writes .env
 * 
 * Usage: node setup_auto.js
 */

require('dotenv').config();
const { chromium } = require('playwright-chromium');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const ENV_PATH = path.join(__dirname, '.env');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise(resolve => rl.question(q, resolve));

// ── Helpers ───────────────────────────────────────────────
async function waitForMessage(page, fromUser, containsText, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await page.waitForTimeout(1500);
    // Get the last few messages in the chat
    const messages = await page.$$eval(
      '.message .text-content, .message .text-entity-link, [class*="message"] span',
      els => els.map(el => el.textContent?.trim()).filter(Boolean)
    );
    const found = messages.find(m => m.includes(containsText));
    if (found) return found;
  }
  return null;
}

async function sendMessage(page, text) {
  // Click the message input and type
  const input = await page.$('[contenteditable="true"].input-message-input, [contenteditable="true"][class*="input"]');
  if (!input) throw new Error('Cannot find message input box');
  await input.click();
  await input.fill('');
  await page.keyboard.type(text, { delay: 50 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
}

async function openChat(page, username) {
  console.log(`[Setup] Opening chat with ${username}...`);
  await page.goto(`https://web.telegram.org/k/#?tgaddr=tg%3A%2F%2Fresolve%3Fdomain%3D${username.replace('@', '')}`, {
    waitUntil: 'domcontentloaded'
  });
  await page.waitForTimeout(3000);

  // Also try direct navigation if that didn't work
  const url = page.url();
  if (!url.includes('tgaddr')) {
    await page.goto(`https://web.telegram.org/k/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);
    // Use search
    const searchBtn = await page.$('[class*="search"], button[title*="Search"]');
    if (searchBtn) {
      await searchBtn.click();
      await page.waitForTimeout(1000);
      await page.keyboard.type(username, { delay: 80 });
      await page.waitForTimeout(2000);
      // Click the first result
      const result = await page.$(`[class*="search-result"], a[href*="${username.replace('@', '')}"]`);
      if (result) await result.click();
      await page.waitForTimeout(2000);
    }
  }
}

async function getLastBotMessage(page) {
  await page.waitForTimeout(2000);
  const msgs = await page.$$eval(
    '.bubble.is-in .message, .message.is-in .text-content, [class*="bubble"][class*="in"] .text-content',
    els => els.map(el => el.innerText?.trim()).filter(Boolean)
  );
  return msgs[msgs.length - 1] || null;
}

// ── Main Setup Flow ───────────────────────────────────────
(async () => {
  console.log('\n╔══════════════════════════════════════════╗');
  console.log('║  AuctionRadar — Automated Telegram Setup  ║');
  console.log('╚══════════════════════════════════════════╝\n');

  if (fs.existsSync(ENV_PATH)) {
    const ans = await ask('⚠️  .env already exists. Re-run setup? (y/N): ');
    if (ans.toLowerCase() !== 'y') { rl.close(); return; }
  }

  const hourInput = await ask('⏰ Daily alert hour (0-23, default 8 = 8AM Central): ');
  const hour = parseInt(hourInput) || 8;
  const savingsInput = await ask('📊 Minimum savings % (default 80): ');
  const savings = parseInt(savingsInput) || 80;

  console.log('\n🌐 Opening Telegram Web in browser...');
  console.log('   ➡️  You will need to scan the QR code once to log in.\n');

  const browser = await chromium.launch({
    headless: false, // Must be visible so you can scan QR code
    args: ['--start-maximized'],
  });

  const context = await browser.newContext({ viewport: null });
  const page = await context.newPage();

  // ── Step 1: Login via QR code ────────────────────────────
  await page.goto('https://web.telegram.org/k/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);

  // Check if already logged in
  const isLoggedIn = await page.$('.chatlist-chat, [class*="chat-list"], .conversations-container');
  if (!isLoggedIn) {
    console.log('📱 Please scan the QR code in the browser window to log in to Telegram Web...');
    // Wait up to 90 seconds for login
    try {
      await page.waitForSelector('.chatlist-chat, [class*="chat-list"], .conversations-container, [class*="im_dialogs"]', { timeout: 90000 });
      console.log('✅ Logged in to Telegram Web!\n');
    } catch {
      console.log('❌ Login timed out. Please restart and scan the QR code quickly.');
      await browser.close();
      rl.close();
      return;
    }
  } else {
    console.log('✅ Already logged in to Telegram Web!\n');
  }

  await page.waitForTimeout(2000);

  // ── Step 2: Chat with @BotFather ─────────────────────────
  console.log('🤖 Opening @BotFather...');
  await page.goto('https://web.telegram.org/k/#@BotFather', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(4000);

  // Click START if new chat
  const startBtn = await page.$('button.btn-primary, [class*="start-btn"], button:has-text("START"), button:has-text("Start")');
  if (startBtn) {
    await startBtn.click();
    await page.waitForTimeout(2000);
  }

  // Send /newbot
  console.log('📨 Sending /newbot to BotFather...');
  const inputSel = '[contenteditable="true"]';
  await page.waitForSelector(inputSel, { timeout: 10000 });
  await page.click(inputSel);
  await page.keyboard.type('/newbot', { delay: 80 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3000);

  // Bot name
  const botDisplayName = 'AuctionRadar';
  console.log(`📨 Setting bot name: "${botDisplayName}"`);
  await page.click(inputSel);
  await page.keyboard.type(botDisplayName, { delay: 80 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3000);

  // Bot username — must be unique, try several variants
  let botToken = null;
  const timestamp = Date.now().toString().slice(-6);
  const candidates = [
    `auctionradar${timestamp}_bot`,
    `ar_deals${timestamp}_bot`,
    `nellis_radar${timestamp}_bot`,
  ];

  for (const username of candidates) {
    console.log(`📨 Trying username: @${username}`);
    await page.click(inputSel);
    await page.keyboard.type(username, { delay: 80 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(4000);

    // Read last message from BotFather
    const lastMsg = await page.evaluate(() => {
      const msgs = [...document.querySelectorAll('.bubble.is-in, [class*="message"][class*="in"]')];
      const last = msgs[msgs.length - 1];
      return last?.innerText?.trim() || '';
    });

    console.log(`   BotFather replied: ${lastMsg.substring(0, 120)}`);

    // Look for the token in the message (format: digits:letters)
    const tokenMatch = lastMsg.match(/(\d{8,12}:[A-Za-z0-9_-]{35,})/);
    if (tokenMatch) {
      botToken = tokenMatch[1];
      console.log(`✅ Bot created! Token: ${botToken.substring(0, 20)}...`);
      break;
    }

    // If username taken, try next
    if (lastMsg.toLowerCase().includes('taken') || lastMsg.toLowerCase().includes('sorry')) {
      console.log(`   Username taken, trying next...`);
      continue;
    }
  }

  if (!botToken) {
    // Pause and let user manually grab token
    console.log('\n⚠️  Could not auto-detect token. Check the browser window.');
    console.log('   Copy the token from BotFather and paste it here:');
    botToken = (await ask('   Bot token: ')).trim();
  }

  // ── Step 3: Get Chat ID ───────────────────────────────────
  console.log('\n💬 Getting your Chat ID...');
  console.log('   Opening a chat with your new bot...');

  // Navigate to the new bot
  const botUsername = candidates.find(u => botToken) || 'your_bot';
  await page.goto(`https://web.telegram.org/k/#@${botUsername.replace('_bot', '')}_bot`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);

  // Use Telegram Bot API getUpdates approach instead (more reliable)
  // First send a message via the web UI to register the chat
  const startBotBtn = await page.$('button:has-text("START"), button:has-text("Start"), .btn-primary');
  if (startBotBtn) {
    await startBotBtn.click();
    await page.waitForTimeout(2000);
  } else {
    await page.waitForSelector(inputSel, { timeout: 8000 }).catch(() => {});
    const inp = await page.$(inputSel);
    if (inp) {
      await inp.click();
      await page.keyboard.type('/start', { delay: 80 });
      await page.keyboard.press('Enter');
      await page.waitForTimeout(2000);
    }
  }

  // Fetch Chat ID via getUpdates API
  console.log('   Fetching Chat ID from Telegram API...');
  await page.waitForTimeout(2000);

  const apiResponse = await page.evaluate(async (token) => {
    const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
    return res.json();
  }, botToken);

  let chatId = null;
  if (apiResponse.ok && apiResponse.result.length > 0) {
    const lastUpdate = apiResponse.result[apiResponse.result.length - 1];
    chatId = lastUpdate.message?.chat?.id || lastUpdate.callback_query?.from?.id;
  }

  if (!chatId) {
    console.log('\n⚠️  Could not auto-detect Chat ID.');
    console.log('   In Telegram, send any message to your new bot, then press Enter here.');
    await ask('   [Press Enter after messaging your bot] ');

    const retry = await page.evaluate(async (token) => {
      const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
      return res.json();
    }, botToken);

    if (retry.ok && retry.result.length > 0) {
      chatId = retry.result[retry.result.length - 1].message?.chat?.id;
    }

    if (!chatId) {
      chatId = parseInt(await ask('   Paste your Chat ID manually: '));
    }
  }

  console.log(`✅ Chat ID: ${chatId}`);

  // ── Step 4: Write .env ────────────────────────────────────
  const envContent = [
    `TELEGRAM_BOT_TOKEN=${botToken}`,
    `TELEGRAM_CHAT_ID=${chatId}`,
    `NELLIS_LOCATION=Dallas`,
    `MIN_SAVINGS_PCT=${savings}`,
    `DAILY_SCHEDULE_HOUR=${hour}`,
  ].join('\n') + '\n';

  fs.writeFileSync(ENV_PATH, envContent, { mode: 0o600 }); // owner read/write only
  console.log('✅ .env file written (permissions: owner-only)\n');

  // ── Step 5: Send confirmation message ────────────────────
  console.log('📨 Sending confirmation message to your Telegram...');
  const confirmRes = await page.evaluate(async ({ token, id }) => {
    const body = JSON.stringify({
      chat_id: id,
      text: '🎉 *AuctionRadar is set up and ready!*\n\nSend me commands:\n/add baby carrier\n/add stroller\n/search — run a search now\n/help — see all commands',
      parse_mode: 'Markdown'
    });
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body
    });
    return res.json();
  }, { token: botToken, id: chatId });

  if (confirmRes.ok) {
    console.log('✅ Check your Telegram — confirmation message sent!\n');
  }

  await browser.close();

  console.log('╔══════════════════════════════════════════╗');
  console.log('║           Setup Complete! 🎉              ║');
  console.log('╠══════════════════════════════════════════╣');
  console.log(`║  Daily alerts: ${String(hour).padStart(2,'0')}:00 AM (Central Time)   ║`);
  console.log(`║  Min savings:  ${savings}%                       ║`);
  console.log('║                                          ║');
  console.log('║  Next: run  npm start                    ║');
  console.log('║  Then text your bot: /add baby carrier   ║');
  console.log('╚══════════════════════════════════════════╝\n');

  rl.close();
})();
