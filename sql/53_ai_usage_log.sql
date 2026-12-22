-- Per-call AI token usage (for the admin usage counter + cost estimate).
create table if not exists public.ai_usage_log (
  id bigint generated always as identity primary key,
  provider text not null,                 -- groq | deepseek | cerebras | gemini | anthropic
  model text,
  prompt_tokens int not null default 0,
  completion_tokens int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_log_time_idx on public.ai_usage_log(created_at desc);
alter table public.ai_usage_log enable row level security;
