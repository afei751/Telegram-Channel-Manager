@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
where node >nul 2>&1 || goto missing
where npm >nul 2>&1 || goto missing
node -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)" || goto missing
call npm ci --ignore-scripts --no-audit --no-fund || goto failed
node deploy.mjs || goto failed
goto done
:missing
echo Install Node.js 22 or 24 LTS with npm from https://nodejs.org/
goto done
:failed
echo Deployment stopped. Check the messages above.
:done
popd
pause
