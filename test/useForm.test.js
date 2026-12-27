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
