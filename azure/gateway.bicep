param appName string
param location string
param revisionSuffix string
param environmentId string
param pullIdentityId string
param registryServer string
param image string
param jwtIssuer string
param jwtAudience string
param jwtKid string
@secure()
param jwtSecret string
param configuratorImage string
@secure()
param gatewaySecret string
param backends object

var jwtEnv = [
  { name: 'JWT_SECRET', secretRef: 'jwt-secret' }
  { name: 'JWT_ISSUER', value: jwtIssuer }
  { name: 'JWT_AUDIENCE', value: jwtAudience }
  { name: 'JWT_KID', value: jwtKid }
]
var backendEnv = [for backend in items(backends): {
  name: backend.key
  value: backend.value
}]

resource app 'Microsoft.App/containerApps@2025-01-01' = {
  name: appName
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${pullIdentityId}': {} }
  }
  properties: {
    environmentId: environmentId
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 8080
        transport: 'auto'
        allowInsecure: false
      }
      registries: [
        { server: registryServer, identity: pullIdentityId }
      ]
      secrets: [
        { name: 'jwt-secret', value: jwtSecret }
        { name: 'gateway-secret', value: gatewaySecret }
      ]
    }
    template: {
      revisionSuffix: revisionSuffix
      initContainers: [
        {
          name: 'gateway-config'
          image: configuratorImage
          env: concat(jwtEnv, backendEnv, [
            { name: 'GATEWAY_SECRET', secretRef: 'gateway-secret' }
          ])
          resources: { cpu: json('0.25'), memory: '0.5Gi' }
          volumeMounts: [
            { volumeName: 'config', mountPath: '/config' }
          ]
        }
      ]
      volumes: [
        { name: 'config', storageType: 'EmptyDir' }
      ]
      containers: [
        {
          name: 'gateway'
          image: image
          volumeMounts: [
            { volumeName: 'config', mountPath: '/config' }
          ]
          resources: { cpu: json('0.25'), memory: '0.5Gi' }
          probes: [
            {
              type: 'Readiness'
              httpGet: { path: '/__health', port: 8080 }
              periodSeconds: 5
            }
          ]
        }
      ]
      scale: { minReplicas: 1, maxReplicas: 3 }
    }
  }
}
