@echo off
echo Trusted LAN mode. Do not use on public Wi-Fi or enable router port forwarding.
echo HTTP is not encrypted. Change default passwords before sharing.
call "%~dp0start.cmd" --lan %*
