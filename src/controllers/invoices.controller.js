import { invoicesService } from '../services/invoices.service.js';
import { ApiResponse } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const invoicesController = {
  list: asyncHandler(async (req, res) => {
    const { invoices, meta } = await invoicesService.listInvoices(req.query, req.user);
    return ApiResponse.ok(res, 'Invoices retrieved successfully', { invoices }, meta);
  }),

  create: asyncHandler(async (req, res) => {
    const invoice = await invoicesService.createInvoice(req.body);
    return ApiResponse.created(res, 'Invoice created successfully', { invoice });
  }),

  getById: asyncHandler(async (req, res) => {
    const invoice = await invoicesService.getInvoiceById(req.params.id, req.user);
    return ApiResponse.ok(res, 'Invoice retrieved successfully', { invoice });
  }),

  update: asyncHandler(async (req, res) => {
    const invoice = await invoicesService.updateInvoice(req.params.id, req.body);
    return ApiResponse.ok(res, 'Invoice updated successfully', { invoice });
  }),

  remove: asyncHandler(async (req, res) => {
    const result = await invoicesService.deleteInvoice(req.params.id);
    return ApiResponse.ok(res, 'Invoice deleted successfully', result);
  }),

  updateStatus: asyncHandler(async (req, res) => {
    const invoice = await invoicesService.updateInvoiceStatus(req.params.id, req.body.status);
    return ApiResponse.ok(res, 'Invoice status updated successfully', { invoice });
  })
};
