import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';

/** Drop a save straight into storage, so a test can start anywhere on the ladder. */
async function seedSave(page: Page, fields: Record<string, unknown>): Promise<void> {
  await page.addInitScript((seed) => {
    localStorage.setItem(
      'idle-space-particle-game',
      JSON.stringify({ version: 1, lastSeen: Date.now(), ...seed }),
    );
  }, fields);
}

/** The readout is in words ("4.15 billion", "41,500"), so tests cannot just call `Number()` on it. */
const WORDS: Record<string, number> = {
  thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12, quadrillion: 1e15, quintillion: 1e18,
};

async function readMass(page: Page): Promise<number> {
  const text = (await page.locator('.mass').innerText()).trim();
  const match = /^(-?[\d.,]+)\s*([a-z]*)$/.exec(text);
  if (!match) throw new Error(`Could not parse mass readout: "${text}"`);
  const [, digits, word] = match;
  return Number(digits!.replace(/,/g, '')) * (word ? (WORDS[word] ?? Number.NaN) : 1);
}

/**
 * Summon the sheet, and turn to a page of it. Everything but the caption lives in the sheet,
 * so most tests start here.
 */
async function openSheet(page: Page, tab?: 'System' | 'Energy' | 'Sky' | 'Journal' | 'Settings'): Promise<void> {
  const summon = page.getByRole('button', { name: 'Open the sheet' });
  if ((await summon.count()) > 0) await summon.click();
  await expect(page.getByTestId('sheet')).toBeVisible();
  if (tab) await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: tab }).click();
}

/**
 * Just enough PNG to read pixels back: 8-bit, non-interlaced, RGB or RGBA, which is what a
 * screenshot is. So this only has to inflate the image data and undo the scanline filters.
 */
function decodePng(png: Buffer): { width: number; height: number; channels: number; pixels: Buffer } {
  let width = 0;
  let height = 0;
  let channels = 4;
  const idat: Buffer[] = [];

  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    const type = png.toString('ascii', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8) throw new Error(`expected 8 bits per channel, got ${body[8]}`);
      if (body[9] === 2) channels = 3;
      else if (body[9] === 6) channels = 4;
      else throw new Error(`expected RGB or RGBA, got colour type ${body[9]}`);
    } else if (type === 'IDAT') {
      idat.push(body);
    }
    at += length + 12;
  }

  const raw = inflateSync(Buffer.concat(idat));
  const pixels = Buffer.alloc(width * height * channels);
  const stride = width * channels;

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] as number;
    const line = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? (pixels[y * stride + x - channels] as number) : 0;
      const b = y > 0 ? (pixels[(y - 1) * stride + x] as number) : 0;
      const c = x >= channels && y > 0 ? (pixels[(y - 1) * stride + x - channels] as number) : 0;
      const value = line[x] as number;
      let out: number;
      switch (filter) {
        case 0: out = value; break;
        case 1: out = value + a; break;
        case 2: out = value + b; break;
        case 3: out = value + ((a + b) >> 1); break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          out = value + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error(`unknown PNG filter ${filter}`);
      }
      pixels[y * stride + x] = out & 0xff;
    }
  }

  return { width, height, channels, pixels };
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the middle of the field looked like at one instant, read from inside the page. */
interface LightSample {
  /** `performance.now()` in the page. */
  t: number;
  moment: string;
  phase: string;
  /** Mean perceived brightness, 0..255, of the middle 480 by 300 CSS pixels. */
  lum: number;
  /** Mean red minus blue of the middle 140 by 140: how molten the body looks. */
  warm: number;
}

/**
 * Record the middle of the field from inside the page, several times a second.
 *
 * Screenshots are the obvious way to look, and the wrong one for anything timed: on a
 * software renderer under load a single one can take longer than the moment being measured,
 * and First Light's dark lasts four seconds. Reading the frame back from inside the page takes
 * milliseconds and is stamped with the instant it saw.
 *
 * Read straight from WebGL, which needs the drawing buffer kept after each frame, so only the
 * tests that time a moment ask for it. Not by drawing the canvas into a 2D one: on the
 * headless shell that hands back a cached frame unless something else forces a new one.
 * What `readPixels` returns is premultiplied, which is the field as the screen shows it over
 * the page's black.
 */
async function recordLight(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, attributes?: unknown) {
      const keep = type === 'webgl' || type === 'webgl2' ? { ...(attributes as object), preserveDrawingBuffer: true } : attributes;
      return (getContext as (this: HTMLCanvasElement, t: string, a?: unknown) => RenderingContext | null).call(this, type, keep);
    } as typeof getContext;

    const samples: LightSample[] = [];
    (window as unknown as { __light: LightSample[] }).__light = samples;
    let last = 0;
    let pixels = new Uint8Array(0);
    const look = (now: number): void => {
      requestAnimationFrame(look);
      if (now - last < 90) return;
      last = now;
      const canvas = document.querySelector<HTMLCanvasElement>('.field canvas');
      if (!canvas || canvas.width === 0 || canvas.clientWidth === 0) return;
      const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGL2RenderingContext | null;
      if (!gl) return;
      const scale = canvas.width / canvas.clientWidth;
      // The middle 480 by 300 CSS pixels, read in one go; the warmth is taken over the
      // middle 140 by 140 of it.
      const w = Math.round(480 * scale);
      const h = Math.round(300 * scale);
      const x0 = Math.round(canvas.width / 2 - w / 2);
      const y0 = Math.round(canvas.height / 2 - h / 2);
      if (pixels.length !== w * h * 4) pixels = new Uint8Array(w * h * 4);
      const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.bindFramebuffer(gl.FRAMEBUFFER, bound);

      const inner = Math.round(70 * scale);
      let lum = 0;
      let warm = 0;
      let warmCount = 0;
      for (let y = 0; y < h; y++) {
        const inY = Math.abs(y - h / 2) < inner;
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const r = pixels[i] as number;
          const b = pixels[i + 2] as number;
          lum += 0.2126 * r + 0.7152 * (pixels[i + 1] as number) + 0.0722 * b;
          if (inY && Math.abs(x - w / 2) < inner) {
            warm += r - b;
            warmCount += 1;
          }
        }
      }
      const app = document.querySelector('main.app');
      samples.push({
        t: now,
        moment: app?.getAttribute('data-moment') ?? '',
        phase: app?.getAttribute('data-phase') ?? '',
        lum: lum / (w * h),
        warm: warm / Math.max(1, warmCount),
      });
    };
    requestAnimationFrame(look);
  });
}

async function readLight(page: Page): Promise<LightSample[]> {
  return page.evaluate(() => (window as unknown as { __light: LightSample[] }).__light.slice());
}

/** The mean of some samples' values, or NaN when there are none. */
function meanOf(samples: LightSample[], value: (s: LightSample) => number): number {
  return samples.reduce((sum, s) => sum + value(s), 0) / samples.length;
}

/** Mean and spread of perceived brightness across a screen patch, both 0..255. */
async function luminance(page: Page, clip: Box): Promise<{ mean: number; spread: number }> {
  const shot = decodePng(await page.screenshot({ clip, scale: 'css' }));
  const pixels = shot.width * shot.height;
  const values: number[] = [];
  let total = 0;
  for (let i = 0; i < pixels; i++) {
    const at = i * shot.channels;
    const l =
      0.2126 * (shot.pixels[at] as number) +
      0.7152 * (shot.pixels[at + 1] as number) +
      0.0722 * (shot.pixels[at + 2] as number);
    values.push(l);
    total += l;
  }
  const mean = total / pixels;
  let variance = 0;
  for (const l of values) variance += (l - mean) * (l - mean);
  return { mean, spread: Math.sqrt(variance / pixels) };
}

test.describe('the game runs', () => {
  // Playwright gives each test a fresh context, so localStorage starts empty on its own.
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
  });

  test('starts the particle field', async ({ page }) => {
    const canvas = page.locator('canvas');
    await expect(canvas).toBeVisible();
    // A zero-sized canvas means Pixi started and then failed to lay out.
    const size = await canvas.evaluate((el: HTMLCanvasElement) => ({ w: el.width, h: el.height }));
    expect(size.w).toBeGreaterThan(0);
    expect(size.h).toBeGreaterThan(0);
  });

  test('accrues mass on its own', async ({ page }) => {
    const first = await readMass(page);
    await page.waitForTimeout(3000);
    expect(await readMass(page)).toBeGreaterThan(first);
  });

  test('has nothing on screen that pays you for pressing it on a timer', async ({ page }) => {
    await expect(page.locator('.pulse')).toHaveCount(0);
    await expect(page.getByText('Gravity Pulse')).toHaveCount(0);
    await expect(page.getByText('Recharging')).toHaveCount(0);
  });

  test('offers the first current in the caption, and it flows once begun', async ({ page }) => {
    // The one thing a first run asks: begin each current once. The caption offers it only
    // when it can actually be done, so it is an invitation and never a nag.
    const begin = page.getByTestId('begin');
    await expect(begin).toBeVisible({ timeout: 45_000 });
    await expect(begin).toContainText('Gravity Well');
    await begin.click();

    await openSheet(page, 'System');
    const row = page.getByTestId('current-row').filter({ hasText: 'Gravity Well' });
    await expect(row).toHaveAttribute('data-state', /flowing|settled/);
    await expect(row.locator('.level')).not.toHaveText('Lv 0');
  });

  test('keeps progress across a reload', async ({ page }) => {
    const begin = page.getByTestId('begin');
    await expect(begin).toBeVisible({ timeout: 45_000 });
    await begin.click();
    await openSheet(page, 'System');
    const level = page.getByTestId('current-row').first().locator('.level');
    await expect(level).not.toHaveText('Lv 0');

    // The save is written on `pagehide`, which a reload fires — no need to wait out the
    // 10s autosave interval.
    await page.waitForTimeout(1500);
    await page.reload();

    await openSheet(page, 'System');
    await expect(page.getByTestId('current-row').first().locator('.level')).not.toHaveText('Lv 0');
    expect(await readMass(page)).toBeGreaterThan(0);
  });

  test('round trips a save through the export string', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openSheet(page, 'Settings');

    await page.getByRole('button', { name: 'Export save' }).click();
    const saveString = await page.locator('textarea').inputValue();
    expect(saveString).toMatch(/^ISPG1\|/);

    await page.getByRole('button', { name: 'Import' }).click();
    await expect(page.locator('.message')).toContainText('Save imported');
  });

  test('credits an absence and reports it', async ({ page }) => {
    // Get a save on disk first: the reload's `pagehide` writes one.
    await page.waitForTimeout(1500);
    await page.reload();

    const massBefore = await readMass(page);

    // Wind the save's clock back an hour. Faking elapsed time is the only way to test this,
    // and it is worth the coupling to the storage key — offline progress is the feature most
    // likely to break silently.
    //
    // It has to run as an init script, not an evaluate: navigating away fires `pagehide`,
    // the running game saves, and a rewind written beforehand would be overwritten by it.
    // An init script runs in the new document, after that save and before the app boots.
    await page.addInitScript(() => {
      const KEY = 'idle-space-particle-game';
      const raw = localStorage.getItem(KEY);
      if (!raw) return;
      const blob = JSON.parse(raw);
      blob.lastSeen = Date.now() - 3600_000;
      localStorage.setItem(KEY, JSON.stringify(blob));
    });

    await page.reload();

    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('While you were away');
    await expect(dialog).toContainText('1:00:00');

    await dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(dialog).toBeHidden();

    // An hour at ~1 mass/s should dwarf whatever the first few seconds earned.
    expect(await readMass(page)).toBeGreaterThan(massBefore + 3000);
  });

  test('shows where you are on the ladder, and what lies past it', async ({ page }) => {
    await seedSave(page, { mass: '1e9', totalMassEver: '1e9' });
    await page.reload();

    await expect(page.locator('.stage-name')).toHaveText('Planet');
    // The caption says what comes next in words; the sheet has the numbers.
    await expect(page.getByTestId('caption').locator('.next')).toContainText('Gas Giant');

    await openSheet(page, 'System');
    await expect(page.locator('.stage-analogue')).toContainText('Earth');
    await expect(page.locator('.goal')).toContainText('Gas Giant');

    await openSheet(page, 'Journal');
    const rows = page.locator('.stages li');
    await expect(rows).toHaveCount(18);

    // Everything up to Planet is behind you; what a star leaves never counts as reached,
    // however heavy you get, because accretion cannot take you there.
    await expect(page.locator('.stages li.reached')).toHaveCount(7);
    await expect(page.locator('.stages li.current .name')).toHaveText('Planet');
    await expect(page.locator('.stages li.collapse')).toHaveCount(2);
    await expect(page.locator('.stages li.collapse.reached')).toHaveCount(0);
  });

  test('announces a promotion once you cross a threshold', async ({ page }) => {
    // Just short of Pebble, at an opening income of about 1 mass/s.
    await seedSave(page, { mass: '90', totalMassEver: '90' });
    await page.reload();

    await expect(page.locator('.stage-name')).toHaveText('Dust');

    // A line that fades in, not a box that arrives.
    const banner = page.locator('.whisper');
    await expect(banner).toBeVisible({ timeout: 20_000 });
    await expect(banner.locator('.title')).toHaveText('Pebble');
    await expect(page.locator('.stage-name')).toHaveText('Pebble');
  });

  test('opens a current with one purchase, after which it flows by itself', async ({ page }) => {
    // Nothing opened yet, with mass to spend.
    await seedSave(page, { mass: '1e9', totalMassEver: '1e9', achievements: [] });
    await page.reload();

    await openSheet(page, 'System');
    const row = page.getByTestId('current-row').filter({ hasText: 'Gravity Well' });
    await expect(row).toHaveAttribute('data-state', 'closed');
    await expect(row.locator('.level')).toHaveText('Lv 0');

    await row.locator('.begin').click();

    // Flowing is the default: no switch to find, the level simply climbs.
    const toggle = row.locator('.flow input');
    await expect(toggle).toBeChecked();
    await expect
      .poll(async () => Number((await row.locator('.level').innerText()).replace('Lv ', '')), {
        timeout: 15_000,
      })
      .toBeGreaterThan(1);

    // And it can be held, to be tended by hand.
    await toggle.uncheck();
    await expect(row).toHaveAttribute('data-state', 'held');
    const held = Number((await row.locator('.level').innerText()).replace('Lv ', ''));
    await page.waitForTimeout(1500);
    expect(Number((await row.locator('.level').innerText()).replace('Lv ', ''))).toBe(held);
  });

  test('shows what a level is worth, and unlocks achievements', async ({ page }) => {
    await seedSave(page, { mass: '1e6', totalMassEver: '1e6', levels: { gravity: 10 } });
    await page.reload();

    // Every row states the income a level would add, which is how a saturated current shows.
    await openSheet(page, 'System');
    await expect(page.getByTestId('current-row').first().locator('.gain')).toContainText('%');

    await openSheet(page, 'Journal');
    await expect(page.locator('.achievements li.unlocked').first()).toBeVisible();

    const banner = page.locator('.whisper');
    await expect(banner).toBeVisible();
    await expect(banner.locator('.eyebrow')).toContainText('Achievement');
  });

  test('keeps the Energy tab hidden until there is a disk, then runs on energy', async ({ page }) => {
    await seedSave(page, { mass: '1e4', totalMassEver: '1e4' });
    await page.reload();
    await openSheet(page);
    await expect(page.getByRole('button', { name: 'Energy' })).toHaveCount(0);

    // Heavy enough to have a disk, with energy banked to spend.
    await seedSave(page, { mass: '1e12', totalMassEver: '1e12', energy: '1e9' });
    await page.reload();

    await openSheet(page, 'Energy');
    await expect(page.locator('.chain .name')).toHaveText('Hydrogen');
    await expect(page.locator('.chain li')).toHaveCount(6);
    // Iron is listed and permanently out of reach.
    await expect(page.locator('.chain li.unreachable')).toHaveCount(1);
    await expect(page.locator('.chain li.unreachable .tier-req')).toHaveText('—');

    // The disk is bought out of energy, and mass is untouched by it.
    const massBefore = await page.locator('.mass').innerText();
    const card = page.getByTestId('current-row').first();
    await expect(card.locator('h3')).toHaveText('Accretion Disk');
    await expect(card.locator('.gain')).toContainText('throughput');

    await card.locator('.begin').click();
    // Opened, so it carries on: with energy banked it is several levels up before we look.
    await expect(card.locator('.level')).not.toHaveText('Lv 0');
    expect(await page.locator('.mass').innerText()).not.toBe('');
    void massBefore;
  });
  test('shows what the ladder pays, and warns which card it will empty', async ({ page }) => {
    // The promotion multiplier is real whether or not it is visible, and an invisible one is
    // the exact problem it was built to fix. So both halves are asserted: what climbing pays,
    // and that the card it takes from says so before it happens.
    await seedSave(page, {
      mass: '4e9',
      totalMassEver: '4e9',
      levels: { density: 6 },
      levelsEver: { density: 90 },
      rebasedStage: 6,
      stageSeen: 6,
    });
    await page.reload();
    await expect(page.locator('.stage-name')).toHaveText('Planet');

    // What the next promotion is worth, stated before you make it.
    await openSheet(page, 'System');
    await expect(page.locator('.goal .pays')).toHaveText(/x[\d.]+/);

    // The current that resets says so.
    const density = page.getByTestId('current-row').filter({ hasText: 'Particle Density' });
    await expect(density.locator('.rebased')).toHaveText('resets');

    // And the breakdown attributes the ladder's share to the ladder, rather than hiding it
    // inside a line labelled "efficiency".
    const ladder = page.locator('.breakdown li.ladder');
    await expect(ladder.locator('.label')).toHaveText('the ladder');
    await expect(ladder.locator('.value')).toHaveText(/x[\d.]+/);
  });

  test('lets a star go, offers the next cloud, and survives a reload', async ({ page }) => {
    // The one flow in the game that deletes almost everything on purpose. If it is wrong it
    // is wrong in the worst possible way, so it is driven end to end rather than unit-tested
    // and hoped for: arm, confirm, choose, and then a fresh page to prove it was written down.
    //
    // The release is drawn by code that runs at no other time, so anything it throws is
    // collected and asserted on at the end rather than lost in the console.
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));

    // Heavier than the first cloud holds, which the save migration turns into a finished Sun.
    await seedSave(page, {
      mass: '9e21',
      totalMassEver: '9e21',
      levels: { gravity: 80, radius: 60, density: 8, particleMass: 50, efficiency: 18 },
      levelsEver: { gravity: 80, radius: 60, density: 160, particleMass: 50, efficiency: 18 },
      rebasedStage: 11,
      stageSeen: 11,
    });
    await page.reload();
    await expect(page.locator('.stage-name')).toHaveText('Yellow Dwarf');

    await openSheet(page, 'Sky');
    const current = page.getByTestId('current');
    await expect(current).toContainText('The star is finished');
    await expect(current).toContainText('stardust');

    // Two steps, and the second only appears after the first has said what it costs.
    await expect(page.getByTestId('release')).toHaveCount(0);
    await page.getByTestId('arm-release').click();
    await expect(current.locator('.cost')).toContainText('This run ends');
    await page.getByTestId('release').click();

    // Between stars: the field is empty and the next cloud is a choice.
    await expect(page.locator('.stage-name')).toHaveText('Between stars');

    // Its light rises to its place in the sky, and arrives: a moment of its own.
    await expect(page.locator('main.app')).toHaveAttribute('data-moment', 'arrival', { timeout: 40_000 });
    await expect(page.getByTestId('caption-choose')).toBeVisible();
    await expect(page.getByTestId('choose')).toBeVisible();
    await expect(page.getByTestId('offer')).toHaveCount(3);
    await expect(page.locator('.readouts .value').nth(0)).toHaveText('91');
    await expect(page.locator('.readouts .value').nth(1)).toHaveText('1');
    await expect(page.getByTestId('catalogue')).toContainText('Morning');
    // And what it was on the way: its world, and its giant.
    await expect(page.getByTestId('catalogue')).toContainText(/(An ocean|A desert) world, then a/);

    // Spend some of it, and begin the next star.
    const enrichment = page.getByTestId('tree-card').filter({ hasText: 'Enrichment' });
    await enrichment.locator('.buy').click();
    await expect(enrichment.locator('.level')).toHaveText('1 / 8');

    const chosen = (await page.getByTestId('offer').first().locator('.cloud-name').innerText()).trim();
    await page.getByTestId('offer').first().click();
    await expect(page.getByTestId('choose')).toHaveCount(0);
    await expect(page.getByTestId('current')).toContainText(chosen);
    await expect(page.locator('.stage-name')).toHaveText('Dust');

    // A new page rather than a reload. `seedSave` installs an init script, and an init script
    // runs on every navigation — reloading here would helpfully write the old save back over
    // the top and the test would be checking the fixture, not the game. The first page goes
    // first, so a slow machine is drawing one field and not two; choosing the cloud and buying
    // the card have both already written the save.
    const context = page.context();
    await page.close();
    const returning = await context.newPage();
    await returning.goto('/');
    await openSheet(returning, 'Sky');
    await expect(returning.locator('.readouts .value').nth(1)).toHaveText('1');
    await expect(returning.getByTestId('tree-card').filter({ hasText: 'Enrichment' }).locator('.level')).toHaveText('1 / 8');
    await expect(returning.getByTestId('current')).toContainText(chosen);
    await expect(returning.getByTestId('catalogue')).toContainText('Morning');
    await returning.close();

    expect(errors, 'nothing thrown while the star was let go').toEqual([]);
  });

  test('goes dark before First Light, and comes back lit by the new star', async ({ page }) => {
    // The one promotion that is not like the others: the brown dwarf goes out, the field and
    // the sky darken, and then the core catches. Seeded about ten seconds short of a red
    // dwarf, with every current held so the income cannot change under the test: long
    // enough for the field to have filled in before it goes dark.
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    const levels = { gravity: 50, radius: 40, density: 6, particleMass: 35, efficiency: 12 };
    const held = Object.fromEntries(
      ['gravity', 'radius', 'density', 'particleMass', 'efficiency', 'disk', 'confinement', 'magnetic'].map((id) => [id, false]),
    );
    await seedSave(page, {
      version: 5,
      mass: '5.99965e14',
      totalMassEver: '5.99965e14',
      levels,
      levelsEver: { ...levels, density: 120 },
      autoBuy: held,
      rebasedStage: 8,
      stageSeen: 8,
      cloud: { seed: 3, name: 'Ember Reach', ceiling: 'yellowDwarf', pace: 1, trait: 'quiet', hue: 18 },
      settings: { particleBudget: 1200, reducedMotion: false },
    });
    await recordLight(page);
    await page.reload();
    await expect(page.locator('.stage-name')).toHaveText('Brown Dwarf');
    const app = page.locator('main.app');

    // It begins, and the caption holds the name of what is ending until the turn.
    await expect(app).toHaveAttribute('data-moment', 'ignition', { timeout: 30_000 });
    await expect(page.locator('.stage-name')).toHaveText('Brown Dwarf');

    // The turn: the new name, and the line that says what happened.
    await expect(app).toHaveAttribute('data-phase', 'after', { timeout: 15_000 });
    await expect(page.locator('.stage-name')).toHaveText('Red Dwarf');
    await expect(page.locator('.whisper .eyebrow')).toHaveText('First light');
    await page.waitForTimeout(5000);

    // Then read back what the field looked like through all of it. The lit field is the last
    // two seconds before the moment; the dark is the darkest it got before the turn; and four
    // seconds after the turn it should be lit again, by a star.
    const light = await readLight(page);
    const began = light.find((s) => s.moment === 'ignition')?.t ?? NaN;
    const turned = light.find((s) => s.moment === 'ignition' && s.phase === 'after')?.t ?? NaN;
    const lit = meanOf(light.filter((s) => s.t < began && s.t >= began - 2000), (s) => s.lum);
    const dark = Math.min(...light.filter((s) => s.phase === 'gather').map((s) => s.lum));
    const after = meanOf(light.filter((s) => s.t >= turned + 3500), (s) => s.lum);
    expect(light.filter((s) => s.phase === 'gather').length, 'the dark was seen').toBeGreaterThan(5);
    // Measured at about a tenth: a slowing field thins a little by itself, but not like this.
    expect(dark, 'the field goes dark before the core catches').toBeLessThan(lit * 0.5);
    // Measured at well over ten times the dark.
    expect(after, 'and comes back lit by a star').toBeGreaterThan(dark * 2);

    expect(errors, 'nothing thrown through the moment').toEqual([]);
  });

  test('pulls itself round, molten, when it becomes a protoplanet', async ({ page }) => {
    // Rounded Off: the asteroid's own gravity wins. Its seams glow with the heat of it and it
    // slumps into a sphere, then cools into the protoplanet. No particles, and a blue cloud,
    // so the only warm thing in the middle of the screen is the body.
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    const levels = { gravity: 15, radius: 12, density: 4, particleMass: 12, efficiency: 4 };
    const held = Object.fromEntries(
      ['gravity', 'radius', 'density', 'particleMass', 'efficiency', 'disk', 'confinement', 'magnetic'].map((id) => [id, false]),
    );
    await seedSave(page, {
      version: 5,
      mass: '1.4936e7',
      totalMassEver: '1.4936e7',
      levels,
      levelsEver: { ...levels, density: 30 },
      autoBuy: held,
      rebasedStage: 4,
      stageSeen: 4,
      cloud: { seed: 5, name: 'Slow Water', ceiling: 'yellowDwarf', pace: 1, trait: 'quiet', hue: 220 },
      settings: { particleBudget: 0, reducedMotion: false },
    });
    await recordLight(page);
    await page.reload();
    await expect(page.locator('.stage-name')).toHaveText('Asteroid');
    const app = page.locator('main.app');

    await expect(app).toHaveAttribute('data-moment', 'promotion', { timeout: 30_000 });
    await expect(app).toHaveAttribute('data-phase', 'after', { timeout: 15_000 });
    await expect(page.locator('.stage-name')).toHaveText('Protoplanet');
    await page.waitForTimeout(3500);

    // Cold before the moment; hottest in the seconds after the turn, while it pulls itself round.
    const light = await readLight(page);
    const began = light.find((s) => s.moment === 'promotion')?.t ?? NaN;
    const turned = light.find((s) => s.moment === 'promotion' && s.phase === 'after')?.t ?? NaN;
    const cold = meanOf(light.filter((s) => s.t < began && s.t >= began - 2000), (s) => s.warm);
    const hot = Math.max(...light.filter((s) => s.t >= turned && s.t < turned + 3500).map((s) => s.warm));
    const gathered = light.filter((s) => s.phase === 'gather');
    expect(gathered.length, 'the gather was seen').toBeGreaterThan(5);
    // Measured at about 24 warmer.
    expect(hot, 'the rock glows as it rounds').toBeGreaterThan(cold + 15);

    expect(errors, 'nothing thrown through the moment').toEqual([]);
  });

  test('offers the planet\'s fork already answered, and draws the answer you give it', async ({ page }) => {
    // A planet, its fork unanswered: the caption says what the cloud leaned to and lets you
    // change it. A desert is drier and redder than an ocean, so the change can be measured
    // in the middle of the screen; no particles, and a blue cloud, so only the planet counts.
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await seedSave(page, {
      version: 5,
      mass: '1e9',
      totalMassEver: '1e9',
      rebasedStage: 6,
      stageSeen: 6,
      cloud: { seed: 9, name: 'Slow Water', ceiling: 'yellowDwarf', pace: 1, trait: 'quiet', hue: 220 },
      settings: { particleBudget: 0, reducedMotion: false },
    });
    await recordLight(page);
    await page.reload();
    await expect(page.locator('.stage-name')).toHaveText('Planet');

    const fork = page.getByTestId('fork');
    await expect(fork).toHaveAttribute('data-fork', 'world');
    // Already answered: exactly one of the two is the planet's.
    await expect(fork.locator('[aria-pressed="true"]')).toHaveCount(1);

    const choose = async (option: 'ocean' | 'desert'): Promise<void> => {
      await fork.locator(`[data-option="${option}"]`).click();
      await expect(fork.locator(`[data-option="${option}"]`)).toHaveAttribute('aria-pressed', 'true');
    };
    const warmth = async (): Promise<number> => meanOf((await readLight(page)).slice(-8), (s) => s.warm);
    // The surface eases to its answer over a few seconds of the field's own time, which on a
    // software renderer drawing a few frames a second is many more seconds of the test's. So
    // wait for it to stop changing, rather than for a time that suits one machine.
    const settled = async (): Promise<number> => {
      let last = Number.NaN;
      for (let i = 0; i < 14; i++) {
        await page.waitForTimeout(1500);
        const now = await warmth();
        if (Math.abs(now - last) < 0.75) return now;
        last = now;
      }
      return last;
    };
    await choose('ocean');
    const ocean = await settled();
    await choose('desert');
    // Measured at about 38 apart.
    await expect
      .poll(warmth, { message: 'a desert is redder than an ocean', timeout: 30_000, intervals: [1000] })
      .toBeGreaterThan(ocean + 15);

    // Kept: a new page, not a reload, so the seed does not write the old save back.
    const returning = await page.context().newPage();
    await returning.goto('/');
    await expect(returning.getByTestId('fork').locator('[data-option="desert"]')).toHaveAttribute('aria-pressed', 'true');
    await returning.close();

    expect(errors, 'nothing thrown').toEqual([]);
  });

  test('is an empty field between stars', async ({ page }) => {
    // The same heavy core twice, once with a cloud and once without. Comparing the two
    // isolates the one property under test — no cloud, no body — from everything else that
    // lights the middle of the screen, which is not nothing: the page's own gradient and the
    // band of the sky both run brighter there than in a corner.
    const centreWith = async (cloud: unknown) => {
      await seedSave(page, {
        version: 5,
        mass: '1e9',
        totalMassEver: '1e9',
        cloud,
        settings: { particleBudget: 0, reducedMotion: true },
      });
      await page.reload();
      await page.waitForTimeout(2500);
      const box = (await page.locator('canvas').boundingBox()) as Box;
      return luminance(page, { x: box.x + box.width / 2 - 30, y: box.y + box.height / 2 - 30, width: 60, height: 60 });
    };

    const planet = await centreWith({ seed: 1, name: 'Morning Veil', ceiling: 'yellowDwarf', pace: 1, trait: 'quiet', hue: 214 });
    await expect(page.locator('.stage-name')).toHaveText('Planet');

    const between = await centreWith(null);
    await expect(page.locator('.stage-name')).toHaveText('Between stars');

    expect(planet.mean).toBeGreaterThan(between.mean + 10);
  });

  // Every body kind the ladder can reach by mass. The last two, the neutron star and the
  // black hole, carry no threshold — they are what a star leaves, not what it grows into — so
  // they are covered by `bodies.html` instead, which mounts the field on its own.
  const BODIES: Array<[string, string, string]> = [
    ['mote', '50', 'Dust'],
    ['rock', '5e3', 'Boulder'],
    ['world', '1e9', 'Planet'],
    ['gas', '1e11', 'Gas Giant'],
    ['ember', '1e13', 'Brown Dwarf'],
    ['star', '1e18', 'Orange Dwarf'],
  ];

  for (const [kind, mass, label] of BODIES) {
    test(`draws the ${kind} body with its shader`, async ({ page }) => {
      // A shader that fails to compile does not throw: Pixi warns and draws nothing, and the
      // core sprite is held at zero alpha while the mesh owns that slot. So this watches the
      // console for the failure, and then checks the screen for its consequence.
      const complaints: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error' || message.type() === 'warning') complaints.push(message.text());
      });
      page.on('pageerror', (error) => complaints.push(String(error)));

      // No particles and no motion. With the field running, a bright drift of infalling
      // specks across the middle of the screen is enough on its own to pass a brightness
      // check, so a body that silently draws nothing would sail through — which is exactly
      // what this is here to catch. Emptying the pool leaves only the body.
      await seedSave(page, {
        mass,
        totalMassEver: mass,
        settings: { particleBudget: 0, reducedMotion: true },
      });
      await page.reload();
      await expect(page.locator('.stage-name')).toHaveText(label);

      // Give it real frames: a program is compiled on its first draw, not at construction.
      await page.waitForTimeout(1500);
      expect(complaints.filter((text) => /shader|program|glsl|compil/i.test(text))).toEqual([]);

      const box = (await page.locator('canvas').boundingBox()) as Box;
      const centre = await luminance(page, {
        x: box.x + box.width / 2 - 20,
        y: box.y + box.height / 2 - 20,
        width: 40,
        height: 40,
      });
      const empty = await luminance(page, { x: box.x + 8, y: box.y + 8, width: 40, height: 40 });

      // Brighter than empty space, obviously. But brightness alone is not enough: the halo
      // sprite behind the core is bright too, and a body that compiled and then drew nothing
      // hides behind it — measured at 15 against a threshold of 13, which is a test that
      // passes for the wrong reason. So the patch also has to have *structure*: a
      // terminator, or craters, or belts, or granules. A glow is smooth; a body is not.
      //
      // Measured spread with the bodies working runs from 11 (dust, which really is a smooth
      // cloud) to 45 (the brown dwarf). With the body drawing nothing it is 1. The bound sits
      // between those, nearer the floor, so neither a dimmer dust cloud nor a smoother star
      // turns this red without something actually being wrong.
      expect(centre.mean).toBeGreaterThan(empty.mean * 2 + 6);
      expect(centre.spread).toBeGreaterThan(6);
    });
  }
});

test.describe('now and then', () => {
  // A sight comes by itself, at odds of minutes, and never in the first half minute. `?sight=`
  // asks for one a second after the page opens instead, so a test can watch it.

  test('something passes through for whoever is watching, and the Journal remembers it', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    // A planet, for a meteor stream to cross in front of.
    await seedSave(page, { mass: '1e9', totalMassEver: '1e9' });
    await page.goto('/?sight=meteors');

    // It is named once it is on screen: the field says when, not the clock.
    const whisper = page.locator('.whisper');
    await expect(whisper.locator('.title')).toHaveText('A meteor stream', { timeout: 30_000 });
    await expect(whisper.locator('.eyebrow')).toHaveText('Now and then');

    await openSheet(page, 'Journal');
    const seen = page.getByTestId('seen');
    await expect(seen.locator('li')).toHaveCount(8);
    await expect(seen.locator('li.seen')).toHaveCount(1);
    await expect(seen.locator('li.seen .name')).toHaveText('A meteor stream');
    await expect(seen.locator('li.seen .when')).toContainText('Once');

    // A lifetime record, written down at once. A new page rather than a reload, which would
    // run the seed's init script again over the top of it.
    const returning = await page.context().newPage();
    await returning.goto('/');
    await openSheet(returning, 'Journal');
    await expect(returning.getByTestId('seen').locator('li.seen .name')).toHaveText('A meteor stream');
    await returning.close();

    expect(errors, 'nothing thrown while it passed').toEqual([]);
  });

  test('throws a flare off a star', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await seedSave(page, {
      version: 5,
      mass: '1e15',
      totalMassEver: '1e15',
      rebasedStage: 9,
      stageSeen: 9,
      cloud: { seed: 3, name: 'Ember Reach', ceiling: 'yellowDwarf', pace: 1, trait: 'quiet', hue: 18 },
    });
    await page.goto('/?sight=flare');
    await expect(page.locator('.stage-name')).toHaveText('Red Dwarf');
    await expect(page.locator('.whisper .title')).toHaveText('A flare', { timeout: 30_000 });
    expect(errors, 'nothing thrown while it flared').toEqual([]);
  });

  test('leaves a planet scarred where something strikes it', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await seedSave(page, { mass: '1e9', totalMassEver: '1e9' });
    await page.goto('/?sight=impact');
    await expect(page.locator('.stage-name')).toHaveText('Planet');
    // Named when it strikes, a couple of seconds after it comes into view.
    await expect(page.locator('.whisper .title')).toHaveText('An impact', { timeout: 30_000 });
    expect(errors, 'nothing thrown while it struck').toEqual([]);
  });

  test('keeps the rarest unnamed in the Journal until one has come', async ({ page }) => {
    await seedSave(page, { mass: '1e9', totalMassEver: '1e9' });
    await page.goto('/');
    await openSheet(page, 'Journal');
    const seen = page.getByTestId('seen');
    await expect(seen.locator('li')).toHaveCount(8);
    await expect(seen.locator('li', { hasText: 'Something rarer' })).toHaveCount(2);
    await expect(seen).not.toContainText('Two stars, becoming one');

    // Two stars merging, far off: the sky's own, so it can come whatever is in the middle. The
    // same page, so only one renderer is drawing; the seed comes back with it, still unseen.
    await page.goto('/?sight=merger');
    await expect(page.locator('.whisper .title')).toHaveText('Two stars, becoming one', { timeout: 30_000 });
    await openSheet(page, 'Journal');
    await expect(page.getByTestId('seen').locator('li.seen .name')).toHaveText('Two stars, becoming one');
    await expect(page.getByTestId('seen').locator('li', { hasText: 'Something rarer' })).toHaveCount(1);
  });

  test('with reduced motion, only the sky has anything to show', async ({ page }) => {
    await seedSave(page, { mass: '1e9', totalMassEver: '1e9', settings: { reducedMotion: true } });
    // A stream is motion, so it does not come, however it is asked for.
    await page.goto('/?sight=meteors');
    await page.waitForTimeout(5000);
    await expect(page.locator('.whisper')).toHaveCount(0);
    await openSheet(page, 'Journal');
    await expect(page.getByTestId('seen')).toContainText('reduced motion');
    await expect(page.getByTestId('seen').locator('li.seen')).toHaveCount(0);

    // A nova is a star brightening where it stands.
    await page.goto('/?sight=nova');
    await expect(page.locator('.whisper .title')).toHaveText('A nova', { timeout: 30_000 });
  });
});

test.describe('its planets', () => {
  const CLOUD = { seed: 3, name: 'Ember Reach', ceiling: 'yellowDwarf', pace: 1, trait: 'quiet', hue: 18 };

  test('are not there to visit before First Light', async ({ page }) => {
    await seedSave(page, { version: 5, mass: '1e13', totalMassEver: '1e13', rebasedStage: 8, stageSeen: 8, cloud: CLOUD });
    await page.goto('/');
    await expect(page.locator('.stage-name')).toHaveText('Brown Dwarf');
    await expect(page.locator('canvas')).toBeVisible();
    await expect(page.getByTestId('system-toggle')).toHaveCount(0);
  });

  test('the view steps back from a star to its planets, and in again', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await seedSave(page, { version: 5, mass: '1e18', totalMassEver: '1e18', rebasedStage: 10, stageSeen: 10, cloud: CLOUD });
    await page.goto('/');
    await expect(page.locator('.stage-name')).toHaveText('Orange Dwarf');
    const app = page.locator('main.app');
    const toggle = page.getByTestId('system-toggle');
    await expect(toggle).toHaveText('Its planets');
    await expect(app).toHaveAttribute('data-view', 'field');

    // Just off the middle, inside the star in the field and dark sky between it and its first
    // planet once the view has stepped back and the star is a point of light.
    const box = (await page.locator('canvas').boundingBox()) as Box;
    const nearStar = { x: box.x + box.width / 2 + 34, y: box.y + box.height / 2 - 10, width: 20, height: 20 };
    const near = async () => (await luminance(page, nearStar)).mean;
    await expect.poll(near, { timeout: 15_000 }).toBeGreaterThan(80);

    await toggle.click();
    await expect(app).toHaveAttribute('data-view', 'system');
    await expect(toggle).toHaveText('Back to the star');
    await expect.poll(near, { timeout: 20_000 }).toBeLessThan(40);

    // A tap that closes the sheet does only that, even on the star.
    await openSheet(page);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByTestId('sheet')).toBeHidden();
    await expect(app).toHaveAttribute('data-view', 'system');

    // Otherwise one tap on the star brings you back in.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(app).toHaveAttribute('data-view', 'field');
    await expect(toggle).toHaveText('Its planets');
    await expect.poll(near, { timeout: 20_000 }).toBeGreaterThan(80);

    // And so does Escape, or the link again.
    await toggle.click();
    await expect(app).toHaveAttribute('data-view', 'system');
    await page.keyboard.press('Escape');
    await expect(app).toHaveAttribute('data-view', 'field');
    await toggle.click();
    await toggle.click();
    await expect(app).toHaveAttribute('data-view', 'field');

    expect(errors, 'nothing thrown out among the planets').toEqual([]);
  });
});

test.describe('the black hole', () => {
  const HERON = {
    id: 1,
    name: 'Heron',
    stage: 'blueGiant',
    orders: 20,
    completed: true,
    stardust: 300,
    seconds: 9000,
    releasedAt: Date.UTC(2026, 10, 2),
    cloud: 'Heron Reach',
    hue: 220,
    trait: 'quiet',
    x: 0.4,
    y: 0.3,
  };
  /** A neutron star fed by its companion to just past the limit, waiting to be let fall. */
  const AT_LIMIT = { kind: 'companion', name: "Heron's companion", from: 1.4, fed: 1800, length: 10_800, startedAt: 0, star: 1 };
  const HOLE = { suns: 4, bornAt: Date.UTC(2026, 10, 3), star: 1, mergers: 0, fed: 10_800, feedings: 1 };

  test('is offered from a neutron star in your sky, and fed', async ({ page }) => {
    await seedSave(page, { version: 6, mass: '0', totalMassEver: '0', cloud: null, sky: [HERON] });
    await page.goto('/');
    await expect(page.locator('.next')).toContainText("feed Heron's neutron star");
    await page.getByTestId('caption-choose').click();
    await expect(page.getByTestId('feeding-offer')).toHaveCount(1);
    await page.getByTestId('feeding-offer').click();
    await expect(page.locator('.stage-name')).toHaveText('Neutron Star');
    await expect(page.locator('.mass')).toContainText('suns');
    await expect(page.getByTestId('feeding-now')).toContainText("Heron's neutron star");
  });

  test('waits at the limit, falls when asked, and stays', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await seedSave(page, { version: 6, mass: '0', totalMassEver: '0', cloud: null, sky: [HERON], feeding: AT_LIMIT });
    await page.goto('/');
    await expect(page.locator('.next')).toHaveText('At the limit. Let it fall when you like.');
    await page.getByTestId('caption-fall').click();
    await page.getByTestId('arm-fall').click();
    await page.getByTestId('let-it-fall').click();
    await expect(page.locator('main.app')).toHaveAttribute('data-moment', 'collapse');
    // Seventeen seconds of it, on a renderer that may draw a frame a second.
    await expect(page.locator('.stage-name')).toHaveText('Black Hole', { timeout: 45_000 });
    await expect(page.getByTestId('hole')).toContainText("Made from Heron's neutron star");

    // A new page rather than a reload, which would run the seed's init script again.
    const again = await page.context().newPage();
    await again.goto('/');
    await expect(again.locator('.stage-name')).toHaveText('Black Hole');
    await again.close();
    expect(errors, 'nothing thrown while it fell').toEqual([]);
  });

  test('with reduced motion, falls at once', async ({ page }) => {
    await seedSave(page, {
      version: 6,
      mass: '0',
      totalMassEver: '0',
      cloud: null,
      sky: [HERON],
      feeding: AT_LIMIT,
      settings: { reducedMotion: true },
    });
    await page.goto('/');
    await page.getByTestId('caption-fall').click();
    await page.getByTestId('arm-fall').click();
    await page.getByTestId('let-it-fall').click();
    await expect(page.locator('.stage-name')).toHaveText('Black Hole', { timeout: 5000 });
  });

  test('between stars, is fed what you choose, and can be let rest', async ({ page }) => {
    await seedSave(page, { version: 6, mass: '0', totalMassEver: '0', cloud: null, sky: [HERON], hole: HOLE });
    await page.goto('/');
    await expect(page.locator('.stage-name')).toHaveText('Black Hole');
    await expect(page.locator('.next')).toContainText('Nothing is falling in');
    await page.getByTestId('caption-choose').click();
    await expect(page.getByTestId('feeding-offer')).toHaveCount(3);
    await expect(page.getByTestId('offer').first()).toBeVisible();
    await page.getByTestId('feeding-offer').first().click();
    await expect(page.getByTestId('feeding-now')).toContainText('Your black hole');
    await expect(page.locator('.next')).toContainText(/when it has all fallen in|Stellar/);
    await page.getByTestId('arm-rest').click();
    await page.getByTestId('rest').click();
    await expect(page.getByTestId('feeding-offer')).toHaveCount(3);
  });

  test('takes in the neutron star of a supernova let go', async ({ page }) => {
    await seedSave(page, {
      version: 6,
      mass: '3e30',
      totalMassEver: '3e30',
      rebasedStage: 14,
      stageSeen: 14,
      cloud: { seed: 9, name: 'Kestrel Reach', ceiling: 'blueGiant', pace: 1, trait: 'quiet', hue: 230 },
      sky: [HERON],
      hole: HOLE,
    });
    await page.goto('/');
    await openSheet(page, 'Sky');
    await page.getByTestId('arm-release').click();
    await page.getByTestId('release').click();
    await expect(page.locator('.whisper .title')).toHaveText('Fell into your black hole', { timeout: 20_000 });
    await expect(page.getByTestId('hole')).toContainText('5.3 suns');
  });

  test('is seen as the heart of a galaxy from Supermassive, and not before', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await seedSave(page, { version: 6, mass: '0', totalMassEver: '0', cloud: null, sky: [HERON], hole: HOLE });
    await page.goto('/');
    await expect(page.locator('.stage-name')).toHaveText('Black Hole');
    await expect(page.getByTestId('galaxy-toggle')).toHaveCount(0);

    const big = await page.context().newPage();
    big.on('pageerror', (error) => errors.push(String(error)));
    await seedSave(big, {
      version: 6,
      mass: '0',
      totalMassEver: '0',
      cloud: null,
      sky: [HERON],
      hole: { ...HOLE, suns: 4.3e6 },
    });
    await big.goto('/');
    await expect(big.locator('.stage-name')).toHaveText('Supermassive Black Hole');
    const toggle = big.getByTestId('galaxy-toggle');
    await expect(toggle).toHaveText('Its galaxy');
    await toggle.click();
    await expect(big.locator('main.app')).toHaveAttribute('data-view', 'galaxy');
    await expect(big.locator('.whisper .title')).toHaveText('Everything you made, seen from outside it');
    await expect(toggle).toHaveText('Back to the hole');
    await big.keyboard.press('Escape');
    await expect(big.locator('main.app')).toHaveAttribute('data-view', 'field');
    await big.close();
    expect(errors, 'nothing thrown').toEqual([]);
  });

  test('lets time pass round it, and comes back to now', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await seedSave(page, { version: 6, mass: '0', totalMassEver: '0', cloud: null, sky: [HERON], hole: HOLE });
    await page.goto('/');
    const toggle = page.getByTestId('future-toggle');
    await expect(toggle).toHaveText('Let time pass');
    await toggle.click();
    await expect(page.locator('main.app')).toHaveAttribute('data-view', 'future');
    await expect(toggle).toHaveText('Back to now');
    // Its first line, as time begins to run fast close to the edge.
    await expect(page.locator('.whisper .title')).toHaveText('Time runs slow', { timeout: 20_000 });
    await toggle.click();
    await expect(page.locator('main.app')).toHaveAttribute('data-view', 'field');
    await expect(toggle).toHaveText('Let time pass');
    expect(errors, 'nothing thrown').toEqual([]);
  });
});

test.describe('life', () => {
  const star = (id: number, name: string, stage: string) => ({
    id,
    name,
    stage,
    orders: 3,
    completed: true,
    stardust: 30,
    seconds: 3600,
    releasedAt: Date.UTC(2026, 10, id),
    cloud: `${name} Reach`,
    hue: 214,
    trait: 'quiet',
    x: 0.2 + id * 0.1,
    y: 0.3,
  });
  const SKY = [star(1, 'Heron', 'blueGiant'), star(2, 'Morning', 'yellowDwarf'), star(3, 'Ember', 'redDwarf')];
  /** The hole at the end of its ladder: nothing more falls in. */
  const FINISHED_HOLE = { suns: 5e10, bornAt: Date.UTC(2026, 10, 3), star: 1, mergers: 30, fed: 0, feedings: 60 };
  /** A rich cloud's world, its rain of rock all but over. */
  const RICH = {
    seed: 77,
    name: 'Tern Drift',
    ceiling: 'planet',
    pace: 0.05,
    trait: 'quiet',
    hue: 200,
    rich: true,
    star: 'orangeDwarf',
    forks: { world: 'ocean' },
  };
  const LIVING = (hoursAgo: number) => ({
    star: 4,
    world: 'ocean',
    light: 1,
    seed: 77,
    origin: 'vents',
    leaves: 'green',
    beganAt: 1_000_000 - hoursAgo * 3600,
    bornAt: Date.UTC(2026, 11, 1),
  });
  const WORLD_STAR = { ...star(4, 'Tern', 'orangeDwarf'), stardust: 0, world: 'ocean', seed: 77 };

  test('is offered as a rich cloud once the hole has reached its limit, and makes a world', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await seedSave(page, { version: 7, mass: '0', totalMassEver: '0', cloud: null, sky: SKY, hole: FINISHED_HOLE });
    await page.goto('/');
    await expect(page.locator('.next')).toHaveText('Nothing more falls in. Choose what comes next when you like.');
    await page.getByTestId('caption-choose').click();
    await expect(page.getByTestId('rich-offer')).toHaveCount(3);
    await expect(page.getByTestId('rich-offer').first()).toContainText('by a red dwarf');
    await expect(page.getByTestId('feeding-offer')).toHaveCount(0);
    await page.getByTestId('rich-offer').nth(1).click();
    await expect(page.getByTestId('current')).toContainText('rich in what your stars made');
    await expect(page.getByTestId('current')).toContainText('an orange dwarf beside it');
    expect(errors, 'nothing thrown').toEqual([]);
  });

  test('begins on a finished world once someone is watching, and stays', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await seedSave(page, {
      version: 7,
      mass: '3e9',
      totalMassEver: '3.9985e10',
      rebasedStage: 6,
      stageSeen: 6,
      playTime: 1_000_000,
      runStartedAt: 998_000,
      cloud: RICH,
      sky: SKY,
      hole: FINISHED_HOLE,
    });
    await page.goto('/');
    await expect(page.locator('main.app')).toHaveAttribute('data-moment', 'firstLife', { timeout: 10_000 });
    // Twenty-four seconds of it, on a renderer that may draw a frame a second.
    await expect(page.locator('.stage-name')).toHaveText('First Life', { timeout: 45_000 });
    await expect(page.locator('.mass')).toHaveText('one kind of life');
    await expect(page.locator('.whisper .title')).toHaveText('Something in the water is copying itself.');
    await openSheet(page, 'Sky');
    await expect(page.getByTestId('world')).toContainText('An ocean world by Tern, an orange dwarf');
    await expect(page.getByTestId('catalogue')).toContainText('Its world is alive.');
    await expect(page.getByTestId('rich-offer')).toHaveCount(0);

    const again = await page.context().newPage();
    await again.goto('/');
    await expect(again.locator('.stage-name')).toHaveText('First Life');
    await again.close();
    expect(errors, 'nothing thrown while it began').toEqual([]);
  });

  test('with reduced motion, begins at once', async ({ page }) => {
    await seedSave(page, {
      version: 7,
      mass: '3e9',
      totalMassEver: '3.9985e10',
      rebasedStage: 6,
      stageSeen: 6,
      playTime: 1_000_000,
      runStartedAt: 998_000,
      cloud: RICH,
      sky: SKY,
      hole: FINISHED_HOLE,
      settings: { reducedMotion: true },
    });
    await page.goto('/');
    await expect(page.locator('.stage-name')).toHaveText('First Life', { timeout: 5000 });
  });

  test('between stars, is the world in the middle, climbing its own ladder', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await seedSave(page, {
      version: 7,
      mass: '0',
      totalMassEver: '0',
      playTime: 1_000_000,
      cloud: null,
      sky: [...SKY, WORLD_STAR],
      hole: FINISHED_HOLE,
      life: LIVING(230),
    });
    await page.goto('/');
    // Two hundred and thirty hours in: Land.
    await expect(page.locator('.stage-name')).toHaveText('Land');
    await expect(page.locator('.mass')).toContainText('kinds of life');
    await expect(page.locator('.next')).toContainText('Flowers');
    // The hole is at the heart of its galaxy, still there to step back to.
    const toggle = page.getByTestId('galaxy-toggle');
    await expect(toggle).toHaveText('Its galaxy');
    await toggle.click();
    await expect(page.locator('main.app')).toHaveAttribute('data-view', 'galaxy');
    await expect(toggle).toHaveText('Back to the world');
    await toggle.click();
    await openSheet(page, 'Journal');
    await expect(page.getByTestId('life-ladder').locator('li')).toHaveCount(13);
    await expect(page.getByTestId('life-ladder').locator('li.current')).toContainText('Land');
    // Which of your stars made what it is made of: not Tern, which is still shining on it.
    const made = page.getByTestId('made');
    await expect(made).toContainText('Carbon and nitrogen were shed in the shell of Morning, as it became a white dwarf.');
    await expect(made).toContainText('in the supernova of Heron.');
    await expect(made).toContainText('Your red dwarf has made nothing yet.');
    await expect(made).not.toContainText('Tern');
    await expect(made).not.toContainText('open question');
    expect(errors, 'nothing thrown').toEqual([]);
  });

  test('can be visited during a run, and left again', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await seedSave(page, {
      version: 7,
      mass: '5e6',
      totalMassEver: '5e6',
      rebasedStage: 4,
      stageSeen: 4,
      playTime: 1_000_000,
      runStartedAt: 999_000,
      cloud: { seed: 9, name: 'Kestrel Reach', ceiling: 'yellowDwarf', pace: 1, trait: 'quiet', hue: 230 },
      sky: [...SKY, WORLD_STAR],
      hole: FINISHED_HOLE,
      life: LIVING(100),
    });
    await page.goto('/');
    const run = await page.locator('.stage-name').innerText();
    await openSheet(page, 'Sky');
    await page.getByTestId('world-visit').click();
    await page.keyboard.press('Escape');
    // A hundred hours in: Complex Cells.
    await expect(page.locator('.stage-name')).toHaveText('Complex Cells');
    const back = page.getByTestId('world-toggle');
    await expect(back).toHaveText(`Back to the ${run.toLowerCase()}`);
    await back.click();
    await expect(page.locator('.stage-name')).toHaveText(run);
    await expect(page.getByTestId('world-toggle')).toHaveCount(0);
    expect(errors, 'nothing thrown').toEqual([]);
  });

  test('reaches your stars one by one, and steps back at last to the edge', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    await seedSave(page, {
      version: 7,
      mass: '0',
      totalMassEver: '0',
      playTime: 2_000_000,
      cloud: null,
      sky: [...SKY, WORLD_STAR],
      hole: FINISHED_HOLE,
      life: { ...LIVING(0), beganAt: 2_000_000 - 470 * 3600 },
    });
    await page.goto('/');
    // Forty-four hours into Your Stars, the caption counts places, not kinds.
    await expect(page.locator('.stage-name')).toHaveText('Your Stars');
    await expect(page.locator('.mass')).toHaveText(/^[1-4] of 4$/);
    await openSheet(page, 'Sky');
    await expect(page.getByTestId('catalogue')).toContainText('Its world is alive.');
    await page.keyboard.press('Escape');

    const late = await page.context().newPage();
    late.on('pageerror', (error) => errors.push(String(error)));
    await seedSave(late, {
      version: 7,
      mass: '0',
      totalMassEver: '0',
      playTime: 2_000_000,
      cloud: null,
      sky: [...SKY, WORLD_STAR],
      hole: FINISHED_HOLE,
      life: { ...LIVING(0), beganAt: 2_000_000 - 530 * 3600 },
    });
    await late.goto('/');
    await expect(late.locator('.stage-name')).toHaveText('The Edge');
    await expect(late.locator('.mass')).toHaveText('4 of 4');
    await expect(late.locator('.next')).toHaveText('Nothing further can ever be reached.');
    await openSheet(late, 'Sky');
    await expect(late.getByTestId('catalogue')).toContainText('Life reached it on day');
    await late.keyboard.press('Escape');
    // The edge is seen from the galaxy, and only from there.
    await expect(late.getByTestId('edge-toggle')).toHaveCount(0);
    await late.getByTestId('galaxy-toggle').click();
    await expect(late.locator('main.app')).toHaveAttribute('data-view', 'galaxy');
    const edge = late.getByTestId('edge-toggle');
    await expect(edge).toHaveText('The edge');
    await edge.click();
    await expect(late.locator('main.app')).toHaveAttribute('data-view', 'edge');
    await expect(edge).toHaveText('Back to its galaxy');
    await late.keyboard.press('Escape');
    await expect(late.locator('main.app')).toHaveAttribute('data-view', 'galaxy');
    await late.keyboard.press('Escape');
    await expect(late.locator('main.app')).toHaveAttribute('data-view', 'field');
    await late.close();
    expect(errors, 'nothing thrown').toEqual([]);
  });

  test('offers where it began while it is beginning, already answered', async ({ page }) => {
    await seedSave(page, {
      version: 7,
      mass: '0',
      totalMassEver: '0',
      playTime: 1_000_000,
      cloud: null,
      sky: [...SKY, WORLD_STAR],
      hole: FINISHED_HOLE,
      life: LIVING(1),
    });
    await page.goto('/');
    const fork = page.getByTestId('fork');
    await expect(fork).toHaveAttribute('data-fork', 'origin');
    await expect(fork.locator('[data-option="vents"]')).toHaveAttribute('aria-pressed', 'true');
    await fork.locator('[data-option="pools"]').click();
    await expect(fork.locator('[data-option="pools"]')).toHaveAttribute('aria-pressed', 'true');
  });
});

test.describe('the interface recedes', () => {
  test('dims when you stop moving, and comes back when you move', async ({ page }) => {
    await page.goto('/');
    const app = page.locator('main.app');
    await expect(app).not.toHaveClass(/idle/);

    // Nine seconds of stillness, by design; there is no shorter honest way to wait for it.
    await expect(app).toHaveClass(/idle/, { timeout: 12_000 });
    await page.mouse.move(200, 200);
    await page.mouse.move(240, 260);
    await expect(app).not.toHaveClass(/idle/);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('keeps the caption on screen and brings the sheet up from the bottom', async ({ page }) => {
    await page.goto('/');

    const caption = page.getByTestId('caption');
    await expect(caption).toBeVisible();
    const captionBox = (await caption.boundingBox()) as Box;
    expect(captionBox.x).toBeGreaterThanOrEqual(0);
    expect(captionBox.x + captionBox.width).toBeLessThanOrEqual(390);

    // Nothing wider than the screen: a phone layout that scrolls sideways is not one.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);

    await page.getByRole('button', { name: 'Open the sheet' }).click();
    const sheet = page.getByTestId('sheet');
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(800);
    const sheetBox = (await sheet.boundingBox()) as Box;
    expect(sheetBox.width).toBeCloseTo(390, 0);
    expect(sheetBox.y + sheetBox.height).toBeCloseTo(844, 0);
    expect(sheetBox.y, 'from the bottom, leaving the top of the field in view').toBeGreaterThan(150);

    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });
});

test.describe('sound, if you want it', () => {
  test('is off until asked for, and remembered once it is', async ({ page }) => {
    await page.goto('/');
    await openSheet(page, 'Settings');
    const toggle = page.locator('#sound');
    await expect(toggle).not.toBeChecked();
    await expect(page.locator('#volume')).toHaveCount(0);

    await toggle.check();
    await expect(page.locator('#volume')).toBeVisible();

    await page.waitForTimeout(1200);
    await page.reload();
    await openSheet(page, 'Settings');
    await expect(page.locator('#sound')).toBeChecked();
  });

  /**
   * The only honest check of a synthesiser is to listen to it. The closest a test can come is
   * to render the drone, a note, a bell, and a moment's hush, chord and chime offline and look
   * at the samples: there should be sound, it should not clip, and none of it should be NaN —
   * which is what a bad parameter ramp produces, silently, in every browser.
   *
   * Then the neutron star and the hole, each scenario as the game would play it, measured in
   * named stretches. `phone` is what a phone's small speaker could play of a stretch, which is
   * where a sound under 100 Hz without its octave would go missing.
   */
  test('renders the drone and every sound a moment makes, audible, unclipped and finite', async ({ page }) => {
    type Stretch = { peak: number; rms: number; phone: number; high: number };
    type Sample = { peak: number; rms: number; nan: boolean; windows: Record<string, Stretch> };
    await page.goto('/?audiotest');
    await page.waitForFunction(() => '__renderAmbience' in window);
    const render = (what: number | string) =>
      page.evaluate((w) => (window as unknown as { __renderAmbience: (w: number | string) => Promise<Sample> }).__renderAmbience(w), what);
    const result = await render(6);
    expect(result.nan).toBe(false);
    expect(result.peak).toBeGreaterThan(0.01);
    expect(result.peak).toBeLessThan(0.99);
    expect(result.rms).toBeGreaterThan(0.002);

    const sounds: Record<string, Sample> = {};
    for (const name of [
      'holeAtRest',
      'holeFed',
      'heartbeat',
      'collapse',
      'ring',
      'chirp',
      'farFuture',
      'bflatMoments',
      'firstLife',
      'alive',
      'cancelFirstLife',
      'lifeChord',
      'livingOcean',
      'livingDesert',
      'chorus',
    ]) {
      const sample = await render(name);
      expect(sample.nan, `${name}: finite`).toBe(false);
      expect(sample.peak, `${name}: heard`).toBeGreaterThan(0.01);
      expect(sample.peak, `${name}: unclipped`).toBeLessThan(0.99);
      sounds[name] = sample;
    }
    const at = (name: string, stretch: string): Stretch => {
      const found = sounds[name]?.windows[stretch];
      if (!found) throw new Error(`${name} has no stretch called ${stretch}`);
      return found;
    };

    // The hole in B♭ is heard on a phone at rest, and more of it while it feeds: the breath.
    expect(at('holeAtRest', 'settled').phone).toBeGreaterThan(0.004);
    expect(at('holeFed', 'settled').phone).toBeGreaterThan(at('holeAtRest', 'settled').phone * 1.15);
    // A neutron star's heartbeat stands out of its drone.
    expect(at('heartbeat', 'beat').phone).toBeGreaterThan(at('heartbeat', 'between').phone * 1.2);
    // The collapse: heard as it begins, nothing at all from 9 to 16 s into it, then the bell and
    // the drone back in the new key.
    expect(at('collapse', 'before').rms).toBeGreaterThan(0.002);
    expect(at('collapse', 'dark').rms).toBeLessThan(1e-4);
    expect(at('collapse', 'bell').phone).toBeGreaterThan(0.004);
    expect(at('collapse', 'back').rms).toBeGreaterThan(0.002);
    // Falling at once, with no dark: the bell over the drone.
    expect(at('ring', 'bell').phone).toBeGreaterThan(at('ring', 'before').phone);
    // The chirp rises out of the hole's drone.
    expect(at('chirp', 'rising').phone).toBeGreaterThan(at('chirp', 'before').phone * 1.4);
    // The far future: the sky's chord, its last red dwarf, the hole's last light and the chord
    // after it, the sky returning, and now.
    for (const stretch of ['chord', 'lastStar', 'evaporation', 'lastLight', 'return', 'now']) {
      expect(at('farFuture', stretch).phone, stretch).toBeGreaterThan(0.001);
    }
    // And every old sound that follows the root still sounds in B♭.
    for (const stretch of ['bell', 'chord', 'chime', 'toll', 'glint']) {
      expect(at('bflatMoments', stretch).phone, stretch).toBeGreaterThan(0.003);
    }

    // First Life: the drone thins to one note; the phrase is heard over it, and the round over
    // that; the drone comes back; the bell rings out of it, and the living world's drone is left.
    expect(at('firstLife', 'one').rms).toBeLessThan(at('firstLife', 'before').rms * 0.5);
    expect(at('firstLife', 'one').rms).toBeGreaterThan(0.002);
    expect(at('firstLife', 'phrase').phone).toBeGreaterThan(at('firstLife', 'one').phone * 1.4);
    expect(at('firstLife', 'round').phone).toBeGreaterThan(at('firstLife', 'phrase').phone * 1.15);
    expect(at('firstLife', 'settle').rms).toBeGreaterThan(at('firstLife', 'one').rms * 1.4);
    expect(at('firstLife', 'bell').phone).toBeGreaterThan(at('firstLife', 'after').phone * 1.2);
    expect(at('firstLife', 'after').rms).toBeGreaterThan(at('firstLife', 'before').rms * 0.6);
    // Unwatched, the bell alone, and the drone back in D♭ under it.
    expect(at('alive', 'bell').phone).toBeGreaterThan(at('alive', 'after').phone * 1.1);
    expect(at('alive', 'after').rms).toBeGreaterThan(at('alive', 'before').rms * 0.6);
    // Ended in its round: the round stops, the drone is back and no bell rings.
    expect(at('cancelFirstLife', 'round').high).toBeGreaterThan(at('cancelFirstLife', 'after').high * 20);
    expect(at('cancelFirstLife', 'after').rms).toBeGreaterThan(at('cancelFirstLife', 'before').rms * 0.7);
    expect(at('cancelFirstLife', 'after').phone).toBeLessThan(at('cancelFirstLife', 'before').phone * 1.5);
    // The chord grows from one voice to seven as kinds of life go from ten to nine million.
    expect(at('lifeChord', 'seven').phone).toBeGreaterThan(at('lifeChord', 'one').phone * 1.2);
    // The sea's wash and the desert's wind swell and fall back.
    expect(at('livingOcean', 'crest').phone).toBeGreaterThan(at('livingOcean', 'trough').phone * 1.4);
    expect(at('livingDesert', 'crest').phone).toBeGreaterThan(at('livingDesert', 'trough').phone * 1.4);
    // From Land, the insects: high, where nothing else of the drone is.
    expect(at('chorus', 'after').high).toBeGreaterThan(at('chorus', 'before').high * 4);
    expect(at('chorus', 'after').high).toBeGreaterThan(0.0005);
  });
});

