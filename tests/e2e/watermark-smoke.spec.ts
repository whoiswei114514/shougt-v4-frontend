import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { inspectSegmentedSvgs } from './watermark-checks';
import { keyCounter, saveKeyCounter } from './key-counters';

const work = process.env.SHOUGT_UI_WORK!;
const fixture = JSON.parse(fs.readFileSync(path.join(work, 'fixture.json'), 'utf8'));
const counterPath = path.join(work, 'webauthn-counter.json');
let latestCounter = fs.existsSync(counterPath)
  ? Math.max(fixture.root.sign_count, JSON.parse(fs.readFileSync(counterPath, 'utf8')))
  : fixture.root.sign_count;

async function localOnly(context: BrowserContext) {
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (['localhost', '127.0.0.1', 'privileged.localhost'].includes(url.hostname) && Number(url.port) >= 10000) {
      return route.continue();
    }
    return route.abort();
  });
}

async function authenticator(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'usb',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  const rootCredential = {
    credentialId: fixture.root.credential_id,
    isResidentCredential: true,
    rpId: 'localhost',
    privateKey: fixture.root.private_key,
    userHandle: Buffer.from(String(fixture.root.user_id)).toString('base64'),
    signCount: latestCounter,
  };
  await cdp.send('WebAuthn.addCredential', { authenticatorId, credential: rootCredential });
  cdp.on('WebAuthn.credentialAsserted', ({ credential }) => {
    if (credential.credentialId === fixture.root.credential_id) {
      latestCounter = Math.max(latestCounter, credential.signCount);
      fs.writeFileSync(counterPath, JSON.stringify(latestCounter));
    }
  });
  await page.exposeFunction('__syncTestKey', async () => {
    await cdp.send('WebAuthn.removeCredential', { authenticatorId, credentialId: fixture.root.credential_id });
    await cdp.send('WebAuthn.addCredential', {
      authenticatorId,
      credential: { ...rootCredential, signCount: latestCounter },
    });
  });
  await page.addInitScript(() => {
    const get = navigator.credentials.get.bind(navigator.credentials);
    navigator.credentials.get = async options => {
      await (window as any).__syncTestKey();
      return get(options);
    };
  });
}

async function installKeyFor(page: Page, key: any) {
  let counter = keyCounter(key);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'usb',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  const cred = {
    credentialId: key.credential_id,
    isResidentCredential: true,
    rpId: 'localhost',
    privateKey: key.private_key,
    userHandle: Buffer.from(String(key.user_id)).toString('base64'),
    signCount: counter,
  };
  await cdp.send('WebAuthn.addCredential', { authenticatorId, credential: cred });
  cdp.on('WebAuthn.credentialAsserted', ({ credential }) => {
    if (credential.credentialId === key.credential_id) {
      counter = Math.max(counter, credential.signCount);
      saveKeyCounter(key, counter);
    }
  });
  await page.exposeFunction('__syncCustomTestKey', async () => {
    await cdp.send('WebAuthn.removeCredential', { authenticatorId, credentialId: key.credential_id });
    await cdp.send('WebAuthn.addCredential', { authenticatorId, credential: { ...cred, signCount: counter } });
  });
  await page.addInitScript(() => {
    const get = navigator.credentials.get.bind(navigator.credentials);
    navigator.credentials.get = async options => {
      await (window as any).__syncCustomTestKey();
      return get(options);
    };
  });
}

async function loginRootWithKey(page: Page) {
  await page.goto('http://localhost:15173/login/');
  await page.getByPlaceholder('你的瓜田账号').fill(fixture.root.username);
  await page.getByRole('button', { name: '使用安全密钥或通行密钥登录' }).click();
  await expect(page.getByRole('heading', { name: '再确认一次，是你本人' })).toBeVisible();
  await page.locator('.auth-panel input[type=password]').fill(fixture.root.password);
  await page.getByRole('button', { name: '确认并继续' }).click();
  await expect(page).toHaveURL('http://localhost:15173/');
}

function querySqliteAuditCount(actionName: string, objectType?: string): number {
  const consoleApp = path.resolve('../shougt-sa');
  const python = path.join(consoleApp, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const dbPath = path.join(work, 'ui.sqlite3');
  const script = objectType
    ? 'import sqlite3,sys; conn=sqlite3.connect(sys.argv[1]); ' +
      'cur=conn.execute("SELECT COUNT(*) FROM gt_admin_adminauditlog WHERE action=? AND object_type=?", (sys.argv[2], sys.argv[3])); ' +
      'print(cur.fetchone()[0])'
    : 'import sqlite3,sys; conn=sqlite3.connect(sys.argv[1]); ' +
      'cur=conn.execute("SELECT COUNT(*) FROM gt_admin_adminauditlog WHERE action=?", (sys.argv[2],)); ' +
      'print(cur.fetchone()[0])';
  const args = objectType ? ['-c', script, dbPath, actionName, objectType] : ['-c', script, dbPath, actionName];
  const result = spawnSync(python, args, {
    cwd: consoleApp,
    encoding: 'utf8',
    windowsHide: true,
  });
  expect(result.status, result.stderr).toBe(0);
  return Number.parseInt(result.stdout.trim(), 10);
}

async function copyProbeText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.createElement('p');
    probe.id = 'wm-copy-probe';
    probe.textContent = '普通测试文本';
    document.body.append(probe);
    try {
      const selection = getSelection()!;
      const range = document.createRange();
      range.setStart(probe.firstChild!, 0);
      range.setEnd(probe.firstChild!, 4);
      selection.removeAllRanges();
      selection.addRange(range);
      const transfer = new DataTransfer();
      probe.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: transfer }));
      selection.removeAllRanges();
      return transfer.getData('text/plain') || '';
    } finally {
      probe.remove();
    }
  });
}

test('ordinary users and non-admin scenarios never receive watermarks or segmented SVGs', async ({ page, context, browser }) => {
  await localOnly(context);
  const errors: string[] = [];
  const watermarkRequests: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (/\/api\/security\/watermark(?:-tamper)?\//.test(request.url())) {
      watermarkRequests.push(`${request.method()} ${request.url()}`);
    }
  });

  await page.goto('/login/');
  await page.getByText('密码', { exact: true }).first().click();
  await page.getByPlaceholder('你的瓜田账号').fill(fixture.normal.username);
  await page.getByPlaceholder('请输入密码').fill(fixture.normal.password);
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await expect(page).toHaveURL('http://localhost:15173/');

  const ordinaryRoutes = [
    '/',
    `/article/${fixture.pin_post.id}/`,
    '/settings/?tab=security',
    '/settings/?tab=role',
    '/settings/?tab=privacy',
    `/admin/post/${fixture.pin_post.id}/`,
  ];

  for (const route of ordinaryRoutes) {
    await page.goto(route);
    await expect(page.locator('#nprogress')).toHaveCount(0);
    await expect(page.locator('[data-shou-watermark-layer]')).toHaveCount(0);
    await expect(page.locator('[data-shou-text-mark]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '下载带溯源的截图' })).toHaveCount(0);
    expect(await inspectSegmentedSvgs(page.locator('body'))).toEqual([]);
    const copied = await copyProbeText(page);
    expect(copied).not.toMatch(/[\u2063\u200b\u200c]/);
    if (route.startsWith('/admin/post/')) {
      await expect(page.locator('body')).not.toContainText('[object Object]');
      await expect(page.locator(`a[href*="/admin/role/"]`).first()).toBeVisible();
    }
  }

  expect(watermarkRequests).toEqual([]);

  const apiAudit = await page.evaluate(async postId => {
    const raw = localStorage.getItem('persistStorage') || sessionStorage.getItem('__default__');
    const auth = raw ? JSON.parse(raw).authorization : null;
    const bearer =
      btoa(JSON.stringify(auth.payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') + '.' + auth.signature;
    const headers = { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' };
    const [infoRes, postRes, wmRes, tamperRes, versionRes] = await Promise.all([
      fetch('/api/user/info/', { headers }),
      fetch('/api/post/', { headers }),
      fetch('/api/security/watermark/', { headers }),
      fetch('/api/security/watermark-tamper/', { method: 'POST', headers, body: JSON.stringify({ reasons: ['test'] }) }),
      fetch(`/api/admin/post/${postId}/version/1/`, { headers }),
    ]);
    const infoJson = await infoRes.json();
    const postText = await postRes.text();
    const versionText = await versionRes.text();
    return {
      watermarkId: infoJson.watermark_id,
      infoHasLayers: JSON.stringify(infoJson).includes('_wm_layers'),
      postHasLayers: postText.includes('_wm_layers'),
      versionHasLayers: versionText.includes('_wm_layers'),
      wmStatus: wmRes.status,
      tamperStatus: tamperRes.status,
    };
  }, fixture.pin_post.id);

  expect(apiAudit.watermarkId).toBe('');
  expect(apiAudit.infoHasLayers).toBe(false);
  expect(apiAudit.postHasLayers).toBe(false);
  expect(apiAudit.versionHasLayers).toBe(false);
  expect(apiAudit.wmStatus).toBe(403);
  expect(apiAudit.tamperStatus).toBe(403);
  expect(errors).toEqual([]);

  // Onboarding admin without admin_access must also never receive watermark runtime or watermark_id
  const onboardingContext = await browser.newContext();
  await localOnly(onboardingContext);
  const onboardingPage = await onboardingContext.newPage();
  const onboardingRequests: string[] = [];
  onboardingPage.on('request', request => {
    if (/\/api\/security\/watermark(?:-tamper)?\//.test(request.url())) {
      onboardingRequests.push(request.url());
    }
  });
  try {
    await installKeyFor(onboardingPage, fixture.unverified_admin);
    await onboardingPage.goto('http://localhost:15173/login/');
    await onboardingPage.getByPlaceholder('你的瓜田账号').fill(fixture.unverified_admin.username);
    await onboardingPage.getByRole('button', { name: '使用安全密钥或通行密钥登录' }).click();
    await onboardingPage.locator('.auth-panel input[type=password]').fill(fixture.unverified_admin.password);
    await onboardingPage.getByRole('button', { name: '确认并继续' }).click();
    await expect(onboardingPage).toHaveURL('http://localhost:15173/');
    await expect(onboardingPage.locator('[data-shou-watermark-layer]')).toHaveCount(0);
    await expect(onboardingPage.locator('[data-shou-text-mark]')).toHaveCount(0);
    await onboardingPage.goto('http://localhost:15173/settings/?tab=security');
    await expect(onboardingPage.locator('[data-shou-watermark-layer]')).toHaveCount(0);
    await expect(onboardingPage.locator('[data-shou-text-mark]')).toHaveCount(0);
    expect(onboardingRequests).toEqual([]);
  } finally {
    await onboardingContext.close();
  }
});

test('admin pages render randomized segmented SVGs, preserve VNode links, and clean up after leaving /admin/', async ({ page, context }) => {
  test.skip(fixture.certified_key, 'Run with the ordinary hardware trust profile.');
  await localOnly(context);
  await authenticator(page);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));

  await loginRootWithKey(page);

  await page.goto('/admin/user/');
  await expect(page.locator('[data-shou-watermark-layer="frequency"]')).toHaveAttribute('data-shou-watermark-version', '2');
  await expect(page.locator('[data-shou-watermark-layer]')).toHaveCount(4);
  await expect(page.locator('[data-shou-text-mark]').first()).toBeAttached();

  const pointerEvents = await page.locator('[data-shou-watermark-layer]').evaluateAll(els =>
    els.map(el => getComputedStyle(el).pointerEvents),
  );
  expect(pointerEvents.every(pe => pe === 'none')).toBe(true);

  await expect.poll(async () => (await inspectSegmentedSvgs(page.locator('tbody'))).map(s => s.text)).toContain(fixture.root.username);
  const initialSvgs = await inspectSegmentedSvgs(page.locator('tbody'));
  expect(initialSvgs.map(s => s.text)).toContain(fixture.normal.username);
  for (const svg of initialSvgs.filter(s => s.text.length >= 2)) {
    expect(svg.gCount).toBeGreaterThanOrEqual(2);
    expect(svg.rectCount).toBeGreaterThan(0);
    expect(svg.pathCount).toBeGreaterThanOrEqual(1);
    expect(svg.hasLeakAttr).toBe(false);
  }

  // Verify randomized splitting across reloads
  const baselineDomOrders = initialSvgs.filter(s => s.text.length >= 4).map(s => s.rawDomText).join('|');
  let sawDifferentDomOrder = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    await page.reload();
    await expect.poll(async () => (await inspectSegmentedSvgs(page.locator('tbody'))).map(s => s.text)).toContain(fixture.root.username);
    const nextSvgs = await inspectSegmentedSvgs(page.locator('tbody'));
    const nextDomOrders = nextSvgs.filter(s => s.text.length >= 4).map(s => s.rawDomText).join('|');
    if (nextDomOrders !== baselineDomOrders) {
      sawDifferentDomOrder = true;
      break;
    }
  }
  expect(sawDifferentDomOrder).toBe(true);

  // User detail segmented SVGs
  await page.goto(`/admin/user/${fixture.normal.user_id}/`);
  await expect.poll(async () => (await inspectSegmentedSvgs(page.locator('.admin-layout'))).map(s => s.text)).toContain(fixture.normal.username);

  // Role list & detail segmented SVGs
  await page.goto('/admin/role/');
  await expect.poll(async () => (await inspectSegmentedSvgs(page.locator('tbody'))).map(s => s.text)).toContain(fixture.normal.alternate_role_name);
  await page.goto(`/admin/role/${fixture.normal.alternate_role_id}/`);
  await expect.poll(async () => (await inspectSegmentedSvgs(page.locator('.admin-layout'))).map(s => s.text)).toContain(fixture.normal.alternate_role_name);

  // Post detail & Comment detail: verify segmented SVGs + intact VNode RouterLinks (zero [object Object])
  await page.goto(`/admin/post/${fixture.pin_post.id}/`);
  await expect.poll(async () => (await inspectSegmentedSvgs(page.locator('.admin-layout'))).map(s => s.text)).toContain(fixture.pin_post.title);
  await expect(page.locator('.admin-layout')).not.toContainText('[object Object]');
  await expect(page.locator('a[href*="/admin/role/"]').first()).toBeVisible();

  await page.goto(`/admin/comment/${fixture.privacy_audit.shared_comment}/`);
  await expect(page.locator('.admin-layout')).not.toContainText('[object Object]');
  await expect(page.locator('a[href*="/admin/user/"]').first()).toBeVisible();
  await expect(page.locator('a[href*="/admin/post/"]').first()).toBeVisible();

  // Navigate out of /admin/ -> watermarks must unmount cleanly
  for (const normalRoute of ['/', `/article/${fixture.pin_post.id}/`, '/settings/?tab=security']) {
    await page.goto(normalRoute);
    await expect(page.locator('[data-shou-watermark-layer]')).toHaveCount(0);
    await expect(page.locator('[data-shou-text-mark]')).toHaveCount(0);
    expect(await inspectSegmentedSvgs(page.locator('body'))).toEqual([]);
    const copied = await copyProbeText(page);
    expect(copied).not.toMatch(/[\u2063\u200b\u200c]/);
  }
  expect(errors).toEqual([]);
});

test('scrolling and responsive layout stay smooth without horizontal overflow on desktop and mobile', async ({ page, context }) => {
  test.skip(fixture.certified_key, 'Run with the ordinary hardware trust profile.');
  await localOnly(context);
  await authenticator(page);
  await loginRootWithKey(page);

  const routes = [
    '/',
    '/admin/user/',
    `/admin/user/${fixture.normal.user_id}/`,
    '/admin/role/',
    `/admin/post/${fixture.pin_post.id}/`,
  ];

  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    for (const route of routes) {
      await page.goto(route);
      await expect(page.locator('#nprogress')).toHaveCount(0);
      if (route.startsWith('/admin/')) {
        await expect(page.locator('[data-shou-watermark-layer]')).toHaveCount(4);
      }
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        scrollHeight: document.documentElement.scrollHeight,
        innerHeight: window.innerHeight,
      }));
      expect(metrics.scrollWidth, `Horizontal overflow on ${route} at ${viewport.width}px`).toBeLessThanOrEqual(metrics.innerWidth + 1);

      if (metrics.scrollHeight > metrics.innerHeight + 80) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.mouse.move(Math.floor(viewport.width / 2), Math.floor(viewport.height / 2));
        await page.mouse.wheel(0, 600);
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(20);
      }
    }
  }

  // Rapid unrelated class/style mutations on /admin/user/ must not fire tamper alerts
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/admin/user/');
  await expect(page.locator('[data-shou-watermark-layer="frequency"]')).toHaveAttribute('data-shou-watermark-version', '2');
  let tamperCalls = 0;
  page.on('request', req => {
    if (req.url().includes('/api/security/watermark-tamper/')) tamperCalls++;
  });
  await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.id = 'scroll-jank-probe';
    document.body.append(probe);
    for (let i = 0; i < 40; i++) {
      probe.className = i % 2 ? 'tick' : 'tock';
      probe.style.transform = `translateY(${i}px)`;
    }
    probe.remove();
  });
  await page.waitForTimeout(200);
  expect(tamperCalls).toBe(0);
});

test('main admin decoy tamper triggers silent audit without alerting or breaking segmented SVGs', async ({ page, context }) => {
  test.skip(fixture.certified_key, 'Run with the ordinary hardware trust profile.');
  await localOnly(context);
  await authenticator(page);
  await loginRootWithKey(page);

  await page.goto('/admin/user/');
  await expect(page.locator('[data-shou-watermark-layer="frequency"]')).toHaveAttribute('data-shou-watermark-version', '2');
  await expect.poll(async () => (await inspectSegmentedSvgs(page.locator('tbody'))).length).toBeGreaterThan(0);

  const beforeCount = querySqliteAuditCount('watermark_layer_tampered');
  const tamperResponsePromise = page.waitForResponse(
    res => res.url().includes('/api/security/watermark-tamper/') && res.request().method() === 'POST',
  );

  await page.evaluate(() => {
    const vis = document.querySelector<HTMLElement>('[data-shou-watermark-layer="visible"]');
    vis?.remove();
    const cov = document.querySelector<HTMLElement>('[data-shou-watermark-layer="covert"]');
    if (cov) cov.style.display = 'none';
  });

  const tamperResponse = await tamperResponsePromise;
  expect(tamperResponse.status()).toBe(200);
  const sentBody = tamperResponse.request().postDataJSON();
  expect(sentBody.reasons).toEqual(expect.arrayContaining(['removed:visible', 'hidden:covert']));

  // Silent behavior: decoy is not re-inserted, no modal/error banner pops up, segmented SVGs stay intact
  await page.waitForTimeout(300);
  await expect(page.locator('[data-shou-watermark-layer="visible"]')).toHaveCount(0);
  expect(await page.locator('[data-shou-watermark-layer="covert"]').evaluate(el => getComputedStyle(el).display)).toBe('none');
  await expect(page.locator('.arco-message:visible, .arco-modal-wrapper:visible')).toHaveCount(0);

  const intactSvgs = await inspectSegmentedSvgs(page.locator('tbody'));
  expect(intactSvgs.length).toBeGreaterThan(0);
  expect(intactSvgs.some(s => s.text === fixture.root.username && s.rectCount > 0 && s.pathCount >= 1)).toBe(true);

  expect(querySqliteAuditCount('watermark_layer_tampered')).toBeGreaterThan(beforeCount);
});

test('privileged mTLS console renders segmented SVGs, scrolls cleanly on desktop/mobile, toggles base edit, and silently logs decoy tamper', async ({ browser }) => {
  test.skip(fixture.certified_key, 'Run with the ordinary hardware trust profile.');
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1440, height: 1000 },
    clientCertificates: [
      {
        origin: 'https://privileged.localhost:18443',
        certPath: fixture.client_certificate,
        keyPath: fixture.client_key,
      },
    ],
  });
  await localOnly(context);
  const setups = new Map<Page, Promise<void>>();
  context.on('page', p => setups.set(p, authenticator(p)));

  try {
    const page = await context.newPage();
    await setups.get(page);
    await loginRootWithKey(page);
    await page.goto('http://localhost:15173/settings/?tab=security');

    const popup = context.waitForEvent('page');
    await page.getByRole('button', { name: '进入独立特权管理站' }).click();
    const consolePage = await popup;
    await setups.get(consolePage);
    const consoleErrors: string[] = [];
    consolePage.on('pageerror', err => consoleErrors.push(err.message));

    await expect(consolePage).toHaveURL(/https:\/\/privileged\.localhost:18443/);
    await expect(consolePage.locator('#workspace')).toBeVisible();
    await expect(consolePage.locator('[data-shou-watermark-layer="frequency"]')).toHaveAttribute('data-shou-watermark-version', '2');

    // Authorize browsing
    const approvalWindow = context.waitForEvent('page');
    await consolePage.getByRole('button', { name: '查找 / 浏览', exact: true }).click();
    const approval = await approvalWindow;
    await setups.get(approval);
    await expect(approval.getByRole('heading', { name: '确认这一次管理操作' })).toBeVisible();
    await approval.getByRole('button', { name: '验证安全密钥并授权' }).click();
    await expect(consolePage.locator('#session-badge')).toContainText('查看已授权');

    // Segmented SVGs in #users list
    await expect.poll(async () => (await inspectSegmentedSvgs(consolePage.locator('#users'))).map(s => s.text)).toContain(fixture.root.username);
    const userSvgs = await inspectSegmentedSvgs(consolePage.locator('#users'));
    expect(userSvgs.map(s => s.text)).toContain(fixture.normal.username);
    for (const svg of userSvgs.filter(s => s.text.length >= 2)) {
      expect(svg.gCount).toBeGreaterThanOrEqual(2);
      expect(svg.rectCount).toBeGreaterThan(0);
      expect(svg.pathCount).toBeGreaterThanOrEqual(1);
      expect(svg.hasLeakAttr).toBe(false);
    }

    // Select a user in Roles tab -> check #assignment-name segmented SVGs
    const firstRow = consolePage.locator('#users .user-row').first();
    await firstRow.getByRole('button', { name: '选择用户', exact: true }).click();
    await expect(consolePage.locator('#assignment')).toBeVisible();
    expect((await inspectSegmentedSvgs(consolePage.locator('#assignment-name'))).length).toBeGreaterThanOrEqual(2);

    // Open Profile tab -> verify .profile-svg-grid, collapsed .profile-edit-grid, and toggle behavior
    await firstRow.getByRole('button', { name: '查看档案', exact: true }).click();
    await expect(consolePage.locator('#profile-form')).toBeVisible();
    await expect(consolePage.locator('#profile-fields .profile-svg-grid')).toBeVisible();
    await expect(consolePage.locator('#profile-fields .profile-edit-grid')).toBeHidden();
    const profileSvgs = await inspectSegmentedSvgs(consolePage.locator('#profile-fields .profile-svg-grid'));
    expect(profileSvgs.length).toBeGreaterThanOrEqual(2);
    await consolePage.locator('#profile-fields .profile-edit-toggle').click();
    await expect(consolePage.locator('#profile-fields .profile-edit-grid')).toBeVisible();
    const usernameVal = await consolePage.locator('#field-username').inputValue();
    expect(usernameVal).not.toMatch(/[\u2063\u200b\u200c]/);
    await consolePage.locator('#profile-fields .profile-edit-toggle').click();
    await expect(consolePage.locator('#profile-fields .profile-edit-grid')).toBeHidden();

    // Check Verification & Logs tabs load without errors
    await consolePage.locator('nav button[data-page="verification"]').click();
    await consolePage.locator('#load-verifications').click();
    await expect(consolePage.locator('#page-verification')).toBeVisible();

    await consolePage.locator('nav button[data-page="logs"]').click();
    await consolePage.locator('#load-logs').click();
    await expect.poll(async () => (await inspectSegmentedSvgs(consolePage.locator('#logs'))).length).toBeGreaterThan(0);

    // Responsive check + scroll check on consolePage
    await consolePage.locator('nav button[data-page="roles"]').click();
    for (const vp of [
      { width: 1440, height: 1000 },
      { width: 390, height: 844 },
    ]) {
      await consolePage.setViewportSize(vp);
      const vpMetrics = await consolePage.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        userScrollOverflow: getComputedStyle(document.getElementById('users')!).overflowY,
      }));
      expect(vpMetrics.scrollWidth, `Console overflow at ${vp.width}px`).toBeLessThanOrEqual(vpMetrics.innerWidth + 1);
      expect(['auto', 'scroll']).toContain(vpMetrics.userScrollOverflow);
    }
    await consolePage.setViewportSize({ width: 1440, height: 1000 });

    // Silent decoy tamper on shougt-sa console
    const beforeConsoleTamper = querySqliteAuditCount('watermark_layer_tampered', 'console');
    const consoleTamperRes = consolePage.waitForResponse(
      res => res.url().includes('/api/watermark/tamper') && res.request().method() === 'POST',
    );
    await consolePage.evaluate(() => {
      document.querySelector('[data-shou-watermark-layer="visible"]')?.remove();
    });
    const res = await consoleTamperRes;
    expect(res.status()).toBe(200);
    await consolePage.waitForTimeout(300);
    await expect(consolePage.locator('[data-shou-watermark-layer="visible"]')).toHaveCount(0);
    await expect(consolePage.locator('#notice.visible')).toHaveCount(0);
    expect((await inspectSegmentedSvgs(consolePage.locator('#users'))).length).toBeGreaterThan(0);
    expect(querySqliteAuditCount('watermark_layer_tampered', 'console')).toBeGreaterThan(beforeConsoleTamper);
    expect(consoleErrors).toEqual([]);
  } finally {
    await context.close();
  }
});
