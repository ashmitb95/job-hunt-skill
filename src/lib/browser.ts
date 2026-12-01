/**
 * browser.ts — Playwright persistent browser + the in-page DOM extractors.
 *
 * Copied from the linkedin-leadgen-web pipeline, where these were tuned
 * against the live sites. THIS IS THE FILE TO EDIT when a site changes its
 * markup and a search starts returning 0 blocks (see README → "When a source
 * breaks").
 *
 * Extractors are ES5 strings evaluated inside the page. Each returns
 * JSON.stringify({ blocks: [{ jobUrl|profileUrl, cardText, links }], scrolls, total }).
 * They anchor on stable links (/in/, /jobs/view/, /job-listings-) and walk up
 * the DOM to the card, instead of relying on hashed CSS class names.
 */

import { chromium, type BrowserContext, type Page } from "playwright";

export async function launchBrowser(profileDir: string): Promise<{ context: BrowserContext; page: Page; close: () => Promise<void> }> {
  const context = await chromium.launchPersistentContext(profileDir, {
    headless: false,
    viewport: { width: 1280, height: 900 },
    args: ["--disable-blink-features=AutomationControlled"],
  });
  const page = context.pages()[0] || (await context.newPage());
  return { context, page, close: () => context.close() };
}

function isLoginPage(url: string, title: string): boolean {
  return (
    url.includes("/login") ||
    url.includes("/authwall") ||
    url.includes("/checkpoint") ||
    title.toLowerCase().includes("log in") ||
    title.toLowerCase().includes("sign in")
  );
}

/** Non-interactive login check — never waits for the user. */
export async function isLinkedInLoggedIn(page: Page): Promise<boolean> {
  try {
    await page.goto("https://www.linkedin.com/feed/", { waitUntil: "domcontentloaded", timeout: 20000 });
    await page.waitForTimeout(3000);
    return !isLoginPage(page.url(), await page.title());
  } catch {
    return false;
  }
}

// ───── Job Search JS Extractors (with configurable scroll depth) ─────

// LinkedIn scrolls results inside an inner container (hashed class names), not
// the window — document.scrollHeight never changes. Walk up from result anchors
// to the first real scroll container; fall back to the document.
const FIND_SCROLLER_JS = `
  var findScroller = function(selector) {
    var anchors = document.querySelectorAll(selector);
    for (var a = 0; a < anchors.length && a < 15; a++) {
      var el = anchors[a];
      while (el && el !== document.body && el !== document.documentElement) {
        var oy = getComputedStyle(el).overflowY;
        if ((oy === "auto" || oy === "scroll") && el.scrollHeight > el.clientHeight + 10) return el;
        el = el.parentElement;
      }
    }
    return document.scrollingElement || document.documentElement;
  };`;

const CARD_LINKS_JS = `
  var cardLinksOf = function(card) {
    var out = [];
    var anchors = card.querySelectorAll("a[href]");
    for (var k = 0; k < anchors.length; k++) {
      var h = anchors[k].getAttribute("href") || "";
      var t = (anchors[k].innerText || "").trim();
      if (t && h && h.indexOf("javascript") !== 0) {
        out.push({ text: t.slice(0, 100), href: h.split("?")[0] });
      }
    }
    return out.slice(0, 10);
  };`;

export function buildContentExtractJs(maxScrolls: number): string {
  return `async () => {
  var delay = function(ms) { return new Promise(function(r) { setTimeout(r, ms); }); };
  ${FIND_SCROLLER_JS}
  ${CARD_LINKS_JS}

  var results = [];
  var seen = {};

  var expandPosts = function() {
    var btns = document.querySelectorAll("button");
    var clicked = 0;
    for (var s = 0; s < btns.length; s++) {
      var btnText = (btns[s].innerText || "").trim().toLowerCase();
      if (btnText === "\\u2026see more" || btnText === "...more" || btnText === "see more" || btnText === "\\u2026more" || btnText === "...see more") {
        try { btns[s].click(); clicked++; } catch(e) {}
      }
    }
    return clicked;
  };

  // Each post carries an accessibility heading "Feed post". Anchoring on it
  // yields one block per post, including company-page posts and multiple
  // posts by the same author (both lost when deduping by profile link).
  var harvestPosts = function() {
    var heads = document.querySelectorAll("h2, h3");
    var found = 0;
    for (var i = 0; i < heads.length; i++) {
      if ((heads[i].innerText || "").trim().toLowerCase() !== "feed post") continue;
      found++;
      var card = heads[i];
      for (var j = 0; j < 8 && card.parentElement; j++) {
        card = card.parentElement;
        if ((card.innerText || "").length > 80 && card.querySelector('a[href*="/in/"], a[href*="/company/"]')) break;
      }
      var cardText = (card.innerText || "").trim();
      if (cardText.length < 50) continue;
      var author = card.querySelector('a[href*="/in/"], a[href*="/company/"]');
      var profileUrl = author ? (author.getAttribute("href") || "").split("?")[0] : "";
      var key = profileUrl + "|" + cardText.slice(0, 300);
      if (seen[key]) continue;
      seen[key] = true;
      results.push({ profileUrl: profileUrl, cardText: cardText.slice(0, 2000), links: cardLinksOf(card) });
    }
    return found;
  };

  // Harvest after every scroll so posts are captured even if the feed
  // virtualizes (unmounts) cards that scroll far out of view.
  var harvest = function() {
    if (harvestPosts() > 0) return;
    var profileLinks = document.querySelectorAll('a[href*="/in/"]');
    for (var i = 0; i < profileLinks.length; i++) {
      var link = profileLinks[i];
      var href = link.getAttribute("href") || "";
      if (href.indexOf("/in/") === -1) continue;

      var profileUrl = href.split("?")[0];
      if (seen[profileUrl]) continue;

      var card = link;
      for (var j = 0; j < 8; j++) {
        if (!card.parentElement) break;
        card = card.parentElement;
        var text = card.innerText || "";
        if (text.length > 100 && card.offsetHeight > 100) break;
      }

      var cardText = (card.innerText || "").trim();
      if (cardText.length < 50) continue;
      seen[profileUrl] = true;

      results.push({
        profileUrl: profileUrl,
        cardText: cardText.slice(0, 2000),
        links: cardLinksOf(card)
      });
    }
  };

  var scroller = findScroller('a[href*="/in/"]');
  var scrollCount = 0;
  var stale = 0;
  var maxScrolls = ${maxScrolls};

  if (expandPosts() > 0) await delay(800);
  harvest();

  while (scrollCount < maxScrolls && stale < 2) {
    var prevHeight = scroller.scrollHeight;
    var prevCount = results.length;
    scroller.scrollTop = scroller.scrollHeight;
    await delay(2500);
    scrollCount++;
    if (expandPosts() > 0) await delay(800);
    harvest();
    if (scroller.scrollHeight === prevHeight && results.length === prevCount) stale++;
    else stale = 0;
  }

  return JSON.stringify({
    blocks: results,
    scrolls: scrollCount,
    total: results.length
  });
}`;
}

export function buildJobsExtractJs(maxScrolls: number): string {
  return `async () => {
  var delay = function(ms) { return new Promise(function(r) { setTimeout(r, ms); }); };
  ${FIND_SCROLLER_JS}
  ${CARD_LINKS_JS}

  var results = [];
  var seen = {};
  var scrollCount = 0;

  var pushCard = function(card, jobUrl) {
    if (!jobUrl || seen[jobUrl]) return;
    var cardText = (card.innerText || "").trim();
    if (cardText.length < 30) return;
    seen[jobUrl] = true;
    results.push({ jobUrl: jobUrl, cardText: cardText.slice(0, 2000), links: cardLinksOf(card) });
  };

  // The results list is virtualized: all 25 <li data-occludable-job-id> slots
  // exist up front, but a card's content only renders once it's scrolled into view.
  var items = document.querySelectorAll("li[data-occludable-job-id]");

  if (items.length > 0) {
    for (var i = 0; i < items.length; i++) {
      var li = items[i];
      li.scrollIntoView({ block: "center" });
      await delay(300);
      scrollCount++;
      var link = li.querySelector('a[href*="/jobs/view/"]');
      var id = li.getAttribute("data-occludable-job-id");
      var jobUrl = link ? (link.getAttribute("href") || "").split("?")[0] : (id ? "/jobs/view/" + id + "/" : "");
      pushCard(li, jobUrl);
    }
  } else {
    // Fallback for layouts without occludable slots: step-scroll the real
    // container, harvesting as cards render.
    var scroller = findScroller('a[href*="/jobs/view/"]');
    var maxScrolls = ${maxScrolls};
    var step = Math.max(300, Math.floor(scroller.clientHeight * 0.8));
    while (scrollCount < maxScrolls * 4) {
      var jobLinks = document.querySelectorAll('a[href*="/jobs/view/"]');
      for (var n = 0; n < jobLinks.length; n++) {
        var card = jobLinks[n];
        for (var j = 0; j < 8; j++) {
          if (!card.parentElement) break;
          card = card.parentElement;
          var text = card.innerText || "";
          if (text.length > 60 && card.offsetHeight > 60) break;
        }
        pushCard(card, (jobLinks[n].getAttribute("href") || "").split("?")[0]);
      }
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 5) break;
      scroller.scrollTop = scroller.scrollTop + step;
      await delay(600);
      scrollCount++;
    }
  }

  return JSON.stringify({
    blocks: results,
    scrolls: scrollCount,
    total: results.length
  });
}`;
}

export function buildNaukriExtractJs(): string {
  return `async () => {
  var delay = function(ms) { return new Promise(function(r) { setTimeout(r, ms); }); };

  // Naukri is paginated — just scroll down to ensure all cards on this page are visible
  window.scrollTo(0, document.documentElement.scrollHeight);
  await delay(1500);
  window.scrollTo(0, 0);
  await delay(500);

  var results = [];
  var seen = {};

  var jobCards = document.querySelectorAll('.srp-jobtuple-wrapper, .jobTuple, article.jobTuple, .cust-job-tuple, [class*="jobTuple"]');
  if (jobCards.length === 0) {
    jobCards = document.querySelectorAll('a[href*="/job-listings-"]');
  }

  for (var i = 0; i < jobCards.length; i++) {
    var card = jobCards[i];
    var cardText = (card.innerText || "").trim();
    if (cardText.length < 30) continue;

    var jobLink = card.querySelector('a[href*="/job-listings-"]') || card.closest('a[href*="/job-listings-"]');
    var jobUrl = jobLink ? (jobLink.getAttribute("href") || "").split("?")[0] : "";
    if (!jobUrl) {
      var anyLink = card.querySelector('a.title, a[class*="title"]');
      if (anyLink) jobUrl = (anyLink.getAttribute("href") || "").split("?")[0];
    }

    var dedupKey = jobUrl || cardText.slice(0, 100);
    if (seen[dedupKey]) continue;
    seen[dedupKey] = true;

    var cardLinks = [];
    var anchors = card.querySelectorAll("a[href]");
    for (var k = 0; k < anchors.length; k++) {
      var h = anchors[k].getAttribute("href") || "";
      var t = (anchors[k].innerText || "").trim();
      if (t && h && h.indexOf("javascript") !== 0) {
        cardLinks.push({ text: t.slice(0, 100), href: h.split("?")[0] });
      }
    }

    results.push({
      jobUrl: jobUrl,
      cardText: cardText.slice(0, 2000),
      links: cardLinks.slice(0, 10)
    });
  }

  return JSON.stringify({
    blocks: results,
    scrolls: 0,
    total: results.length
  });
}`;
}

export function buildHiristExtractJs(maxScrolls: number): string {
  return `async () => {
  var delay = function(ms) { return new Promise(function(r) { setTimeout(r, ms); }); };
  var getHeight = function() { return document.documentElement.scrollHeight; };

  var prevHeight = 0;
  var scrollCount = 0;
  var maxScrolls = ${maxScrolls};

  while (scrollCount < maxScrolls) {
    prevHeight = getHeight();
    window.scrollTo(0, document.documentElement.scrollHeight);
    await delay(2000);
    if (getHeight() === prevHeight) break;
    scrollCount++;
  }

  window.scrollTo(0, 0);
  await delay(500);

  var results = [];
  var seen = {};

  var jobCards = document.querySelectorAll('.job-card, .jobCard, [class*="job-card"], [class*="jobCard"], .vacancy');
  if (jobCards.length === 0) {
    jobCards = document.querySelectorAll('a[href*="/j/"]');
  }

  for (var i = 0; i < jobCards.length; i++) {
    var card = jobCards[i];
    var cardText = (card.innerText || "").trim();
    if (cardText.length < 30) continue;

    var jobLink = card.querySelector('a[href*="/j/"]') || card.closest('a');
    var jobUrl = jobLink ? (jobLink.getAttribute("href") || "").split("?")[0] : "";

    var dedupKey = jobUrl || cardText.slice(0, 100);
    if (seen[dedupKey]) continue;
    seen[dedupKey] = true;

    var cardLinks = [];
    var anchors = card.querySelectorAll("a[href]");
    for (var k = 0; k < anchors.length; k++) {
      var h = anchors[k].getAttribute("href") || "";
      var t = (anchors[k].innerText || "").trim();
      if (t && h && h.indexOf("javascript") !== 0) {
        cardLinks.push({ text: t.slice(0, 100), href: h.split("?")[0] });
      }
    }

    results.push({
      jobUrl: jobUrl,
      cardText: cardText.slice(0, 2000),
      links: cardLinks.slice(0, 10)
    });
  }

  return JSON.stringify({
    blocks: results,
    scrolls: scrollCount,
    total: results.length
  });
}`;
}

// ───── URL builders ─────

export function buildContentSearchUrl(keyword: string): string {
  return `https://www.linkedin.com/search/results/content/?keywords=${encodeURIComponent(keyword)}&sortBy=date_posted`;
}

export function buildJobsSearchUrl(keyword: string, filters?: { date_posted?: string; experience_level?: string; remote?: boolean; location?: string }, page?: number): string {
  let url = `https://www.linkedin.com/jobs/search/?keywords=${encodeURIComponent(keyword)}`;
  if (filters?.location) url += `&location=${encodeURIComponent(filters.location)}`;
  if (filters?.date_posted === "past_24h") url += "&f_TPR=r86400";
  else if (filters?.date_posted === "past_week") url += "&f_TPR=r604800";
  if (filters?.experience_level === "senior") url += "&f_E=4";
  else if (filters?.experience_level === "associate") url += "&f_E=3%2C4"; // associate + mid-senior (skips fresher/entry)
  if (filters?.remote) url += "&f_WT=2";
  if (page && page > 1) url += `&start=${(page - 1) * 25}`; // 25 results per page
  return url;
}

export function buildNaukriSearchUrl(keyword: string, filters?: { experience?: string; sort_by?: string; location?: string }, page?: number): string {
  const exp = filters?.experience || "5-15";
  const slug = encodeURIComponent(keyword.toLowerCase().replace(/\s+/g, "-"));
  const locSlug = filters?.location
    ? `-in-${encodeURIComponent(filters.location.toLowerCase().replace(/\s+/g, "-"))}`
    : "";
  // Naukri pages live in the path (/foo-jobs-2). A ?pageNo= param redirects to
  // that path but drops every other query param (experience, sort, location).
  const pageSuffix = page && page > 1 ? `-${page}` : "";
  let url = `https://www.naukri.com/${slug}-jobs${locSlug}${pageSuffix}?k=${encodeURIComponent(keyword)}&experience=${exp}`;
  if (filters?.location) url += `&location=${encodeURIComponent(filters.location)}`;
  if (filters?.sort_by === "date") url += "&sortBy=date";
  return url;
}

export function buildHiristSearchUrl(keyword: string): string {
  if (keyword.startsWith("http")) return keyword;
  return `https://www.hirist.tech/c/${keyword}`;
}
