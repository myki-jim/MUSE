import { syncNewsCache } from './newsCache';
import { runOverviewInsightJob } from './overviewInsights';

let started = false;
let newsTimer: number | null = null;
let insightTimer: number | null = null;

const NEWS_INTERVAL_MS = 10 * 60 * 1000;
const INSIGHT_INTERVAL_MS = 15 * 60 * 1000;

export const startGlobalEngine = () => {
  if (started) return;
  started = true;

  const runNews = async () => {
    try {
      await syncNewsCache({ maxContentFetch: 3 });
      window.dispatchEvent(new Event('muse:news-cache-updated'));
    } catch {
      // keep background loop alive
    }
  };

  const runInsight = async () => {
    try {
      await runOverviewInsightJob();
    } catch {
      // keep background loop alive
    }
  };

  runNews();
  runInsight();

  newsTimer = window.setInterval(runNews, NEWS_INTERVAL_MS);
  insightTimer = window.setInterval(runInsight, INSIGHT_INTERVAL_MS);
};

export const stopGlobalEngine = () => {
  if (!started) return;
  started = false;
  if (newsTimer) window.clearInterval(newsTimer);
  if (insightTimer) window.clearInterval(insightTimer);
  newsTimer = null;
  insightTimer = null;
};
