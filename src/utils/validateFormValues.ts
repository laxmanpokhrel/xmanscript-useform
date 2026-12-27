import { validateValueWithYupSchema } from './validateValueWithYupSchema';
import { ValidateFormValuesProps } from '../@types';

export default async function validateFormValues({ validationSchema, values }: ValidateFormValuesProps) {
  // for validation function
  if (typeof validationSchema === 'function') return validationSchema(values, validateValueWithYupSchema);

  // for yup validation schema
  return validateValueWithYupSchema(validationSchema, values);
}
