#!/bin/bash
set -euo pipefail
udid="$1"
bundle=com.tokeiyo929.traveljournal
root="$(xcrun simctl get_app_container "$udid" "$bundle" data)/tmp"
# Test-only source files live outside the app bundle. The second launch reads the disk cache.
python3 - "$root/MediaFixtures" <<'PY'
from pathlib import Path
import shutil
import sys
from tools.build_content import ROOT, compile_journal, media_key

fixtures = Path(sys.argv[1])
fixtures.mkdir(parents=True, exist_ok=True)
for path in compile_journal()[1]:
    shutil.copyfile(ROOT / path, fixtures / media_key(path))
PY
mkdir -p screenshots
run_mode() {
  local mode="$1" argument="$2" name
  shift 2
  local directory="$root/$mode"
  xcrun simctl launch --terminate-running-process "$udid" "$bundle" "$argument"
  for ((n=0; n<160; n++)); do
    for name in "$@"; do
      if [[ -f "$directory/now-$name" && ! -f "$directory/ack-$name" ]]; then
        xcrun simctl io "$udid" screenshot "screenshots/$name.png"
        touch "$directory/ack-$name"
      fi
    done
    if [[ -f "$directory/done.txt" ]]; then
      cat "$directory/done.txt"
      grep -qx 'PASS' "$directory/done.txt"
      for name in "$@"; do test -s "screenshots/$name.png"; done
      return 0
    fi
    sleep 1
  done
  echo "Simulator timeout $mode" >&2
  return 1
}
run_mode check -autoTest
cat "$root/check/result.txt"
run_mode smoke -autoSmoke tracks track-days track-day library search reader gallery movie map journeys route
xcrun simctl terminate "$udid" "$bundle"
