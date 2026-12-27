@echo off
rem Starts the AI that writes the Outreach drafts (OUTREACH_LOCAL_AI.md). Leave this window open while drafts are wanted; close it to stop.
rem Only https://kazimfg.com.np and the site run on this computer (http://localhost:5173) may use it. Port 8081 keeps it apart from a chat window on 8080.
setlocal
set "SERVER=%LOCALAPPDATA%\Microsoft\WinGet\Packages\ggml.llamacpp_Microsoft.Winget.Source_8wekyb3d8bbwe\llama-server.exe"
if not exist "%SERVER%" set "SERVER=llama-server"
set "MODELS=%USERPROFILE%\AI\qwen-uncensored\model"
set "MODEL="
for %%F in ("%MODELS%\*.gguf") do echo %%~nxF| findstr /i "mmproj" >nul || set "MODEL=%%~fF"
if not defined MODEL (
  echo No model was found in "%MODELS%".
  pause
  exit /b 1
)
rem Vulkan1 is the laptop's RTX 4050. Run llama-server --list-devices if this changes.
"%SERVER%" -m "%MODEL%" --device Vulkan1 -ngl 99 -c 24576 -fa on -ctk q8_0 -ctv q8_0 -np 1 --host 127.0.0.1 --port 8081 --cors-origins "https://kazimfg.com.np,http://localhost:5173"
echo.
echo The AI has stopped. If it never started, is it already running in another window?
pause
