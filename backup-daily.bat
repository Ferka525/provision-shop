@echo off
setlocal

REM My Shop automatic database backup
REM Calls scripts\backup-db.cjs, which uses SQLite's online backup
REM (includes recent WAL changes), verifies the copy, and keeps
REM the 7 newest backups. The live database is never modified.

cd /d "%~dp0"

where node >nul 2>&1
if errorlevel 1 (
    echo ERROR: Node.js was not found on PATH.
    exit /b 1
)

node "scripts\backup-db.cjs"
if errorlevel 1 (
    echo ERROR: Backup failed.
    exit /b 1
)

exit /b 0
