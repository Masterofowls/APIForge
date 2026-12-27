import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTranslation } from 'react-i18next';
import { useDeleteCookiesMutation, useGetCookiesQuery } from '../../shared/api/api';
import { monoFamily } from '../../shared/theme/themePrimitives';
import QueryGate from '../../shared/ui/QueryGate';
import { useNotify } from '../../shared/ui/useNotify';
import { useProject } from '../workspace/useProject';

export default function CookieList() {
  const { t } = useTranslation();
  const projectId = useProject().id;
  const { notifyError } = useNotify();
  const query = useGetCookiesQuery(projectId, { refetchOnMountOrArgChange: true });
  const [remove] = useDeleteCookiesMutation();
  const drop = (cookie?: { name: string; domain: string; path: string }) =>
    remove({ projectId, cookie }).unwrap().catch(notifyError);

  return (
    <QueryGate query={query}>
      {(cookies) =>
        cookies.length === 0 ? (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {t('cookies.empty')}
          </Typography>
        ) : (
          <Stack sx={{ gap: 1, alignItems: 'stretch' }}>
            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
              {cookies.map((cookie) => (
                <Stack
                  key={`${cookie.domain} ${cookie.path} ${cookie.name}`}
                  component="li"
                  direction="row"
                  sx={{ gap: 1, alignItems: 'center', py: 0.5 }}
                >
                  <Box sx={{ minWidth: 0, mr: 'auto', overflowWrap: 'anywhere' }}>
                    <Box sx={{ fontFamily: monoFamily, fontSize: 13 }}>
                      {cookie.name}={cookie.value}
                    </Box>
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                      {cookie.domain}
                      {cookie.path}
                    </Typography>
                  </Box>
                  <IconButton
                    aria-label={t('cookies.delete', { name: cookie.name })}
                    onClick={() => void drop(cookie)}
                  >
                    <DeleteOutlineRoundedIcon fontSize="small" />
                  </IconButton>
                </Stack>
              ))}
            </Box>
            <Button color="error" sx={{ alignSelf: 'flex-start' }} onClick={() => void drop()}>
              {t('cookies.delete_all')}
            </Button>
          </Stack>
        )
      }
    </QueryGate>
  );
}
