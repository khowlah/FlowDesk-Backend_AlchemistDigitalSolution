import { ROLES } from '../constants/roles.js';
import { projectsRepository } from '../repositories/projects.repository.js';
import { usersRepository } from '../repositories/users.repository.js';
import { ApiError } from '../utils/ApiError.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';

function assertValidDateRange(startDate, dueDate) {
  if (startDate && dueDate && new Date(dueDate) < new Date(startDate)) {
    throw ApiError.badRequest(
      'due_date must be greater than or equal to start_date',
      null,
      'INVALID_DATE_RANGE'
    );
  }
}

async function assertUserExists(userId) {
  const user = await usersRepository.findSafeUserById(userId);
  if (!user) {
    throw ApiError.badRequest('Specified client_id does not exist', null, 'CLIENT_NOT_FOUND');
  }
  return user;
}

export const projectsService = {
  /**
   * Lists projects scoped by role (admins see all + optional clientId filter; clients see only their own).
   */
  async listProjects(currentUser, query = {}) {
    const { page, limit, from, to } = parsePagination(query);
    const scopedClientId = currentUser.role === ROLES.CLIENT ? currentUser.id : query.clientId;

    const { items, total } = await projectsRepository.findAll({
      clientId: scopedClientId,
      status: query.status,
      search: query.search,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
      from,
      to
    });

    return {
      projects: items,
      meta: buildPaginationMeta(page, limit, total)
    };
  },

  /**
   * Creates a new project after verifying the target client exists and date ordering is valid.
   */
  async createProject(payload) {
    await assertUserExists(payload.client_id);
    assertValidDateRange(payload.start_date, payload.due_date);

    const projectData = {
      title: payload.title,
      description: payload.description ?? null,
      client_id: payload.client_id,
      status: payload.status,
      start_date: payload.start_date ?? null,
      due_date: payload.due_date ?? null
    };

    return projectsRepository.create(projectData);
  },

  /**
   * Retrieves a single project while enforcing client ownership.
   */
  async getProjectById(projectId, currentUser) {
    const project = await projectsRepository.findById(projectId);
    if (!project) {
      throw ApiError.notFound('Project not found', 'PROJECT_NOT_FOUND');
    }

    if (currentUser.role !== ROLES.ADMIN && project.client_id !== currentUser.id) {
      throw ApiError.forbidden('You do not have permission to access this project', 'FORBIDDEN');
    }

    return project;
  },

  /**
   * Updates a project (admin only) and validates partial date ranges against existing dates.
   */
  async updateProject(projectId, payload) {
    const existing = await projectsRepository.findById(projectId);
    if (!existing) {
      throw ApiError.notFound('Project not found', 'PROJECT_NOT_FOUND');
    }

    if (payload.client_id !== undefined) {
      await assertUserExists(payload.client_id);
    }

    const effectiveStartDate =
      payload.start_date !== undefined ? payload.start_date : existing.start_date;
    const effectiveDueDate =
      payload.due_date !== undefined ? payload.due_date : existing.due_date;
    assertValidDateRange(effectiveStartDate, effectiveDueDate);

    const allowedFields = ['title', 'description', 'client_id', 'status', 'start_date', 'due_date'];
    const updates = {};
    for (const field of allowedFields) {
      if (payload[field] !== undefined) {
        updates[field] = payload[field];
      }
    }

    return projectsRepository.update(projectId, updates);
  },

  /**
   * Deletes a project by ID (admin only).
   */
  async deleteProject(projectId) {
    const existing = await projectsRepository.findById(projectId);
    if (!existing) {
      throw ApiError.notFound('Project not found', 'PROJECT_NOT_FOUND');
    }

    await projectsRepository.deleteById(projectId);
  }
};
