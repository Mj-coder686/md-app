import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, extname, sep } from 'node:path';
import { chromium } from 'playwright-core';
import JSZip from 'jszip';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(process.env.READER_DIST || resolve(project, 'dist'));
const screenshots = resolve(process.env.READER_SCREENSHOTS || resolve(project, 'work/screenshots'));
await mkdir(screenshots, { recursive: true });
const executablePath = process.env.CHROME_PATH || [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium'
].find(existsSync);
if (!executablePath) throw new Error('Set CHROME_PATH to a Chrome/Chromium executable.');

function pdfFixture() {
  const objects = [null];
  const add = text => { objects.push(text); return objects.length - 1; };
  const catalog = add(''); // 1, filled below
  const pages = add(''); // 2
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds = [];
  for (let n = 0; n < 3; n++) {
    const stream = `BT /F1 24 Tf 40 700 Td (Offline PDF - page ${n + 1}) Tj ET\n0.${n + 2} 0.6 0.5 rg 40 350 300 250 re f\n`;
    const content = add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`);
    pageIds.push(add(`<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 420 800] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  const outlines = add(''); // filled below
  const chapter1 = add(`<< /Title (Chapter 1) /Parent ${outlines} 0 R /Dest [${pageIds[0]} 0 R /Fit] /Next 0 0 R >>`);
  const chapter3 = add(`<< /Title (Chapter 3) /Parent ${outlines} 0 R /Dest [${pageIds[2]} 0 R /Fit] >>`);
  objects[chapter1] = `<< /Title (Chapter 1) /Parent ${outlines} 0 R /Dest [${pageIds[0]} 0 R /Fit] /Next ${chapter3} 0 R >>`;
  objects[outlines] = `<< /Type /Outlines /First ${chapter1} 0 R /Last ${chapter3} 0 R /Count 2 >>`;
  objects[pages] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count 3 >>`;
  objects[catalog] = `<< /Type /Catalog /Pages ${pages} 0 R /Outlines ${outlines} 0 R >>`;
  let output = '%PDF-1.4\n'; const offsets = [0];
  for (let n = 1; n < objects.length; n++) { offsets.push(Buffer.byteLength(output)); output += `${n} 0 obj\n${objects[n]}\nendobj\n`; }
  const xref = Buffer.byteLength(output);
  output += `xref\n0 ${objects.length}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(output);
}

async function wordFixture() {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/styles.xml', '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style></w:styles>');
  zip.file('word/_rels/document.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/picture.png"/></Relationships>');
  zip.file('word/media/picture.png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8e8AAAAASUVORK5CYII=', 'base64'));
  const paragraphs = Array.from({ length: 45 }, (_, n) => `<w:p><w:r><w:t>第 ${n + 1} 段：离线阅读测试。手机上可以调整字号，关闭后接着阅读。</w:t></w:r></w:p>`).join('');
  zip.file('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>手机上的 Word 阅读</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>功能</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>离线</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p><w:r><w:drawing><wp:inline><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId1"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>${paragraphs}<w:sectPr/></w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function xlsxFixture() {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  zip.file('xl/workbook.xml', '<workbook/>');
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function replaceEditorContent(page, content) {
  await page.locator('#markdown-editor-input').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(content);
}

const state = page => page.evaluate(() => JSON.parse(localStorage.getItem('md-reader-state-v2')));
const docByName = (page, name) => page.evaluate(name => JSON.parse(localStorage.getItem('md-reader-state-v2')).documents.find(doc => doc.name === name), name);

const browser = await chromium.launch({ executablePath, headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN' });
  context.setDefaultTimeout(15000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const errors = [], external = [];
  context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') { external.push(url.href); await route.abort(); return; }
    const path = decodeURIComponent(url.pathname);
    if (path === '/setup') { await route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Setup</title>' }); return; }
    const file = resolve(dist, `.${path === '/' ? '/index.html' : path}`);
    if (!file.startsWith(dist + sep)) throw new Error('Invalid asset path');
    if (path === '/favicon.ico') { await route.fulfill({ status: 204 }); return; }
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
    try {
      await route.fulfill({ body: await readFile(file), contentType: types[extname(file)] || 'application/octet-stream' });
    } catch { errors.push(`Missing packaged asset ${path}`); await route.fulfill({ status: 404 }); }
  });
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:49321/setup');

  /* ---------- 1. Legacy v1 data migration & Markdown ---------- */
  const legacyContent = '# 原来的 MD\n\n| 功能 | 状态 |\n| --- | --- |\n| 保留文档 | 正常 |\n\n数学公式：$E=mc^2$\n\n```javascript\nconsole.log("offline");\n```\n\n' + '旧文档继续阅读。\n\n'.repeat(100);
  await page.evaluate(async content => {
    const doc = { id: 'legacy-md', name: '原来的文档.md', content, createdAt: '2026-09-05T00:00:00Z', updatedAt: '2026-09-05T00:00:00Z' };
    localStorage.setItem('md-reader-state-v1', JSON.stringify({ documents: [{ ...doc, content: undefined }], currentId: doc.id, settings: { theme: 'paper', fontSize: null, fontStyle: 'sans', lineWidth: 'narrow' } }));
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('md-reader-documents', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('documents', { keyPath: 'id' });
      request.onsuccess = () => {
        const db = request.result; const tx = db.transaction('documents', 'readwrite');
        tx.objectStore('documents').put(doc); tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => reject(tx.error);
      };
    });
  }, legacyContent);
  await context.setOffline(true);
  await page.goto('http://127.0.0.1:49321/');
  console.log('Checking legacy migration & Markdown…');
  await page.waitForSelector('.library-shell');
  assert.equal(await page.locator('.doc-open[data-open-doc="legacy-md"] .badge-md b').textContent(), 'MD');
  assert.equal(await page.locator('.nav-title h1').textContent(), '文档');
  assert.equal(await page.locator('.nav-title .brand-sub').textContent(), '轻阅');
  const migrated = await state(page);
  assert.equal(migrated.version, 2);
  assert.equal(migrated.documents.length, 1);
  assert.equal(migrated.documents[0].category, 'md');
  assert.equal(migrated.documents[0].sizeBytes > 0, true);
  assert.equal(migrated.documents[0].progress.zoom ?? 1, 1);
  assert.ok(await page.evaluate(() => localStorage.getItem('md-reader-state-v1')), 'v1 backup must be preserved');
  assert.equal(await page.locator('.chips-fade').count(), 1, 'Right fade mask on category chips');

  await page.click('.doc-open[data-open-doc="legacy-md"]');
  await page.waitForSelector('#markdown-body .katex');
  assert.equal(await page.locator('#markdown-body table').count(), 1);
  assert.equal(await page.locator('#markdown-body pre code.hljs').count(), 1);
  await page.click('[data-text-zoom="1"]');
  await page.evaluate(() => window.scrollTo(0, 1200));
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('md-reader-state-v2')).documents.find(doc => doc.id === 'legacy-md').progress.scrollY > 1000);
  await page.click('[data-view="library"]');
  await page.reload();
  await page.click('.doc-open[data-open-doc="legacy-md"]');
  console.log('Checking saved MD position…');
  await page.waitForFunction(() => window.scrollY > 1000);
  assert.equal(await page.locator('[data-text-size]').textContent(), '125%');
  await page.click('[data-action="toggle-mode"]');
  const editedContent = legacyContent + '\nTODO: 立即应用\n\n保留 MD 编辑功能。';
  await replaceEditorContent(page, editedContent);
  await page.keyboard.press('Control+Home');
  await page.waitForFunction(() => document.querySelectorAll('#markdown-editor .cm-md-heading').length > 0);
  console.log('Checking live preview and regex rules…');
  assert.ok(await page.locator('#markdown-editor .cm-md-heading').count() > 0, 'Live preview must render headings');
  assert.ok(await page.locator('#markdown-editor .cm-md-marker-hidden').count() > 0, 'Live preview must hide markers outside the cursor line');
  const headingLine = page.locator('.cm-line').filter({ hasText: '原来的 MD' }).first();
  await headingLine.click();
  assert.equal(await headingLine.locator('.cm-md-marker-hidden').count(), 0, 'The cursor line must expose Markdown markers');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  assert.ok(await headingLine.locator('.cm-md-marker-hidden').count() > 0, 'Moving the cursor must hide markers again');
  await page.click('[data-action="editor-mode"][data-editor-mode="source"]');
  assert.equal(await page.locator('#markdown-editor .cm-md-marker-hidden').count(), 0, 'Source mode must expand every syntax marker');
  assert.ok(await page.locator('#markdown-editor .cm-md-marker-source').count() > 0, 'Source mode must highlight matched syntax boundaries');
  await page.click('[data-action="editor-mode"][data-editor-mode="live"]');
  await page.click('[data-action="regex-settings"]');
  await page.waitForSelector('.regex-sheet');
  const defaultRuleCount = await page.locator('.regex-rule').count();
  assert.ok(defaultRuleCount >= 9, 'Built-in Markdown regex rules must be editable');
  await page.locator('[data-add-rule]').click();
  const newRule = page.locator('[data-rule-row]').last();
  await newRule.locator('[data-rule-name]').fill('待办标记');
  await newRule.locator('[data-rule-style]').selectOption('bold');
  await newRule.locator('[data-rule-pattern]').fill('(?<mark>TODO:)(?<content>.*)');
  await page.locator('[data-save-rules]').click();
  await page.waitForSelector('.regex-sheet', { state: 'detached' });
  await page.waitForFunction(expected => JSON.parse(localStorage.getItem('md-reader-state-v2')).markdownRules.length === expected, defaultRuleCount + 1);
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+End');
  await page.waitForFunction(() => [...document.querySelectorAll('.cm-line')].some(line => line.textContent.includes('立即应用') && line.querySelector('.cm-md-bold')));
  await page.click('[data-view="library"]');
  await page.waitForSelector('.doc-list');
  await page.reload();
  await page.click('.doc-open[data-open-doc="legacy-md"]');
  await page.waitForFunction(() => document.querySelector('#markdown-body')?.textContent.includes('保留 MD 编辑功能。'));
  await page.click('[data-view="library"]');

  /* ---------- 2. PDF with outline ---------- */
  const pdf = { name: '离线电子书.pdf', mimeType: 'application/pdf', buffer: pdfFixture() };
  console.log('Checking PDF…');
  await page.setInputFiles('#file-input', pdf);
  await page.waitForFunction(() => document.querySelector('.pdf-message')?.hidden && document.querySelector('[data-pdf-count]')?.textContent === '/ 3').catch(async error => {
    console.error('PDF compatibility failure:', await page.locator('.pdf-message').textContent(), 'pages:', await page.locator('[data-pdf-count]').textContent());
    throw error;
  });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('md-reader-state-v2')).documents.find(doc => doc.name === '离线电子书.pdf').pageCount === 3);
  assert.ok(await page.locator('.pdf-sheet canvas').evaluate(canvas => {
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 220 && pixels[i + 3] > 0) return true;
    return false;
  }), 'PDF must contain rendered pixels, not just a page count');
  await page.waitForSelector('[data-action="pdf-outline"]:not([hidden])');
  await page.click('[data-action="pdf-outline"]');
  await page.waitForSelector('.sheet-list-item');
  assert.deepEqual(await page.locator('.sheet-list-item').allTextContents(), ['1Chapter 1', '3Chapter 3']);
  await page.locator('.sheet-list-item').nth(1).click();
  await page.waitForFunction(() => document.querySelector('[data-pdf-page]')?.value === '3' && document.querySelector('.pdf-message')?.hidden);
  await page.click('[data-pdf-prev]');
  await page.waitForFunction(() => document.querySelector('[data-pdf-page]')?.value === '2' && document.querySelector('.pdf-message')?.hidden);
  await page.evaluate(() => { window.firstPdfCanvas = document.querySelector('.pdf-sheet canvas'); });
  await page.click('[data-pdf-prev]');
  await page.waitForFunction(() => document.querySelector('[data-pdf-page]')?.value === '1' && document.querySelector('.pdf-message')?.hidden);
  await page.click('[data-pdf-next]');
  await page.waitForFunction(() => document.querySelector('[data-pdf-page]')?.value === '2' && document.querySelector('.pdf-sheet canvas') === window.firstPdfCanvas);
  await page.evaluate(() => {
    document.querySelector('[data-pdf-next]').click();
    document.querySelector('[data-pdf-next]').click();
    document.querySelector('[data-pdf-prev]').click();
  });
  await page.waitForFunction(() => document.querySelector('[data-pdf-page]')?.value === '2' && document.querySelector('.pdf-message')?.hidden);
  await page.click('[data-pdf-zoom="1"]');
  await page.waitForFunction(() => document.querySelector('[data-pdf-fit]')?.textContent === '125%' && document.querySelector('.pdf-message')?.hidden);
  await page.evaluate(() => { document.querySelector('.pdf-stage').scrollTop = 100; });
  await page.waitForTimeout(120);
  const savedPdfScroll = await page.locator('.pdf-stage').evaluate(el => el.scrollTop);
  await page.waitForTimeout(700);
  await page.screenshot({ path: resolve(screenshots, 'PDF-阅读.png') });
  await page.click('[data-view="library"]');
  await page.reload();
  await page.click('[data-category="pdf"]');
  await page.click('.doc-open');
  await page.waitForFunction(() => document.querySelector('[data-pdf-page]')?.value === '2' && document.querySelector('.pdf-message')?.hidden);
  assert.equal(await page.locator('[data-pdf-fit]').textContent(), '125%');
  assert.ok(Math.abs(await page.locator('.pdf-stage').evaluate(el => el.scrollTop) - savedPdfScroll) <= 1,
    JSON.stringify(await page.evaluate(() => ({ top: document.querySelector('.pdf-stage').scrollTop, saved: JSON.parse(localStorage.getItem('md-reader-state-v2')).documents.find(doc => doc.name === '离线电子书.pdf').progress }))));
  await page.click('[data-pdf-fit]');
  await page.waitForFunction(() => document.querySelector('.pdf-message')?.hidden && document.querySelector('[data-pdf-fit]')?.textContent === '100%');
  await page.evaluate(() => {
    const stage = document.querySelector('.pdf-stage');
    const touch = (x, y) => new Touch({ identifier: 1, target: stage, clientX: x, clientY: y });
    stage.dispatchEvent(new TouchEvent('touchstart', { touches: [touch(300, 300)] }));
    stage.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [touch(90, 305)] }));
  });
  await page.waitForFunction(() => document.querySelector('[data-pdf-page]')?.value === '3' && document.querySelector('.pdf-message')?.hidden);
  await page.evaluate(() => {
    const stage = document.querySelector('.pdf-stage');
    const touch = (id, x) => new Touch({ identifier: id, target: stage, clientX: x, clientY: 300 });
    stage.dispatchEvent(new TouchEvent('touchstart', { touches: [touch(1, 100), touch(2, 200)] }));
    stage.dispatchEvent(new TouchEvent('touchmove', { cancelable: true, touches: [touch(1, 50), touch(2, 250)] }));
    if (document.querySelector('[data-pdf-fit]').textContent !== '200%' || !document.querySelector('.pdf-sheet').style.transform.includes('scale(2)')) throw new Error('PDF must zoom during the gesture');
    stage.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [touch(1, 50), touch(2, 250)] }));
  });
  await page.waitForFunction(() => document.querySelector('[data-pdf-fit]')?.textContent === '200%' && document.querySelector('.pdf-message')?.hidden);
  await page.click('[data-view="library"]');
  await page.setInputFiles('#file-input', pdf);
  await page.waitForSelector('.pdf-stage');
  await page.waitForFunction(() => document.querySelector('.pdf-message')?.hidden);
  await page.click('[data-view="library"]');
  assert.equal(await page.locator('[data-category="pdf"] small').textContent(), '1');

  /* ---------- 3. Word ---------- */
  const word = { name: '手机阅读.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: await wordFixture() };
  console.log('Checking Word…');
  await page.setInputFiles('#file-input', word);
  await page.waitForSelector('#markdown-body h1');
  assert.equal(await page.locator('#markdown-body h1').textContent(), '手机上的 Word 阅读');
  assert.equal(await page.locator('#markdown-body table').count(), 1);
  assert.equal(await page.locator('[data-action="toggle-mode"]').count(), 0);
  assert.equal(await page.locator('#markdown-body img[src^="data:image/"]').count(), 1);
  await page.click('[data-text-zoom="1"]');
  const pinchWord = async factor => page.evaluate(factor => {
    const body = document.querySelector('#markdown-body');
    const touch = (id, x) => new Touch({ identifier: id, target: body, clientX: x, clientY: 300 });
    body.dispatchEvent(new TouchEvent('touchstart', { touches: [touch(1, 145), touch(2, 245)] }));
    body.dispatchEvent(new TouchEvent('touchmove', { cancelable: true, touches: [touch(1, 195 - 50 * factor), touch(2, 195 + 50 * factor)] }));
    const scale = Number(body.style.zoom);
    body.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [touch(1, 145), touch(2, 245)] }));
    return scale;
  }, factor);
  const beforeImage = await page.locator('#markdown-body img').evaluate(image => image.getBoundingClientRect().width);
  assert.equal(await pinchWord(2), 2.5);
  assert.equal(await page.locator('[data-text-size]').textContent(), '250%');
  assert.ok(await page.locator('#markdown-body img').evaluate(image => image.getBoundingClientRect().width) > beforeImage * 1.9, 'Pinch must enlarge images as well as text');
  assert.equal(await pinchWord(.5), 1.25);
  assert.equal(await page.evaluate(() => visualViewport.scale), 1, 'Pinching content must not enlarge the toolbar');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'Zooming Word must keep the phone viewport width');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(500);
  await page.screenshot({ path: resolve(screenshots, 'Word-阅读.png') });
  await page.evaluate(() => window.scrollTo(0, 1000));
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('md-reader-state-v2')).documents.find(doc => doc.category === 'word').progress.scrollY > 900);
  await page.click('[data-view="library"]');
  await page.reload();
  await page.click('[data-category="word"]');
  await page.click('.doc-open');
  await page.waitForFunction(() => window.scrollY > 900);
  assert.equal(await page.locator('[data-text-size]').textContent(), '125%');
  await page.click('[data-action="search"]');
  await page.fill('#search-input', '离线阅读测试');
  await page.waitForSelector('#markdown-body mark');
  await page.click('[data-view="library"]');
  await page.click('[data-category="all"]');

  /* ---------- 4. CSV / TSV (UTF-8, GBK, virtualization, truncation notice) ---------- */
  console.log('Checking CSV…');
  const csvText = '姓名,年龄,城市\n张三,28,北京\n李四,35,上海\n王五,41,广州\n';
  await page.setInputFiles('#file-input', { name: '联系人.csv', mimeType: 'text/csv', buffer: Buffer.from(csvText, 'utf-8') });
  await page.waitForSelector('.csv-table');
  assert.deepEqual(await page.locator('.csv-table thead th').allTextContents(), ['姓名', '年龄', '城市']);
  assert.ok(await page.locator('.csv-table td.num').count() >= 3, 'Numeric columns must be right aligned');
  assert.ok(await page.locator('.csv-table').evaluate(el => el.classList.contains('zebra') && el.classList.contains('freeze-header')), 'CSV defaults: zebra + frozen header');
  assert.equal(await page.locator('.csv-row').count(), 3);
  assert.equal(await page.locator('.csv-notice').isHidden(), true);
  assert.equal(await page.locator('.csv-table thead th').first().evaluate(el => getComputedStyle(el).position), 'sticky');
  await page.screenshot({ path: resolve(screenshots, 'CSV-阅读.png') });
  await page.click('[data-view="library"]');
  assert.equal((await state(page)).documents.find(doc => doc.name === '联系人.csv').rowCount, 3);
  assert.equal((await state(page)).documents.find(doc => doc.name === '联系人.csv').columnCount, 3);

  const gbkCsv = Buffer.from([0xD0, 0xD5, 0xC3, 0xFB, 0x2C, 0xC4, 0xEA, 0xC1, 0xE4, 0x0A, 0xD5, 0xC5, 0xC8, 0xFD, 0x2C, 0x32, 0x38, 0x0A, 0xC0, 0xEE, 0xCB, 0xC4, 0x2C, 0x33, 0x35, 0x0A]);
  await page.setInputFiles('#file-input', { name: 'GBK表格.csv', mimeType: 'text/csv', buffer: gbkCsv });
  await page.waitForSelector('.csv-table');
  assert.deepEqual(await page.locator('.csv-table thead th').allTextContents(), ['姓名', '年龄']);
  assert.equal(await page.locator('.csv-row').first().locator('td').first().textContent(), '张三');
  await page.click('[data-view="library"]');

  const bigRows = Array.from({ length: 20050 }, (_, n) => `${n + 1},user${n + 1},${(n * 7) % 100}`).join('\n');
  await page.setInputFiles('#file-input', { name: '大表格.csv', mimeType: 'text/csv', buffer: Buffer.from(`id,name,score\n${bigRows}\n`) });
  await page.waitForSelector('.csv-table', { timeout: 30000 });
  await page.waitForSelector('#csv-notice:not([hidden])');
  assert.match(await page.locator('#csv-notice').textContent(), /文件较大，当前仅预览前 20000 行/);
  assert.ok(await page.locator('.csv-row').count() < 60, 'Large CSV must virtualize rows');
  await page.screenshot({ path: resolve(screenshots, 'CSV-截断提示.png') });
  await page.evaluate(() => { const stage = document.querySelector('.csv-stage'); stage.scrollTop = stage.scrollHeight; });
  await page.waitForFunction(() => document.querySelector('.csv-row[data-row="19999"]'));
  assert.ok(await page.locator('.csv-row').count() < 60, 'Virtualized window stays small at the bottom');
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem('md-reader-state-v2')).documents.find(doc => doc.name === '大表格.csv').progress.scrollY ?? 0) > 1000);
  await page.click('[data-view="library"]');
  assert.equal(await page.locator('.doc-open', { hasText: '大表格.csv' }).locator('small').textContent().then(text => text.includes('20050 行')), true);

  /* ---------- 5. JSON / YAML / TXT / Code / XML ---------- */
  console.log('Checking JSON, YAML, TXT and code…');
  const jsonContent = '{\n  "name": "轻阅",\n  "items": [\n    1,\n    2\n  ],\n  "nested": {\n    "ok": true\n  }\n}';
  await page.setInputFiles('#file-input', { name: 'config.json', mimeType: 'application/json', buffer: Buffer.from(jsonContent) });
  await page.waitForSelector('.code-view .code-line');
  assert.equal(await page.locator('.code-line').count(), jsonContent.split('\n').length);
  assert.equal(await page.locator('.code-line .ln').first().textContent(), '1');
  assert.ok(await page.locator('.code-view .hljs-attr').count() > 0, 'JSON keys must be highlighted');
  assert.ok(await page.locator('[data-action="outline"]').count() === 1, 'JSON outline button');
  await page.click('[data-action="outline"]');
  await page.waitForSelector('.sheet-list-item');
  const jsonOutline = await page.locator('.sheet-list-item').allTextContents();
  assert.ok(jsonOutline.some(text => text.includes('name')) && jsonOutline.some(text => text.includes('items')));
  await page.locator('.sheet-cancel').click();
  await page.click('.fold-toggle[data-fold="1"]');
  assert.ok(await page.locator('.code-line[data-line="2"]').evaluate(el => el.classList.contains('fold-hidden')), 'Fold must hide nested lines');
  await page.click('.fold-toggle[data-fold="1"]');
  assert.equal(await page.locator('.code-line[data-line="2"]').evaluate(el => el.classList.contains('fold-hidden')), false);
  await page.click('[data-action="copy"]');
  await page.waitForFunction(() => document.querySelector('.toast.show')?.textContent.includes('已复制全部内容'));
  assert.equal(await page.evaluate(async () => (await navigator.clipboard.readText()).replace(/\r\n/g, '\n')), jsonContent);
  await page.screenshot({ path: resolve(screenshots, 'JSON-阅读.png') });
  await page.click('[data-view="library"]');

  const yamlContent = 'name: 轻阅\nversion: 2\nserver:\n  host: localhost\n  port: 8080\nfeatures:\n  - offline\n  - markdown\n';
  await page.setInputFiles('#file-input', { name: 'config.yaml', mimeType: 'application/x-yaml', buffer: Buffer.from(yamlContent) });
  await page.waitForSelector('.code-view .code-line');
  await page.waitForSelector('[data-action="outline"]');
  await page.click('[data-action="outline"]');
  await page.waitForSelector('.sheet-list-item');
  const yamlOutline = await page.locator('.sheet-list-item').allTextContents();
  assert.ok(yamlOutline.some(text => text.includes('server')) && yamlOutline.some(text => text.includes('features')), 'YAML outline must come from parsed document');
  await page.locator('.sheet-cancel').click();
  assert.ok(await page.locator('.code-line .hljs-attr').count() > 0, 'YAML keys must be highlighted');
  await page.click('[data-view="library"]');

  await page.setInputFiles('#file-input', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('第一行\n第二行\n第三行\n') });
  await page.waitForSelector('.code-view .code-line');
  assert.equal(await page.locator('.code-line').count(), 4);
  await page.click('[data-code-toggle="lineNumbers"]');
  assert.ok(await page.locator('.code-view').evaluate(el => el.classList.contains('no-ln')));
  await page.click('[data-code-toggle="lineNumbers"]');
  await page.click('[data-code-toggle="wrap"]');
  assert.ok(await page.locator('.code-view').evaluate(el => el.classList.contains('wrap')));
  await page.click('[data-code-toggle="wrap"]');
  await page.click('[data-view="library"]');

  const pyContent = 'import os\n\ndef greet(name):\n    message = "hello " + name\n    if name:\n        return message\n    return ""\n\nclass Reader:\n    def open(self):\n        return True\n';
  await page.setInputFiles('#file-input', { name: 'reader.py', mimeType: 'text/x-python', buffer: Buffer.from(pyContent) });
  await page.waitForSelector('.code-view .code-line');
  assert.ok(await page.locator('.code-view .hljs-keyword').count() > 0, 'Python must be highlighted');
  assert.ok(await page.locator('.fold-toggle[data-fold]').count() >= 2, 'Python indentation folds');
  await page.click('[data-action="outline"]');
  await page.waitForSelector('.sheet-list-item');
  const pyOutline = await page.locator('.sheet-list-item').allTextContents();
  assert.ok(pyOutline.some(text => text.includes('greet')) && pyOutline.some(text => text.includes('Reader')));
  await page.screenshot({ path: resolve(screenshots, '代码-阅读.png') });
  await page.locator('.sheet-cancel').click();
  await page.click('[data-view="library"]');

  const xmlContent = '<root>\n  <item id="1">one</item>\n  <item id="2">two</item>\n</root>\n';
  await page.setInputFiles('#file-input', { name: 'data.xml', mimeType: 'application/xml', buffer: Buffer.from(xmlContent) });
  await page.waitForSelector('.code-view .code-line');
  assert.equal(await page.locator('.code-line').count(), xmlContent.split('\n').length);
  await page.click('[data-view="library"]');

  /* ---------- 6. Excel reserved & error handling ---------- */
  console.log('Checking Excel placeholder and error cases…');
  await page.setInputFiles('#file-input', { name: '报表.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: await xlsxFixture() });
  await page.waitForSelector('.reserved-card');
  assert.match(await page.locator('.reserved-card').textContent(), /Excel 解析接口已预留/);
  assert.ok(await page.locator('[data-action="export-doc"]').count() === 1);
  await page.click('[data-view="library"]');
  assert.equal(await page.locator('.doc-item', { hasText: '报表.xlsx' }).locator('.badge-excel b').textContent(), 'XLS');

  const countBeforeErrors = (await state(page)).documents.length;
  await page.setInputFiles('#file-input', { name: '旧文档.doc', mimeType: 'application/msword', buffer: Buffer.from('legacy') });
  await page.waitForFunction(() => document.querySelector('.toast.show')?.textContent.includes('旧版 .doc'));
  await page.setInputFiles('#file-input', { name: 'archive.zip', mimeType: 'application/zip', buffer: Buffer.from('PK') });
  await page.waitForFunction(() => document.querySelector('.toast.show')?.textContent.includes('暂不支持'));
  await page.setInputFiles('#file-input', { name: '损坏.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') });
  await page.waitForFunction(() => document.querySelector('.toast.show')?.textContent.includes('不是有效的 PDF'));
  assert.equal((await state(page)).documents.length, countBeforeErrors);

  /* ---------- 7. Batch import, FAB, library search/filter/sort/menu ---------- */
  console.log('Checking library interactions…');
  await page.click('.fab');
  await page.waitForSelector('.sheet-actions-host');
  const [batchChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.click('[data-sheet-action="batch"]')
  ]);
  await batchChooser.setFiles([
    { name: 'batch-a.txt', mimeType: 'text/plain', buffer: Buffer.from('批量导入 A\n') },
    { name: 'batch-b.json', mimeType: 'application/json', buffer: Buffer.from('{"batch": true}\n') }
  ]);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('md-reader-state-v2')).documents.some(doc => doc.name === 'batch-b.json'));
  await page.waitForSelector('.library-shell');
  assert.equal(await page.locator('.doc-item', { hasText: 'batch-a.txt' }).count(), 1);
  assert.equal(await page.locator('.doc-item', { hasText: 'batch-b.json' }).count(), 1);

  await page.click('.fab');
  await page.waitForSelector('.sheet-actions-host');
  assert.deepEqual(await page.locator('.sheet-action').allTextContents(), ['导入本地文件', '新建 Markdown', '批量导入']);
  await page.screenshot({ path: resolve(screenshots, 'FAB-菜单.png') });
  await page.click('[data-sheet-action="new-md"]');
  await page.waitForSelector('#markdown-body');
  assert.equal(await page.locator('.reader-title strong').textContent(), '未命名.md');
  await page.click('[data-view="library"]');

  await page.fill('#library-search', 'batch');
  await page.waitForFunction(() => document.querySelectorAll('.doc-item').length === 2);
  assert.equal(await page.locator('.recent-head h2').textContent(), '搜索结果');
  await page.fill('#library-search', '不存在的文档');
  await page.waitForSelector('.empty-library');
  assert.match(await page.locator('.empty-library').textContent(), /没有匹配的文档/);
  await page.fill('#library-search', '');
  await page.waitForSelector('.doc-list');

  await page.click('[data-category="csv"]');
  await page.waitForFunction(() => document.querySelectorAll('.doc-item').length === 3);
  assert.equal(await page.locator('.chip.active').textContent(), 'CSV3');
  await page.click('[data-category="all"]');
  await page.waitForSelector('.recent-head');

  const allDocs = (await state(page)).documents;
  assert.ok(allDocs.length >= 13, 'All formats should be stored');
  assert.equal(await page.locator('.doc-item').count(), 5, 'Collapsed card shows the 5 most recent documents');
  await page.click('[data-action="toggle-expand"]');
  await page.waitForSelector('.sort-row');
  assert.equal(await page.locator('.doc-item').count(), allDocs.length);
  await page.click('[data-sort="name"]');
  assert.ok(await page.locator('[data-sort="name"]').evaluate(el => el.classList.contains('active')));
  const sortedNames = await page.locator('.doc-item .doc-text strong').allTextContents();
  assert.deepEqual(sortedNames, [...sortedNames].sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true, sensitivity: 'base' })));
  await page.screenshot({ path: resolve(screenshots, '文档-展开排序.png'), fullPage: true });
  await page.click('[data-action="toggle-expand"]');
  await page.waitForFunction(() => document.querySelectorAll('.doc-item').length === 5);

  // badges for distinct formats
  await page.click('[data-category="txt"]');
  await page.waitForSelector('.doc-list');
  assert.equal(await page.locator('.doc-item', { hasText: 'notes.txt' }).locator('.badge-txt b').textContent(), 'TXT');
  assert.equal(await page.locator('.doc-item', { hasText: 'notes.txt' }).locator('.badge-txt i').count(), 0, 'TXT badge must not reuse the code glyph');
  await page.click('[data-category="code"]');
  await page.waitForSelector('.doc-list');
  assert.equal(await page.locator('.doc-item', { hasText: 'reader.py' }).locator('.badge-code b').textContent(), '代码');
  await page.click('[data-category="all"]');
  await page.waitForSelector('.recent-head');
  await page.click('[data-action="toggle-expand"]');
  await page.waitForSelector('.sort-row');

  // rename + details + export
  const notesRow = page.locator('.doc-item', { hasText: 'notes.txt' });
  await notesRow.locator('.doc-more').click();
  await page.waitForSelector('.sheet-actions-host');
  await page.screenshot({ path: resolve(screenshots, '文档-操作菜单.png') });
  await page.click('[data-sheet-action="rename"]');
  await page.waitForSelector('.sheet-input');
  await page.fill('.sheet-input', '我的笔记');
  await page.click('[data-confirm]');
  await page.waitForFunction(() => document.querySelector('.doc-item strong') && [...document.querySelectorAll('.doc-item strong')].some(el => el.textContent === '我的笔记.txt'));
  const renamedRow = page.locator('.doc-item', { hasText: '我的笔记.txt' });
  await renamedRow.locator('.doc-more').click();
  await page.click('[data-sheet-action="details"]');
  await page.waitForSelector('.detail-list');
  const detailsText = await page.locator('.detail-list').textContent();
  assert.ok(detailsText.includes('文件详情') === false && detailsText.includes('documents:') && detailsText.includes('我的笔记.txt'));
  await page.locator('.sheet-cancel').click();
  const downloadPromise = page.waitForEvent('download');
  await renamedRow.locator('.doc-more').click();
  await page.click('[data-sheet-action="export"]');
  const download = await downloadPromise;
  assert.equal(download.suggestedFilename(), '我的笔记.txt');
  await page.waitForFunction(() => document.querySelector('.toast.show')?.textContent.includes('已导出原文件'));

  // delete
  const batchRow = page.locator('.doc-item', { hasText: 'batch-b.json' });
  const batchId = await batchRow.locator('.doc-open').getAttribute('data-open-doc');
  await batchRow.locator('.doc-more').click();
  await page.click('[data-sheet-action="delete"]');
  await page.waitForSelector('[data-confirm]');
  await page.click('[data-confirm]');
  await page.waitForFunction(() => !JSON.parse(localStorage.getItem('md-reader-state-v2')).documents.some(doc => doc.name === 'batch-b.json'));
  assert.equal(await page.locator('.doc-item', { hasText: 'batch-b.json' }).count(), 0);
  assert.equal(await page.evaluate(async id => {
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('md-reader-documents', 2); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const record = await new Promise(resolve => { const request = db.transaction('documents', 'readonly').objectStore('documents').get(id); request.onsuccess = () => resolve(request.result); });
    db.close();
    return record === undefined;
  }, batchId), true, 'Removing a document must delete its local content');

  /* ---------- 8. Settings ---------- */
  console.log('Checking settings…');
  await page.click('[data-view="settings"]');
  await page.waitForSelector('.settings-shell');
  assert.equal(await page.locator('[data-step-value="fontSize"]').textContent(), '17');
  await page.click('[data-step="fontSize:1"]');
  assert.equal(await page.locator('[data-step-value="fontSize"]').textContent(), '18');
  await page.click('[data-step="fontSize:-1"]');
  assert.equal(await page.locator('[data-step-value="fontSize"]').textContent(), '17');
  await page.click('[data-theme-option="dark"]');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  await page.screenshot({ path: resolve(screenshots, '设置-深色.png'), fullPage: true });
  await page.click('[data-accent="#2563EB"]');
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--accent-custom')), '#2563EB');
  await page.click('[data-accent=""]');
  assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--accent-custom')), '');
  await page.click('[data-toggle="csv.zebra"]');
  await page.click('[data-toggle="code.wrap"]');
  const settings = (await state(page)).settings;
  assert.equal(settings.csv.zebra, false);
  assert.equal(settings.code.wrap, true);
  assert.equal(settings.theme, 'dark');
  await page.click('[data-view="library"]');
  await page.waitForSelector('.library-shell');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  await page.screenshot({ path: resolve(screenshots, '文档-深色.png') });
  await page.reload();
  await page.waitForSelector('.library-shell');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');

  // settings affect readers
  await page.click('[data-category="csv"]');
  await page.locator('.doc-open', { hasText: '联系人.csv' }).click();
  await page.waitForSelector('.csv-table');
  assert.equal(await page.locator('.csv-table').evaluate(el => el.classList.contains('zebra')), false, 'Zebra toggle must reach the CSV reader');
  await page.click('[data-view="library"]');
  await page.click('[data-category="json"]');
  await page.locator('.doc-open').first().click();
  await page.waitForSelector('.code-view');
  assert.ok(await page.locator('.code-view').evaluate(el => el.classList.contains('wrap')), 'Code wrap toggle must reach the code reader');
  await page.click('[data-view="library"]');
  await page.click('[data-category="all"]');

  // restore defaults for final screenshots
  await page.click('[data-view="settings"]');
  await page.click('[data-theme-option="paper"]');
  await page.click('[data-toggle="csv.zebra"]');
  await page.click('[data-toggle="code.wrap"]');
  await page.click('[data-view="library"]');
  await page.waitForSelector('.library-shell');

  /* ---------- 8.5 Android back gesture ---------- */
  console.log('Checking Android back handling…');
  const pressBack = () => page.evaluate(() => window.__qingyueHandleBack());

  // A sheet closes first and keeps the current page.
  await page.click('.fab');
  await page.waitForSelector('.sheet-actions-host');
  assert.equal(await pressBack(), true);
  await page.waitForFunction(() => !document.querySelector('.sheet-actions-host'));
  assert.equal(await page.locator('.library-shell').count(), 1);

  // Reader → library instead of leaving the app.
  await page.locator('.doc-open').first().click();
  await page.waitForSelector('.reader-shell');
  assert.equal(await pressBack(), true, 'Back in reader must be handled in-app');
  await page.waitForSelector('.library-shell');

  // Settings → library.
  await page.click('[data-view="settings"]');
  await page.waitForSelector('.settings-shell');
  assert.equal(await pressBack(), true, 'Back in settings must return to the library');
  await page.waitForSelector('.library-shell');

  // Library: first back clears the search, then the category filter.
  await page.fill('#library-search', 'batch');
  await page.waitForFunction(() => document.querySelector('.recent-head h2')?.textContent === '搜索结果');
  assert.equal(await pressBack(), true);
  await page.waitForFunction(() => document.querySelector('#library-search').value === '' && document.querySelector('.recent-head h2')?.textContent === '最近阅读');
  await page.click('[data-category="csv"]');
  await page.waitForFunction(() => document.querySelector('.chip.active')?.textContent?.startsWith('CSV'));
  assert.equal(await pressBack(), true);
  await page.waitForFunction(() => document.querySelector('.chip.active')?.textContent?.startsWith('全部'));

  // Root: the first back arms the exit guard, the second one lets Android leave.
  assert.equal(await pressBack(), true);
  await page.waitForFunction(() => document.querySelector('.toast.show')?.textContent.includes('再返回一次'));
  assert.equal(await pressBack(), false, 'Second back on the library root exits the app');

  // Back while editing saves the draft and returns to the library.
  await page.fill('#library-search', '未命名');
  await page.waitForFunction(() => [...document.querySelectorAll('.doc-item strong')].some(el => el.textContent === '未命名.md'));
  await page.locator('.doc-open', { hasText: '未命名.md' }).click();
  await page.waitForSelector('#markdown-body');
  await page.click('[data-action="toggle-mode"]');
  await page.waitForSelector('#markdown-editor-input');
  await replaceEditorContent(page, '# 返回手势测试\n\n编辑中直接返回，不应丢稿。');
  assert.equal(await pressBack(), true);
  await page.waitForSelector('.library-shell');
  assert.equal(await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => { const request = indexedDB.open('md-reader-documents', 2); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const records = await new Promise(resolve => { const request = db.transaction('documents', 'readonly').objectStore('documents').getAll(); request.onsuccess = () => resolve(request.result); });
    db.close();
    return records.some(record => (record.content || '').includes('# 返回手势测试'));
  }), true, 'Back gesture in edit mode must flush the editor');
  await page.fill('#library-search', '');
  await page.waitForSelector('.doc-list');

  /* ---------- 9. Layout widths & final screenshots ---------- */
  console.log('Checking responsive layout & screenshots…');
  for (const width of [320, 390, 430, 1100]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Library must fit ${width}px`);
    if (width === 390) await page.screenshot({ path: resolve(screenshots, '文档-首页.png'), fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('[data-view="settings"]');
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Settings must fit ${width}px`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('[data-view="library"]');
  await page.waitForSelector('.library-shell');
  await page.waitForTimeout(300);
  await page.screenshot({ path: resolve(screenshots, '文档-首页.png'), fullPage: true });

  assert.deepEqual(errors, []); assert.deepEqual(external, []);
  console.log('PASS: legacy v1→v2 migration, MD reader/live editor/regex rules, PDF pixels/cache/outline/pinch, Word, CSV UTF-8/GBK/virtualization/truncation notice, JSON/YAML/TXT/code/XML readers, Excel placeholder, error cases, batch import, library search/filter/sort/rename/details/export/delete, settings & theme persistence, responsive widths, offline & no page errors.');
} finally { await browser.close(); }
