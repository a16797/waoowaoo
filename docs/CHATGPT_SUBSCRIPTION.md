# ChatGPT subscription assistant (self-hosted)

This fork adds one deliberately narrow capability: a signed-in local user can
connect a ChatGPT account through Codex's official device-code flow and use the
subscription-backed Codex assistant. It does not add OpenAI API-key billing,
image/video generation, third-party providers, account pools, or a replacement
for the local Wao login.

## User flow

1. Sign in to the local Wao account and open Profile.
2. In **ChatGPT subscription**, select **Connect ChatGPT**.
3. Open the official URL, sign in there, and enter the displayed one-time code.
4. Return to Wao. The card polls until Codex reports the managed ChatGPT account.
5. Choose one of the official account-visible models and one of that model's
   supported reasoning efforts. The official default remains selected until
   the user saves a different choice.
6. Create or open a project and use the Assistant without an OpenRouter key.

Device-code login must be enabled in the ChatGPT account's Security settings.
Passwords, MFA codes, access tokens, and refresh tokens never pass through the
browser application. Codex stores and refreshes its own credentials under the
dedicated runtime data root.

## Storage and isolation

- Gateway assistant homes remain project-scoped under `codex-homes/`.
- ChatGPT credentials live under `chatgpt-homes/<sha256(userId)>/`.
- The ChatGPT home is not the desktop Codex or Cockpit Tools home.
- Project reset never deletes a ChatGPT home. Explicit account logout does.
- A Redis user-scoped lease permits one subscription runtime per local user.
- Gateway runtimes remain on the internal-only `codex-runtime` Docker network;
  user-scoped ChatGPT runtimes use the separate outbound
  `codex-subscription` network so only the official subscription path can
  reach OpenAI.
- The runtime is stopped after a settled turn; credentials and native thread
  state remain available for the next turn.

The database stores `assistantBackend` (`gateway` or `chatgpt`) plus the chosen
official model id and reasoning effort. OAuth tokens are never stored in the
database, returned by an HTTP route, or logged. The server validates every
saved choice against the current account's `model/list` response; hidden,
missing, and unsupported values fail closed.

## Local deployment layout

Source is built from `D:\02code\waoowaoo`. The existing installation keeps its
database, object-store volumes, application data, logs, TLS endpoint, and Codex
runtime data. `docker-compose.local-development-image.yml` replaces only the
application images and binds the existing app data/log paths supplied through:

- `LOCAL_APP_IMAGE`
- `LOCAL_APP_IMMUTABLE_REF`
- `WAO_EXISTING_APP_DATA_PATH`
- `WAO_EXISTING_APP_LOG_PATH`

Continue using Compose project `waoowaoo-050-beta1` and the existing secret env
file. Do not copy that env file into this repository. Build the self-hosted
image from this checkout, apply `app-schema`, promote the inactive Temporal
Worker slot with `scripts/temporal/worker-rollout.sh`, then replace the Web app.
Keep the previous Worker running until Temporal reports it drained.

For repeated changes on this local installation, use
`scripts/local-source-dev.ps1`. It mounts this checkout into the existing HTTPS
instance. Next.js hot reloads Web/API source without forced filesystem polling;
the selected current Temporal Worker runs from the same mounted source and is
restarted by running `start` after Worker/runtime edits. Source-only changes do
not rebuild a Docker image; the lightweight dependency image changes only when
the lockfiles or development container inputs change, or when `rebuild` is
requested explicitly.

Rollback selects the previous Temporal Worker version and replaces the Web app
with the previously recorded image. The additive assistant preference columns
are safe to leave in place; rollback does not delete data or volumes.

## Verification

- `npm run typecheck`
- relevant Vitest suites for the account protocol, subscription service,
  runtime credential scope, profile client, and workspace model setup
- `npm run security:secrets:staged`
- `git diff --check`
- build the production image and verify `/zh` through the existing HTTPS URL
- complete one real device-code login, two assistant turns, a restart, a
  project switch, project-thread reset, and explicit logout
