// Starter with intentional sequential waterfall + array mutation bug
export async function loadDashboardViewModel(api, tenantId) {
  const summary = await api.fetchProjectSummary(tenantId);
  const metrics = await api.fetchMetrics(tenantId);
  return { summary, metrics };
}

export function filterProjects(projects, query) {
  // Bug: mutates input array and crashes when query is null/undefined
  const q = query.toLowerCase();
  return projects.sort((a, b) => a.name.localeCompare(b.name)).filter((p) => p.name.includes(q));
}

export function formatStatusBadge(status) {
  return { label: status, tone: 'neutral' };
}
