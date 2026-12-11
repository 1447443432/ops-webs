# 项目协作约定

## Web 与 HAP 插件验收

`frontend/` 同时由独立 Web 站点和 HAP 视图插件使用。修改共用界面后，核对 Web 页面和插件构建，并分别检查插件的应用内视图与公开分享视图。

核对插件功能时，以 HAP 工作表适配器和视图配置为准。模块简介、规则文档链接、附件及 HAP 角色权限按插件入口验收。验收时区分本地构建与线上正在使用的版本。

## HAP 插件发布

按 [ops-toolkit-plugin-release](.agents/skills/ops-toolkit-plugin-release/SKILL.md) 处理上传、应用到视图和组织发布。在切换线上视图或发布到组织前，列出本次提交、版本号和发布说明，请用户确认。

## Git 推送

收到本项目的 Git 推送请求时，将同一批改动更新到以下两个仓库。

| 仓库 | Git 地址 | 目标分支 |
| --- | --- | --- |
| GitHub `origin` | `https://github.com/1447443432/ops-webs.git` | `plugin-dev` |
| 明道云 GitLab | `git@sourcecode.mingdao.net:private-ops/ops-tools-web.git` | `main` |

本地开发分支为 `plugin-dev`。推送前核对两个远端分支的最新提交。GitLab 的 `main` 保留了独立的仓库初始化历史。需要合并时，以远端最新的 `main` 为基线纳入本次改动，保留远端已有改动，再执行普通推送。

推送后分别核对两个目标分支实际指向的提交。
