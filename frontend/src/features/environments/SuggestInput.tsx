import InputBase from '@mui/material/InputBase';
import type { SxProps, Theme } from '@mui/material/styles';
import { useSuggestions } from './useSuggestions';

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options?: readonly string[];
  placeholder?: string;
  sx?: SxProps<Theme>;
};

/** A bare field for table cells. */
export default function SuggestInput(props: Props) {
  const { label, value, onChange, options, placeholder, sx } = props;
  const suggestions = useSuggestions({ value, onChange, options });
  return (
    <>
      <InputBase
        value={value}
        placeholder={placeholder}
        slotProps={{ input: { 'aria-label': label, ...suggestions.inputProps } }}
        sx={sx}
      />
      {suggestions.popup}
    </>
  );
}
