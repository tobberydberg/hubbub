# Hubbub push relay

The push relay ("push proxy") lets a Nextcloud server wake the Hubbub phone apps. Apple and Google only
deliver pushes for an app when they are signed with that app's own developer credentials. Nextcloud's
own proxy (`push-notifications.nextcloud.com`) only holds Nextcloud's credentials, so Hubbub needs its own
relay. This folder has the relay service, its container image and a Helm chart.

> **Status:** the relay, image and chart are done and tested against a real Nextcloud 35 and against
> stand-ins for Apple and Google. The connections to the **real** APNs and FCM are written to Apple's and
> Google's documentation but **untested**, because the Apple Developer account and the Firebase project
> don't exist yet. Until then the relay runs with the built-in fake provider, which accepts pushes and
> only logs that they happened.

- [How it works](#how-it-works)
- [The data it handles](#the-data-it-handles)
- [Abuse and how the relay limits it](#abuse-and-how-the-relay-limits-it)
- [Build](#build)
- [Configure](#configure)
- [Apple and Google credentials](#apple-and-google-credentials)
- [Deploy with Helm](#deploy-with-helm)
- [Expose it with TLS](#expose-it-with-tls)
- [Monitor](#monitor)
- [Upgrade and operate](#upgrade-and-operate)
- [Point a Hubbub app at it](#point-a-hubbub-app-at-it)
- [Test](#test)
- [Sources](#sources)

The phone side (what the iPhone and Android apps must do) is in [CLIENT.md](CLIENT.md).

## How it works

```
                (1) register: pushTokenHash, devicePublicKey, proxyServer
   Phone  ───────────────────────────────────────────────────────────────▶  Nextcloud
     │    ◀─────── userPublicKey, deviceIdentifier, signature ───────────     server
     │                                                                          │
     │ (2) POST /devices: pushToken, deviceIdentifier,                          │ (3) POST /notifications
     │     deviceIdentifierSignature, userPublicKey                             │     notifications[]: deviceIdentifier,
     ▼                                                                          │     pushTokenHash, subject (encrypted
   Relay  ◀─────────────────────────────────────────────────────────────────────┘     to the phone), signature,
     │      answers {failed, unknown}: the server forgets "unknown" devices           priority, type
     │
     │ (4) APNs (HTTP/2, token auth) or FCM (HTTP v1): the encrypted subject and the signature
     ▼
   Phone: checks the signature with the user key, decrypts with its own private key, shows it
```

1. The app makes an RSA key pair per account and registers with the Nextcloud server
   (`POST /ocs/v2.php/apps/notifications/api/v2/push`). The server answers with the user's public key, a
   `deviceIdentifier` (`base64(sha512(json_encode([cloudId, authTokenId])))`) and its signature of it.
2. The app registers the push token at the relay with what the server answered. The relay checks the
   signature and stores the device.
3. For each notification the server encrypts a short JSON (≤ 200 bytes: app, subject line, object, ID)
   with the **device's** public key, signs the ciphertext with the **user's** private key, and posts it to
   the relay. It batches: one request per flush can carry many notifications for many devices.
4. The relay looks the device up, checks the signature against the user key it stored, and hands the
   encrypted subject and the signature to APNs or FCM. It never has the key to decrypt.

The relay answers `{"failed": n, "unknown": [deviceIdentifier, …]}`. The server deletes its registration
of every `unknown` device; the relay lists a device there only when it really doesn't know it or the push
service said the token is gone, never on a temporary error.

### The endpoints

| Request                                                                                                       | From                   | Answer                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /devices` (form or JSON: `pushToken`, `deviceIdentifier`, `deviceIdentifierSignature`, `userPublicKey`) | phone                  | `200 {"success":true}`; `400` with `message` (`INVALID_SIGNATURE`, `INVALID_PUSH_TOKEN`, `INVALID_USER_PUBLIC_KEY`, `PLATFORM_NOT_SUPPORTED`, `MISSING_FIELD`…); `429` |
| `DELETE /devices` (same fields without `pushToken`, in the body or the query string)                          | phone                  | `200`; `403` if the signature doesn't match or the device isn't known; `429`                                                                                           |
| `POST /notifications` (`notifications[0]=<json>&notifications[1]=…`, or JSON `{"notifications":[…]}`)         | Nextcloud              | `200 {"failed":n,"unknown":[…]}`; `403` if the server isn't allowed; `413`; `429`; `503` if the store is down                                                          |
| `GET /`                                                                                                       | anyone                 | `200 {"service":"hubbub-push-relay"}`                                                                                                                                  |
| `GET /healthz`, `/readyz`, `/metrics` on the admin port (9090)                                                | Kubernetes, Prometheus | liveness, readiness (checks the store), Prometheus metrics                                                                                                             |

All of it can sit under a path prefix (`BASE_PATH`, e.g. `/hubbub`).

### Push types

The server tells the relay what kind of push each notification is. The relay maps it like this:

| Server's `type` (`priority`)                        | Sent for                                                                                      | APNs                                                                                                                                                           | FCM                                               |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `alert` (`high` for Talk, 2FA; `normal` for others) | a new notification                                                                            | `apns-push-type: alert`, priority 10 or 5, `mutable-content: 1` with a placeholder text the app's Notification Service Extension replaces, expires after 1 day | data message, priority `high`/`normal`, TTL 1 day |
| `voip` (`high`)                                     | an incoming Talk call                                                                         | to the **PushKit** token, topic `<bundle id>.voip`, `apns-push-type: voip`, priority 10, expires after 30 s; without a PushKit token: an `alert`               | data message, priority `high`, TTL 30 s           |
| `background` (`normal`)                             | a notification was read or removed (`delete`, `delete-multiple` (up to 10 IDs), `delete-all`) | `apns-push-type: background`, `content-available: 1`, priority 5, expires after 1 hour                                                                         | data message, priority `normal`, TTL 1 hour       |

Every push carries exactly two custom fields: `subject` and `signature`, as the server made them.

### Device registrations need state

The server names a device only by `deviceIdentifier` and the SHA-512 of its push token, so the relay has
to remember the push token and the user key per device. It keeps one small record per device in
**Redis or Valkey** (the chart runs a Valkey next to the relay by default) or, for trials, in memory.
A record expires 90 days after the device last registered or got a push (`DEVICE_TTL_DAYS`); the apps
register again whenever they start.

A `deviceIdentifier` can be computed by anyone who knows a user's cloud ID and guesses the number of
their app password, so the relay keeps records per `deviceIdentifier` **and user key**. Somebody who
registers a known identifier with their own key adds a record next to the real one; it never matches the
server's signatures, so it can't take over or block the real device. At most 4 records are kept per
identifier, those that already received a verified push first.

### Push tokens

The server never sees the push token (only its hash), so the relay defines its format. Hubbub's apps send:

- iPhone: `apns:<production|sandbox>:<deviceTokenHex>[:<pushKitTokenHex>]`
- Android: `fcm:<registrationToken>`

`production`/`sandbox` is the APNs environment the app was built for (App Store and TestFlight builds:
production; Xcode development builds: sandbox). With `LEGACY_TOKENS=production` (or `sandbox`) the relay
also understands the untyped tokens of Nextcloud's own Talk apps (`<hex>`, `<hex> <hex>`, or a bare FCM
token), so their open-source builds can be pointed at it.

## The data it handles

What the relay **sees**:

| Data                                                                                                   | From          | Kept                                                                     |
| ------------------------------------------------------------------------------------------------------ | ------------- | ------------------------------------------------------------------------ |
| Push token (APNs device and PushKit tokens, or FCM token)                                              | phone         | in the store, until removed or expired                                   |
| User public key of the account (the server's identity-proof key)                                       | phone         | in the store                                                             |
| `deviceIdentifier`: a hash of the user's cloud ID (`user@server`) and the number of their app password | phone, server | in the store                                                             |
| Push token hash                                                                                        | server        | compared, not kept separately                                            |
| Encrypted subject and signature (256 bytes each)                                                       | server        | no: passed through, never logged                                         |
| Push type and priority, the time of each push                                                          | server        | only as metric counters                                                  |
| The IP address of the phone and of the Nextcloud server                                                | network       | not logged unless `LOG_CLIENT_IP=true`; held in memory for rate limiting |

What it **can't** see: the content of any notification (who wrote, what, in which conversation). It is
encrypted to a key that only the phone has. It also can't tell which Nextcloud server or user a device
belongs to: the cloud ID is hashed, though someone who already knows a cloud ID can test it against
the identifier. With the store and the server's request log together, an operator could link a device
to the server that pushes to it and see when it gets notifications (metadata, not content).

What it **sends to Apple or Google**: the push token, the app's topic, the push type and priority, an
expiry, the encrypted subject and signature, and (APNs alerts only) the fixed placeholder text. Apple and
Google don't learn which Nextcloud server sent it.

**Logs** are JSON lines on stdout with no tokens, keys, subjects, signatures or identifiers. A device
appears as `device: "62c389aba294"`, a one-way 12-character reference to its identifier, so the lines
about one device can be found together.

## Abuse and how the relay limits it

Anyone can send requests to a public relay. What they can and can't do:

- **Push to devices they don't have the keys for:** no. Every notification must be signed with the user
  key the device registered with; the relay drops anything else (`failed`, never forwarded).
- **Spam their own registered devices through the relay** (e.g. to use it as a free push service for
  someone else's copy of the app): only to tokens of apps signed with Hubbub's identity, and rate limited.
- **Register many devices or flood the relay:** rate limits per source address (registrations, and
  notifications counted per notification), per device identifier (registrations), per device (pushes),
  request size limits (2 MiB, 1000 notifications per request, 16 KiB for `/devices`) and the 30-second
  request timeout. Limits are per pod; put the ingress controller's own limits in front as well.
- **Take over or block someone's device:** see [device registrations](#device-registrations-need-state).
  An attacker who registers 4 fake records for a guessed identifier before the real device has received
  its first push could push the real one out; the per-identifier registration limit and the
  verified-first rule make this hard, and the next registration of the real device restores it.
- **Get Apple or Google to throttle or block Hubbub's credentials:** the per-device limit (120 a minute)
  keeps a single device from being hammered; the global volume is bounded by the source limits.

**Open or allow-listed.** By default the relay is **open**: any Nextcloud server can use it, which is
what an app in the App Store needs (users bring their own servers). To restrict it, list the servers
(`ALLOWED_SERVERS`: addresses, networks or host names, resolved every 5 minutes) or require a shared
key per server (`SUBSCRIPTION_KEYS_FILE`: the server sends it as `X-Nextcloud-Subscription-Key` when its
`notifications` app is configured with
`occ config:app:set notifications subscription_aware_server --value=https://push.example.com`; the key
is the server's `push_subscription_key`, shown with `occ config:app:get notifications push_subscription_key`).
Behind an ingress, set `TRUSTED_PROXIES` to the ingress controller's pod network, or every request
seems to come from the ingress controller.

**Nextcloud's fair-use limit applies here too:** a Nextcloud server with 1000 or more users who have
logged in and no Nextcloud Enterprise subscription sends **no** proxy pushes at all, to any proxy
(`OC\Notification\Manager::isFairUseOfFreePushService()`). Hubbub can't change that.

## Build

Node 24 LTS, TypeScript, no runtime dependencies (HTTP/2, crypto, the Redis protocol and metrics use
Node's standard library; the dev tooling is TypeScript, ESLint and Prettier).

```sh
cd push-relay
npm ci
npm test            # unit, integration, load; Redis tests too with REDIS_TEST_URL=redis://…/15
npm run build       # dist/
npm run dev         # runs src/main.ts directly with the defaults (fake APNs, memory store) on :8080
```

The container image is multi-stage: the build stage compiles TypeScript, the runtime is
`gcr.io/distroless/nodejs24-debian13:nonroot` (no shell, no package manager), runs as user 65532 and
needs no writable filesystem. Base images are pinned by digest.

```sh
docker build -t hubbub-push-relay:dev .
docker buildx build --platform linux/amd64,linux/arm64 -t hubbub-push-relay:dev .
scripts/image-test.sh hubbub-push-relay:dev     # runs it read-only with Valkey, black-box tests, SIGTERM
```

Publishing is the manual workflow `.github/workflows/push-relay-publish.yml` (image to
`ghcr.io/<owner>/hubbub-push-relay`, chart to `oci://ghcr.io/<owner>/charts`); it has not been run yet.

## Configure

Environment variables (the chart sets them from `values.yaml`). Secrets are read from files.

| Variable                                                                                  | Default                     |                                                                                 |
| ----------------------------------------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------- |
| `PORT` / `ADMIN_PORT` / `HOST`                                                            | `8080` / `9090` / `0.0.0.0` | API port; health and metrics port                                               |
| `BASE_PATH`                                                                               | (none)                      | Serve under a path prefix, e.g. `/hubbub`                                       |
| `LOG_LEVEL`                                                                               | `info`                      | `debug` adds one line per request and per fake push                             |
| `LOG_CLIENT_IP`                                                                           | `false`                     | Add the caller's address to request lines                                       |
| `STORE`                                                                                   | `memory`                    | `memory` or `redis`                                                             |
| `REDIS_URL`                                                                               |                             | `redis://host:6379/0`, `rediss://` for TLS                                      |
| `REDIS_PASSWORD_FILE` / `REDIS_CA_FILE`                                                   |                             | Password file; CA bundle for `rediss://`                                        |
| `REDIS_KEY_PREFIX`                                                                        | `hubbub-relay:`             |                                                                                 |
| `DEVICE_TTL_DAYS`                                                                         | `90`                        | Forget a device this long after its last registration or push                   |
| `MAX_RECORDS_PER_DEVICE`                                                                  | `4`                         | See [device registrations](#device-registrations-need-state)                    |
| `ALLOWED_SERVERS`                                                                         | (open)                      | Comma-separated addresses, CIDRs, host names                                    |
| `SUBSCRIPTION_KEYS_FILE`                                                                  |                             | One accepted `X-Nextcloud-Subscription-Key` per line                            |
| `TRUSTED_PROXIES`                                                                         |                             | CIDRs whose `X-Forwarded-For` is believed                                       |
| `LEGACY_TOKENS`                                                                           | `off`                       | `production`/`sandbox`: accept Talk-app token formats                           |
| `MAX_BODY_BYTES` / `MAX_NOTIFICATIONS_PER_REQUEST`                                        | `2097152` / `1000`          |                                                                                 |
| `REQUEST_TIMEOUT_MS`                                                                      | `30000`                     | Nextcloud waits 30 s for the relay                                              |
| `RATE_NOTIFICATIONS_PER_SOURCE_PER_MINUTE` / `_BURST`                                     | `6000` / `3000`             | Notifications per source address (0 = off)                                      |
| `RATE_REGISTRATIONS_PER_SOURCE_PER_MINUTE` / `_BURST`                                     | `60` / `30`                 | `/devices` requests per source address                                          |
| `RATE_PUSHES_PER_DEVICE_PER_MINUTE` / `_BURST`                                            | `120` / `60`                |                                                                                 |
| `RATE_REGISTRATIONS_PER_DEVICE_PER_MINUTE` / `_BURST`                                     | `10` / `10`                 | Per `deviceIdentifier`                                                          |
| `SEND_CONCURRENCY` / `PROVIDER_TIMEOUT_MS`                                                | `32` / `10000`              | Pushes in flight per request; timeout per push                                  |
| `SHUTDOWN_DELAY_SECONDS` / `SHUTDOWN_TIMEOUT_SECONDS`                                     | `5` / `20`                  | On SIGTERM: not ready at once, keep serving for the delay, then finish requests |
| `APNS_MODE`                                                                               | `fake`                      | `off`, `fake` or `live`                                                         |
| `APNS_KEY_FILE`, `APNS_KEY_ID`, `APNS_TEAM_ID`                                            |                             | The `.p8` key, its 10-character Key ID, the Team ID                             |
| `APNS_TOPIC`                                                                              |                             | The iPhone app's bundle ID (`io.github.tobberydberg.hubbub`)                    |
| `APNS_ENVIRONMENTS`                                                                       | `production`                | `production`, `sandbox` or both; devices for others are refused                 |
| `APNS_ALERT_BODY`                                                                         | `New notification`          | Shown only if the app's extension can't run                                     |
| `APNS_ALERT_EXPIRATION_SECONDS` / `_VOIP_` / `_BACKGROUND_`                               | `86400` / `30` / `3600`     |                                                                                 |
| `FCM_MODE`                                                                                | `off`                       | `off`, `fake` or `live`                                                         |
| `FCM_SERVICE_ACCOUNT_FILE`, `FCM_PROJECT_ID`                                              |                             | Service account key JSON; project (defaults to the key's)                       |
| `FCM_ALERT_TTL_SECONDS` / `_VOIP_` / `_BACKGROUND_`                                       | `86400` / `30` / `3600`     |                                                                                 |
| `APNS_PRODUCTION_URL`, `APNS_SANDBOX_URL`, `FCM_API_URL`, `FCM_TOKEN_URL`, `APNS_CA_FILE` | Apple's and Google's        | For tests against the mocks only                                                |

The fake provider answers a token starting with `deadbeef` (APNs) or `fcm-dead` (FCM) as gone, to try
the `unknown` path end to end.

## Apple and Google credentials

### APNs (to do once the Apple Developer account exists)

1. In [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list),
   open the App ID `io.github.tobberydberg.hubbub` and enable **Push Notifications**. VoIP pushes need no
   separate certificate with token authentication.
2. Under **Keys**, create a key with **Apple Push Notifications service (APNs)** enabled, for
   _Sandbox & Production_. Download `AuthKey_<KEYID>.p8` — it can be downloaded only once. Note the
   **Key ID** (10 characters) and your **Team ID** (top right of the account page).
3. Put the key in the cluster as a Secret, without it passing through your values file:
   ```sh
   kubectl -n push create secret generic apns-key --from-file=AuthKey.p8=AuthKey_ABC123DEFG.p8
   ```
   or with External Secrets / Sealed Secrets producing a Secret with the key `AuthKey.p8`.
4. Set `apns.mode=live`, `apns.keyId`, `apns.teamId`, `apns.existingSecret=apns-key`, and
   `apns.environments` (`[production]`; add `sandbox` while testing development builds from Xcode).

One key serves all the team's apps and never expires; Apple allows two keys per team. To rotate, create
the second key, switch the Secret and `keyId`, roll the relay, then revoke the old key.

### FCM (for the Android app)

1. Create a Firebase project and add the Android app (its package name). The app gets
   `google-services.json`.
2. In the Google Cloud console of that project, create a service account with the role
   **Firebase Cloud Messaging API Admin** (or _Firebase Admin SDK Administrator Service Agent_) and
   create a JSON key for it. Make sure the _Firebase Cloud Messaging API (V1)_ is enabled.
3. `kubectl -n push create secret generic fcm-service-account --from-file=service-account.json=key.json`
4. Set `fcm.mode=live`, `fcm.existingSecret=fcm-service-account`.

## Deploy with Helm

The chart is in [`chart/`](chart/); [`chart/README.md`](chart/README.md) lists every value. It runs on
any conformant cluster (1.27+), meets the _restricted_ Pod Security Standard, and brings: a Deployment
(2 replicas, spread over nodes and zones, rolling updates without downtime), Services, an optional
Ingress or Gateway API HTTPRoute, HPA, PodDisruptionBudget, NetworkPolicies, a small Valkey
StatefulSet with a persistent volume, and an optional ServiceMonitor.

A first install, before the Apple account exists (fake APNs, nothing leaves the cluster):

```sh
helm install push oci://ghcr.io/tobberydberg/charts/hubbub-push-relay -n push --create-namespace
```

Production, with secrets created separately and the relay exposed at `https://push.example.com`:

```yaml
# values-production.yaml
image:
  digest: sha256:… # pin the image you tested
apns:
  mode: live
  keyId: ABC123DEFG
  teamId: TEAM123456
  existingSecret: apns-key
ingress:
  enabled: true
  className: nginx
  annotations:
    cert-manager.io/cluster-issuer: letsencrypt
  hosts:
    - host: push.example.com
      paths: [{ path: /, pathType: Prefix }]
  tls:
    - secretName: push-relay-tls
      hosts: [push.example.com]
relay:
  trustedProxies: [10.0.0.0/8] # the ingress controller pods' network
networkPolicy:
  ingressFrom:
    - namespaceSelector:
        matchLabels:
          kubernetes.io/metadata.name: ingress-nginx
serviceMonitor:
  enabled: true
```

```sh
helm upgrade --install push oci://ghcr.io/tobberydberg/charts/hubbub-push-relay -n push -f values-production.yaml
```

With an external Redis instead of the bundled Valkey: `store.type=redis`, `store.redis.url`,
`store.redis.existingSecret`, and an egress rule in `networkPolicy.extraEgress`.

**NetworkPolicy and egress.** The relay may reach DNS, the chart's Valkey, and TCP 443/2197 to the
networks in `networkPolicy.pushServices`. A NetworkPolicy can't name hosts, so the default is "the
internet without private ranges"; Apple documents APNs as `17.0.0.0/8`, Google publishes no fixed range
for FCM. A CNI with DNS-aware policies (e.g. Cilium `toFQDNs`) can narrow this to `api.push.apple.com`,
`api.sandbox.push.apple.com`, `fcm.googleapis.com` and `oauth2.googleapis.com`.

## Expose it with TLS

Nextcloud only accepts `https://` proxy URLs (plain `http://` only for `localhost`, `*.local` and
`*.internal`), so the relay must be reachable over HTTPS under a public name. The relay itself speaks
plain HTTP/1.1 and leaves TLS to the ingress controller or gateway:

- **Ingress** with cert-manager, as in the example above.
- **Gateway API:** `httpRoute.enabled=true`, `httpRoute.parentRefs` pointing at your HTTPS listener,
  `httpRoute.hostnames: [push.example.com]`.

Only the API port is exposed; health and metrics stay on the admin port inside the cluster. With
`relay.basePath=/hubbub`, the relay answers under `https://push.example.com/hubbub/…` (use a matching
ingress path).

## Monitor

Prometheus metrics on `:9090/metrics` (ServiceMonitor with `serviceMonitor.enabled=true`):

| Metric                                                                                                    | Labels                                                                                                                                                                           |                                                       |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `push_relay_notifications_total`                                                                          | `outcome`: `sent`, `unknown`, `unregistered`, `bad_signature`, `token_mismatch`, `rate_limited`, `provider_rejected`, `provider_unavailable`, `invalid_*`, `server_not_allowed`… | what happened to each notification                    |
| `push_relay_pushes_total`                                                                                 | `provider`, `type`, `result` (`ok`, `unregistered`, `rejected`, `rate-limited`, `unavailable`)                                                                                   | pushes handed to APNs/FCM                             |
| `push_relay_provider_request_duration_seconds`                                                            | `provider`, `type`                                                                                                                                                               |                                                       |
| `push_relay_device_registrations_total`                                                                   | `result`                                                                                                                                                                         | `created`, `updated`, `deleted`, `invalid_signature`… |
| `push_relay_rate_limited_total`                                                                           | `scope`                                                                                                                                                                          |                                                       |
| `push_relay_store_errors_total`                                                                           | `operation`                                                                                                                                                                      |                                                       |
| `push_relay_http_requests_total`, `push_relay_http_request_duration_seconds`, `push_relay_http_in_flight` | `route`, `method`, `status`                                                                                                                                                      |                                                       |
| `push_relay_uptime_seconds`, `push_relay_resident_memory_bytes`                                           |                                                                                                                                                                                  |                                                       |

Worth alerting on: `push_relay_pushes_total{result="rejected"}` rising (wrong key, topic or expired
credentials: every push fails), `result="unavailable"` for more than a few minutes, any
`push_relay_store_errors_total`, readiness failing.

## Upgrade and operate

- **Upgrades** roll one pod at a time (`maxUnavailable: 0`). On SIGTERM a pod stops being ready, keeps
  serving for 5 s while the endpoints update, finishes its requests and exits within 25 s.
- **Configuration changes** roll the pods (the ConfigMap's checksum is on the pod template). A changed
  Secret (e.g. a new APNs key) needs `kubectl rollout restart deployment/<name>`.
- **Scaling:** the relay is stateless apart from the store; replicas or the HPA can scale freely. Rate
  limits are per pod.
- **Valkey** keeps its data in an append-only file on its volume. Losing it is not a disaster: devices
  register again when the apps next start (until then they get no pushes). Back up the volume if that
  matters. The generated password is kept on upgrades (the Secret has `helm.sh/resource-policy: keep`).
- **Test pushes** from a Nextcloud server: `occ notification:test-push --talk <user>` (or `--files`).

## Point a Hubbub app at it

- The app is built with the relay's public URL as its `proxyServer`, e.g. `https://push.example.com/`
  (a URL without a path must end with `/`; Nextcloud allows at most 256 characters). The URL is not
  configurable by users: the relay only delivers to the app whose credentials it holds.
- The iPhone app's **bundle ID** must be the relay's `APNS_TOPIC`, and the app must be signed by the
  same team as the APNs key. Calls need the PushKit token and the VoIP push entitlement.
- **Development builds** (run from Xcode) get sandbox tokens: register them as `apns:sandbox:…` and
  enable `sandbox` in `APNS_ENVIRONMENTS` on the relay that serves them (or run a second, test relay).
- The steps the apps must implement are in [CLIENT.md](CLIENT.md).

## Test

| What                                                                                                                                                                                                             | How                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Unit tests: contract parsing, signatures, push tokens, providers against mock APNs (HTTP/2) and FCM (OAuth + v1 API), stores, rate limits, allow-lists, HTTP errors                                              | `npm test`                                                                                |
| The Redis store against a real Redis/Valkey                                                                                                                                                                      | `REDIS_TEST_URL=redis://:pass@127.0.0.1:6379/15 npm test`                                 |
| Integration: replays what a real Nextcloud 35 sent (recorded in `test/fixtures/nextcloud-35-recording.json`) through the relay and the real APNs code to the mock, and decrypts what arrives with the device key | `test/recorded-flow.test.ts` (part of `npm test`)                                         |
| Load sanity: 5,000 pushes for 250 devices in batches of 100, 4 servers at once                                                                                                                                   | `test/load.test.ts`; bigger with `LOAD_DEVICES`, `LOAD_ROUNDS`                            |
| The container image, read-only, with Valkey                                                                                                                                                                      | `scripts/image-test.sh`                                                                   |
| The chart: lint, render with each `chart/ci/*-values.yaml`, kubeconform, refused combinations                                                                                                                    | `scripts/chart-check.sh` (Helm and kubeconform run in containers)                         |
| The chart in a throwaway k3s cluster in Docker: install, black-box tests through the Service, NetworkPolicy, upgrade                                                                                             | `scripts/k3s-e2e.sh` (never uses your kubeconfig)                                         |
| A relay against stand-ins for Apple and Google                                                                                                                                                                   | `node test/mocks/run-mocks.ts <dir>` writes a key, a service account and the env settings |

## Sources

The contract was read from the code of Nextcloud's `notifications` app 8.0.1 (Nextcloud 35.0.3:
`lib/Controller/PushController.php`, `lib/Push.php`, and the HTTP client in `lib/private/Http/Client`),
its [push documentation](https://github.com/nextcloud/notifications/blob/master/docs/push-v2.md), its
changes since (OAEP-only encryption, no `link` in proxy pushes), and the open-source clients
[Nextcloud Talk for iOS](https://github.com/nextcloud/talk-ios) and
[for Android](https://github.com/nextcloud/talk-android); then checked against a running Nextcloud 35
with Talk 25 (registration, test pushes, chat, calls, single and multiple deletes, and the server
forgetting a device the relay called unknown). Nextcloud's own proxy is not open source; nothing here
depends on it. APNs: Apple's _Sending notification requests to APNs_, _Establishing a token-based
connection to APNs_ and _Handling notification responses from APNs_. FCM: _Migrate from legacy FCM
APIs to HTTP v1_ and the v1 `ErrorCode` reference.
