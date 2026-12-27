import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useTheme } from '@mui/material/styles';
import { BarChart } from '@mui/x-charts/BarChart';
import { SparkLineChart } from '@mui/x-charts/SparkLineChart';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router';
import RunsTable from '../features/runs/RunsTable';
import SampleRunButton from '../features/runs/SampleRunButton';
import { useProject } from '../features/workspace/useProject';
import { useGetDashboardQuery } from '../shared/api/api';
import type { Dashboard } from '../shared/api/types';
import { formatDay, formatDuration, formatNumber, formatPercent } from '../shared/lib/format';
import picture from '../assets/banners/preview-dark.webp';
import Banner from '../shared/ui/Banner';
import Page from '../shared/ui/Page';
import { brand } from '../shared/theme/themePrimitives';
import QueryGate from '../shared/ui/QueryGate';

export default function DashboardPage() {
  const { t } = useTranslation();
  const project = useProject();
  const query = useGetDashboardQuery(project.id, { refetchOnMountOrArgChange: true });
  return (
    <Page title={t('nav.dashboard')}>
      <QueryGate query={query} skeleton="cards">
        {(data) =>
          data.requests === 0 && data.recent_runs.length === 0 ? (
            <Banner
              title={t('dashboard.empty_title')}
              text={t('dashboard.empty_text')}
              image={picture}
            >
              <Typography variant="body2">{t('samples.hint')}</Typography>
              <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
                <Button variant="contained" component={RouterLink} to="/requests" viewTransition>
                  {t('dashboard.to_requests')}
                </Button>
                <SampleRunButton />
              </Stack>
            </Banner>
          ) : (
            <Overview data={data} />
          )
        }
      </QueryGate>
    </Page>
  );
}

function Overview({ data }: { data: Dashboard }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const { palette } = theme.vars ?? theme;
  const none = t('dashboard.no_data');
  const days = data.days.map((day) => formatDay(day.date));
  return (
    <Stack sx={{ gap: 3 }}>
      <Typography sx={{ color: 'text.secondary', mt: -2 }}>{t('dashboard.period')}</Typography>
      <Box
        sx={{
          display: 'grid',
          gap: 2,
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
        }}
      >
        <StatCard
          title={t('dashboard.requests')}
          value={formatNumber(data.requests)}
          points={data.days.map((day) => day.succeeded + day.failed)}
          days={days}
        />
        <StatCard
          title={t('dashboard.success_rate')}
          value={data.requests ? formatPercent(data.succeeded, data.requests) : none}
        />
        <StatCard
          title={t('dashboard.average')}
          value={data.average_ms === null ? none : formatDuration(data.average_ms)}
          points={data.days.map((day) => day.average_ms ?? 0)}
          days={days}
          format={formatDuration}
        />
        <StatCard
          title={t('dashboard.runs')}
          value={
            data.runs
              ? t('runs.progress_value', { passed: data.runs_passed, total: data.runs })
              : none
          }
        />
      </Box>
      <Card variant="outlined">
        <Typography component="h2" variant="subtitle2" gutterBottom>
          {t('dashboard.by_day')}
        </Typography>
        <BarChart
          height={240}
          borderRadius={3}
          margin={{ left: 0, right: 8, top: 8, bottom: 0 }}
          grid={{ horizontal: true }}
          xAxis={[{ scaleType: 'band', data: days, categoryGapRatio: 0.45, height: 24 }]}
          yAxis={[{ width: 40, tickMinStep: 1 }]}
          series={[
            {
              id: 'succeeded',
              stack: 'day',
              label: t('dashboard.succeeded'),
              color: brand[500],
              data: data.days.map((day) => day.succeeded),
            },
            {
              id: 'failed',
              stack: 'day',
              label: t('dashboard.failed'),
              color: palette.text.primary,
              data: data.days.map((day) => day.failed),
            },
          ]}
        />
      </Card>
      {data.recent_runs.length > 0 && (
        <section>
          <Stack direction="row" sx={{ mb: 1, alignItems: 'baseline', gap: 2 }}>
            <Typography component="h2" variant="h6">
              {t('dashboard.recent_runs')}
            </Typography>
            <Link component={RouterLink} to="/runs" viewTransition>
              {t('dashboard.all_runs')}
            </Link>
          </Stack>
          <RunsTable runs={data.recent_runs} />
        </section>
      )}
    </Stack>
  );
}

type StatCardProps = {
  title: string;
  value: string;
  points?: number[];
  days?: string[];
  format?: (value: number) => string;
};

function StatCard({ title, value, points, days, format = formatNumber }: StatCardProps) {
  return (
    <Card variant="outlined">
      <Typography component="h2" variant="subtitle2" gutterBottom>
        {title}
      </Typography>
      <Typography variant="h4" component="p">
        {value}
      </Typography>
      {points && (
        <Box sx={{ height: 44, mt: 1 }} aria-hidden>
          <SparkLineChart
            data={points}
            area
            showHighlight
            showTooltip
            color={brand[500]}
            valueFormatter={(point) => format(point ?? 0)}
            xAxis={{ scaleType: 'band', data: days }}
          />
        </Box>
      )}
    </Card>
  );
}
