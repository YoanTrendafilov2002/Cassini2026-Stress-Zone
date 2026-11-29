const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

// Point this optional smoke test at the running local site. The regular Node
// tests require neither a browser server nor Playwright.
const baseUrl = process.env.TAGUS_BROWSER_URL;
let playwright;
let skipReason = baseUrl ? false : 'Set TAGUS_BROWSER_URL to the running local site.';
if (baseUrl) {
  const moduleName = process.env.TAGUS_PLAYWRIGHT_MODULE || 'playwright';
  try {
    playwright = require(moduleName);
  } catch (error) {
    if (moduleName !== 'playwright' || error.code !== 'MODULE_NOT_FOUND') throw error;
    skipReason = 'Install Playwright or set TAGUS_PLAYWRIGHT_MODULE.';
  }
}

const useWebGL = process.env.TAGUS_BROWSER_WEBGL === '1';
const rendererStub = [
  // Exercise the actual frontend and Three.js scene setup without requiring
  // hardware rendering. Run with TAGUS_BROWSER_WEBGL=1 to draw the real map.
  '',
  'THREE.WebGLRenderer = class {',
  '  constructor() {',
  "    this.domElement = document.createElement('canvas');",
  '    this.capabilities = { maxTextureSize: 4096, getMaxAnisotropy: () => 1 };',
  '    this.pixelRatio = 1;',
  '  }',
  '  setPixelRatio(value) { this.pixelRatio = value; }',
  '  getPixelRatio() { return this.pixelRatio; }',
  '  setClearColor() {}',
  '  setSize(width, height) { this.domElement.width = width; this.domElement.height = height; }',
  '  render(scene, camera) { window.__tagusTestScene = scene; scene.updateMatrixWorld(); camera.updateMatrixWorld(); }',
  '};',
].join('\n');

async function open(context, route) {
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto(new URL(route, baseUrl).href, { waitUntil: 'domcontentloaded' });
  return { page, pageErrors };
}

async function openTagus(context) {
  const result = await open(context, '');
  await enterTagus(result.page);
  return result;
}

async function enterTagus(page) {
  await page.getByRole('button', { name: 'Other cases', exact: true }).click();
  await page.getByRole('button', { name: 'Tagus Case Study', exact: true }).click();
  await page.locator('#tagus-water-site').waitFor();
}

async function openFloodReplay(page) {
  await page.locator('#tagus-water-site').getByRole('button', { name: 'Flood replay', exact: true }).click();
  await page.locator('#tagus h1').waitFor();
}

async function waitForText(page, selector, text) {
  await page.waitForFunction(({ selector, text }) =>
    document.querySelector(selector)?.textContent.includes(text),
  { selector, text });
}

async function setScenarioHour(page, hour) {
  await page.locator('#tagus-scenario-hour').evaluate((input, value) => {
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }, hour);
}

async function createContext(browser, { renderWebGL = useWebGL, ...options }) {
  const context = await browser.newContext({ reducedMotion: 'reduce', ...options });
  const allowedOrigin = new URL(baseUrl).origin;
  const vendor = renderWebGL ? null :
    readFileSync(join(__dirname, '..', 'site', 'vendor', 'three.min.js'), 'utf8');
  await context.route('**/*', async route => {
    const requested = new URL(route.request().url());
    if (requested.origin !== allowedOrigin) {
      await route.abort();
    } else if (vendor && requested.pathname.endsWith('/vendor/three.min.js')) {
      await route.fulfill({ contentType: 'application/javascript', body: vendor + rendererStub });
    } else {
      await route.continue();
    }
  });
  return context;
}

test('Tagus browser smoke', { skip: skipReason, timeout: 420000 }, async t => {
  const args = useWebGL ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : [];
  const launchOptions = {
    headless: true,
    executablePath: process.env.TAGUS_CHROMIUM_EXECUTABLE || undefined,
  };
  const browser = await playwright.chromium.launch({ ...launchOptions, args });
  t.after(() => browser.close());

  await t.test('desktop keyboard state, availability and two-dam comparison', async () => {
    const context = await createContext(browser, { viewport: { width: 1440, height: 900 } });
    try {
      const { page, pageErrors } = await openTagus(context);
      await page.waitForFunction(() => !!window.tagusMap);
      await page.locator('#tagus-native-timeline').waitFor();
      assert.ok(await page.locator('#europe-timeline').isHidden());
      const sources = page.locator('#colL #tagus-sources');
      assert.ok(await sources.isVisible());
      const site = page.locator('#colR #tagus-water-site');
      const changes = page.locator('#colR #tagus-water-changes');
      const areas = changes.locator('.kpis > div > b');
      const dates = site.locator('#tagus-water-chart circle[data-i]');
      await dates.first().waitFor();
      assert.equal(await dates.count(), 19);
      assert.equal(await page.locator('#tagus-native-timeline').getAttribute('data-kind'), 'story');
      assert.deepEqual(await areas.allTextContents(), ['62.55', '246.26', '+183.71']);
      assert.match(await changes.textContent(), /15 Jan.*8 Feb 2026/s);
      assert.match(await sources.textContent(), /Sentinel-1/);
      const radar = site.getByRole('button', { name: 'Radar', exact: true });
      const water = site.getByRole('button', { name: 'Water', exact: true });
      assert.equal(await radar.getAttribute('aria-pressed'), 'false');
      assert.equal(await water.getAttribute('aria-pressed'), 'true');
      await radar.click();
      assert.equal(await radar.getAttribute('aria-pressed'), 'true');
      await radar.click();
      await dates.nth(14).click();
      assert.deepEqual(await areas.allTextContents(), ['246.26']);
      assert.equal(await dates.nth(14).getAttribute('aria-pressed'), 'true');
      assert.equal(await dates.nth(10).getAttribute('aria-pressed'), 'false');
      assert.match(await sources.locator('.pass').textContent(), /8 Feb 2026/);
      assert.doesNotMatch(await sources.locator('.pass').textContent(), /15 Jan/);
      await dates.nth(10).click({ modifiers: ['Shift'] });
      assert.deepEqual(await areas.allTextContents(), ['62.55', '246.26', '+183.71']);
      assert.match(await sources.locator('.pass').textContent(), /15 Jan 2026.*8 Feb 2026/s);
      assert.equal(await dates.nth(10).getAttribute('aria-pressed'), 'true');
      await site.getByRole('button', { name: 'All 19 dates' }).click();
      assert.deepEqual(await areas.allTextContents(), ['45.99', '70.63', '+24.64']);
      const imageryTimeline = page.getByRole('slider', { name: 'Sentinel-1 acquisition' });
      await imageryTimeline.press('Home');
      assert.deepEqual(await areas.allTextContents(), ['45.99']);
      assert.match(await sources.locator('.pass').textContent(), /16 Nov 2025/);

      const release = page.locator('#tagus-release');
      const releaseSlider = release.getByRole('slider', { name: 'Extra release at Cedillo' });
      await releaseSlider.waitFor();
      assert.equal(await release.getByRole('slider').count(), 1);
      assert.equal(await release.locator('output').textContent(), '250 m³/s');
      await releaseSlider.press('End');
      assert.equal(await release.locator('output').textContent(), '500 m³/s');
      assert.match(await release.getByRole('img').getAttribute('aria-label'), /95 km.*10 hours.*499 m³\/s/);
      await release.getByRole('button', { name: 'Show river reach' }).click();
      const reach = page.getByRole('group', { name: 'Cedillo to Almourol mapped river reach' });
      await reach.getByText('Cedillo', { exact: true }).waitFor();
      await reach.getByText('Almourol', { exact: true }).waitFor();
      await release.getByRole('button', { name: 'Return to Tagus' }).click();
      assert.ok(await page.locator('#release-route-overlay').isHidden());
      await releaseSlider.press('Home');
      assert.match(await release.getByRole('img').getAttribute('aria-label'), /extra release is zero/);
      await openFloodReplay(page);
      assert.ok(await page.locator('#colR #tagus').isVisible());
      const layout = await page.evaluate(() => {
        const width = selector => document.querySelector(selector).getBoundingClientRect().width;
        return [width('#stage'), width('#app'), width('#colL'), width('#colR')];
      });
      assert.deepEqual(layout, [1440, 1440, 318, 340]);
      const footerRange = page.locator('#tagus-native-range');
      const replayRange = page.locator('#tagus-clock');
      const defaultReplayTime = Number(await replayRange.inputValue());
      assert.equal(Number(await footerRange.inputValue()), defaultReplayTime);
      await page.getByRole('button', { name: 'Next replay hour', exact: true }).click();
      await page.waitForFunction(next => document.querySelector('#tagus-clock').valueAsNumber === next, defaultReplayTime + 3600);
      await page.getByRole('button', { name: 'Previous replay hour', exact: true }).click();
      await page.waitForFunction(time => document.querySelector('#tagus-clock').valueAsNumber === time, defaultReplayTime);
      assert.equal(await page.locator('#bTagus').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#bMon').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#bOp').getAttribute('aria-pressed'), 'false');
      assert.equal(await page.locator('#tagus-chain [data-asset]').count(), 6);
      assert.equal(await page.locator('#tagus-chain [data-relation="selected"]').getAttribute('data-asset'), 'cedillo');
      assert.equal(await page.locator('#tagus-chain [data-relation="upstream"]').getAttribute('data-asset'), 'alcantara');

      const legend = page.getByRole('region', { name: 'Tagus map legend' });
      await legend.waitFor();
      assert.equal(await page.locator('#b3d').getAttribute('aria-pressed'), 'true');
      await page.locator('#b2d').click();
      await legend.getByRole('button', { name: 'Fit case', exact: true }).click();
      await page.waitForFunction(() =>
        document.querySelectorAll('#tagus-pins button[data-asset]:not([hidden])').length === 6);
      assert.ok(await page.evaluate(() => {
        const stage = document.querySelector('#stage').getBoundingClientRect();
        const usable = window.tagusMap.viewport();
        const overlays = document.querySelectorAll('#tagus-pins button[data-asset]:not([hidden]), .tagus-flow-legend');
        return [...overlays].every(element => {
          const box = element.getBoundingClientRect();
          return box.left >= stage.left + usable.left && box.right <= stage.left + usable.right &&
            box.top >= stage.top + usable.top && box.bottom <= stage.top + usable.bottom;
        });
      }), 'map controls and labels use the visible room between the native boards');
      const reaches = page.locator('.tagus-flow-overlay [data-from][data-to]');
      const edges = await reaches.evaluateAll(segments => segments.map(segment => [
        segment.dataset.from, segment.dataset.to,
      ]));
      assert.deepEqual(edges, [
        ['alcantara', 'cedillo'], ['cedillo', 'fratel'], ['fratel', 'belver'],
        ['belver', 'tramagal'], ['tramagal', 'almourol'],
      ]);
      const firstReach = page.locator('.tagus-flow-overlay [data-from="alcantara"]');
      await firstReach.locator('.tagus-flow-arrow').waitFor();
      assert.equal(await firstReach.locator('.tagus-flow-motion').count(), 0);
      assert.equal(await legend.getByRole('button', { name: 'Pause map flow' }).count(), 0);

      const reachShapes = await reaches.evaluateAll(async groups => {
        const route = await (await fetch('data/tagus/river-route.geojson')).json();
        return groups.map(group => {
          const { from, to } = group.dataset;
          const feature = route.features.find(edge => edge.properties.from === from && edge.properties.to === to);
          const coords = feature.geometry.coordinates;
          const path = group.querySelector('.tagus-flow-line');
          const length = path.getTotalLength();
          const start = path.getPointAtLength(0);
          const end = path.getPointAtLength(length);
          const expectedStart = window.tagusMap.project(...coords[0]);
          const expectedEnd = window.tagusMap.project(...coords.at(-1));
          const expectedBend = window.tagusMap.project(...coords[Math.floor(coords.length / 2)]);
          const nearestBend = Math.min(...Array.from({ length: Math.ceil(length / 2) + 1 }, (_, i) => {
            const point = path.getPointAtLength(i * 2);
            return Math.hypot(point.x - expectedBend[0], point.y - expectedBend[1]);
          }));
          return { from, to, length, chord: Math.hypot(end.x - start.x, end.y - start.y), nearestBend,
            startError: Math.hypot(start.x - expectedStart[0], start.y - expectedStart[1]),
            endError: Math.hypot(end.x - expectedEnd[0], end.y - expectedEnd[1]) };
        });
      });
      for (const shape of reachShapes) {
        const { from, to, length, chord, nearestBend, startError, endError } = shape;
        const reach = from + ' → ' + to;
        assert.ok(chord > 0 && length > chord + 1, reach + ' should follow its bends');
        assert.ok(startError < 4 && endError < 4 && nearestBend < 4,
          reach + ' should match the projected river source: ' + JSON.stringify(shape));
      }
      assert.ok(reachShapes.some(({ length, chord }) => length > chord * 1.1),
        'the case should show at least one substantial river bend');

      const firstPathSelector = '.tagus-flow-overlay [data-from="alcantara"] .tagus-flow-line';
      const firstPath = page.locator(firstPathSelector);
      const canvas = await page.locator('#stage canvas').boundingBox();
      const x = canvas.x + canvas.width * 0.55;
      const y = canvas.y + canvas.height * 0.29;
      const beforeZoom = await firstPath.evaluate(path => path.getTotalLength());
      await page.mouse.move(x, y);
      await page.mouse.wheel(0, -160);
      await page.waitForFunction(({ selector, length }) =>
        document.querySelector(selector).getTotalLength() > length + 3,
      { selector: firstPathSelector, length: beforeZoom });

      const beforePan = await firstPath.evaluate(path => path.getPointAtLength(0).x);
      await page.mouse.down({ button: 'left' });
      await page.mouse.move(x + 40, y - 25, { steps: 5 });
      await page.mouse.up({ button: 'left' });
      await page.waitForFunction(({ selector, x }) =>
        document.querySelector(selector).getPointAtLength(0).x > x + 8,
      { selector: firstPathSelector, x: beforePan });

      const beforeTilt = await firstPath.evaluate(path => path.getPointAtLength(0).y);
      await page.locator('#b3d').click();
      await page.waitForFunction(({ selector, y }) =>
        Math.abs(document.querySelector(selector).getPointAtLength(0).y - y) > 35,
      { selector: firstPathSelector, y: beforeTilt });
      await page.locator('#b2d').click();
      await legend.getByRole('button', { name: 'Fit case', exact: true }).click();
      await page.waitForFunction(() => [...document.querySelectorAll('.tagus-flow-overlay .tagus-flow-line')].every(path => {
        const { clientWidth, clientHeight } = document.querySelector('#stage');
        const bounds = path.getBBox();
        return bounds.width > 0 && bounds.x >= 0 && bounds.x + bounds.width <= clientWidth &&
          bounds.y >= 0 && bounds.y + bounds.height <= clientHeight;
      }));

      // The river remains visible when the user pans a station beyond the map.
      await page.mouse.move(x, y);
      await page.mouse.down({ button: 'left' });
      await page.mouse.move(x + 175, y, { steps: 8 });
      await page.mouse.up({ button: 'left' });
      await page.waitForFunction(selector => {
        const segment = document.querySelector(selector);
        return document.querySelector('#tagus-pins button[data-asset="alcantara"]').hidden &&
          segment.parentNode.getAttribute('display') !== 'none' && segment.getTotalLength() > 30;
      }, firstPathSelector);
      await legend.getByRole('button', { name: 'Fit case', exact: true }).click();
      await page.waitForFunction(() =>
        document.querySelectorAll('#tagus-pins button[data-asset]:not([hidden])').length === 6);

      await page.locator('[data-evidence="satellite"]').click();
      await page.locator('#tagus-imagery img').waitFor();
      assert.match(await page.locator('#tagus-imagery').textContent(), /public release unverified/i);
      const frameBounds = await page.evaluate(async () => {
        const imagePath = document.querySelector('#tagus-imagery img').getAttribute('src');
        const archive = await (await fetch('data/tagus/archive.json')).json();
        return archive.imagery.find(frame => frame.image === imagePath).bounds;
      });
      await page.getByRole('button', { name: 'Fit mapped area' }).click();
      await page.waitForFunction(([west, south, east, north]) => {
        const stage = document.querySelector('#stage');
        const corners = [
          window.tagusMap.project(west, north),
          window.tagusMap.project(east, south),
        ];
        return corners.every(([x, y]) =>
          x >= 0 && x <= stage.clientWidth && y >= 0 && y <= stage.clientHeight);
      }, frameBounds);
      await page.getByRole('button', { name: 'Fit river on map' }).click();
      await page.waitForFunction(() =>
        document.querySelectorAll('#tagus-pins button[data-asset]:not([hidden])').length === 6);
      await page.locator('#tagus-sensor').selectOption('Sentinel-2');
      const optical = await page.locator('#tagus-imagery').textContent();
      assert.match(optical, /tile cloud/i);
      assert.match(optical, /flood mask.*unverified/i);
      assert.equal(await page.locator('#tagus-imagery img').count(), 0);
      await page.locator('#tagus-sensor').selectOption('Sentinel-1');
      await page.locator('#tagus-pins [data-asset="fratel"]').click();
      assert.equal(await page.locator('#tagus-chain [data-asset="fratel"]').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#tagus-chain [data-asset="cedillo"]').getAttribute('data-relation'), 'upstream');
      assert.equal(await page.locator('#tagus-pins [data-asset="belver"]').getAttribute('data-relation'), 'downstream');
      const upstream = page.locator('#tagus-neighbors [data-relation="upstream"]');
      await upstream.getByRole('button', { name: /Cedillo/ }).click();
      const downstream = page.locator('#tagus-neighbors [data-relation="downstream"]');
      assert.match(await downstream.textContent(), /Fratel/);

      await page.locator('[data-evidence="station"]').click();
      await page.locator('[data-series="cedillo-outflow-daily"]').click();
      await waitForText(page, '#tagus-observations', '8 records');
      assert.match(await page.locator('#tagus-observations').textContent(), /calendar.date|reporting boundary/i);
      assert.match(await page.locator('#tagus-observations .tagus-reading-change').textContent(), /Since previous record.*[+−-][\d,.]+ m³\/s/s);
      await page.locator('[data-series="cedillo-outflow-chart"]').click();
      await waitForText(page, '#tagus-observations', '192 records');
      assert.match(await page.locator('#tagus-observations').textContent(), /chart clock|clock offset/i);

      await page.locator('#tagus-chain [data-asset="belver"]').press('Enter');
      assert.equal(await page.evaluate(() => document.activeElement?.dataset.asset), 'belver');
      await page.locator('[data-mode="known"]').click();
      const checkpointLabels = await page.locator('#tagus-checkpoint option').allTextContents();
      assert.ok(checkpointLabels.some(label => /14:00:00 UTC/.test(label)));
      assert.doesNotMatch(checkpointLabels.join(' '), /ANEPC warning|Belver archive|Almourol peak/i);
      await page.locator('#tagus-checkpoint').selectOption('2026-02-05T14:00:00Z');
      await waitForText(page, '#tagus-observations', '0 records');
      assert.equal(await page.locator('#tagus-observations .tagus-reading-change').count(), 0);
      await page.locator('[data-evidence="flows"]').click();
      const belverFlow = page.locator('[data-observed-asset="belver"]');
      const cedilloArchiveOnly = page.locator('[data-observed-asset="cedillo"]');
      await belverFlow.waitFor();
      assert.equal(await page.locator('[data-observed-asset]').count(), 6);
      assert.match(await belverFlow.textContent(), /No eligible reading/);
      assert.match(await cedilloArchiveOnly.textContent(), /No eligible reading/);
      const belverPin = page.getByRole('button', { name: 'Select Belver on map' });
      const belverPopup = page.getByRole('dialog', { name: /Belver/ });
      await belverPin.click();
      await belverPopup.waitFor();
      assert.match(await belverPopup.textContent(), /No eligible reading/);
      await belverPopup.getByRole('button', { name: 'Close site details' }).click();
      await page.locator('[data-evidence="events"]').click();
      await page.locator('#tagus-events').waitFor();
      assert.match(await page.locator('#tagus-events').textContent(), /Official flood notice/);
      await page.locator('[data-evidence="satellite"]').click();
      await page.locator('#tagus-imagery').waitFor();
      assert.match(await page.locator('#tagus-imagery').textContent(), /No image/);

      await page.locator('#tagus-checkpoint').selectOption('2026-02-05T18:40:12Z');
      await waitForText(page, '#tagus-clock-out', '18:40:12 UTC');
      await page.locator('[data-evidence="flows"]').click();
      await belverFlow.getByText(/Hourly sample/).waitFor();
      assert.match(await belverFlow.textContent(), /Hourly sample.*18:00:00 UTC/);
      assert.match(await belverFlow.textContent(), /Public by.*18:40:12 UTC/);
      assert.match(await cedilloArchiveOnly.textContent(), /No eligible reading/);
      await belverPin.click();
      await belverPopup.waitFor();
      const observed = await belverPopup.textContent();
      assert.match(observed, /18:00:00 UTC/);
      assert.match(observed, /Public by.*18:40:12 UTC/);
      await belverPopup.locator('[data-site-popup-source]').first().waitFor();
      await belverPopup.getByRole('button', { name: 'Close site details' }).click();
      await page.locator('[data-evidence="station"]').click();
      await waitForText(page, '#tagus-observations', '48 records');
      await page.locator('#tagus-clock').press('ArrowLeft');
      await waitForText(page, '#tagus-clock-out', '18:40:11 UTC');
      await waitForText(page, '#tagus-observations', '0 records');

      await page.locator('#tagus-chain [data-asset="fratel"]').click();
      await page.locator('[data-evidence="events"]').click();
      const fratelEvent = page.locator('#tagus-events li')
        .filter({ hasText: 'Belver and Fratel spot readings published' });
      await fratelEvent.getByRole('button', { name: /15:42:30 UTC/ }).click();
      await waitForText(page, '#tagus-clock-out', '15:42:30 UTC');
      await fratelEvent.waitFor({ state: 'visible' });

      await page.locator('#bOp').click();
      await page.locator('#tagus-simulate').waitFor();
      assert.equal(new URL(page.url()).hash, '#tagus');
      assert.equal(await page.locator('#tagus-chain [data-relation="selected"]').getAttribute('data-asset'), 'fratel');
      await page.locator('[data-action="clear-edits"]').click();
      await page.locator('#tagus-pins [data-asset="cedillo"]').click();
      await page.getByRole('button', { name: 'Include Cedillo in scenario', exact: true }).click();
      await page.locator('#tagus-chain [data-asset="fratel"]').click();
      await page.getByRole('button', { name: 'Include Fratel in scenario', exact: true }).click();
      assert.equal(await page.locator('[data-simulation-detail="basic"]').getAttribute('aria-pressed'), 'true');
      await page.locator('#tagus-advanced-controls').waitFor({ state: 'hidden' });
      await page.locator('[data-simulation-detail="detailed"]').click();
      await page.locator('#tagus-advanced-controls').waitFor();
      for (const dam of ['cedillo', 'fratel']) {
        assert.ok(await page.locator('[data-include="' + dam + '"]').isChecked(), dam);
        for (const field of ['delta', 'start', 'duration']) {
          assert.ok(await page.locator('#tagus-' + dam + '-' + field).isEditable(), dam + ' ' + field);
        }
      }

      await page.locator('[data-action="preset"]').click();
      assert.ok(await page.locator('[data-include="cedillo"]').isChecked());
      assert.ok(await page.locator('[data-include="fratel"]').isChecked());
      await page.locator('#tagus-run').click();
      await waitForText(page, '#tagus-results', '305.09');
      await page.locator('#tagus-release-summary').waitFor();
      assert.equal(await page.locator('#tagus-pins').getAttribute('data-flow-mode'), 'compare');
      await page.locator('#tagus-chain [data-asset="cedillo"]').click();
      const hour = page.locator('#tagus-scenario-hour');
      assert.equal(await hour.getAttribute('type'), 'range');
      await setScenarioHour(page, 9);
      await page.waitForFunction(() =>
        /180|\+60/.test(document.querySelector('#tagus-release-summary')?.textContent ?? ''));
      const cedilloFlow = page.locator('#tagus-pins [data-asset="cedillo"] .tagus-pin-flow');
      await cedilloFlow.waitFor();
      assert.match(await cedilloFlow.textContent(), /180|\+60/);

      await page.locator('#bMon').click();
      await page.locator('#tagus-replay').waitFor();
      assert.equal(new URL(page.url()).hash, '#tagus');
      assert.equal(await page.locator('#tagus-chain [data-relation="selected"]').getAttribute('data-asset'), 'cedillo');
      assert.match(await page.locator('#tagus-clock-out').textContent(), /15:42:30 UTC/);
      assert.notEqual(await page.locator('#tagus-pins').getAttribute('data-flow-mode'), 'compare');
      await page.locator('#bOp').click();
      await page.locator('#tagus-simulate').waitFor();
      assert.equal(await hour.inputValue(), '9');
      assert.equal(await page.locator('#tagus-fratel-delta').inputValue(), '55');

      await page.locator('#tagus-chain [data-asset="belver"]').click();
      await waitForText(page, '#tagus-results', 'Belver · scenario results');
      assert.equal(await page.locator('#tagus-belver-delta').count(), 0);
      assert.equal(await page.locator('#tagus-cedillo-delta').inputValue(), '60');
      assert.equal(await page.locator('#tagus-fratel-delta').inputValue(), '55');
      assert.equal(await page.locator('#tagus-select-dams input:checked').count(), 2);
      await page.locator('[data-change="change"]').click();
      assert.equal(await page.locator('[data-change="change"]').getAttribute('aria-pressed'), 'true');
      await page.locator('#tagus-chain [data-asset="fratel"]').click();
      await page.locator('#tagus-result-metric').selectOption('storage');
      assert.match(await page.locator('#tagus-results').textContent(), /Fratel · scenario results/);
      await page.locator('#tagus-fratel-delta').fill('800');
      await waitForText(page, '#tagus-results', 'Inputs changed');
      await page.locator('#tagus-release-summary').waitFor({ state: 'hidden' });
      assert.notEqual(await page.locator('#tagus-pins').getAttribute('data-flow-mode'), 'compare');
      await page.locator('#tagus-run').click();
      await page.locator('#tagus-chain [data-asset="fratel"]').click();
      await page.locator('#tagus-result-metric').selectOption('requestGap');
      await page.locator('#tagus-results svg.tagus-chart').waitFor();
      await page.getByText('Hourly values for Fratel', { exact: true }).click();
      const gapTable = page.locator('#tagus-results table')
        .filter({ has: page.locator('caption', { hasText: 'Requested minus modelled release' }) });
      const startHour = await gapTable.locator('tbody tr').nth(11).locator('th,td').allTextContents();
      assert.equal(startHour[0], '11');
      assert.equal(startHour[1], '0');
      assert.ok(Number(startHour[2].replaceAll(',', '')) > 0);

      await page.locator('[data-include="fratel"]').uncheck();
      await page.locator('#tagus-cedillo-delta').fill('-30');
      await page.locator('#tagus-run').click();
      await page.locator('[data-change="change"]').click();
      const cedilloReach = page.locator('.tagus-flow-overlay [data-from="cedillo"]');
      assert.equal(await cedilloReach.getAttribute('data-flow-change'), null);
      assert.match(await page.locator('[data-release-asset="cedillo"]').textContent(), /-30 m³\/s/);
      await setScenarioHour(page, 11);
      assert.equal(await cedilloReach.getAttribute('data-flow-change'), 'decrease');
      await page.locator('[data-change="base"]').click();
      assert.equal(await cedilloReach.getAttribute('data-flow-change'), null);
      assert.match(await cedilloFlow.textContent(), /120 m³\/s/);

      await page.getByRole('button', { name: 'Close Tagus view' }).press('Enter');
      await page.locator('#tagus').waitFor({ state: 'hidden' });
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'caseMenuButton');
      assert.equal(await page.locator('#bMon').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#bTagus').getAttribute('aria-pressed'), 'false');
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });

  await t.test('scenario playback, routed first impact and map details', async () => {
    const context = await createContext(browser, {
      viewport: { width: 1440, height: 900 },
      reducedMotion: 'no-preference',
    });
    try {
      const { page, pageErrors } = await openTagus(context);
      await page.locator('#bOp').click();
      await page.locator('[data-action="preset"]').click();
      await page.locator('#tagus-run').click();
      const summary = page.locator('#tagus-release-summary');
      const hour = summary.locator('#tagus-scenario-hour');
      const play = summary.getByRole('button', { name: 'Play scenario', exact: true });
      const pause = summary.getByRole('button', { name: 'Pause scenario', exact: true });
      await summary.waitFor();
      assert.equal(await hour.inputValue(), '9');
      await play.click();
      await page.waitForFunction(() => document.querySelector('#tagus-scenario-hour').valueAsNumber > 9);
      await pause.click();
      const pausedHour = await hour.inputValue();
      await page.waitForTimeout(1000);
      assert.equal(await hour.inputValue(), pausedHour);
      assert.equal(await page.locator('#tagus-native-range').inputValue(), pausedHour);

      await setScenarioHour(page, 46);
      await page.getByRole('button', { name: 'Next scenario hour', exact: true }).click();
      assert.equal(await hour.inputValue(), '47');
      await setScenarioHour(page, 46);
      await play.click();
      await page.waitForFunction(() => document.querySelector('#tagus-scenario-hour').valueAsNumber === 47);
      await play.waitFor();
      await play.click();
      await page.waitForFunction(() => document.querySelector('#tagus-scenario-hour').valueAsNumber < 47);
      await page.locator('#bMon').click();
      await page.locator('#tagus-water-site').waitFor();
      const switchHour = await hour.inputValue();
      await page.waitForTimeout(1000);
      assert.equal(await hour.inputValue(), switchHour);
      await page.locator('#bOp').click();
      await play.waitFor();

      // Replay a known threshold crossing in the synthetic preset. Belver
      // receives an inflow change before its own outflow changes.
      const belver = summary.locator('[data-release-asset="belver"]');
      const almourol = summary.locator('[data-release-asset="almourol"]');
      assert.match(await belver.textContent(), /First change h14[–-]15.*Inflow/);
      assert.match(await almourol.textContent(), /First change h21[–-]22.*River discharge/);
      await setScenarioHour(page, 14);
      assert.equal(await belver.getAttribute('data-impact'), 'onset');
      assert.match(await belver.textContent(), /Baseline 160 m³\/s · change 0 m³\/s/);
      const almourolReach = page.locator('.tagus-flow-overlay [data-to="almourol"]');
      const pin = page.getByRole('button', { name: 'Select Almourol on map' });
      await setScenarioHour(page, 20);
      assert.notEqual(await almourol.getAttribute('data-impact'), 'onset');
      assert.notEqual(await pin.getAttribute('data-impact'), 'onset');
      assert.equal(await almourolReach.getAttribute('data-flow-change'), null);
      const before = Number(await almourolReach.getAttribute('data-flow-delta'));
      assert.ok(before > 0 && before < 0.1);

      await setScenarioHour(page, 21);
      assert.equal(await almourol.getAttribute('data-impact'), 'onset');
      assert.equal(await almourolReach.getAttribute('data-flow-change'), 'increase');
      const onset = Number(await almourolReach.getAttribute('data-flow-delta'));
      assert.ok(onset > 0.27 && onset < 0.28);
      assert.match(await summary.textContent(), /0\.1\s*m³\/s/);

      assert.equal(await pin.getAttribute('data-impact'), 'onset');
      const onsetMarker = pin.locator('.tagus-pin-onset');
      await onsetMarker.waitFor();
      assert.match(await onsetMarker.textContent(), /Flow changed/);
      await pin.click();
      const popup = page.getByRole('dialog', { name: /Almourol/ });
      await popup.waitFor();
      const comparison = await popup.textContent();
      assert.match(comparison, /Synthetic.*21[–-]22/is);
      assert.match(comparison, /Baseline.*220/is);
      assert.match(comparison, /Alternative.*220\.2/is);
      assert.match(comparison, /First modelled change.*21/is);
      const arrow = almourolReach.locator('.tagus-flow-arrow');
      await arrow.waitFor();
      await page.getByRole('button', { name: 'Play scenario on map' }).click();
      await page.waitForFunction(() => document.querySelector('#tagus-scenario-hour').valueAsNumber > 21);
      await page.getByRole('button', { name: 'Pause scenario on map' }).click();
      const popupHour = Number(await hour.inputValue());
      assert.match(await popup.textContent(), new RegExp(`Hour ${popupHour}–${popupHour + 1}`));
      await popup.locator('[data-site-popup-close]').press('Escape');
      await popup.waitFor({ state: 'hidden' });
      assert.equal(await pin.evaluate(button => document.activeElement === button), true);

      assert.equal(await almourolReach.locator('.tagus-flow-tracer').count(), 0);
      const direction = await arrow.evaluate(marker => {
        const path = marker.closest('[data-to]').querySelector('.tagus-flow-line');
        const matrix = marker.getCTM();
        const length = path.getTotalLength();
        let nearest = { distance: Infinity, offset: 0 };
        for (let offset = 0; offset <= length; offset++) {
          const point = path.getPointAtLength(offset);
          const distance = Math.hypot(point.x - matrix.e, point.y - matrix.f);
          if (distance < nearest.distance) nearest = { distance, offset };
        }
        const start = path.getPointAtLength(Math.max(0, nearest.offset - 2));
        const end = path.getPointAtLength(Math.min(length, nearest.offset + 2));
        const alignment = ((end.x - start.x) * matrix.a + (end.y - start.y) * matrix.b) /
          Math.hypot(end.x - start.x, end.y - start.y);
        return { distance: nearest.distance, alignment, fraction: nearest.offset / length };
      });
      assert.ok(direction.distance < 2 && direction.alignment > 0.8 && Math.abs(direction.fraction - .5) < .04,
        'the stationary arrow should mark the middle of the reach and point downstream');
      assert.equal(await hour.inputValue(), String(popupHour));

      await page.locator('[data-simulation="event-action"]').click();
      await page.locator('[data-event-preset="simultaneous"]').click();
      await page.locator('[data-simulation-detail="detailed"]').click();
      assert.equal(await page.locator('#tagus-cedillo-delta').inputValue(), '-100');
      assert.equal(await page.locator('#tagus-fratel-start').inputValue(), '14');
      await page.locator('[data-simulation-detail="basic"]').click();
      await page.locator('#tagus-run').click();
      await page.locator('button[data-scenario-hour="25"]').click();
      assert.match(await page.locator('#tagus-scenario-out').textContent(), /6 Feb, 01:00[–-]02:00 UTC/);
      const eventResults = page.locator('#tagus-results');
      await eventResults.getByRole('region', { name: 'Hypothetical flow change' }).waitFor();
      assert.match(await eventResults.textContent(), /[−-]27\.23 m³\/s/);
      const archive = eventResults.getByRole('region', { name: 'Separate archive observations' });
      const reading = archive.locator('#tagus-action-reading');
      assert.match(await reading.textContent(), /8,104\.62 m³\/s/);
      await reading.getByRole('link', { name: /CoLAB \+ATLANTIC ERDDAP/ }).waitFor();
      assert.match(await page.locator('#tagus-action-satellite').textContent(), /No Sentinel[-‑]1 .*footprint/i);

      await page.locator('[data-simulation="training"]').click();
      assert.equal(await hour.inputValue(), String(popupHour));
      await waitForText(page, '#tagus-results', '305.09');
      await page.locator('#tagus-result-metric').waitFor({ state: 'hidden' });
      await page.locator('#tagus-scenario-chart').waitFor();
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });

  await t.test('Sentinel-1 scenes load after case selection and stay separate from replay availability', async () => {
    const context = await createContext(browser, { viewport: { width: 1440, height: 900 } });
    const storyRequests = [];
    context.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (path.includes('/data/tagus/story/')) storyRequests.push(path);
    });
    try {
      const { page, pageErrors } = await open(context, '');
      await page.waitForFunction(() => window.__damReady === 1);
      assert.deepEqual(storyRequests, []);
      await page.evaluate(() => {
        const map = window.tagusMap;
        const original = map.showFrame;
        window.storyMapFrames = [];
        map.showFrame = function (frame) {
          window.storyMapFrames.push(frame ? { id: frame.id, canvas: frame.canvas instanceof HTMLCanvasElement } : null);
          return original.call(this, frame);
        };
      });
      await enterTagus(page);
      await waitForText(page, '#tagus-water-changes', '+183.71');
      await page.waitForFunction(() => window.storyMapFrames.at(-1)?.id === 'tagus-water-study-downstream' &&
        window.storyMapFrames.at(-1).canvas);
      assert.equal(storyRequests.filter(path => path.endsWith('/manifest.json')).length, 1);
      const initialRasters = storyRequests.filter(path => path.endsWith('.png'));
      assert.equal(initialRasters.length, 3, 'loads the selected pair and its mask');
      assert.ok(initialRasters.every(path => path.includes('/downstream/')));

      await openFloodReplay(page);
      const requestCount = storyRequests.length;
      const known = page.getByRole('button', { name: 'Known at the time', exact: true });
      await known.click();
      await page.locator('#tagus-checkpoint').selectOption('2026-02-05T14:00:00Z');
      assert.equal(storyRequests.length, requestCount);
      assert.ok(await page.locator('#tagus-water-site').isHidden());
      assert.notEqual(await page.evaluate(() => window.storyMapFrames.at(-1)?.id), 'tagus-water-study-downstream');

      await page.locator('.tagus-evidence-nav [data-evidence="story"]').click();
      const story = page.locator('#tagus-evidence-story');
      const figure = story.locator('#tagus-story-figure');
      const date = story.locator('#tagus-story-date');
      const reference = story.locator('#tagus-story-reference');
      const caption = story.locator('#tagus-story-pair-label');
      const readings = story.locator('#tagus-story-readings');
      await figure.waitFor();
      assert.ok(await page.locator('#tagus-replay-clock').isHidden());
      const detailedRasters = new Set(storyRequests.slice(requestCount).filter(path => path.endsWith('.png')));
      assert.ok([...detailedRasters].every(path => initialRasters.includes(path)));
      assert.equal(await story.locator('#tagus-story-table tbody tr').count(), 38);
      assert.match(await caption.textContent(), /Before.*15 Jan 2026.*After.*8 Feb 2026.*dates only/);
      assert.match(await readings.textContent(), /Newly detected water181\.6 km²/);
      await page.waitForFunction(() => window.storyMapFrames.at(-1)?.id === 'story-downstream' &&
        window.storyMapFrames.at(-1).canvas);

      await story.getByText('Thresholds and export', { exact: true }).click();
      const threshold = story.locator('#tagus-story-threshold');
      assert.equal(await threshold.inputValue(), '-17');
      await threshold.press('ArrowRight');
      await waitForText(page, '#tagus-story-threshold-value', '-16.5 dB');
      await page.waitForFunction(() => !document.querySelector('#tagus-story-readings').textContent.includes('181.6 km²'));
      await story.getByRole('button', { name: 'Restore saved' }).click();
      await waitForText(page, '#tagus-story-readings', '181.6 km²');
      assert.equal(await threshold.inputValue(), '-17');

      const footerRange = page.locator('#tagus-native-range');
      assert.equal(await footerRange.inputValue(), await date.inputValue());
      await footerRange.press('Home');
      await waitForText(page, '#tagus-story-pair-label', '16 Nov 2025');
      assert.equal(await date.inputValue(), '0');
      assert.ok(await reference.isDisabled());
      assert.ok(await story.getByRole('button', { name: 'Before', exact: true }).isDisabled());
      await story.locator('#tagus-story-area').selectOption('0');
      await waitForText(page, '#tagus-story-pair-label', '17 Nov 2025');
      assert.ok(await reference.isDisabled());
      assert.doesNotMatch(await caption.textContent(), /Before/);
      await page.waitForFunction(() => window.storyMapFrames.at(-1)?.id === 'story-reservoir');

      await page.locator('[data-evidence="satellite"]').click();
      await figure.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => window.storyMapFrames.at(-1) === null);
      assert.equal(await known.getAttribute('aria-pressed'), 'true');
      assert.match(await page.locator('#tagus-clock-out').textContent(), /5 Feb.*14:00:00 UTC/);
      assert.match(await page.locator('#tagus-imagery').textContent(), /No image.*verified public availability/);
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });

  await t.test('Tagus town detail opens 3D buildings and retains the case overview', async () => {
    const context = await createContext(browser, { viewport: { width: 1440, height: 900 } });
    const buildingResponses = new Set();
    context.on('response', response => {
      if (response.ok()) buildingResponses.add(new URL(response.url()).pathname.slice(1));
    });
    try {
      const { page, pageErrors } = await openTagus(context);
      await openFloodReplay(page);
      const placePicker = page.locator('#tagus-local-place');
      const focus = page.locator('#tagus-local-focus');
      const status = page.locator('#tagus-local-status');
      await page.waitForFunction(() => document.querySelector('#tagus-local-focus')?.disabled === false);
      assert.equal(await page.locator('#b3d').getAttribute('aria-pressed'), 'true');

      const places = await page.evaluate(async () => {
        const response = await fetch('data/tagus/detail/manifest.json');
        return (await response.json()).settlements;
      });
      assert.deepEqual(await placePicker.locator('option').evaluateAll(options => options.map(option => option.value)),
        places.map(place => place.id));
      assert.equal(await placePicker.inputValue(), 'abrantes');

      const waitForTown = async id => {
        const town = places.find(place => place.id === id);
        assert.ok(town);
        const buildingCount = town.buildingCount.toLocaleString('en-GB');
        await waitForText(page, '#tagus-local-status', `${town.name} · ${buildingCount} mapped buildings`);
        assert.match(await status.textContent(), /estimated heights/);
        assert.ok(buildingResponses.has(town.buildingPath));
        await page.waitForFunction(center => {
          const [x, y, z] = window.tagusMap.project(...center);
          const stage = document.querySelector('#stage');
          return z >= -1 && z <= 1 && x > stage.clientWidth / 4 && x < stage.clientWidth * .75 &&
            y > stage.clientHeight / 4 && y < stage.clientHeight * .75;
        }, town.center);
        if (!useWebGL) {
          await page.waitForFunction(({ name, count }) => {
            const mesh = window.__tagusTestScene?.getObjectByName(`Tagus buildings · ${name}`);
            return mesh?.visible && mesh.geometry.getAttribute('position').count > count * 12;
          }, { name: town.name, count: town.buildingCount });
        }
      };

      await focus.click();
      await waitForTown('abrantes');
      await page.locator('#lmT').click();
      const buildings = page.locator('#lay [data-l="buildings"]');
      assert.ok(await buildings.isChecked());
      await buildings.uncheck();
      assert.equal(await buildings.isChecked(), false);
      if (!useWebGL) await page.waitForFunction(() =>
        window.__tagusTestScene?.getObjectByName('Tagus buildings · Abrantes')?.visible === false);
      await buildings.check();
      await page.locator('#lmT').click();

      await placePicker.selectOption('santarem');
      await waitForTown('santarem');
      assert.equal(await page.locator('#b3d').getAttribute('aria-pressed'), 'true');

      const legend = page.getByRole('region', { name: 'Tagus map legend' });
      await legend.getByRole('button', { name: 'Fit case', exact: true }).click();
      await page.waitForFunction(() =>
        document.querySelectorAll('#tagus-pins button[data-asset]:not([hidden])').length === 6);
      await page.getByRole('button', { name: 'Close Tagus view' }).click();
      await page.locator('#tagus').waitFor({ state: 'hidden' });
      if (!useWebGL) await page.waitForFunction(() =>
        window.__tagusTestScene?.getObjectByName('Tagus buildings · Abrantes')?.visible === false &&
        window.__tagusTestScene?.getObjectByName('Tagus buildings · Santarém')?.visible === false);
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });

  await t.test('mobile controls fit and run the same case', async () => {
    const context = await createContext(browser, {
      viewport: { width: 320, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    try {
      const { page, pageErrors } = await openTagus(context);
      await page.locator('#tagus-native-timeline').waitFor();
      assert.ok(await page.evaluate(() => {
        const at = selector => document.querySelector(selector).getBoundingClientRect();
        const toolbar = at('.bar');
        const map = at('#stage');
        const timeline = at('#tl');
        const caseBoard = at('#colR');
        const sourceBoard = at('#colL');
        return map.width === innerWidth && map.top >= toolbar.bottom && timeline.top >= map.bottom &&
          caseBoard.top >= timeline.bottom && sourceBoard.top >= caseBoard.bottom;
      }), 'the supplied mobile shell orders the toolbar, full-width map, timeline and case panels');
      await openFloodReplay(page);
      for (const [view, region] of [
        ['station', '#tagus-observations'], ['flows', '#tagus-flow-readings'],
        ['satellite', '#tagus-imagery'], ['story', '#tagus-story-figure'], ['events', '#tagus-events'],
      ]) {
        await page.locator('.tagus-evidence-nav [data-evidence="' + view + '"]').click();
        await page.locator(region).waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), view);
      }
      await page.locator('#bOp').click();
      await page.locator('#tagus-simulate').waitFor();
      assert.equal(new URL(page.url()).hash, '#tagus');
      await page.locator('[data-action="preset"]').click();
      await page.locator('#tagus-run').click();
      await waitForText(page, '#tagus-results', '305.09');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.equal(await page.locator('#tagus-chain [data-asset]:visible').count(), 6);
      const summary = page.locator('#tagus-release-summary');
      const legend = page.getByRole('region', { name: 'Tagus map legend' });
      const mapPlay = legend.getByRole('button', { name: 'Play scenario on map', exact: true });
      const mapPause = legend.getByRole('button', { name: 'Pause scenario on map', exact: true });
      await summary.getByRole('button', { name: 'View map' }).tap();
      await page.waitForFunction(() =>
        scrollY === 0 && document.activeElement?.closest('.tagus-flow-legend') &&
        document.activeElement.getAttribute('aria-label') === 'Play scenario on map');
      assert.equal(await summary.locator('#tagus-scenario-hour').inputValue(), '9');
      await mapPlay.tap();
      await page.waitForFunction(() => document.querySelector('#tagus-scenario-hour').valueAsNumber > 9);
      await mapPause.tap();
      await summary.getByRole('button', { name: 'Play scenario', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Select Almourol on map' }).tap();
      const popup = page.getByRole('dialog', { name: /Almourol/ });
      await popup.waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await popup.locator('[data-site-popup-close]').tap();
      await popup.waitFor({ state: 'hidden' });
      assert.deepEqual(pageErrors, []);
    } finally {
      await context.close();
    }
  });

  await t.test('legacy routes and operator mode restoration', async () => {
    // Keep the four legacy checks independent of software GPU performance.
    if (useWebGL) await browser.close();
    const legacyBrowser = useWebGL ? await playwright.chromium.launch(launchOptions) : browser;
    if (useWebGL) t.after(() => legacyBrowser.close());
    const context = await createContext(legacyBrowser, { viewport: { width: 1100, height: 740 }, renderWebGL: false });
    try {
      for (const route of ['', '#tagus', '#op', '#kak', '#ruse', '#2d']) {
        const { page, pageErrors } = await open(context, route);
        try {
          await page.waitForFunction(() => !!window.dam);
          assert.ok(await page.locator('#tagus').isHidden());
          assert.ok(await page.locator('#tagus-water-site').isHidden());
          if (route === '') {
            await page.waitForFunction(() => window.__damReady === 1);
            // The former idle timer narrowed the map 2.2 seconds after startup.
            await page.waitForTimeout(2400);
            const tagus = page.locator('#bTagus');
            assert.equal(await tagus.getAttribute('aria-pressed'), 'false');
            assert.equal(await page.locator('#bMon').getAttribute('aria-pressed'), 'true');
            assert.ok(await page.locator('#det').isHidden());
            const cities = [[-9.14, 38.72], [18.07, 59.33], [26.10, 44.43]];
            const europe = await page.evaluate(locations => {
              const stage = document.querySelector('#stage');
              return {
                width: stage.clientWidth,
                height: stage.clientHeight,
                points: locations.map(city => window.tagusMap.project(...city)),
              };
            }, cities);
            for (const [x, y] of europe.points) {
              assert.ok(x > 0 && x < europe.width && y > 0 && y < europe.height,
                'Lisbon, Stockholm and Bucharest fit the home view');
            }

            await enterTagus(page);
            assert.equal(new URL(page.url()).hash, '#tagus');

            await page.locator('#tagus-water-site').getByRole('button', { name: 'Close site' }).click();
            await page.locator('#tagus-water-site').waitFor({ state: 'hidden' });
            assert.ok(await page.locator('#tagus-native-timeline').isHidden());
            assert.ok(await page.locator('#europe-timeline').isVisible());
            assert.equal(new URL(page.url()).hash, '');
            await page.waitForFunction(({ locations, points }) => locations.every((city, index) => {
              const [x, y] = window.tagusMap.project(...city);
              return Math.hypot(x - points[index][0], y - points[index][1]) < 2;
            }), { locations: cities, points: europe.points });
          } else if (route === '#tagus') {
            await page.waitForFunction(() => location.hash === '');
            await waitForText(page, '#sum', 'All Europe');
            const tagus = page.locator('#bTagus');
            assert.equal(await tagus.getAttribute('aria-pressed'), 'false');
            await page.locator('#q').fill('Tagus');
            await page.getByRole('button', { name: /Tagus–Tejo/ }).click();
            assert.ok(await page.locator('#tagus-water-site').isHidden());
            await tagus.waitFor();
            await tagus.press('Enter');
            await page.locator('#tagus-water-site').waitFor();
            await page.reload({ waitUntil: 'domcontentloaded' });
            await page.waitForFunction(() => location.hash === '');
            await waitForText(page, '#sum', 'All Europe');
            assert.ok(await page.locator('#tagus').isHidden());
          } else if (route === '#op') {
            await page.locator('#op').waitFor();
            const flow = page.locator('#op .dam-flow');
            await flow.waitFor();
            const directions = (await flow.locator('dt').allTextContents()).join(' ');
            assert.match(directions, /Upstream dams/);
            assert.match(directions, /Selected dam/);
            assert.match(directions, /Downstream dams/);
            const picker = page.locator('#opPick');
            const dam = 'Studen Kladenets';
            const damChoice = picker.locator('option').filter({ hasText: dam });
            const damValue = await damChoice.getAttribute('value');
            assert.ok(damValue);
            await picker.selectOption(damValue);
            await waitForText(page, '#op .dam-flow .selected', dam);
            await page.locator('#bMon').click();
            await waitForText(page, '#det', dam);
            await page.locator('#bOp').click();
            assert.equal(await picker.inputValue(), damValue);
            await enterTagus(page);
            assert.equal(await page.locator('#bOp').getAttribute('aria-pressed'), 'false');
            await page.locator('#tagus-water-site').getByRole('button', { name: 'Close site' }).click();
            await page.locator('#tagus-water-site').waitFor({ state: 'hidden' });
            assert.equal(await page.locator('#bOp').getAttribute('aria-pressed'), 'true');
            assert.ok(await page.locator('#op').isVisible());
            assert.equal(await picker.inputValue(), damValue);
          } else if (route === '#kak') {
            await waitForText(page, '#site', 'Kakhovka');
          } else if (route === '#ruse') {
            await waitForText(page, '#site', 'Ruse');
            await page.locator('#sc circle[data-i="2"]').click();
            const caseSummary = page.locator('#site p').first();
            const reading = await caseSummary.textContent();
            assert.match(reading, /\b2026-\d\d-\d\d:.*km²/);
            await page.locator('#bOp').click();
            assert.equal(await page.locator('#bOp').getAttribute('aria-pressed'), 'true');
            assert.ok(await page.locator('#site').isVisible());
            assert.equal(await caseSummary.textContent(), reading);
            await page.locator('#bMon').click();
            assert.ok(await page.locator('#site').isVisible());
            assert.equal(await caseSummary.textContent(), reading);
          } else {
            await page.waitForFunction(() =>
              document.querySelector('#b2d')?.getAttribute('aria-pressed') === 'true');
            await enterTagus(page);
            await page.waitForFunction(() => document.querySelector('#b3d')?.getAttribute('aria-pressed') === 'true');
            await page.locator('#tagus-water-site').getByRole('button', { name: 'Close site' }).click();
            await page.locator('#tagus-water-site').waitFor({ state: 'hidden' });
            assert.equal(await page.locator('#b2d').getAttribute('aria-pressed'), 'true');
          }
          assert.deepEqual(pageErrors, [], route);
        } finally {
          await page.close();
        }
      }
    } finally {
      await context.close();
    }
  });
});
