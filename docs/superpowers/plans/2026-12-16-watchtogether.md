# WatchTogether Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A private, self-hosted site on a Windows PC where two people upload films and watch them in sync, each with their own subtitles, over Tailscale.

**Architecture:** An npm-workspaces repo with `backend/` (Express, the only front door), `frontend/` (Next.js, reached through Express) and `shared/` (protocol types and sync maths used by both). The server owns room state as a pure reducer; clients send commands only from user input and follow the state they receive.

**Tech Stack:** Node 22.15, TypeScript 5.9, Express 5.3, Socket.IO 4.8, Prisma 7.10 + `@prisma/adapter-better-sqlite3`, argon2 0.45, zod 4, Next 16.5, React 19.3, Tailwind 4.3, lucide-react, JASSUB 2.5, Vitest 5, Supertest 7, Playwright 1.66, FFmpeg 9.

**Spec:** `docs/superpowers/specs/2026-12-16-watchtogether-design.md`

## Global Constraints

- Windows 11; Node `22.15`. Install `prisma@7.10.1` and `typescript@~5.9` explicitly, never `latest`.
- Express listens on `127.0.0.1:4000`, Next on `127.0.0.1:4001`. Nothing binds another interface. No Tailscale Funnel.
- No cloud storage, paid APIs or outside requests at runtime. Fonts and JASSUB files are served by the app.
- Default storage root `C:\WatchTogether` with `Movies/`, `Subtitles/`, `Posters/`, `Temp/`. DB paths are relative to it. No absolute path ever appears in an API response, socket message or error.
- Films are never read whole into memory. Originals are never modified or deleted by preparing or converting.
- Every `/api` route except login and health, every `/media` route and the socket handshake require a session.
- External programs run with `execFile`/`spawn` and an argument array, never a shell string.
- Dark theme, near-black background; every list has loading, empty and error states; layouts work at 390, 820 and 1440 px wide.
- Commit after each task; end each message with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Commit only in this project's repository.
- Read the installed version's docs before using Prisma 7, Next 16 or JASSUB 2 APIs.

## Review Focus

1. A phone locks or the tab is hidden and the browser pauses the video: the room waits, not drifts; if the connection drops, the other person carries on. (Tasks 10, 12)
2. The same account opens a room in two tabs: the newer one takes over; the old one never blocks the room. (Task 11)
3. An Arabic SRT saved as Windows-1256 with no language chosen, or with `<font>`/`{\an8}` tags: readable text, no tag litter. (Task 8)
4. 10-bit H.264, or an MKV with several audio tracks: the first is flagged as needing conversion; the second keeps the default track. (Tasks 4, 7)
5. The disk fills during an upload or a repackage: a clear message, no broken library entry, and the upload resumes once space is freed. (Tasks 5, 7)

## File Structure

```
package.json  .gitignore  .env.example  scripts/start.ps1  docs/SETUP.md  e2e/
shared/src/      api.ts (DTOs)  protocol.ts  sync.ts  index.ts
backend/prisma/  schema.prisma  migrations/
backend/src/     server.ts  app.ts  config.ts  db.ts  cli/create-admin.ts
  middleware/    auth.ts  origin.ts  rateLimit.ts  errors.ts
  storage/       paths.ts  space.ts
  streaming/     range.ts  sendFile.ts
  services/      auth.ts  probe.ts  uploads.ts  movies.ts  prepare.ts  subtitles.ts  preferences.ts  rooms.ts  status.ts
  routes/        auth.ts  users.ts  uploads.ts  movies.ts  subtitles.ts  media.ts  preferences.ts  rooms.ts  dashboard.ts  settings.ts
  sockets/       index.ts  roomState.ts
backend/tests/   one file per unit, helpers/{app.ts,media.ts}
frontend/app/    login/  (app)/{page,library,movies/[id],watch/[movieId],rooms,rooms/[code],uploads,settings}
frontend/        components/{ui,layout,movies,player,rooms,subtitles}  hooks/  services/
```

---

### Task 1: Workspace and database

**Files:** Create root `package.json`, `.gitignore` (`node_modules`, `.next`, `.env`, `backend/data`, generated Prisma client), `shared/`, `backend/{package.json,tsconfig.json,vitest.config.ts,prisma/schema.prisma,prisma.config.ts,src/config.ts,src/db.ts}`. Test `backend/tests/db.test.ts`, `backend/tests/helpers/app.ts`.

**Interfaces — Produces:**
- `config: { port: 4000; frontendUrl: string; databaseUrl: string; defaultStorageRoot: string }`
- `db: PrismaClient`; `createDb(url: string): PrismaClient`
- `createTestDb(): Promise<PrismaClient>` (temp file, migrations applied)
- Workspace package `@wt/shared`
- Schema (cuid ids; `createdAt` default now; relations cascade unless noted):

| Model | Fields beyond `id`, `createdAt` |
|---|---|
| User | username unique, passwordHash, displayName, avatar?, role `admin\|member` |
| Session | tokenHash (id), userId, expiresAt, lastSeenAt |
| Movie | displayName, originalFilename, storagePath, preparedPath?, description?, releaseYear?, genre?, posterPath?, duration, fileSize BigInt, mimeType, videoCodec?, audioCodec?, pixelFormat?, playback, playbackError?, prepareProgress, uploadedById? (SetNull) |
| Subtitle | movieId, displayName, originalFilename, storagePath, language?, format `srt\|vtt\|ass\|ssa`, uploadedById? (SetNull) |
| Room | name, inviteCode unique, passwordHash?, hostId, movieId? (SetNull), playbackPosition, isPlaying, seq, lastUpdatedAt |
| RoomMember | roomId, userId, joinedAt; unique(roomId,userId) |
| UserMoviePreference | userId, movieId, selectedSubtitleId? (SetNull), subtitleSettings? (JSON), lastPosition, updatedAt; unique(userId,movieId) |
| UserSettings | userId (id), volume, muted, playbackRate, subtitleSize `small\|medium\|large`, subtitleColor, subtitleBackground `none\|semi\|solid` |
| UploadSession | userId, filename, size BigInt, lastModified BigInt, metadata JSON, tempPath, updatedAt |
| Setting | key (id), value |

`playback` is `direct | preparing | ready | needs_convert | failed`.

- [ ] **Step 1: Write failing tests** (with a user, movies A and B, subtitle on A):

```ts
await expect(db.userMoviePreference.create({ data: { userId, movieId: b.id, selectedSubtitleId: subA.id } })).rejects.toThrow();
// update path: a valid preference on B cannot be changed to point at subA
await expect(db.userMoviePreference.update({ where: { id: prefB.id }, data: { selectedSubtitleId: subA.id } })).rejects.toThrow();
await db.subtitle.delete({ where: { id: subA.id } });
expect((await db.userMoviePreference.findUnique({ where: { id: prefA.id } }))!.selectedSubtitleId).toBeNull();
await db.movie.delete({ where: { id: a.id } });
expect(await db.userMoviePreference.count({ where: { movieId: a.id } })).toBe(0);
expect((await db.room.findUnique({ where: { id: room.id } }))!.movieId).toBeNull();
```
- [ ] **Step 2:** `npm test -w backend` → FAIL.
- [ ] **Step 3:** Write schema and first migration. Append to the migration SQL two triggers (BEFORE INSERT and BEFORE UPDATE on `UserMoviePreference`) that `RAISE(ABORT)` when `selectedSubtitleId` is not null and no `Subtitle` has that id with the same `movieId`. A later migration that rebuilds this table must recreate them.
- [ ] **Step 4:** `npm test -w backend` → PASS.
- [ ] **Step 5:** Commit.

### Task 2: Accounts and sessions

**Files:** Create `services/auth.ts`, `middleware/*`, `routes/{auth,users}.ts`, `app.ts`, `server.ts`, `cli/create-admin.ts`. Test `tests/auth.test.ts`.

**Interfaces — Produces:**
- `createApp(deps: { db: PrismaClient }): express.Express`
- `requireAuth`, `requireAdmin` middleware; `req.user: { id, username, displayName, role, avatar }`
- `getSessionUser(db, cookieHeader: string | undefined): Promise<SessionUser | null>` (also used by sockets)
- `POST /api/auth/login|logout|password`, `GET /api/auth/me`, `GET /api/health`
- `GET|POST /api/users`, `PATCH|DELETE /api/users/:id` (admin); `PATCH /api/users/me` (displayName); `PUT /api/users/me/avatar` (jpeg/png/webp by signature, ≤ 5 MB)
- `npm run create-admin -w backend` (prompts for username, display name, password)

Values: Argon2id; password ≥ 8 characters; cookie `wt_session` (32 random bytes, DB keeps SHA-256), `HttpOnly; Secure; SameSite=Lax; Path=/`, sliding 30 days; login limit 10 per 15 min per IP+username; `trust proxy` = `loopback`; state-changing requests with an `Origin` whose host differs from `Host` get 403. Changing a password ends the user's other sessions. The last admin cannot be deleted or demoted.

- [ ] **Step 1: Write failing tests:** `login sets cookie with HttpOnly, Secure, SameSite=Lax`; `wrong password and unknown user give identical 401 bodies`; `me is 401 without cookie, 401 after logout, 401 when expired`; `11th bad login is 429`; `member gets 403 on POST /api/users`; `there is no registration route (POST /api/auth/register is 404)`; `foreign Origin POST is 403`; `password change ends other sessions`; `cannot delete last admin`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS. **Step 5:** Commit.

### Task 3: App shell, one address, login

**Files:** Create `frontend/` (Next 16, Tailwind 4), `app/login/page.tsx`, `app/(app)/layout.tsx`, `components/ui/*`, `components/layout/*`, `services/api.ts`, accounts and profile sections of `app/(app)/settings/page.tsx`. Modify `app.ts`, `server.ts`, root `package.json`. Test `backend/tests/proxy.test.ts`.

**Interfaces — Produces:**
- Express forwards every request that is not `/api`, `/media` or `/socket.io` to `config.frontendUrl` with `http-proxy-middleware`, including upgrades in dev.
- `api<T>(path: string, init?: RequestInit): Promise<T>` throwing `ApiError { status, message }`; 401 sends the browser to `/login`.
- UI primitives `Button, Input, Modal, ConfirmDialog, Spinner, EmptyState, ErrorState, Toast`.
- Scripts `npm run dev` (both) and `npm run build && npm start`.

- [ ] **Step 1: Failing test:** with a stub server as `frontendUrl`, `GET /library` returns the stub body and `GET /api/nope` returns a JSON 404.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. Use the `frontend-design` skill for the visual system (cinematic, near-black). **Step 4:** Run → PASS.
- [ ] **Step 5:** Create an admin, open `http://localhost:4000`: redirected to login; after login the shell shows at 390 and 1440 px. Commit.

### Task 4: Storage, probing, streaming

**Files:** Create `storage/{paths,space}.ts`, `streaming/{range,sendFile}.ts`, `services/probe.ts`, `routes/media.ts`, `tests/helpers/media.ts`. Test `tests/{paths,range,probe,media}.test.ts`.

**Interfaces — Produces:**
- `getStorageRoot(db): Promise<string>`; `resolveInStorage(root: string, relative: string): string` (throws `UnsafePath`); `storedName(id: string, ext: string): string`
- `freeBytes(dir: string): Promise<number>` (`fs.statfs`)
- `parseRange(header: string | undefined, size: number): { kind: 'full' } | { kind: 'partial'; start: number; end: number } | { kind: 'invalid' }`
- `sendFile(req, res, absPath: string, mime: string): Promise<void>` (200/206/416, `Accept-Ranges`, stream with cleanup on abort, `Cache-Control: private`)
- `probe(absPath): Promise<ProbeResult>` where `ProbeResult = { duration, container, videoCodec, audioCodec, pixelFormat, audioTracks: { index, codec, isDefault }[] }` (nullable codecs)
- `decidePlayback(p: ProbeResult, ext: string): 'direct' | 'remux' | 'needs_convert'`
- `GET /media/movies/:id` (prepared copy when present), `GET /media/posters/:id`, `GET /media/avatars/:userId`
- `makeVideo(out, { vcodec, acodec, seconds, pixFmt?, audioTracks? })`

Rules: `direct` = `.mp4/.m4v` with h264 (`yuv420p`) or av1 and aac/mp3/no audio, or `.webm` with vp8/vp9/av1 and opus/vorbis/no audio. `remux` = any other h264 `yuv420p`. Everything else, including `yuv420p10le`, is `needs_convert`.

- [ ] **Step 1: Failing tests:**

```ts
expect(parseRange('bytes=0-99', 1000)).toEqual({ kind: 'partial', start: 0, end: 99 });
expect(parseRange('bytes=900-', 1000)).toEqual({ kind: 'partial', start: 900, end: 999 });
expect(parseRange('bytes=-100', 1000)).toEqual({ kind: 'partial', start: 900, end: 999 });
expect(parseRange('bytes=0-5000', 1000)).toEqual({ kind: 'partial', start: 0, end: 999 });
expect(parseRange('bytes=1000-', 1000)).toEqual({ kind: 'invalid' });
expect(parseRange('bytes=0-1,5-6', 1000)).toEqual({ kind: 'full' });
for (const bad of ['..\\x', '../x', 'C:\\Windows\\x', '\\\\host\\share', 'Movies/../../x'])
  expect(() => resolveInStorage('C:\\WT', bad)).toThrow(UnsafePath);
```
Also: a table test of `decidePlayback` covering each rule above including 10-bit h264 MKV → `needs_convert`; `probe` of a generated two-audio MKV reports both tracks; media route gives 401 without session, 206 with correct `Content-Range` and bytes, 404 for unknown id.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS. **Step 5:** Commit.

### Task 5: Resumable uploads and movie API

**Files:** Create `services/{uploads,movies}.ts`, `routes/{uploads,movies}.ts`, `shared/src/api.ts`. Test `tests/{uploads,movies}.test.ts`.

**Interfaces — Produces:**
- `POST /api/uploads` `{ filename, size, lastModified, metadata: { displayName, description?, releaseYear?, genre? } }` → `{ uploadId, chunkSize: 10485760, received }` (same user+filename+size+lastModified returns the existing session)
- `GET /api/uploads`; `DELETE /api/uploads/:id`
- `PUT /api/uploads/:id/chunk?offset=N` raw octet-stream → `{ received }`; wrong offset → 409 `{ received }`
- `POST /api/uploads/:id/complete` → `MovieDto`
- `GET /api/movies?q&genre&year&sort=added|title|year`, `GET|PATCH|DELETE /api/movies/:id`, `PUT /api/movies/:id/poster`
- `MovieDto = { id, displayName, originalFilename, description, releaseYear, genre, duration, fileSize: number, mimeType, videoCodec, audioCodec, playback, playbackError, prepareProgress, hasPoster, uploadedById, createdAt }`
- `onMovieAdded(listener: (movieId: string) => void)` (Task 7 subscribes)
- `cleanupStaleUploads(db, olderThanDays = 7)`, run at start and daily

Values: extensions `.mp4 .mkv .avi .mov .webm .m4v .ts .wmv .mpg`; `received` is the temp file's size on disk; a broken chunk is truncated back to its offset; creation needs `size` + 1 GB free (507 otherwise); 30 creations per hour; `complete` rejects (415, temp removed) when FFprobe finds no video stream; poster from a frame at 10% of duration when none given; delete allowed to uploader or admin and removes original, prepared copy, subtitles and poster.

- [ ] **Step 1: Failing tests:** `uploads in three chunks and file bytes match (sha256)`; `wrong offset returns 409 with received`; `aborted chunk leaves received unchanged and resumes`; `same file again returns the same uploadId`; `.exe rejected at creation`; `text file named .mp4 rejected at complete and no Movie row`; `path characters in filename never affect the stored name`; `ENOSPC while writing returns 507, keeps the session, creates no Movie` (inject a failing write stream); `another user cannot write to my upload (404)`; `non-uploader member cannot delete (403)`; `delete removes files`; `responses contain no storage root`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; stream the request into the temp file with `pipeline`. **Step 4:** Run → PASS. **Step 5:** Commit.

### Task 6: Library and upload manager UI

**Files:** Create `services/uploader.ts`, `app/(app)/{library,movies/[id],uploads}/page.tsx`, `components/movies/*`. Test `frontend/tests/uploader.test.ts`.

**Interfaces — Produces:** `createUpload(file: File, metadata, opts: { fetch?: typeof fetch; onProgress(sent: number, total: number, bytesPerSec: number): void }): { start(): Promise<MovieDto>; cancel(): Promise<void> }`; `UploadProvider` in the app layout so uploads continue across pages.

- [ ] **Step 1: Failing tests** (fake fetch): `starts from server received`; `on 409 continues from returned offset`; `retries a network error 5 times with growing delay then fails`; `cancel sends DELETE and stops`; `progress never exceeds total`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement uploader, then drag-and-drop and file picker, metadata form (an optional poster is sent with `PUT .../poster` after `complete`), progress/speed/cancel, leave-page warning, grid and list views, search, genre filter, sort, details, edit, delete confirmation.
- [ ] **Step 4:** Tests PASS; upload a generated file in the browser, reload mid-upload, pick it again: it resumes. Commit.

### Task 7: Repackage and convert

**Files:** Create `services/prepare.ts`; add `POST /api/movies/:id/convert` `{ preset: 'remux' | 'full' | 'small' }` (`remux` only when `decidePlayback` says so; it retries a failed or deleted copy) and `DELETE /api/movies/:id/prepared`; UI status and buttons on the movie page. Test `tests/prepare.test.ts`.

**Interfaces — Consumes:** `probe`, `decidePlayback`, `onMovieAdded`. **Produces:** `buildArgs(input, output, p: ProbeResult, mode: 'remux' | 'full' | 'small', encoder: 'h264_nvenc' | 'libx264'): string[]`; `prepareQueue.enqueue(movieId, mode)` (one job at a time).

Values: output `Movies/<id>.prepared.mp4` via a `.part` file; first video stream plus the default audio track (else first); `-sn -movflags +faststart`. Remux copies video, copies audio only if aac, else `aac 192k`; runs automatically. `full`: quality 20, `yuv420p`, aac 192k. `small`: video 4500k (max 5000k), aac 160k, `yuv420p`. NVENC failure retries with libx264. Setting `conversionEnabled` (default true) gates `full`/`small`. Deleting a prepared copy sets `needs_convert`. Restart marks unfinished jobs `failed` and removes `.part` files.

- [ ] **Step 1: Failing tests:** `remux args use -c:v copy and map the default audio track`; `h264 MKV ends ready with an h264/aac mp4 and an unchanged original (sha256)`; `HEVC upload stays needs_convert and names the codec in playbackError`; `convert small makes a playable file`; `not enough free space fails with a message and no .part left`; `jobs run one at a time`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement; progress from `-progress pipe:1` against duration. **Step 4:** Run → PASS. **Step 5:** Commit.

### Task 8: Subtitles and personal preferences

**Files:** Create `services/{subtitles,preferences}.ts`, `routes/{subtitles,preferences}.ts`, `components/subtitles/*` (manager on movie page). Test `tests/{subtitles,preferences}.test.ts`.

**Interfaces — Produces:**
- `decodeSubtitle(buf: Buffer, language?: string): string`; `srtToVtt(text: string): string`
- `GET|POST /api/movies/:id/subtitles` (multipart `file, displayName, language?`, ≤ 5 MB); `PATCH|DELETE /api/subtitles/:id`; `GET /media/subtitles/:id` (`text/vtt` or `text/x-ssa`, UTF-8)
- `SubtitleDto = { id, movieId, displayName, language, format: 'vtt' | 'ass', originalFilename }`
- `GET|PUT /api/me/movies/:movieId` → `MoviePrefDto = { selectedSubtitleId, subtitleSettings, lastPosition }`
- `GET|PUT /api/me/settings` → `UserSettingsDto` (Task 1 `UserSettings` fields)

Decoding order: BOM; valid UTF-8; `ar*` → windows-1256; `fr*`/`en*` → windows-1252; otherwise chardet, treating a high share of Arabic letters under windows-1256 as Arabic. Effective style = movie preference, else user settings. SRT originals are kept; VTT is produced alongside.

- [ ] **Step 1: Failing tests:**

```ts
expect(decodeSubtitle(Buffer.from([0xE3,0xD1,0xCD,0xC8,0xC7]), 'ar')).toBe('مرحبا');
const line = Buffer.from([0xE3,0xD1,0xCD,0xC8,0xC7,0x20]);
expect(decodeSubtitle(Buffer.concat(Array(20).fill(line)))).toContain('مرحبا');
expect(decodeSubtitle(Buffer.from([0x46,0x72,0x61,0x6E,0xE7,0x61,0x69,0x73]), 'fr')).toBe('Français');
expect(srtToVtt('1\r\n00:00:01,500 --> 00:00:03,000\r\n{\\an8}<font color="red">Hi</font>\r\n'))
  .toBe('WEBVTT\n\n1\n00:00:01.500 --> 00:00:03.000\nHi\n');
```
Also: `rejects a non-subtitle file named .srt`; `two users keep different selections for one film`; `selecting another film's subtitle is 400`; `deleting a subtitle clears selections`; `media route needs a session`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement with `iconv-lite`, `chardet`. **Step 4:** Run → PASS. **Step 5:** Commit.

### Task 9: Video player

**Files:** Create `components/player/{VideoPlayer,Controls,SubtitleMenu,SubtitleLayer}.tsx`, `hooks/{usePlayerSettings,useShortcuts}.ts`, `app/(app)/watch/[movieId]/page.tsx`, `public/jassub/`, `public/fonts/` (Noto Sans and Noto Sans Arabic). Test `frontend/tests/player.test.ts`.

**Interfaces — Produces:**
- `<VideoPlayer movie={MovieDto} subtitles={SubtitleDto[]} controller={PlayerController} />`
- `PlayerController = { onPlay(): void; onPause(position: number): void; onSeek(position: number): void; canSeek: boolean; rateLocked: boolean }`
- `ref: { video: HTMLVideoElement }` for the sync hook
- `shortcutFor(key: string, targetIsTextInput: boolean): 'toggle' | 'back10' | 'forward10' | 'volUp' | 'volDown' | 'mute' | 'fullscreen' | 'subtitles' | null` (Space/K, J/←, L/→, ↑, ↓, M, F, C)

Rules: user actions call the controller; the component never reports media element events as commands. Fullscreen the player container so overlays show (iPhone: native video fullscreen with native text tracks). VTT uses native tracks styled with `::cue`; ASS uses JASSUB with the bundled fonts. Solo watching saves position every 10 s and on leave, and resumes unless past 95%.

- [ ] **Step 1: Failing tests** for `shortcutFor` (each key above; `null` in a text input) and `resumePoint(last, duration)` (0 when past 95%).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement controls, menus (subtitle and Off, size, color, background), speed, volume, loading and unsupported-codec states, then solo watch page. **Step 4:** Run → PASS.
- [ ] **Step 5:** In the browser check an SRT Arabic track and an ASS track render, settings survive reload. Commit.

### Task 10: Room state and sync maths (pure)

**Files:** Create `shared/src/{protocol,sync}.ts`, `backend/src/sockets/roomState.ts`. Test `tests/{roomState,sync}.test.ts`.

**Interfaces — Produces:**

```ts
type Phase = 'paused' | 'waiting' | 'playing';
interface RoomState {            // broadcast to clients
  roomId: string; movieId: string | null; seq: number;
  intent: 'play' | 'pause'; phase: Phase;
  position: number;              // seconds, at anchorServerTime
  anchorServerTime: number;      // ms; may be in the future when starting
  loadId: number; hostId: string;
  members: { userId: string; displayName: string; connected: boolean; ready: boolean }[];
  controllers: string[];         // may seek / change film
}
type RoomEventType = 'play'|'pause'|'seek'|'movie'|'wait'|'resume'|'join'|'leave'|'host';
interface RoomEvent { type: RoomEventType; state: RoomState; serverTime: number; by: string | null }
type RoomAction =
 | { type: 'join'; userId: string; displayName: string } | { type: 'leave'; userId: string }
 | { type: 'play'; userId: string } | { type: 'pause'; userId: string; position: number }
 | { type: 'seek'; userId: string; position: number } | { type: 'movie'; userId: string; movieId: string; duration: number }
 | { type: 'status'; userId: string; loadId: number; ready: boolean; position: number }
 | { type: 'tick' };
// server runtime = RoomState + { duration: number; hostLeftAt: number | null }
reduce(s: Runtime, a: RoomAction, now: number): { state: Runtime; event: RoomEventType | null; error?: 'forbidden' }
positionAt(s: Pick<RoomState,'phase'|'position'|'anchorServerTime'>, serverNow: number): number
estimateOffset(samples: { t0: number; t1: number; serverTime: number }[]): number   // lowest round trip
correction(actual: number, target: number, msSinceSeek: number):
  { kind: 'none' } | { kind: 'rate'; rate: number } | { kind: 'seek'; to: number }
```
Constants: `START_LEAD_MS = 400`, `HOST_GRACE_MS = 30000`, drift under `0.15` s none; `0.15` to `1.0` s rate `1 ± 0.05`; over `1.0` s seek; no correction for `4000` ms after a seek.

Reducer rules: any member may play/pause; seek/movie only for `controllers` (host; everyone connected once the host has been gone 30 s, checked on `tick`). Seek, movie, join and a stall raise `loadId`, clear every `ready`, and give `waiting` if intent is play. `status` with an old `loadId` is ignored, except `ready: false` during `playing` for the current `loadId`, which is a stall: position = `min(now position, max(reported, now position − 3))`. All connected ready with intent play → `playing`, anchor `now + START_LEAD_MS`, event `resume`. Pause sets intent pause, position = reported clamped to ±1 s of computed. Leave removes that member from the wait and keeps intent. Reaching `duration` → paused; play at the end restarts from 0. `seq` rises on every event.

- [ ] **Step 1: Failing tests**, one per rule, named: `both members can play and pause`; `guest seek is forbidden while host connected`; `guest may seek 30s after host leaves and loses it when host returns`; `play waits until everyone is ready then anchors in the future`; `a stall stops both and keeps waiting with no time limit` (tick 10 minutes later: still `waiting`); `stall rewinds to the stalled viewer, at most 3s`; `disconnect of the stalled viewer resumes the other`; `pause during a wait stays paused after ready`; `join mid-playback waits`; `stale loadId ignored`; `seq strictly increases`; `end of film pauses; play restarts`. For sync:

```ts
expect(positionAt({ phase: 'playing', position: 10, anchorServerTime: 5000 }, 4000)).toBe(10);
expect(positionAt({ phase: 'playing', position: 10, anchorServerTime: 5000 }, 7000)).toBe(12);
expect(estimateOffset([{t0:0,t1:200,serverTime:1150},{t0:0,t1:20,serverTime:1010}])).toBe(1000);
expect(correction(10, 10.1, 9999)).toEqual({ kind: 'none' });
expect(correction(10, 10.5, 9999)).toEqual({ kind: 'rate', rate: 1.05 });
expect(correction(10.5, 10, 9999)).toEqual({ kind: 'rate', rate: 0.95 });
expect(correction(10, 12, 9999)).toEqual({ kind: 'seek', to: 12 });
expect(correction(10, 12, 1000)).toEqual({ kind: 'none' });
```
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS. **Step 5:** Commit.

### Task 11: Room API and sockets

**Files:** Create `services/rooms.ts`, `routes/rooms.ts`, `sockets/index.ts`. Modify `server.ts`. Test `tests/rooms.test.ts` (real server, `socket.io-client`).

**Interfaces — Consumes:** `reduce`, `getSessionUser`. **Produces:**
- `GET|POST /api/rooms` `{ name, movieId, password? }`; `GET /api/rooms/:code` → `{ id, name, inviteCode, needsPassword, hostId, movie }`; `POST /api/rooms/:code/join` `{ password? }`; `DELETE /api/rooms/:id` (host or admin)
- Client → server: `room:join {code}` (ack `RoomState`), `room:play`, `room:pause {position}`, `room:seek {position}`, `room:movie {movieId}`, `room:status {loadId, ready, position}`, `room:leave`, `clock:ping` (ack `{ serverTime }`)
- Server → client: `room:event RoomEvent`, `room:replaced`, `room:closed`

Values: invite code 16 random bytes base64url; password argon2id, 10 tries per 15 min; `room:join` needs a `RoomMember` row (made by the HTTP join); socket handshake needs a session and matching Origin; `pingInterval 5000`, `pingTimeout 10000`; 1 s ticker; position persisted on each event and every 10 s; rooms load as paused; only `direct`/`ready` films selectable; bad payloads (zod) are ignored.

- [ ] **Step 1: Failing tests:** `socket without session is refused`; `cannot join a password room without the password`; `non-member room:join is refused`; `play from guest reaches both with the same seq`; `deleted film leaves the room with none chosen`; `second tab of the same user replaces the first and the room does not wait for it`; `after server restart the room is paused at the saved position`; `disconnect leaves the other playing`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS. **Step 5:** Commit.

### Task 12: Room screens and client sync

**Files:** Create `hooks/{useRoom,useSync}.ts`, `app/(app)/rooms/page.tsx`, `rooms/[code]/page.tsx`, `components/rooms/*`, `e2e/room-sync.spec.ts`, `playwright.config.ts`.

**Interfaces — Consumes:** Tasks 9–11. **Produces:** `useRoom(code): { state, send, serverNow(): number, connection: 'connecting'|'online'|'offline' }`; `useSync(video, state, serverNow): PlayerController`.

Rules: "Start watching" button before the first ready. In `waiting`/`paused`: pause and set `currentTime = position`. In `playing`: play at the anchor instant, then `correction` once a second. Report not ready when the element stalls > 500 ms, the browser pauses it itself, or a play attempt is refused; report ready when `readyState === 4` or 5 s (or the rest of the film) is buffered at the position. After a browser-made pause, report ready again only once `play()` succeeds or the page is visible. Route Media Session play/pause to room commands. Save each viewer's position as in solo watching. After reconnect, rejoin and resend status. Speed locked at 1×; subtitle and volume changes send nothing. Show who is connected, who is host, who is buffering ("Waiting for <name>"), and a copy-invite button.

- [ ] **Step 1: Failing end-to-end tests** with two browser contexts, two users and a generated 60 s VP9/Opus WebM: `play by guest starts both`; `pause by either stops both within 0.2 s of each other`; `after 10 s of play positions differ by under 0.3 s`; `host seek moves both`; `holding back media responses for one viewer pauses both, releasing resumes both`; `closing one tab leaves the other playing`; `a browser-made pause on one side makes the room wait, then both resume`; `changing subtitle or volume on one leaves the other unchanged`.
- [ ] **Step 2:** `npx playwright test` → FAIL. **Step 3:** Implement. **Step 4:** → PASS. **Step 5:** Commit.

### Task 13: Dashboard and settings

**Files:** Create `services/status.ts`, `routes/{dashboard,settings}.ts`, `app/(app)/page.tsx`; complete the settings page. Test `tests/{dashboard,settings}.test.ts`.

**Interfaces — Produces:** `GET /api/dashboard` → `{ continueWatching, recentlyAdded, recentlyWatched, recentRooms, activeRoom }`; `GET /api/settings/status` → `{ storage: { folder?, usedBytes, freeBytes }, server: { uptime, version, ffmpeg }, tailscale: { installed, running, url }, conversionEnabled }` (`folder` for admin only, the one intended path in a response); `PUT /api/settings` (admin); `parseTailscale(statusJson: string): { running: boolean; url: string | null }`.

Changing the folder: must be an existing absolute directory, and every file the DB lists must exist under it, else 400 naming how many are missing (an empty library accepts any writable folder).

- [ ] **Step 1: Failing tests:** `continue watching lists only my films between 1% and 95%`; `active room is one with a connected member`; `member cannot change settings`; `folder missing files is refused`; `moved folder is accepted and media still streams`; `parseTailscale` on running, stopped and garbage input.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement, including default player settings and quick upload/create room buttons. **Step 4:** Run → PASS. **Step 5:** Commit.

### Task 14: Run, remote access, final check

**Files:** Create `scripts/start.ps1`, `docs/SETUP.md`, `README.md`, `.env.example`.

- [ ] **Step 1:** `start.ps1` builds if needed, applies migrations, starts Next then Express, stops both together. Setup guide: first admin, storage drive, Tailscale for both people, start at logon, lid/sleep, firewall, backup of `backend/data`.
- [ ] **Step 2:** `npm test`, `npx playwright test`, `npm run build` → all pass.
- [ ] **Step 3 (needs the owner):** install Tailscale, sign in, `tailscale serve --bg 4000`. Share the PC with the friend and confirm the `https://…ts.net` address loads and plays for them. If it does not, use the tailnet-invite fallback and record which worked in `SETUP.md`.
- [ ] **Step 4:** From the second device: log in, watch five minutes in a room, seek, pause from both sides; `tailscale ping` shows direct or relayed. Note the measured upload speed in `SETUP.md`.
- [ ] **Step 5:** Commit.
