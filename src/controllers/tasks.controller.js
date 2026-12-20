import { tasksService } from '../services/tasks.service.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const tasksController = {
  listByProject: asyncHandler(async (req, res) => {
    const { tasks, meta } = await tasksService.listProjectTasks(req.params.id, req.user, req.query);
    return ApiResponse.ok(res, 'Project tasks retrieved successfully', { tasks }, meta);
  }),

  create: asyncHandler(async (req, res) => {
    const task = await tasksService.createTask(req.params.id, req.body);
    return ApiResponse.created(res, 'Task created successfully', { task });
  }),

  getById: asyncHandler(async (req, res) => {
    const task = await tasksService.getTaskById(req.params.id, req.user);
    return ApiResponse.ok(res, 'Task retrieved successfully', { task });
  }),

  update: asyncHandler(async (req, res) => {
    const task = await tasksService.updateTask(req.params.id, req.body);
    return ApiResponse.ok(res, 'Task updated successfully', { task });
  }),

  updateStatus: asyncHandler(async (req, res) => {
    const task = await tasksService.updateTaskStatus(req.params.id, req.body.status);
    return ApiResponse.ok(res, 'Task status updated successfully', { task });
  }),

  remove: asyncHandler(async (req, res) => {
    await tasksService.deleteTask(req.params.id);
    return ApiResponse.ok(res, 'Task deleted successfully', null);
  })
};
