import puppeteer from 'puppeteer';

/**
 * Generates an A4 PDF Buffer from any HTML string using headless Puppeteer.
 */
export async function generatePdfFromHtml(htmlContent) {
  let browser = null;
  try {
    browser = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage();
    await page.setContent(htmlContent, { waitUntil: 'networkidle0' });
    const pdfBuffer = await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: {
        top: '12mm',
        right: '12mm',
        bottom: '12mm',
        left: '12mm',
      },
    });
    return pdfBuffer;
  } catch (err) {
    console.error('Failed to generate PDF with Puppeteer:', err);
    throw err;
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}
