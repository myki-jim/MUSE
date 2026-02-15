export const storage = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  },
  set<T>(key: string, value: T) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota / privacy mode errors
    }
  },
};

export const STORAGE_KEYS = {
  holdings: 'muse_holdings_v1',
  watchlistGroups: 'muse_watchlist_groups_v1',
  activeWatchlistGroup: 'muse_active_watchlist_group_v1',
  newsCache: 'muse_news_cache_v1',
  newsCacheMeta: 'muse_news_cache_meta_v1',
  overviewInsights: 'muse_overview_ai_insights_v1',
  reportDraft: 'muse_report_draft_v1',
  reportHistory: 'muse_report_history_v1',
  strategyOpsLogs: 'muse_strategy_ops_logs_v1',
};
