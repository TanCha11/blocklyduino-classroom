#!/bin/sh
# Installs every library listed in libraries.txt. Used during the Docker build.
# Stops the build with a clear message if a library name is wrong.
set -u
LIST="${1:-libraries.txt}"
failed=""

while IFS= read -r line || [ -n "$line" ]; do
  line=$(printf '%s' "$line" | sed 's/\r$//; s/^[[:space:]]*//; s/[[:space:]]*$//')
  case "$line" in
    ""|\#*) continue ;;
    "git "*)
      url=${line#git }
      echo ">>> Installing from git: $url"
      arduino-cli lib install --git-url "$url" || failed="$failed\n  $line"
      ;;
    *)
      echo ">>> Installing: $line"
      arduino-cli lib install "$line" || failed="$failed\n  $line"
      ;;
  esac
done < "$LIST"

if [ -n "$failed" ]; then
  printf "\n*** These libraries could not be installed (check the exact name in the Arduino Library Manager):$failed\n\n"
  exit 1
fi
echo ">>> All libraries installed."
arduino-cli lib list
