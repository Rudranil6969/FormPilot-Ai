const ALLOWED_TYPES = new Set([
  'text',
  'textarea',
  'email',
  'number',
  'date',
  'radio',
  'checkbox',
  'select',
  'other'
]);

const MAX_FIELDS = 200;
const MAX_OPTIONS = 200;
const MAX_TEXT_LENGTH = 2000;
const MAX_URL_LENGTH = 2048;

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
    this.statusCode = 400;
  }
}

function assertOptionalString(value, fieldName, maxLen = MAX_TEXT_LENGTH) {
  if (value === undefined) return '';
  if (typeof value !== 'string') {
    throw new ValidationError(`"${fieldName}" must be a string`);
  }
  return value.slice(0, maxLen);
}

function validateField(raw, index) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ValidationError(`fields[${index}] must be an object`);
  }
  if ('value' in raw) {
    throw new ValidationError(`fields[${index}] must not include a "value" property`);
  }
  if (typeof raw.fieldId !== 'string' || raw.fieldId.trim().length === 0) {
    throw new ValidationError(`fields[${index}].fieldId must be a non-empty string`);
  }
  if (typeof raw.type !== 'string' || !ALLOWED_TYPES.has(raw.type)) {
    throw new ValidationError(`fields[${index}].type is invalid`);
  }

  const required = raw.required === undefined ? false : raw.required;
  if (typeof required !== 'boolean') {
    throw new ValidationError(`fields[${index}].required must be a boolean`);
  }

  const sensitive = raw.sensitive === undefined ? false : raw.sensitive;
  if (typeof sensitive !== 'boolean') {
    throw new ValidationError(`fields[${index}].sensitive must be a boolean`);
  }

  let options = [];
  if (raw.options !== undefined) {
    if (!Array.isArray(raw.options)) {
      throw new ValidationError(`fields[${index}].options must be an array`);
    }
    if (raw.options.length > MAX_OPTIONS) {
      throw new ValidationError(`fields[${index}].options exceeds maximum length`);
    }
    options = raw.options.map((opt, optIdx) => {
      if (typeof opt !== 'string') {
        throw new ValidationError(`fields[${index}].options[${optIdx}] must be a string`);
      }
      return opt.slice(0, MAX_TEXT_LENGTH);
    });
  }

  return {
    fieldId: raw.fieldId.trim().slice(0, 128),
    type: raw.type,
    label: assertOptionalString(raw.label, `fields[${index}].label`),
    placeholder: assertOptionalString(raw.placeholder, `fields[${index}].placeholder`),
    instructions: assertOptionalString(raw.instructions, `fields[${index}].instructions`),
    error: assertOptionalString(raw.error, `fields[${index}].error`),
    required,
    options,
    sensitive
  };
}

export function validateContextPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ValidationError('Request body must be a JSON object');
  }

  if (!Array.isArray(body.fields)) {
    throw new ValidationError('"fields" must be an array');
  }
  if (body.fields.length > MAX_FIELDS) {
    throw new ValidationError(`"fields" exceeds maximum of ${MAX_FIELDS}`);
  }

  let seq;
  if (body.seq !== undefined) {
    if (!Number.isInteger(body.seq) || body.seq < 0) {
      throw new ValidationError('"seq" must be a non-negative integer');
    }
    seq = body.seq;
  }

  const pageUrl = assertOptionalString(body.pageUrl, 'pageUrl', MAX_URL_LENGTH);
  const pageTitle = assertOptionalString(body.pageTitle, 'pageTitle', 512);
  const fields = body.fields.map(validateField);

  let activeFieldId = null;
  if (body.activeFieldId !== undefined && body.activeFieldId !== null) {
    if (typeof body.activeFieldId !== 'string' || body.activeFieldId.trim().length === 0) {
      throw new ValidationError('"activeFieldId" must be a non-empty string or null');
    }
    activeFieldId = body.activeFieldId.trim().slice(0, 128);
  }

  const activeField = activeFieldId
    ? fields.find((f) => f.fieldId === activeFieldId) || null
    : null;

  if (activeField && activeField.sensitive) {
    throw new ValidationError('Sensitive fields cannot be set as active context');
  }

  let activeFieldValue = null;
  if (body.activeFieldValue !== undefined && body.activeFieldValue !== null) {
    if (typeof body.activeFieldValue !== 'string') {
      throw new ValidationError('"activeFieldValue" must be a string or null');
    }
    if (!activeField) {
      throw new ValidationError('"activeFieldValue" requires a matching non-sensitive activeFieldId');
    }
    activeFieldValue = body.activeFieldValue.slice(0, MAX_TEXT_LENGTH);
  }

  return {
    pageUrl,
    pageTitle,
    fields,
    activeFieldId,
    activeFieldValue,
    seq
  };
}
