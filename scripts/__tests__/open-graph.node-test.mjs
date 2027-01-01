import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

test('Open Graph tags override the page title and preserve thumbnail dimensions', async () => {
  // Resolve the scraper through PKC so the test follows the dependency that uses domutils.
  const fromPkc = createRequire(import.meta.resolve('@pkcprotocol/pkc-js'));
  const scrape = fromPkc('open-graph-scraper');
  const { result } = await scrape({
    html: `<html><head>
      <title>Fallback</title>
      <meta property="og:title" content="Project &amp; tools">
      <meta property="og:image" content="https://example.org/preview.png">
      <meta property="og:image:width" content="1200">
      <meta property="og:image:height" content="630">
    </head></html>`,
  });
  assert.equal(result.ogTitle, 'Project & tools');
  assert.equal(result.ogImage[0].url, 'https://example.org/preview.png');
  assert.equal(Number(result.ogImage[0].width), 1200);
  assert.equal(Number(result.ogImage[0].height), 630);
});
