$ErrorActionPreference = 'Stop'
$sit = 'http://127.0.0.1:3010'
$cmd = 'http://127.0.0.1:3020'

$null = Invoke-RestMethod "$sit/health/ready"
$null = Invoke-RestMethod "$cmd/health/ready"
$admin = @{ Authorization = 'Bearer demo-site-admin' }
$suffix = [guid]::NewGuid().ToString('N').Substring(0, 8)
$source = Invoke-RestMethod -Method Post -Uri "$sit/locations" -Headers $admin -ContentType 'application/json' -Body (@{ name = "Demo source $suffix"; type = 'SHOP' } | ConvertTo-Json)
$destination = Invoke-RestMethod -Method Post -Uri "$sit/locations" -Headers $admin -ContentType 'application/json' -Body (@{ name = "Demo destination $suffix"; type = 'SHOP' } | ConvertTo-Json)
$transferKey = "transfer-$suffix"
$transfer = Invoke-RestMethod -Method Post -Uri "$sit/transfers" -Headers @{ Authorization = 'Bearer demo-requester'; 'Idempotency-Key' = $transferKey } -ContentType 'application/json' -Body (@{ sourceLocationId = $source.id; destinationLocationId = $destination.id; items = @(@{ kind = 'BULK_PRODUCT'; productId = "DEMO-$suffix"; quantity = 5 }) } | ConvertTo-Json -Depth 8)
$null = Invoke-RestMethod -Method Post -Uri "$sit/transfers/$($transfer.id)/decision" -Headers @{ Authorization = 'Bearer demo-manager' } -ContentType 'application/json' -Body (@{ approve = $true; note = 'Supervisor demo approval' } | ConvertTo-Json)
$null = Invoke-RestMethod -Method Post -Uri "$sit/transfers/$($transfer.id)/dispatch" -Headers @{ Authorization = 'Bearer demo-storekeeper'; 'Idempotency-Key' = "dispatch-$suffix" } -ContentType 'application/json' -Body '{}'
$null = Invoke-RestMethod -Method Post -Uri "$sit/transfers/$($transfer.id)/receipt" -Headers @{ Authorization = 'Bearer demo-storekeeper'; 'Idempotency-Key' = "receipt-$suffix" } -ContentType 'application/json' -Body (@{ items = @(@{ kind = 'BULK_PRODUCT'; productId = "DEMO-$suffix"; quantity = 5; receivedQuantity = 5 }) } | ConvertTo-Json -Depth 8)
$transferResult = Invoke-RestMethod "$sit/transfers/$($transfer.id)" -Headers @{ Authorization = 'Bearer demo-manager' }

$request = Invoke-RestMethod -Method Post -Uri "$cmd/internal-requests" -Headers @{ Authorization = 'Bearer demo-requester'; 'Idempotency-Key' = "request-$suffix" } -ContentType 'application/json' -Body (@{ departmentId = "DEMO-DEPT-$suffix"; items = @(@{ productId = "DEMO-$suffix"; quantity = 2 }) } | ConvertTo-Json -Depth 8)
$null = Invoke-RestMethod -Method Post -Uri "$cmd/internal-requests/$($request.id)/decision" -Headers @{ Authorization = 'Bearer demo-manager' } -ContentType 'application/json' -Body (@{ approve = $true; note = 'Supervisor demo approval' } | ConvertTo-Json)
$null = Invoke-RestMethod -Method Post -Uri "$cmd/internal-requests/$($request.id)/commitment" -Headers @{ Authorization = 'Bearer demo-storekeeper' } -ContentType 'application/json' -Body (@{ note = 'Storekeeper commitment recorded' } | ConvertTo-Json)
$null = Invoke-RestMethod -Method Post -Uri "$cmd/internal-requests/$($request.id)/execute" -Headers @{ Authorization = 'Bearer demo-storekeeper'; 'Idempotency-Key' = "execute-$suffix" }
$requestResult = Invoke-RestMethod "$cmd/internal-requests/$($request.id)" -Headers @{ Authorization = 'Bearer demo-requester' }

[pscustomobject]@{
  SIT = "$($transferResult.status) (request → approval → dispatch → receipt)"
  CMD = "$($requestResult.status) (request → approval → commitment → issue)"
  Note = 'Local demo tokens and simulated Stock Management confirmations; not production integrations.'
}
