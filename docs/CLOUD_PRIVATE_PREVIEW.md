# 云服务器私下预览

2026-11-22 已部署到 Ubuntu 22.04，Node.js 24，单实例 SQLite。
本方案不公开网页端口、不购买域名、不配置公开 HTTP 网站。

## 在自己的 Windows 电脑访问

已授权的公钥对应本机私钥 `~/.ssh/green-travel-server`。不要分享或上传私钥。
在 PowerShell 执行以下命令，输入生成密钥时设置的保护密码，保持窗口打开：

```powershell
ssh -N -i "$env:USERPROFILE\.ssh\green-travel-server" -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -L 127.0.0.1:4180:127.0.0.1:4173 green-preview@59.110.66.16
```

然后访问 http://127.0.0.1:4180 。此地址通过加密 SSH 通道连接云服务器，不是本地实验数据库。
按 Ctrl+C 关闭通道只会结束本机访问，不会停止服务器上的软件。
若 4180 被占用，可把命令左侧的 `127.0.0.1:4180` 改成 `127.0.0.1:4181`，浏览器同步改为 4181；右侧服务器端口 4173 不变。
首次使用其他电脑时先核对服务器指纹，并单独授权那台电脑生成的公钥。

## 账号与权限

- `green-preview` 是 SSH 通道账号，不是网页账号。它不能获取终端或运行管理命令，只能向应用的 127.0.0.1:4173 建立本地转发，禁止反向转发。
- root 仍通过阿里云控制台管理。没有开启 SSH 密码登录，没有更改安全组和计费设置。
- 六个演示账号中仍使用公开默认密码的账号已换成随机密码，保留原积分、出行、订单和动态。原来已经自行修改的密码不重置。
- 管理员若仍使用默认密码，新的初始密码只保存在服务器 `/root/green-travel-admin-initial.txt`，权限为 root 600。请通过阿里云终端自行查看，不要截图或提交此文件；首次登录后修改密码，该文件不会自动跟随新密码更新。
- 云端不再能使用原来的默认演示密码，登录页已隐藏一键演示入口和默认密码提示；普通用户在网页注册自己的账号。本地开发仍保留演示功能。
- 公钥可以提供用于授权；私钥、密钥保护密码、网页密码均不可公开。

## 运行与备份

- 应用服务：`green-travel.service`，已设置开机启动、失败重启，进程使用 `green-travel` 普通用户。
- 应用只监听 `127.0.0.1:4173`，代码目录归 root 所有，运行用户只能修改数据目录。
- 业务数据库：`/var/lib/green-travel/green-travel.sqlite`，与开发电脑数据库独立。
- 每日约北京时间 03:30 生成经过完整性检查的 SQLite 单文件快照，保存在 `/var/backups/green-travel`；定时器为 `green-travel-backup.timer`。
- 修改默认密码之前已生成一次快照。备份含敏感资料，目录 root 700，文件 600，禁止上传 GitHub。
- 手动备份：`systemctl start green-travel-backup.service`。
- 检查备份：`systemctl status green-travel-backup.service --no-pager`、`systemctl list-timers green-travel-backup.timer --no-pager`。
- 当前备份在同一台服务器的同一块磁盘上，不防整机释放或磁盘丢失。定期将备份安全下载到其他位置，并关注磁盘用量；目前不自动删除旧备份。

## 验证与限制

已验证：后台自启、健康接口、默认密码失效、管理员登录、用户 CSV 导出、排行榜、在线 WAL 快照、备份完整性、预览账号禁止命令与非应用端口转发、云端登录页及图片渲染。
尚未在用户自己的 Windows 电脑上确认隧道连接成功。其他组员需要各自的 SSH 公钥授权；不能直接把本机的 127.0.0.1 地址发给组员。
若以后改为公网网站，另行处理域名、备案、HTTPS、Cookie 安全属性、公开接口限流和审核机制，不直接开放应用端口。
