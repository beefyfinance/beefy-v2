import { getUnixNow } from '../../../helpers/date.ts';
import { getBeefyDataApi } from '../apis/instances.ts';
import { hasLoaderFulfilledOnce, isLoaderPending } from '../selectors/data-loader-helpers.ts';
import { parseCompleteWeeks, type RevenueWeek } from '../utils/platform-stats.ts';
import { createAppAsyncThunk } from '../utils/store-utils.ts';

export interface RevenueStatsPayload {
  weeks: RevenueWeek[];
}

export const fetchWeeklyRevenueStats = createAppAsyncThunk<RevenueStatsPayload>(
  'revenue/fetchWeeklyRevenueStats',
  async () => {
    const api = await getBeefyDataApi();
    const response = await api.getRevenueStatsByPeriod('weekly');
    return { weeks: parseCompleteWeeks(response, getUnixNow()) };
  },
  {
    condition: (_, { getState }) => {
      const loader = getState().ui.dataLoader.global.revenue;
      return !isLoaderPending(loader) && !hasLoaderFulfilledOnce(loader);
    },
  }
);
