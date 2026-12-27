import { Schema } from 'yup';
import { IYupError } from '../@types';

// Puts the message where the value lives: `items[0].name` becomes `{ items: [{ name: message }] }`
function setNestedError(errorObject: Record<string, any>, path: string, message: string) {
  // yup writes keys that contain a dot as `["a.b"]`
  const keys = (path.match(/"[^"]+"|[^.[\]"]+/g) || []).map(key => key.replace(/"/g, ''));
  const lastKey = keys.pop() ?? '';
  let node = errorObject;
  keys.forEach((key, i) => {
    if (typeof node[key] !== 'object') node[key] = /^\d+$/.test(keys[i + 1] ?? lastKey) ? [] : {};
    node = node[key];
  });
  node[lastKey] = message;
}

// Function to validate values with a Yup validation schema
async function validateValueWithYupSchema(
  validationSchema: Schema<any>,
  values: Record<string, any>
): Promise<Record<string, any>> {
  try {
    // Validate the provided values against the Yup validation schema,
    // allowing multiple validation errors (abortEarly: false)
    if (typeof values === 'object' && validationSchema) await validationSchema.validate(values, { abortEarly: false });

    // If validation succeeds, return an empty object (no errors)
    return {};
  } catch (err: any) {
    // If it is not a validation error, set a default error message
    if (!Array.isArray(err.inner)) return { error: 'Error Validating form.' };

    const errorObject: Record<string, any> = {};
    err.inner.forEach(({ path, message }: IYupError) => setNestedError(errorObject, path || '', message));
    return errorObject;
  }
}

function getControlId(formName: string, controlName: string) {
  return `${formName ? `_${formName}` : ''}_form_field_${controlName}`;
}

export { validateValueWithYupSchema, getControlId };
