$installer = Join-Path $PSScriptRoot 'scripts/install.py'
$binary = Join-Path $PSScriptRoot 'bin/continuum.exe'
$arguments = @()
if ($args.Count -eq 0 -or $args[0] -eq 'install') {
    $arguments = @('install', '--binary', $binary)
    if ($args.Count -gt 1) {
        $arguments += $args[1..($args.Count - 1)]
    }
} else {
    $arguments = $args
}

$python = Get-Command py.exe -CommandType Application -ErrorAction SilentlyContinue
if ($python) {
    & $python.Source -3 $installer @arguments
} else {
    & python.exe $installer @arguments
}
exit $LASTEXITCODE
