import { dashboardService } from '../services/dashboard.service.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const dashboardController = {
  /**
   * Handles `GET /api/dashboard/stats` for admin users.
   */
  getStats: asyncHandler(async (_req, res) => {
    const stats = await dashboardService.getStats();
    return ApiResponse.ok(res, 'Dashboard statistics retrieved successfully', stats);
  })
};
