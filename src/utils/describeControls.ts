import { IControlDescription, IUseFormInputProps } from '../@types';
import { getPath } from './controlPath';

// `registered` and `enabled` are known in the hook only
type DescribedControl = Omit<IControlDescription, 'registered' | 'enabled'>;

type DescribeControlsProps = Pick<IUseFormInputProps, 'validationSchema' | 'initialValues' | 'controls'> & {
  values: Record<string, any>;
  registeredNames: string[];
};

const yupTypes: Record<string, string> = {
  string: 'string',
  number: 'number',
  boolean: 'boolean',
  date: 'date',
  array: 'array',
  tuple: 'array',
  object: 'object',
  mixed: 'mixed',
};

function getValueType(value: unknown) {
  if (value === null || value === undefined) return 'unknown';
  if (Array.isArray(value)) return 'array';
  if (value instanceof Date) return 'date';
  return ['string', 'number', 'boolean', 'object'].includes(typeof value) ? typeof value : 'unknown';
}

// An optional field of a description is left out when there is nothing to say
function withoutUndefined(object: Record<string, any> = {}) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));
}

// Options are `{ label, value }`. A bare value, as in yup's `oneOf`, is its own label.
function getOptions(list: unknown): IControlDescription['options'] {
  if (!Array.isArray(list) || !list.length) return undefined;
  return list.map(item =>
    item && typeof item === 'object' && 'value' in item
      ? { label: String(item.label ?? item.value), value: item.value }
      : { label: String(item), value: item }
  );
}

function describeYupField(field: Record<string, any>) {
  // `oneOf(ref('other'))` is described as the ref, which is not a value
  const oneOf = (field.oneOf || []).filter((item: any) => item?.type !== 'ref');
  return withoutUndefined({
    type: yupTypes[field.type] || 'unknown',
    // yup's `required()`: neither undefined nor null is valid
    required: field.optional === false && field.nullable === false,
    label: field.label,
    description: typeof field.meta?.description === 'string' ? field.meta.description : undefined,
    options: getOptions(field.meta?.options) || getOptions(oneOf),
  });
}

// An object is described field by field, everything else is one control
function describeYupFields(fields: Record<string, any>, parentKeys: string[], described: DescribedControl[]) {
  Object.entries(fields).forEach(([key, field]) => {
    const keys = [...parentKeys, key];
    if (field.type === 'object' && Object.keys(field.fields || {}).length)
      describeYupFields(field.fields, keys, described);
    else described.push({ name: getPath(keys), ...describeYupField(field) } as DescribedControl);
  });
}

// The controls of a form: those of the yup schema, then what `initialValues`, `controls` and `register` add to them
export default function describeControls({
  validationSchema,
  initialValues,
  values,
  controls = {},
  registeredNames,
}: DescribeControlsProps): DescribedControl[] {
  const described: DescribedControl[] = [];

  // the conditions of the schema need the current values
  const schema: Record<string, any> | undefined =
    typeof validationSchema === 'function' ? undefined : validationSchema?.describe({ value: values });
  if (schema?.fields) describeYupFields(schema.fields, [], described);

  // a nested object of the schema is described already, by its fields
  const known = new Set([...Object.keys(schema?.fields || {}), ...described.map(({ name }) => name)]);
  function add(name: string, value: unknown) {
    if (known.has(name)) return;
    known.add(name);
    described.push({ name, type: getValueType(value), required: false });
  }
  Object.keys(initialValues).forEach(name => add(name, initialValues[name]));
  [...Object.keys(controls), ...registeredNames].forEach(name => add(name, values[name]));

  return described.map(control => ({ ...control, ...withoutUndefined(controls[control.name]) }));
}
