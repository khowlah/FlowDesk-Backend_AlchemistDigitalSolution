export class ApiResponse {
  /**
   * Standardized API response envelope.
   * @param {number} statusCode - HTTP status code.
   * @param {string} message - Response summary message.
   * @param {unknown} [data=null] - Payload data.
   * @param {object|null} [meta=null] - Optional metadata such as pagination.
   */
  constructor(statusCode, message, data = null, meta = null) {
    this.statusCode = statusCode;
    this.success = statusCode >= 200 && statusCode < 400;
    this.message = message;
    this.data = data;
    if (meta !== null) {
      this.meta = meta;
    }
  }

  toJSON() {
    const payload = {
      success: this.success,
      message: this.message,
      data: this.data
    };
    if (this.meta !== undefined && this.meta !== null) {
      payload.meta = this.meta;
    }
    return payload;
  }

  static ok(res, message, data = null, meta = null) {
    const response = new ApiResponse(200, message, data, meta);
    return res.status(200).json(response.toJSON());
  }

  static created(res, message, data = null, meta = null) {
    const response = new ApiResponse(201, message, data, meta);
    return res.status(201).json(response.toJSON());
  }
}
