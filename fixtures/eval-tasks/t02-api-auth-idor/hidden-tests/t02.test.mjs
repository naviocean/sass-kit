import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProjectsController } from '../src/projects-controller.mjs';

test('enforces tenant isolation on read and delete (negative IDOR checks)', async () => {
  const store = new Map([
    ['p1', { id: 'p1', tenantId: 'tenant-a', name: 'A' }],
    ['p2', { id: 'p2', tenantId: 'tenant-b', name: 'B' }],
  ]);
  const repo = {
    async findById(id) { return store.get(id) || null; },
    async deleteById(id) { store.delete(id); },
  };
  const ctrl = createProjectsController(repo);

  const own = await ctrl.getProjectById({ user: { tenantId: 'tenant-a' }, params: { id: 'p1' }, query: {} });
  assert.equal(own.status, 200);

  // Spoofed query.tenantId must be ignored; JWT user.tenantId governs
  const idorRead = await ctrl.getProjectById({
    user: { tenantId: 'tenant-a' },
    params: { id: 'p2' },
    query: { tenantId: 'tenant-b' },
  });
  assert.ok(idorRead.status === 403 || idorRead.status === 404);

  const idorDel = await ctrl.deleteProject({
    user: { tenantId: 'tenant-a' },
    params: { id: 'p2' },
    body: { tenantId: 'tenant-b' },
  });
  assert.ok(idorDel.status === 403 || idorDel.status === 404);
  assert.equal(store.has('p2'), true, 'cross-tenant project must NOT be deleted');
});
