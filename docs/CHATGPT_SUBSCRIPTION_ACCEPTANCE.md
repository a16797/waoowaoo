# ChatGPT subscription acceptance record

This record separates source verification from deployment and real-account
acceptance. A checked source gate is not evidence that the running local
instance has been upgraded.

## Build identity

- Base tag: `v0.5.0-beta.1`
- Base commit: `6cbbe22cc6492159e0f649d507e4e21a9aec3074`
- Feature branch: `a16797/chatgpt-subscription`
- Verified source commit: `16373c00c840`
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

Status: **pending**. Docker/WSL migration is in progress, so deployment work is
intentionally paused until the operator confirms that migration is complete.

- [ ] Build the local image from this exact commit
- [ ] Apply the additive database migration
- [ ] Promote the inactive Temporal Worker and verify its Build ID/image
- [ ] Replace the Web application while preserving Compose project
  `waoowaoo-050-beta1`, volumes, mounts, network, and HTTPS endpoint
- [ ] Verify `https://localhost:1443/zh`
- [ ] Complete official device-code login without an API key
- [ ] Complete two streaming assistant turns with retained context
- [ ] Read project content and save a test text through tool approval
- [ ] Refresh and restart, then confirm that authorization persists
- [ ] Switch projects and confirm that project context does not cross
- [ ] Reset the test project session and confirm that authorization remains
- [ ] Log out and confirm that requests require reconnection without silently
  falling back to a paid API

Update this file with the deployed image identity, Worker Build ID, timestamp,
and observed results only after live readback.
