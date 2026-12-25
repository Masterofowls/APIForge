import { useMemo } from 'react';
import { useEnvironment } from './useEnvironment';

/** Variables of the selected environment with their values; secrets stay hidden. */
export function useVariableHints(): { name: string; hint: string }[] {
  const { selected } = useEnvironment();
  return useMemo(
    () =>
      (selected?.variables ?? [])
        .filter((item) => item.enabled)
        .map((item) => ({ name: item.key, hint: item.secret ? '•••' : (item.value ?? '') })),
    [selected],
  );
}
