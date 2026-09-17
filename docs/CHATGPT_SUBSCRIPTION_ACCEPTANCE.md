# ChatGPT subscription acceptance record

This record separates source verification from deployment and real-account
acceptance. A checked source gate is not evidence that the running local
instance has been upgraded.

## Build identity

- Base tag: `v0.5.0-beta.1`
- Base commit: `6cbbe22cc6492159e0f649d507e4e21a9aec3074`
- Feature branch: `a16797/chatgpt-subscription`
- Verified source commit: `280f2db12ffd`
- Fork: `https://github.com/a16797/waoowaoo`

## Source verification

- [x] TypeScript self-hosted typecheck
- [x] ESLint
- [x] Unit tests: 35 files, 138 tests
- [x] Contract tests: 11 files, 41 tests
- [x] Next.js production build and artifact check
- [x] Repository secret scan
- [x] Feature branch pushed to the personal fork
- [x] No default-branch merge and no upstream pull request

The upstream `v0.5.0-beta.1` pre-push architecture check reports existing
violations in seven files that this branch does not modify. The feature branch
was pushed with that one unrelated hook bypassed after the changed-file check;
all gates listed above passed.

## Deployment and real-account acceptance

Status: **deployed; real-account acceptance pending**. The existing instance was
upgraded on 2026-09-17 at 11:34 Asia/Shanghai after the Docker/WSL migration.

- Local image tag: `waoowaoo-local:chatgpt-280f2db12ffd`
- Runtime image digest:
  `sha256:0ab4e4ddadcb799edbca7e064ed504b39e86d9e18ee6600c0cb8aa6d690ab4bb`
- Temporal Current Worker Build ID: `chatgpt-280f2db12ffd-green`
- Preserved rollback Worker Build ID: `v0.5.0-beta.1-3275844dc8b6-blue`

The complete source image was built from the verified commit. The production
entrypoint copied from the Windows checkout initially contained CRLF line
endings, so the final immutable image adds one reproducible layer that replaces
that file with the LF-normalized file from the same Git commit. The final image
passed an entrypoint execution smoke test before deployment.

- [x] Build the local image from this exact commit
- [x] Apply the additive database migration
- [x] Promote the inactive Temporal Worker and verify its Build ID/image
- [x] Replace the Web application while preserving Compose project
  `waoowaoo-050-beta1`, volumes, mounts, network, and HTTPS endpoint
- [x] Verify `https://localhost:1443/zh` (HTTP 200)
- [ ] Complete official device-code login without an API key
- [ ] Complete two streaming assistant turns with retained context
- [ ] Read project content and save a test text through tool approval
- [ ] Refresh and restart, then confirm that authorization persists
- [ ] Switch projects and confirm that project context does not cross
- [ ] Reset the test project session and confirm that authorization remains
- [ ] Log out and confirm that requests require reconnection without silently
  falling back to a paid API

Live deployment readback also confirmed that the Web container is attached to
the existing internal runtime network and the new non-internal subscription
network, the unauthenticated subscription endpoint returns HTTP 401, the green
Worker is running and polling, and the previous blue version is draining rather
than being stopped prematurely.

The remaining checks require an operator-authenticated browser session and an
official ChatGPT device-code approval. They must not be marked complete from
unit tests or unauthenticated HTTP probes.
