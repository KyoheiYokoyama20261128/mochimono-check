/**
 * 自分で描いた車両（SVG）を、背景が透明な PNG にする（docs/vehicles.md）。
 *   node scripts/render_svg.cjs <入力.svg> <出力.png>
 */
const fs = require('node:fs');
const { chromium } = require('@playwright/test');

(async () => {
  const [, , input, output] = process.argv;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 800, height: 300 } });
  await page.setContent(`<body style="margin:0;background:transparent">${fs.readFileSync(input, 'utf8')}</body>`);
  await page.screenshot({ path: output, omitBackground: true });
  await browser.close();
})();
