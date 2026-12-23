#!/bin/sh
# Turns the monitor's signal off or on, so the screen really sleeps overnight instead of showing black.
# Usage:  display-power.sh off     or     display-power.sh on
#
# Needs:  sudo apt install -y wlr-randr
# Status: written but NOT yet tested on the Pi. Run it by hand over SSH first (see docs/SETUP.md).
#
# It runs from cron, which has no desktop session, so it points wlr-randr at the desktop's socket itself.
export XDG_RUNTIME_DIR="/run/user/$(id -u)"
export WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-0}"

OUT="$(wlr-randr | awk '/^[A-Za-z]/ { print $1; exit }')"   # first screen listed, e.g. HDMI-A-1
[ -n "$OUT" ] || { echo "no display found" >&2; exit 1; }

case "$1" in
  off) wlr-randr --output "$OUT" --off ;;
  on)  wlr-randr --output "$OUT" --on ;;
  *)   echo "usage: $0 on|off" >&2; exit 2 ;;
esac
