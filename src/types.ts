export type Language = 'english' | 'hindi' | 'both';
export type JobStatus = 'pending' | 'running' | 'completed' | 'failed' | 'dead_letter';
export type JobType =
  | 'fetch_source'
  | 'research'
  | 'daily_digest'
  | 'weekly_digest'
  | 'source_discovery'
  | 'extract_claims'
  | 'breaking_alert'
  | 'summarize_article'
  | 'generate_report'
  | 'deliver_report'
  | 'process_pipeline';

export interface SourceRecord {
  id: number;
  name: string;
  url: string;
  source_type: string;
  language: string;
  category: string;
  enabled: number;
  poll_interval_minutes: number;
  last_fetched_at: string | null;
  next_run_at: string | null;
  etag: string | null;
  last_modified: string | null;
  failure_count: number;
  last_error: string | null;
  credibility_class?: string;
  domain?: string | null;
  independence?: string;
}

export interface ArticleRecord {
  id: number;
  source_id: number;
  canonical_url: string;
  title: string;
  summary: string | null;
  summary_en?: string | null;
  summary_hi?: string | null;
  image_url?: string | null;
  content: string | null;
  language: string;
  published_at: string | null;
  first_seen_at: string;
  category: string;
  importance: number;
  event_id: number | null;
}

export interface JobRecord {
  id: number;
  type: JobType;
  payload: string;
  status: JobStatus;
  priority: number;
  attempts: number;
  max_attempts: number;
  lease_until: string | null;
}
