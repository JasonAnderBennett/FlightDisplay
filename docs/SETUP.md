# Setting it up as an appliance (Raspberry Pi)

This is how the display runs on a Raspberry Pi 4 so that it needs nothing from the person who owns it:
plug it in, and the board appears. Everything here was done on Raspberry Pi OS (Trixie, 64-bit, desktop version,
which uses the `labwc` window manager). Replace `<user>` with your own username.

## 1. Run the server as a service

A service starts at boot and restarts itself if it crashes. Create `/etc/systemd/system/flightdisplay.service`:

```ini
[Unit]
Description=Overhead flight display
After=network-online.target
Wants=network-online.target

[Service]
User=<user>
WorkingDirectory=/home/<user>/flight-display
Environment=SOURCE=adsb.fi
ExecStart=/usr/bin/node server.js
Restart=always

[Install]
WantedBy=multi-user.target
```

Then:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now flightdisplay
```

After changing any file in the project, run `sudo systemctl restart flightdisplay`. A running program keeps its old
code in memory, so new files do nothing until it restarts.

## 2. Full-screen browser on startup (kiosk)

```sh
sudo raspi-config nonint do_boot_behaviour B4   # boot to the desktop and sign in automatically
sudo raspi-config nonint do_blanking 1          # never blank the screen
```

Put this in `~/.config/labwc/autostart`:

```sh
# wait for the flight server (started by systemd) and the network
sleep 10
chromium --kiosk --noerrdialogs --disable-infobars --no-first-run \
  --disable-session-crashed-bubble --password-store=basic \
  http://localhost:8080 &
```

## 3. Hide the mouse pointer

With no mouse attached, the desktop draws a pointer in the middle of the screen, and the web page can't hide it
(the pointer isn't over the browser yet). `labwc` has a "hide cursor" action that can be bound to a key and triggered
at startup with a small tool called `wtype`.

```sh
sudo apt install -y wtype
cp /etc/xdg/labwc/rc.xml ~/.config/labwc/rc.xml
```

In `~/.config/labwc/rc.xml`, add this just inside the `<keyboard>` section:

```xml
<keybind key="A-W-h">
  <action name="HideCursor" />
  <action name="WarpCursor" x="-1" y="-1" />
</keybind>
```

Add this as the first line of `~/.config/labwc/autostart`:

```sh
wtype -M alt -M logo h -m alt -m logo
```

The pointer comes back if a mouse is moved, so leave mice unplugged on a kiosk.

## 4. Adding Wi-Fi without being there

NetworkManager can store a network you aren't near. Use single quotes, because a `$` or `!` in a password is
otherwise changed by the shell:

```sh
sudo nmcli connection add type wifi con-name otherhouse ssid 'Network Name' \
  wifi-sec.key-mgmt wpa-psk wifi-sec.psk 'the password'
```

The Pi joins it on its own when that network is in range. Check with `nmcli connection show`.

## 5. Night mode

In `config.json`:

```json
"nightMode": { "start": "23:00", "end": "06:00" }
```

Between those times (the Pi's local time) the page shows the same board, dimmed and warmed, so it is not glaring in a dark room.
Remove the setting to turn it off. Two optional extras go in the same block:

```json
"nightMode": { "start": "23:00", "end": "06:00", "style": "dim", "brightness": 0.3 }
```

- `style`: `"dim"` (the default) keeps showing the board; `"black"` shows a plain black screen instead.
- `brightness`: how bright the dimmed board is, from 0.05 (very dark) to 1 (no dimming). Default 0.3.

For testing, open the page with `?night=1` (use the configured style), `?night=dim`, `?night=black` or `?night=0` (day) on the end of the address to force it.

A black page still leaves the monitor's backlight on. To put the screen to sleep for real, there is an optional script:

```sh
sudo apt install -y wlr-randr
scripts/display-power.sh off      # try it by hand first, then
scripts/display-power.sh on
```

It has been written but not yet tested on hardware. (If it says permission denied, run `chmod +x scripts/display-power.sh` once.) If it works, schedule it with `crontab -e`:

```
0 23 * * * /home/<user>/flight-display/scripts/display-power.sh off
0 6  * * * /home/<user>/flight-display/scripts/display-power.sh on
```

## 6. Nightly restart

A restart at 4 a.m. clears out any slow problems. Add this with `sudo crontab -e`:

```
0 4 * * * /sbin/reboot
```

A reboot turns the screen back on, so if you use the display-power script, add a line that puts it back to sleep
after the Pi has started again:

```
15 4 * * * /home/<user>/flight-display/scripts/display-power.sh off
```

## 7. Remote access (Raspberry Pi Connect)

SSH only works from the same network. Raspberry Pi Connect gives a remote terminal (and screen sharing) from a
browser at connect.raspberrypi.com, from anywhere:

```sh
rpi-connect on
rpi-connect signin     # prints a link; open it on any device and sign in with a Raspberry Pi ID
```

## The daily tally

The server counts each distinct aircraft once per day and keeps the count in `data/stats.json` (not committed to git),
so a restart doesn't reset it. It is shown on the quiet "Watching the sky" screen and in the footer.

It also tracks how long each aircraft has been continuously inside the circle (a plane missing for more than 15 minutes
counts as a new visit). Once a plane has been around for 15 minutes or more, the footer adds "in the area for 42 min".
Small planes doing practice laps can stay for hours; airliners cross in about 11 minutes, so they never show it.

Flights with no airline logo get a badge: private plane, private jet (matched by business-jet type codes), helicopter,
or military (the feed's own military flag, or a well-known US military callsign prefix such as RCH or SAM).

## 6. Turn off and restart from a phone

Add a PIN to `config.json` (any digits you like):

```
"powerPin": "1234"
```

Restart the service, then open `http://flightpi.local:8080/power` on any phone or computer on the same Wi-Fi. Type the PIN, choose Turn off or Restart, and confirm. Turn off waits for the Pi to shut down safely, so the power cord can be unplugged about 20 seconds later. Without `powerPin` the page is switched off. Five wrong PINs in a row lock it for a minute.

The service must run as a user that can use `sudo` without a password (the default `admin` user on Raspberry Pi OS can), or as root.
