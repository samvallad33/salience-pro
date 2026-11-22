import { test, expect } from '@playwright/test';

test.use({
  reducedMotion: 'reduce',
  launchOptions: { args: ['--disable-gpu', '--disable-software-rasterizer'] },
});

test.describe('Stara Production Web App — Exhaustive Click-Every-Button E2E', () => {
  test('exercises Onboarding, Orientation, Talk, RSB Cinema, AI Chooser (BYOK/Ollama/WebGPU), Uncapped Import, Universe, Connections, Settings, Pro, Chat Manager, and Mobile Viewport with zero page errors', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const pageErrors: string[] = [];
    page.on('pageerror', err => pageErrors.push(err.message));

    await page.route('**/api/pro/config', route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          available: true,
          activationAvailable: true,
          organization: 'org_stara',
          benefit: 'ben_pro',
          checkout: 'https://buy.polar.sh/polar_cl_test',
          portal: 'https://polar.sh/vestige/portal',
          api: 'https://api.polar.sh',
          sandbox: false,
        }),
      })
    );

    await page.goto('/?onboard=1&mode=instant');

    // 1. ONBOARDING STEP 0: Hero copy + Under-18 safety gate + Pro preview + Start Free
    const welcome = page.locator('section.welcome');
    await expect(welcome).toBeVisible();
    await expect(welcome.locator('h1')).toContainText('Search waits for you to remember.');
    await expect(welcome.locator('h1')).toContainText('Stara wakes up first.');
    await expect(welcome).toContainText(
      'Notes force you to guess what will matter someday. Search fails because you cannot look up what you forgot.'
    );
    await expect(welcome).toContainText(
      "Mention a friend's fear, an allergy, or a quiet boundary once. Months later, the second your plans collide with it, Stara pulls that exact moment back while your fingers are still on the keys."
    );

    // Under-18 flow & Back
    await welcome.getByRole('button', { name: /under 18/i }).click();
    await expect(welcome).toContainText('Vestige Companion is for adults.');
    await welcome.getByRole('button', { name: 'Back' }).click();
    await expect(welcome.locator('h1')).toContainText('Stara wakes up first.');

    // Pro preview from Step 0: confirm zero "25 memories" cap strings remain!
    await welcome.getByRole('button', { name: /Unlock Salience Pro/i }).click();
    await expect(welcome.locator('section.pro')).toContainText(
      '5 Retroactive Salience Ignition moments',
      { timeout: 10000 }
    );
    await expect(welcome).not.toContainText('25 memories');
    await welcome.getByRole('button', { name: 'Start with Free instead' }).click();

    // Verify Step 1 loaded, test Back -> Step 0 -> Start Free -> Step 1!
    await expect(welcome.locator('#ob-name')).toBeVisible();
    await welcome.getByRole('button', { name: 'Back' }).click();
    await welcome.getByRole('button', { name: /Start Free/i }).click();
    await expect(welcome.locator('#ob-name')).toBeVisible();
    await welcome.locator('#ob-name').fill('Sam');
    await welcome.getByRole('button', { name: 'Yes, remember them' }).click();
    await welcome.getByRole('button', { name: 'Continue' }).click();

    // Step 2 -> Start fresh
    await expect(welcome.locator('h1')).toContainText('Where should we start, Sam?');
    await welcome.getByRole('button', { name: /Start fresh/i }).click();
    await expect(welcome).toBeHidden();

    // 2. ORIENTATION OVERLAY (if rendered on desktop width)
    const orientSkip = page.locator('.orient').getByRole('button', { name: 'Skip' });
    if (await orientSkip.isVisible({ timeout: 2500 }).catch(() => false)) {
      await page.locator('.orient').getByRole('button', { name: 'Next' }).click();
      await orientSkip.click();
    }
    await expect(page.locator('.orient')).toBeHidden();

    // 3. VESTIGE MENU: Off-the-record toggle + Choose your AI (WebAi unlocked!)
    const menuBtn = page.locator('nav').getByRole('button', { name: /^Vestige/ });
    await menuBtn.click();
    const menuPanel = page.getByRole('menu', { name: 'Vestige' });
    await expect(menuPanel).toBeVisible();

    // Off the record -> banner -> remember again
    await menuPanel.getByRole('menuitemcheckbox', { name: /Off the record/i }).click();
    await expect(page.locator('.offrecord')).toContainText('Off the record');
    await page.locator('.offrecord').getByRole('button', { name: 'remember again' }).click();
    await expect(page.locator('.offrecord')).toBeHidden();

    // Choose your AI from Menu -> opens WebAi inside Talk!
    await menuBtn.click();
    await menuPanel.getByRole('menuitem', { name: /Choose your AI/i }).click();
    const aiAside = page.getByRole('complementary', { name: 'Choose your AI' });
    await expect(aiAside).toBeVisible();
    await expect(aiAside).toContainText('Stara Voice Engine · Gemma 4 26B');
    await expect(aiAside).toContainText('Bring Your Own Key (BYOK)');
    await expect(aiAside).toContainText('Local Ollama / LM Studio');
    await expect(aiAside).toContainText('In-Browser Models');
    await aiAside.getByRole('button', { name: 'Groq', exact: true }).click();
    await aiAside.getByRole('button', { name: 'OpenRouter', exact: true }).click();
    await aiAside.getByRole('button', { name: /Use Free OpenRouter Model/i }).click();
    await aiAside.getByRole('button', { name: 'close' }).click();
    await expect(aiAside).toBeHidden();

    // 4. TALK + INSTANT RUST WASM MEMORY + RSB RECALL + UNDO + CINEMA PREVIEW
    const composer = page.locator('textarea[data-stara-compose]');
    await composer.fill('My sister Maya has a severe peanut allergy and carries an EpiPen.');
    await page.locator('form.composer button[type="submit"]').click();

    const firstUserBubble = page.locator('article.user').first();
    await expect(firstUserBubble.locator('.chip.lead')).toHaveText('remembered', { timeout: 10000 });
    await expect(firstUserBubble).toContainText('Maya');

    // Second turn collides with Maya's peanut allergy -> deterministic RSB came_back!
    await composer.fill('Planning dinner with Maya tonight and thinking about peanut satay.');
    await page.locator('form.composer button[type="submit"]').click();

    await expect(page.locator('article.reply').nth(1)).toBeVisible({ timeout: 10000 });
    const cameBackBtn = page.locator('button.cameback').first();
    await expect(cameBackBtn).toBeVisible();
    await cameBackBtn.click();
    await expect(page.locator('ol.goldline')).toBeVisible();

    // Test RSB Cinema Center-Stage Takeover + Skip button
    await page.evaluate(() => {
      (window as any).__staraPreviewRsb?.('alert');
    });
    const cinemaCard = page.locator('.rsb-cinema-card');
    if (await cinemaCard.isVisible({ timeout: 1500 }).catch(() => false)) {
      const skipBtn = cinemaCard.getByRole('button', { name: 'Skip' });
      if (await skipBtn.isVisible().catch(() => false)) {
        await skipBtn.click();
      }
    }

    // Chat Details + Chat Manager (New chat, All chats, Rename, Pin)
    await page.locator('details.chat-details summary').click();
    await expect(page.locator('.details-body')).toContainText('memories (unlimited)');
    await expect(page.locator('.details-body')).not.toContainText('25 memories');
    await page.locator('.details-body').getByRole('button', { name: /all chats/i }).click();
    await expect(page.locator('section.chats')).toBeVisible();
    await page.locator('section.chats').getByRole('button', { name: 'pin' }).first().click();
    await page.locator('section.chats').getByRole('button', { name: 'rename' }).first().click();
    await page.locator('.renameform input').fill('Maya Dinner Safety');
    await page.locator('.renameform').getByRole('button', { name: 'save' }).click();
    await expect(page.locator('section.chats')).toContainText('Maya Dinner Safety');
    await page.locator('section.chats').getByRole('button', { name: 'back to the chat' }).click();

    // 5. BRING YOUR MEMORIES HOME (UNCAPPED FREE STRATA IMPORT > 25 ITEMS!)
    await menuBtn.click();
    await page.getByRole('menuitem', { name: /Bring your memories home/i }).click();
    const importDialog = page.getByRole('dialog', { name: 'Bring your memories home' });
    await expect(importDialog).toBeVisible();

    await importDialog.locator('label.consent input[type="checkbox"]').check();
    const jsonlLines = Array.from({ length: 28 }, (_, idx) =>
      JSON.stringify({
        id: `mem-import-e2e-${String(idx).padStart(4, '0')}`,
        content: `Imported life memory #${idx + 1}: hiked Mount Rainier trail ${idx + 1} with Leo.`,
        tags: ['person:Leo', 'place:Rainier'],
        created_at: '2024-07-15T10:00:00Z',
        node_type: 'event',
      })
    ).join('\n');

    await importDialog.locator('label.file input[type="file"]').setInputFiles({
      name: 'life-strata-28.jsonl',
      mimeType: 'application/json',
      buffer: Buffer.from(jsonlLines, 'utf-8'),
    });

    await expect(importDialog).toContainText('28 original excerpts', { timeout: 10000 });
    await expect(importDialog).toContainText('100% free and uncapped');
    await expect(importDialog).not.toContainText('Free holds 25 active memories');

    // Verify BLAKE3 vault integrity button
    await importDialog.getByRole('button', { name: 'Verify unchanged original' }).click();
    await expect(importDialog).toContainText('matches its BLAKE3 fingerprint');

    // Select page & commit into active memory, then verify batch rollback + restore!
    await importDialog.getByRole('button', { name: 'Select this page' }).click();
    await importDialog
      .getByRole('button', { name: 'Add selected excerpts to active memory' })
      .click();
    await expect(importDialog).toContainText('This selection is indexed.', { timeout: 15000 });
    await importDialog.getByRole('button', { name: 'Roll back this imported batch' }).click();
    await expect(
      importDialog.getByRole('button', { name: 'Restore imported batch to active memory' })
    ).toBeVisible();
    await importDialog.getByRole('button', { name: 'Restore imported batch to active memory' }).click();
    await expect(
      importDialog.getByRole('button', { name: 'Roll back this imported batch' })
    ).toBeVisible();
    await importDialog.locator('button.x').click();
    await expect(importDialog).toBeHidden();

    // 6. UNIVERSE TAB (Overview, Explore search, Activity)
    await page.locator('nav').getByRole('button', { name: /^Universe/ }).click();
    await expect(page.getByRole('tablist', { name: 'Your universe' })).toBeVisible();
    await page.getByRole('tab', { name: 'Explore' }).click();
    await page.locator('#memory-search').fill('Rainier');
    await expect(page.locator('aside.drift')).toContainText('Mount Rainier');
    await page.getByRole('tab', { name: 'Activity' }).click();
    await expect(page.locator('aside.drift')).toContainText('What came back');

    // 7. CONNECTIONS TAB -> Choose your AI button works on Web!
    await page.locator('nav').getByRole('button', { name: 'Connections' }).click();
    await expect(page.locator('main.connections')).toContainText('Your AIs');
    await page.locator('main.connections').getByRole('button', { name: 'Choose your AI' }).click();
    await expect(page.getByRole('complementary', { name: 'Choose your AI' })).toBeVisible();
    await page
      .getByRole('complementary', { name: 'Choose your AI' })
      .getByRole('button', { name: 'close' })
      .click();

    // 8. SETTINGS DIALOG: Tone, Length, Avoid list, Your AI, Motion, Plan copy
    await page.locator('nav button.gear').click();
    const settingsDialog = page.getByRole('dialog', { name: 'Settings' });
    await expect(settingsDialog).toBeVisible();
    await expect(settingsDialog).toContainText('Your AI');
    await expect(settingsDialog).toContainText('memories saved (unlimited)');
    await expect(settingsDialog).not.toContainText('25 memories');

    await settingsDialog.getByRole('button', { name: 'Calm' }).click();
    await settingsDialog.getByRole('button', { name: 'Short' }).click();
    await settingsDialog.getByLabel('Something not to bring up').fill('work on weekends');
    await settingsDialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(settingsDialog.locator('ul.avoid')).toContainText('work on weekends');
    await settingsDialog.getByRole('button', { name: 'Allow work on weekends again' }).click();
    await settingsDialog.getByRole('button', { name: 'Reduced' }).click();
    await settingsDialog.locator('button.x').click();
    await expect(settingsDialog).toBeHidden();

    // 9. SALIENCE PRO DIALOG
    await menuBtn.click();
    await page.getByRole('menuitem', { name: 'Salience Pro' }).click();
    const proDialog = page.getByRole('dialog', { name: 'Salience Pro' });
    await expect(proDialog).toBeVisible();
    await expect(proDialog).toContainText('unlimited on device');
    await expect(proDialog).not.toContainText('Free gives you 25 memories');
    await proDialog.locator('button.x').click();
    await expect(proDialog).toBeHidden();

    // 10. MOBILE VIEWPORT (390x844) ZERO HORIZONTAL OVERFLOW
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);

    expect(pageErrors).toEqual([]);
  });
});
