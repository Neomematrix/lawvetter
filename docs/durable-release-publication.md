# Durable release publication (staging required)

The runtime reads versioned public compiled assets from PROFILE_PHOTOS under release-assets/v1/<release UUID>/<filename>, then falls back to the existing static binding during migration. Never place private files under this prefix. This is a proposed namespace; reconcile with the actual Sites production archive before deploying.

Before publishing:
1. Build once with a unique release UUID. Run npm test, typecheck and build including verify-release-assets. Never reuse UUIDs for different bytes.
2. Upload every compiled client asset, including transitive dependencies, to the archive prefix with the correct HTTP MIME metadata. Use a deployment-only credential. Do not expose a public upload endpoint.
3. Read every uploaded object back, compare SHA-256 with the build, and check content type. Abort on missing or mismatched data. Archive all releases still referenced by active HTML or open tabs; do not delete them during deployment.
4. Publish exactly the validated build, not a rebuilt artifact. Serialize publishers. Never bypass the guarded publisher.
5. Verify fresh and pre-existing browser sessions, direct origin and CDN hit/miss responses, firm access, attorney profiles, practice and city routes, account, search, add listing and hire lawyer. Check module evaluation and hydration, not just HTTP status. Roll back on failure, preserving both archives.
6. Monitor explicit recovery-exhausted reports and correlate asset path, release, CDN ray ID and upstream status. A client cancellation or diagnostic event alone is not proof of a visitor outage.

The runtime changes alone do not populate R2 or implement the production publisher. The managed Sites publishing integration must implement and enforce steps 1–5. No D1, rankings or SEO changes are required. Do not deploy until the archive binding, namespace, MIME metadata and production release synchronization are verified.
