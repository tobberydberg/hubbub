#!/bin/sh
# Installs the chart into a throwaway k3s cluster that runs inside one Docker container, runs the
# black-box tests from a pod in an allowed namespace, checks that a pod in another namespace can't reach
# the relay or Valkey (NetworkPolicy), upgrades the release, and deletes the cluster again.
#
# SAFETY: this never uses your kubeconfig or any existing cluster context. kubectl only runs *inside*
# the k3s container (docker exec), and Helm runs in a container that gets only this cluster's own
# kubeconfig, written to a temporary folder and passed with --kubeconfig.
#
#   docker build -t hubbub-push-relay:dev . && scripts/k3s-e2e.sh
set -eu
cd "$(dirname "$0")/.."
IMAGE="${IMAGE:-hubbub-push-relay:dev}"
K3S="${K3S_IMAGE:-rancher/k3s:v1.36.7-k3s1@sha256:554a006738a9a290295ac4bcd3c14ec850e75da3bec7b112da4131d5f9ab202f}"
HELM="${HELM_IMAGE:-alpine/helm:4.3.2@sha256:a3b9d617c0c30a6c488cebb429c4ba83995a26dc2184599af5fd408a361b2e67}"
NODE="${NODE_IMAGE:-node:24-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143}"
name="relay-k3s-$$"
work="$(mktemp -d)"
cleanup() {
  docker rm -f -v "$name" > /dev/null 2>&1 || true
  docker network rm "$name" > /dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

kubectl() { docker exec -i "$name" kubectl "$@"; }
helm() {
  docker run --rm --network "$name" -v "$work:/k:ro" -v "$PWD/chart:/chart:ro" "$HELM" --kubeconfig /k/kubeconfig "$@"
}

echo "starting k3s"
docker network create "$name" > /dev/null
docker run -d --name "$name" --hostname "$name" --network "$name" --privileged --tmpfs /run --tmpfs /var/run \
  "$K3S" server --disable traefik --disable metrics-server --tls-san "$name" > /dev/null
until kubectl get nodes 2> /dev/null | grep -q ' Ready'; do sleep 2; done
docker cp "$name:/etc/rancher/k3s/k3s.yaml" "$work/kubeconfig"
sed -i.bak "s#https://127.0.0.1:6443#https://$name:6443#" "$work/kubeconfig"

echo "loading $IMAGE"
docker save "$IMAGE" | docker exec -i "$name" ctr -n k8s.io images import - > /dev/null

cat > "$work/values.yaml" << EOF
image:
  repository: docker.io/library/${IMAGE%%:*}
  tag: ${IMAGE##*:}
  pullPolicy: Never
apns: { mode: fake }
fcm: { mode: fake }
networkPolicy:
  ingressFrom: [{ namespaceSelector: { matchLabels: { kubernetes.io/metadata.name: e2e } } }]
  metricsFrom: [{ namespaceSelector: { matchLabels: { kubernetes.io/metadata.name: e2e } } }]
EOF

echo "installing the chart"
kubectl create namespace push > /dev/null
kubectl label namespace push pod-security.kubernetes.io/enforce=restricted > /dev/null
helm install relay /chart --namespace push -f /k/values.yaml --wait --timeout 5m > /dev/null
kubectl -n push get pods

echo "black-box tests from namespace e2e"
tar -czf "$work/relay-tests.tgz" src test package.json
kubectl create namespace e2e > /dev/null
kubectl create namespace other > /dev/null
docker cp "$work/relay-tests.tgz" "$name:/tmp/relay-tests.tgz"
docker exec "$name" kubectl -n e2e create configmap relay-tests --from-file=/tmp/relay-tests.tgz > /dev/null
svc=relay-hubbub-push-relay.push.svc.cluster.local
kubectl apply -f - > /dev/null << EOF
apiVersion: v1
kind: Pod
metadata: { name: blackbox, namespace: e2e }
spec:
  restartPolicy: Never
  securityContext: { runAsNonRoot: true, runAsUser: 1000, seccompProfile: { type: RuntimeDefault } }
  containers:
    - name: test
      image: $NODE
      command: [sh, -c, 'cd /w && tar xzf /cm/relay-tests.tgz && node --test test/blackbox.test.ts']
      env:
        - { name: RELAY_URL, value: "http://$svc" }
        - { name: RELAY_ADMIN_URL, value: "http://relay-hubbub-push-relay-admin.push.svc.cluster.local:9090" }
      securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: [ALL] } }
      volumeMounts: [{ name: w, mountPath: /w }, { name: cm, mountPath: /cm }]
  volumes: [{ name: w, emptyDir: {} }, { name: cm, configMap: { name: relay-tests } }]
---
apiVersion: v1
kind: Pod
metadata: { name: denied, namespace: other }
spec:
  restartPolicy: Never
  securityContext: { runAsNonRoot: true, runAsUser: 1000, seccompProfile: { type: RuntimeDefault } }
  containers:
    - name: test
      image: $NODE
      command:
        - node
        - -e
        - >-
          Promise.all(["http://$svc/", "http://relay-hubbub-push-relay-valkey.push.svc.cluster.local:6379/"].map((u) =>
          fetch(u, { signal: AbortSignal.timeout(5000) }).then(() => "REACHED " + u, () => "BLOCKED " + u)))
          .then((r) => { console.log(r.join("\n")); process.exit(r.some((x) => x.startsWith("REACHED")) ? 1 : 0) })
      securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: [ALL] } }
EOF
wait_pod() {
  until kubectl -n "$1" get pod "$2" -o jsonpath='{.status.phase}' | grep -qE 'Succeeded|Failed'; do sleep 2; done
  kubectl -n "$1" logs "$2"
  kubectl -n "$1" get pod "$2" -o jsonpath='{.status.phase}' | grep -q Succeeded
}
wait_pod e2e blackbox
echo "NetworkPolicy from namespace other:"
wait_pod other denied

echo "upgrading the release"
before="$(kubectl -n push get secret relay-hubbub-push-relay-valkey -o jsonpath='{.data.password}')"
helm upgrade relay /chart --namespace push -f /k/values.yaml --set relay.logLevel=debug --wait --timeout 5m > /dev/null
after="$(kubectl -n push get secret relay-hubbub-push-relay-valkey -o jsonpath='{.data.password}')"
[ "$before" = "$after" ] || { echo "the Valkey password changed on upgrade" >&2; exit 1; }
kubectl -n push rollout status deployment/relay-hubbub-push-relay --timeout=120s
echo "k3s end-to-end OK"
