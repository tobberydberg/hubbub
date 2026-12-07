{{/* Names */}}
{{- define "relay.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "relay.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- $name := default .Chart.Name .Values.nameOverride -}}
{{- if contains $name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{- define "relay.valkeyName" -}}
{{- printf "%s-valkey" (include "relay.fullname" .) | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "relay.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/part-of: hubbub
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
{{- end -}}

{{- define "relay.selectorLabels" -}}
app.kubernetes.io/name: {{ include "relay.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/component: relay
{{- end -}}

{{- define "relay.valkeySelectorLabels" -}}
app.kubernetes.io/name: {{ include "relay.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/component: valkey
{{- end -}}

{{- define "relay.serviceAccountName" -}}
{{- if .Values.serviceAccount.create -}}
{{- default (include "relay.fullname" .) .Values.serviceAccount.name -}}
{{- else -}}
{{- default "default" .Values.serviceAccount.name -}}
{{- end -}}
{{- end -}}

{{- define "relay.image" -}}
{{- if .Values.image.digest -}}
{{- printf "%s@%s" .Values.image.repository .Values.image.digest -}}
{{- else -}}
{{- printf "%s:%s" .Values.image.repository (default .Chart.AppVersion .Values.image.tag) -}}
{{- end -}}
{{- end -}}

{{- define "relay.valkeyImage" -}}
{{- if .Values.valkey.image.digest -}}
{{- printf "%s:%s@%s" .Values.valkey.image.repository .Values.valkey.image.tag .Values.valkey.image.digest -}}
{{- else -}}
{{- printf "%s:%s" .Values.valkey.image.repository .Values.valkey.image.tag -}}
{{- end -}}
{{- end -}}

{{/* Secrets: an existing one, or the one this chart makes */}}
{{- define "relay.apnsSecretName" -}}
{{- default (printf "%s-apns" (include "relay.fullname" .)) .Values.apns.existingSecret -}}
{{- end -}}

{{- define "relay.fcmSecretName" -}}
{{- default (printf "%s-fcm" (include "relay.fullname" .)) .Values.fcm.existingSecret -}}
{{- end -}}

{{- define "relay.valkeySecretName" -}}
{{- default (include "relay.valkeyName" .) .Values.valkey.auth.existingSecret -}}
{{- end -}}

{{/* The relay's Redis URL and password secret, whichever store is used */}}
{{- define "relay.redisUrl" -}}
{{- if eq .Values.store.type "valkey" -}}
{{- printf "redis://%s:6379/0" (include "relay.valkeyName" .) -}}
{{- else -}}
{{- .Values.store.redis.url -}}
{{- end -}}
{{- end -}}

{{/* Checks that combinations make sense; called from the Deployment */}}
{{- define "relay.validate" -}}
{{- if and (eq .Values.store.type "memory") (or (gt (int .Values.replicaCount) 1) .Values.autoscaling.enabled) -}}
{{- fail "store.type=memory keeps registrations inside one pod: use replicaCount: 1 and no autoscaling, or store.type valkey/redis" -}}
{{- end -}}
{{- if and (eq .Values.store.type "redis") (not .Values.store.redis.url) -}}
{{- fail "store.type=redis needs store.redis.url" -}}
{{- end -}}
{{- if eq .Values.apns.mode "live" -}}
{{- if or (not .Values.apns.keyId) (not .Values.apns.teamId) (not .Values.apns.topic) -}}
{{- fail "apns.mode=live needs apns.keyId, apns.teamId and apns.topic" -}}
{{- end -}}
{{- if and (not .Values.apns.existingSecret) (not .Values.apns.key) -}}
{{- fail "apns.mode=live needs apns.existingSecret (recommended) or apns.key" -}}
{{- end -}}
{{- end -}}
{{- if and (eq .Values.fcm.mode "live") (not .Values.fcm.existingSecret) (not .Values.fcm.serviceAccountJson) -}}
{{- fail "fcm.mode=live needs fcm.existingSecret (recommended) or fcm.serviceAccountJson" -}}
{{- end -}}
{{- end -}}
