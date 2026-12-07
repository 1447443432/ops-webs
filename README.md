# 运维工具集

提供 HAP 配置文件 Base64 编解码、密码生成、Prometheus 采集配置生成和外部页面入口。同一套工具前端可运行在明道云自定义视图和独立站点中。

## 明道云视图插件

在「运维实施知识库 → 工具站模块配置」中打开插件视图。插件复用明道云应用中的登录身份和「用户与角色」，通过工作表 SDK 读取模块目录。管理员可从「系统配置 → 模块管理」新增、编辑和排序模块。

- 「显示」的模块可在应用内和公开链接访问，「隐藏」的模块仅应用管理员可见、可用。
- 编辑模块时可选择内置图标。已保存的模块还可选本地图片并确认上传，图片写入当前记录的「模块图标附件」字段。
- 填写「规则文档链接」后，工具标题旁显示「规则文档」，点击在新标签页打开。留空时隐藏入口。
- 视图插件可为每个模块填写最多 48 字的简介。简介显示在侧栏工具名下方，留空时收起这一行。
- 内置工具的计算在浏览器完成。密码生成历史保存在当前页面内存中。

部署与维护步骤见 [插件实施手册](docs/HAP_VIEW_PLUGIN_RELEASE.md)，包括明道云视图配置、构建、选择提交、验收和回退。

### 本地构建插件

需要 Node.js 22.13 或以上。首次安装明道云 CLI 时运行 `npm install -g mdye-cli`。从仓库根目录执行以下命令。

```sh
npm test
cd hap-view-plugin
npm ci
mdye build
```

联调时在 `hap-view-plugin/` 运行 `npm start`。命令会启动 `mdye` 调试服务，将它输出的脚本地址加载到明道云视图的「开发调试」。Git 分支用于管理源码，目标视图通过明道云的提交历史选择运行版本。 [明道云视图插件开发文档](https://help.mingdao.com/extensions/developer/view/)

## 独立站点

### 本地运行

需要 Node.js 22.13 或以上。独立站点使用 Node.js 自带的 SQLite，从仓库根目录启动即可。

```powershell
npm run dev
```

默认打开 [本地工具站](http://127.0.0.1:8787/)。空库首次进入管理员初始化页，创建成功后自动登录并启用四个内置模块。

| 操作 | 命令 |
| --- | --- |
| 普通启动 | `npm start` |
| 运行测试 | `npm test` |
| 改用其他端口 | `$env:PORT='8790'; npm run dev` |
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

### Docker 部署

在安装了 Docker 和 Compose 的主机上运行以下命令。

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

经反向代理对外提供 HTTPS 时，把 `OPS_TOOLKIT_PUBLIC_ORIGIN` 设为浏览器访问的源地址，例如 `https://tools.example.com`。代理应保留客户端的 `Host` 和完整请求路径。宿主机上的 Nginx 可在相应 HTTPS 虚拟主机中使用以下配置。

```nginx
location = /ops { return 308 /ops/$is_args$args; }
location /ops/ {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $http_host;
}
```

对外开放前，先通过本机地址完成首任管理员初始化。

### 多语言链接

独立站点链接可附带语言参数。

| 界面语言 | 站点入口 | Compute 解码直达 | 本地和 Docker 解码直达 |
| --- | --- | --- | --- |
| 中文 | `/?lang=zh` | `/?tool=decode&lang=zh` | `/tools/decode?lang=zh` |
| English | `/?lang=en` | `/?tool=decode&lang=en` | `/tools/decode?lang=en` |
| 日本語 | `/?lang=ja` | `/?tool=decode&lang=ja` | `/tools/decode?lang=ja` |

参数缺失或无效时使用中文。通过顶部下拉菜单切换语言后，地址会更新，继续切换工具或刷新时都会沿用该语言。自定义模块名、账号名和工具输入保留原文。

Compute 静态托管通过首页的 `tool` 参数打开指定工具。本地和 Docker 支持普通工具路径及配置的部署前缀。旧链接 `/?lang=en#/tools/decode` 和 `/#/tools/decode?lang=en` 仍可访问，打开后会转换为当前环境的链接格式。

## 数据源与文档

| 运行方式 | 数据源 | 参考 |
| --- | --- | --- |
| 明道云视图插件 | 工作表中的模块记录，角色由 HAP 管理 | [插件设计](docs/HAP_VIEW_PLUGIN_DESIGN.md) · [插件实施手册](docs/HAP_VIEW_PLUGIN_RELEASE.md) |
| 独立站点 | 本地 SQLite 或 Docker 数据卷，站点管理账号 | [独立站点开发方案](docs/DEVELOPMENT_PLAN.md) |
| 已有 HAP Compute 站点 | 通过 `module-config` 连接读写工作表，沿用站点账号流程 | [Compute 接入与验收](docs/HAP_WORKSHEET_SCHEMA.md#compute-接入与验收) |

- [工作表字段清单](docs/HAP_WORKSHEET_SCHEMA.md)
- [实施记录](docs/IMPLEMENTATION_LOG.md)
- [问题与界面优化记录](docs/issues/index.html)
