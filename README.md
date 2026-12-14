# BattleCity

A tank-defence game in the spirit of the 1990 8-bit classic: protect the Eagle base, clear every enemy in each stage, collect power-ups.

- **Web**: plain JavaScript (ES modules) + Canvas 2D, no build step. Served as static files.
- **Backend**: PHP 8.2 + MySQL 8.4 JSON API (accounts, scores, saves).
- **Android**: Capacitor WebView shell around the same web client, APK built in GitHub Actions and attached to GitHub Releases.
- **Scope v1**: 3 stages, single player, scores.

Planning docs: [`docs/STACK_ANALYSIS.md`](docs/STACK_ANALYSIS.md), [`docs/PLAN.md`](docs/PLAN.md).

## Layout

```
web/        static game client (deployed to public_html/battlecity/)
api/        PHP API (deployed to public_html/battlecity/api/)
db/         SQL migrations
android/    Capacitor project (added in milestone M3)
docs/       analysis and plan
.github/    CI: APK build and release
```

## Secrets

`ftp.env`, `config.php` and keystores are git-ignored. Never commit them.
