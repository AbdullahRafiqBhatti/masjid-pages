@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org and run this again.& pause & exit /b 1)
if not exist node_modules (echo Installing, one moment...& call npm install || (pause & exit /b 1))
echo Opening http://localhost:3000  -  close this window to stop the site.
start "" http://localhost:3000
npm start
pause
