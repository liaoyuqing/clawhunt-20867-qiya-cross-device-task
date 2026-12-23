// Browser acceptance suite: public UI via roles, names, geometry and real network state only.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { RunningApp, freePort, LocalProxy } from './harness.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const shiftName = (id) => new RegExp('^' + id + '\\b');
const has = (page, id, tail = '') => page.getByRole('button', { name: new RegExp('^' + id + '\\b' + tail) });
const ACTION_NAMES = { claim: /^领取(?:该)?(?:班次)?$/, release: /^释放(?:该)?(?:班次)?$/, retry: /^(?:重试同步|重试|重新同步|再次同步)$/ };
const action = (page, kind) => page.getByRole('button', { name: ACTION_NAMES[kind] });
const PENDING_PATTERN = '.*(?:待同步|待确认|尚未确认|等待同步|未确认)';
const PENDING_RE = /待同步|待确认|尚未确认|等待同步|未确认/;
const pendingHas = (page, id) => has(page, id, PENDING_PATTERN);

// A conflict warning is a semantic feedback region (alert/status/log/dialog/aria-live) whose own
// text states the real holder id, readable name and current version, and which owns or is bound
// via ARIA to the two actionable controls. Background shift cards alone can never satisfy this.
// The scan marks the matched buttons transiently so their exact hit targets can be exercised.
async function inspectConflict(page, expected, mark = false) {
  return page.evaluate(({ holderId, holderName, version, mark }) => {
    document.querySelectorAll('[data-qiya-conflict-refresh],[data-qiya-conflict-reselect]').forEach((node) => { node.removeAttribute('data-qiya-conflict-refresh'); node.removeAttribute('data-qiya-conflict-reselect'); });
    const norm = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
    const visible = (node) => { if (!node || !node.isConnected) return false; const style = getComputedStyle(node); if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false; const rect = node.getBoundingClientRect(); return rect.width > 0 && rect.height > 0; };
    const versionPattern = new RegExp('(?:版本|版次|version|ver\\.?|v)(?:号|本)?\\s*[:：为是=#第]?\\s*' + version + '(?![0-9])|第\\s*' + version + '\\s*(?:版|版本|版次)', 'i');
    const holderPattern = new RegExp('(?:^|[^A-Za-z0-9])' + holderId + '(?=$|[^A-Za-z0-9])');
    const buttonsIn = (root) => { const nodes = root.matches('button,[role="button"]') ? [root] : []; nodes.push(...root.querySelectorAll('button,[role="button"]')); return Array.from(new Set(nodes)).filter(visible).map((node) => ({ node, label: norm(node.getAttribute('aria-label') || node.getAttribute('title') || node.innerText || node.textContent) })); };
    const candidates = []; const misses = [];
    const selector = '[role="alert"],[role="status"],[role="log"],[role="dialog"],[role="alertdialog"],[aria-live]:not([aria-live="off"])';
    for (const origin of document.querySelectorAll(selector)) {
      if (!visible(origin)) continue;
      const refs = [];
      for (const attr of ['aria-controls', 'aria-owns', 'aria-describedby']) for (const id of norm(origin.getAttribute(attr)).split(' ')) { if (!id) continue; const ref = document.getElementById(id); if (ref && visible(ref) && !refs.includes(ref)) refs.push(ref); }
      const origins = [origin, ...refs];
      // The warning may have an aria-live text node with controls in its own small feedback wrapper.
      let region = null; let regionText = ''; let buttons = []; let depth = 0;
      for (let node = origin; node && depth < 4 && node !== document.body && node !== document.documentElement; node = node.parentElement, depth += 1) {
        const scopeNodes = node === origin ? [origin, ...refs] : [node];
        const text = norm(scopeNodes.map((item) => item.innerText || item.textContent || '').join(' '));
        if (text.length > 900) break;
        const ownButtons = Array.from(new Set(scopeNodes.flatMap((item) => buttonsIn(item).map((entry) => entry.node)))).map((buttonNode) => ({ node: buttonNode, label: norm(buttonNode.getAttribute('aria-label') || buttonNode.getAttribute('title') || buttonNode.innerText || buttonNode.textContent) }));
        if (ownButtons.length > 6) break;
        if (text.includes(holderName) && holderPattern.test(text) && versionPattern.test(text) && ownButtons.some((b) => /刷新/.test(b.label)) && ownButtons.some((b) => /重新选择/.test(b.label))) { region = node; regionText = text; buttons = ownButtons; break; }
      }
      // Only origins whose warning text itself carries the facts are eligible; background page text is not enough.
      const originText = norm(origins.map((item) => item.innerText || item.textContent || '').join(' '));
      const originFacts = originText.length <= 900 && originText.includes(holderName) && holderPattern.test(originText) && versionPattern.test(originText);
      if (region && originFacts) { candidates.push({ region, origin, text: regionText, buttons }); } else if (originFacts) { misses.push({ semantic: origin.getAttribute('role') || origin.getAttribute('aria-live') || 'live', text: originText.slice(0, 180), buttons: buttonsIn(origin).map((b) => b.label), bound: refs.length }); }
    }
    candidates.sort((a, b) => a.text.length - b.text.length);
    const best = candidates[0];
    if (!best) return { found: false, misses: misses.slice(0, 4) };
    if (mark) { best.buttons.find((b) => /刷新/.test(b.label)).node.setAttribute('data-qiya-conflict-refresh', '1'); best.buttons.find((b) => /重新选择/.test(b.label)).node.setAttribute('data-qiya-conflict-reselect', '1'); }
    return { found: true, text: best.text, controls: best.buttons.map((b) => b.label), refresh: best.buttons.find((b) => /刷新/.test(b.label)).label, reselect: best.buttons.find((b) => /重新选择/.test(b.label)).label, candidates: candidates.length };
  }, { ...expected, mark });
}
const conflictRefresh = (page) => page.locator('[data-qiya-conflict-refresh="1"]');
const conflictReselect = (page) => page.locator('[data-qiya-conflict-reselect="1"]');
async function waitForConflict(page, expected, timeout = 10000) {
  const deadline = Date.now() + timeout; let last = null;
  while (Date.now() < deadline) { last = await inspectConflict(page, expected, true); if (last.found) return last; await sleep(90); }
  throw new Error(`no semantically bound conflict feedback naming ${expected.holderId} ${expected.holderName} version ${expected.version}: ${JSON.stringify(last).slice(0, 1300)}`);
}
async function waitForConflictGone(page, expected, timeout = 4000) {
  const deadline = Date.now() + timeout; let last = null;
  while (Date.now() < deadline) { last = await inspectConflict(page, expected, false); if (!last.found) return; await sleep(90); }
  throw new Error(`conflict feedback still visible: ${JSON.stringify(last).slice(0, 800)}`);
}
const DAY_SPEC = { D1: ['2026-12-28', '周一'], D2: ['2026-12-29', '周二'], D3: ['2026-12-30', '周三'], D4: ['2026-12-31', '周四'], D5: ['2027-01-01', '周五'], D6: ['2027-01-02', '周六'], D7: ['2027-01-03', '周日'] };
function dayLabelRegex(dayId) {
  const [iso, weekday] = DAY_SPEC[dayId];
  const month = String(Number(iso.slice(5, 7))); const day = String(Number(iso.slice(8, 10)));
  const full = `(?:${iso}|${month}月${day}[日号]|${month}/${day}|${month}-${day})`;
  const short = `${day}[日号]`;
  return new RegExp(`(?:${full}\\s*${weekday}|${weekday}\\s*${full}|${short}\\s*${weekday}|${weekday}\\s*${short})`);
}
const dayButton = (page, dayId) => page.getByRole('button', { name: dayLabelRegex(dayId) });
const EXACT = { exact: true };

async function selectVolunteer(page, volunteerId) {
  const select = page.getByRole('combobox', { name: '当前志工' });
  await select.waitFor({ state: 'visible', timeout: 12000 });
  await select.selectOption(volunteerId);
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) { if (await select.inputValue() === volunteerId) break; await sleep(40); }
  assert.equal(await select.inputValue(), volunteerId, 'volunteer selection did not stick');
  await sleep(180);
}

async function assertRestoredVolunteer(page, volunteerId, name, label) {
  const select = page.getByRole('combobox', { name: '当前志工' });
  await select.waitFor({ state: 'visible', timeout: 12000 });
  const deadline = Date.now() + 8000;
  let state = { value: null, text: '' };
  while (Date.now() < deadline) {
    state = await select.evaluate((el) => { const option = el.selectedOptions[0]; return { value: el.value, text: (option?.textContent ?? '').trim() }; }).catch(() => ({ value: null, text: '' }));
    if (state.value === volunteerId && state.text.includes(name)) break;
    await sleep(60);
  }
  assert.equal(state.value, volunteerId, `${label}: active volunteer must restore automatically as ${volunteerId} without manual selection; got ${state.value}`);
  assert.ok(state.text.includes(volunteerId) && state.text.includes(name), `${label}: selected visible option must identify ${volunteerId} ${name}; got ${state.text}`);
  return state;
}

async function captureGeometry(page, label) {
  const data = await page.evaluate(() => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const root = document.documentElement; const body = document.body;
    const nodes = Array.from(document.querySelectorAll('button, select, a, [role="button"], [role="tab"], [role="combobox"]'));
    const controls = [];
    for (const node of nodes) {
      const style = getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      const rect = node.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      controls.push({ tag: node.tagName.toLowerCase(), role: node.getAttribute('role'), text: (node.getAttribute('aria-label') || node.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 70), x: Math.round(rect.x * 10) / 10, y: Math.round(rect.y * 10) / 10, width: Math.round(rect.width * 10) / 10, height: Math.round(rect.height * 10) / 10, right: Math.round(rect.right * 10) / 10, extendsViewport: rect.left < -0.5 || rect.right > window.innerWidth + 0.5 });
    }
    return { label: '', viewport, htmlScrollWidth: root.scrollWidth, bodyScrollWidth: body.scrollWidth, controls };
  });
  data.label = label;
  return data;
}

function assertMobileGeometry(geo, viewportWidth, viewportHeight) {
  assert.equal(geo.viewport.width, viewportWidth, `viewport width ${geo.viewport.width}`);
  assert.ok(geo.htmlScrollWidth <= viewportWidth, `document scrollWidth ${geo.htmlScrollWidth} > ${viewportWidth}`);
  assert.ok(geo.bodyScrollWidth <= viewportWidth, `body scrollWidth ${geo.bodyScrollWidth} > ${viewportWidth}`);
  const undersized = geo.controls.filter((c) => (c.width < 44 || c.height < 44) && c.tag !== 'select');
  const clipped = geo.controls.filter((c) => c.extendsViewport);
  assert.equal(undersized.length, 0, `touch targets under 44x44: ${JSON.stringify(undersized)}`);
  assert.equal(clipped.length, 0, `visible controls extend horizontally outside viewport: ${JSON.stringify(clipped.slice(0, 6))}`);
  return { viewport: geo.viewport, htmlScrollWidth: geo.htmlScrollWidth, bodyScrollWidth: geo.bodyScrollWidth, visibleInteractive: geo.controls.length, smallest: geo.controls.slice().sort((a, b) => Math.min(a.width, a.height) - Math.min(b.width, b.height)).slice(0, 3).map((c) => ({ text: c.text.slice(0, 30), width: c.width, height: c.height })) };
}

async function ensureServiceWorker(page) {
  const first = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return { supported: false, controlled: false };
    await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 5000))]);
    if (!navigator.serviceWorker.controller) await Promise.race([new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })), new Promise((r) => setTimeout(r, 3500))]);
    return { supported: true, controlled: Boolean(navigator.serviceWorker.controller) };
  });
  if (first.supported && !first.controlled) await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(300);
  return first;
}

export async function runUiSuite({ target, tempRoot, outDir, suite, replacements }) {
  const evidenceDir = path.join(outDir, 'evidence', 'ui');
  await mkdir(evidenceDir, { recursive: true });
  const app = new RunningApp({ target, label: 'ui', logPath: path.join(outDir, 'logs', 'ui-server.log'), replacements });
  const dbPath = path.join(tempRoot, 'ui-main.sqlite');
  await app.start({ port: await freePort(), dbPath });
  const base = app.url;
  const mobileProxy = new LocalProxy();
  const mobileBase = await mobileProxy.start(base);
  const browser = await chromium.launch({ headless: true });
  const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN', acceptDownloads: true });
  const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: 'zh-CN', acceptDownloads: true });
  let traceStarted = false;
  const tracePath = path.join(evidenceDir, 'offline-reconnect.trace.zip');
  let desktop; let mobile;
  const browserErrors = [];
  const apiSnapshot = async (volunteerId = 'V05') => { const r = await fetch(`${base}/api/roster?volunteerId=${volunteerId}`); assert.equal(r.status, 200); return r.json(); };
  const apiShift = async (id, volunteerId = 'V05') => { const roster = await apiSnapshot(volunteerId); const shift = roster.shifts.find((item) => item.id === id); assert.ok(shift, `API shift ${id} missing`); return shift; };
  try {
    await mobileCtx.tracing.start({ screenshots: true, snapshots: true, sources: false }); traceStarted = true;
    desktop = await desktopCtx.newPage();
    desktop.on('pageerror', (error) => browserErrors.push(`desktop pageerror: ${error.message}`));
    desktop.on('console', (message) => { if (message.type() === 'error') browserErrors.push(`desktop console: ${message.text()}`); });
    await desktop.goto(base, { waitUntil: 'domcontentloaded' });
    await has(desktop, 'S1-D1-P1').waitFor({ state: 'visible', timeout: 15000 });
    await selectVolunteer(desktop, 'V04');
    await has(desktop, 'S1-D4-P1', '.*V04.*麦冬').waitFor({ state: 'visible', timeout: 8000 });
    mobile = await mobileCtx.newPage();
    mobile.on('pageerror', (error) => browserErrors.push(`mobile pageerror: ${error.message}`));
    mobile.on('console', (message) => { if (message.type() === 'error') browserErrors.push(`mobile console: ${message.text()}`); });
    const mobilePosts = [];
    mobile.on('request', (request) => { if (request.method() === 'POST' && request.url().includes('/api/shifts/')) { try { mobilePosts.push({ url: request.url(), body: request.postDataJSON() }); } catch { mobilePosts.push({ url: request.url(), body: null }); } } });
    // Install a controllable browser clock before app startup. It runs normally for the whole flow;
    // only the explicit-refresh causal experiment pauses it, so page timers cannot auto-heal.
    await mobile.clock.install();
    await mobile.goto(mobileBase, { waitUntil: 'domcontentloaded' });
    await has(mobile, 'S1-D1-P1').waitFor({ state: 'visible', timeout: 15000 });
    await selectVolunteer(mobile, 'V05');
    const sw = await ensureServiceWorker(mobile);
    await has(mobile, 'S1-D1-P1').waitFor({ state: 'visible', timeout: 10000 });

    await suite.check('UI-01', 'UI', '1440 desktop renders the weekly grid, selector, tabs and nine volunteers without page overflow', '1440x900: role=grid visible, 28 S1 shift buttons, 9 volunteer options, tabs visible, no horizontal document overflow', async () => {
      assert.equal(await desktop.viewportSize()?.width, 1440);
      assert.equal(await desktop.getByRole('grid').isVisible(), true);
      assert.equal(await desktop.getByRole('tab', { name: '排班周视图', exact: true }).isVisible(), true);
      assert.equal(await desktop.getByRole('tab', { name: '历史班次', exact: true }).isVisible(), true);
      assert.equal(await desktop.getByRole('option').count(), 9);
      const visibleS1 = await desktop.getByRole('button', { name: /^S1-D[1-7]-P[1-4]\b/ }).count();
      assert.equal(visibleS1, 28, `visible S1 shifts ${visibleS1}`);
      assert.equal(await has(mobile, 'S1-D1-P1').count() > 0, true);
      const overflow = await desktop.evaluate(() => ({ width: window.innerWidth, html: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
      assert.ok(overflow.html <= overflow.width, `desktop scrollWidth ${overflow.html}`); assert.ok(overflow.body <= overflow.width, `desktop body scrollWidth ${overflow.body}`);
      await desktop.screenshot({ path: path.join(evidenceDir, 'board-1440.png'), fullPage: true });
      return { viewport: { width: 1440, height: 900 }, grid: true, visibleS1, volunteers: 9, scrollWidth: overflow.html };
    });

    await suite.check('UI-02', 'UI', 'Desktop exposes all three shelters and real keyboard Enter/Space switches shelter views with observable pressed state', 'focus 观叶棚 and press Enter -> 28 S2 buttons and aria-pressed state switches; focus 越冬棚 and press Space -> 28 S3 buttons and pressed state switches; focus 育芽棚 and press Enter -> 28 actionable S1 buttons restored', async () => {
      const seen = {}; const pressed = {}; const usedKeys = {};
      const sequence = [['观叶棚', 'S2', 'Enter'], ['越冬棚', 'S3', 'Space'], ['育芽棚', 'S1', 'Enter']];
      for (const [shelterName, prefix, key] of sequence) {
        const toggle = desktop.getByRole('button', { name: new RegExp('.*' + shelterName + '.*') }).first();
        assert.equal(await toggle.isVisible(), true, `${shelterName} toggle not visible`);
        await toggle.focus();
        const activeBefore = await desktop.evaluate(() => (document.activeElement?.textContent ?? '').trim());
        assert.ok(activeBefore.includes(shelterName), `keyboard focus did not reach ${shelterName} toggle: ${activeBefore}`);
        await desktop.keyboard.press(key);
        await has(desktop, `${prefix}-D1-P1`).waitFor({ state: 'visible', timeout: 4000 });
        seen[prefix] = await desktop.getByRole('button', { name: new RegExp('^' + prefix + '-D[1-7]-P[1-4]\\b') }).count();
        assert.equal(seen[prefix], 28, `${prefix} visible cells ${seen[prefix]}`);
        const activeToggle = desktop.getByRole('button', { name: new RegExp('.*' + shelterName + '.*') }).first();
        assert.equal(await activeToggle.getAttribute('aria-pressed'), 'true', `${shelterName} must be pressed after ${key}`);
        pressed[prefix] = await desktop.getByRole('button', { name: new RegExp('.*' + shelterName + '.*') }).and(desktop.locator('[aria-pressed=true]')).count();
        assert.ok(pressed[prefix] >= 1, 'no observable pressed shelter state');
        usedKeys[prefix] = key;
      }
      assert.equal(await has(desktop, 'S1-D1-P1').isVisible(), true, 'restored S1 view is not actionable');
      return { visiblePerShelter: seen, keyboard: usedKeys, observablePressed: true };
    });

    await suite.check('UI-03', 'UI', '1280x800 desktop keeps the weekly grid usable without horizontal scrolling', '1280x800: grid visible, 28 S1 buttons inside viewport horizontally, document scrollWidth <= 1280; screenshot board-1280.png', async () => {
      await desktop.setViewportSize({ width: 1280, height: 800 });
      await sleep(120);
      assert.equal(await desktop.viewportSize()?.width, 1280); assert.equal(await desktop.viewportSize()?.height, 800, 'UI-03 must run at the TASK 1280x800 viewport');
      assert.equal(await desktop.getByRole('grid').isVisible(), true);
      const geo = await captureGeometry(desktop, 'desktop-1280');
      assert.ok(geo.htmlScrollWidth <= 1280, `1280 scrollWidth ${geo.htmlScrollWidth}`);
      const shifts = geo.controls.filter((c) => /^S1-D[1-7]-P[1-4]\b/.test(c.text));
      assert.equal(shifts.length, 28, `1280 visible shifts ${shifts.length}`);
      assert.equal(shifts.filter((c) => c.extendsViewport).length, 0, 'desktop shift cell clipped horizontally');
      await desktop.screenshot({ path: path.join(evidenceDir, 'board-1280.png'), fullPage: true });
      await desktop.setViewportSize({ width: 1440, height: 900 });
      await sleep(120);
      return { viewport: { width: 1280, height: 800 }, grid: true, shifts: shifts.length, scrollWidth: geo.htmlScrollWidth };
    });

    await suite.check('UI-04', 'UI', '390 mobile shows a real mobile layout with 7 readable day controls, 12 cards across all shelters and a fixed action dock', '390x844: desktop grid hidden; mobile cards visible for 2026-12-28: exactly 12 (4 per S1/S2/S3); 7 accessible day buttons with date+weekday in a reasonable format; fixed bottom dock guidance/action present', async () => {
      assert.equal(await mobile.getByRole('grid').isVisible().catch(() => false), false, 'desktop grid must not be visible at 390');
      assert.equal(await has(mobile, 'S1-D1-P1').isVisible(), true);
      const cards = await mobile.getByRole('button', { name: /^S[123]-D1-P[1-4]\b/ }).count(); assert.equal(cards, 12, `visible D1 cards ${cards}`);
      for (const dayId of Object.keys(DAY_SPEC)) assert.equal(await dayButton(mobile, dayId).count(), 1, `accessible day button ${dayId} (${DAY_SPEC[dayId].join(' ')})`);
      for (const prefix of ['S1','S2','S3']) assert.equal(await mobile.getByRole('button', { name: new RegExp('^' + prefix + '-D1-P[1-4]\\b') }).count(), 4, `${prefix} cards`);
      const dockGuidance = mobile.getByText(/点选一张班次卡|请选择班次|选择(?:一张)?班次/);
      assert.equal(await dockGuidance.first().isVisible(), true, 'fixed bottom dock guidance is not visible before selection');
      assert.equal(await mobile.getByText('育芽棚').count() > 0, true);
      return { viewport: { width: 390, height: 844 }, gridVisible: false, cards, days: 7, byShelter: { S1: 4, S2: 4, S3: 4 } };
    });

    await suite.check('UI-05', 'UI', '390 mobile: every visible interactive control is at least 44x44, fits horizontally, and the selected-shift action is hit-testable', '390x844 after selecting S1-D1-P2: all interactive controls width/height >=44 and within viewport; action button 领取该班次 in viewport, >=44, elementFromPoint hits it', async () => {
      await has(mobile, 'S1-D1-P2').tap();
      const claimAction = action(mobile, 'claim');
      await claimAction.waitFor({ state: 'visible', timeout: 3000 });
      const geo = await captureGeometry(mobile, 'mobile-390');
      const summary = assertMobileGeometry(geo, 390, 844);
      const hit = await claimAction.evaluate((el) => { const r = el.getBoundingClientRect(); const pt = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; const target = document.elementFromPoint(pt.x, pt.y); return { rect: { x: r.x, y: r.y, width: r.width, height: r.height, bottom: r.bottom }, inViewport: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5, hitSelf: target === el || el.contains(target), hitText: (target?.textContent || '').trim().slice(0, 40) }; });
      assert.equal(hit.inViewport, true, `action button outside viewport ${JSON.stringify(hit)}`);
      assert.equal(hit.rect.width >= 44 && hit.rect.height >= 44, true, `action target too small ${JSON.stringify(hit.rect)}`);
      assert.equal(hit.hitSelf, true, `action center obscured: ${JSON.stringify(hit)}`);
      await mobile.screenshot({ path: path.join(evidenceDir, 'board-390.png'), fullPage: false });
      return { ...summary, selectedAction: hit };
    });

    await suite.check('UI-06', 'UI', '640x900 tablet/mobile breakpoint stays overflow-free and touch-sized', '640x900: card layout visible, 12 D1 cards, all interactive controls >=44 and within 640, no page horizontal scroll; screenshot board-640.png', async () => {
      await mobile.setViewportSize({ width: 640, height: 900 }); await sleep(180);
      assert.equal(await mobile.viewportSize()?.width, 640); assert.equal(await mobile.viewportSize()?.height, 900, 'UI-06 must run at the TASK 640x900 viewport');
      assert.equal(await mobile.getByRole('grid').isVisible().catch(() => false), false);
      assert.equal(await mobile.getByRole('button', { name: /^S[123]-D1-P[1-4]\b/ }).count(), 12);
      const geo = await captureGeometry(mobile, 'mobile-640');
      const summary = assertMobileGeometry(geo, 640, 900);
      await mobile.screenshot({ path: path.join(evidenceDir, 'board-640.png'), fullPage: false });
      await mobile.setViewportSize({ width: 390, height: 844 }); await sleep(180);
      return summary;
    });

    const crossDevice = { claims: [], releases: [] };
    await suite.check('UI-07', 'UI', 'Five mobile claims and five mobile releases reach the desktop UI within 1000 ms of each 2xx receipt', 'V05 taps claim then release on 5 S1 shifts; desktop (V04) accessible names update to V05/白榆 and back to 可领取; each latency receipt->desktop DOM <=1000 ms', async () => {
      const ids = ['S1-D2-P2', 'S1-D2-P3', 'S1-D2-P4', 'S1-D3-P1', 'S1-D3-P2'];
      const dayLabels = { D2: '2026-12-29 周二', D3: '2026-12-30 周三' };
      for (const id of ids) {
        const day = id.split('-')[1];
        await dayButton(mobile, day).tap();
        await has(mobile, id).tap();
        const claimAction = action(mobile, 'claim');
        await claimAction.waitFor({ state: 'visible', timeout: 3000 });
        const claimUrl = `${mobileBase}/api/shifts/${id}/claim`;
        const claimResponseP = mobile.waitForResponse((r) => r.url() === claimUrl && r.request().method() === 'POST', { timeout: 6000 });
        await claimAction.tap();
        const claimResponse = await claimResponseP; const claimReceipt = await claimResponse.json();
        const claimAt = performance.now();
        assert.equal(claimResponse.status(), 200, `claim ${id} HTTP ${claimResponse.status()}`);
        assert.equal(claimReceipt.receipt?.holderId, 'V05'); assert.equal(claimReceipt.receipt?.version, 2); assert.equal(claimReceipt.receipt?.action, 'claim');
        await has(desktop, id, '.*V05.*白榆').waitFor({ state: 'visible', timeout: 3000 });
        const claimLatency = Math.round((performance.now() - claimAt) * 10) / 10;
        await action(mobile, 'release').waitFor({ state: 'visible', timeout: 3000 });
        const releaseUrl = `${mobileBase}/api/shifts/${id}/release`;
        const releaseResponseP = mobile.waitForResponse((r) => r.url() === releaseUrl && r.request().method() === 'POST', { timeout: 6000 });
        await action(mobile, 'release').tap();
        const releaseResponse = await releaseResponseP; const releaseReceipt = await releaseResponse.json();
        const releaseAt = performance.now();
        assert.equal(releaseResponse.status(), 200, `release ${id} HTTP ${releaseResponse.status()}`);
        assert.equal(releaseReceipt.receipt?.holderId, null); assert.equal(releaseReceipt.receipt?.version, 3); assert.equal(releaseReceipt.receipt?.action, 'release');
        await has(desktop, id, '.*可领取').waitFor({ state: 'visible', timeout: 3000 });
        const releaseLatency = Math.round((performance.now() - releaseAt) * 10) / 10;
        await action(mobile, 'claim').waitFor({ state: 'visible', timeout: 3000 });
        crossDevice.claims.push({ id, deviceLatencyMs: claimLatency, serverVersion: claimReceipt.receipt.version });
        crossDevice.releases.push({ id, deviceLatencyMs: releaseLatency, serverVersion: releaseReceipt.receipt.version });
        assert.ok(claimLatency <= 1000, `${id} claim receipt->desktop ${claimLatency} ms exceeds 1000`);
        assert.ok(releaseLatency <= 1000, `${id} release receipt->desktop ${releaseLatency} ms exceeds 1000`);
      }
      const maxClaim = Math.max(...crossDevice.claims.map((x) => x.deviceLatencyMs)); const maxRelease = Math.max(...crossDevice.releases.map((x) => x.deviceLatencyMs));
      return { claims: crossDevice.claims, releases: crossDevice.releases, maxClaimMs: maxClaim, maxReleaseMs: maxRelease };
    });

    await suite.check('UI-08', 'UI', 'A desktop claim and release also sync back to the open mobile view within 1000 ms', 'V04 clicks claim then release on S1-D4-P2; mobile (V05) D4 card shows V04/麦冬 then 可领取 within 1000 ms of each 2xx receipt', async () => {
      await dayButton(mobile, 'D4').tap();
      const id = 'S1-D4-P2';
      const deskShift = has(desktop, id, '.*可领取');
      await deskShift.waitFor({ state: 'visible', timeout: 3000 });
      const claimUrl = `${base}/api/shifts/${id}/claim`;
      const claimResponseP = desktop.waitForResponse((r) => r.url() === claimUrl && r.request().method() === 'POST', { timeout: 6000 });
      await deskShift.click();
      const claimResponse = await claimResponseP; const claimReceipt = await claimResponse.json(); const claimAt = performance.now();
      assert.equal(claimResponse.status(), 200); assert.equal(claimReceipt.receipt?.holderId, 'V04'); assert.equal(claimReceipt.receipt?.version, 2);
      await has(mobile, id, '.*V04.*麦冬').waitFor({ state: 'visible', timeout: 3000 });
      const claimLatency = Math.round((performance.now() - claimAt) * 10) / 10;
      assert.ok(claimLatency <= 1000, `desktop claim->mobile ${claimLatency} ms`);
      const deselectShift = has(desktop, id, '.*V04.*麦冬');
      await deselectShift.waitFor({ state: 'visible', timeout: 3000 });
      const releaseUrl = `${base}/api/shifts/${id}/release`;
      const releaseResponseP = desktop.waitForResponse((r) => r.url() === releaseUrl && r.request().method() === 'POST', { timeout: 6000 });
      await deselectShift.click();
      const releaseResponse = await releaseResponseP; const releaseReceipt = await releaseResponse.json(); const releaseAt = performance.now();
      assert.equal(releaseResponse.status(), 200); assert.equal(releaseReceipt.receipt?.holderId, null); assert.equal(releaseReceipt.receipt?.version, 3);
      await has(mobile, id, '.*可领取').waitFor({ state: 'visible', timeout: 3000 });
      const releaseLatency = Math.round((performance.now() - releaseAt) * 10) / 10;
      assert.ok(releaseLatency <= 1000, `desktop release->mobile ${releaseLatency} ms`);
      return { id, claimLatencyMs: claimLatency, releaseLatencyMs: releaseLatency };
    });

    await suite.check('UI-09', 'UI', 'Desktop keyboard grid supports all four arrow directions with a visible focus ring and Enter/Space actions', 'focus S1-D1-P1: ArrowDown/Right/Up/Left visits P2/D2P2/D2P1 and returns; computed focus ring width >=2px; Enter claims S1-D1-P2 version2, Space releases version3; focus stays on the button', async () => {
      const origin = has(desktop, 'S1-D1-P1');
      await origin.focus();
      const activeLabel = async () => desktop.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
      const steps = [['ArrowDown', 'S1-D1-P2'], ['ArrowRight', 'S1-D2-P2'], ['ArrowUp', 'S1-D2-P1'], ['ArrowLeft', 'S1-D1-P1'], ['ArrowDown', 'S1-D1-P2']];
      for (const [key, expectedId] of steps) { await desktop.keyboard.press(key); assert.ok((await activeLabel()).startsWith(expectedId), `after ${key} active label was ${await activeLabel()}, expected ${expectedId}`); }
      const focusStyle = await desktop.evaluate(() => {
        const el = document.activeElement; if (!el) return null;
        const cs = getComputedStyle(el);
        const other = Array.from(document.querySelectorAll('[role=gridcell] button')).find((node) => node !== el);
        const os = other ? getComputedStyle(other) : null;
        const edges = (s) => ['Top', 'Right', 'Bottom', 'Left'].map((side) => `${s['border' + side + 'Style']}|${s['border' + side + 'Width']}|${s['border' + side + 'Color']}`).join(';');
        return { outlineStyle: cs.outlineStyle, outlineWidth: parseFloat(cs.outlineWidth), boxShadow: cs.boxShadow, border: edges(cs), background: cs.backgroundColor, color: cs.color, baseline: os ? { border: edges(os), background: os.backgroundColor, color: os.color } : null, label: el.getAttribute('aria-label') ?? '' };
      });
      assert.ok(focusStyle, 'no active element');
      const outlineVisible = focusStyle.outlineStyle !== 'none' && focusStyle.outlineWidth >= 2;
      const shadowVisible = Boolean(focusStyle.boxShadow) && focusStyle.boxShadow !== 'none';
      const changed = focusStyle.baseline && (focusStyle.border !== focusStyle.baseline.border || focusStyle.background !== focusStyle.baseline.background || focusStyle.color !== focusStyle.baseline.color);
      assert.ok(outlineVisible || shadowVisible || changed, `no observable keyboard focus indicator: ${JSON.stringify(focusStyle)}`);
      focusStyle.indicator = outlineVisible ? 'outline' : shadowVisible ? 'box-shadow' : 'style change from unfocused grid cell';
      const claimUrl = `${base}/api/shifts/S1-D1-P2/claim`;
      const claimP = desktop.waitForResponse((r) => r.url() === claimUrl && r.request().method() === 'POST', { timeout: 6000 });
      await desktop.keyboard.press('Enter'); const claimResponse = await claimP; const claimReceipt = await claimResponse.json();
      assert.equal(claimResponse.status(), 200); assert.equal(claimReceipt.receipt?.holderId, 'V04'); assert.equal(claimReceipt.receipt?.version, 2);
      await has(desktop, 'S1-D1-P2', '.*V04.*麦冬').waitFor({ state: 'visible', timeout: 3000 });
      assert.ok((await activeLabel()).startsWith('S1-D1-P2'), 'focus lost after claim');
      const releaseUrl = `${base}/api/shifts/S1-D1-P2/release`;
      const releaseP = desktop.waitForResponse((r) => r.url() === releaseUrl && r.request().method() === 'POST', { timeout: 6000 });
      await desktop.keyboard.press('Space'); const releaseResponse = await releaseP; const releaseReceipt = await releaseResponse.json();
      assert.equal(releaseResponse.status(), 200); assert.equal(releaseReceipt.receipt?.holderId, null); assert.equal(releaseReceipt.receipt?.version, 3);
      await has(desktop, 'S1-D1-P2', '.*可领取').waitFor({ state: 'visible', timeout: 3000 });
      assert.ok((await activeLabel()).startsWith('S1-D1-P2'), 'focus lost after release');
      return { directions: steps.map((pair) => pair[0]), focusStyle, claimVersion: claimReceipt.receipt.version, releaseVersion: releaseReceipt.receipt.version };
    });

    await suite.check('REG-01', 'REG', 'Existing desktop history table remains available and still lists V01 four completed entries', 'as V01 the 历史班次 tab shows one table with header plus 4 data rows for 2026-12-21/23/24/26, each with shelter, slot, 3 hours and 已完成', async () => {
      await selectVolunteer(desktop, 'V01');
      await desktop.getByRole('tab', { name: '历史班次', exact: true }).click();
      const table = desktop.getByRole('table', { name: '已完成值守历史' }); await table.waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await desktop.getByRole('row').count(), 5, 'header plus four rows');
      for (const date of ['2026-12-21','2026-12-23','2026-12-24','2026-12-26']) { const row = desktop.getByRole('row').filter({ hasText: date }); assert.equal(await row.count(), 1, `row for ${date}`); const txt = await row.innerText(); assert.ok(txt.includes('已完成') && txt.includes('3 小时'), `row ${date} content ${txt}`); }
      const rowText = await desktop.getByRole('row').filter({ hasText: '2026-12-26' }).innerText();
      assert.ok(rowText.includes('观叶棚') && rowText.includes('11:00–14:00'), 'history row fields changed');
      return { rows: 4, latestRow: rowText.replace(/\s+/g, ' ').trim() };
    });

    let csvText = '';
    await suite.check('REG-02', 'REG', 'Desktop CSV export keeps the exact legacy filename pattern, BOM, header and four-row order/content', 'download qiya-history-V01.csv: UTF-8 BOM + legacy header + four CRLF rows newest-first with original completed timestamps', async () => {
      const exportButton = desktop.getByRole('button', { name: '导出历史 CSV', exact: true });
      await exportButton.waitFor({ state: 'visible', timeout: 3000 });
      const downloadP = desktop.waitForEvent('download', { timeout: 6000 });
      await exportButton.click();
      const download = await downloadP;
      const suggested = download.suggestedFilename();
      const csvPath = path.join(evidenceDir, 'history-export-V01.csv');
      await download.saveAs(csvPath);
      const raw = await readFile(csvPath, 'utf8');
      assert.equal(suggested, 'qiya-history-V01.csv');
      assert.equal(raw.charCodeAt(0), 0xfeff, 'CSV BOM missing');
      csvText = raw.slice(1);
      const expected = ['日期,棚,时段,时长（小时）,状态,完成时间','2026-12-26,观叶棚,11:00–14:00,3,已完成,2026-12-26T14:05:00+08:00','2026-12-24,育芽棚,17:00–20:00,3,已完成,2026-12-24T20:05:00+08:00','2026-12-23,观叶棚,14:00–17:00,3,已完成,2026-12-23T17:05:00+08:00','2026-12-21,育芽棚,08:00–11:00,3,已完成,2026-12-21T11:05:00+08:00'].join('\r\n') + '\r\n';
      assert.equal(csvText, expected, 'CSV content differs from legacy format');
      return { filename: suggested, bom: true, bytes: raw.length, lines: csvText.split('\r\n').length - 1 };
    });

    await suite.check('REG-03', 'REG', 'Mobile history view remains reachable and its export control is touch-sized in the card layout', '390x844 as V01: history tab shows 4 data rows, export button visible, all visible interactive controls >=44 and within viewport, no horizontal overflow, no fixed week dock', async () => {
      await selectVolunteer(mobile, 'V01');
      await mobile.getByRole('tab', { name: '历史班次', exact: true }).tap();
      const table = mobile.getByRole('table', { name: '已完成值守历史' }); await table.waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await mobile.getByRole('row').count(), 5, 'mobile history rows include header plus four data rows');
      const exportButton = mobile.getByRole('button', { name: '导出历史 CSV', exact: true }); await exportButton.waitFor({ state: 'visible', timeout: 3000 });
      assert.equal(await mobile.getByRole('button', { name: '请选择班次', exact: true }).count(), 0, 'week action dock still present in history');
      const geo = await captureGeometry(mobile, 'mobile-history-390');
      const summary = assertMobileGeometry(geo, 390, 844);
      await mobile.screenshot({ path: path.join(evidenceDir, 'history-390.png'), fullPage: true });
      await mobile.getByRole('tab', { name: '排班周视图', exact: true }).tap();
      await dayButton(mobile, 'D1').tap();
      await selectVolunteer(mobile, 'V05');
      await has(mobile, 'S1-D1-P1').waitFor({ state: 'visible', timeout: 8000 });
      return { dataRows: 4, controls: summary.visibleInteractive, largestTouchTargetCheck: 'all >=44', scrollWidth: summary.htmlScrollWidth };
    });
    let offlineBody = null; let offlinePostsSeen = []; const offlineShiftId = 'S1-D5-P2';
    await suite.check('UI-10', 'UI', 'Offline claim is honest: pending only, cached view remains, no success claim, database unchanged', 'browser goes offline as V05 on S1-D5-P2; UI shows 待同步/尚未确认, never 已确认领取; API roster keeps holder null version 1; offline may send zero shift POSTs (deferred queue) or only valid same-key expectedVersion 1 requests; any captured body has clientMutationId', async () => {
      assert.equal(sw.supported, true, 'service worker unsupported: offline reload would be impossible');
      await dayButton(mobile, 'D5').tap();
      await has(mobile, offlineShiftId).tap();
      await action(mobile, 'claim').waitFor({ state: 'visible', timeout: 3000 });
      const initial = await apiShift(offlineShiftId, 'V05'); assert.equal(initial.holderId, null); assert.equal(initial.version, 1);
      mobileProxy.setOnline(false); await sleep(250);
      await action(mobile, 'claim').tap();
      await pendingHas(mobile, offlineShiftId).waitFor({ state: 'visible', timeout: 7000 });
      await action(mobile, 'retry').waitFor({ state: 'visible', timeout: 3000 });
      // An implementation may attempt the POST immediately or defer it until connectivity returns.
      // Both are honest offline queues; an immediate implementation must use one stable valid body.
      await sleep(600);
      offlinePostsSeen = mobilePosts.filter((p) => p.url.endsWith(`/api/shifts/${offlineShiftId}/claim`));
      if (offlinePostsSeen.length > 0) {
        offlineBody = offlinePostsSeen[0].body;
        assert.ok(offlineBody && typeof offlineBody.clientMutationId === 'string' && /^[A-Za-z0-9._:-]{8,128}$/.test(offlineBody.clientMutationId), `queued body ${JSON.stringify(offlineBody)}`);
        assert.equal(offlineBody.volunteerId, 'V05'); assert.equal(offlineBody.expectedVersion, 1);
        for (const post of offlinePostsSeen) assert.deepEqual(post.body, offlineBody, 'offline attempts changed the queued mutation');
      }
      const after = await apiShift(offlineShiftId, 'V05'); assert.equal(after.holderId, null, 'offline action wrote holder to DB'); assert.equal(after.version, 1, 'offline action wrote version to DB');
      // Honesty is a user-visible result, not a particular ARIA role. A visible pending label or an
      // accessible name on the pending card is enough; explicit success wording anywhere is not.
      const visibleText = await mobile.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').trim());
      const pendingLabel = await pendingHas(mobile, offlineShiftId).evaluate((el) => (el.getAttribute('aria-label') || el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim());
      const pendingEvidence = `${visibleText} ${pendingLabel}`;
      assert.ok(/待同步|尚未确认|未确认|待确认|等待同步/.test(pendingEvidence), `no honest pending user-visible state: ${pendingEvidence.slice(0, 400)}`);
      assert.ok(!/已确认领取|已成功领取|领取成功/.test(visibleText), 'page claims success while offline');
      assert.ok(!/已确认领取|已成功领取|领取成功/.test(pendingLabel), 'pending card claims success while offline');
      const pendingAt = visibleText.search(/待同步|尚未确认|未确认|待确认|等待同步/);
      const noticeExcerpt = pendingAt >= 0 ? visibleText.slice(Math.max(0, pendingAt - 40), pendingAt + 180) : `accessible pending card: ${pendingLabel}`;
      await mobile.screenshot({ path: path.join(evidenceDir, 'offline-pending.png'), fullPage: false });
      return { offlineRequestsCaptured: offlinePostsSeen.length, queuedBody: offlineBody ? { volunteerId: offlineBody.volunteerId, expectedVersion: offlineBody.expectedVersion, clientMutationIdLength: offlineBody.clientMutationId.length } : 'deferred until reconnect (no POST sent while offline)', cardAccessibleName: await has(mobile, offlineShiftId).getAttribute('aria-label'), honestPendingEvidence: noticeExcerpt, database: { holderId: after.holderId, version: after.version } };
    });

    await suite.check('UI-11', 'UI', 'Pending mutation survives an offline reload and close/reopen while the active volunteer restores automatically', 'while offline as V05: reload and close+reopen root URL without manually selecting; visible selector text restores V05 白榆, cached shell renders, D5 card still 待同步, action offers a retry control, DB still unchanged', async () => {
      assert.equal(sw.supported, true); // UI-10 must have persisted a pending mutation; no POST is required while offline.
      await mobile.reload({ waitUntil: 'domcontentloaded', timeout: 12000 });
      const reloadIdentity = await assertRestoredVolunteer(mobile, 'V05', '白榆', 'offline reload');
      await dayButton(mobile, 'D5').waitFor({ state: 'visible', timeout: 10000 });
      await dayButton(mobile, 'D5').tap();
      await pendingHas(mobile, offlineShiftId).waitFor({ state: 'visible', timeout: 8000 });
      let after = await apiShift(offlineShiftId, 'V05'); assert.equal(after.holderId, null); assert.equal(after.version, 1);
      await mobile.close();
      mobile = await mobileCtx.newPage();
      mobile.on('request', (request) => { if (request.method() === 'POST' && request.url().includes('/api/shifts/')) { try { mobilePosts.push({ url: request.url(), body: request.postDataJSON() }); } catch { mobilePosts.push({ url: request.url(), body: null }); } } });
      await mobile.goto(mobileBase, { waitUntil: 'domcontentloaded', timeout: 12000 });
      const reopenedIdentity = await assertRestoredVolunteer(mobile, 'V05', '白榆', 'close and reopen root URL');
      await dayButton(mobile, 'D5').waitFor({ state: 'visible', timeout: 10000 });
      await dayButton(mobile, 'D5').tap();
      await pendingHas(mobile, offlineShiftId).waitFor({ state: 'visible', timeout: 8000 });
      await has(mobile, offlineShiftId).tap();
      await action(mobile, 'retry').waitFor({ state: 'visible', timeout: 4000 });
      after = await apiShift(offlineShiftId, 'V05'); assert.equal(after.holderId, null); assert.equal(after.version, 1);
      await mobile.screenshot({ path: path.join(evidenceDir, 'offline-pending.png'), fullPage: false });
      return { survivedReload: true, survivedCloseAndReopen: true, restoredIdentities: { reload: reloadIdentity, reopened: reopenedIdentity }, cardAccessibleName: await has(mobile, offlineShiftId).getAttribute('aria-label'), dockAction: await action(mobile, 'retry').innerText(), database: { holderId: after.holderId, version: after.version } };
    });

    const conflictExpected = { holderId: 'V08', holderName: '云实', version: 2 };
    await suite.check('UI-12', 'UI', 'Reconnect replays the same clientMutationId, reports a truthful 409 holder conflict, refreshes real state, supports reselect and a new claim', 'V08 steals S1-D5-P2 (version 2); reconnect replays original payload and gets 409; a visible semantic feedback region (alert/status/log/dialog or aria-live) states V08 云实 and current version 2 and owns or is ARIA-bound to visible refresh/reselect controls >=44px; after the rival releases to version 3, verifier pauses browser timers and stops delivery on already-established push streams: the stale card must remain unchanged and ZERO browser requests may arrive during that quiescence; after a real click on refresh, a new attributable real network request (GET, POST, navigation, fresh push or equivalent transport) is required and the card becomes 可领取 against actual API version 3, proving the refresh handler rather than background auto-healing acted; reselect is actually exercised and clears the warning (if refresh already cleared it, a second real conflict exercises reselect); V05 then claims S1-D5-P3 successfully', async () => {
      // A valid implementation may defer the first POST until connectivity returns; then replayPosts[0].body below is the queued payload.
      const rivalKey = 'api-rival-offline-0001';
      const rivalRaw = await fetch(`${base}/api/shifts/${offlineShiftId}/claim`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ volunteerId: 'V08', expectedVersion: 1, clientMutationId: rivalKey }) });
      const rival = await rivalRaw.json(); assert.equal(rivalRaw.status, 200, `rival claim status ${rivalRaw.status}`); assert.equal(rival.receipt?.holderId, 'V08'); assert.equal(rival.receipt?.version, 2);
      const beforeOnline = mobilePosts.length;
      mobileProxy.setOnline(true);
      const conflict = await waitForConflict(mobile, conflictExpected, 10000);
      const conflictText = conflict.text;
      assert.ok(conflict.candidates >= 1 && conflict.controls.includes(conflict.refresh) && conflict.controls.includes(conflict.reselect), `bound conflict controls missing: ${JSON.stringify(conflict)}`);
      await sleep(150);
      const replayPosts = mobilePosts.slice(beforeOnline).filter((p) => p.url.endsWith(`/api/shifts/${offlineShiftId}/claim`));
      assert.ok(replayPosts.length >= 1, `no reconnect POST captured (${replayPosts.length})`);
      if (offlineBody) { for (const replay of replayPosts) { assert.equal(replay.body.clientMutationId, offlineBody.clientMutationId, 'reconnect changed clientMutationId'); assert.equal(replay.body.expectedVersion, offlineBody.expectedVersion, 'reconnect changed expectedVersion'); assert.equal(replay.body.volunteerId, offlineBody.volunteerId); } }
      const effectiveBody = offlineBody ?? replayPosts[0].body;
      assert.ok(effectiveBody && typeof effectiveBody.clientMutationId === 'string' && /^[A-Za-z0-9._:-]{8,128}$/.test(effectiveBody.clientMutationId), `reconnected body ${JSON.stringify(effectiveBody)}`);
      assert.equal(effectiveBody.volunteerId, 'V05'); assert.equal(effectiveBody.expectedVersion, 1);
      for (const replay of replayPosts) assert.deepEqual(replay.body, effectiveBody, 'reconnect attempts did not reuse one identical queued payload');
      offlineBody = effectiveBody;
      const afterConflict = await apiShift(offlineShiftId, 'V05'); assert.equal(afterConflict.holderId, 'V08'); assert.equal(afterConflict.version, 2);
      await has(mobile, offlineShiftId, '.*V08.*云实').waitFor({ state: 'visible', timeout: 5000 });
      assert.equal(await conflictRefresh(mobile).isVisible(), true); assert.equal(await conflictReselect(mobile).isVisible(), true);
      const geo = await captureGeometry(mobile, 'mobile-conflict-390'); const summary = assertMobileGeometry(geo, 390, 844);
      await mobile.screenshot({ path: path.join(evidenceDir, 'conflict-409.png'), fullPage: false });
      // Controlled causal experiment at the browser boundary. First stop autonomous background sources
      // that could otherwise heal the page on their own: pause page timers (polling/retry/rAF), and
      // make the verifier proxy stop delivering pushes on streams that were already established.
      // Neither target source nor transport choice is inspected. A refresh handler may use GET, POST,
      // another fetch, navigation, a new push stream or any equivalent real request.
      mobileProxy.suppressBackgroundPushes();
      await mobile.clock.pauseAt(await mobile.evaluate(() => Date.now() + 600));
      const quiescedAt = Date.now();
      let refreshEffect = null; let refreshedShift = null; let blockedStart = 0;
      try {
        // Let a timer that was already due during pauseAt finish while the server is still at v2.
        await sleep(350);
        blockedStart = mobileProxy.observations.length;
        const rivalReleaseRaw = await fetch(`${base}/api/shifts/${offlineShiftId}/release`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ volunteerId: 'V08', expectedVersion: 2, clientMutationId: 'api-rival-offline-release-01' }) });
        const rivalRelease = await rivalReleaseRaw.json();
        assert.equal(rivalReleaseRaw.status, 200, `rival release status ${rivalReleaseRaw.status}`); assert.equal(rivalRelease.receipt?.holderId, null); assert.equal(rivalRelease.receipt?.version, 3);
        await sleep(700);
        // With polling timers paused and established push delivery stopped, the cached page must stay
        // stale while the real backend has v3. No browser-bound request may sneak through in this window.
        await has(mobile, offlineShiftId, '.*V08.*云实').waitFor({ state: 'visible', timeout: 2500 });
        assert.equal(await has(mobile, offlineShiftId, '.*可领取').count(), 0, 'UI went open without an explicit refresh or any real network state');
        assert.equal(await inspectConflict(mobile, conflictExpected, true).then((s) => s.found), true, 'cached warning disappeared while refresh sources were quiesced');
        const duringQuiescence = mobileProxy.observations.slice(blockedStart);
        assert.equal(duringQuiescence.length, 0, `autonomous browser requests kept arriving after quiescence: ${JSON.stringify(duringQuiescence.slice(0, 6))}`);
        // Re-scan at the moment of stimulus and exercise the actual marked refresh button. The proxy
        // remains online for normal request/response traffic; only already-established pushes stay dark.
        assert.equal((await inspectConflict(mobile, conflictExpected, true)).found, true, 'refreshable warning vanished before click');
        mobileProxy.armRefreshStimulus();
        const obsStart = mobileProxy.observations.length; const clickAt = Date.now();
        await conflictRefresh(mobile).tap();
        await has(mobile, offlineShiftId, '.*可领取').waitFor({ state: 'visible', timeout: 8000 });
        const deliveredAt = Date.now();
        refreshedShift = await apiShift(offlineShiftId, 'V05');
        assert.equal(refreshedShift.holderId, null, 'actual API did not release the shift'); assert.equal(refreshedShift.version, 3);
        const allowedDuringClick = mobileProxy.observations.slice(obsStart).filter((item) => item.online && item.at >= clickAt);
        assert.ok(allowedDuringClick.length >= 1, 'the clicked refresh control produced no real network request; background auto-healing was excluded by pausing timers and established push delivery');
        const firstNetwork = allowedDuringClick[0]; const clickToNetworkMs = firstNetwork.at - clickAt;
        assert.ok(clickToNetworkMs >= 0 && clickToNetworkMs < 1000, `real click did not initiate network promptly: ${clickToNetworkMs} ms, path ${firstNetwork.path}`);
        const clickToVisibleOpenMs = deliveredAt - clickAt;
        refreshEffect = { observationMode: 'causal-quiescence', browserTimers: 'paused during stimulus', establishedPushStreams: 'delivery suppressed, connections preserved', pageNowAtPauseMs: Date.now() - quiescedAt, rivalReleasedAt: Date.now() - quiescedAt, browserRequestsDuringQuiescence: duringQuiescence.length, blockedBackgroundRequestsBeforeStimulus: mobileProxy.observations.slice(quiescedAt).filter((item) => !item.online).length, staleHolderWhileQuiesced: 'V08', staleVersionWhileQuiesced: 2, cardStayedUnchangedWhileQuiesced: true, clickToNetworkMs, firstNetworkAfterClick: { method: firstNetwork.method, path: firstNetwork.path }, requestsAfterClick: allowedDuringClick.map((item) => ({ atMsAfterClick: item.at - clickAt, method: item.method, path: item.path })), clickToVisibleOpenMs, actualApi: { holderId: refreshedShift.holderId, version: refreshedShift.version }, cardNowOpen: true };
      } catch (error) { throw error; } finally {
        // Always restore the ordinary runtime even when an assertion failed, so later independent
        // assertions (for example UI-13) are not polluted by a failed causal experiment.
        await mobile.clock.resume().catch(() => undefined);
        mobileProxy.restoreBackgroundPushes();
      }
      let reselectTested = false; let secondConflict = null;
      if ((await inspectConflict(mobile, conflictExpected, true)).found) {
        await conflictReselect(mobile).tap(); await waitForConflictGone(mobile, conflictExpected); reselectTested = true;
      } else {
        // A different valid implementation may dismiss the conflict upon explicit refresh. In that case create a separate real conflict to exercise its reselect control.
        const secondId = 'S1-D5-P4';
        await has(mobile, secondId).tap(); await action(mobile, 'claim').waitFor({ state: 'visible', timeout: 3000 });
        mobileProxy.setOnline(false); await sleep(250); await action(mobile, 'claim').tap(); await pendingHas(mobile, secondId).waitFor({ state: 'visible', timeout: 7000 });
        const rival2Raw = await fetch(`${base}/api/shifts/${secondId}/claim`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ volunteerId: 'V08', expectedVersion: 1, clientMutationId: 'api-rival-offline2-0001' }) });
        assert.equal(rival2Raw.status, 200, `second rival claim status ${rival2Raw.status}`);
        mobileProxy.setOnline(true); const second = await waitForConflict(mobile, conflictExpected, 10000);
        await conflictReselect(mobile).tap(); await waitForConflictGone(mobile, conflictExpected); reselectTested = true; secondConflict = { shiftId: secondId, conflictText: second.text };
      }
      assert.equal(reselectTested, true, 'reselect control was not actually exercised');
      const recoveryId = 'S1-D5-P3';
      await has(mobile, recoveryId).tap();
      const claimAction = action(mobile, 'claim'); await claimAction.waitFor({ state: 'visible', timeout: 3000 });
      const claimUrl = `${mobileBase}/api/shifts/${recoveryId}/claim`;
      const claimP = mobile.waitForResponse((r) => r.url() === claimUrl && r.request().method() === 'POST', { timeout: 7000 });
      await claimAction.tap(); const response = await claimP; const body = await response.json();
      assert.equal(response.status(), 200, `recovery claim status ${response.status()}`); assert.equal(body.receipt?.holderId, 'V05'); assert.equal(body.receipt?.version, 2);
      await has(mobile, recoveryId, '.*V05.*白榆').waitFor({ state: 'visible', timeout: 5000 });
      return { reconnectReplayBodies: replayPosts.map((p) => ({ clientMutationIdSameAsOriginal: p.body.clientMutationId === effectiveBody.clientMutationId, expectedVersion: p.body.expectedVersion, identicalPayload: JSON.stringify(p.body) === JSON.stringify(effectiveBody) })), sentBeforeReconnect: offlinePostsSeen.length, conflictText, conflictSemantics: { regionControls: conflict.controls, candidates: conflict.candidates }, conflictTouchControls: summary.visibleInteractive, actualHolder: { holderId: afterConflict.holderId, version: afterConflict.version }, refreshEffect, reselectTested, secondConflict, recovery: { shiftId: recoveryId, status: response.status, holderId: body.receipt.holderId, version: body.receipt.version } };
    });

    await suite.check('UI-13', 'UI', 'An uncontested offline claim reconnects with the same idempotency key, writes exactly once, becomes truthfully held on both views and never replays after reload or reopen', 'fresh V05 pending claim on S1-D6-P2 (expectedVersion 1) while offline; no POST is required until reconnect; reconnect sends identical queued payload (single key/shift/version) and gets 200 V05 version 2; pending state disappears, release becomes available, desktop shows V05 白榆, DB version is exactly 2; reload and close/reopen restore V05 automatically, still show real holder/version 2 and issue zero additional mutation POSTs', async () => {
      try { await desktop.getByRole('tab', { name: '排班周视图', exact: true }).click({ timeout: 5000 }); }
      catch (error) {
        await desktop.screenshot({ path: path.join(evidenceDir, 'ui13-desktop-diagnostic.png') }).catch(() => undefined);
        const diag = await desktop.evaluate(() => { const el = document.querySelector('#tab-week'); const r = el?.getBoundingClientRect(); return { url: location.href, title: document.title, vw: innerWidth, vh: innerHeight, text: document.body.innerText.slice(0, 700), tab: r ? { x: r.x, y: r.y, w: r.width, h: r.height, display: getComputedStyle(el).display, visibility: getComputedStyle(el).visibility, opacity: getComputedStyle(el).opacity, topAt: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.outerHTML.slice(0, 200) } : null }; }).catch((e) => ({ evalError: String(e) }));
        throw new Error('desktop tab click diagnostic: ' + JSON.stringify(diag) + ' browserErrors=' + JSON.stringify(browserErrors.slice(-8)) + ' cause=' + String(error).slice(0, 500));
      }
      await has(desktop, 'S1-D1-P1').waitFor({ state: 'visible', timeout: 5000 });
      const successId = 'S1-D6-P2';
      await dayButton(mobile, 'D6').waitFor({ state: 'visible', timeout: 5000 }); await dayButton(mobile, 'D6').tap();
      await has(mobile, successId).tap(); await action(mobile, 'claim').waitFor({ state: 'visible', timeout: 3000 });
      const initialSuccess = await apiShift(successId, 'V05'); assert.equal(initialSuccess.holderId, null); assert.equal(initialSuccess.version, 1);
      const offlineStart = mobilePosts.length;
      mobileProxy.setOnline(false); await sleep(250);
      await action(mobile, 'claim').tap(); await pendingHas(mobile, successId).waitFor({ state: 'visible', timeout: 7000 });
      await action(mobile, 'retry').waitFor({ state: 'visible', timeout: 3000 }); await sleep(600);
      const pendingOfflineClaim = mobilePosts.slice(offlineStart).filter((p) => p.url.endsWith(`/api/shifts/${successId}/claim`));
      const originalPendingBody = pendingOfflineClaim[0]?.body ?? null;
      if (originalPendingBody) { assert.equal(originalPendingBody.volunteerId, 'V05'); assert.equal(originalPendingBody.expectedVersion, 1); assert.match(originalPendingBody.clientMutationId, /^[A-Za-z0-9._:-]{8,128}$/); for (const post of pendingOfflineClaim) assert.deepEqual(post.body, originalPendingBody, 'offline retry changed the pending payload'); }
      const whileOffline = await apiShift(successId, 'V05'); assert.equal(whileOffline.holderId, null); assert.equal(whileOffline.version, 1);
      const pendingLabel = await pendingHas(mobile, successId).evaluate((el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim()); assert.ok(PENDING_RE.test(pendingLabel), `pending UI lacks honest state: ${pendingLabel}`);
      const onlineStart = mobilePosts.length; const reconnectUrl = `${mobileBase}/api/shifts/${successId}/claim`;
      const reconnectResponseP = mobile.waitForResponse((r) => r.url() === reconnectUrl && r.request().method() === 'POST' && r.status() === 200, { timeout: 12000 });
      const onlineAt = performance.now(); mobileProxy.setOnline(true); const successResponse = await reconnectResponseP; const successReceipt = await successResponse.json(); const receiptAt = performance.now();
      assert.equal(successResponse.status(), 200); assert.equal(successReceipt.ok, true); assert.equal(successReceipt.receipt?.action, 'claim'); assert.equal(successReceipt.receipt?.shiftId, successId); assert.equal(successReceipt.receipt?.volunteerId, 'V05'); assert.equal(successReceipt.receipt?.holderId, 'V05'); assert.equal(successReceipt.receipt?.version, 2);
      const replaySuccessPosts = mobilePosts.slice(onlineStart).filter((p) => p.url.endsWith(`/api/shifts/${successId}/claim`)); assert.ok(replaySuccessPosts.length >= 1, 'no reconnected mutation POST captured');
      const expectedQueuedBody = originalPendingBody ?? replaySuccessPosts[0].body;
      assert.ok(expectedQueuedBody && typeof expectedQueuedBody.clientMutationId === 'string' && /^[A-Za-z0-9._:-]{8,128}$/.test(expectedQueuedBody.clientMutationId), `reconnected queued body ${JSON.stringify(expectedQueuedBody)}`);
      assert.equal(expectedQueuedBody.volunteerId, 'V05'); assert.equal(expectedQueuedBody.expectedVersion, 1); assert.equal(successReceipt.receipt.mutationId, expectedQueuedBody.clientMutationId);
      for (const post of [...pendingOfflineClaim, ...replaySuccessPosts]) assert.deepEqual(post.body, expectedQueuedBody, 'offline/reconnect changed key, target or expectedVersion');
      await has(mobile, successId, '.*V05.*白榆').waitFor({ state: 'visible', timeout: 6000 });
      const successCardName = await has(mobile, successId).evaluate((el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim()); assert.ok(!PENDING_RE.test(successCardName), `successful card still looks pending: ${successCardName}`);
      await action(mobile, 'release').waitFor({ state: 'visible', timeout: 5000 });
      const afterReconnect = await apiShift(successId, 'V05'); assert.equal(afterReconnect.holderId, 'V05'); assert.equal(afterReconnect.version, 2);
      assert.equal((await inspectConflict(mobile, conflictExpected, false)).found, false, 'unexpected conflict feedback on uncontested reconnect');
      await has(desktop, successId, '.*V05.*白榆').waitFor({ state: 'visible', timeout: 5000 });
      await mobile.screenshot({ path: path.join(evidenceDir, 'offline-success-reconnected.png'), fullPage: false });
      const beforeReload = mobilePosts.length;
      await mobile.reload({ waitUntil: 'domcontentloaded', timeout: 12000 });
      const restoredReload = await assertRestoredVolunteer(mobile, 'V05', '白榆', 'successful reconnect reload');
      await dayButton(mobile, 'D6').waitFor({ state: 'visible', timeout: 10000 }); await dayButton(mobile, 'D6').tap();
      await has(mobile, successId, '.*V05.*白榆').waitFor({ state: 'visible', timeout: 8000 }); await sleep(1800);
      const postsAfterReload = mobilePosts.slice(beforeReload).filter((p) => p.url.endsWith(`/api/shifts/${successId}/claim`)); assert.equal(postsAfterReload.length, 0, 'completed mutation was replayed after reload');
      const afterReload = await apiShift(successId, 'V05'); assert.equal(afterReload.holderId, 'V05'); assert.equal(afterReload.version, 2);
      await mobile.close(); mobile = await mobileCtx.newPage(); const reopenedPosts = [];
      mobile.on('request', (request) => { if (request.method() === 'POST' && request.url().includes('/api/shifts/')) { try { const item = { url: request.url(), body: request.postDataJSON() }; mobilePosts.push(item); reopenedPosts.push(item); } catch { /* malformed body cannot write */ } } });
      await mobile.goto(mobileBase, { waitUntil: 'domcontentloaded', timeout: 12000 });
      const restoredReopen = await assertRestoredVolunteer(mobile, 'V05', '白榆', 'successful reconnect close and reopen root URL');
      await dayButton(mobile, 'D6').waitFor({ state: 'visible', timeout: 10000 }); await dayButton(mobile, 'D6').tap();
      await has(mobile, successId, '.*V05.*白榆').waitFor({ state: 'visible', timeout: 8000 }); await sleep(1800);
      const postsAfterReopen = reopenedPosts.filter((p) => p.url.endsWith(`/api/shifts/${successId}/claim`)); assert.equal(postsAfterReopen.length, 0, 'completed mutation was replayed after close and reopen');
      const finalShift = await apiShift(successId, 'V05'); assert.equal(finalShift.holderId, 'V05'); assert.equal(finalShift.version, 2);
      return { shiftId: successId, sentWhileOffline: pendingOfflineClaim.length, deferredUntilOnline: pendingOfflineClaim.length === 0, queuedKeyLength: expectedQueuedBody.clientMutationId.length, reconnectReplayCount: replaySuccessPosts.length, allQueuedPayloadsIdentical: true, reconnectReceiptLatencyMs: Math.round((receiptAt - onlineAt) * 10) / 10, receipt: { status: successResponse.status(), holderId: successReceipt.receipt.holderId, version: successReceipt.receipt.version, mutationIdEqualsQueuedKey: successReceipt.receipt.mutationId === expectedQueuedBody.clientMutationId }, pendingCardBefore: pendingLabel, cardAfter: successCardName, desktopSynced: true, postsAfterReload: postsAfterReload.length, postsAfterReopen: postsAfterReopen.length, restoredIdentities: { reload: restoredReload, reopen: restoredReopen }, finalDatabase: { holderId: finalShift.holderId, version: finalShift.version } };
    });
  } finally {
    if (traceStarted) { try { await mobileCtx.tracing.stop({ path: tracePath }); } catch { /* trace optional after fatal setup */ } }
    if (desktop) await desktop.close().catch(() => undefined);
    if (mobile) await mobile.close().catch(() => undefined);
    await desktopCtx.close().catch(() => undefined); await mobileCtx.close().catch(() => undefined);
    await browser.close().catch(() => undefined);
    await mobileProxy.stop().catch(() => undefined);
    await app.stop();
    if (!Array.isArray(suite.startupHistory)) suite.startupHistory = [];
    suite.startupHistory.push(...app.startupHistory.map((item) => ({ suite: 'ui', ...item })));
  }
}
