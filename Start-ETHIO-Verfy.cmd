@echo off
cd /d "%~dp0"
set "PORT=3013"
set "BIND_HOST=127.0.0.1"
echo Starting ETHIO Verfy at http://127.0.0.1:3013/
echo Keep this window open while using the app.
call npm.cmd start
echo.
echo The server has stopped. Review the message above.
pause
