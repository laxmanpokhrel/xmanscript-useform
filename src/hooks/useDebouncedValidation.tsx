/* eslint-disable react-hooks/exhaustive-deps */
/* eslint-disable no-unused-vars */
import * as React from 'react';
import validateFormValues from '../utils/validateFormValues';
import { ValidateFormValuesProps } from '../@types';

interface IUseDebouncedValidationProps {
  callback: (errorObject: Record<string, any>) => void;
  dependencies: any[];
  validationSchema?: ValidateFormValuesProps['validationSchema'];
  values: Record<string, any>;
  debounceTime: number;
  validateOnSubmit: boolean;
}

export default function useDebouncedValidation({
  callback,
  dependencies,
  validationSchema,
  values,
  debounceTime = 300,
  validateOnSubmit,
}: IUseDebouncedValidationProps) {
  return React.useEffect(() => {
    // do not validate if validateOnSubmit is `true`
    if (validateOnSubmit) return;

    // an answer for older values can arrive after the answer for the current ones
    let isOutdated = false;
    const timerInstance = setTimeout(async () => {
      if (validationSchema) {
        const errorObject: Record<string, any> = await validateFormValues({
          validationSchema,
          values,
        });

        // call the callback function
        if (!isOutdated) callback(errorObject);
      }
    }, debounceTime);

    // eslint-disable-next-line consistent-return
    return () => {
      isOutdated = true;
      clearTimeout(timerInstance);
    };
  }, [...dependencies]);
}
