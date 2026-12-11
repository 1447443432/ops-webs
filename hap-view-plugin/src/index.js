import { api, apis, config, env, utils } from "mdye";
import siteHtml from "!!raw-loader!../../frontend/index.html";
import "../../frontend/styles.css";
import "./styles.css";
import worksheetToolkit from "./worksheet.mjs";
import serviceToolkit from "./service.mjs";

const site = new DOMParser().parseFromString(siteHtml, "text/html");
site.body.querySelectorAll("script").forEach((script) => script.remove());
document.querySelector("#app").replaceChildren(...site.body.childNodes);
document.documentElement.dataset.theme = "light";
let storage;
try { storage = window.sessionStorage; } catch (_) {}
const plugin = typeof env?.siteBaseUrl === "string" && env.siteBaseUrl.trim()
  ? serviceToolkit(env.siteBaseUrl)
  : worksheetToolkit(config, api, env, storage, utils, apis.qiniu);
const navigationKey = config?.viewId && "ops-toolkit:navigation:" +
  [config.worksheetId, config.viewId, config.currentAccount?.accountId || "public"].join(":");
plugin.navigation = {
  read() {
    try { return navigationKey && JSON.parse(storage?.getItem(navigationKey)); } catch (_) { return null; }
  },
  save(state) {
    try { if (navigationKey) storage?.setItem(navigationKey, JSON.stringify(state)); } catch (_) {}
  }
};
window.__opsToolkitPlugin = plugin;
window.I18N = require("../../frontend/i18n.js");
window.OpsTools = require("../../frontend/tools-core.js");
window.ConfigText = require("../../frontend/config-text.js");
window.OpsConfigEditor = require("../../frontend/config-editor-runtime.js");
require("../../frontend/config-editor.js");
window.ModuleIcons = require("../../frontend/module-icons.js");
require("../../frontend/theme-init.js");
require("../../frontend/site-auth.js");
require("../../frontend/site-admin.js");
require("../../frontend/app.js");
