# Network layer test

    node test/net.test.mjs

Needs Node 22 or newer (built in WebSocket) and an internet connection, nothing to install.
It talks to the real public brokers for about a minute and ends with `ALL PASSED` or a
list of `FAIL` lines. Run it on the day of the party, from the party's wifi if possible.

Options:

- `--only=hivemq`, `--only=shiftr`, `--only=emqx`: use a single broker, to see which one is having a bad day.
- `--phones=30`: bigger crowd.

A deprecation warning about `Buffer()` comes from the vendored MQTT.js under Node and is harmless.

The broker list is at the top of `js/net.js`. If one is gone for good, replace its line.
`wss://demo.tbmq.io:443/mqtt` with `username: 'demo'` worked on 21 December 2026 and is a ready spare.
