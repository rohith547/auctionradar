const { chromium } = require('playwright-chromium');
const { NELLIS_LOCATION, MIN_SAVINGS_PCT } = require('./config');

/**
 * Compute a deal score (0–100) balancing:
 *  - Savings %     (40%) — how much off retail
 *  - Retail value  (40%) — is it worth winning? cap at $200
 *  - Low bids      (20%) — less competition = better
 */
function dealScore(item) {
  const savingsScore  = (item.savings / 100) * 40;
  const retailScore   = (Math.min(item.retailPrice, 200) / 200) * 40;
  const bidsScore     = (Math.max(0, 10 - item.bids) / 10) * 20; // 0 bids = 20pts, 10+ bids = 0pts
  return Math.round(savingsScore + retailScore + bidsScore);
}

/**
 * Scrapes Nellis Auction for items matching keywords at the configured location.
 * Returns TOP 5 deals ranked by deal score.
 */
async function scrapeDeals(keywords) {
  console.log(`[Scraper] Starting scrape for ${keywords.length} keyword(s) at ${NELLIS_LOCATION}...`);
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  page.setDefaultTimeout(60000);

  // Set location to Dallas (covers Denton pickup)
  await page.goto('https://www.nellisauction.com', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  try {
    await page.click('text=CHANGE', { timeout: 5000 });
    await page.waitForTimeout(2000);
    await page.click(`text=${NELLIS_LOCATION}, TX`, { timeout: 5000 });
    await page.waitForTimeout(2000);
    console.log(`[Scraper] Location set to ${NELLIS_LOCATION}`);
  } catch (e) {
    console.log('[Scraper] Location already set or selector changed, continuing...');
  }

  const allDeals = [];

  for (const { keyword, min_savings } of keywords) {
    const threshold = min_savings || MIN_SAVINGS_PCT;
    console.log(`[Scraper] Searching: "${keyword}" (min ${threshold}% savings)`);

    const url = `https://www.nellisauction.com/search?query=${encodeURIComponent(keyword)}`;
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3000);

    const items = await page.evaluate((loc) => {
      const seen = new Set();
      const results = [];

      document.querySelectorAll('a[href^="/p/"]').forEach(link => {
        const href = link.getAttribute('href');
        if (seen.has(href)) return;
        seen.add(href);

        const container = link.closest('section') || link.closest('article') ||
                          link.closest('[class*="card"]') || link.parentElement?.parentElement;
        const text = container?.textContent?.replace(/\s+/g, ' ').trim() || '';

        const title = link.querySelector('h6')?.textContent?.trim() || '';
        const currentMatch = text.match(/CURRENT PRICE\$(\d+(?:\.\d+)?)/i);
        const retailMatch  = text.match(/EST\. RETAIL\$(\d+(?:\.\d+)?)/i);
        const bidsMatch    = text.match(/BIDS(\d+)/i);
        const timeMatch    = text.match(/(\d+)\s*hours?/i);
        const isLocation   = true; // location cookie already scoped to Dallas

        if (!title || !currentMatch || !retailMatch || !isLocation) return;

        const currentPrice = parseFloat(currentMatch[1]);
        const retailPrice  = parseFloat(retailMatch[1]);
        const savings      = Math.round((1 - currentPrice / retailPrice) * 100);

        // Extract item ID from href e.g. /p/some-title/93407136 → 93407136
        const itemId = href.split('/').pop();

        results.push({
          itemId,
          title,
          href: `https://www.nellisauction.com${href}`,
          currentPrice,
          retailPrice,
          savings,
          bids: bidsMatch ? parseInt(bidsMatch[1]) : 0,
          hoursLeft: timeMatch ? parseInt(timeMatch[1]) : null,
        });
      });

      return results;
    }, NELLIS_LOCATION);

    // Filter by savings threshold
    const deals = items.filter(i => i.savings >= threshold);
    deals.forEach(d => (d.matchedKeyword = keyword));
    allDeals.push(...deals);
    console.log(`[Scraper] "${keyword}" → ${items.length} items found, ${deals.length} meet threshold`);
  }

  await browser.close();

  // Deduplicate across keywords, rank by deal score, return top 5 per keyword (max 10 total)
  const unique = Object.values(
    allDeals.reduce((acc, item) => {
      if (!acc[item.itemId]) acc[item.itemId] = item;
      return acc;
    }, {})
  );

  // Score and sort
  unique.forEach(item => (item.score = dealScore(item)));
  unique.sort((a, b) => b.score - a.score);

  // Filter out low-value junk (retail < $15) and keep top 5
  const filtered = unique
    .filter(item => item.retailPrice >= 15)
    .slice(0, 5);

  console.log(`[Scraper] Done. ${unique.length} total → top ${filtered.length} deals after scoring.`);
  return filtered;
}


// ── Auto-deals: broad category scan, no wishlist needed ──────────────────
const AUTO_CATEGORIES = [
  'baby', 'infant', 'toddler', 'stroller', 'car seat',
  'baby monitor', 'baby swing', 'baby bouncer', 'diaper bag',
  'baby clothes', 'baby shoes', 'baby toy'
];

/**
 * Scans broad baby/infant categories automatically and returns top 5 best deals.
 * No wishlist required — great for daily discovery.
 */
async function scrapeAutoDeals() {
  console.log('[AutoScraper] Starting broad category scan...');
  // Reuse scrapeDeals with auto categories, 85% min savings for stricter filter
  const keywords = AUTO_CATEGORIES.map(k => ({ keyword: k, min_savings: 85 }));
  const deals = await scrapeDeals(keywords);
  console.log(`[AutoScraper] Done. Top ${deals.length} deals across all baby categories.`);
  return deals;
}

module.exports = { scrapeDeals, scrapeAutoDeals };
