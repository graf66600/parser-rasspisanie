#!/bin/bash
# ==============================================================================
# Скрипт запуска интерактивного стола в режиме Kiosk на Astra Linux
# Разрешение экрана: 1920x1080 (43" FullHD)
# ==============================================================================

set -u

trap 'exit 0' INT TERM

# Задержка 3 секунды для инициализации графической подсистемы Fly / X11
sleep 3

# Отключение гашения экрана и режима сна (DPMS)
xset s off 2>/dev/null || true
xset -dpms 2>/dev/null || true
xset s noblank 2>/dev/null || true

# Скрыть курсор мыши при отсутствии движения (если установлен unclutter)
if command -v unclutter >/dev/null 2>&1; then
  unclutter -idle 2 -root &
fi

# URL приложения (локальный или удалённый URL GitHub Pages)
APP_URL="${1:-https://graf66600.github.io/parser-rasspisanie/?kiosk=1}"
PROFILE_DIR="${HOME}/.config/schedule-kiosk-profile"
mkdir -p "${PROFILE_DIR}/Default"

# Определение установленного браузера (Chromium / Chromium-gost / Яндекс.Браузер)
BROWSER_BIN=""
for b in chromium-gost chromium yandex-browser-stable google-chrome; do
  if command -v "$b" >/dev/null 2>&1; then
    BROWSER_BIN="$b"
    break
  fi
done

if [ -z "$BROWSER_BIN" ]; then
  echo "Браузер Chromium не найден! Установите chromium-gost или chromium." >&2
  exit 1
fi

# Watchdog-цикл для круглосуточной работы 24/7 с сохранением офлайн-кэша SW
while true; do
  PREFS_FILE="${PROFILE_DIR}/Default/Preferences"
  if [ -f "$PREFS_FILE" ]; then
    sed -i 's/"exited_cleanly":false/"exited_cleanly":true/g; s/"exit_type":"Crashed"/"exit_type":"Normal"/g' "$PREFS_FILE" 2>/dev/null || true
  fi

  "$BROWSER_BIN" \
    --kiosk \
    --user-data-dir="$PROFILE_DIR" \
    --no-first-run \
    --noerrdialogs \
    --disable-infobars \
    --disable-session-crashed-bubble \
    --disable-translate \
    --disable-features=TranslateUI \
    --check-for-update-interval=31536000 \
    --touch-events=enabled \
    --disable-pinch \
    --overscroll-history-navigation=0 \
    "$APP_URL"

  sleep 2
done
