import { Router } from 'express';
import { ROLES } from '../constants/roles.js';
import { dashboardController } from '../controllers/dashboard.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';

const router = Router();

/**
 * Admin-only dashboard summary metrics.
 * Mounted at `/api/dashboard`.
 */
router.get('/stats', authenticate, authorize(ROLES.ADMIN), dashboardController.getStats);

export default router;
