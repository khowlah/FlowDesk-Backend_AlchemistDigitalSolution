import { projectsService } from '../services/projects.service.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const projectsController = {
  list: asyncHandler(async (req, res) => {
    const { projects, meta } = await projectsService.listProjects(req.user, req.query);
    return ApiResponse.ok(res, 'Projects retrieved successfully', { projects }, meta);
  }),

  create: asyncHandler(async (req, res) => {
    const project = await projectsService.createProject(req.body);
    return ApiResponse.created(res, 'Project created successfully', { project });
  }),

  getById: asyncHandler(async (req, res) => {
    const project = await projectsService.getProjectById(req.params.id, req.user);
    return ApiResponse.ok(res, 'Project retrieved successfully', { project });
  }),

  update: asyncHandler(async (req, res) => {
    const project = await projectsService.updateProject(req.params.id, req.body);
    return ApiResponse.ok(res, 'Project updated successfully', { project });
  }),

  remove: asyncHandler(async (req, res) => {
    await projectsService.deleteProject(req.params.id);
    return ApiResponse.ok(res, 'Project deleted successfully', null);
  })
};
