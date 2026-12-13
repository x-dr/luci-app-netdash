'use strict';

// M0 collector skeleton: keeps procd lifecycle valid until M1 telemetry loop is implemented.
let running = true;
signal('SIGTERM', () => { running = false; });
signal('SIGINT', () => { running = false; });

while (running) {
	sleep(1000);
}
