// Simulate a deployment or connection change between loading Seedit and
// requesting the optional script. Public navigation must remain available.
export async function runInterrupted(page, { appOrigin, control, evidence }) {
  const interrupt = async (chunk) => {
    const reply = await page.request.post(appOrigin + '/fixture', {
      headers: { 'x-fixture': control },
      data: { op: 'download', chunk },
    });
    if (!reply.ok()) throw new Error('Could not control the test download');
    return reply.json();
  };
  const results = [];
  for (const [ui, chunk] of [
    ['modern', 'dm-runtime'],
    ['old', 'direct-messages'],
  ]) {
    const ctx = await page
      .context()
      .browser()
      .newContext({ locale: 'en-US', colorScheme: 'dark', serviceWorkers: 'block', viewport: { width: 375, height: 812 } });
    try {
      await ctx.routeWebSocket('**/*', (ws) => ws.close());
      const tab = await ctx.newPage();
      const row = { ui, chunk, failedRequest: false, pageErrors: 0 };
      tab.on('pageerror', () => row.pageErrors++);
      await interrupt(chunk);
      await tab.goto(appOrigin + '/?ui=' + ui + '#/inbox');
      const replies = tab.locator('a[href$="/inbox/postreplies"]').first();
      await replies.waitFor();
      await tab.locator('a[href$="/inbox/messages"]').first().click();
      const reload = tab.getByRole('button', { name: /refresh the page to update/i });
      await reload.waitFor({ timeout: 5000 }).catch(() => {});
      row.recoverable = await reload.isVisible();
      row.touchHeight = (await reload.boundingBox({ timeout: 1000 }).catch(() => null))?.height;
      row.publicInbox = await replies.isVisible();
      row.failedRequest = (await interrupt('')) > 0;
      if (row.publicInbox && row.recoverable) {
        await tab.locator('body.dark').waitFor();
        await tab.screenshot({ path: evidence + '/' + ui + '-interrupted.png', animations: 'disabled' });
        await replies.click();
        await tab.waitForURL(/postreplies$/);
        await tab.locator('a[href$="/inbox/messages"]').first().click();
        const loaded = tab.waitForEvent('load', { timeout: 10000 });
        await reload.click();
        await loaded;
        const panel = tab.getByRole('region', { name: 'Private messages' });
        await panel
          .getByLabel('Invitation code')
          .or(reload)
          .first()
          .waitFor({ timeout: 8000 })
          .catch(() => {});
        row.restored = await panel.getByLabel('Invitation code').isVisible();
      }
      results.push(row);
    } finally {
      await ctx.close();
    }
  }
  return { passed: results.every((row) => row.failedRequest && !row.pageErrors && row.restored && row.touchHeight >= 44), results };
}
