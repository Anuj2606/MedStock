export function errorHandler(error, request, response, next) {
  const status = Number.isInteger(error.statusCode) ? error.statusCode : 500;
  const isServerError = status >= 500;

  response.status(status).json({
    error: {
      code: typeof error.code === 'string' ? error.code : 'INTERNAL_SERVER_ERROR',
      message: isServerError ? 'Internal server error' : error.message,
      details: error.details ?? null,
    },
  });
}
