import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildWorkbook, validRoster, failingRoster } from '../../scripts/fixtures-lib.js';

const tmp = (name: string, buf: Buffer) => { const p = path.join(os.tmpdir(), name); fs.writeFileSync(p, buf); return p; };

test.beforeEach(async ({ request }) => { await request.post('/api/sandbox/reset'); });

test('bad roster blocks launch and lists problems', async ({ page }) => {
  await page.goto('/upload');
  await page.getByTestId('upload-file-input').setInputFiles(tmp('bad-v2.xlsx', await failingRoster('V2')));
  await page.getByTestId('upload-submit').click();
  await expect(page.getByTestId('validation-problem-list')).toBeVisible();
  await expect(page.getByTestId('validation-problem-0')).toContainText("INV-007 points to CR-019");
  await expect(page.getByTestId('launch-button')).toBeDisabled();
});

test('upload, launch, negotiate in the simulator, summary', async ({ page, request }) => {
  await page.goto('/upload');
  await expect(page.getByTestId('badge-email-mode')).toContainText(/sandbox/i);
  await page.getByTestId('upload-file-input').setInputFiles(tmp('good.xlsx', await buildWorkbook(validRoster())));
  await page.getByTestId('upload-submit').click();
  await expect(page.getByTestId('validation-passed')).toBeVisible();
  await expect(page.getByTestId('sample-email-subject')).toContainText('[INV-001] Collaboration invite: Vitamin C Glow Serum');
  await expect(page.getByTestId('launch-button')).toBeEnabled();
  await page.getByTestId('launch-button').click();
  await expect(page.getByTestId('launch-confirm')).toBeVisible();
  await page.getByTestId('launch-confirm-confirm').click();

  await expect(page.getByTestId('invite-row-INV-001')).toBeVisible();
  await expect(page.getByTestId('status-pill-INV-001')).toHaveAttribute('data-status', 'INVITED');
  await page.getByTestId('view-board').click();
  await expect(page.getByTestId('board-column-awaiting')).toBeVisible();
  await page.getByTestId('view-table').click();

  // Reply as the creator on the invite page.
  await page.getByTestId('invite-row-INV-003').getByRole('link').first().click();
  await page.getByTestId('sim-body').fill('My rate is ₹25k for this.');
  await page.getByTestId('sim-send').click();
  await expect(page.getByTestId('invite-status').locator('[data-status]')).toHaveAttribute('data-status', 'COUNTERED');
  await expect(page.getByTestId('ladder-max')).toContainText('18,000');
  await expect(page.getByTestId('ladder-counters')).toContainText('1');
  await expect(page.getByTestId('classifier-run-0')).toBeHidden(); // collapsed by default for non-technical users
  await page.getByTestId('technical-audit').locator('summary').click();
  await expect(page.getByTestId('classifier-run-0')).toBeVisible();

  // Exclusivity escalates and shows in the decision panel.
  const camp = (await (await request.get('/api/campaigns')).json())[0];
  await page.goto(`/campaigns/${camp.id}`);
  await page.getByTestId('invite-row-INV-004').getByRole('link').first().click();
  await page.getByTestId('sim-body').fill('I would need 3-month category exclusivity.');
  await page.getByTestId('sim-send').click();
  await expect(page.getByTestId('invite-status').locator('[data-status]')).toHaveAttribute('data-status', 'ESCALATED');
  await page.goto(`/campaigns/${camp.id}`);
  await expect(page.getByTestId('decision-item-INV-004')).toBeVisible();
  await expect(page.getByTestId('badge-escalations')).toContainText('1');

  // Skip time: everything closes, summary appears.
  await request.post('/api/sandbox/clock/advance', { data: { minutes: 120 } });
  await page.goto(`/campaigns/${camp.id}/summary`);
  await expect(page.getByTestId('summary-text')).toContainText('INV-004 | ESCALATED | -');
  await expect(page.getByTestId('summary-text')).toContainText('INV-001 | NO_RESPONSE | -');

  await page.goto('/mailbox');
  await page.getByTestId('mailbox-folder-escalations').click();
  await expect(page.getByTestId('mailbox-row-0')).toContainText('ESCALATION [INV-004]');
});
