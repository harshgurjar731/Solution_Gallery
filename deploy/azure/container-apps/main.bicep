// Solution Gallery - Azure infrastructure
// Azure Container Apps + Azure Container Registry + Azure Database for PostgreSQL (Flexible)
// + Azure Blob Storage + Log Analytics.
//
// Two-phase deployment (see deploy.ps1 / deploy.sh):
//   1. deployApp=false -> creates registry, storage, database, environment
//   2. image is built into ACR (az acr build)
//   3. deployApp=true  -> creates/updates the Container App with that image

targetScope = 'resourceGroup'

@description('Short prefix used to name resources (3-12 lowercase letters/numbers).')
@minLength(3)
@maxLength(12)
param prefix string = 'solgallery'

param location string = resourceGroup().location

@description('Deploy the container app (requires the image to exist in ACR).')
param deployApp bool = false

@description('Image tag in ACR, e.g. solution-gallery:20261129.1')
param imageTag string = 'solution-gallery:latest'

@secure()
@description('JWT / signing secret (64+ random characters).')
param secretKey string

@description('PostgreSQL administrator login.')
param pgAdminUser string = 'sgadmin'

@secure()
param pgAdminPassword string

@description('Bootstrap administrator email.')
param adminEmail string

@secure()
@description('Administrator password (ADMIN_PASSWORD). Re-applied on every start - the only way to change it.')
param adminPassword string

@secure()
@description('Mistral AI API key (optional - enables "Generate with AI").')
param mistralApiKey string = ''

param mistralModel string = 'mistral-large-latest'

@description('Minimum replicas for the web app (1 keeps it warm).')
param minReplicas int = 1
param maxReplicas int = 5

var suffix = uniqueString(resourceGroup().id, prefix)
var acrName = take('${prefix}acr${suffix}', 50)
var storageName = take(toLower('${prefix}st${suffix}'), 24)
var pgName = '${prefix}-pg-${suffix}'
var containerName = 'solution-gallery'
var dbName = 'solution_gallery'

// ---------------------------------------------------------------------------- Monitoring
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${prefix}-logs-${suffix}'
  location: location
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
  }
}

// ---------------------------------------------------------------------------- Registry
resource acr 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: acrName
  location: location
  sku: { name: 'Basic' }
  properties: {
    adminUserEnabled: false
  }
}

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${prefix}-id-${suffix}'
  location: location
}

var acrPullRole = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')

resource acrPull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(acr.id, identity.id, acrPullRole)
  scope: acr
  properties: {
    roleDefinitionId: acrPullRole
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

// ---------------------------------------------------------------------------- Storage
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageName
  location: location
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
  properties: {
    accessTier: 'Hot'
    allowBlobPublicAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    allowSharedKeyAccess: true
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    deleteRetentionPolicy: { enabled: true, days: 7 }
    containerDeleteRetentionPolicy: { enabled: true, days: 7 }
    cors: {
      // Browsers stream assets and upload directly (Put Block / Put Block List) using short-lived,
      // server-issued SAS URLs - the SAS token is the authorisation, CORS only enables the browser call.
      // Narrow allowedOrigins to the app URL after the first deployment if desired (Admin -> Settings -> Storage).
      corsRules: [
        {
          allowedOrigins: [ '*' ]
          allowedMethods: [ 'GET', 'HEAD', 'PUT', 'OPTIONS' ]
          allowedHeaders: [ '*' ]
          exposedHeaders: [ '*' ]
          maxAgeInSeconds: 3600
        }
      ]
    }
  }
}

resource container 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: containerName
  properties: { publicAccess: 'None' }
}

// ---------------------------------------------------------------------------- PostgreSQL
resource pg 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: pgName
  location: location
  sku: { name: 'Standard_B1ms', tier: 'Burstable' }
  properties: {
    version: '16'
    administratorLogin: pgAdminUser
    administratorLoginPassword: pgAdminPassword
    storage: { storageSizeGB: 32, autoGrow: 'Enabled' }
    backup: { backupRetentionDays: 7, geoRedundantBackup: 'Disabled' }
    highAvailability: { mode: 'Disabled' }
    network: { publicNetworkAccess: 'Enabled' }
  }
}

resource pgDb 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: pg
  name: dbName
  properties: { charset: 'UTF8', collation: 'en_US.utf8' }
}

// Allows traffic from Azure services (Container Apps). Use VNet integration for stricter isolation.
resource pgFirewall 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2024-08-01' = {
  parent: pg
  name: 'AllowAzureServices'
  properties: { startIpAddress: '0.0.0.0', endIpAddress: '0.0.0.0' }
}

// ---------------------------------------------------------------------------- Container Apps
resource env 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: '${prefix}-env-${suffix}'
  location: location
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logs.properties.customerId
        sharedKey: logs.listKeys().primarySharedKey
      }
    }
  }
}

var storageConnection = 'DefaultEndpointsProtocol=https;AccountName=${storage.name};AccountKey=${storage.listKeys().keys[0].value};EndpointSuffix=${environment().suffixes.storage}'
var databaseUrl = 'postgresql://${pgAdminUser}:${uriComponent(pgAdminPassword)}@${pg.properties.fullyQualifiedDomainName}:5432/${dbName}?sslmode=require'
var hasMistral = !empty(mistralApiKey)

var baseSecrets = [
  { name: 'secret-key', value: secretKey }
  { name: 'database-url', value: databaseUrl }
  { name: 'storage-connection', value: storageConnection }
  { name: 'admin-password', value: adminPassword }
]
var secrets = hasMistral ? concat(baseSecrets, [ { name: 'mistral-api-key', value: mistralApiKey } ]) : baseSecrets

var baseEnv = [
  { name: 'ENVIRONMENT', value: 'production' }
  { name: 'COOKIE_SECURE', value: 'true' }
  { name: 'SECRET_KEY', secretRef: 'secret-key' }
  { name: 'DATABASE_URL', secretRef: 'database-url' }
  { name: 'STORAGE_BACKEND', value: 'azure' }
  { name: 'AZURE_STORAGE_CONNECTION_STRING', secretRef: 'storage-connection' }
  { name: 'AZURE_STORAGE_CONTAINER', value: containerName }
  { name: 'ADMIN_EMAIL', value: adminEmail }
  { name: 'ADMIN_PASSWORD', secretRef: 'admin-password' }
  { name: 'MISTRAL_MODEL', value: mistralModel }
  { name: 'WEB_CONCURRENCY', value: '2' }
]
var appEnv = hasMistral ? concat(baseEnv, [ { name: 'MISTRAL_API_KEY', secretRef: 'mistral-api-key' } ]) : baseEnv

resource app 'Microsoft.App/containerApps@2024-03-01' = if (deployApp) {
  name: '${prefix}-web'
  location: location
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${identity.id}': {} }
  }
  dependsOn: [ acrPull, pgDb, pgFirewall, container ]
  properties: {
    managedEnvironmentId: env.id
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 8000
        transport: 'auto'
        allowInsecure: false
      }
      registries: [
        { server: acr.properties.loginServer, identity: identity.id }
      ]
      secrets: secrets
    }
    template: {
      containers: [
        {
          name: 'web'
          image: '${acr.properties.loginServer}/${imageTag}'
          resources: { cpu: json('1.0'), memory: '2Gi' }
          env: appEnv
          probes: [
            {
              type: 'Startup'
              httpGet: { path: '/api/health', port: 8000 }
              initialDelaySeconds: 5
              periodSeconds: 5
              failureThreshold: 30
            }
            {
              type: 'Liveness'
              httpGet: { path: '/api/health', port: 8000 }
              periodSeconds: 30
            }
            {
              type: 'Readiness'
              httpGet: { path: '/api/health/ready', port: 8000 }
              periodSeconds: 15
              failureThreshold: 3
            }
          ]
        }
      ]
      scale: {
        minReplicas: minReplicas
        maxReplicas: maxReplicas
        rules: [
          { name: 'http-scale', http: { metadata: { concurrentRequests: '60' } } }
        ]
      }
    }
  }
}

output acrName string = acr.name
output acrLoginServer string = acr.properties.loginServer
output storageAccount string = storage.name
output postgresHost string = pg.properties.fullyQualifiedDomainName
output appUrl string = deployApp ? 'https://${app.properties.configuration.ingress.fqdn}' : ''
