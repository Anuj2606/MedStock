import { useCallback, useState } from 'react';

/** Field errors plus helpers for validate-on-blur, clear-on-change and focus-first-invalid. */
export function useFormErrors(validate) {
  const [errors, setErrors] = useState({});

  /** Validate every field; show the errors and focus the first invalid one. Returns true when valid. */
  const validateAll = useCallback((values, formElement) => {
    const next = validate(values);
    setErrors(next);
    if (Object.keys(next).length > 0) {
      const first = [...(formElement?.elements || [])].find((el) => el.name && next[el.name]);
      first?.focus();
      return false;
    }
    return true;
  }, [validate]);

  /** Re-check one field (call on blur, or on change once an error is showing). */
  const checkField = useCallback((name, values) => {
    const message = validate(values)[name];
    setErrors((current) => {
      if (!message && !current[name]) return current;
      const next = { ...current };
      if (message) next[name] = message;
      else delete next[name];
      return next;
    });
  }, [validate]);

  const clearErrors = useCallback(() => setErrors({}), []);

  return { errors, setErrors, validateAll, checkField, clearErrors };
}

/** Map a server VALIDATION_ERROR's details onto field names. */
export function fieldErrorsFromApi(error) {
  if (error?.code !== 'VALIDATION_ERROR' || !Array.isArray(error.details)) return {};
  return Object.fromEntries(
    error.details
      .filter((detail) => detail.path)
      .map((detail) => [detail.path.split('.')[0], detail.message]),
  );
}

export const isBlank = (value) => !String(value ?? '').trim();
export const isWholeNumber = (value) => /^\d+$/.test(String(value).trim());
