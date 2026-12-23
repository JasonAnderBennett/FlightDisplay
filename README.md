# Overhead: a flight display for any screen

Shows the closest aircraft near a point on a screen: airline logo, callsign, route, and aircraft type. When several planes are nearby it rotates through them. Runs on a Raspberry Pi (or any computer with Node 18+), and the screen can be a monitor or a TV.

## What was tested and what was not

Tested: the whole program against simulated aircraft, with the page rendered in Chrome at 1280x720, 1366x768, 1920x1080 and sideways (portrait). That covered airline flights, private planes, an unknown route, a route that points the wrong way, planes on the ground, planes with no callsign, and an empty sky.

**Not tested: live data.** My workspace could not reach adsb.lol, adsb.fi or adsbdb, so the real feeds have never run through this code. I wrote the parsing from how those feeds are documented. Section 4 tells you exactly what to check on the first live run. Nothing has been run on a Pi either.

## 1. How the pieces fit

```
free position feed ──┐
                     ├──> server.js ──> /api/aircraft (JSON) ──> index.html on the screen
route database ──────┘      (cache)
```

- **The feed** says which aircraft are near a point: callsign, position, altitude, heading, and an aircraft type code. Planes broadcast this themselves (ADS-B), and volunteers collect it.
- **The route is not in that broadcast.** Aircraft send a callsign, not "SFO to IAD". A separate database maps callsign to route, which is why routes can be wrong or missing.
- **server.js** is the only part that talks to the internet. It keeps a cache, so each flight's route is looked up once, not every few seconds.
- **The page** only reads the server's JSON and draws it. Keeping it simple means the display never breaks because a feed changed.

## 2. Try it now with simulated planes

You need Node 18 or newer (`node --version`). There are no packages to install.

```
SOURCE=mock node server.js
```

Open http://localhost:8080 in a browser. You will see fake flights sweeping through. This is the quickest way to see the layout on each of your screens before any live data is involved.

## 3. Point it at the house

Copy `config.example.json` to `config.json` (your own copy is not tracked by git, so your coordinates stay private), then open it:

- `lat`, `lon`: the house. The default is Raleigh-Durham airport. Use the real coordinates (any map app shows them if you right-click the house).
- `radiusNm`: how far out to look, in nautical miles (1 nm is about 1.15 miles). Feeds and aviation use nautical miles, so the code does too. 20 is about 23 miles. Make it bigger if the screen sits idle too much.
- `pollSeconds`: how often to ask the feed. 12 is polite to a free service. Don't go much lower.
- `minAltFt`: ignores anything below this altitude.
- `maxAircraft`: how many planes to rotate through.
- `debug`: prints the raw feed data on the first live run. Leave it on until section 4 is done.

## 4. First live run: what to check

Run `node server.js` with `source` set to `adsb.lol` in `config.json` (or `adsb.fi` if that one misbehaves). With `debug` on you will see two things in the console:

1. **The first raw aircraft from the feed.** Confirm it has these fields: `flight` (callsign), `t` (type code like B39M), `r` (registration), `alt_baro`, `lat`, `lon`, `track`. If a name differs, change it in `normalize()` in `server.js`. That function is the only place that knows the feed's shape.
2. **The first three raw route replies.** Confirm the shape `response.flightroute.origin.iata_code` and `destination.iata_code`, plus airport `latitude`, `longitude`, and `municipality`. If it differs, fix `parseRoute()`. That is the only place that knows the route database's shape.

If planes show up with no route at all, check that the route reply is HTTP 200 and not 404 or 429. A 404 means the callsign isn't in the database, which is normal for some flights. A 429 means you are being rate limited.

## 5. A tour of server.js, and why it is built this way

- **`normalize()`**: turns a raw feed record into the fields we use. Callsigns arrive padded with spaces, and altitude is the word "ground" for a plane on the runway, so those get cleaned up in one place.
- **`airlineCodeOf()`**: airline flights look like `UAL1870` (3 letters, then digits). Private planes use tail numbers like `N172SP`. Only airline callsigns get a route lookup, since the database has nothing for the rest and each wasted lookup is a request.
- **`getRoute()` and its three timers**: a found route is kept 6 hours because it can't change mid-flight. "Unknown callsign" is kept 15 minutes, so we don't ask every poll. A network error is kept 1 minute, so we recover quickly without hammering a struggling service.
- **`routeLooksWrong()`**: callsigns get reused on different routes, and flights get rerouted. If the plane is more than 40 nm from its matched destination and heading more than 120 degrees away from it, the page shows the route greyed out with a "?". This is a rough check I have not tested on real traffic. It could flag a legitimate departure that is still turning. A flagged route is softened, never hidden.
- **`poll()` uses `setTimeout`, not `setInterval`**: the next poll is scheduled after the current one finishes, so a slow response can never cause two polls to overlap.
- **Static file serving**: the path check (`startsWith(PUBLIC_DIR + path.sep)`) stops a request like `/../config.json` from reading files outside `public/`.
- **`mock.js`**: returns data in the same shape as the real feeds, so the real parsing code runs on it. When something looks wrong on screen, switching to mock tells you whether the bug is in the code or in the live data.

## 6. Logos

Put image files in `public/logos/`, named by 3-letter airline code: `UAL.png`, `DAL.png`, `AAL.png`. The page tries `.png`, then `.svg`, then `.jpg`. If none exists it draws a colored badge with the code, so a missing logo never leaves a hole.

Square or transparent-background images work best. Airline logos are trademarks, so check the license or terms of whatever logo collection you use. I have not checked any particular set.

## 7. Putting it on a screen

Both of your screens should work as they are. The page sizes everything relative to the screen, so 720p, 768p and 1080p all look right. If you rotate the monitor, the layout switches to a stacked portrait version.

On the Pi, you need two things to start at boot: the server and a full-screen browser. I haven't tested these on your Pi, and the exact details depend on the Pi OS version.

**The server**, as a systemd service. Save as `/etc/systemd/system/flight-display.service`, adjusting the folder and user:

```
[Unit]
Description=Flight display
After=network-online.target
Wants=network-online.target

[Service]
WorkingDirectory=/home/pi/flight-display
ExecStart=/usr/bin/node server.js
Restart=always
User=pi

[Install]
WantedBy=multi-user.target
```

Then `sudo systemctl enable --now flight-display`. `Restart=always` brings it back after a crash, and the wait for the network keeps it from starting before Wi-Fi is up.

**The browser**: launch Chromium full-screen pointed at the server, with a command like `chromium-browser --kiosk --noerrdialogs --disable-infobars http://localhost:8080` (the program may be named `chromium` on newer Pi OS). How to run it at login differs by Pi OS version, so look up the autostart method for yours. Also turn off screen blanking (in `raspi-config` under Display Options), or the screen will sleep on its own.

**Overnight**: a smart plug on a schedule for the monitor or TV, as we discussed. Keep the Pi on its own outlet.

> Running it as an unattended appliance (service, kiosk, hidden pointer, night mode, nightly restart, remote access)
> is covered in [docs/SETUP.md](docs/SETUP.md).

## 8. Known weak points

- Routes come from a community database. Expect gaps, especially for regional, cargo and charter flights, and an occasional wrong destination.
- The free feeds are for personal use and can rate-limit or go down. The page shows "feed offline" in amber and keeps the last data on screen. If one feed is unreliable, switch `source` to the other.
- There is no departure time or arrival estimate. Those need a flight-status source that is not free.
- Type names come from a lookup table in `server.js` (`TYPE_NAMES`). An unknown code falls back to the feed's own description, or the raw code. Add entries as you spot them.

## Aircraft outlines (added later)

`public/shapes.js` holds six simple side-view outlines (narrowbody, widebody, regional jet,
turboprop, single-engine prop, business jet), drawn in code. `planeFor()` picks one from the ICAO
type code the server passes along (`typeCode`). A type that matches none of the patterns shows
no outline, and nothing else on the screen changes. To add a type, put its code in the right
pattern in `PLANE_KINDS`. To go back to the version without outlines, unzip
`flight-display-before-aircraft-art.zip` instead.

## Radar and split-flap text (added later)
- `http://flightpi.local:8080/radar.html` is a radar view: your location at the centre, rings every 10 miles,
  every aircraft within `radarRadiusNm` (config.json, default 30) as an arrow with callsign and altitude,
  a fading trail, and the plane the main display is showing highlighted in amber. Designed for the
  second (small) screen, but works on any screen.
- On the main page, text now changes with a split-flap effect (see `flap()` in public/index.html).
  To go back to the plain fade: copy back `index.html` from the earlier zip, or ask me to switch it off.
- The main page also shows a small radar in the top-right corner (the same radar page, embedded with `?mini=1`).
  To remove it, delete the `<iframe id="radar" ...>` line in public/index.html. Radar colour: `INK` at the top of public/radar.html.
- The server sends `Cache-Control: no-cache` for pages and images, so a normal reload (F5) shows updated files.
  (Before this, the browser could keep an old copy of the radar panel until you used a private window.)
- Helicopters: the server flags them from the feed's rotorcraft category (A7), with a list of helicopter type codes
  (HELI_TYPES in server.js) as a backup. The display then shows a helicopter icon and the label "Helicopter"
  instead of the airplane. Unknown helicopter types can be added to HELI_TYPES and TYPE_NAMES.

## Roadmap

- Specific flight tracking: enter a callsign, flight number or tail number and the display highlights that aircraft when it comes into range, with a note of when it was last seen.
- Settings menu on a local web page (for example flightpi.local:8080/settings), protected by a PIN so only someone on the same Wi-Fi who knows it can change anything.
  - Plain language throughout, written for someone who has never used a Raspberry Pi. No technical terms in labels, buttons or messages. Each setting has one short sentence saying what it does.
  - "Where are you?": pick a town or ZIP code and how far to look, stored at town level only.
  - "Turn off" and "Restart" buttons, each with an "Are you sure?" confirmation.
  - "Wi-Fi": pick a network from a list and type the password. The page says "Connected" or "Couldn't connect, check the password" and goes back to the old network if the new one fails.
  - "Night screen": choose when the screen dims and how dim it gets.
  - Large text, big buttons, and a layout that works on a phone.
---

## Credits, trademarks, and non-commercial use

This is a personal hobby project, built as a gift. It is not for sale and makes no money, and it is not affiliated with, sponsored by, or endorsed by any airline, aircraft maker, or data provider named in it.

**Airline logos** (`public/logos/`). Every logo is a trademark of its respective owner. They are shown only to identify the airline operating the flight on screen. Some were supplied by the author, and some come from public icon sets. All rights stay with the original owners.

**Aircraft drawings** (`public/aircraft/`). The outline drawings are artwork created by others. The author gathered them from various sources and converted them to a common thin-line style. All rights stay with the original creators.

**Flight data.** Live positions come from the community feeds [adsb.lol](https://adsb.lol) and [adsb.fi](https://adsb.fi). Routes come from [adsbdb](https://www.adsbdb.com). Airline codes were cross-checked against the [OpenFlights](https://openflights.org/data.html) airline list. Thanks to the volunteers who run these services.

**Takedown.** If you own a logo or drawing here and want it credited differently or removed, open an issue and it will be taken out promptly.

The code in this repository is the author's own work. If you reuse it, please keep your use non-commercial or ask first, and do not redistribute the logos and drawings as your own.
