import type { Middleware, UnknownAction } from '@reduxjs/toolkit';
import { clearAllListeners, configureStore } from '@reduxjs/toolkit';
import { rootReducer } from '../reducers/reducers.ts';
import type { BeefyState } from '../store/types.ts';
import { listenerMiddleware } from './listener-middleware.ts';

export function createListenerTestStore({
  listeners,
  prepare = state => state,
}: {
  listeners: Array<() => void>;
  prepare?: (state: BeefyState) => BeefyState;
}) {
  const actions: UnknownAction[] = [];
  const recorder: Middleware = () => next => action => {
    actions.push(action as UnknownAction);
    return next(action);
  };
  const initial = rootReducer(undefined, { type: '@@test/init' });
  const store = configureStore({
    reducer: rootReducer,
    preloadedState: prepare(initial) as unknown as Record<string, never>,
    middleware: getDefault =>
      getDefault({ serializableCheck: false, immutableCheck: false })
        .prepend(listenerMiddleware)
        .concat(recorder),
  });
  store.dispatch(clearAllListeners());
  for (const addListeners of listeners) {
    addListeners();
  }
  actions.length = 0;

  const dispatched = <A extends UnknownAction>(matcher: {
    match: (action: unknown) => action is A;
  }) => actions.filter((action): action is A => matcher.match(action));

  return { store, actions, dispatched };
}

export type ListenerTestStore = ReturnType<typeof createListenerTestStore>;
