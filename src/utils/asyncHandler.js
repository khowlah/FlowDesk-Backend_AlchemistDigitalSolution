/**
 * Wraps async Express route handlers and forwards rejections to Express error middleware.
 * @param {Function} fn - Async controller function.
 * @returns {Function} Express middleware function.
 */
export const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};
