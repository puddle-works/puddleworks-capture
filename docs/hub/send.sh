#!/usr/bin/env bash
# Reservoir sender: sends this machine's changed requests to the hub's request
# cache (ADR-0034, ADR-0040). Run it every few minutes from the operating
# system's scheduler (launchd on a Mac, cron or a systemd timer on Linux), in
# the swamp repository that holds this machine's Capture.
#
# It reads list_requests scope=shared (every request but drafts, with each
# one's people) as a builder in this Capture's people list, then runs the hub's
# @puddleworks/capture-hub-receive workflow remotely, signed in with this
# machine's own server token. The machine opens no port. The first send, and
# one a day after that, sends every shared request with full=true, so the hub
# marks any that left the list as gone; the others send what changed since the
# last successful send, with a few minutes' overlap.
#
# Settings, as environment variables:
#   CAPTURE_HUB         the hub's address, such as wss://hub.example (required)
#   CAPTURE_HUB_TOKEN   file holding this machine's server token (required)
#   CAPTURE_MACHINE     this machine's hub login without user:, such as mac-desk (required)
#   CAPTURE_AS          a builder's email in this Capture's people list (required)
#   CAPTURE_BEHAVIOR    the requests behavior's name (default: capture)
#   CAPTURE_STATE       folder for the checkpoint (default: .capture-hub in the repository)
#   CAPTURE_FULL_HOURS  hours between full sends (default: 24)
#   CAPTURE_OVERLAP     seconds of overlap before the checkpoint (default: 300)
#   SWAMP               the swamp program (default: swamp)
#
# It prints one line saying what it sent, and exits non-zero when it sent
# nothing it should have: the checkpoint only moves after the hub accepts a
# send. The server token never appears in output.
set -euo pipefail

: "${CAPTURE_HUB:?Set CAPTURE_HUB to the address of the hub}"
: "${CAPTURE_HUB_TOKEN:?Set CAPTURE_HUB_TOKEN to the file holding the server token of this machine}"
: "${CAPTURE_MACHINE:?Set CAPTURE_MACHINE to the hub login of this machine without user:}"
: "${CAPTURE_AS:?Set CAPTURE_AS to the email of a builder in the people list of this Capture}"
behavior=${CAPTURE_BEHAVIOR:-capture}
state=${CAPTURE_STATE:-.capture-hub}
full_hours=${CAPTURE_FULL_HOURS:-24}
overlap=${CAPTURE_OVERLAP:-300}
swamp=${SWAMP:-swamp}

mkdir -p "$state"
checkpoint_file=$state/checkpoint
full_file=$state/last-full
now=$(date -u +%s)
# The cutoff for the next send: taken before reading, less the overlap.
cutoff=$(date -u -d "@$((now - overlap))" +%Y-%m-%dT%H:%M:%SZ 2>/dev/null ||
  date -u -r "$((now - overlap))" +%Y-%m-%dT%H:%M:%SZ)

full=false
since=""
last_full=$(cat "$full_file" 2>/dev/null || echo 0)
if [[ ! -s $checkpoint_file ]] || ((now - last_full >= full_hours * 3600)); then
  full=true
else
  since=$(cat "$checkpoint_file")
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/capture-hub-send.XXXXXX")
trap 'rm -rf "$work"' EXIT

args=(--input "as=$CAPTURE_AS" --input scope=shared --input max=1000)
[[ -n $since ]] && args+=(--input "changedSince=$since")
"$swamp" behavior run "$behavior" list_requests "${args[@]}" --json \
  --no-telemetry >"$work/read.out" 2>"$work/read.err" || {
  echo "capture-hub send: reading the request list failed: $(tail -1 "$work/read.err")" >&2
  exit 1
}
# The JSON follows any log lines swamp prints first.
sed -n '/^{/,$p' "$work/read.out" |
  jq -e '[.. | objects | select(.format? == "puddleworks.dev/capture-request-list/v1")][0]' \
    >"$work/list.json" || {
  echo "capture-hub send: list_requests wrote no capture-request-list/v1" >&2
  exit 1
}
if [[ $(jq -r .truncated "$work/list.json") == true ]]; then
  echo "capture-hub send: more than 1000 shared requests changed; not sent, checkpoint kept" >&2
  exit 1
fi
count=$(jq '.items | length' "$work/list.json")
if [[ $full == false && $count == 0 ]]; then
  echo "capture-hub send: nothing changed since $since"
  echo "$cutoff" >"$checkpoint_file"
  exit 0
fi

jq -n --arg machine "$CAPTURE_MACHINE" --argjson full "$full" \
  --slurpfile list "$work/list.json" \
  '{machine: $machine, list: $list[0], full: $full}' >"$work/inputs.json"
"$swamp" workflow run @puddleworks/capture-hub-receive --stdin \
  --server "$CAPTURE_HUB" --token-file "$CAPTURE_HUB_TOKEN" --json \
  --no-telemetry <"$work/inputs.json" >"$work/send.out" 2>"$work/send.err" || {
  why=$(sed -n '/^{/,$p' "$work/send.out" |
    jq -r '[.. | objects | select(has("error")) | .error | strings] | unique | join("; ")' \
      2>/dev/null) || why=""
  [[ -n $why ]] || why=$(tail -1 "$work/send.err")
  echo "capture-hub send: the hub refused the send or was not reached: $why" >&2
  exit 1
}
status=$(sed -n '/^{/,$p' "$work/send.out" | jq -r '.status // empty')
if [[ $status != succeeded ]]; then
  echo "capture-hub send: the hub's run ended $status; checkpoint kept" >&2
  exit 1
fi
echo "$cutoff" >"$checkpoint_file"
[[ $full == true ]] && echo "$now" >"$full_file"
echo "capture-hub send: sent $count request(s) as $CAPTURE_MACHINE (full=$full)"
