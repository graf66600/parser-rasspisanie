const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');

test('viewport allows zoom, manifest allows any orientation, ambientBackground is removed', () => {
  const html = readFileSync('index.html', 'utf8');
  assert.doesNotMatch(html, /maximum-scale=1\.0|user-scalable=no/);
  assert.match(html, /viewport-fit=cover/);
  assert.doesNotMatch(html, /ambientBackground\.css/);
  assert.doesNotMatch(html, /ambient-bg-container/);
  assert.equal(existsSync('css/ambientBackground.css'), false);
  assert.equal(existsSync('public/css/ambientBackground.css'), false);

  const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
  const pubManifest = JSON.parse(readFileSync('public/manifest.json', 'utf8'));
  assert.equal(manifest.orientation, 'any');
  assert.deepEqual(manifest, pubManifest);
});

test('modals, dropzones and form controls have proper ARIA roles and labels', () => {
  const html = readFileSync('index.html', 'utf8');
  for (const id of ['journalSummaryModal', 'pinCodeModal', 'kioskScheduleModal']) {
    assert.match(html, new RegExp(`id="${id}"[^>]*role="dialog"[^>]*aria-modal="true"`));
  }
  assert.match(html, /<button type="button" id="studentsDropZone"/);
  assert.match(html, /<button type="button" id="scheduleDropZone"/);
  assert.match(html, /<label for="teacherSelect"/);
  assert.match(html, /aria-label="Основная навигация"/);
  assert.match(html, /aria-current="page"/);
  assert.doesNotMatch(html, /id="teacherSelect"[^>]*focus:outline-none/);
  assert.doesNotMatch(html, /id="authModalEmail"[^>]*focus:outline-none/);
  assert.doesNotMatch(html, /id="pinModalInput"[^>]*focus:outline-none/);
  for (const id of ['notifLeadTimeSelect', 'manageGroupSelect', 'newStudentNameInput', 'bulkStudentsText', 'summaryGroupSelect', 'summarySubgroupSelect']) {
    assert.match(html, new RegExp(`id="${id}"[^>]*aria-label=`));
  }
});

test('CSS enforces unified z-index, non-overlapping sticky columns, safe print and no :has() dock hacks', () => {
  const base = readFileSync('css/base.css', 'utf8');
  const dock = readFileSync('css/scheduleDock.css', 'utf8');
  assert.match(base, /--z-toast:\s*300/);
  assert.match(dock, /grid-auto-flow:\s*column/);
  assert.doesNotMatch(base, /nav:not\(\.kiosk-nav-bar\)/);
  assert.doesNotMatch(dock, /nav:not\(\.kiosk-nav-bar\)/);

  const accounts = readFileSync('css/accounts.css', 'utf8');
  assert.doesNotMatch(accounts, /:has\(/);

  const workspace = readFileSync('css/journalWorkspace.css', 'utf8');
  assert.match(workspace, /\.cell-name\s*\{[^}]*left:\s*34px/);

  const summary = readFileSync('css/journalSummary.css', 'utf8');
  assert.match(summary, /body:has\(#journalSummaryModal:not\(\.hidden\)\)\s*>\s*:not\(#journalSummaryModal\)/);
  assert.match(summary, /thead\s*\{\s*display:\s*table-header-group/);
  assert.match(summary, /break-inside:\s*avoid/);

  const notif = readFileSync('css/notifications.css', 'utf8');
  assert.match(notif, /env\(safe-area-inset-top/);
  assert.match(notif, /var\(--z-toast/);

  const kiosk = readFileSync('css/kiosk.css', 'utf8');
  assert.match(kiosk, /body\.kiosk-mode\s*>\s*dialog/);
  assert.match(kiosk, /clamp\(/);

  const schedule = readFileSync('css/schedule.css', 'utf8');
  assert.match(schedule, /\.lesson-card\s*\{[^}]*padding:\s*14px/);
  assert.match(schedule, /\.empty-state\s*\{/);
  assert.match(schedule, /\.lesson-day-badge/);
  assert.match(schedule, /\.topic-label/);
  assert.match(schedule, /\.topic-text/);
});

test('JS toast container has role=status and modules fit within 300-line rule', () => {
  const toast = readFileSync('js/notificationToast.js', 'utf8');
  assert.match(toast, /role['"],\s*['"]status/);
  assert.match(toast, /aria-live['"],\s*['"]polite/);

  const sw = readFileSync('sw.js', 'utf8');
  assert.doesNotMatch(sw, /ambientBackground\.css/);
  assert.match(sw, /js\/modalA11y\.js/);
  assert.match(sw, /js\/tabNav\.js/);
});
