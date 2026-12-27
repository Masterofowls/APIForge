import CancelRoundedIcon from '@mui/icons-material/CancelRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import type { AssertionResult } from '../../shared/api/types';

export default function AssertionResults({ results }: { results: AssertionResult[] }) {
  const { t } = useTranslation();
  return (
    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
      {results.map((result, index) => {
        const Icon = result.passed ? CheckCircleRoundedIcon : CancelRoundedIcon;
        // A test of a script and a variable from the response have no condition to spell out.
        const parts =
          result.type === 'script'
            ? [result.target]
            : result.type === 'capture'
              ? [t('assertions.capture', { name: result.target })]
              : [
                  t(`assertions.type_${result.type}`),
                  result.target,
                  t(`assertions.operator_${result.operator}`),
                  result.operator.endsWith('exists') ? '' : result.expected,
                ];
        return (
          <Stack key={index} component="li" direction="row" sx={{ gap: 1, py: 0.75 }}>
            <Icon
              titleAccess={t(result.passed ? 'assertions.passed' : 'assertions.failed')}
              color={result.passed ? 'success' : 'error'}
              sx={{ fontSize: 20 }}
            />
            <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              <Typography variant="body2">{parts.filter(Boolean).join(' ')}</Typography>
              {!result.passed && (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {result.type === 'script'
                    ? result.problem
                    : result.problem || result.actual === null
                      ? t(`assertions.problem_${result.problem ?? 'value_absent'}`)
                      : t('assertions.actual', { value: result.actual })}
                </Typography>
              )}
            </Box>
          </Stack>
        );
      })}
    </Box>
  );
}
