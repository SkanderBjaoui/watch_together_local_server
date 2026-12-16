# WatchTogether: design

Date: 2026-12-16. Status: approved by the owner on 2026-12-16, with the watch room changes below.

## Intent

A private, self-hosted site on the owner's Windows PC where the owner and one friend
upload films, watch them together in sync, and each choose their own subtitles.
Films stay on the PC's disk. No cloud storage and no paid APIs.

Success looks like this: the friend, in another place, opens one address, logs in,
joins a room, and the two watch a whole film in step, each with their own subtitles,
without either having to fix the sync by hand.

## Goals

- Login-only access, no public sign-up, accounts managed by the owner.
- Library with large resumable uploads, custom names, posters and metadata.
- Several subtitle files per film (SRT, VTT, ASS, SSA), each with a custom name and language.
- Watch rooms with shared film, position and play state; personal subtitles, style and volume.
- A dark, cinematic, responsive interface (desktop, tablet, phone).

## Non-goals

- Public access, sign-up, or large audiences.
- Chat, voice or video calls.
- Pulling subtitle tracks out of MKV files.
- Downloading films or subtitles from the internet.
- Quality that adapts to the connection while playing.

## Anti-goals (failures even if it "works")

- One person's subtitle or volume change affects the other.
- Sync that stutters because of constant seeking.
- A film or its path on disk reachable without logging in.
- An original upload modified or silently deleted.
- A file that cannot play failing with no explanation.

## The machine (checked 2026-12-16)

- Windows 11, Ryzen 5 5600H, RTX 3050 Ti laptop GPU, 28 GB RAM, Wi-Fi.
- Node 22.15, npm 11.7, FFmpeg 9.0 (has h264_nvenc and libx264), cloudflared installed
  but not set up. Tailscale not installed.
- **C: is the only drive, with 33 GB free.**
- Sleep is off on mains and battery. Closing the lid may still sleep the PC.
- Home upload speed: not measured yet.

## Approaches

### Remote access

| Option | Trade-off |
|---|---|
| **Tailscale (chosen)** | Free, private, no port forwarding, no video restriction. The friend installs an app and signs in once per device. Devices that cannot run it cannot watch. |
| Cloudflare Tunnel | The friend only opens a link. Cloudflare's terms restrict video outside its paid video services, and a permanent address needs a domain. |

The owner chose Tailscale on 2026-12-16, replacing the Cloudflare Tunnel in the
original request. Nothing in the app depends on Tailscale, so this can change later.

### Making files playable

| Option | Trade-off |
|---|---|
| **Prepare once (chosen)** | Check each file after upload; make a browser-playable copy only when needed. Simple and light during playback. Uses extra disk. |
| Convert live while playing (HLS) | Adapts to a slow connection. Much more to build, and loads the PC during every viewing. |

## Stack

As requested: Next.js, React, TypeScript, Tailwind and Lucide in `frontend/`; Node,
Express, TypeScript, Socket.IO and Prisma with SQLite in `backend/`.

**One address.** Express is the only front door. It serves the API, Socket.IO and
media, and forwards page requests to Next.js. Both listen on 127.0.0.1 only.

## Remote access setup

- `tailscale serve` publishes the Express port as `https://<pc>.<tailnet>.ts.net`.
- First choice: share only this PC with the friend's own Tailscale account.
  **To verify during the build:** that the HTTPS address works for a shared-machine
  user. If it does not, invite the friend into the owner's tailnet (free plan) and
  restrict their access to this app's port.
- Tailscale Funnel (public exposure) is never used.
- The owner installs Tailscale and signs in; the setup guide covers both people.

## Accounts and security

- Two roles: admin (the owner) and member. The first admin is created by a setup
  command on the PC.
- Each user has a display name and an avatar, and can log out and change their password.
- Argon2id password hashes. Server-side sessions in the database, carried by an
  HTTP-only, Secure, SameSite cookie, expiring after 30 days without use.
- Rate limits on login, room passwords and upload creation.
- Stored files get server-generated names; the original filename is only metadata.
  Every media request is by database ID, never by path.
- Uploads are checked by extension and by content (FFprobe for video, image
  signature for posters, parsing for subtitles).
- Members see the whole library and can upload and edit. Deleting a film or subtitle
  is for its uploader or the admin. Storage settings and accounts are admin only.

## Library and uploads

- Formats: MP4, MKV, AVI, MOV, WebM, M4V, TS, WMV, MPG.
- Uploads go in pieces of about 10 MB, written straight to disk, resumable after a
  dropped connection or a closed browser (by choosing the same file again).
  Progress, speed and cancel are shown. Abandoned pieces are cleared after 7 days.
- No size limit beyond free disk space, which is checked before the upload starts.
- Metadata: display name (required), description, year, genre, poster. Without a
  poster, a frame from the film is used.
- Grid and list views, search, filter, sort, details, edit, delete with confirmation.

## Storage

- One configurable storage folder with `Movies/`, `Subtitles/`, `Posters/` and
  `Temp/`. Default `C:\WatchTogether`, outside the project folder.
- The database stores paths relative to that folder. To move to another drive,
  move the folder, then point Settings at it; the app checks the files are there.

## Playback

| File | What happens |
|---|---|
| Browser can play it (e.g. H.264 MP4, common WebM) | Served as is |
| H.264 video in MKV/AVI/MOV | Repackaged to MP4 without re-encoding video; audio converted to AAC if needed |
| Anything else (e.g. HEVC, old AVI codecs) | Marked "may not play here" with the codec named; a Convert button is offered |

- Convert is manual, one job at a time, with progress, using the NVIDIA encoder
  when available. It offers full quality or a smaller version (about 5 Mbps) for
  a slow upload link. It can be turned off in Settings.
- The original is always kept. A prepared copy can be deleted to free space.
- Streaming uses HTTP range requests and reads from disk in pieces.
- Custom controls on the browser's video element: play, seek, volume, time,
  duration, speed, fullscreen, keyboard shortcuts, loading and error states.

## Subtitles

- SRT is converted to VTT. ASS/SSA keeps its styling, drawn in the browser with
  JASSUB, with a bundled font that covers Arabic.
- Text is detected and converted to UTF-8, including Windows-1256 Arabic and
  Windows-1252 French.
- Each viewer picks a track or "Off" from the player. Size, color and background
  apply to SRT/VTT; ASS/SSA keeps its own look.
- The choice is saved per user per film. It is never sent to the room.

## Watch rooms

- Create with a film, an invite link and an optional password. A room shows who is
  connected, who is watching, who is buffering, and who is host.
- The server holds the truth: film, position, playing or paused, server time and a
  sequence number. Clients ask; the server applies, numbers and broadcasts. Clients
  ignore old numbers and never echo an applied change back.
- **Both viewers can play and pause.** Seeking and changing the film stay with the host.
- **Starting together:** the server sets a start moment slightly in the future, and
  both players begin then. On pause, both stop and settle on the same position.
- **Buffering stops both.** While any connected viewer is loading (during playback,
  after a seek, on a film change, or when joining), the room waits for everyone,
  then restarts together. There is no time limit and no way to switch this off.
  If someone presses pause during a wait, the room stays paused afterwards.
- Target: the two stay within a fraction of a second of each other. Network delay
  means exact-to-the-millisecond cannot be promised.
- Drift, checked about once a second against a clock offset measured by ping:
  under 0.15 s ignore; 0.15 to 1 s nudge speed by up to 5%; over 1 s seek, then
  wait a few seconds before correcting again.
- Browsers block sound until a click, so joining shows a "Start watching" button.
  The room waits for that click like any other loading.
- If a viewer disconnects or leaves (not merely loading), the other carries on.
  On return, the client gets the current state, the room waits while it loads, and
  both continue. A server restart brings rooms back paused.

### My calls (the owner saw these and approved)

1. **Speed in rooms is 1x.** Your speed preference applies when watching alone.
2. **Host offline for 30 s:** the other viewer may also seek and change the film
   until the host returns.
3. **Default storage folder** is `C:\WatchTogether`.
4. **Stored files are renamed** to internal IDs; you see your display names in the app.

## Data model

The requested models (User, Movie, Subtitle, Room, RoomMember, UserMoviePreference),
with these additions:

- `User.role`; `Session`; `UploadSession` for resuming.
- `Movie`: genre, uploader, video and audio codec, playback status, prepared-copy path.
- `Room`: password hash, sequence number.
- `UserSettings`: volume, speed, subtitle style and other defaults, per user.
- Unique `(roomId, userId)` and `(userId, movieId)`.
- A preference can only point at a subtitle of the same film, enforced in the
  database. Deleting a subtitle clears those choices; deleting a film removes its
  subtitles, preferences and files. A room with a deleted film stays, with none chosen.

## Pages

- **Dashboard:** welcome, continue watching, recently added and watched, recent and
  active rooms, upload and create-room buttons.
- **Library, Rooms, Uploads, Login.**
- **Settings:** storage folder and usage, server status, Tailscale status and address,
  accounts, change password, default player settings.

Every list has loading, empty and error states.

## Limits to know

- The friend's picture quality is capped by the home upload speed. A typical 1080p
  film needs about 10 Mbps or more.
- Uploading from the server PC itself makes a second copy of the file.
- The PC must be on, awake and running the app for anyone to watch.

## Build order

Each step ends with something that runs and is tested.

1. Project setup, database, login, accounts.
2. Library, uploads, streaming.
3. Player and subtitles.
4. Watch rooms.
5. Dashboard, settings, playback preparation polish, Tailscale, start script, setup guide.

Tests cover range requests, resumable uploads, path safety, permissions, subtitle
conversion and the sync rules. The finished app is checked with two browsers, and
remote access from a second device.

## Left to the builder

Library choices, folder layout inside `frontend/` and `backend/`, API shapes, visual
design within "dark and cinematic", and how VTT styling is drawn.
