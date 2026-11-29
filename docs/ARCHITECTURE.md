# 绿行 Green Steps：分层单体架构

本次为已有代码的职责重构，完成于 2026-11-26。React 页面、接口路径、请求和响应结构、业务提示、数据库表结构与现有数据语义均保持原样。部署仍为一个 Node.js / Express 应用、一个共享 SQLite 数据库，不引入微服务、消息队列、依赖注入框架或新运行依赖。

2026-11-29 上传前重新验证：128 项自动化测试、标准 Vite 生产构建和 21 组 Chrome 流程测试均通过。下文保留 11 月 26 日的原始验证记录；当前验证结果见 [测试与验收](TESTING.md)。本机最新代码尚未同步部署云服务器。

## 分层职责与依赖方向

```mermaid
flowchart TB
    UI[前端表示层：React 页面与 api.js] --> HTTP[接口层：http 路由、Zod、Cookie、HTTP 响应]
    HTTP --> S[业务服务层：commands 与各业务服务]
    S --> R[数据访问层：repositories]
    R --> DB[(单个 SQLite 数据库)]
    S --> D[纯领域规则：domain]
    S -. 调用注入的事务与密码能力 .-> I[基础设施：连接、迁移、事务、密码、图片生成]
    I --> DB
    C[入口 index.js 与 composition.js] -. 创建并注入依赖 .-> HTTP
    C -. 创建并注入依赖 .-> S
    C -. 传入同一个数据库连接 .-> R
```

图中的实线表示业务调用方向，虚线表示依赖组装或注入。服务代码通过参数取得 repository、事务执行器和密码能力，不导入 Express、Zod、SQLite 或基础设施实现。

| 层         | 主要位置                                   | 负责                                                                          | 不负责                                          |
| ---------- | ------------------------------------------ | ----------------------------------------------------------------------------- | ----------------------------------------------- |
| 表示层     | `src/`                                     | 页面、表单、加载状态、调用接口                                                | 最终积分和权限判定                              |
| 接口层     | `server/http/`                             | 路由、Zod 解析、来源检查、认证入口、Cookie、调用服务、CSV 表现格式、错误映射  | SQL、直接开事务、兑换或奖励业务流程             |
| 业务服务层 | `server/services/`                         | 出行、积分、兑换、全勤、成长、社区审核、身份和权限业务判断、事务协调          | `req` / `res`、HTTP 状态码、SQL、直接连接数据库 |
| 数据访问层 | `server/repositories/`                     | SQL、筛选和聚合、读写记录、返回数据                                           | 奖励额度计算、兑换资格、HTTP、独立提交事务      |
| 领域规则   | `server/domain/`                           | 减排计算、北京时间、补录结算周期、积分上限、徽章定义、挑战阶段、业务错误类型  | Express、具体数据库、网络或文件读写             |
| 基础设施   | `server/infrastructure/`                   | SQLite 连接、原有迁移和演示初始化、同步事务、密码哈希、随机数和验证码图片生成 | 运行时出行、兑换和审核业务判断                  |
| 组装入口   | `server/index.js`、`server/composition.js` | 创建一次连接及依赖，安装应用，监听端口和关闭服务                              | 处理具体业务、重复创建数据库连接                |

接口负责取得当前用户、解析参数并发起用例；业务服务仍校验用户归属和管理员权限，所以绕过 HTTP 直接调用服务，也不能取消他人订单或执行管理员核销。HTTP 层统一把 `BusinessError` 的 `invalid`、`unauthorized`、`forbidden`、`missing`、`conflict`、`capacity` 映射为原有 400、401、403、404、409、429。错误文字保持原样，数据库或其他内部异常继续返回原有受控 500 提示。

## 当前目录

```text
server/
  index.js                   启动入口：连接一次、组装一次、监听一次
  composition.js             手工组装 services、repositories、事务和安全能力
  app.js                     createApp(db, options) 兼容入口
  db.js                      openDb / transaction / 密码 / addPoints 兼容入口
  domain.js                  旧领域规则导入路径
  growth.js                  原成长模块兼容导出
  moderation.js              原审核模块兼容导出
  captcha.js                 原验证码安装函数兼容导出
  csv.js                     已有通用 CSV 单元格转义函数
  http/
    app.js                   Express、安全响应头、来源检查、限流、路由安装
    auth-routes.js           注册、登录、退出、会话认证
    captcha-routes.js        验证码 Cookie、图片响应、验证入口
    mutations.js             校验后把普通值传给业务命令入口
    schemas.js               Zod 请求结构和范围约束
    travel-shop-routes.js    出行、签到、全勤、订单、商品、资料和社区操作
    growth-routes.js          周目标、挑战、成长查询
    moderation-routes.js      举报及审核接口
    query-routes.js           状态、排行榜、管理员查询和导出
    csv-presenter.js          原样生成两种 CSV
    errors.js                统一 HTTP 错误映射
  services/
    commands.js              幂等事务协调，统一命令入口
    accounts.js              注册、登录、会话、资料、密码及排名选择
    travel.js                出行、签到、全勤
    points.js                积分余额与流水协调，零变动不写流水
    shop.js                  兑换、取消、核销及商品维护
    growth.js                目标、徽章、挑战报名、进度、领奖
    community.js             动态、点赞、举报、审核和审计协调
    queries.js               查询用例及访问权限，组合公开返回对象
    captcha.js               验证码有效期、容量、一次性使用规则
  repositories/
    index.js                 为同一 SQLite 连接创建 repository 集合
    accounts.js              用户和会话 SQL
    travel.js                出行、签到、全勤和排行榜 SQL
    wallet.js                积分、流水和幂等结果 SQL
    shop.js                  商品、库存、订单及运营汇总 SQL
    community.js             动态、点赞、举报和审计 SQL
    growth.js                目标、徽章和挑战 SQL
    captcha.js               原有进程内验证码存储
  domain/
    travel.js                原 domain.js 规则及抽出的积分封顶纯函数
    growth.js                徽章定义、挑战阶段纯判断
    errors.js                与 HTTP 无关的业务错误和管理员判断
  infrastructure/
    database.js              SQLite 连接
    migrations.js            原有建表与兼容迁移，未新增表结构
    seed.js                  原有演示数据初始化，未改演示含义
    transaction.js           BEGIN IMMEDIATE / COMMIT / ROLLBACK
    unit-of-work.js           将同一 repository 集合传入事务回调
    password.js              随机盐、scrypt 和恒定时间密码比较
    security.js              密码、随机标识和摘要能力
    captcha-image.js          验证码随机字符与 SVG 图片生成
```

未为每张表创建类：相关表按用例分组，使用返回普通方法对象的工厂函数。基础设施中的迁移和演示初始化保留必要 DDL / SQL；运行时业务 SQL 位于 repositories。验证码按原实现存放于进程内存，不改为 SQLite、不增加消息系统，重启后旧验证码仍会失效。

## 事务归属

所有原先通过 `mutation()` 处理的写操作，仍使用同样的原子范围：

1. 接口层先用原有 Zod 结构解析请求，并校验请求标识。
2. `services.commands.execute()` 计算原有请求指纹，然后调用注入的 `unitOfWork.run()`。
3. 底层执行一次 `BEGIN IMMEDIATE`。
4. 在该事务内查询幂等结果；同标识、同指纹直接重放原结果，指纹冲突抛出业务错误。
5. 新请求调用对应业务服务；业务服务和积分、徽章等辅助服务均使用回调传入的同一个 repository 集合。
6. 业务修改后，在同一事务中保存幂等结果，再提交。任何一步出错，都回滚并原样向上抛出。

`createRepositories(db)` 的全部工厂闭包引用同一个 `DatabaseSync`。repository 不调用 `BEGIN`、`COMMIT` 或 `ROLLBACK`，不另开连接。子服务不会再次开事务，因此不会出现嵌套 `BEGIN`。命令函数是事务内操作，独立调用时由上层业务事务协调；对外写入口使用 `services.commands.execute()`，不要绕过它调用多写步骤。

`GET /api/growth` 原本会在一个短事务中补授徽章，再读取目标及进度；现在由成长服务调用同一个事务能力，保留该行为。注册、登录的会话创建顺序继续按原实现执行，没有借此重构改变原先的事务语义。迁移和演示初始化是独立启动阶段，不会嵌入请求事务。

旧 `db.js` 的 `addPoints(db, ...)` 保留给现有测试或维护调用者，它只是把积分业务转交给服务，不自行提交；调用者仍须按原用法在外层事务中使用。

## 提交出行的调用流程

```mermaid
sequenceDiagram
    actor U as 用户
    participant UI as React
    participant H as HTTP /api/trips
    participant C as commands.execute
    participant T as unitOfWork
    participant S as travel.submit
    participant D as domain
    participant R as 同一连接的 repositories
    participant DB as SQLite
    U->>UI: 填写出行并提交
    UI->>H: 参数及 Idempotency-Key
    H->>H: 认证、Zod 参数及标识校验
    H->>C: actor、body、params、key、实际请求路径
    C->>T: run(callback)
    T->>DB: BEGIN IMMEDIATE
    C->>R: 查询幂等结果
    alt 已存在相同指纹
        R-->>C: 保存过的结果
    else 新请求
        C->>S: submit(input, repositories)
        S->>D: 时间、减排、积分封顶规则
        S->>R: 检查重复、重叠及当日积分
        S->>R: 写出行、减排、余额、流水、徽章
        R->>DB: 同一事务中的 SQL
        S-->>C: 原有返回对象
        C->>R: 保存幂等结果
    end
    T->>DB: 成功 COMMIT；异常 ROLLBACK
    C-->>H: 返回结果或业务错误
    H-->>UI: 原有 JSON、状态码和提示
```

减排依旧由服务端复算，整数克累计，先按克四舍五入再折积分；积分封顶逻辑抽成纯函数，计算顺序不变。起止时间校验、北京时间、七日补录、出发日期归属及重复 / 重叠检查的顺序和文字不变。有效零积分出行继续保存，不新增零变动流水。

## 兑换商品的调用流程

```mermaid
sequenceDiagram
    participant UI as React 商城
    participant H as HTTP /api/orders
    participant C as commands.execute
    participant T as unitOfWork
    participant S as shop.redeem
    participant R as 同一连接的 repositories
    participant DB as SQLite
    UI->>H: 商品、数量、版本、请求标识
    H->>H: 认证、Zod 校验
    H->>C: 普通输入对象
    C->>T: run(callback)
    T->>DB: BEGIN IMMEDIATE
    C->>R: 查询幂等请求
    alt 相同请求已经成功
        R-->>C: 重放原订单结果
    else 新兑换
        C->>S: redeem(input, repositories)
        S->>R: 查询商品和当前积分余额
        S->>S: 校验上架、版本、库存和余额
        S->>R: 减库存并增加商品版本
        S->>R: 扣积分并记录变动后余额
        S->>R: 创建名称、单价、数量快照订单
        S-->>C: 订单 ID 与核销码
        C->>R: 保存幂等结果
    end
    T->>DB: 全部成功 COMMIT；任意失败 ROLLBACK
    C-->>H: 原结果或错误
    H-->>UI: 原有响应
```

取消时依然在同一事务内更改订单、记录审计、恢复库存、按历史价格退款、记录流水及保存幂等结果；核销仍只允许管理员处理待核销订单且不再次扣分。并发取消 / 核销最多一方成功。事务和幂等均未下放给各 repository 自行处理。

## 新旧文件对应与兼容

| 旧文件 / 职责                     | 现位置                                                                                                        | 兼容情况                                                                        |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `app.js` 混合路由、SQL、业务      | `http/`、`services/`、`repositories/`、`composition.js`                                                       | `createApp(db, options)` 保留；不隐式打开日常数据库或监听端口                   |
| `db.js` 连接、表结构、迁移        | `infrastructure/database.js`、`migrations.js`                                                                 | `openDb(file, seed)` 原路径可用                                                 |
| `db.js` 事务                      | `infrastructure/transaction.js`、`unit-of-work.js`                                                            | `transaction(db, fn)` 原路径可用                                                |
| `db.js` 密码处理                  | `infrastructure/password.js`                                                                                  | `hashPassword`、`verifyPassword` 原路径可用                                     |
| `db.js` 积分余额与流水            | `services/points.js`、`repositories/wallet.js`                                                                | `addPoints(db, ...)` 兼容适配                                                   |
| `domain.js` 纯规则                | `domain/travel.js`                                                                                            | 原路径转导出，不影响已有导入                                                    |
| `growth.js` 路由、SQL、徽章       | `http/growth-routes.js`、`services/growth.js`、`repositories/growth.js`、`domain/growth.js`                   | 保留 `BADGES`、`awardBadges`、`installGrowth` 导出；正式入口不重复安装          |
| `moderation.js` 路由、SQL、审计   | `http/moderation-routes.js`、`services/community.js`、`repositories/community.js`                             | 保留 `audit`、`installModeration` 导出；旧 req 参数只在兼容边界解包，不传入服务 |
| `captcha.js` 图片、内存状态、HTTP | `infrastructure/captcha-image.js`、`repositories/captcha.js`、`services/captcha.js`、`http/captcha-routes.js` | 保留 `installCaptcha` 导出                                                      |
| CSV 拼接                          | `http/csv-presenter.js`                                                                                       | 原 `csv.js` 转义工具保留，文件内容和下载头不变                                  |
| `index.js` 服务启动               | 同路径，显式调用 `createServices` 和 `createHttpApp`                                                          | 启动器路径、环境变量、默认端口、演示开关不变                                    |

32 个已有 HTTP 方法 / 路径全部保留，没有新增或删除 API。包括默认演示模式和 `SEED_DEMO=false` 的区别，以及当前的验证码、退出排名、举报、挑战积分奖励行为。静态检查和导入图检查确认旧导入路径可解析，启动器、备份与维护脚本无需修改；维护脚本未执行。

## 实施与验证记录

重构前已保存代码快照和 Git 状态，未复制日常数据库。迁移分为：基础设施与领域规则 → 出行和商城 → 成长与审核 → 认证、验证码、查询导出及统一 HTTP 适配。阶段性 41、50、40、74 项相关测试通过；最终以全部测试为准。用户要求的暂停与继续期间，保留了中间状态。

本次未发现需要改变业务需求的矛盾。例如“成长 GET 补授徽章”“旧注册会话创建顺序”“验证码进程内存”“挑战报名后统计整个活动期限”均按当前代码保留，没有按个人偏好改写业务。

| 验证项                      | 本次实际结果                                                                                                             |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 重构前 `npm test`           | 101 / 101 通过                                                                                                           |
| 重构后 `npm test`           | 128 / 128 通过；保留原 101 项，新增 27 项                                                                                |
| 新增服务单元测试            | 7 项，无 HTTP，可用轻量 repository 替身验证业务判断和调用协调                                                            |
| 新增 repository SQLite 测试 | 7 项，内存及临时文件真实 SQLite，包含关闭重开和跨 repository 回滚                                                        |
| 新增服务 SQLite 事务测试    | 7 项，涵盖兑换与取消中途失败、幂等保存失败、重试、权限隔离、最后库存及一次奖励                                           |
| 架构检查                    | 5 项；HTTP 无 SQL / repository 依赖，服务无 HTTP / SQL / 具体数据库依赖，repository 不开事务，领域独立，导入无环         |
| API 清单兼容                | 1 项，32 个方法 / 路径全部保留且不重复注册                                                                               |
| 重构前后隔离对比            | 76 次接口响应一致、32 个路由一致、24 个 SQLite 表 / 索引定义一致                                                         |
| 生产入口冒烟                | 用临时 SQLite 和本机临时端口启动真实 `index.js --production`，健康检查、静态页、注册会话、空账号状态、成长查询与退出通过 |
| 原文件校验                  | 重构前已有的前端、测试与脚本共 27 个文件 SHA-256 均未变化                                                                |
| `npm run build`             | 已执行，仍在 Vite / esbuild 启动子进程时出现 `spawn EPERM`；与重构前基线相同，不能标记构建通过                           |
| `npm run test:ui`           | 已执行，在启动临时测试服务子进程时出现 `spawn EPERM`；未完成浏览器流程，不沿用历史通过数                                 |
| 完整 `npm run format:check` | 原有 3 个需求文档格式问题仍存在；本次修改文件单独检查通过                                                                |

新增测试文件为 `tests/services-unit.test.js`、`repositories.test.js`、`services-sqlite.test.js`、`architecture.test.js`、`api-contract.test.js`。`npm run test:layers` 可单独运行新增 27 项，`npm run test:architecture` 可单独检查边界。故障回滚使用真实 SQLite trigger 和真实事务验证，未用 Mock 全通过替代数据库验证，也未删减或放宽原测试断言。

对比测试为两份隔离内存库分别执行相同场景，比较状态码、返回字段、错误文字、业务时间、CSV 及所选响应头；订单随机核销码只归一化其随机值。验证码随机图片不比较逐字节内容，核对响应结构并实际解图填写后验证登录。它不是每一种输入的穷举证明。

覆盖率命令已改为递归统计新的后端子目录，并包含原前端请求和日历工具。本次合计行覆盖率 99.35%、分支覆盖率 96.47%、函数覆盖率 99.58%。不包含 React 页面、样式和未被测试加载的启动入口；生产入口另做冒烟检查。覆盖率不能代替结果断言，也不能与重构前不同统计文件范围的数字直接判断质量升降。

原有完整格式检查问题位于 `docs/requirements/week1/catalog.json`、`requirements.md`、`supporting-text.md`，本次不为格式检查改写无关历史材料。用户原有未提交修改、删除的报告文件均保留；没有创建提交或声称已上传。

## 如何继续验证

在你自己的 PowerShell 中进入项目目录后执行：

```powershell
npm test
npm run test:layers
npm run build
npm run test:ui
```

不需要先启动日常服务；测试使用各自的内存库或临时目录。标准构建和 Chrome / Edge 页面流程仍需在允许启动相关子进程的环境中完成，本次没有把备用打包冒充标准构建通过，也没有修改前端或覆盖旧 `dist`。

**此次未连接、修改或部署云服务器；未读取私钥、服务器密码或日常数据库内容。** 云端发布需另行授权，本机重构不会自动同步云端。
