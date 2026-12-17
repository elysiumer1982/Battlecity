# BattleCity Grafana dashboard

`battlecity-dashboard.json` is a ready-to-import Grafana dashboard for the live BattleCity host
(`https://co542363.tw1.ru/battlecity/`). It visualises the Prometheus metrics exposed by
`GET /api/metrics` and scraped by the Grafana Cloud **Metrics Endpoint** integration.

## Import

1. Open your Grafana Cloud stack (Grafana UI) -> **Dashboards** -> **New** -> **Import**.
2. Upload `battlecity-dashboard.json` (or paste its contents).
3. When Grafana asks for the `Prometheus` datasource, pick the stack metrics datasource, normally
   `grafanacloud-<stack>-prom` (the `-prom` datasource is the one that receives Metrics Endpoint
   samples; `-logs` is Loki and `-graphite` is Graphite).
4. Click **Import**. The dashboard is saved as **BattleCity Overview** (`uid: battlecity-overview`).

The dashboard uses the standard `${DS_PROMETHEUS}` datasource input, so it asks for the Prometheus
datasource during import and works with any stack/scrape-job name. Queries intentionally do not
filter on a hardcoded `job` label (Metrics Endpoint labels series with
`job="integrations/metrics_endpoint/<id>-metrics-endpoint-<name>"`).

## Panels

- **API Up** (`battlecity_up`) and **DB Up** (`battlecity_db_up`) — red/green status tiles.
- **Users** (`battlecity_users_total`), **Active Sessions** (`battlecity_active_tokens`).
- **Scores (24h)** (`battlecity_scores_last_24h`), **Max Score** (`battlecity_scores_max`).
- **Users & Active Sessions** and **Saved Scores by Mode** (`battlecity_scores_total{mode}`)
  time series.
- **Migrations Applied** (`battlecity_migrations_applied`).
- **AI Map Runs** / **Fallback Map Runs** / **Fallback Share (all time)** from
  `battlecity_map_runs_total{source}`.
- **Survival Map Generations (rate)** (`sum by (source, provider) (rate(battlecity_map_runs_total[5m]))`).
- **Map Generation Latency (avg, 5m)** from `battlecity_map_latency_ms_total` and runs.
- **Map Attempts & Errors** from `battlecity_map_attempts_total` / `battlecity_map_errors_total`.
- **Score Submissions (last 24h)** time series.
- **Time Since Last Score** and **Time Since Last Registration** stat tiles.
- **AI Model Requests by Provider / Model** (`battlecity_model_requests_total{provider,model,status}`)
  and **AI Model Avg Latency by Provider / Model (ms)** (`battlecity_model_duration_ms_total` /
  `battlecity_model_requests_total`), both grouped and labelled with the exact model name (for
  example `opencode-go / glm-5.3-flash`, `opencode-deepseek / deepseek-v4.1-flash`,
  `opencode-mimo / mimo-v2.6-flash`).
- **AI Model Cost (USD)** (`battlecity_model_cost_usd_total`) and **AI Model Tokens**
  (`battlecity_model_prompt_tokens_total` + `battlecity_model_completion_tokens_total`).
- **MCP Tool Calls Total** / **MCP Tool Errors Total** (`battlecity_mcp_tool_calls_total`).
- **MCP Tool Calls by Tool** (`sum by (tool, status) (battlecity_mcp_tool_calls_total)`) and
  **MCP Tool Avg Latency (ms)** (`battlecity_mcp_tool_duration_ms_total` /
  `battlecity_mcp_tool_calls_total`).
- **Host CPU Usage** (`battlecity_host_cpu_usage_percent`), **Host RAM Usage**
  (`battlecity_host_memory_used_percent`) and **Host Disk Usage**
  (`battlecity_host_disk_used_percent`) gauges with 70%/90% warning/critical thresholds, plus a
  **Host CPU / RAM / Disk Usage (%)** time series. Related gauges: `battlecity_host_cpu_cores`,
  `battlecity_host_load1/5/15`, `battlecity_host_memory_total/used/available_bytes`,
  `battlecity_host_disk_total/used/free_bytes`.

The `battlecity_map_*` series appear once at least one survival map has been generated after
migration `003_metrics.sql`; the AI model (`battlecity_model_*`) and MCP tool
(`battlecity_mcp_tool_*`) series appear after migration `004_model_monitoring.sql` and the first
recorded request/tool call. Host gauges are always present on the Linux host. The dashboard
contains 30 panels (18 base + 8 AI model/MCP + 4 host CPU/RAM/disk panels).

## Suggested alert rules (Grafana Cloud Alerting)

Create these in **Alerting -> Alert rules -> New alert rule** using the same `-prom` datasource:

- **BattleCity API down** — query `battlecity_up < 1`, evaluate every 1m, pending `2m`.
- **BattleCity DB down** — query `battlecity_db_up < 1`, evaluate every 1m, pending `1m`.
- **BattleCity scrape missing** — query `absent_over_time(battlecity_up[5m])`, evaluate every
  1m, pending `0m` (fires when Metrics Endpoint stops delivering the series).
- **BattleCity high AI fallback share** — query
  `sum(rate(battlecity_map_runs_total{source="fallback"}[10m])) / clamp_min(sum(rate(battlecity_map_runs_total[10m])), 1e-9) > 0.5`
  and a second condition `sum(rate(battlecity_map_runs_total[10m])) > 0` so it only fires while
  map traffic exists; evaluate every 1m, pending `10m`.
- **BattleCity high map latency** — query
  `sum(rate(battlecity_map_latency_ms_total[5m])) / clamp_min(sum(rate(battlecity_map_runs_total[5m])), 1e-9) > 15000`
  (average over 15 s); evaluate every 1m, pending `5m`.
- **BattleCity host CPU / RAM / disk high** — query `battlecity_host_cpu_usage_percent > 90`,
  `battlecity_host_memory_used_percent > 90` or `battlecity_host_disk_used_percent > 90`;
  evaluate every 1m, pending `5m`. The shared host is multi-tenant, so tune thresholds to the
  host baseline (CPU usage is a host-wide percentage).

Configure a contact point (email/Telegram/webhook) in **Alerting -> Contact points** and attach an
appropriate notification policy.

## Related files

- Metrics exporter and token setup: `docs/HOSTING.md` ("Grafana Cloud monitoring").
- Exporter code: `api/index.php` (`handle_metrics`), `api/src/Db.php` (`record_map_run`),
  `api/src/Maps.php` (`generate_survival_map`), `api/src/Monitor.php` (per-request monitoring),
  `api/src/Host.php` (host CPU/RAM/disk gauges), migrations `db/migrations/003_metrics.sql` and
  `004_model_monitoring.sql`.
