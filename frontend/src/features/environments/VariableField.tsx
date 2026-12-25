import TextField, { type TextFieldProps } from '@mui/material/TextField';
import { useSuggestions } from './useSuggestions';

type Props = Omit<TextFieldProps, 'onChange' | 'value' | 'slotProps'> & {
  value: string;
  onChange: (value: string) => void;
  inputProps?: Record<string, unknown>;
};

export default function VariableField({ value, onChange, inputProps, ...props }: Props) {
  const suggestions = useSuggestions({ value, onChange });
  return (
    <>
      <TextField
        size="small"
        {...props}
        value={value}
        slotProps={{ htmlInput: { ...inputProps, ...suggestions.inputProps } }}
      />
      {suggestions.popup}
    </>
  );
}
