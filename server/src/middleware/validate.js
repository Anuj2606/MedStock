export function validate(schema, source = 'body') {
  return (request, response, next) => {
    const result = schema.safeParse(request[source]);

    if (!result.success) {
      const error = new Error('Request validation failed');
      error.statusCode = 400;
      error.code = 'VALIDATION_ERROR';
      error.details = result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }));
      return next(error);
    }

    request.validated ??= {};
    request.validated[source] = result.data;
    return next();
  };
}
