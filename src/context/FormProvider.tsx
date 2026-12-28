/* eslint-disable react-hooks/exhaustive-deps */
import * as React from 'react';
import FormContext from './formContext';
import {
  ContextValueType,
  FormProviderPropsType,
  IFormHandle,
  UpdateFormDataProps,
  UpdateFormSandBoxObjectProps,
  UpdateFormStateProps,
} from '../@types';
import { fromContextInitialState } from '../constants';

const FormProvider = (formProviderProps?: FormProviderPropsType) => {
  const [formState, setFormState] = React.useState(fromContextInitialState);
  // for the internal use of context only
  const metaData = React.useRef<Record<string, any>>({}).current;
  const mountedForms = React.useRef(new Set<string>()).current;

  // function to set the meta data
  function setMetaData(key: string, value: Record<string, any>) {
    metaData[key] = { ...metaData[key], ...value };
  }

  // function to keep track of the mounted forms, returns a function to call when the form unmounts
  function registerForm(formName: string, handle: IFormHandle) {
    if (mountedForms.has(formName)) {
      // eslint-disable-next-line no-console
      console.error(`Duplicate form name "${formName}". Forms with the same name overwrite each other in the context.`);
    }
    mountedForms.add(formName);
    // in the state, so that the consumers of the context see a form mount and unmount
    setFormState(prev => ({ ...prev, [formName]: { ...prev[formName], handle, isMounted: true } }));
    return () => {
      mountedForms.delete(formName);
      setFormState(prev => ({ ...prev, [formName]: { ...prev[formName], isMounted: false } }));
    };
  }

  // function to handle update of the form states
  function updateFormState({ formName, update }: UpdateFormStateProps) {
    setFormState(prev => ({
      ...prev,
      [formName]: { ...prev[formName], state: { ...prev[formName]?.state, ...update } },
    }));
  }

  // function to handle update of the form errors
  function updateFormErrors({ formName, update }: UpdateFormStateProps) {
    setFormState(prev => ({
      ...prev,
      [formName]: { ...prev[formName], errors: update },
    }));
  }

  // function to handle update of the form touchedErrors
  function updateFormTouchedErrors({ formName, update }: UpdateFormStateProps) {
    setFormState(prev => ({
      ...prev,
      [formName]: { ...prev[formName], touchedErrors: update },
    }));
  }

  // function to handle update of the form values
  function updateFormValues({ formName, update }: UpdateFormDataProps) {
    setFormState(prev => ({
      ...prev,
      [formName]: { ...prev[formName], values: update },
    }));
  }

  // function to handle update of the form values
  function setFormSandBoxObject({ formName, sandBoxObject }: UpdateFormSandBoxObjectProps) {
    setFormState(prev => ({
      ...prev,
      [formName]: { ...prev[formName], sandBoxObject },
    }));
  }

  // Wrap the context value object in useMemo
  const contextValue: ContextValueType = React.useMemo(() => {
    return {
      formContextData: formState,
      registerForm,
      updateFormState,
      updateFormValues,
      updateFormErrors,
      updateFormTouchedErrors,
      setFormSandBoxObject,
      setMetaData,
      metaData,
      settings:
        formProviderProps && formProviderProps?.settings
          ? formProviderProps.settings
          : { DEBOUNCE_TIME: 300, SCROLL_DELAY: 0, parcel: null },
    };
  }, [formState]);

  return (
    <FormContext.Provider value={contextValue}>
      {formProviderProps ? formProviderProps.children : null}
    </FormContext.Provider>
  );
};

export default FormProvider;
