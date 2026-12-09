import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright-core';
import { Desk } from '../operations/desk.js';
import { Journal } from '../operations/journal.js';
import { closeServer, createCampusServer, startServer } from '../web/controller.js';
import { bundleCampus, openCampusAssets } from '../web/publish-assets.js';
import { coldPage, measure, waitReady, weakMobile } from './measure.js';

const day = '2026-12-09';
const clock = () => new Date('2026-12-09T07:45:00.000Z');
const runner = process.env.CHROMIUM_EXECUTABLE ?? '/ms-playwright/chromium-1194/chrome-linux/chrome';

async function journey(browser, assets, file, mode) {
  const journal = await Journal.open(file);
  const server = await createCampusServer(new Desk(journal, clock), assets);
  let probe;
  try {
    const origin = await startServer(server);
    probe = await coldPage(browser);
    const { page } = probe;
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const publicRequests = [];
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname.startsWith('/api/')) publicRequests.push(url.pathname);
    });

    // 冷打开门厅：只读、无身份，余位可在服务端直出内容中阅读。
    await page.goto(origin + '/?delivery=' + mode + '&day=' + day);
    await waitReady(page, 'lobby');
    const initial = await measure(probe, 'lobby');
    const lobby = await page.locator('#directory').innerText();
    assert.match(lobby, /余 2 台/);
    // 进入个人办理前，浏览器没有取得任何按身份隔离的接口内容。
    const requestsBeforeEntry = publicRequests.slice();
    assert.deepEqual(requestsBeforeEntry, []);
    const coldHtml = await page.content();
    assert.doesNotMatch(coldHtml, /data-person|data-book|campus-rooms|预约票|林青|何雨|薛然|于晴/);
    assert.match(coldHtml, /门厅只读模式/);

    // 选择具体时段，再用本地合成身份进入个人办理。
    await page.getByRole('button', { name: '进入办理 北苑洗衣间 17:00' }).click();
    await page.locator('#gate').waitFor();
    await page.locator('#gate-person').selectOption('lin');
    await page.getByRole('button', { name: '确认并进入办理' }).click();
    await page.waitForURL(url => url.searchParams.get('person') === 'lin' &&
      url.hash.startsWith('#book/north/'));
    await waitReady(page, 'book');
    const booking = await measure(probe, 'book');
    await page.getByRole('button', { name: '确认此时段' }).click();
    await page.getByText('已预约 T1', { exact: true }).waitFor();
    await page.getByRole('button', { name: '查看预约票' }).click();
    await waitReady(page, 'tickets');
    const ticket = await measure(probe, 'tickets');
    await page.getByText('预约有效 · v1', { exact: true }).waitFor();

    await page.getByRole('link', { name: '运营' }).click();
    await waitReady(page, 'staff');
    const staff = await measure(probe, 'staff');
    await page.getByRole('textbox', { name: '停机事由' }).fill('合成检修');
    await page.getByRole('checkbox', { name: '17:00' }).check();
    await page.getByRole('button', { name: '发布停机' }).click();
    await page.getByText('已发布 M1，影响 1 张预约票').waitFor();
    await page.getByRole('link', { name: '预约票' }).click();
    await waitReady(page, 'tickets');
    await page.getByRole('button', { name: '查看 T1' }).click();
    await waitReady(page, 'tickets');
    await page.getByText('待重新安置 · v2', { exact: true }).waitFor();

    // 旧票据请求尚未返回时退出到门厅：迟到结果只能被已卸载的个人文档丢弃。
    let heldRoute;
    await page.route(/\/api\/residents\/lin\/tickets(?!\/)/, route => {
      heldRoute = route;
    });
    await page.getByRole('link', { name: '预约票' }).click();
    await page.waitForTimeout(300);
    assert.ok(heldRoute, '应截获一次个人票据列表请求以模拟迟到响应');
    await page.getByRole('link', { name: '退出到门厅' }).click();
    await page.waitForURL(url => url.pathname === '/' && !url.searchParams.has('person'));
    await waitReady(page, 'lobby');
    const lobbyAfterExit = await page.locator('#directory').innerText();
    assert.match(lobbyAfterExit, /停机/);
    assert.doesNotMatch(lobbyAfterExit, /T1|待重新安置|预约票|办理记录/);
    await heldRoute.continue();
    await page.waitForTimeout(250);
    const lobbyText = await page.locator('main').innerText();
    assert.doesNotMatch(lobbyText, /T1|待重新安置|办理记录|林青/);

    // 受影响学生再次走正常入口，应能接着从原票改约。
    await page.goto(origin + '/?delivery=' + mode + '&day=' + day + '&person=lin#tickets/T1');
    await waitReady(page, 'tickets');
    await page.getByText('待重新安置 · v2', { exact: true }).waitFor();
    await page.getByRole('combobox', { name: '替代时段' }).selectOption({ label: '北苑洗衣间 · 2026-12-09 18:00 · 余 2 台' });
    await page.getByRole('button', { name: '确认改约' }).click();
    await page.getByText('改约成功', { exact: true }).waitFor();
    const result = await page.locator('#task-panel').innerText();
    await page.getByRole('link', { name: '查余位' }).click();
    await waitReady(page, 'availability');
    const after = await page.locator('#directory').innerText();
    await page.getByRole('link', { name: '运营' }).click();
    await waitReady(page, 'staff');
    await page.getByRole('button', { name: '查看本日交班' }).click();
    await waitReady(page, 'shift');
    const shift = await measure(probe, 'shift');
    const shiftText = await page.getByText('有效预约 1 张 · 待安置 0 张 · 已取消 0 张', { exact: true }).innerText();
    const tsv = await page.evaluate(async () => {
      const url = document.querySelector('a[download]').href;
      const file = await fetch(url);
      return file.text();
    });
    assert.match(tsv, /^M1\t17:00–17:45\t停机中\t1\t0\t1\t0\t0$/m);
    assert.match(after, /17:00–17:45\s*停机/);
    assert.match(after, /18:00–18:45\s*余 1 台/);
    const reopened = await Journal.open(file);
    const persisted = new Desk(reopened, clock).ticket('lin', 'T1').ticket;
    assert.equal(persisted.start, '18:00');
    assert.deepEqual(persisted.history.map(event => event.type), ['book', 'stop', 'move']);
    assert.deepEqual(errors, []);
    return {
      initial, booking, ticket, staff, shift,
      business: { lobby, lobbyAfterExit, lobbyText, result, after, shiftText, tsv, requestsBeforeEntry },
    };
  } finally {
    if (probe) await probe.context.close();
    await closeServer(server);
  }
}

function hasChunk(stage, name) {
  return stage.scripts.some(resource => resource.pathname.includes('/' + name + '-'));
}

function validateRuns(full, split) {
  assert.deepEqual(full.business, split.business);
  assert.ok(full.initial.firstWasServerRendered && split.initial.firstWasServerRendered);
  // 冷开门厅到余位可读：按需版入口脚本传输不得超过 8 KiB，且不预载任何个人办理模块。
  assert.ok(split.initial.scriptTransfer > 0);
  assert.ok(split.initial.scriptTransfer <= 8 * 1024);
  assert.equal(split.initial.scripts.length, 1);
  assert.ok(!hasChunk(split.initial, 'desk'));
  assert.ok(!hasChunk(split.initial, 'receipts'));
  assert.ok(full.initial.scriptTransfer > split.initial.scriptTransfer);
  // 进入个人办理后才加载对应模块；门厅阶段没有任何按身份隔离的请求。
  assert.deepEqual(split.business.requestsBeforeEntry, []);
  assert.deepEqual(full.business.requestsBeforeEntry, []);
  assert.ok(hasChunk(split.booking, 'desk'));
  assert.ok(hasChunk(split.booking, 'reserve'));
  assert.ok(!hasChunk(split.booking, 'receipts'));
  assert.ok(hasChunk(split.ticket, 'receipts'));
  assert.ok(!hasChunk(split.ticket, 'maintenance'));
  assert.ok(hasChunk(split.staff, 'maintenance'));
  assert.ok(!hasChunk(split.staff, 'shift'));
  assert.ok(hasChunk(split.shift, 'shift'));
  for (const run of [split, full]) {
    assert.ok(run.initial.layoutShift <= 0.08);
    assert.equal(run.initial.viewport, run.initial.content);
    for (const sample of [run.initial, run.booking, run.ticket, run.staff, run.shift]) {
      assert.ok(Number.isFinite(sample.reached) && sample.reached > 0);
    }
  }
}

function report(run) {
  return Object.fromEntries(['initial', 'booking', 'ticket', 'staff', 'shift'].map(stage => {
    const { scripts, scriptTransfer, layoutShift, reached, scriptMs, layoutMs, tasksMs } = run[stage];
    return [stage, { scripts, scriptTransfer, layoutShift, reached, scriptMs, layoutMs, tasksMs }];
  }));
}

const temporary = await mkdtemp(join(tmpdir(), 'campus-browser-'));
let browser;
try {
  await bundleCampus(join(temporary, 'build'));
  const assets = await openCampusAssets(join(temporary, 'build'));
  browser = await chromium.launch({ executablePath: runner, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const full = await journey(browser, assets, join(temporary, 'full.json'), 'full');
  const split = await journey(browser, assets, join(temporary, 'split.json'), 'split');
  validateRuns(full, split);
  console.log(JSON.stringify({ chromium: browser.version(), network: weakMobile, full: report(full), split: report(split),
    splitLobbyScriptBudget: { bytes: split.initial.scriptTransfer, limit: 8 * 1024 },
    checked: ['冷开门厅只读与余位', '合成身份进入与办理时核对', '退出后迟到票据不入门厅', '原票改约与重启读取', '交班表和下载'] }, null, 2));
} finally {
  if (browser) await browser.close();
  await rm(temporary, { recursive: true, force: true });
}
