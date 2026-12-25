param(
  [int]$Port = 8080
)

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path $PSScriptRoot).Path
$Prefix = "http://127.0.0.1:$Port/"

$MimeTypes = @{
  ".html" = "text/html; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".mjs"  = "application/javascript; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".svg"  = "image/svg+xml"
  ".png"  = "image/png"
  ".jpg"  = "image/jpeg"
  ".json" = "application/json; charset=utf-8"
  ".ico"  = "image/x-icon"
}

$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add($Prefix)
$Listener.Start()

Write-Host "AC-130 : Veille sur Saint-Val disponible sur $Prefix (Ctrl+C pour arreter)"

try {
  while ($Listener.IsListening) {
    $Ctx = $Listener.GetContext()
    $ReqPath = [System.Uri]::UnescapeDataString($Ctx.Request.Url.AbsolutePath)
    if ($ReqPath -eq "/") { $ReqPath = "/index.html" }

    $SafeRel = $ReqPath.TrimStart('/').Replace('/', [System.IO.Path]::DirectorySeparatorChar)
    $FullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $SafeRel))

    if (-not $FullPath.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $FullPath -PathType Leaf)) {
      $Ctx.Response.StatusCode = 404
      $Bytes = [System.Text.Encoding]::UTF8.GetBytes("404 Non trouve")
      $Ctx.Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
      $Ctx.Response.Close()
      continue
    }

    $Ext = [System.IO.Path]::GetExtension($FullPath).ToLowerInvariant()
    $Ctx.Response.ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }
    $Ctx.Response.Headers.Add("Cache-Control", "no-store")
    $Data = [System.IO.File]::ReadAllBytes($FullPath)
    $Ctx.Response.ContentLength64 = $Data.Length
    $Ctx.Response.OutputStream.Write($Data, 0, $Data.Length)
    $Ctx.Response.Close()
  }
} finally {
  $Listener.Stop()
  $Listener.Close()
}
