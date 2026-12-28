import { formContextStateType, formStateType } from '../@types';

// default form State
export const defaultFormState: formStateType = {
  isPreFillingForm: false,
  isSubmittingForm: false,
  isSubmissionError: false,
  isSubmissionSuccess: false,
  hasError: false,
  submissionError: null,
  hasChanges: false,
  isReady: false,
};

// current state of the form
export const fromContextInitialState: Record<string, formContextStateType> = {};
