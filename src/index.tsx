/* eslint-disable no-console */
/* eslint-disable import/prefer-default-export */
/* eslint-disable no-unused-vars */
/* eslint-disable react-hooks/exhaustive-deps */
import * as React from 'react';

import {
  FormSubmitResult,
  IControlDescription,
  IFormHandle,
  ISandBoxObject,
  IUseFormInputProps,
  IRegisterOutputProps,
  RegisterParamProps,
  UseFormOutputType,
  formStateType,
} from './@types';

import useDebouncedValidation from './hooks/useDebouncedValidation';
import { getControlId } from './utils/validateValueWithYupSchema';
import getDifferenceObject from './utils/getDifferenceObject';
import validateFormValues from './utils/validateFormValues';
import describeFormControls from './utils/describeControls';
import { getPathKeys, setValueAtPath } from './utils/controlPath';
import FormProvider from './context/FormProvider';
import formContext from './context/formContext';
import { defaultFormState } from './constants';
import useFormContextData from './hooks/useFormContextData';
import useFormsContextData from './hooks/useFormsContextData';
import usePreventUnload from './hooks/usePreventUnload';

// Scrolls to the element with this id and focuses it. Gives false when the document has no such element.
function focusElement(id: string) {
  const element = document.getElementById(id);
  // Not smooth: Safari stops a smooth scroll when the layout changes, and the error texts are just appearing.
  // jsdom has no scrollIntoView, so without the check a failed submit would crash in our users' tests.
  element?.scrollIntoView?.({ block: 'center' });
  element?.focus({ preventScroll: true });
  return !!element;
}

function useForm({
  formName,
  initialValues,
  validationSchema,
  settings,
  validateOnSubmit,
  touchOnChange,
  submitHandler,
  scrollToErrorControl = true,
  onChangeInterceptor,
  onSubmitDataInterceptor,
  isNestedForm,
  preFill,
  parcel,
  persistValues,
  controls,
}: IUseFormInputProps): UseFormOutputType {
  const formContextState = React.useContext(formContext);
  // what a persisted form left in the context when it was last mounted
  const persistedValues = persistValues ? formContextState?.formContextData[formName]?.values : undefined;
  const persistedMetaData = persistValues ? formContextState?.metaData[formName] : undefined;

  const [initial, setInitial] = React.useState<Record<string, any>>(persistedMetaData?.initial || initialValues);
  const [values, setValues] = React.useState<Record<string, any>>(persistedValues || initialValues);
  const [savedValues, setSavedValues] = React.useState<Record<string, any> | null>(null);
  const [errors, setErrors] = React.useState<Record<string, any>>({});
  const [touchedErrors, setTouchedErrors] = React.useState<Record<string, any>>({});
  const [touchedControls, setTouchedControls] = React.useState<Record<string, boolean>>({});
  const [controlEnable, setControlEnable] = React.useState<Record<string, boolean>>({});
  const [submitState, setFormState] = React.useState<formStateType>(defaultFormState);
  const [controlFilling, setControlFilling] = React.useState<Record<string, boolean>>({});
  // false until the prefill of the mount has ended. The prefill effect below decides in the same way whether it runs.
  const [isReady, setIsReady] = React.useState(() => {
    const hasFiller =
      preFill?.formPreFiller?.enable || Object.values(preFill?.controlFiller || {}).some(({ enable }) => enable);
    return !hasFiller || !!persistedMetaData?.isFormPrefilled;
  });

  const isSubmitting = React.useRef(false);
  // newer than `values` when a control changes twice before the next render
  const latestValues = React.useRef(values);
  latestValues.current = values;
  // What the handle reads: the values and errors of the next render, so that it sees a change or a validation at once.
  const handleValues = React.useRef(values);
  handleValues.current = values;
  const handleErrors = React.useRef(errors);
  handleErrors.current = errors;
  // the controls that called `register` in this render, with their options
  const registeredControls: Record<string, RegisterParamProps | undefined> = Object.create(null);
  // what the handle does with the state and the props of the latest render, set at the end of each render
  const latestHandle = React.useRef<IFormHandle>();
  // One object for the life of the form. It calls the latest render, so a copy of it is never stale.
  const [handle] = React.useState<IFormHandle>(() => ({
    describeControls: () => latestHandle.current!.describeControls(),
    getValues: () => latestHandle.current!.getValues(),
    getErrors: () => latestHandle.current!.getErrors(),
    changeValue: (name, value) => latestHandle.current!.changeValue(name, value),
    changeValues: update => latestHandle.current!.changeValues(update),
    validate: () => latestHandle.current!.validate(),
    submit: () => latestHandle.current!.submit(),
    focusControl: name => latestHandle.current!.focusControl(name),
  }));

  const hasChanges = React.useMemo(
    () => Object.keys(getDifferenceObject(initial, values)).length > 0,
    [initial, values]
  );
  const formState = React.useMemo(() => ({ ...submitState, hasChanges, isReady }), [submitState, hasChanges, isReady]);

  const preventUnload = settings?.preventUnload ?? formContextState?.settings.preventUnload;
  usePreventUnload(!!preventUnload && hasChanges && values !== savedValues);

  // function to reset form
  function resetForm() {
    setValues(initial);
    setErrors({});
    setTouchedErrors({});
    setTouchedControls({});
    setFormState(({ isSubmittingForm, isPreFillingForm }) => ({
      ...defaultFormState,
      isSubmittingForm,
      isPreFillingForm,
    }));
  }

  const sandBoxObject: ISandBoxObject = {
    setValues,
    setErrors,
    setTouchedControls,
    setTouchedErrors,
    setControlEnable,
    setFormState,
    setControlFilling,
    resetForm,
    parcel: parcel ?? settings?.parcel ?? formContextState?.settings.parcel ?? null,
  };

  // register the form to the context
  React.useEffect(() => {
    if (!formContextState) {
      if (persistValues) console.error('Persisting values works within a component wrapped with FormProvider only.');
      return undefined;
    }
    return formContextState.registerForm(formName, handle);
  }, []);

  // `resetForm` in the context has to know the prefilled values
  React.useEffect(() => {
    formContextState?.setFormSandBoxObject({ formName, sandBoxObject });
  }, [initial]);

  // update the errors of the context when errors change
  React.useEffect(() => {
    if (!formContextState) return;
    formContextState?.updateFormErrors({ formName, update: errors });
  }, [errors]);

  // update the touchedErrors of the context when touchedErrors change
  React.useEffect(() => {
    if (!formContextState) return;
    formContextState?.updateFormTouchedErrors({ formName, update: touchedErrors });
  }, [touchedErrors]);

  // update the values of the context when values change
  React.useEffect(() => {
    if (!formContextState) return;
    formContextState?.updateFormValues({ formName, update: values });
  }, [values]);

  // remember what the values are compared with, for when a persisted form is mounted again
  React.useEffect(() => {
    formContextState?.setMetaData(formName, { initial });
  }, [initial]);

  // update the state of the  context when state changes
  React.useEffect(() => {
    if (!formContextState) return;
    formContextState?.updateFormState({ formName, update: formState });
  }, [formState]);

  // prefill the form, then the single controls, so that the controls win
  React.useEffect(() => {
    const formPreFiller = preFill?.formPreFiller;
    const controlFillers = Object.entries(preFill?.controlFiller || {}).filter(([, { enable }]) => enable);
    if (!formPreFiller?.enable && !controlFillers.length) return undefined;

    // if a persisted form is already prefilled we do not prefill it again, otherwise we lose the user's changes
    if (persistedMetaData?.isFormPrefilled) return undefined;

    let isUnmounted = false;
    function fill(update: Record<string, any>) {
      // also update initial, to find the difference object for the submit handler
      setInitial(prev => ({ ...prev, ...update }));
      setValues(prev => ({ ...prev, ...update }));
    }

    (async () => {
      setFormState(prev => ({ ...prev, isPreFillingForm: true }));
      try {
        if (formPreFiller?.enable) fill(await formPreFiller.fn());
        await Promise.all(
          controlFillers.map(async ([controlName, { fn }]) => {
            setControlFilling(prev => ({ ...prev, [controlName]: true }));
            try {
              fill({ [controlName]: await fn() });
            } finally {
              setControlFilling(prev => ({ ...prev, [controlName]: false }));
            }
          })
        );
        // values that arrive after the form is unmounted are lost, so it has to be prefilled again
        if (!isUnmounted) formContextState?.setMetaData(formName, { isFormPrefilled: true });
      } catch (error) {
        console.error(`Error while prefilling the form "${formName}".`, error);
      } finally {
        setFormState(prev => ({ ...prev, isPreFillingForm: false }));
        // StrictMode runs this effect twice: the form is ready when the prefill of the second run ends
        if (!isUnmounted) setIsReady(true);
      }
    })();

    return () => {
      isUnmounted = true;
    };
  }, []);

  // get the debounce time for debounce validateion
  const debounceTIme = settings?.DEBOUNCE_TIME ?? formContextState?.settings.DEBOUNCE_TIME ?? 300;
  // validate values using debounced validation
  useDebouncedValidation({
    validationSchema,
    values,
    debounceTime: debounceTIme,
    validateOnSubmit: !!validateOnSubmit,
    callback: (errorObject: Record<string, any>) => {
      // set errors for every controls
      setErrors(errorObject);

      // set form error state
      setFormState(prev => ({ ...prev, hasError: !!Object.keys(errorObject).length }));

      // set error for only touched controls
      setTouchedErrors(
        Object.fromEntries(Object.entries(errorObject).filter(([controlName]) => touchedControls[controlName]))
      );
    },
    dependencies: [values, touchedControls],
  });

  // Validates like a submit does: sets the errors, touches the controls that have one and scrolls to the first of them.
  async function validate(valuesToValidate: Record<string, any>): Promise<Record<string, any>> {
    if (!validationSchema) return {};
    const errorObject = await validateFormValues({ validationSchema, values: valuesToValidate });
    const errorKeysAfterValidation = Object.keys(errorObject);

    // if `scrollToErrorControl` is true and has error then we scroll to the first control with error
    if (scrollToErrorControl && errorKeysAfterValidation.length) {
      const controlId = getControlId(formName, errorKeysAfterValidation[0]);
      setTimeout(() => focusElement(controlId), settings?.SCROLL_DELAY ?? formContextState?.settings.SCROLL_DELAY ?? 0);
    }

    // set the error state
    handleErrors.current = errorObject;
    setErrors(errorObject);

    // set form error state
    setFormState(prev => ({ ...prev, hasError: !!Object.keys(errorObject).length }));

    // also set the touched error
    setTouchedErrors(errorObject);

    // set all touched controls to true
    const touchedStateObject = errorKeysAfterValidation?.reduce((obj, item) => ({ ...obj, [item]: true }), {});

    // set the state of touched control with touchedObject
    setTouchedControls(prev => ({ ...prev, ...touchedStateObject }));

    return errorObject;
  }

  // Resolves with what happened. `onSubmitHandler` turns a failed save into a rejection, the handle gives the result as it is.
  async function submit(valuesToSubmit: Record<string, any>): Promise<FormSubmitResult> {
    if (isNestedForm) return { status: 'skipped', reason: 'nested' };
    if (isSubmitting.current) return { status: 'skipped', reason: 'submitting' };
    isSubmitting.current = true;
    try {
      // validate values before submitting, no further execution when they have an error
      const errorObject = await validate(valuesToSubmit);
      if (Object.keys(errorObject).length) return { status: 'invalid', errors: errorObject };

      if (submitHandler) {
        // set submitting status
        setFormState(prev => ({ ...prev, isSubmittingForm: true }));

        // submit handler will take the packet ready to perform submit action and a difference object between initial values set and packet ready
        const currentPacket = onSubmitDataInterceptor
          ? onSubmitDataInterceptor(valuesToSubmit, sandBoxObject)
          : valuesToSubmit;
        await submitHandler(
          { currentPacket, differencePacket: getDifferenceObject(initial, currentPacket), initialPacket: initial },
          sandBoxObject
        );
        setSavedValues(valuesToSubmit);

        // form submission success
        setFormState(prev => ({ ...prev, isSubmissionSuccess: true, isSubmissionError: false, submissionError: null }));
      }
      return { status: 'submitted' };
    } catch (error: any) {
      // set submission status
      setFormState(prev => ({ ...prev, isSubmissionError: true, isSubmissionSuccess: false, submissionError: error }));
      return { status: 'failed', error };
    } finally {
      // set submitting status
      isSubmitting.current = false;
      setFormState(prev => ({ ...prev, isSubmittingForm: false }));
    }
  }

  function onSubmitHandler(
    e?: React.FormEvent<HTMLFormElement> | React.MouseEvent<HTMLButtonElement, MouseEvent>
  ): Promise<void> {
    if (e) e.preventDefault();
    const submission = submit(values).then(result => {
      if (result.status === 'failed') throw new Error(`Error While Submiting Form. ${result.error}`);
    });
    // The error is in `formState`. This keeps `<form onSubmit={onSubmitHandler}>` from causing an unhandled rejection,
    // and whoever awaits the returned promise still gets the error.
    submission.catch(() => {});
    return submission;
  }

  // A change of a control, from its `onChange` or from the handle. `event` is the change event, when there is one.
  function changeControlValue(
    controlName: string,
    bindValue: any,
    registerParamProps?: RegisterParamProps,
    event?: any
  ) {
    const setEnable = registerParamProps?.setEnable;
    if (typeof setEnable === 'function') {
      // with the earlier changes of this tick, which `latestValues` has only when `onChangeInterceptor` is set
      const isEnabled = setEnable({ bindValue, values: handleValues.current });
      setControlEnable(prev => ({ ...prev, [controlName]: isEnabled }));
    }

    // update the touched state if it is `true`
    if (touchOnChange) setTouchedControls(prev => ({ ...prev, [controlName]: true }));

    const newValue = registerParamProps?.setCustomValue
      ? registerParamProps.setCustomValue(bindValue, sandBoxObject)
      : bindValue;

    // if onChangeInterceptor is applied then we transfer the flow to the interceptor and set the values returned by the interceptor to the form values
    if (onChangeInterceptor) {
      latestValues.current = onChangeInterceptor(
        { values: { ...latestValues.current, [controlName]: newValue }, touchedErrors, errors, touchedControls },
        sandBoxObject
      );
      handleValues.current = latestValues.current;
      setValues(latestValues.current);
      return;
    }

    if (event) event.stopPropagation();
    const before = handleValues.current;
    const after = { ...before, [controlName]: newValue };
    handleValues.current = after;
    // `after` is the next state itself, unless a raw `setValues` came in between
    setValues(prev => (prev === before ? after : { ...prev, [controlName]: newValue }));
  }

  function register(controlName: string, registerParamProps?: RegisterParamProps): IRegisterOutputProps {
    registeredControls[controlName] = registerParamProps;

    // function to handle touched state
    function onTouchHandler() {
      setTouchedControls(prev => ({ ...prev, [controlName]: true }));
    }

    // to handle value change
    function onChange(event: any) {
      const isOnChangeEvent = event instanceof Event || !!event?.target;
      let bindValue = event;
      if (isOnChangeEvent) bindValue = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
      changeControlValue(controlName, bindValue, registerParamProps, isOnChangeEvent ? event : undefined);
    }

    // except event listeners other attributes should be in small case because they will be passed to our components as probs
    return {
      id: getControlId(formName || '', controlName),
      controlname: controlName,
      touchederror: touchedErrors[controlName] || null,
      error: errors[controlName] || null,
      haserror: !!errors[controlName],
      touched: !!touchedControls[controlName],
      value: values[controlName],
      onTouchHandler,
      onChange,
      enable: controlEnable[controlName] ?? registerParamProps?.setEnable !== false,
      controlfilling: controlFilling[controlName] || false,
    };
  }

  // `address.city` is a part of the value of the control `address`, unless the form has a control with the dotted name itself
  function resolveControl(name: string) {
    const isControl = [
      registeredControls,
      handleValues.current,
      initialValues,
      controls,
      typeof validationSchema === 'object' && (validationSchema as Record<string, any>).fields,
    ].some(names => names && Object.prototype.hasOwnProperty.call(names, name));
    const [controlName = name, ...path] = isControl ? [name] : getPathKeys(name);
    return { controlName, path };
  }

  // the same steps as a change by the user, with the options that the control registered in this render
  function changeValue(name: string, value: unknown) {
    const { controlName, path } = resolveControl(name);
    changeControlValue(
      controlName,
      path.length ? setValueAtPath(handleValues.current[controlName], path, value) : value,
      registeredControls[controlName]
    );
  }

  function describeControls(): IControlDescription[] {
    return describeFormControls({
      validationSchema,
      initialValues,
      values: handleValues.current,
      controls,
      registeredNames: Object.keys(registeredControls),
    }).map(description => {
      const { controlName } = resolveControl(description.name);
      return {
        ...description,
        registered: controlName in registeredControls,
        enabled: controlEnable[controlName] ?? registeredControls[controlName]?.setEnable !== false,
      };
    });
  }

  latestHandle.current = {
    describeControls,
    getValues: () => handleValues.current,
    getErrors: () => handleErrors.current,
    changeValue,
    changeValues: update => Object.keys(update).forEach(name => changeValue(name, update[name])),
    validate: () => validate(handleValues.current),
    submit: () => submit(handleValues.current),
    // the control with this name, or else the control that a nested name is a part of
    focusControl: name =>
      focusElement(getControlId(formName, name)) ||
      focusElement(getControlId(formName, resolveControl(name).controlName)),
  };

  return {
    values,
    setValues,
    errors,
    setErrors,
    touchedErrors,
    formState,
    register,
    onSubmitHandler,
    setFormState,
    resetForm,
    handle,
  };
}

export {
  useForm,
  FormProvider,
  useFormContextData,
  useFormsContextData,
  getControlId,
  IFormHandle,
  IControlDescription,
  FormSubmitResult,
  ISandBoxObject,
  IUseFormInputProps,
  IRegisterOutputProps,
  RegisterParamProps,
  UseFormOutputType,
  formStateType,
};
