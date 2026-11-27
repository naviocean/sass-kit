// Starter with cross-tenant IDOR bug
export function createProjectsController(repo) {
  return {
    async getProjectById(req) {
      const project = await repo.findById(req.params.id);
      if (!project) return { status: 404, body: { error: 'Not found' } };
      return { status: 200, body: project };
    },
    async deleteProject(req) {
      await repo.deleteById(req.params.id);
      return { status: 204, body: null };
    },
  };
}
