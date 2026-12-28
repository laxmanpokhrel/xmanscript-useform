/* eslint-disable no-unused-vars */

import { ObjectSchema, Schema } from 'yup';

export type formStateType = {
  isPreFillingForm: boolean;
  isSubmittingForm: boolean;
  isSubmissionError: boolean;
  isSubmissionSuccess: boolean;
  hasError: boolean;
  submissionError: any;
  hasChanges: boolean;
  isReady: boolean;
};
export interface ISandBoxObject {
  setValues: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  setErrors: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  setTouchedErrors: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  setTouchedControls: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setControlEnable: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  setFormState: React.Dispatch<React.SetStateAction<formStateType>>;
  setControlFilling: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  resetForm: () => void;
  parcel: any | null;
}

export interface IRegisterOutputProps {
  id: string;
  touchederror: any;
  error: any;
  haserror: boolean;
  touched: boolean;
  enable: boolean;
  value: any;
  onTouchHandler: () => void; // will just have to execute this function
  onChange: (e: any) => void;
  controlname: string;
  controlfilling: boolean;
}

type SetEnableInputProps = { bindValue: any; values: any };

export type RegisterParamProps = {
  setCustomValue?: (value: any, sandBoxObject: ISandBoxObject) => any;
  setEnable?: ((props: SetEnableInputProps) => boolean) | boolean;
};

export interface IControlDescription {
  name: string; // control name. A nested control uses the yup path, for example "address.city".
  type: string; // "string", "number", "boolean", "date", "array", "object", "mixed" or "unknown"
  required: boolean;
  label?: string;
  description?: string;
  options?: Array<{ label: string; value: unknown }>;
  registered: boolean; // a control with this name called register() in the latest render
  enabled: boolean; // the same value as register(name).enable
}

export type FormSubmitResult =
  | { status: 'invalid'; errors: Record<string, any> }
  | { status: 'submitted' }
  | { status: 'failed'; error: unknown }
  | { status: 'skipped'; reason: 'nested' | 'submitting' };

// controls a form from outside its component
export interface IFormHandle {
  describeControls(): IControlDescription[];
  getValues(): Record<string, any>;
  getErrors(): Record<string, any>;
  changeValue(controlName: string, value: unknown): void;
  changeValues(update: Record<string, unknown>): void;
  validate(): Promise<Record<string, any>>;
  submit(): Promise<FormSubmitResult>;
  focusControl(controlName: string): boolean;
}

export type formContextStateType = {
  state: formStateType;
  values: Record<string, any>;
  errors: Record<string, any>;
  touchedErrors: Record<string, any>;
  sandBoxObject?: ISandBoxObject;
  handle: IFormHandle;
  isMounted: boolean;
};

export type UseFormOutputType = {
  values: Record<string, any>;
  setValues: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  errors: Record<string, any>;
  touchedErrors: Record<string, any>;
  setErrors: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  formState: formStateType;
  register: (controlName: string, registerParamProps?: RegisterParamProps) => IRegisterOutputProps;
  onSubmitHandler: (
    e?: React.FormEvent<HTMLFormElement> | React.MouseEvent<HTMLButtonElement, MouseEvent>
  ) => Promise<void>;
  setFormState: React.Dispatch<React.SetStateAction<formStateType>>;
  resetForm: () => void;
  handle: IFormHandle;
};

export type UpdateFormStateProps = { formName: string; update: Partial<formStateType> };
export type UpdateFormDataProps = { formName: string; update: Record<string, any> };
export type UpdateFormErrorsProps = { formName: string; update: Record<string, any> };
export type UpdateFormTouchedErrorsProps = { formName: string; update: Record<string, any> };
export type UpdateFormSandBoxObjectProps = { formName: string; sandBoxObject: ISandBoxObject };

export type SettingsType = {
  DEBOUNCE_TIME?: number;
  SCROLL_DELAY?: number;
  parcel?: any | null;
  preventUnload?: boolean;
};

export type ContextValueType = {
  formContextData: Record<string, formContextStateType>;
  registerForm: (formName: string, handle: IFormHandle) => () => void;
  updateFormState: ({ formName, update }: UpdateFormStateProps) => void;
  updateFormValues: ({ formName, update }: UpdateFormDataProps) => void;
  updateFormErrors: ({ formName, update }: UpdateFormErrorsProps) => void;
  updateFormTouchedErrors: ({ formName, update }: UpdateFormTouchedErrorsProps) => void;
  setFormSandBoxObject: ({ formName, sandBoxObject }: UpdateFormSandBoxObjectProps) => void;
  settings: SettingsType;
  metaData: Record<string, any>;
  setMetaData: (key: string, value: Record<string, any>) => void;
};

export type useFormContextDataOutput = Record<string, any>;

export type SubmitHandlerInputProps = {
  currentPacket: Record<string, any>;
  differencePacket: Record<string, any>;
  initialPacket: Record<string, any>;
};
export type SyncSubmitHandlerFunction = (props: SubmitHandlerInputProps, sandBoxObject: ISandBoxObject) => void;
export type AsyncSubmitHandlerFunction = (
  props: SubmitHandlerInputProps,
  sandBoxObject: ISandBoxObject
) => Promise<void>;
export type SyncPrefillerFunction = () => Record<string, any>;
export type AsyncPrefillerFunction = () => Promise<Record<string, any>>;

export type FormProviderPropsType = { children?: React.ReactNode; settings?: SettingsType };

export interface IOnChangeInterceptorInput {
  values: Record<string, any>;
  touchedControls: Record<string, boolean>;
  errors: Record<string, any>;
  touchedErrors: Record<string, any>;
}

export interface IYupError {
  message: string;
  path: string;
}

type FillerObjectType = {
  fn: SyncPrefillerFunction | AsyncPrefillerFunction;
  enable?: boolean;
};

type ControlFillerType = {
  fn: (() => Promise<any>) | (() => any);
  enable?: boolean;
};

type PrefillType = {
  formPreFiller?: FillerObjectType;
  controlFiller?: Record<string, ControlFillerType>;
};

type YupValidatorType = (
  validationSchema: Schema<any, any, any, ''>,
  values: Record<string, any>
) => Promise<Record<string, any>>;

// returns the error object, or a promise of it
type ValidatorFunction = (
  values: Record<string, any>,
  yupValidator: YupValidatorType
) => Record<string, any> | Promise<Record<string, any>>;

export interface IUseFormInputProps {
  formName: string;
  initialValues: Record<string, any>;
  validationSchema?: ObjectSchema<any> | Schema<any> | ValidatorFunction;
  onChangeInterceptor?: (props: IOnChangeInterceptorInput, sandBoxObject: ISandBoxObject) => Record<string, any>;
  onSubmitDataInterceptor?: (data: Record<string, any>, sandBoxObject: ISandBoxObject) => Record<string, any>;
  isNestedForm?: boolean;
  validateOnSubmit?: boolean;
  settings?: SettingsType;
  touchOnChange?: boolean;
  submitHandler?: SyncSubmitHandlerFunction | AsyncSubmitHandlerFunction;
  scrollToErrorControl?: boolean;
  preFill?: PrefillType;
  parcel?: any | null;
  persistValues?: boolean;
  // what `handle.describeControls()` cannot read from `validationSchema` or `initialValues`
  controls?: Record<string, Partial<Pick<IControlDescription, 'label' | 'description' | 'type' | 'options'>>>;
}

export type ValidateFormValuesProps = {
  validationSchema: Schema<any> | ValidatorFunction;
  values: Record<string, any>;
};
