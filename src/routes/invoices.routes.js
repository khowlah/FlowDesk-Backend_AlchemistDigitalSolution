import { Router } from 'express';
import { ROLES } from '../constants/roles.js';
import { invoicesController } from '../controllers/invoices.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  createInvoiceSchema,
  deleteInvoiceSchema,
  getInvoiceByIdSchema,
  listInvoicesSchema,
  updateInvoiceSchema,
  updateInvoiceStatusSchema
} from '../validators/invoices.schemas.js';

const router = Router();

router.use(authenticate);

router.get('/', validate(listInvoicesSchema), invoicesController.list);
router.post('/', authorize(ROLES.ADMIN), validate(createInvoiceSchema), invoicesController.create);
router.get('/:id', validate(getInvoiceByIdSchema), invoicesController.getById);
router.put('/:id', authorize(ROLES.ADMIN), validate(updateInvoiceSchema), invoicesController.update);
router.delete('/:id', authorize(ROLES.ADMIN), validate(deleteInvoiceSchema), invoicesController.remove);
router.patch(
  '/:id/status',
  authorize(ROLES.ADMIN),
  validate(updateInvoiceStatusSchema),
  invoicesController.updateStatus
);

export default router;
