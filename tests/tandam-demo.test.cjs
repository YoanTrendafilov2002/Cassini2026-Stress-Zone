const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const baseUrl = process.env.TAGUS_BROWSER_URL;
const playwrightModule = process.env.TAGUS_PLAYWRIGHT_MODULE || 'playwright';
let playwright;
let skip = !baseUrl && 'Set TAGUS_BROWSER_URL to the running local site.';
if (baseUrl) {
  try {
    playwright = require(playwrightModule);
  } catch (error) {
    if (playwrightModule !== 'playwright' || error.code !== 'MODULE_NOT_FOUND') throw error;
    skip = 'Install Playwright or set TAGUS_PLAYWRIGHT_MODULE.';
  }
}

const rendererStub = `
THREE.WebGLRenderer = class {
  constructor() {
    this.domElement = document.createElement('canvas');
    this.capabilities = { maxTextureSize: 4096, getMaxAnisotropy: () => 1 };
    this.pixelRatio = 1;
  }
  setPixelRatio(value) { this.pixelRatio = value; }
  getPixelRatio() { return this.pixelRatio; }
  setClearColor() {}
  setSize(width, height) { this.domElement.width = width; this.domElement.height = height; }
  render(scene, camera) { scene.updateMatrixWorld(); camera.updateMatrixWorld(); }
};
`;

async function assertText(page, selector, expected) {
  await page.waitForFunction(({ selector, expected }) =>
    document.querySelector(selector)?.textContent.includes(expected), { selector, expected });
}

test('Europe overview, pass comparison and local downstream warning demo', { skip, timeout: 90000 }, async t => {
  const browser = await playwright.chromium.launch({
    headless: true,
    executablePath: process.env.TAGUS_CHROMIUM_EXECUTABLE || undefined,
  });
  t.after(() => browser.close());
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
  const origin = new URL(baseUrl).origin;
  const externalRequests = [];
  const source = readFileSync(join(__dirname, '..', 'site/vendor/three.min.js'), 'utf8');
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) {
      externalRequests.push(`${request.method()} ${url.origin}`);
      await route.abort();
    } else if (url.pathname.endsWith('/vendor/three.min.js')) {
      await route.fulfill({ contentType: 'application/javascript', body: source + rendererStub });
    } else {
      await route.continue();
    }
  });

  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.dam);
  await assertText(page, '#sum', 'All Europe');
  assert.equal(await page.locator('#tagus').isHidden(), true);
  assert.equal(await page.locator('#ruse-release').isHidden(), true);
  assert.match(await page.locator('#tlread').innerText(), /Sentinel-2 optical.*Sentinel-1 SAR/);
  assert.match(await page.locator('#rep').innerText(), /simulated/i);

  const timeline = page.locator('#tl');
  await timeline.getByRole('button', { name: '7 days', exact: true }).click();
  assert.match(await page.locator('#tlread').innerText(), /[2-9] images/);
  await timeline.getByRole('button', { name: 'Latest', exact: true }).click();

  await page.locator('#rep').getByRole('button', { name: /Kardzhali.*Reservoir level drop/i }).click();
  await assertText(page, '#det', 'Kardzhali');
  assert.match(await page.locator('#det').innerText(), /Kardzhali.*Arda/s);
  const kardzhaliAlert = page.locator('#al .w').filter({ hasText: /^Kardzhali/ });
  await kardzhaliAlert.getByRole('button', { name: 'Operator view', exact: true }).click();
  const operator = page.locator('#op');
  await assertText(page, '#op .dam-flow .selected', 'Kardzhali');
  assert.match(await operator.innerText(), /Storage \(simulated\)/i);
  assert.match(await operator.locator('.dam-flow').innerText(), /Downstream dams.*Studen Kladenets.*Ivaylovgrad/s);
  assert.match(await operator.locator('.towns').innerText(), /Kardzhali.*4 km.*1 h/s);

  const ironGateOption = page.locator('#opPick option').filter({ hasText: /^Iron Gate I\s*·/ });
  await page.locator('#opPick').selectOption(await ironGateOption.getAttribute('value'));
  await assertText(page, '#op .dam-flow .selected', 'Iron Gate I');
  const towns = operator.locator('.towns');
  assert.match(await towns.innerText(), /Kladovo.*6 km.*~2 h/s);
  assert.match(await operator.innerText(), /4 km\/h.*rough guide/);
  assert.match(await operator.innerText(), /Demo: nothing leaves this page/);
  await operator.getByRole('button', { name: 'None', exact: true }).click();
  assert.equal(await towns.getByRole('checkbox', { checked: true }).count(), 0);
  assert.equal(await operator.getByRole('button', { name: 'Notify 0 towns', exact: true }).isDisabled(), true);
  const kladovo = towns.locator('label').filter({ hasText: 'Kladovo' });
  await kladovo.getByRole('checkbox').check();
  const countBeforeNotification = externalRequests.length;
  await operator.getByRole('button', { name: 'Notify 1 town', exact: true }).click();
  await assertText(page, '#op .sent', 'notified');
  assert.match(await operator.innerText(), /Sent.*Iron Gate I to 1 towns.*Kladovo/s);
  assert.equal(externalRequests.length, countBeforeNotification);

  // The Ruse fixture uses two archived masks in the same presentation shell.
  await page.locator('#bMon').click();
  const ruseCase = page.getByRole('button', { name: 'Ruse–Giurgiu Case Study', exact: true });
  await ruseCase.click();
  assert.equal(await ruseCase.getAttribute('aria-pressed'), 'true');
  const release = page.locator('#ruse-release');
  const sharedRoute = page.locator('#release-route-overlay');
  const releaseSlider = release.getByRole('slider', { name: /Extra release at Iron Gate II/ });
  await releaseSlider.waitFor();
  assert.equal(await release.locator('output').textContent(), '250 m³/s');
  const outputTrace = release.locator('.release-plot-flow');
  const before = await outputTrace.getAttribute('d');
  await releaseSlider.press('End');
  assert.equal(await release.locator('output').textContent(), '500 m³/s');
  assert.notEqual(await outputTrace.getAttribute('d'), before);
  assert.match(await release.getByRole('img').getAttribute('aria-label'), /368 km.*46 hours.*260 m³\/s/);
  await release.getByRole('button', { name: 'Show river reach' }).click();
  await sharedRoute.locator('[data-release-end="upstream"] b').waitFor();
  await sharedRoute.locator('[data-release-end="downstream"] b').waitFor();
  await release.getByRole('button', { name: 'Return to Ruse–Giurgiu' }).click();
  assert.ok(await sharedRoute.isHidden());
  await releaseSlider.press('Home');
  assert.equal(await release.locator('output').textContent(), '0 m³/s');
  assert.match(await release.getByRole('img').getAttribute('aria-label'), /extra release is zero/);
  const dates = page.locator('#site #sc circle[data-i]');
  await dates.nth(0).click();
  assert.match(await page.locator('#src').innerText(), /Sentinel-2 optical.*1 Apr 2026/s);
  assert.match(await page.locator('#sum').innerText(), /25\.12.*Water area/s);
  assert.equal(await page.locator('#sum .kpis b').count(), 1);
  await dates.nth(1).click({ modifiers: ['Shift'] });
  assert.match(await page.locator('#site').innerText(), /real Sentinel-2/i);
  assert.match(await page.locator('#site p').first().innerText(), /Comparing 2026-\d\d-\d\d with 2026-\d\d-\d\d:.*km²/);
  assert.deepEqual(await page.locator('#sum .kpis b').allTextContents(), ['25.12', '25.65', '+0.54']);
  assert.match(await page.locator('#sum').innerText(), /1 Apr to 19 Apr 2026/);
  await timeline.getByRole('button', { name: 'Latest', exact: true }).click();
  assert.match(await page.locator('#sum').innerText(), /No archived Ruse–Giurgiu Sentinel-2 scenes selected/);

  await page.getByRole('button', { name: 'Other cases', exact: true }).click();
  await page.getByRole('button', { name: 'Kakhovka Case Study', exact: true }).click();
  assert.ok(await release.isHidden());
  assert.match(await page.locator('#src').innerText(), /Sentinel-1 radar.*9 Jun 2023/s);
  assert.deepEqual(await page.locator('#sum .kpis b').allTextContents(), ['1560.6', '195.4', '309.6']);
  assert.match(await page.locator('#tlread').innerText(), /Europe timeline.*Kakhovka/);
  const nextDate = page.locator('#site').getByRole('button', { name: 'Next date' });
  await nextDate.click();
  await nextDate.click();
  assert.match(await page.locator('#src .pass').innerText(), /Reservoir scene.*13 Jun 2023.*Downstream scene.*14 Jun 2023/is);
  assert.match(await page.locator('#sum').innerText(), /13 Jun 2023 vs 1 Jun.*14 Jun 2023 vs 2 Jun/s);
  assert.deepEqual(await page.locator('#sum .kpis b').allTextContents(), ['1374.0', '397.0', '87.9']);
  await page.locator('#site').getByRole('button', { name: 'Close case' }).click();
  await assertText(page, '#sum', 'All Europe');
  assert.deepEqual(errors, []);
});
