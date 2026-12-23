@echo off
rem 用 Windows 自带的编译器生成 GreekLetterChaos\F8监听.exe
chcp 65001 >nul
cd /d "%~dp0"
"%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /optimize+ /codepage:65001 /win32icon:icon.ico /out:F8Listener.exe F8Listener.cs || exit /b 1
F8Listener.exe --selftest || (echo selftest failed & exit /b 1)
move /y F8Listener.exe "..\GreekLetterChaos\F8监听.exe" >nul || exit /b 1
echo OK
