// The stock application must remain usable with no Rust, mailboxes or SDK.
export async function runDisabled(page, { appOrigin, evidence }) {
  const unexpected = [];
  const ctx = page.context();
  await ctx.routeWebSocket('**/*', (ws) => ws.close());
  await ctx.route('**/*', (route) => {
    const url = route.request().url();
    if (/bitsocial_chat|native-dm-sdk|mail-client|\/m1\//.test(url)) unexpected.push('DM request');
    return url.startsWith(appOrigin + '/') ? route.continue() : route.abort();
  });
  for (const ui of ['modern', 'old']) {
    await page.goto(appOrigin + '/?ui=' + ui + '#/inbox');
    await page.locator('a[href$="/inbox/postreplies"]').first().waitFor();
    if (await page.locator('a[href$="/inbox/requests"],a[href$="/inbox/messages"]').count()) unexpected.push('DM tabs');
    await page.screenshot({ path: evidence + '/' + ui + '-disabled.png', animations: 'disabled' });
    for (const tab of ['messages', 'requests']) {
      await page.goto(appOrigin + '/#/inbox/' + tab);
      await page
        .getByRole('heading', { name: /page not found/i })
        .first()
        .waitFor();
      if (await page.getByText('Private messages', { exact: true }).count()) unexpected.push('private route');
      await page.locator('img[src*="/not-found/"]').waitFor({ state: 'detached' });
    }
    const touched = await page.evaluate(
      async () =>
        Object.keys(localStorage).some((key) => key.startsWith('seedit.dm.')) || (await indexedDB.databases()).some(({ name }) => name.startsWith('bitsocial-chat')),
    );
    if (touched) unexpected.push('DM storage');
  }
  return { passed: !unexpected.length, unexpected };
}
