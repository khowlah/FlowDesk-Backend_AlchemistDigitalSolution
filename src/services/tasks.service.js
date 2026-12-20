import { TASK_STATUS_TRANSITIONS } from '../constants/statuses.js';
import { projectsRepository } from '../repositories/projects.repository.js';
import { tasksRepository } from '../repositories/tasks.repository.js';
import { usersRepository } from '../repositories/users.repository.js';
import { ApiError } from '../utils/ApiError.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';
import { projectsService } from './projects.service.js';

function assertValidStatusTransition(currentStatus, nextStatus) {
  const allowed = TASK_STATUS_TRANSITIONS[currentStatus] ?? [];
  if (!allowed.includes(nextStatus)) {
    throw ApiError.badRequest(
      `Invalid task status transition from '${currentStatus}' to '${nextStatus}'`,
      null,
      'INVALID_STATUS_TRANSITION'
    );
  }
}

async function assertAssigneeExists(assigneeId) {
  if (!assigneeId) return;
  const user = await usersRepository.findSafeUserById(assigneeId);
  if (!user) {
    throw ApiError.badRequest('Specified assignee_id does not exist', null, 'ASSIGNEE_NOT_FOUND');
  }
}

export const tasksService = {
  /**
   * Lists tasks for a project after verifying project existence and ownership.
   */
  async listProjectTasks(projectId, currentUser, query = {}) {
    await projectsService.getProjectById(projectId, currentUser);

    const { page, limit, from, to } = parsePagination(query);
    const { items, total } = await tasksRepository.findByProjectId(projectId, {
      status: query.status,
      priority: query.priority,
      assigneeId: query.assigneeId,
      search: query.search,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
      from,
      to
    });

    return {
      tasks: items,
      meta: buildPaginationMeta(page, limit, total)
    };
  },

  /**
   * Creates a task within a project and recalculates project progress.
   */
  async createTask(projectId, payload) {
    const project = await projectsRepository.findById(projectId);
    if (!project) {
      throw ApiError.notFound('Project not found', 'PROJECT_NOT_FOUND');
    }

    if (payload.assignee_id) {
      await assertAssigneeExists(payload.assignee_id);
    }

    const taskData = {
      project_id: projectId,
      title: payload.title,
      description: payload.description ?? null,
      status: payload.status,
      priority: payload.priority,
      assignee_id: payload.assignee_id ?? null,
      due_date: payload.due_date ?? null
    };

    const createdTask = await tasksRepository.create(taskData);
    await tasksRepository.recalculateProjectProgress(projectId);

    return createdTask;
  },

  /**
   * Retrieves a single task after enforcing ownership of its parent project.
   */
  async getTaskById(taskId, currentUser) {
    const task = await tasksRepository.findById(taskId);
    if (!task) {
      throw ApiError.notFound('Task not found', 'TASK_NOT_FOUND');
    }

    await projectsService.getProjectById(task.project_id, currentUser);

    return task;
  },

  /**
   * Updates a task (admin only), validates status transitions, and recalculates project progress.
   */
  async updateTask(taskId, payload) {
    const existing = await tasksRepository.findById(taskId);
    if (!existing) {
      throw ApiError.notFound('Task not found', 'TASK_NOT_FOUND');
    }

    if (payload.status !== undefined) {
      assertValidStatusTransition(existing.status, payload.status);
    }

    if (payload.assignee_id !== undefined && payload.assignee_id !== null) {
      await assertAssigneeExists(payload.assignee_id);
    }

    const allowedFields = ['title', 'description', 'status', 'priority', 'assignee_id', 'due_date'];
    const updates = {};
    for (const field of allowedFields) {
      if (payload[field] !== undefined) {
        updates[field] = payload[field];
      }
    }

    const updatedTask = await tasksRepository.update(taskId, updates);
    await tasksRepository.recalculateProjectProgress(existing.project_id);

    return updatedTask;
  },

  /**
   * Updates only a task's status (admin only), validates transition, and recalculates project progress.
   */
  async updateTaskStatus(taskId, status) {
    const existing = await tasksRepository.findById(taskId);
    if (!existing) {
      throw ApiError.notFound('Task not found', 'TASK_NOT_FOUND');
    }

    assertValidStatusTransition(existing.status, status);

    const updatedTask = await tasksRepository.update(taskId, { status });
    await tasksRepository.recalculateProjectProgress(existing.project_id);

    return updatedTask;
  },

  /**
   * Deletes a task (admin only) and recalculates project progress.
   */
  async deleteTask(taskId) {
    const existing = await tasksRepository.findById(taskId);
    if (!existing) {
      throw ApiError.notFound('Task not found', 'TASK_NOT_FOUND');
    }

    await tasksRepository.deleteById(taskId);
    await tasksRepository.recalculateProjectProgress(existing.project_id);
  }
};
