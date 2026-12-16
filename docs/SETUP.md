# Setting up WatchTogether

## 1. What the PC needs

- Windows 10 or 11
- [Node.js](https://nodejs.org) 22.15 or newer in the 22 line
- [FFmpeg](https://www.gyan.dev/ffmpeg/builds/), with `ffmpeg` and `ffprobe` on the PATH
- Free disk space for your films, plus room to spare: a repackaged or converted
  film is a second copy

Check in a new PowerShell window:

```powershell
node -v; ffmpeg -version; ffprobe -version
```

## 2. Install and make your account

In the project folder:

```powershell
npm install
npm run create-admin
```

`create-admin` asks for a username, a display name and a password (8 characters or
more). This first account is the admin. Make your friend's account later, in
**Settings → Accounts**. Nobody can sign themselves up.

## 3. Start it

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start.ps1
```

The first start builds the pages and takes a few minutes. When it says
`WatchTogether is running`, open <http://localhost:4000>. Press Ctrl+C to stop.

## 4. Where films are kept

`C:\WatchTogether` to begin with, holding `Movies`, `Subtitles`, `Posters` and
`Temp`. To use another drive:

1. Stop uploads and let any preparing film finish.
2. Move the whole folder yourself, or make an empty one if the library is empty.
3. Enter its full path in **Settings → Storage** and press **Use this folder**.

The app refuses a folder that lacks any file the library knows about.

## 5. Reaching it from elsewhere (Tailscale)

Do this on your PC:

1. Install [Tailscale](https://tailscale.com/download) and sign in.
2. With WatchTogether running:

   ```powershell
   tailscale serve --bg 4000
   ```

   The first time, it prints a link for switching on HTTPS certificates. Open it,
   switch them on, and run the command again.
3. It prints your address, `https://<pc-name>.<your-tailnet>.ts.net`. **Settings →
   Remote access** shows it too.

**Never use `tailscale funnel`.** That would put the app on the public internet.

To let your friend in:

1. In the [Tailscale admin console](https://login.tailscale.com/admin/machines),
   open the `…` menu of your PC, choose **Share**, and send them the link.
2. They install Tailscale, sign in with their own free account and accept.
3. They open your address and sign in with the account you made for them.

If the address does not load for them, invite them into your tailnet instead
(admin console → **Users → Invite external users**). They would then be able to
reach your other Tailscale devices too, unless you restrict that with access rules.

To stop publishing: `tailscale serve reset`.

**Not yet checked on your setup:** whether the HTTPS address works for someone you
only shared the machine with. Note here what worked: _______________

## 6. Keep the PC reachable

- **Sleep:** Settings → System → Power: set "put my device to sleep" to *Never*
  while plugged in.
- **Laptop lid:** Control Panel → Power Options → "Choose what closing the lid
  does" → *Do nothing* when plugged in.
- **Start at logon** (optional): open Task Scheduler → Create Basic Task → "When I
  log on" → Start a program:
  - Program: `powershell.exe`
  - Arguments: `-ExecutionPolicy Bypass -File "<project folder>\scripts\start.ps1"`
- **Firewall:** no rule is needed. WatchTogether listens only on this PC
  (`127.0.0.1`), and Tailscale connects to it locally. If Windows asks whether to
  allow Node.js on your networks, you can say no.

## 7. Back up

- `backend\data\` holds accounts, the library list, rooms and preferences. Stop the
  app, then copy the folder.
- The storage folder holds the films and subtitles. Copy both together.

## 8. Check it with your friend

- [ ] They can sign in at the `https://…ts.net` address.
- [ ] Watch five minutes in a room; seek; pause from both sides.
- [ ] Their subtitle choice does not change yours.
- [ ] **If either of you uses an iPhone** (only tried in a simulated form so far):
  the film starts in a room, full screen pause and scrubbing affect both, and
  closing full screen behaves sensibly.
- [ ] `tailscale ping <their-device>` says `direct` (fast) or `DERP` (relayed, slower).

Your upload speed limits their picture. A typical 1080p film needs 10 Mbps or
more; measure yours at <https://speedtest.net> and note it here: ______ Mbps.
If it is too slow, use **Make a smaller copy** on the film's page.

## If something goes wrong

| You see | Try |
|---|---|
| "Request from another site refused" at the `ts.net` address | Note the exact address you used; this is a proxy header problem worth reporting |
| "Open the invite link to join this room first" | Open the room from its invite link |
| A film says it needs converting | Its picture or sound format cannot play in browsers; convert it from the film's page |
| `EADDRINUSE` on start | WatchTogether is already running, or another program uses port 4000 (see `.env.example`) |
| Forgotten password | The admin sets a new one in Settings → Accounts. Forgot the admin's? Run `npm run create-admin` with a new username |
