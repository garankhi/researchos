'use client';

import {
  Button,
  Checkbox,
  Field,
  Input,
  NativeSelect,
  Textarea,
  chakra,
  type ButtonProps,
  type FieldRootProps,
  type InputProps,
  type NativeSelectFieldProps,
  type TextareaProps,
} from '@chakra-ui/react';
import {
  useController,
  useFormContext,
  type Control,
  type FieldPath,
  type FieldValues,
} from 'react-hook-form';
import { useTranslations } from 'next-intl';
import { resolveErrorCode } from '@/utils/error-messages';

type FieldProps<
  TValues extends FieldValues,
  TName extends FieldPath<TValues>,
> = {
  name: TName;
  label: string;
  helperText?: string;
  control?: Control<TValues>;
  disabled?: boolean;
  required?: boolean;
};

function useFormField<
  TValues extends FieldValues,
  TName extends FieldPath<TValues>,
>(
  {
    name,
    control: controlProp,
    disabled,
  }: Pick<FieldProps<TValues, TName>, 'name' | 'control' | 'disabled'>,
  resolveFieldError?: (code: string) => string | undefined,
) {
  const context = useFormContext<TValues>();
  const control = controlProp ?? context?.control;
  if (!control) {
    throw new Error(
      'Form fields need a control prop or a surrounding FormProvider.',
    );
  }

  const { field, fieldState } = useController({ name, control, disabled });
  const t = useTranslations('errors');
  const code = fieldState.error?.message;

  return {
    ...field,
    invalid: fieldState.invalid,
    errorMessage: code
      ? (resolveFieldError?.(code) ??
        resolveErrorCode(t, code, t('unknown'), 'field'))
      : undefined,
  };
}

/**
 * The mark that tells a required field apart from an optional one.
 *
 * The asterisk is drawn by the browser from a CSS rule rather than
 * written into the markup. That is deliberate: the label's text is the
 * field's accessible name, so a literal `*` inside the label would make
 * the name "Group code*" rather than "Group code", and every query on
 * the field's name would have to know about the mark.
 *
 * The required state itself is carried by the field markup, not by this
 * mark, so the mark can stay purely visual.
 */
function FieldRequiredMark() {
  return (
    <chakra.span
      aria-hidden="true"
      css={{ '&::after': { content: "'*'" } }}
      color="fg.error"
      lineHeight="1"
    />
  );
}

function FieldMessage({
  error,
  helperText,
}: {
  error?: string;
  helperText?: string;
}) {
  if (error) return <Field.ErrorText>{error}</Field.ErrorText>;
  if (helperText) return <Field.HelperText>{helperText}</Field.HelperText>;
  return null;
}

export function FormTextField<
  TValues extends FieldValues,
  TName extends FieldPath<TValues>,
>({
  id,
  name,
  label,
  helperText,
  control,
  disabled,
  required,
  wrapperProps,
  resolveFieldError,
  ...inputProps
}: FieldProps<TValues, TName> &
  Omit<
    InputProps,
    'name' | 'value' | 'defaultValue' | 'onChange' | 'onBlur' | 'ref'
  > & {
    /**
     * Props for the `Field.Root` wrapper.
     *
     * The wrapper is what carries the layout of the field, so a caller that
     * puts two fields next to each other needs to style the wrapper rather
     * than the input. The input always keeps the shared control height.
     */
    wrapperProps?: FieldRootProps;
    /** Resolve feature-specific validation codes before using the shared catalog. */
    resolveFieldError?: (code: string) => string | undefined;
  }) {
  const { invalid, errorMessage, ...field } = useFormField(
    { name, control, disabled },
    resolveFieldError,
  );

  return (
    <Field.Root
      id={id}
      invalid={invalid}
      disabled={field.disabled}
      required={required}
      {...wrapperProps}
    >
      <Field.Label>
        {label}
        {required ? <FieldRequiredMark /> : null}
      </Field.Label>
      {/*
       * The input keeps the shared control height. `flexShrink: 0` stops a
       * flex parent from compressing it — a field that sits next to another
       * one would otherwise end up shorter than a field on its own.
       */}
      <Input
        flexShrink={0}
        {...inputProps}
        {...field}
        value={field.value ?? ''}
      />
      <FieldMessage error={errorMessage} helperText={helperText} />
    </Field.Root>
  );
}

export function FormTextarea<
  TValues extends FieldValues,
  TName extends FieldPath<TValues>,
>({
  id,
  name,
  label,
  helperText,
  control,
  disabled,
  required,
  ...textareaProps
}: FieldProps<TValues, TName> &
  Omit<
    TextareaProps,
    'name' | 'value' | 'defaultValue' | 'onChange' | 'onBlur' | 'ref'
  >) {
  const { invalid, errorMessage, ...field } = useFormField({
    name,
    control,
    disabled,
  });

  return (
    <Field.Root
      id={id}
      invalid={invalid}
      disabled={field.disabled}
      required={required}
    >
      <Field.Label>
        {label}
        {required ? <FieldRequiredMark /> : null}
      </Field.Label>
      <Textarea {...textareaProps} {...field} value={field.value ?? ''} />
      <FieldMessage error={errorMessage} helperText={helperText} />
    </Field.Root>
  );
}

export function FormSelect<
  TValues extends FieldValues,
  TName extends FieldPath<TValues>,
>({
  id,
  name,
  label,
  helperText,
  control,
  disabled,
  required,
  children,
  wrapperProps,
  ...selectProps
}: FieldProps<TValues, TName> &
  Omit<
    NativeSelectFieldProps,
    'name' | 'value' | 'defaultValue' | 'onChange' | 'onBlur' | 'ref'
  > & {
    /** Props for the `Field.Root` wrapper. */
    wrapperProps?: FieldRootProps;
  }) {
  const { invalid, errorMessage, ...field } = useFormField({
    name,
    control,
    disabled,
  });

  return (
    <Field.Root
      id={id}
      invalid={invalid}
      disabled={field.disabled}
      required={required}
      {...wrapperProps}
    >
      <Field.Label>
        {label}
        {required ? <FieldRequiredMark /> : null}
      </Field.Label>
      <NativeSelect.Root>
        <NativeSelect.Field
          {...selectProps}
          {...field}
          value={field.value ?? ''}
        >
          {children}
        </NativeSelect.Field>
        <NativeSelect.Indicator />
      </NativeSelect.Root>
      <FieldMessage error={errorMessage} helperText={helperText} />
    </Field.Root>
  );
}

export function FormCheckbox<
  TValues extends FieldValues,
  TName extends FieldPath<TValues>,
>({
  name,
  label,
  helperText,
  control,
  disabled,
  required,
}: FieldProps<TValues, TName>) {
  const {
    invalid,
    errorMessage,
    name: fieldName,
    value,
    onChange,
    onBlur,
    ref,
    disabled: fieldDisabled,
  } = useFormField({
    name,
    control,
    disabled,
  });

  return (
    <Field.Root invalid={invalid} disabled={fieldDisabled} required={required}>
      <Checkbox.Root
        name={fieldName}
        checked={Boolean(value)}
        onCheckedChange={({ checked }) => onChange(checked === true)}
      >
        <Checkbox.HiddenInput ref={ref} onBlur={onBlur} />
        <Checkbox.Control />
        <Checkbox.Label>
          {label}
          {required ? <FieldRequiredMark /> : null}
        </Checkbox.Label>
      </Checkbox.Root>
      <FieldMessage error={errorMessage} helperText={helperText} />
    </Field.Root>
  );
}

export function FormSubmitButton({
  mutation,
  label,
  ...buttonProps
}: {
  mutation: { isPending: boolean };
  label: React.ReactNode;
} & Omit<ButtonProps, 'loading' | 'type'>) {
  return (
    <Button type="submit" loading={mutation.isPending} {...buttonProps}>
      {label}
    </Button>
  );
}
