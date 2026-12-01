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
@secure()
param clientesJson string
param externalIngress bool = false
param tokenExpiraSeg string = '300'

var jwtEnv = [
  { name: 'JWT_SECRET', secretRef: 'jwt-secret' }
  { name: 'JWT_ISSUER', value: jwtIssuer }
  { name: 'JWT_AUDIENCE', value: jwtAudience }
  { name: 'JWT_KID', value: jwtKid }
]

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
        external: externalIngress
        targetPort: 4000
        transport: 'auto'
        allowInsecure: false
      }
      registries: [
        { server: registryServer, identity: pullIdentityId }
      ]
      secrets: [
        { name: 'jwt-secret', value: jwtSecret }
        { name: 'clientes-json', value: clientesJson }
      ]
    }
    template: {
      revisionSuffix: revisionSuffix
      containers: [
        {
          name: 'emisor'
          image: image
          env: concat(jwtEnv, [
            { name: 'PORT', value: '4000' }
            { name: 'CLIENTES_JSON', secretRef: 'clientes-json' }
            { name: 'TOKEN_EXPIRA_SEG', value: tokenExpiraSeg }
          ])
          resources: { cpu: json('0.25'), memory: '0.5Gi' }
          probes: [
            {
              type: 'Readiness'
              httpGet: { path: '/health', port: 4000 }
              periodSeconds: 5
            }
          ]
        }
      ]
      scale: { minReplicas: 1, maxReplicas: 3 }
    }
  }
}
