import { Router } from 'express';
import { ROLES } from '../constants/roles.js';
import { commentsController } from '../controllers/comments.controller.js';
import { tasksController } from '../controllers/tasks.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  createTaskCommentSchema,
  listTaskCommentsSchema,
  taskIdParamSchema,
  updateTaskSchema,
  updateTaskStatusSchema
} from '../validators/tasks.schemas.js';

const router = Router();

router.use(authenticate);

router.get('/:id', validate(taskIdParamSchema), tasksController.getById);
router.put('/:id', authorize(ROLES.ADMIN), validate(updateTaskSchema), tasksController.update);
router.delete('/:id', authorize(ROLES.ADMIN), validate(taskIdParamSchema), tasksController.remove);
router.patch(
  '/:id/status',
  authorize(ROLES.ADMIN),
  validate(updateTaskStatusSchema),
  tasksController.updateStatus
);

router.get('/:id/comments', validate(listTaskCommentsSchema), commentsController.listByTask);
router.post('/:id/comments', validate(createTaskCommentSchema), commentsController.create);

export default router;
