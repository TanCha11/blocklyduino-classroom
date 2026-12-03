# BlocklyDuino Classroom compile server
# Builds a small Linux server with arduino-cli, the Arduino AVR boards
# (Uno, Nano, Mega...), and every library in libraries.txt.
FROM node:22-bookworm-slim

ARG ARDUINO_CLI_VERSION=1.6.0

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git \
 && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL "https://github.com/arduino/arduino-cli/releases/download/v${ARDUINO_CLI_VERSION}/arduino-cli_${ARDUINO_CLI_VERSION}_Linux_64bit.tar.gz" \
    | tar -xz -C /usr/local/bin arduino-cli \
 && arduino-cli version

# Where arduino-cli keeps boards, libraries and its cache of compiled cores.
ENV ARDUINO_DIRECTORIES_DATA=/opt/arduino/data \
    ARDUINO_DIRECTORIES_USER=/opt/arduino/user \
    ARDUINO_DIRECTORIES_DOWNLOADS=/opt/arduino/downloads \
    ARDUINO_BUILD_CACHE_PATH=/opt/arduino/cache \
    ARDUINO_LIBRARY_ENABLE_UNSAFE_INSTALL=true \
    ARDUINO_UPDATER_ENABLE_NOTIFICATION=false

RUN arduino-cli core update-index \
 && arduino-cli core install arduino:avr \
 && arduino-cli lib update-index

COPY libraries.txt install-libraries.sh /opt/build/
RUN sh /opt/build/install-libraries.sh /opt/build/libraries.txt \
 && rm -rf /opt/arduino/downloads

WORKDIR /app
COPY server.js ./
COPY test ./test

# Run as a normal (non-admin) user.
RUN chown -R node:node /opt/arduino /app
USER node

# Compile every test sketch. If a library is missing the build stops here,
# so problems show up now instead of in class. This also pre-builds the
# Arduino core so students' first compile is quick.
RUN node server.js --selftest

ENV PORT=8080
EXPOSE 8080
CMD ["node", "server.js"]
