# hubbub-push-relay Helm chart

Runs the [Hubbub push relay](../README.md): the service that hands Nextcloud's encrypted push
notifications to Apple (APNs) and Google (FCM) for the Hubbub phone apps.

```sh
helm install push oci://ghcr.io/tobberydberg/charts/hubbub-push-relay -n push --create-namespace
# or from this folder:
helm install push . -n push --create-namespace
```

The defaults run on any conformant Kubernetes 1.27+ with a default storage class: two relay pods with
the **fake** push provider (nothing reaches Apple or Google), a single Valkey pod with a 1 GiB volume,
NetworkPolicies, a PodDisruptionBudget, and no Ingress. Pods meet the _restricted_ Pod Security
Standard. Read the notes printed after installing, and the operator guide in [../README.md](../README.md).

**Check before installing:** `networkPolicy.ingressFrom` lets in the namespace `ingress-nginx` by
default. If your ingress controller or gateway runs elsewhere, change it, or requests through the
ingress will time out.

## Secrets

The APNs key and the FCM service account are best created outside the chart (kubectl, External Secrets,
Sealed Secrets, a vault operator) and named with `apns.existingSecret` / `fcm.existingSecret`. The
chart can also make them from `apns.key` / `fcm.serviceAccountJson`, which puts the key in your values
file. The Valkey password is generated and kept across upgrades unless `valkey.auth.existingSecret` is
set. Changing a Secret does not restart the pods: `kubectl rollout restart deployment/<release>-hubbub-push-relay`.

## Values

| Key                                                    | Default                                                           | Description                                                                           |
| ------------------------------------------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `image.repository`                                     | `ghcr.io/tobberydberg/hubbub-push-relay`                          |                                                                                       |
| `image.tag`                                            | chart `appVersion`                                                |                                                                                       |
| `image.digest`                                         | `""`                                                              | `sha256:…`; when set, the image is pulled by digest                                   |
| `image.pullPolicy`                                     | `IfNotPresent`                                                    |                                                                                       |
| `imagePullSecrets`                                     | `[]`                                                              |                                                                                       |
| `nameOverride`, `fullnameOverride`                     | `""`                                                              |                                                                                       |
| `replicaCount`                                         | `2`                                                               | Ignored when autoscaling is on                                                        |
| `relay.basePath`                                       | `""`                                                              | Serve under a path prefix, e.g. `/hubbub`                                             |
| `relay.logLevel`                                       | `info`                                                            | `debug`, `info`, `warn`, `error`                                                      |
| `relay.logClientIp`                                    | `false`                                                           | Log callers' addresses                                                                |
| `relay.allowedServers`                                 | `[]`                                                              | Nextcloud servers allowed to send (addresses, CIDRs, host names). Empty = open relay  |
| `relay.trustedProxies`                                 | `[]`                                                              | CIDRs of the ingress controller pods, whose `X-Forwarded-For` is believed             |
| `relay.legacyTokens`                                   | `"off"`                                                           | `production`/`sandbox`: also accept the Talk apps' push-token format                  |
| `relay.maxBodyBytes`                                   | `2097152`                                                         | Largest `/notifications` request                                                      |
| `relay.maxNotificationsPerRequest`                     | `1000`                                                            |                                                                                       |
| `relay.deviceTtlDays`                                  | `90`                                                              | Forget a device this long after its last registration or push                         |
| `relay.rateLimits.notificationsPerSource`              | `{perMinute: 6000, burst: 3000}`                                  | Notifications per source address (perMinute 0 = off)                                  |
| `relay.rateLimits.registrationsPerSource`              | `{perMinute: 60, burst: 30}`                                      | `/devices` requests per source address                                                |
| `relay.rateLimits.pushesPerDevice`                     | `{perMinute: 120, burst: 60}`                                     |                                                                                       |
| `relay.rateLimits.registrationsPerDevice`              | `{perMinute: 10, burst: 10}`                                      | Per device identifier                                                                 |
| `relay.subscriptionKeys.existingSecret`                | `""`                                                              | Secret with accepted `X-Nextcloud-Subscription-Key` values, one per line              |
| `relay.subscriptionKeys.secretKey`                     | `keys`                                                            |                                                                                       |
| `relay.extraEnv`                                       | `[]`                                                              | Extra environment variables (see the operator guide)                                  |
| `apns.mode`                                            | `fake`                                                            | `off`, `fake`, `live`                                                                 |
| `apns.keyId`, `apns.teamId`                            | `""`                                                              | 10-character Key ID and Team ID (required for `live`)                                 |
| `apns.topic`                                           | `io.github.tobberydberg.hubbub`                                   | The iPhone app's bundle ID                                                            |
| `apns.environments`                                    | `[production]`                                                    | `production`, `sandbox`                                                               |
| `apns.alertBody`                                       | `New notification`                                                | Placeholder the app's extension replaces                                              |
| `apns.existingSecret`                                  | `""`                                                              | Secret with the `.p8` key                                                             |
| `apns.secretKey`                                       | `AuthKey.p8`                                                      | Key inside that Secret                                                                |
| `apns.key`                                             | `""`                                                              | The `.p8` key itself (the chart makes the Secret)                                     |
| `fcm.mode`                                             | `"off"`                                                           | `off`, `fake`, `live`                                                                 |
| `fcm.projectId`                                        | `""`                                                              | Defaults to the service account's project                                             |
| `fcm.existingSecret`                                   | `""`                                                              | Secret with the service account key JSON                                              |
| `fcm.secretKey`                                        | `service-account.json`                                            |                                                                                       |
| `fcm.serviceAccountJson`                               | `""`                                                              | The key itself (the chart makes the Secret)                                           |
| `store.type`                                           | `valkey`                                                          | `valkey` (in-cluster, this chart), `redis` (external), `memory` (one replica, trials) |
| `store.redis.url`                                      | `""`                                                              | `redis://host:6379/0` or `rediss://…` for `store.type=redis`                          |
| `store.redis.existingSecret`                           | `""`                                                              | Secret with the Redis password                                                        |
| `store.redis.passwordKey`                              | `password`                                                        |                                                                                       |
| `store.redis.keyPrefix`                                | `hubbub-relay:`                                                   |                                                                                       |
| `valkey.image.*`                                       | `docker.io/valkey/valkey:9.2.1-alpine@sha256:89a9…`               |                                                                                       |
| `valkey.auth.existingSecret`                           | `""`                                                              | Otherwise a password is generated and kept                                            |
| `valkey.auth.passwordKey`                              | `password`                                                        |                                                                                       |
| `valkey.persistence.enabled`                           | `true`                                                            | Off = `emptyDir` (registrations lost when the pod moves)                              |
| `valkey.persistence.size`                              | `1Gi`                                                             | About 1 KB per device                                                                 |
| `valkey.persistence.storageClass`                      | `""`                                                              | Cluster default                                                                       |
| `valkey.persistence.accessModes`                       | `[ReadWriteOnce]`                                                 |                                                                                       |
| `valkey.resources`                                     | `requests 25m/32Mi, limit 128Mi`                                  |                                                                                       |
| `valkey.maxmemory`                                     | `96mb`                                                            | Valkey refuses writes beyond this rather than drop devices                            |
| `valkey.nodeSelector`, `.tolerations`, `.affinity`     |                                                                   |                                                                                       |
| `service.type`                                         | `ClusterIP`                                                       |                                                                                       |
| `service.port`                                         | `80`                                                              |                                                                                       |
| `service.annotations`                                  | `{}`                                                              |                                                                                       |
| `adminPort`                                            | `9090`                                                            | Health, readiness and metrics; its own `-admin` Service, never in the Ingress         |
| `ingress.enabled`                                      | `false`                                                           |                                                                                       |
| `ingress.className`, `.annotations`, `.hosts`, `.tls`  |                                                                   | As usual; paths default to `/` (Prefix)                                               |
| `httpRoute.enabled`                                    | `false`                                                           | Gateway API `HTTPRoute`                                                               |
| `httpRoute.parentRefs`                                 | `[]`                                                              | Required when enabled                                                                 |
| `httpRoute.hostnames`                                  | `[]`                                                              |                                                                                       |
| `httpRoute.pathPrefix`                                 | `/`                                                               | Prefixed with `relay.basePath`                                                        |
| `autoscaling.enabled`                                  | `false`                                                           | HPA on CPU                                                                            |
| `autoscaling.minReplicas` / `maxReplicas`              | `2` / `6`                                                         |                                                                                       |
| `autoscaling.targetCPUUtilizationPercentage`           | `70`                                                              |                                                                                       |
| `podDisruptionBudget.enabled`                          | `true`                                                            | Only rendered with more than one replica                                              |
| `podDisruptionBudget.maxUnavailable`                   | `1`                                                               |                                                                                       |
| `networkPolicy.enabled`                                | `true`                                                            | Policies for the relay and for Valkey                                                 |
| `networkPolicy.ingressFrom`                            | namespace `ingress-nginx`                                         | Who may reach the API port (empty list = anyone)                                      |
| `networkPolicy.metricsFrom`                            | namespace `monitoring`                                            | Who may reach the admin port (empty list = anyone)                                    |
| `networkPolicy.dns`                                    | `kube-system` / `k8s-app: kube-dns`                               | Where DNS runs                                                                        |
| `networkPolicy.dnsPorts`                               | `[53, 8053]`                                                      | Ports the DNS pods listen on (Gardener's CoreDNS: 8053)                               |
| `networkPolicy.pushServices`                           | `0.0.0.0/0` without private ranges                                | Networks for APNs/FCM (TCP 443, 2197); APNs alone: `17.0.0.0/8`                       |
| `networkPolicy.extraEgress`                            | `[]`                                                              | E.g. an external Redis                                                                |
| `serviceMonitor.enabled`                               | `false`                                                           | Needs the Prometheus Operator CRDs                                                    |
| `serviceMonitor.interval` / `scrapeTimeout` / `labels` | `30s` / `10s` / `{}`                                              |                                                                                       |
| `serviceAccount.create` / `name` / `annotations`       | `true` / `""` / `{}`                                              |                                                                                       |
| `serviceAccount.automountServiceAccountToken`          | `false`                                                           | The relay doesn't use the Kubernetes API                                              |
| `podAnnotations`, `podLabels`                          | `{}`                                                              |                                                                                       |
| `podSecurityContext`                                   | non-root 65532, `RuntimeDefault` seccomp                          |                                                                                       |
| `securityContext`                                      | read-only root, no privilege escalation, all capabilities dropped |                                                                                       |
| `resources`                                            | `requests 50m/64Mi, limit 256Mi`                                  |                                                                                       |
| `terminationGracePeriodSeconds`                        | `35`                                                              | Longer than the relay's shutdown delay + timeout                                      |
| `livenessProbe` / `readinessProbe` / `startupProbe`    | `/healthz` / `/readyz` / `/healthz` on `admin`                    |                                                                                       |
| `topologySpreadConstraints`                            | spread over hostname and zone, `ScheduleAnyway`                   | The chart adds the label selector                                                     |
| `nodeSelector`, `tolerations`, `affinity`              |                                                                   |                                                                                       |

## Checks

`../scripts/chart-check.sh` lints the chart, renders it with every `ci/*-values.yaml`, validates the
result with kubeconform (including the ServiceMonitor and HTTPRoute CRDs) and checks that invalid
combinations are refused. `../scripts/k3s-e2e.sh` installs it into a throwaway k3s cluster in Docker
and tests it end to end.
