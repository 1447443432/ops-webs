# 运维工具集

提供配置文件 Base64 编解码、密码生成、Prometheus 采集配置生成和外部页面入口。管理员可维护模块、站点账号和密码策略。

## 本地运行

需要 Node.js 22.13 或以上。项目无需安装第三方依赖。

```powershell
npm run dev
```

默认打开 [本地工具站](http://127.0.0.1:8787/)。空库首次进入管理员初始化页，创建成功后自动登录并启用四个内置模块。

| 操作 | 命令 |
| --- | --- |
| 普通启动 | `npm start` |
| 运行测试 | `npm test` |
| 改用其他端口 | `$env:PORT='8788'; npm run dev` |
| 使用独立的临时数据库 | `$env:OPS_TOOLKIT_DB=':memory:'; npm run dev` |
| 关闭自动打开浏览器 | `$env:OPS_TOOLKIT_OPEN='0'; npm run dev` |

默认数据库位于 `.local/ops-toolkit.sqlite`。PowerShell 中设置的环境变量对当前终端持续有效，另开终端即可使用默认设置。

### 配置子路径

默认挂载在 `/`。也可配置成 `/ops/` 或 `/internal/ops/`。

```powershell
$env:OPS_TOOLKIT_BASE_PATH='/ops'
npm run dev
```

站点会打开 `http://127.0.0.1:8787/ops/`。例如 `/ops/tools/decode?lang=ja` 是日文解码工具的直达链接。页面、资源、API 和站点会话均使用该前缀。改变挂载路径后需重新登录。

## Docker 部署

在安装了 Docker 和 Compose 的主机上运行：

```sh
docker compose up -d --build
docker compose logs -f ops-toolkit
```

默认地址为 `http://127.0.0.1:8787/`，宿主机端口只发布到本机。SQLite 数据库保存在 Compose 命名卷 `ops-toolkit-data` 中，更新或重建容器可继续使用原数据。

要挂载到子路径，可在项目根目录创建 `.env`，然后重新运行 `docker compose up -d --build`。

```dotenv
OPS_TOOLKIT_BASE_PATH=/ops
OPS_TOOLKIT_HOST_PORT=8787
```

经反向代理对外提供 HTTPS 时，把 `OPS_TOOLKIT_PUBLIC_ORIGIN` 设为浏览器访问的源地址，例如 `https://tools.example.com`。代理应保留客户端的 `Host` 和完整请求路径。以宿主机上的 Nginx 为例，可在相应 HTTPS 虚拟主机中配置：

```nginx
location = /ops { return 308 /ops/$is_args$args; }
location /ops/ {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $http_host;
}
```

对外开放前，先通过本机地址完成首任管理员初始化。容器独立运行 SQLite 数据源。Compute 托管仍使用它的工作表连接。

## 多语言链接

文档引用时，在站点地址或工具路径末尾加语言参数。

| 界面语言 | 站点入口 | Base64 解码直达 |
| --- | --- | --- |
| 中文 | `/?lang=zh` | `/tools/decode?lang=zh` |
| English | `/?lang=en` | `/tools/decode?lang=en` |
| 日本語 | `/?lang=ja` | `/tools/decode?lang=ja` |

参数缺失或无效时使用中文。通过顶部下拉菜单切换语言后，地址会更新，继续切换工具或刷新时都会沿用该语言。自定义模块名、账号名和工具输入保留原文。

本地开发服务已支持普通工具路径。旧链接 `/?lang=en#/tools/decode` 和 `/#/tools/decode?lang=en` 仍可访问。Compute 静态托管如果尚未配置路由回退，请继续使用 `/?lang=en#/tools/decode`。启用普通路径时需将站点页面路由回退到 `index.html`，并在该文件的 `<html>` 元素上设置 `data-routing="path"`。

## 选择数据源

| 使用场景 | 数据源 | 如何进入 |
| --- | --- | --- |
| 本地开发和调试 | SQLite | 在仓库根目录运行 `npm run dev` 或 `npm start` |
| Docker 自托管 | SQLite 命名卷 | 在仓库根目录运行 `docker compose up -d --build` |
| 在线预览和正式运行 | 明道云工作表 | 在 HAP Compute 发布前端和两个函数，并通过 `module-config` 授权访问已有工作表 |

数据源由服务端运行环境决定。进入本地地址或 Compute 地址即可使用对应数据源。两边的账号、模块和策略各自保存，切换入口不会迁移数据。

## 明道云工作表与图标

沿用「运维实施知识库 / 工具站模块配置 / 全部视图」。同一张表通过「记录类型」区分模块、账号和系统配置。图标配置随模块记录保存。

| 字段 | 类型 | 值 |
| --- | --- | --- |
| 模块图标 | 可空的多行文本，字符上限至少 16,000 | 空值使用默认图标，内置图标保存标识，自定义图标保存 PNG 缩略图 |

管理员在「站点管理 → 模块管理」新增或编辑模块，展开「图标」，即可在默认、内置和自定义图标之间切换。自定义上传支持 PNG、JPG、WebP 和 ICO，原图最大 2 MB，宽高上限均为 4096 像素。浏览器生成带透明背景的 PNG 缩略图，预览和最终保存使用同一张图。

这项功能新增一个字段即可。当前 Compute 的工作表写入组件只支持引用已有附件，网站上传文件无法直接写入附件字段。需要留存可下载的原图时，再评估启用一个限传单文件的附件字段和对应上传权限。

### 启用线上图标

1. 在工作表添加「模块图标」，设为可选多行文本，获取实际字段 ID。
2. 将字段 ID 纳入 Compute `module-config` 连接在 `/api/site` 的读取、新增和修改授权，沿用关闭工作流的设置。
3. 运行 `npm run prepare:hap`。将生成的 `functions/site/module-icons.cjs` 随 `/api/site` 一起打包，在该函数设置 `HAP_MODULE_ICON_FIELD_ID` 为已授权的字段 ID。连接组件和授权范围由平台生成。
4. 发布预览，分别验证内置图标、ICO 上传和恢复默认图标。刷新页面并在工作表核对该模块的字段值。

配置完成前，模块使用默认图标，管理弹窗会提示图标存储尚未启用。

更多数据字段和接口约定见 [开发方案](docs/DEVELOPMENT_PLAN.md)，交接和发布记录见 [实施记录](docs/IMPLEMENTATION_LOG.md)。
