# AJAIRA REST API
Base path `/api`. JSON unless noted. **Auth** = session cookie required. Every non-GET request needs the header `X-Ajaira: 1`.
Errors: `{ "error": "...", "fields": {…}, "code": "…" }` with 401, 403, 404, 409, 413, 415, 422, 429 or 500.
Lists return `next` (pass it back as `cursor`, or `offset` where noted); `null` means the end.

| Method and path | Auth | Body / query | Purpose |
|---|---|---|---|
| GET /ping, GET /guidelines | | | Health, community guidelines |
| GET /auth/me | | | Current user, unread counts, announcement |
| GET /auth/available | | username, email | Availability check |
| POST /auth/register | | name, username, email, password, confirm, terms="true" | Create account |
| POST /auth/login, /auth/logout | | identifier, password, remember | Session |
| POST /auth/verify, /auth/forgot, /auth/reset | | token / email / token+password | Email flows |
| POST /auth/resend, /auth/password; GET /auth/socket-token | ✔ | current, password | Account |
| GET /users/:username, /users/:username/posts | | tab=posts,replies,media,reposts | Profile |
| GET /users/:username/followers, /following | | offset | Networks (private rules apply) |
| GET /users/suggestions | ✔ | | Who to follow |
| POST, DELETE /users/:username/(block,mute,restrict) | ✔ | | Relationship controls |
| PATCH /profiles/me; POST /profiles/me/(avatar,cover) | ✔ | fields; multipart `file` | Profile and privacy |
| POST, DELETE /follows/:username; DELETE /follows/followers/:username | ✔ | | Follow, cancel request, remove follower |
| GET /follows/requests; POST /follows/requests/:id | ✔ | accept | Follow requests |
| GET /follows/list/(block,mute,restrict) | ✔ | | Your lists |
| POST /posts | ✔ | multipart: body, visibility, files[≤4], alts, poll, pollHours, publishAt | Create |
| GET /posts/:id; PATCH, DELETE /posts/:id | read public / ✔ | body, visibility | Post |
| GET /posts/scheduled; GET /posts/:id/reactions | ✔ | | |
| POST /posts/:id/(pin,more,hide,vote); DELETE /posts/:id/hide | ✔ | optionId, lessLikeThis | |
| GET /posts/:id/comments; POST same | read public / ✔ | body, parentId | Comments |
| PATCH, DELETE /comments/:id; PUT, DELETE /comments/:id/reaction | ✔ | body / type | |
| PUT, DELETE /reactions/:postId | ✔ | type: like, love, care, haha, wow, sad, fire | One per user per post |
| POST, DELETE /reposts/:postId | ✔ | quote | Repost or quote |
| GET /bookmarks; PUT, DELETE /bookmarks/:postId | ✔ | collection, cursor | Saved (private) |
| GET, POST /bookmarks/collections; PATCH, DELETE …/:id; PUT, DELETE …/:id/:postId | ✔ | name | Collections |
| GET /feeds/(following,discover,trending) | ✔ | cursor | Feeds |
| GET /search, /search/suggest, /search/explore | | q | Public content only for guests |
| GET, DELETE /search/history | ✔ | | |
| GET /hashtags/:tag | | cursor | Hashtag page |
| GET, POST /conversations | ✔ | username | List, open |
| GET, POST /conversations/:id/messages | ✔ | before, after / body, clientId, file | History, send (idempotent by clientId) |
| POST /conversations/:id/(read,mute) | ✔ | muted | |
| DELETE /messages/:id; PUT /messages/:id/reaction | ✔ | emoji or null | |
| GET /notifications; POST /notifications/read, /:id/read; DELETE /:id | ✔ | cursor | |
| GET, PUT /notifications/preferences | ✔ | type, enabled | |
| GET /settings/sessions, /export, /insights; DELETE /settings/sessions/:id | ✔ | | |
| POST /settings/(deactivate,delete) | ✔ | password | |
| POST /reports | ✔ | targetType, targetId, reason, details | |
| GET, POST /stories; POST /stories/:id/view; GET /stories/:id/viewers; DELETE /stories/:id | ✔ | multipart file, audience | 24-hour stories |
| POST /polls/:postId/vote | ✔ | optionId | |
| /admin/me, /dashboard, /users, /users/:id/(sanction,verify), /reports, /reports/:id, /audit, /settings, /admins | role | see `routes/index.js` | Permission checked per route |

## Socket.IO
Handshake: `auth.token` from `/auth/socket-token`. Client → server: `typing {conversationId, typing}`, `delivered {conversationId, messageId}`, `post:watch {ids}`.
Server → client: `message`, `message:update`, `typing`, `receipt`, `presence`, `notification`, `post:reactions`.
