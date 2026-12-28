# Form handle

The form handle is an object that controls a form from outside its component. A test, a step of a wizard or an assistant can use it to read the controls of a form, change them the way a user does, validate, submit and move the focus.

## Getting the handle

`useForm` returns the handle:

```tsx
const { register, handle } = useForm({
  formName: 'user_detail_form',
  initialValues: { fullName: '', plan: 'free' },
});
```

Inside a `FormProvider`, every form also puts its handle in the context:

```tsx
import { useFormContextData, useFormsContextData } from '@xmanscript/useform';

// one form
const { handle, isMounted, state } = useFormContextData('user_detail_form');

// every form of the provider, by form name
const forms = useFormsContextData();
```

The handle is the same object from the mount of the form component to its unmount. Its functions work on the latest state and props of the form, so a copy that you keep does not go out of date.

## When a form can be used

Check two values before you use a handle from the context.

- `isMounted` is in the context entry of the form. It is true from the mount of the form component to its unmount, and a change re-renders the components that read the context. The context keeps the values of a form after it unmounts, and its handle then still works on the last state, so `submit()` would still call `submitHandler`.
- `isReady` is in `formState`, and in `state` of the context entry. It is true when the form has its starting values. Without a prefill it is true from the first render. With a prefill it is false from the mount and becomes true when the prefill ends, also when the prefill failed. `resetForm()` does not change it.

```tsx
const forms = useFormsContextData();
const usable = Object.entries(forms).filter(([, form]) => form.isMounted && form.state.isReady);
```

## The functions

| Function | Returns | What it does |
|---|---|---|
| `describeControls()` | `IControlDescription[]` | Lists the controls of the form. |
| `getValues()` | `Record<string, any>` | Gives the current values. |
| `getErrors()` | `Record<string, any>` | Gives the current errors. |
| `changeValue(controlName, value)` | nothing | Changes one control through the steps of its `onChange`. |
| `changeValues(update)` | nothing | Changes several controls, in the order of the keys. |
| `validate()` | `Promise<Record<string, any>>` | Validates the form and shows the errors. |
| `submit()` | `Promise<FormSubmitResult>` | Submits the form and gives the outcome. |
| `focusControl(controlName)` | `boolean` | Scrolls to a control and focuses it. |

The types `IFormHandle`, `IControlDescription` and `FormSubmitResult` are exported from the package.

## describeControls

```ts
interface IControlDescription {
  name: string;
  type: string; // "string", "number", "boolean", "date", "array", "object", "mixed" or "unknown"
  required: boolean;
  label?: string;
  description?: string;
  options?: Array<{ label: string; value: unknown }>;
  registered: boolean;
  enabled: boolean;
}
```

When `validationSchema` is a yup object schema, the controls come from the schema. The schema is described with the current values, so a `when` condition gives the result for those values.

- `type` is the type of the yup schema. A tuple is an `"array"`.
- `required` is true when the schema accepts neither `undefined` nor `null`, as after `required()`.
- `label` comes from `label()`.
- `description` comes from `meta({ description })`.
- `options` comes from `meta({ options })`, or from `oneOf()` when `meta()` has no options. A bare value is its own label.
- A nested object is described field by field, with dotted names such as `address.city`.
- A list is one control of the type `"array"`.

When `validationSchema` is a function or is absent, the controls are the keys of `initialValues`. The type comes from the initial value, and `required` is false.

A yup schema often leaves out the controls that need no validation. So the list also has the keys of `initialValues`, the names in the `controls` input and the names that called `register()`, when the schema does not describe them.

`registered` is true when a control with this name called `register()` in the latest render. `enabled` is the same value as `register(name).enable`.

### The `controls` input

Use the `controls` input of `useForm` for what the schema and the initial values do not say. Each field of an entry replaces the same field of the description.

```tsx
import { array, object, string } from 'yup';

const { handle } = useForm({
  formName: 'user_detail_form',
  initialValues: { fullName: '', plan: 'free', born: '', address: { city: '' }, tags: [] },
  validationSchema: object({
    fullName: string().required().label('Full name'),
    plan: string().oneOf(['free', 'paid']),
    address: object({ city: string().required() }),
    tags: array(string()),
  }),
  controls: {
    fullName: { description: 'As in the passport' },
    born: { type: 'date', label: 'Date of birth' },
  },
});

handle.describeControls();
// [
//   { name: 'fullName', type: 'string', required: true, label: 'Full name', description: 'As in the passport', ... },
//   { name: 'plan', type: 'string', required: false, options: [{ label: 'free', value: 'free' }, { label: 'paid', value: 'paid' }], ... },
//   { name: 'address.city', type: 'string', required: true, ... },
//   { name: 'tags', type: 'array', required: false, ... },
//   { name: 'born', type: 'date', required: false, label: 'Date of birth', ... },
// ]
```

## changeValue and changeValues

`changeValue(controlName, value)` does what `register(controlName).onChange(value)` does. It runs the same steps in the same order:

1. `setEnable` of the control.
2. `touchOnChange`.
3. `setCustomValue` of the control.
4. `onChangeInterceptor`.

`setEnable` and `setCustomValue` are the ones that the control passed to `register()` in the latest render. A control that is not registered can be changed too. Then steps 1 and 3 do not run.

The value is always taken as a value. An object with a `target` key is not read as an event.

`changeValues(update)` calls `changeValue` for each key of `update`, in the order of the keys. All the changes stay, also when they happen in one tick. The `setEnable` of a key gets the values with the keys before it.

```ts
handle.changeValue('fullName', 'Sita Sharma');
handle.changeValues({ plan: 'paid', born: '1990-04-12' });
```

`sandBoxObject.setValues` and the `setValues` of `useForm` write the values directly and skip these steps. Use them when you want that. Use the handle when the form has to react as it does to a user.

### Nested names

The form keeps a nested object as one control. With the schema above, `address` is the control and its value is `{ city: '' }`. A dotted name from `describeControls()` is a part of that value.

- `changeValue('address.city', 'Pokhara')` changes that part and runs the steps of the control `address`. Its `setEnable` and `setCustomValue` get the whole object.
- A path into a list works the same way: `changeValue('items[0].name', 'Pen')`.
- `registered` and `enabled` of `address.city` are those of the control `address`.
- `focusControl('address.city')` focuses the element with the id `getControlId(formName, 'address.city')` when there is one, and the control `address` when there is none.

A form that has a control with a dot in its own name, such as `register('a.b')`, keeps that name as it is.

## validate

`validate()` runs the validation that a submit runs. It sets the errors and marks the controls that have an error as touched, so that their messages show. It scrolls to the first control that has an error when `scrollToErrorControl` is true. It never calls `submitHandler`.

It resolves with the error object. The object is `{}` when the form is valid, and when the form has no `validationSchema`. It rejects when a validation function throws.

```ts
const errors = await handle.validate();
if (!Object.keys(errors).length) goToNextStep();
```

## submit

`submit()` does what `onSubmitHandler()` does and resolves with the outcome. It never rejects.

| Result | Meaning |
|---|---|
| `{ status: 'submitted' }` | The validation passed and `submitHandler` finished, if the form has one. |
| `{ status: 'invalid', errors }` | The validation failed. `errors` is the error object, and `submitHandler` did not run. |
| `{ status: 'failed', error }` | The validation, `onSubmitDataInterceptor` or `submitHandler` threw `error`. The error is also in `formState.submissionError`. |
| `{ status: 'skipped', reason: 'nested' }` | The form is a nested form. |
| `{ status: 'skipped', reason: 'submitting' }` | The form is submitting already. |

```ts
const result = await handle.submit();
if (result.status === 'invalid') console.log(result.errors);
```

`onSubmitHandler()` works as before. It still rejects when the save fails.

## focusControl

`focusControl(controlName)` finds the element with the id `getControlId(formName, controlName)`. That is the `id` that `register(controlName)` gives. It scrolls the element to the center of the view and focuses it, and returns true. It returns false when the document has no such element.

`getControlId` is exported from the package:

```ts
import { getControlId } from '@xmanscript/useform';

const id = getControlId('user_detail_form', 'fullName');
```

## Reading after a change

`getValues()`, `validate()` and `submit()` see a change that a control or the handle made in the same tick, before React renders it. `getErrors()` has the errors of a `validate()` or `submit()` call as soon as that call resolves.

```ts
handle.changeValue('fullName', 'Sita Sharma');
handle.getValues().fullName; // 'Sita Sharma'
const result = await handle.submit(); // submits 'Sita Sharma'
```

A change made with a raw setter such as `setValues` shows in the handle after the next render.
