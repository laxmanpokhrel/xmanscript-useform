/* eslint-disable no-console */
/* eslint-disable import/prefer-default-export */
/* eslint-disable no-unused-vars */
/* eslint-disable react-hooks/exhaustive-deps */
import * as React from 'react';

import {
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
import FormProvider from './context/FormProvider';
import formContext from './context/formContext';
import { defaultFormState } from './constants';
import useFormContextData from './hooks/useFormContextData';
import usePreventUnload from './hooks/usePreventUnload';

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

  const isSubmitting = React.useRef(false);
  // newer than `values` when a control changes twice before the next render
  const latestValues = React.useRef(values);
  latestValues.current = values;

  const hasChanges = React.useMemo(
    () => Object.keys(getDifferenceObject(initial, values)).length > 0,
    [initial, values]
  );
  const formState = React.useMemo(() => ({ ...submitState, hasChanges }), [submitState, hasChanges]);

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
    return formContextState.registerForm(formName);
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

  async function submit() {
    if (isNestedForm || isSubmitting.current) return;
    isSubmitting.current = true;
    try {
      // validate values before submitting

      if (validationSchema) {
        const errorObject = await validateFormValues({ validationSchema, values });
        const errorKeysAfterValidation = Object.keys(errorObject);

        // if `scrollToErrorControl` is true and has error then we scroll to the first control with error
        if (scrollToErrorControl && errorKeysAfterValidation.length) {
          const controlId = getControlId(formName, errorKeysAfterValidation[0]);
          setTimeout(
            () => {
              const control = document.getElementById(controlId);
              // Not smooth: Safari stops a smooth scroll when the layout changes, and the error texts are just appearing.
              // jsdom has no scrollIntoView, so without the check a failed submit would crash in our users' tests.
              control?.scrollIntoView?.({ block: 'center' });
              control?.focus({ preventScroll: true });
            },
            settings?.SCROLL_DELAY ?? formContextState?.settings.SCROLL_DELAY ?? 0
          );
        }

        // set the error state
        setErrors(errorObject);

        // set form error state
        setFormState(prev => ({ ...prev, hasError: !!Object.keys(errorObject).length }));

        // also set the touched error
        setTouchedErrors(errorObject);

        // set all touched controls to true
        const touchedStateObject = errorKeysAfterValidation?.reduce((obj, item) => ({ ...obj, [item]: true }), {});

        // set the state of touched control with touchedObject
        setTouchedControls(prev => ({ ...prev, ...touchedStateObject }));

        // no further execution
        if (errorKeysAfterValidation.length) return;
      }

      if (submitHandler) {
        // set submitting status
        setFormState(prev => ({ ...prev, isSubmittingForm: true }));

        // submit handler will take the packet ready to perform submit action and a difference object between initial values set and packet ready
        const currentPacket = onSubmitDataInterceptor ? onSubmitDataInterceptor(values, sandBoxObject) : values;
        await submitHandler(
          { currentPacket, differencePacket: getDifferenceObject(initial, currentPacket), initialPacket: initial },
          sandBoxObject
        );
        setSavedValues(values);

        // form submission success
        setFormState(prev => ({ ...prev, isSubmissionSuccess: true, isSubmissionError: false, submissionError: null }));
      }
    } catch (error: any) {
      // set submission status
      setFormState(prev => ({ ...prev, isSubmissionError: true, isSubmissionSuccess: false, submissionError: error }));
      throw new Error(`Error While Submiting Form. ${error}`);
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
    const submission = submit();
    // The error is in `formState`. This keeps `<form onSubmit={onSubmitHandler}>` from causing an unhandled rejection,
    // and whoever awaits the returned promise still gets the error.
    submission.catch(() => {});
    return submission;
  }

  function register(controlName: string, registerParamProps?: RegisterParamProps): IRegisterOutputProps {
    // function to handle touched state
    function onTouchHandler() {
      setTouchedControls(prev => ({ ...prev, [controlName]: true }));
    }

    // to handle value change
    function onChange(event: any) {
      const isOnChangeEvent = event instanceof Event || !!event?.target;
      let bindValue = event;
      if (isOnChangeEvent) bindValue = event.target.type === 'checkbox' ? event.target.checked : event.target.value;

      const setEnable = registerParamProps?.setEnable;
      if (typeof setEnable === 'function') {
        const isEnabled = setEnable({ bindValue, values: latestValues.current });
        setControlEnable(prev => ({ ...prev, [controlName]: isEnabled }));
      }

      // update the touched state if it is `true`
      if (touchOnChange) onTouchHandler();

      const newValue = registerParamProps?.setCustomValue
        ? registerParamProps.setCustomValue(bindValue, sandBoxObject)
        : bindValue;

      // if onChangeInterceptor is applied then we transfer the flow to the interceptor and set the values returned by the interceptor to the form values
      if (onChangeInterceptor) {
        latestValues.current = onChangeInterceptor(
          { values: { ...latestValues.current, [controlName]: newValue }, touchedErrors, errors, touchedControls },
          sandBoxObject
        );
        setValues(latestValues.current);
        return;
      }

      if (isOnChangeEvent) event.stopPropagation();
      setValues(prev => ({ ...prev, [controlName]: newValue }));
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
  };
}

export {
  useForm,
  FormProvider,
  useFormContextData,
  ISandBoxObject,
  IUseFormInputProps,
  IRegisterOutputProps,
  RegisterParamProps,
  UseFormOutputType,
  formStateType,
};
