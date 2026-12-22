# Room chat

**Intent:** the two people in a watch room can write to each other without leaving the player and without the chat staying in the way.

**Behaviour**
- Chat sits over the film, top right, inside the player so it shows in full screen. The box is on top with messages under it, so a phone's controls cannot cover the box.
- Press the chat area to write; Enter sends; focus stays for the next message; Esc leaves the box. Player shortcuts are off while typing.
- After 5 seconds with neither person typing or sending it turns faint and blurred, but stays on screen. A sent message brings it back; pressing it reopens it. The other person's typing keeps an open chat open but does not bring back a faded one.
- A message from the other person that arrives while the chat is faded (or the page is hidden) raises a system notification, if allowed. An iPhone only offers this to a site added to the home screen.
- Recent messages live only on the open room page. Nothing is stored.
- Rooms only, not solo watching.

**Non-goals:** history, database changes, emoji picker, unread counts, sound.

**Limit:** iPhone full screen shows only the video, so no chat there.

**Approaches**
- Overlay on the film (picked): stays visible in full screen and matches "fades away".
- Panel beside the player: never covers the picture, but is lost in full screen and takes room on small screens.

**Left to the builder:** message length limit, how many messages show, styling.
