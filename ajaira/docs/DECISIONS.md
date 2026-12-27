# Engineering decisions
- **One app shell, History API router.** Smooth transitions and a home feed that keeps its place. The landing and legal pages are plain HTML for speed and SEO.
- **Visibility lives in one SQL fragment** (`services/visibility.js`) used by every read path.
- **Netlify proxies `/api`** so the session cookie is first-party (cross-site cookies are blocked by several browsers). WebSockets go straight to Render with a 2-minute token.
- **Messages are sent over REST** (stored first, then pushed by socket) with a client id, so retries never duplicate.
- **CSRF:** SameSite=Lax plus a required custom header and origin check.
- **Comment reactions use a tap for Like and a menu for the rest.**
- Cursor paging for chronological feeds; ranked feeds use a time snapshot plus offset.

## Added beyond the original brief
Signed-in device list and remote sign-out, password change that ends other sessions, age (13+) confirmation, image descriptions, scheduled posts, creator insights chart, restrict, data export, registration on/off switch, announcements, safe retry for messages, offline banner, installable web manifest, legal page templates.

## Not built, or only partly
- @mention autocomplete (typing @username works).
- Admin screen for editing role permissions (the three roles are fixed in `admin_permissions`).
- Moderators act on posts and comments through reports; there is no browse-all-content screen.
- Pull-to-refresh (a "New posts" button is used).
- Dedicated short-video feed (videos can be posted and used in stories).
- Recommendations are simple interest and engagement scoring.

## Suggested next
Two-factor login, email change, moderation appeals, Bangla interface, web push, end-to-end encrypted chat, database backups and error monitoring, private (signed) media URLs, a shared rate-limit and socket store (Redis) before running more than one server.
