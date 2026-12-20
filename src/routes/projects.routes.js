import { Router } from 'express';
import { ROLES } from '../constants/roles.js';
import { projectsController } from '../controllers/projects.controller.js';
import { tasksController } from '../controllers/tasks.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  createProjectSchema,
  listProjectsSchema,
  projectIdParamSchema,
  updateProjectSchema
} from '../validators/projects.schemas.js';
import { createTaskSchema, listProjectTasksSchema } from '../validators/tasks.schemas.js';

const router = Router();

router.use(authenticate);

router.get('/', validate(listProjectsSchema), projectsController.list);
router.post('/', authorize(ROLES.ADMIN), validate(createProjectSchema), projectsController.create);
router.get('/:id', validate(projectIdParamSchema), projectsController.getById);
router.put('/:id', authorize(ROLES.ADMIN), validate(updateProjectSchema), projectsController.update);
router.delete('/:id', authorize(ROLES.ADMIN), validate(projectIdParamSchema), projectsController.remove);

router.get('/:id/tasks', validate(listProjectTasksSchema), tasksController.listByProject);
router.post(
  '/:id/tasks',
  authorize(ROLES.ADMIN),
  validate(createTaskSchema),
  tasksController.create
);

export default router;
