import * as React from 'react';
import formContext from '../context/formContext';
import { formContextStateType } from '../@types';

// Every form of the context, by its form name. A form stays in here after it unmounts, with `isMounted: false`.
export default function useFormsContextData(): Record<string, formContextStateType> {
  const formContextState = React.useContext(formContext);
  if (!formContextState)
    throw new Error('useFormsContextData must be used within a component wrapped with FormProvider');
  return formContextState.formContextData;
}
