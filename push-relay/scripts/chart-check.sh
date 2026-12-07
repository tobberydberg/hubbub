#!/bin/sh
# Lints the chart, renders it with every values file in chart/ci/, validates the output against the
# Kubernetes schemas (and the CRDs for ServiceMonitor and HTTPRoute), and checks that invalid
# combinations are refused. Helm and kubeconform run in containers: nothing here reads a kubeconfig
# or talks to a cluster.
set -eu
cd "$(dirname "$0")/../chart"
HELM="${HELM_IMAGE:-alpine/helm:4.3.2@sha256:a3b9d617c0c30a6c488cebb429c4ba83995a26dc2184599af5fd408a361b2e67}"
KUBECONFORM="${KUBECONFORM_IMAGE:-ghcr.io/yannh/kubeconform:v0.8.0-alpine@sha256:6b90a5f23d846140ce0194fe050b1995e546eba938f3a6bf10c039dd5e24588f}"
K8S_VERSION="${K8S_VERSION:-1.33.0}"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT

helm() { docker run --rm --network none -v "$PWD:/chart:ro" -w /chart "$HELM" "$@"; }

helm lint --strict /chart
for values in ci/*-values.yaml; do
  name="$(basename "$values" -values.yaml)"
  helm lint --strict /chart -f "/chart/$values"
  helm template relay /chart --namespace push -f "/chart/$values" > "$out/$name.yaml"
  echo "rendered $name: $(grep -c '^kind:' "$out/$name.yaml") objects"
done

docker run --rm -v "$out:/out:ro" --entrypoint /kubeconform "$KUBECONFORM" \
  -strict -summary -kubernetes-version "$K8S_VERSION" \
  -schema-location default \
  -schema-location 'https://raw.githubusercontent.com/datreeio/CRDs-catalog/main/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json' \
  /out

# Combinations the chart must refuse
refuse() {
  if helm template relay /chart "$@" > /dev/null 2>&1; then
    echo "expected the chart to refuse: $*" >&2
    exit 1
  fi
  echo "refused as expected: $*"
}
refuse --set store.type=memory --set replicaCount=2
refuse --set apns.mode=live
refuse --set apns.mode=bogus
refuse --set store.type=redis
refuse --set fcm.mode=live
refuse --set relay.basePath=nope
echo "chart OK"
