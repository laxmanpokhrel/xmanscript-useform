// Runs against the built package: `npm test` builds first.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

const { window } = new JSDOM('<!doctype html><div id="root"></div>', { url: 'http://localhost/' });
Object.assign(globalThis, { window, document: window.document, Event: window.Event, IS_REACT_ACT_ENVIRONMENT: true });

const React = require('react');
const { createRoot } = require('react-dom/client');
const yup = require('yup');
const { FormProvider, useForm, useFormContextData } = require('../lib');
const { default: getDifferenceObject } = require('../lib/utils/getDifferenceObject');

const h = React.createElement;
const { act } = React;
const wait = (ms = 20) => act(() => new Promise(resolve => setTimeout(resolve, ms)));
const later = (value, ms = 10) => new Promise(resolve => setTimeout(() => resolve(value), ms));
const failLater = () => new Promise((_, reject) => setTimeout(() => reject(new Error('500')), 10));
const nameSchema = yup.object({ name: yup.string().required('Required') });
const consoleErrors = [];
console.error = (...args) => consoleErrors.push(args.join(' '));

let root;
afterEach(async () => {
  await act(() => root?.unmount());
  root = null;
  consoleErrors.length = 0;
});

// Mounts useForm. `t.form` and `t.ctx` are the latest output; `show` mounts, changes or removes the form.
async function mount(options, provider) {
  const t = {};
  const Form = props => {
    t.form = useForm({ formName: 'form', initialValues: { name: '' }, ...props });
    return h('input', { id: t.form.register('name').id });
  };
  const Watch = () => {
    t.ctx = useFormContextData('form');
    return null;
  };
  root = createRoot(document.getElementById('root'));
  t.show = next =>
    act(() => root.render(provider ? h(FormProvider, { settings: provider }, next && h(Form, next), h(Watch)) : h(Form, next)));
  t.change = (name, value, registerOptions) => act(() => t.form.register(name, registerOptions).onChange(value));
  t.submit = async () => {
    act(() => void t.form.onSubmitHandler({ preventDefault() {} }));
    await wait(40);
  };
  await t.show(options);
  return t;
}
const leavingIsBlocked = () => !window.dispatchEvent(new window.Event('beforeunload', { cancelable: true }));

test('a failed save is reported as a failure, also when submitHandler is not an async function', async () => {
  const t = await mount({ submitHandler: () => failLater() });
  await t.submit();
  assert.equal(t.form.formState.isSubmissionSuccess, false);
  assert.equal(t.form.formState.isSubmissionError, true);
  assert.equal(t.form.formState.submissionError.message, '500');
});

test('onSubmitHandler still rejects for callers that await it', async () => {
  const t = await mount({ submitHandler: async () => failLater() });
  await act(() => assert.rejects(t.form.onSubmitHandler(), /500/));
});

test('submitting twice saves once, and the submit interceptor runs once', async () => {
  let saves = 0;
  let intercepted = 0;
  const t = await mount({
    onSubmitDataInterceptor: values => {
      intercepted += 1;
      return values;
    },
    submitHandler: async () => {
      saves += 1;
      await later();
    },
  });
  act(() => void t.form.onSubmitHandler());
  await t.submit();
  assert.deepEqual([saves, intercepted], [1, 1]);
  await t.submit();
  assert.equal(saves, 2);
});

test('prefill merges over initialValues, and controlFiller wins over formPreFiller', async () => {
  const t = await mount({
    initialValues: { name: 'initial', city: 'initial', zip: 'initial' },
    preFill: {
      formPreFiller: { enable: true, fn: () => later({ name: 'form', city: 'form' }, 100) },
      controlFiller: { city: { enable: true, fn: () => later('control') } },
    },
  });
  assert.equal(t.form.formState.isPreFillingForm, true);
  await wait(200);
  assert.deepEqual(t.form.values, { name: 'form', city: 'control', zip: 'initial' });
  assert.equal(t.form.formState.isPreFillingForm, false);
  assert.equal(t.form.formState.hasChanges, false);
});

test('disabled prefill leaves initialValues alone, and controlFiller works without formPreFiller', async () => {
  const t = await mount({
    initialValues: { name: 'Harka', city: '' },
    preFill: { controlFiller: { city: { enable: true, fn: () => 'Pokhara' }, name: { enable: false, fn: () => 'x' } } },
  });
  await wait();
  assert.deepEqual(t.form.values, { name: 'Harka', city: 'Pokhara' });
});

test('a failed prefill is logged and the form stays usable', async () => {
  const t = await mount({ preFill: { formPreFiller: { enable: true, fn: failLater } } });
  await wait(40);
  assert.equal(t.form.formState.isPreFillingForm, false);
  assert.ok(consoleErrors.some(e => e.includes('500')));
});

test('reopening a form prefills it again', async () => {
  const record = id => ({ preFill: { formPreFiller: { enable: true, fn: () => later({ name: `record ${id}` }) } } });
  const t = await mount(record(1), {});
  await wait(40);
  await t.show(null);
  await t.show(record(2));
  await wait(40);
  assert.equal(t.form.values.name, 'record 2');
});

test('persistValues keeps initialValues on first open and typed values on reopen', async () => {
  const options = { persistValues: true, initialValues: { name: 'Harka' } };
  const t = await mount(options, {});
  assert.equal(t.form.values.name, 'Harka');
  await t.change('name', 'typed');
  await t.show(null);
  await t.show(options);
  assert.equal(t.form.values.name, 'typed');
});

test('a persisted, prefilled form keeps its prefilled baseline when it reopens', async () => {
  let packet;
  const options = {
    persistValues: true,
    initialValues: { name: '', city: '' },
    preFill: { formPreFiller: { enable: true, fn: () => later({ name: 'Sita', city: 'Pokhara' }) } },
    submitHandler: p => {
      packet = p;
    },
  };
  const t = await mount(options, {});
  await wait(40);
  await t.change('city', 'Kathmandu');
  await t.show(null);
  await t.show(options);
  await t.submit();
  assert.deepEqual(packet.differencePacket, { city: 'Kathmandu' });
});

test('closing a persisted form before its prefill ends does not skip the prefill next time', async () => {
  const options = { persistValues: true, preFill: { formPreFiller: { enable: true, fn: () => later({ name: 'Sita' }) } } };
  const t = await mount(options, {});
  await t.show(null);
  await wait(40);
  await t.show(options);
  await wait(40);
  assert.equal(t.form.values.name, 'Sita');
});

test('preventUnload warns only while there are unsaved changes', async () => {
  const t = await mount({ settings: { preventUnload: true }, validationSchema: nameSchema, submitHandler: async () => {} });
  assert.equal(leavingIsBlocked(), false, 'untouched');
  await t.change('name', 'edit');
  await wait(350);
  assert.equal(t.form.formState.hasChanges, true);
  assert.equal(leavingIsBlocked(), true, 'edited');
  await t.submit();
  assert.equal(leavingIsBlocked(), false, 'saved');
  await t.change('name', 'edited again');
  assert.equal(leavingIsBlocked(), true, 'edited after saving');
  await act(() => root.unmount());
  assert.equal(leavingIsBlocked(), false, 'closed');
});

test('preventUnload is off by default, can come from the provider, and the form overrides it', async () => {
  const cases = [
    [{}, {}, false],
    [{ settings: { DEBOUNCE_TIME: 10 } }, { preventUnload: true }, true],
    [{ settings: { preventUnload: false } }, { preventUnload: true }, false],
  ];
  for (const [options, provider, expected] of cases) {
    const t = await mount(options, provider);
    await t.change('name', 'edit');
    assert.equal(leavingIsBlocked(), expected, JSON.stringify([options, provider]));
    await act(() => root.unmount());
  }
});

test('getDifferenceObject returns the changed parts', () => {
  const day = n => new Date(2000, 0, n);
  const cases = [
    [{ a: 1, b: 2 }, { a: 1, b: 3 }, { b: 3 }],
    [{ d: day(1) }, { d: day(2) }, { d: day(2) }],
    [{ d: day(1) }, { d: day(1) }, {}],
    [{ d: null }, { d: day(1) }, { d: day(1) }],
    [{ d: day(1) }, { d: null }, { d: null }],
    [{ tags: ['a', 'b'] }, { tags: ['a'] }, { tags: ['a'] }],
    [{ tags: [{ id: 1 }] }, { tags: [{ id: 1 }] }, {}],
    [{ tags: [{ id: 1 }] }, { tags: [{ id: 2 }] }, { tags: [{ id: 2 }] }],
    [{ o: { x: 1, y: 1 } }, { o: { x: 1, y: 2 } }, { o: { y: 2 } }],
    [{ a: 1 }, { b: 1 }, { a: undefined, b: 1 }],
  ];
  for (const [before, after, expected] of cases) assert.deepEqual(getDifferenceObject(before, after), expected);
});

test('two changes in one event are both kept, with and without onChangeInterceptor', async () => {
  for (const onChangeInterceptor of [undefined, ({ values }) => values]) {
    const t = await mount({ initialValues: { city: '', zip: '' }, onChangeInterceptor });
    act(() => {
      t.form.register('city').onChange('Pokhara');
      t.form.register('zip').onChange('33700');
    });
    assert.deepEqual(t.form.values, { city: 'Pokhara', zip: '33700' });
    await act(() => root.unmount());
  }
});

test('a checkbox gives true and false', async () => {
  const t = await mount({ initialValues: { agree: false } });
  const event = checked => ({ target: { type: 'checkbox', value: 'on', checked }, stopPropagation() {} });
  await t.change('agree', event(true));
  assert.equal(t.form.values.agree, true);
  await t.change('agree', event(false));
  assert.equal(t.form.values.agree, false);
});

test('resetForm works more than once in a provider and clears the submit state', async () => {
  const t = await mount({ submitHandler: async () => {} }, {});
  await t.change('name', 'x');
  await t.submit();
  act(() => t.form.resetForm());
  act(() => t.form.resetForm());
  assert.equal(t.form.values.name, '');
  assert.equal(t.form.formState.isSubmissionSuccess, false);
  assert.equal(t.ctx.values.name, '');
});

test('resetForm goes back to the prefilled values, also through the context', async () => {
  const options = {
    initialValues: { name: '', city: '' },
    preFill: { formPreFiller: { enable: true, fn: () => later({ name: 'Sita', city: 'Pokhara' }) } },
  };
  const t = await mount(options, { preventUnload: true });
  await wait(40);
  for (const reset of [() => t.form.resetForm(), () => t.ctx.sandBoxObject.resetForm()]) {
    await t.change('name', 'edit');
    assert.equal(leavingIsBlocked(), true);
    act(reset);
    assert.deepEqual(t.form.values, { name: 'Sita', city: 'Pokhara' });
    assert.equal(leavingIsBlocked(), false);
  }
});

test('two mounted forms with the same name are reported, one form mounted twice in a row is not', async () => {
  const t = await mount({}, {});
  await t.show(null);
  await t.show({});
  assert.deepEqual(consoleErrors, []);
  const Form = () => useForm({ formName: 'same', initialValues: {} }) && null;
  await act(() => root.render(h(FormProvider, {}, h(Form), h(Form))));
  assert.ok(consoleErrors.some(e => /Duplicate form name "same"/.test(e)));
});

test('an async yup rule can pass and fail', async () => {
  let saves = 0;
  const free = yup.string().test('free', 'Taken', async value => later(value !== 'taken'));
  const t = await mount({ validationSchema: yup.object({ name: free }), submitHandler: () => (saves += 1) });
  await t.change('name', 'taken');
  await t.submit();
  assert.deepEqual([saves, t.form.errors], [0, { name: 'Taken' }]);
  await t.change('name', 'ok');
  await t.submit();
  assert.deepEqual([saves, t.form.errors], [1, {}]);
});

test('nested yup errors are nested like the values', async () => {
  const text = yup.string().required('Required');
  const t = await mount({
    initialValues: { address: { city: '' }, items: [{ name: 'ok' }, { name: '' }], tags: ['a', ''], 'a.b': '' },
    validationSchema: yup.object({
      address: yup.object({ city: text }),
      items: yup.array(yup.object({ name: text })),
      tags: yup.array(text),
      'a.b': text,
    }),
  });
  await t.submit();
  const { address, items, tags } = t.form.errors;
  assert.deepEqual([address, items[1], tags[1], t.form.errors['a.b']], [{ city: 'Required' }, { name: 'Required' }, 'Required', 'Required']);
  assert.deepEqual(t.form.register('address').touchederror, { city: 'Required' });
});

test('a late answer for an old value is ignored', async () => {
  const t = await mount({
    settings: { DEBOUNCE_TIME: 5 },
    validationSchema: ({ name }) => later(name === 'taken' ? { name: 'Taken' } : {}, name === 'taken' ? 80 : 5),
  });
  await t.change('name', 'taken');
  await wait(20);
  await t.change('name', 'free');
  await wait(120);
  assert.deepEqual(t.form.errors, {});
});

test('an async validator gets yupValidator without the async keyword', async () => {
  const t = await mount({ validationSchema: (values, yupValidator) => yupValidator(nameSchema, values) });
  await t.submit();
  assert.deepEqual(t.form.errors, { name: 'Required' });
});

test('the context drops fixed errors, keeps hasChanges and has sandBoxObject', async () => {
  const t = await mount({ settings: { DEBOUNCE_TIME: 5 }, validationSchema: nameSchema }, {});
  await wait(40);
  assert.deepEqual(t.ctx.errors, { name: 'Required' });
  await t.change('name', 'x');
  await wait(40);
  assert.deepEqual(t.ctx.errors, {});
  assert.equal(t.ctx.state.hasChanges, true);
  assert.equal(typeof t.ctx.sandBoxObject.resetForm, 'function');
});

test('controls can be disabled', async () => {
  let sandbox;
  const t = await mount({ submitHandler: (_, s) => void (sandbox = s) });
  assert.equal(t.form.register('name').enable, true);
  assert.equal(t.form.register('name', { setEnable: false }).enable, false);
  await t.change('name', 'off', { setEnable: ({ bindValue }) => bindValue !== 'off' });
  assert.equal(t.form.register('name').enable, false);
  await t.change('name', 'on', { setEnable: ({ bindValue }) => bindValue !== 'off' });
  assert.equal(t.form.register('name').enable, true);
  await t.submit();
  act(() => sandbox.setControlEnable({ name: false }));
  assert.equal(t.form.register('name').enable, false);
});

test('submit scrolls to and focuses the first control with an error, after SCROLL_DELAY', async () => {
  const scrolled = [];
  window.Element.prototype.scrollIntoView = function scrollIntoView() {
    scrolled.push(this.id);
  };
  const t = await mount({ validationSchema: nameSchema, settings: { SCROLL_DELAY: 80 } });
  await t.submit();
  assert.deepEqual(scrolled, []);
  await wait(80);
  assert.deepEqual(scrolled, ['_form_form_field_name']);
  assert.equal(document.activeElement.id, '_form_form_field_name');
});

test('parcel comes from useForm, then form settings, then the provider', async () => {
  const seen = [];
  const submitHandler = (_, sandbox) => void seen.push(sandbox.parcel);
  for (const options of [{ parcel: 1, settings: { parcel: 2 } }, { settings: { parcel: 2 } }, {}]) {
    const t = await mount({ ...options, submitHandler }, { parcel: 3 });
    await t.submit();
    await act(() => root.unmount());
  }
  assert.deepEqual(seen, [1, 2, 3]);
});

test('touchOnChange works together with onChangeInterceptor', async () => {
  const t = await mount({ touchOnChange: true, onChangeInterceptor: ({ values }) => values });
  await t.change('name', 'x');
  assert.equal(t.form.register('name').touched, true);
});

test('hasError starts false and the form logs nothing', async () => {
  const t = await mount({ submitHandler: async () => {} });
  assert.equal(t.form.formState.hasError, false);
  assert.deepEqual(consoleErrors, []);
});

// The form handle

const { useFormsContextData, getControlId } = require('../lib');

// Runs `fn` inside `act` and gives what it resolves with.
async function run(fn) {
  let result;
  await act(async () => {
    result = await fn();
  });
  return result;
}

// Like `mount`, with one control for each key of `t.registered` (control name: register options).
// `t.states` is the formState of every render, `t.forms` is every form of the context.
async function mountControls(options, registered = { name: undefined }, provider) {
  const t = { registered, states: [], watchRenders: 0 };
  const Form = props => {
    t.form = useForm({ formName: 'form', initialValues: { name: '' }, ...props });
    t.handle = t.form.handle;
    t.states.push(t.form.formState);
    return Object.entries(t.registered).map(([name, registerOptions]) =>
      h('input', { key: name, id: t.form.register(name, registerOptions).id })
    );
  };
  const Watch = () => {
    t.forms = useFormsContextData();
    t.watchRenders += 1;
    return null;
  };
  root = createRoot(document.getElementById('root'));
  t.show = next =>
    act(() => root.render(provider ? h(FormProvider, { settings: provider }, next && h(Form, next), h(Watch)) : h(Form, next)));
  await t.show(options);
  return t;
}

test('describeControls reads the controls from a yup object schema', async () => {
  const sizes = [
    { label: 'Small', value: 's' },
    { label: 'Large', value: 'l' },
  ];
  const t = await mount({
    validationSchema: yup.object({
      name: yup.string().required('Required').label('Full name').meta({ description: 'As in the passport' }),
      age: yup.number(),
      agree: yup.boolean().required(),
      born: yup.date().nullable(),
      plan: yup.string().oneOf(['free', 'paid']),
      size: yup.mixed().oneOf(['s', 'l']).meta({ options: sizes }),
      tags: yup.array(yup.object({ id: yup.number() })).required(),
      address: yup.object({ city: yup.string().required(), geo: yup.object({ lat: yup.number() }) }),
    }),
  });
  const controls = t.form.handle.describeControls();
  assert.deepEqual(
    controls.map(({ name, type, required }) => [name, type, required]),
    [
      ['name', 'string', true],
      ['age', 'number', false],
      ['agree', 'boolean', true],
      ['born', 'date', false],
      ['plan', 'string', false],
      ['size', 'mixed', false],
      ['tags', 'array', true],
      ['address.city', 'string', true],
      ['address.geo.lat', 'number', false],
    ]
  );
  const [name, age, , , plan, size] = controls;
  assert.deepEqual(name, {
    name: 'name',
    type: 'string',
    required: true,
    label: 'Full name',
    description: 'As in the passport',
    registered: true,
    enabled: true,
  });
  assert.deepEqual(age, { name: 'age', type: 'number', required: false, registered: false, enabled: true });
  assert.deepEqual(plan.options, [
    { label: 'free', value: 'free' },
    { label: 'paid', value: 'paid' },
  ]);
  assert.deepEqual(size.options, sizes);
});

test('describeControls resolves the conditions of a yup schema with the current values', async () => {
  const t = await mount({
    initialValues: { country: '', state: '' },
    validationSchema: yup.object({
      country: yup.string(),
      state: yup.string().when('country', { is: 'US', then: schema => schema.required().oneOf(['CA', 'NY']) }),
    }),
  });
  const state = () => t.form.handle.describeControls().find(control => control.name === 'state');
  assert.deepEqual([state().required, state().options], [false, undefined]);
  await t.change('country', 'US');
  assert.deepEqual([state().required, state().options.map(option => option.value)], [true, ['CA', 'NY']]);
});

test('describeControls uses initialValues when validationSchema is a function or absent', async () => {
  const initialValues = { name: '', age: 1, agree: false, born: new Date(0), tags: [], address: { city: '' }, nothing: null };
  for (const validationSchema of [undefined, () => ({})]) {
    const t = await mount({ initialValues, validationSchema });
    assert.deepEqual(
      t.form.handle.describeControls().map(({ name, type, required }) => [name, type, required]),
      [
        ['name', 'string', false],
        ['age', 'number', false],
        ['agree', 'boolean', false],
        ['born', 'date', false],
        ['tags', 'array', false],
        ['address', 'object', false],
        ['nothing', 'unknown', false],
      ]
    );
    await act(() => root.unmount());
  }
});

test('an entry of the controls input replaces the same fields of the derived description', async () => {
  const options = [{ label: 'Free of charge', value: 'free' }];
  const t = await mount({
    initialValues: { name: '', plan: '', born: '' },
    validationSchema: yup.object({ name: yup.string().required().label('Name'), plan: yup.string().oneOf(['free']) }),
    controls: {
      name: { label: 'Full name', description: 'As in the passport' },
      plan: { options },
      born: { type: 'date' },
      note: { label: 'Note' },
    },
  });
  assert.deepEqual(t.form.handle.describeControls(), [
    {
      name: 'name',
      type: 'string',
      required: true,
      label: 'Full name',
      description: 'As in the passport',
      registered: true,
      enabled: true,
    },
    { name: 'plan', type: 'string', required: false, options, registered: false, enabled: true },
    { name: 'born', type: 'date', required: false, registered: false, enabled: true },
    { name: 'note', type: 'unknown', required: false, label: 'Note', registered: false, enabled: true },
  ]);
});

test('describeControls tells which controls are registered and enabled in the latest render', async () => {
  const options = { initialValues: { name: '', city: '', zip: '' } };
  const t = await mountControls(options, { name: undefined, city: { setEnable: false }, extra: undefined });
  const flags = () =>
    Object.fromEntries(t.handle.describeControls().map(control => [control.name, [control.registered, control.enabled]]));
  assert.deepEqual(flags(), { name: [true, true], city: [true, false], zip: [false, true], extra: [true, true] });
  t.registered = { name: { setEnable: ({ bindValue }) => bindValue !== 'off' } };
  await t.show(options);
  await act(() => t.handle.changeValue('name', 'off'));
  assert.deepEqual(flags(), { name: [true, false], city: [false, true], zip: [false, true] });
  assert.equal(t.form.register('name').enable, false);
});

test('changeValue runs the same steps in the same order as onChange', async () => {
  const changes = [t => t.form.register('name', t.registered.name).onChange('x'), t => t.handle.changeValue('name', 'x')];
  const outcomes = [];
  for (const change of changes) {
    const steps = [];
    const t = await mountControls(
      {
        touchOnChange: true,
        onChangeInterceptor: ({ values }) => {
          steps.push('onChangeInterceptor');
          return { ...values, seen: values.name };
        },
      },
      {
        name: {
          setEnable: ({ bindValue }) => {
            steps.push('setEnable');
            return bindValue !== 'x';
          },
          setCustomValue: value => {
            steps.push('setCustomValue');
            return `${value}!`;
          },
        },
      }
    );
    await act(() => change(t));
    const { enable, touched } = t.form.register('name');
    outcomes.push({ steps, values: t.form.values, enable, touched });
    await act(() => root.unmount());
  }
  assert.deepEqual(outcomes[0], {
    steps: ['setEnable', 'setCustomValue', 'onChangeInterceptor'],
    values: { name: 'x!', seen: 'x!' },
    enable: false,
    touched: true,
  });
  assert.deepEqual(outcomes[1], outcomes[0]);
});

test('changeValue takes an object with a target key as a value, not as an event', async () => {
  const t = await mount({});
  const value = { target: { value: 'not this' } };
  await act(() => t.form.handle.changeValue('name', value));
  assert.equal(t.form.values.name, value);
});

test('changeValue changes a control that is not registered, without setEnable and setCustomValue', async () => {
  const calls = [];
  const registerOptions = {
    setEnable: () => calls.push('setEnable') > 0,
    setCustomValue: value => {
      calls.push('setCustomValue');
      return value;
    },
  };
  const t = await mountControls({ touchOnChange: true }, { name: registerOptions });
  t.registered = {};
  await t.show({ touchOnChange: true });
  await act(() => t.handle.changeValue('name', 'x'));
  assert.deepEqual([calls, t.form.values, t.form.register('name').touched], [[], { name: 'x' }, true]);
});

test('changeValues applies the keys in their order and keeps them all, with and without onChangeInterceptor', async () => {
  for (const onChangeInterceptor of [undefined, ({ values }) => values]) {
    const order = [];
    const record = name => ({
      setCustomValue: value => {
        order.push(name);
        return value;
      },
    });
    const t = await mountControls(
      { initialValues: { city: '', zip: '' }, onChangeInterceptor },
      { city: record('city'), zip: record('zip') }
    );
    act(() => t.handle.changeValues({ zip: '33700', city: 'Pokhara' }));
    assert.deepEqual([t.form.values, order], [{ city: 'Pokhara', zip: '33700' }, ['zip', 'city']]);
    await act(() => root.unmount());
  }
});

test('setEnable gets the values with the earlier changes of the same tick, with and without onChangeInterceptor', async () => {
  const outcomes = [];
  const changes = [
    (t, zip) => t.handle.changeValues({ city: 'Pokhara', zip: '33700' }),
    (t, zip) => {
      t.form.register('city').onChange('Pokhara');
      t.form.register('zip', zip).onChange('33700');
    },
  ];
  for (const change of changes) {
    for (const onChangeInterceptor of [undefined, ({ values }) => values]) {
      const seen = [];
      const zip = {
        setEnable: ({ values }) => {
          seen.push(values);
          return values.city === 'Pokhara';
        },
      };
      const t = await mountControls({ initialValues: { city: '', zip: '' }, onChangeInterceptor }, { city: undefined, zip });
      act(() => change(t, zip));
      outcomes.push([seen, t.form.register('zip', zip).enable]);
      await act(() => root.unmount());
    }
  }
  const outcome = [[{ city: 'Pokhara', zip: '' }], true];
  assert.deepEqual(outcomes, [outcome, outcome, outcome, outcome]);
});

test('a nested name changes, describes and focuses a part of its top-level control', async () => {
  const seen = [];
  const t = await mountControls(
    {
      initialValues: { address: { city: '', zip: '' }, items: [{ name: 'a' }, { name: 'b' }], 'a.b': '' },
      validationSchema: yup.object({ address: yup.object({ city: yup.string().required(), zip: yup.string() }) }),
    },
    {
      address: {
        setEnable: ({ bindValue }) => bindValue.city !== 'off',
        setCustomValue: value => {
          seen.push(value);
          return value;
        },
      },
    }
  );
  const flags = () => t.handle.describeControls().map(control => [control.name, control.registered, control.enabled]);
  assert.deepEqual(flags().slice(0, 2), [
    ['address.city', true, true],
    ['address.zip', true, true],
  ]);
  act(() => t.handle.changeValues({ 'address.city': 'off', 'address.zip': '33700', 'items[1].name': 'c', 'a.b': 'flat' }));
  assert.deepEqual(t.form.values, {
    address: { city: 'off', zip: '33700' },
    items: [{ name: 'a' }, { name: 'c' }],
    'a.b': 'flat',
  });
  assert.deepEqual(seen, [
    { city: 'off', zip: '' },
    { city: 'off', zip: '33700' },
  ]);
  assert.deepEqual(flags().slice(0, 2), [
    ['address.city', true, false],
    ['address.zip', true, false],
  ]);
  assert.equal(t.handle.focusControl('address.city'), true);
  assert.equal(document.activeElement.id, '_form_form_field_address');
});

test('validate sets the errors, touches the controls that have one, scrolls to the first and resolves with the errors', async () => {
  for (const scrollToErrorControl of [true, false]) {
    const scrolled = [];
    window.Element.prototype.scrollIntoView = function scrollIntoView() {
      scrolled.push(this.id);
    };
    let saves = 0;
    const t = await mount({
      validationSchema: nameSchema,
      validateOnSubmit: true,
      scrollToErrorControl,
      submitHandler: () => (saves += 1),
    });
    const errors = await run(() => t.form.handle.validate());
    await wait();
    const { touchederror, touched } = t.form.register('name');
    assert.deepEqual([errors, t.form.errors, touchederror, touched], [{ name: 'Required' }, { name: 'Required' }, 'Required', true]);
    assert.equal(t.form.formState.hasError, true);
    assert.deepEqual(scrolled, scrollToErrorControl ? ['_form_form_field_name'] : []);
    assert.equal(document.activeElement.id, scrollToErrorControl ? '_form_form_field_name' : '');
    assert.equal(saves, 0);
    await act(() => root.unmount());
  }
});

test('validate resolves with an empty object for a valid form and for a form without validationSchema', async () => {
  for (const validationSchema of [nameSchema, undefined]) {
    const t = await mount({ initialValues: { name: 'Sita' }, validationSchema });
    assert.deepEqual(await run(() => t.form.handle.validate()), {});
    assert.deepEqual([t.form.errors, t.form.touchedErrors], [{}, {}]);
    await act(() => root.unmount());
  }
});

test('submit resolves with the errors of an invalid form and does not save', async () => {
  let saves = 0;
  const t = await mount({ validationSchema: nameSchema, validateOnSubmit: true, submitHandler: () => (saves += 1) });
  assert.deepEqual(await run(() => t.form.handle.submit()), { status: 'invalid', errors: { name: 'Required' } });
  assert.deepEqual([saves, t.form.touchedErrors], [0, { name: 'Required' }]);
});

test('submit resolves with submitted when submitHandler has finished, also for a form without submitHandler', async () => {
  let saved = false;
  let t = await mount({
    initialValues: { name: 'Sita' },
    validationSchema: nameSchema,
    submitHandler: async () => {
      await later();
      saved = true;
    },
  });
  assert.deepEqual(await run(async () => [await t.form.handle.submit(), saved]), [{ status: 'submitted' }, true]);
  assert.equal(t.form.formState.isSubmissionSuccess, true);
  await act(() => root.unmount());
  t = await mount({});
  assert.deepEqual(await run(() => t.form.handle.submit()), { status: 'submitted' });
});

test('submit resolves with the error of a failed save or validation, and validate rejects with it', async () => {
  const error = new Error('500');
  const failing = [{ submitHandler: () => Promise.reject(error) }, { validateOnSubmit: true, validationSchema: () => Promise.reject(error) }];
  for (const options of failing) {
    const t = await mount(options);
    const result = await run(() => t.form.handle.submit());
    assert.deepEqual([result.status, result.error === error], ['failed', true]);
    assert.equal(t.form.formState.submissionError, error);
    if (options.validationSchema) await assert.rejects(run(() => t.form.handle.validate()), rejection => rejection === error);
    await act(() => root.unmount());
  }
});

test('submit is skipped for a nested form and for a form that is submitting', async () => {
  let saves = 0;
  const submitHandler = async () => {
    saves += 1;
    await later();
  };
  let t = await mount({ isNestedForm: true, submitHandler });
  assert.deepEqual(await run(() => t.form.handle.submit()), { status: 'skipped', reason: 'nested' });
  await act(() => root.unmount());
  t = await mount({ submitHandler });
  const results = await run(() => Promise.all([t.form.handle.submit(), t.form.handle.submit()]));
  assert.deepEqual(results, [{ status: 'submitted' }, { status: 'skipped', reason: 'submitting' }]);
  assert.equal(saves, 1);
});

test('the handle reads a change of the same tick, and a save in that tick leaves nothing unsaved', async () => {
  let packet;
  const t = await mount({
    settings: { preventUnload: true },
    validationSchema: nameSchema,
    scrollToErrorControl: false,
    submitHandler: p => {
      packet = p;
    },
  });
  const [values, result] = await run(async () => {
    t.form.handle.changeValue('name', 'Sita');
    return [t.form.handle.getValues(), await t.form.handle.submit()];
  });
  assert.deepEqual([values, result, packet.currentPacket], [{ name: 'Sita' }, { status: 'submitted' }, { name: 'Sita' }]);
  assert.deepEqual([t.form.values, t.form.formState.hasChanges, leavingIsBlocked()], [{ name: 'Sita' }, true, false]);
  const errors = await run(async () => {
    t.form.handle.changeValue('name', '');
    return [await t.form.handle.validate(), t.form.handle.getErrors()];
  });
  assert.deepEqual(errors, [{ name: 'Required' }, { name: 'Required' }]);
});

test('focusControl scrolls to a control and focuses it, and gives false for a control that is not in the document', async () => {
  const scrolled = [];
  window.Element.prototype.scrollIntoView = function scrollIntoView(options) {
    scrolled.push([this.id, options]);
  };
  const t = await mount({ initialValues: { name: '', city: '' } });
  assert.equal(document.activeElement.id, '');
  assert.equal(t.form.handle.focusControl('name'), true);
  assert.deepEqual(scrolled, [['_form_form_field_name', { block: 'center' }]]);
  assert.equal(document.activeElement.id, '_form_form_field_name');
  assert.equal(t.form.handle.focusControl('city'), false);
  assert.equal(scrolled.length, 1);
});

test('isReady is false from the mount to the end of the prefill, and never true before the prefill starts', async () => {
  const t = await mountControls({ preFill: { formPreFiller: { enable: true, fn: () => later({ name: 'Sita' }) } } });
  assert.equal(t.form.formState.isReady, false);
  await wait(40);
  assert.deepEqual([t.form.formState.isReady, t.form.values], [true, { name: 'Sita' }]);
  const firstReady = t.states.findIndex(state => state.isReady);
  const firstFilling = t.states.findIndex(state => state.isPreFillingForm);
  assert.ok(firstFilling !== -1 && firstFilling < firstReady, 'ready after the prefill started');
  assert.ok(!t.states.some(state => state.isReady && state.isPreFillingForm), 'never ready while prefilling');
});

test('isReady becomes true when the prefill fails', async () => {
  const t = await mount({ preFill: { controlFiller: { name: { enable: true, fn: failLater } } } });
  assert.equal(t.form.formState.isReady, false);
  await wait(40);
  assert.equal(t.form.formState.isReady, true);
});

test('isReady waits for the second prefill when StrictMode mounts the form twice', async () => {
  let calls = 0;
  let form;
  const fn = () => later({ name: 'Sita' }, (calls += 1) === 1 ? 10 : 80);
  const Form = () => {
    form = useForm({ formName: 'form', initialValues: { name: '' }, preFill: { formPreFiller: { enable: true, fn } } });
    return null;
  };
  root = createRoot(document.getElementById('root'));
  await act(() => root.render(h(React.StrictMode, null, h(Form))));
  await wait(40);
  assert.deepEqual([calls, form.formState.isReady], [2, false]);
  await wait(80);
  assert.equal(form.formState.isReady, true);
});

test('isReady is true from the first render when no prefill runs', async () => {
  const disabled = { formPreFiller: { enable: false, fn: () => ({}) }, controlFiller: { name: { enable: false, fn: () => 'x' } } };
  for (const preFill of [undefined, disabled]) {
    const t = await mountControls({ preFill });
    assert.deepEqual([...new Set(t.states.map(state => state.isReady))], [true]);
    await act(() => root.unmount());
  }
  // a persisted form that is already prefilled
  const options = { persistValues: true, preFill: { formPreFiller: { enable: true, fn: () => later({ name: 'Sita' }) } } };
  const t = await mountControls(options, undefined, {});
  await wait(40);
  await t.show(null);
  t.states.length = 0;
  await t.show(options);
  assert.deepEqual([...new Set(t.states.map(state => state.isReady))], [true]);
  assert.equal(t.forms.form.state.isReady, true);
});

test('resetForm does not change isReady', async () => {
  const t = await mount({ preFill: { formPreFiller: { enable: true, fn: () => later({ name: 'Sita' }, 60) } } }, {});
  act(() => t.form.resetForm());
  assert.deepEqual([t.form.formState.isReady, t.ctx.state.isReady], [false, false]);
  await wait(100);
  act(() => t.form.resetForm());
  assert.deepEqual([t.form.formState.isReady, t.ctx.state.isReady], [true, true]);
});

test('isMounted in the context is true from the mount to the unmount, and a change re-renders the consumers', async () => {
  const t = await mountControls({}, undefined, {});
  assert.equal(t.forms.form.isMounted, true);
  await act(() => t.handle.changeValue('name', 'typed'));
  let renders = t.watchRenders;
  await t.show(null);
  assert.deepEqual([t.forms.form.isMounted, t.forms.form.values], [false, { name: 'typed' }]);
  assert.ok(t.watchRenders > renders);
  renders = t.watchRenders;
  await t.show({});
  assert.equal(t.forms.form.isMounted, true);
  assert.ok(t.watchRenders > renders);
});

test('the handle is one object for the life of the form, and its copy in the context reads the latest state', async () => {
  const t = await mountControls({}, undefined, {});
  const { handle } = t.forms.form;
  await act(() => t.form.register('name').onChange('typed'));
  await t.show({ validationSchema: nameSchema, validateOnSubmit: true });
  assert.deepEqual([t.handle === handle, t.forms.form.handle === handle], [true, true]);
  assert.deepEqual(handle.getValues(), { name: 'typed' });
  assert.deepEqual(await run(() => handle.validate()), {});
  await act(() => t.form.setValues({ name: '' }));
  assert.deepEqual(await run(() => handle.validate()), { name: 'Required' });
  assert.deepEqual(handle.getErrors(), { name: 'Required' });
});

test('getControlId gives the id of a control, and useFormsContextData gives every form by its name', async () => {
  const t = await mount({});
  assert.equal(getControlId('form', 'name'), t.form.register('name').id);
  let forms;
  const Form = ({ formName }) => useForm({ formName, initialValues: { [formName]: '' } }) && null;
  const Watch = () => {
    forms = useFormsContextData();
    return null;
  };
  await act(() => root.render(h(FormProvider, {}, h(Form, { formName: 'one' }), h(Form, { formName: 'two' }), h(Watch))));
  assert.deepEqual(
    Object.entries(forms).map(([formName, form]) => [formName, form.values, form.isMounted, typeof form.handle.submit]),
    [
      ['one', { one: '' }, true, 'function'],
      ['two', { two: '' }, true, 'function'],
    ]
  );
});
