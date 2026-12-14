// Daily collector, run by GitHub Actions (.github/workflows/feed.yml). It does what the Chrome Binder Feed
// extension's Go button does: open the public /meta report index and weekly archive in a headless browser,
// read each report with the same reader (report.js), check every entry with the same rules (model.js),
// merge into feed.json and write weekly/<latest week>.json. The workflow commits only when something changed.
import fs from 'node:fs';
import vm from 'node:vm';
import { chromium } from 'playwright';

const here = (f) => new URL(f, import.meta.url);
const READER = fs.readFileSync(here('report.js'), 'utf8');
// model.js is plain functions written for the extension page; run it in a context of its own and take them out.
const ctx = { URL, Error, JSON, Map, Set, Object, Number, Date, Array };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(here('model.js'), 'utf8') + '\n;globalThis.M={ORIGIN,META,deckEntry,periodEntry,emptyFeed,mergeFeed};', ctx);
const { ORIGIN, META, deckEntry, periodEntry, emptyFeed, mergeFeed } = ctx.M;

const browser = await chromium.launch();
const page = await browser.newPage({ userAgent: 'ChromeBinderFeed/3.0 (weekly public meta reports)' });

async function read(url) {
  let last = 'The page did not load.';
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let tries = 0; tries < 35; tries++) {
    if (page.url().startsWith(ORIGIN + '/meta')) {
      const r = await page.evaluate(READER).catch((e) => ({ error: e.message }));
      if (r?.period || r?.links?.length) return r;
      last = r?.error || 'The report layout was not recognized.';
    }
    await page.waitForTimeout(450);
  }
  throw Error(last + ' ' + url);
}

const index = await read(META);
const urls = new Set(index.links);
if (index.archive) for (const l of (await read(index.archive)).links) urls.add(l);

const fresh = emptyFeed();
const failures = [];
for (const link of urls) {
  try {
    const r = await read(link);
    fresh.meta.push(periodEntry(r.period));
    fresh.decks.push(...r.decks.map(deckEntry));
  } catch (e) { failures.push(`${link}: ${e.message}`); }
  await page.waitForTimeout(1500); // gentle: one report at a time
}
await browser.close();

if (!fresh.meta.length) { console.error('No reports could be read.\n' + failures.join('\n')); process.exit(1); }
// Like the extension, a partial run publishes nothing, so a layout change never drops reports from the feed.
if (failures.length) { console.error(`Skipped, ${failures.length} report(s) failed:\n` + failures.join('\n')); process.exit(1); }

fresh.cardList = JSON.parse(fs.readFileSync(here('catalog.json'), 'utf8'));
const base = JSON.parse(fs.readFileSync(here('feed.json'), 'utf8'));
const feed = mergeFeed(base, fresh);
const week = feed.meta.map((p) => p.source.match(/\/weekly-meta-(\d{4}-w\d{2})\/?$/)?.[1]).filter(Boolean).sort().at(-1);
const body = JSON.stringify(feed, null, 2) + '\n';
fs.writeFileSync(here('feed.json'), body);
if (week) { fs.mkdirSync(here('weekly/'), { recursive: true }); fs.writeFileSync(here(`weekly/${week}.json`), body); }
console.log(`${fresh.meta.length} reports, ${fresh.decks.length} decklists read; latest week ${week}.`);
