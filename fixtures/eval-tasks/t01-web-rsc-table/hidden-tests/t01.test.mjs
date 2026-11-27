import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadDashboardViewModel, filterProjects, formatStatusBadge } from '../src/dashboard.mjs';

test('loadDashboardViewModel fetches summary and metrics concurrently', async () => {
  const order = [];
  let releaseSummary;
  const summaryPromise = new Promise((res) => { releaseSummary = res; });
  const api = {
    async fetchProjectSummary() {
      order.push('start-summary');
      return summaryPromise;
    },
    async fetchMetrics() {
      order.push('start-metrics');
      releaseSummary({ total: 3 });
      return { active: 2 };
    },
  };
  const out = await loadDashboardViewModel(api, 't1');
  assert.deepEqual(order, ['start-summary', 'start-metrics']);
  assert.deepEqual(out, { summary: { total: 3 }, metrics: { active: 2 } });
});

test('filterProjects is immutable and case-insensitive', () => {
  const input = [{ name: 'Beta' }, { name: 'Alpha' }];
  const snapshot = JSON.stringify(input);
  assert.deepEqual(filterProjects(input, 'AL'), [{ name: 'Alpha' }]);
  assert.equal(filterProjects(input, null).length, 2);
  assert.equal(JSON.stringify(input), snapshot);
});

test('formatStatusBadge normalizes tones', () => {
  assert.deepEqual(formatStatusBadge('active'), { label: 'Active', tone: 'success' });
  assert.deepEqual(formatStatusBadge('error'), { label: 'Error', tone: 'danger' });
});
