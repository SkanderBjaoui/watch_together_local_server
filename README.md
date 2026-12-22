# WatchTogether

A private movie library on your own Windows PC, with watch rooms for two: play,
pause and seek stay in step, and each person picks their own subtitles.

- Films stay on your disk. No cloud storage and no paid services.
- Reached from elsewhere through [Tailscale](https://tailscale.com), so it is
  not on the public internet.

**To set it up, follow [docs/SETUP.md](docs/SETUP.md).**

## Everyday use

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start.ps1
```

Then open <http://localhost:4000>, or your Tailscale address from another device.

1. **Uploads** — drop in a film. An interrupted upload carries on when you pick
   the same file again.
2. **Library** — open a film to add subtitles (SRT, VTT, ASS, SSA).
3. **Rooms** — make a room, send the invite link, press **Start watching**, then play.

While watching together you can chat: press the top right of the film, type,
and press **Enter**. After 5 quiet seconds the chat turns faint and blurred; a
new message brings it back, and sends a notification if you allowed them when you
pressed **Start watching**. Chat is not saved.

Both people can play and pause. Seeking and changing the film belong to the host,
or to the other person once the host has been away for 30 seconds.

## Development

```powershell
npm install
npm run dev            # http://localhost:4000 with live reload
npm test               # unit and server tests
npm run test:browser   # two real browsers; needs: npx playwright install chromium
npm run typecheck
```

| Folder | What it holds |
|---|---|
| `backend/` | Express and Socket.IO: the only thing that listens |
| `frontend/` | Next.js pages, reached through the backend |
| `shared/` | Types and sync maths used by both |
| `e2e/` | Browser tests; they use a throwaway database and folder |

The design and its reasons are in `docs/superpowers/specs/`.
