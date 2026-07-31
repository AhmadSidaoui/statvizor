import { QueryClient } from '@tanstack/react-query';

// staleTime: 30s means hopping between tabs within normal usage renders
// cached data instantly with no refetch; past that, cached data still shows
// immediately while a background refetch quietly swaps in fresh data.
// refetchOnWindowFocus is off — this app relies on explicit invalidation
// after mutations instead of surprise background refetches on alt-tab.
// retry: 1 balances the backend's known Render-free-tier cold-start
// flakiness against not hanging on a real failure.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});
