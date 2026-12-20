import { commentsService } from '../services/comments.service.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const commentsController = {
  listByTask: asyncHandler(async (req, res) => {
    const { comments, meta } = await commentsService.listTaskComments(
      req.params.id,
      req.user,
      req.query
    );
    return ApiResponse.ok(res, 'Task comments retrieved successfully', { comments }, meta);
  }),

  create: asyncHandler(async (req, res) => {
    const comment = await commentsService.addTaskComment(req.params.id, req.user, req.body);
    return ApiResponse.created(res, 'Comment added successfully', { comment });
  })
};
