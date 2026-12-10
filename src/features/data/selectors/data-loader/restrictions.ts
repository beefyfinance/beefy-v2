import {
  createGlobalDataSelector,
  DEFAULT_DISPATCHED_RECENT_SECONDS,
  hasLoaderSettledOnce,
  shouldLoaderLoadOnce,
} from '../data-loader-helpers.ts';

export const selectShouldInitGeoCountry = createGlobalDataSelector(
  'geoCountry',
  shouldLoaderLoadOnce,
  DEFAULT_DISPATCHED_RECENT_SECONDS
);

export const selectIsGeoCountrySettled = createGlobalDataSelector(
  'geoCountry',
  hasLoaderSettledOnce
);
