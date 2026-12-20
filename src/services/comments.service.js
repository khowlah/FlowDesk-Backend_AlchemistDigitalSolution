import { tasksRepository } from '../repositories/tasks.repository.js';
import { buildPaginationMeta, parsePagination } from '../utils/pagination.js';
import { tasksService } from './tasks.service.js';

export const commentsService = {
  /**
   * Lists comments for a task after verifying task existence and project ownership.
   */
  async listTaskComments(taskId, currentUser, query = {}) {
    await tasksService.getTaskById(taskId, currentUser);

    const { page, limit, from, to } = parsePagination(query);
    const { items, total } = await tasksRepository.findCommentsByTaskId(taskId, { from, to });

    return {
      comments: items,
      meta: buildPaginationMeta(page, limit, total)
    };
  },

  /**
   * Adds a comment to a task after verifying task existence and project ownership.
   * Always sets author_id from the authenticated user.
   */
  async addTaskComment(taskId, currentUser, payload) {
    await tasksService.getTaskById(taskId, currentUser);

    return tasksRepository.createComment({
      task_id: taskId,
      author_id: currentUser.id,
      content: payload.content.trim()
    });
  }
};
