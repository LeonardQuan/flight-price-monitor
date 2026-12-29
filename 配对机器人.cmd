@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $s=Read-Host 'Paste NEW BotFather token (hidden)' -AsSecureString; $env:TELEGRAM_BOT_TOKEN=([System.Net.NetworkCredential]::new('', $s)).Password; node .\flight.cjs --pair; exit $LASTEXITCODE"
pause
