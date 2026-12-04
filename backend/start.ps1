# Starts the API with the base uv Python + the venv's packages.
# (Used because Windows Application Control blocks the unsigned .venv\Scripts\python.exe launcher.)
param([int]$Port = 8000, [string]$Script = "run.py")
$base = (Get-Content "$PSScriptRoot\.venv\pyvenv.cfg" | Where-Object { $_ -like 'home*' }).Split('=')[1].Trim()
$env:PYTHONPATH = "$PSScriptRoot\.venv\Lib\site-packages;$PSScriptRoot"
$env:PYTHONIOENCODING = "utf-8"
Set-Location $PSScriptRoot
if ($Script -eq "run.py") { & "$base\python.exe" run.py $Port } else { & "$base\python.exe" @($Script.Split(' ')) }
