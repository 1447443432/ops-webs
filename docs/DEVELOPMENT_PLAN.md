# 运维工具集（站点账号版）开发方案

本文用于开发交接，记录已采用的实现方案。业务范围以平台注入的已确认需求（`requirementVersion=1`）和 HAP 字段元数据为准。交接状态、历史问题和发布流程见[实施记录](IMPLEMENTATION_LOG.md)。

## 本地 SQLite 调试版

在项目根目录使用 Node.js 22.13 或更新版本启动。项目无须安装第三方依赖。

```powershell
npm run dev
```

开发服务启动后会在默认浏览器打开[本地工具站](http://127.0.0.1:8787/)。空库首次访问时只显示管理员初始化页。提交表单后，服务在同一 SQLite 事务中创建管理员并写入四个默认模块，自动登录进入工具页。普通登录页收起左侧导航，访客可以通过「返回工具」访问四个内置工具。

- `npm run dev` 会在后端代码变化时重启服务，浏览器只在首次启动时打开。修改前端资源后刷新浏览器即可。用 `OPS_TOOLKIT_OPEN=0` 禁用自动打开，也可以用 `npm start` 普通启动。
- `dev-server.cjs` 只监听 `127.0.0.1`，同源提供前端、平台静态依赖及两个 API。账号、模块、策略和签名密钥由 `node:sqlite` 保存在 `.local/ops-toolkit.sqlite`，同时从 Git 排除。已有启用的管理员且模块表为空的旧库会在启动时补齐内置模块，已有模块配置会保留。用环境变量 `PORT` 改端口，`OPS_TOOLKIT_DB` 改数据库路径，值为 `:memory:` 时每次启动均为空库。
- `functions/auth/app.js` 为根据现有 API、HAP 字段和交接合同重新实现的账号服务。新建账号使用 scrypt 哈希，重置或修改密码会使旧会话在本地入口失效。HAP 工作表和真实账号数据保持独立，本地版从空 SQLite 库开始。
- 本地库在 `site_setup` 中独立记录首任管理员的账号记录 ID。任何管理员都不能停用该账号或撤销它的管理员权限。手动从 `records` 删除该账号后，站点回到初始化页。重新创建首任管理员后，其他账号可以用原密码登录，已有模块和密码策略继续使用，旧会话失效。
- 首次启动旧版 SQLite 库时，按写入顺序选取最早仍启用的管理员作为首任。完成登记后，首任记录被移除时不会自动提升其他管理员。
- 运行 `npm test` 可验证管理员初始化、模块初始化、权限、密码策略、重置密码、强制改密、登录限流及 SQLite 重启持久化。

## 站点与访问控制

- 站点采用 `static-web-v1` 单页应用，配套两个 Node.js 22 HTTP 函数，入口为 `/api/auth` 和 `/api/site`。
- 平台访问模式为 `accessMode=public`。访客可使用标为显示的内置工具。`GET /api/site/modules/public` 仅返回这些内置工具的标识。登录用户通过 `GET /api/site/modules` 获取模块，隐藏模块只返回给管理员。
- 顶部提供主题、语言和账号入口。支持中文、英文、日文。本地使用 `/tools/decode?lang=en` 一类普通路径，旧的 hash 链接兼容读取，并转换为本地普通路径。没有页面路由回退的静态托管仍使用 hash。语言切换仅影响界面文案，模块名和账号名保留原值。

## 源码布局

以下路径相对于平台站点源码目录 `websites/<websiteId>/`。

| 路径 | 职责 |
| --- | --- |
| `frontend/index.html`、`styles.css`、`favicon.png` | 页面入口、内置工具与扩展面板、样式和图标。发布时冻结整个 `frontend/` 目录 |
| `frontend/app.js`、`theme-init.js`、`i18n.js` | 工具交互、面板切换、平台访问策略引导、主题和工具界面文案。首屏主题按系统偏好初始化 |
| `frontend/tools-core.js` | 四个工具的纯计算逻辑，通过 UMD 暴露为 `OpsTools` |
| `frontend/site-auth.js` | 会话、登录、初始化管理员、修改密码、模块导航、路由和账号文案 |
| `frontend/site-admin.js` | 模块管理、账号管理和系统配置 |
| `functions/auth/app.js` | 会话、账号、密码策略和管理员账号管理 |
| `functions/site/app.js` | 模块读取、新增、修改、排序和初始化 |
| `tests/` | 通过 fake HAP 和模拟请求、响应进行本地测试 |

## HAP 数据与接口约定

只使用「运维实施知识库 / 工具站模块配置 / 全部视图」，允许读取、新增和修改记录。应用没有删除接口，写入时关闭工作流。

现有 15 个字段按用途分布如下。新增的「模块图标」只用于模块记录。

| 用途 | 字段 |
| --- | --- |
| 共用 | 记录类型、模块名称（也用作记录标题） |
| 模块配置 | 内置标识、是否显示、排序号、打开方式、外部链接、模块图标（待授权）。旧字段「是否锁定」保留在原表 |
| 站点账号 | 账号、密码哈希、密码盐、是否启用、是否管理员、需改密标记 |
| 系统配置 | 密码策略字段保存对应配置值，模块名称标识配置项 |

| 单选字段 | 选项标签 |
| --- | --- |
| 记录类型 | 模块配置、站点账号、系统配置 |
| 是否显示 | 显示、隐藏 |
| 打开方式 | 内嵌页面、新窗口打开、外部链接跳转 |

- 字段 ID 采用已确认需求 `requirements.HapConnections.fieldIds`，选项 key 采用平台元数据。读取兼容 key、label 和类似 `[{value:'显示'}]` 的 DTO，写入始终使用 key。
- 账号记录写入占位「是否显示=隐藏」「打开方式=内嵌页面」。新增账号和初始化管理员同时写入「模块名称=账号名」，用于 HAP 记录标题，账号业务值仍存于「账号」字段。
- 使用平台构建生成的 `mingo_hap_read.cjs` 调用 `queryRows(alias, {pageIndex, pageSize})`、`createRow` 和 `updateRow`。查询结果包含 `rows` 和 `recordIds`。查询每页 200 条，最多读取 4,000 条，记录类型由服务端本地筛选。
- HAP 读失败返回 `502 hap_unavailable`。写入结果未知返回 `502 write_result_unknown`，界面提示刷新核对并避免重复提交，写入流程不自动重试。
- 通用状态码为 `401` 未登录、`403` 非管理员、`400` 参数错误（附 `field`）、`404` 目标不存在、`409` 状态冲突。接口和日志只使用安全的错误文案，避免泄露密码哈希、盐、Cookie 和签名密钥。

### 工作表存储模块图标

线上已经通过 `module-config` 连接使用工作表存储模块、账号和站点配置，本地仍使用 SQLite。线上图标需要在现有工作表新增一个可选的「模块图标」多行文本字段。每个模块将图标和其他配置写到同一条记录。内置图标存标识，自定义图标存 Base64 PNG 缩略图，空值沿用模块默认图标。原图只在浏览器解码。上传支持 PNG、JPG、WebP 和 ICO，限 2 MB，宽高均不超过 4096 像素。

1. 在「运维实施知识库 / 工具站模块配置」添加「模块图标」，把它设为可选的多行文本。不要设置低于 16,000 字符的长度上限。先在预览所用工作表中核对字段类型和实际 ID。
2. 更新并确认 Compute 的 `module-config` 连接授权，将实际字段 ID 纳入 `/api/site` 的读、新增、修改范围。用平台生成的连接组件，按现有配置关闭工作流。
3. 打包前运行 `npm run prepare:hap`，将生成的 `functions/site/module-icons.cjs` 一并纳入 `/api/site` 函数包。为该函数设置 `HAP_MODULE_ICON_FIELD_ID` 为已批准的实际字段 ID。配置未就绪时，模块仍显示默认图标，管理弹窗显示提示。
4. 在预览中新增模块，分别保存内置图标、上传 ICO、恢复默认图标。刷新页面并在工作表核对对应字段。SQLite 已有配置可以继续本地使用，如需同步到线上，可为对应模块重新选图标。

浏览器优先生成 64 × 64 PNG，超过 16,000 字符时缩至 48 × 48，以适配当前 HAP 读取组件对普通文本字段的 16 KiB 限制。

当前仅保留图标缩略图。工作表附件写入适配器只可复用已授权记录中的已有附件。若后续需要存放原始图片，待目标环境具备网站上传附件的能力后再引入单文件附件字段。

## 账号与会话

以下路由以 `/api/auth` 为前缀。

| 路由 | 行为 |
| --- | --- |
| `GET /session` | 校验签名 Cookie、账号存在性、记录类型和启用状态，返回 `initAvailable` 与 `serviceAvailable` 等状态。初始化仅在没有启用的管理员且当前未登录时开放 |
| `POST /login` | 用 scrypt 验证密码，并兼容 PBKDF2 格式。账号不存在或密码错误返回统一的 `401`。只有密码正确时，停用账号才返回 `403 account_disabled`。同账号 5 次失败锁 5 分钟，期间返回 `429`。限流状态保存在进程内，重启后失效 |
| `POST /logout` | 清除 Cookie。当前无服务端会话撤销列表 |
| `GET /policy` | 公开读取 `password-policy` 系统配置记录的「密码策略」JSON。返回 `minLength`、`maxLength`、`requireLetter`、`requireDigit`、`requireSymbol`、`isDefault`。配置缺失或非法时回落为 8–64 位，至少包含字母和数字 |
| `POST /password` | 登录后修改密码，成功后清除 Cookie 并要求重新登录 |
| `GET/POST /admin/accounts`、`POST /admin/accounts/update`、`POST /admin/reset-password`、`POST /admin/policy` | 管理员列出、新增、更新账号、重置密码和保存密码策略。保留最后一个启用管理员的保护 |
| `POST /admin/init` | 未登录且没有启用的管理员时可初始化首个管理员，其他情况下返回 `409` |

会话 token 使用 HMAC-SHA256 签名。Cookie 设置 `HttpOnly`、`SameSite=Lax` 和 `Secure`，仅在 `remember=true` 时设置 7 天 `Max-Age`。

签名密钥优先读取至少 32 字符的 `SESSION_SIGNING_KEY` 或 `MINGO_SESSION_SECRET`。平台未下发可用变量时，登录流程会将随机密钥写入系统配置记录 `session-signing-key` 的「密码策略」字段。该记录被删除后，下次登录会生成新密钥，旧 Cookie 随之失效。有表访问权限的 HAP 用户可以查看哈希、盐和这条密钥记录。平台支持专用密钥变量后，可迁移到变量并清理旧记录。

## 模块管理

- `GET /api/site/modules` 要求登录，只返回模块配置记录，按排序号和 `rowId` 升序排列。
- 新增模块时名称和打开方式必填。外部模块需填写完整 HTTP(S) 地址，使用内嵌方式的内置工具可留空。内置标识重复返回 `409`，模块默认显示。排序号留空时由服务端取现有模块（含隐藏模块）的最大排序号加 1，也可手动填写。
- 管理员变更已有模块的显示状态时，列表开关和编辑弹窗都会二次确认。服务端继续校验管理员权限。隐藏最后一个可见模块会返回 `409`。旧版锁定值已退出可见性规则。
- 排序支持用 `{rowId,direction}` 交换相邻模块，或用 `{orderedRowIds}` 重写排序号。部分失败逐条返回结果。
- 仅在模块配置为零条时允许初始化，按顺序建立 `base64-encode`、`base64-decode`、`password-generator`、`prometheus-config`。已有配置返回 `409`。

## 前端接入与工具约定

- `app.js` 用平台的 `/mingo_auth_client.js` 执行 `bootstrapSiteAccess`。`__siteBootstrap` 在 `startApp()` 前加载会话和模块并渲染导航，`__afterAppStart` 随后绑定路由。`__refreshAuthUI` 在会话或语言变化时刷新账号视图，`__onToolSelected` 在选择工具后同步 hash 和外部模块内容。
- 路由涵盖 `#/tools/<tool|ext:rowId>`、`#/login`、`#/password`、`#/admin`，守卫处理访客、管理员权限和强制改密。内置标识与工具路由名由路由层映射。登录后模块配置为零条时展示四个默认工具，管理员同时可见初始化入口。
- 面板名为 `encode`、`decode`、`password`、`prometheus`、`external`、`login`、`account-password`、`admin`、`empty`。改密视图固定使用 `account-password`。
- 管理页由 `window.__renderAdmin(host, ctx)` 渲染，加载对应数据，写入后刷新列表和导航。账号文案由 `site-auth.js` 的 `EXTRA` 管理，管理页通过 `window.__siteT(key)` 复用。
- 外部模块可在 iframe 内嵌、在新标签页打开或在当前标签页跳转。目标站限制 iframe 时，内嵌面板提供「在新窗口打开」入口。
- 编码器输出 `config.yaml` 行，格式为 `ENV_SERVICE_CONFIG_<后缀>: "<Base64(路径)>:<Base64(内容)>"`。后缀取路径最后两段用下划线连接，将非字母数字转换为下划线并大写。例如 `/usr/local/.../integrate/appextensions.json` 对应 `ENV_SERVICE_CONFIG_INTEGRATE_APPEXTENSIONS_JSON`。解码器兼容冒号赋值、等号赋值、纯 Base64 和外层引号。
