import { uploadIconAttachment } from "./icon-upload.mjs";

const worksheet = "6b0956e6c6718e4e9eb1d585";
const toolkitView = "6b0d07ecb5764daa73deed16";
const managementView = "6b0956e6c6718e4e9eb1d589";
const fields = {
  name: "6b0956e69d68901ba4a192db", key: "6b0957bdc6718e4e9eb1d77e",
  visible: "6b0957bdc6718e4e9eb1d77f", sort: "6b0956e69d68901ba4a192e0",
  mode: "6b0957bdc6718e4e9eb1d780", url: "6b0956e69d68901ba4a192de",
  documentation: "6b0e5be15249743bc64557c9", description: "6b168a42c155ae3ec84c64d6",
  type: "6b0957bdc6718e4e9eb1d77d", icon: "6b0956e69d68901ba4a192df",
  iconAttachment: "6b0957bdc6718e4e9eb1d781",
  policy: "6b0957bdc6718e4e9eb1d784"
};
const publicNames = { name: "模块名称", key: "内置标识", visible: "是否显示", sort: "排序号",
  icon: "内置图标标识", documentation: "规则文档链接", description: "模块简介" };
const sharedBuiltinKeys = ["base64-encode", "base64-decode", "password-generator"];
const builtinKeys = [...sharedBuiltinKeys, "prometheus-config"];
const modes = new Map([["iframe", "embed"], ["newWindow", "new_window"], ["external", "external_link"]]);
const defaults = { minLength: 8, maxLength: 64, requireLetter: true, requireDigit: true, requireSymbol: false };
const descriptionLimit = 48;

function policyValues(body) {
  if (!body || !Number.isInteger(body.minLength) || !Number.isInteger(body.maxLength) ||
      body.minLength < 8 || body.maxLength > 64 || body.minLength > body.maxLength ||
      !["requireLetter", "requireDigit", "requireSymbol"].every((field) => typeof body[field] === "boolean")) return null;
  return Object.fromEntries(Object.keys(defaults).map((field) => [field, body[field]]));
}

function option(value) {
  if (Array.isArray(value)) return value[0];
  try { return JSON.parse(value)?.[0]; } catch (_) { return undefined; }
}

function fail(code, status) {
  throw Object.assign(new Error(code), { code, status });
}

function webUrl(value) {
  try {
    const url = new URL(value);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch (_) { /* Empty and invalid links have no destination. */ }
  return "";
}

function imageAttachmentUrl(value) {
  try {
    const files = typeof value === "string" ? JSON.parse(value) : value;
    if (!Array.isArray(files)) return "";
    for (const file of files) {
      const name = file?.original_file_name || file?.originalFilename || file?.fileExt || file?.ext || file?.fileName || file?.name || "";
      if (file?.is_delete || file?.allow_view === false) continue;
      const source = file?.preview_url || file?.previewUrl || file?.url || file?.downloadUrl || file?.DownloadUrl;
      if (!source || !URL.canParse(source)) continue;
      const url = new URL(source);
      if (url.protocol === "https:" && !url.username && !url.password &&
          (/\.(ico|png|jpe?g|webp)$/i.test(name) || /^(ico|png|jpe?g|webp)$/i.test(name) ||
           (!name && /\.(ico|png|jpe?g|webp)$/i.test(url.pathname)))) return url.href;
    }
  } catch (_) {}
  return "";
}

export default function worksheetToolkit(config, api, env = {}, storage, utils = {}, attachmentApi = {}) {
  const { appId, projectId, worksheetId, viewId, currentAccount, shareState, controls = [] } = config;
  const publicView = env.audience === "public";
  const internal = !publicView && worksheetId === worksheet && Boolean(currentAccount?.accountId) &&
    !Object.keys(shareState || {}).length;
  // This view is filtered on the HAP server to module_config + show.
  const sharedToolkit = worksheetId === worksheet && viewId === toolkitView && !internal;
  const sessionKey = "ops-toolkit:logged-out:" + worksheetId + ":" + viewId + ":" + currentAccount?.accountId;
  let signedIn = internal;
  try { if (internal && storage?.getItem(sessionKey)) signedIn = false; } catch (_) {}
  const admin = () => signedIn && config.isCharge === true;
  const publicAllowed = publicView && worksheetId !== worksheet && !controls.some(({ controlName }) =>
    ["账号", "密码哈希", "密码盐", "密码策略", "明道云绑定标识"].includes(controlName));
  const columns = publicAllowed ? Object.fromEntries(Object.entries(publicNames).map(([key, name]) =>
    [key, controls.find(({ controlName }) => name === controlName)?.controlId])) : fields;
  const show = publicAllowed ? controls.find(({ controlId }) => controlId === columns.visible)?.options
    ?.find(({ value }) => value === "显示")?.key : "show";
  const filter = (controlId, value) => ({ controlId, dataType: 9, spliceType: 1, filterType: 2, values: [value] });
  let pendingWrite = Promise.resolve();
  const adminView = () => viewId === toolkitView ? managementView : viewId;

  async function modules() {
    if ((!internal && !publicAllowed && !sharedToolkit) || !viewId || !show || !columns.name || !columns.key ||
        typeof api.getFilterRows !== "function") fail("worksheet_unavailable", 503);
    const filterControls = internal || sharedToolkit ? [filter(fields.type, "module_config")] : [];
    const isAdmin = admin();
    if (!isAdmin) filterControls.push(filter(columns.visible, show));
    const items = new Map();
    const pageSize = 50;
    for (let pageIndex = 1; pageIndex <= 80; pageIndex++) {
      const result = await api.getFilterRows({ worksheetId, viewId: isAdmin ? adminView() : viewId, pageIndex, pageSize, filterControls });
      if (result?.resultCode !== 1 || !Array.isArray(result.data)) fail("worksheet_unavailable", 503);
      for (const row of result.data) {
        if ((internal || sharedToolkit) && option(row[fields.type]) !== "module_config") continue;
        const visibility = option(row[columns.visible]);
        if (visibility !== show && !(isAdmin && visibility === "hide")) continue;
        const key = String(row[columns.key] || "").trim();
        const externalUrl = internal || sharedToolkit ? webUrl(row[fields.url]) : "";
        if (!row.rowid || (publicAllowed && !builtinKeys.includes(key)) ||
            (sharedToolkit && !builtinKeys.includes(key) && !externalUrl)) continue;
        const mode = [...modes].find(([, value]) => value === option(row[fields.mode]))?.[0] || "iframe";
        const description = row[columns.description];
        items.set(row.rowid, {
          rowId: row.rowid, key, name: String(row[columns.name] || "").trim(), visible: visibility === show,
          sortOrder: row[columns.sort] === "" || row[columns.sort] == null ? null : Number(row[columns.sort]),
          openMode: mode, externalUrl,
          description: typeof description === "string" ? description.trim() : "",
          documentationUrl: columns.documentation ? webUrl(row[columns.documentation]) : "",
          icon: String(row[columns.icon] || ""),
          iconAttachmentUrl: columns.iconAttachment ? imageAttachmentUrl(row[columns.iconAttachment]) : ""
        });
      }
      if (result.data.length < pageSize || pageIndex * pageSize >= result.count) {
        return [...items.values()].sort((a, b) => (a.sortOrder ?? Infinity) - (b.sortOrder ?? Infinity) || a.rowId.localeCompare(b.rowId));
      }
    }
    fail("worksheet_unavailable", 503);
  }

  async function write(values, rowId) {
    if (!admin()) fail("worksheet_permission", 403);
    const cells = values.map(([field, type, value]) => ({
      controlId: fields[field], type, value: type === 9 ? JSON.stringify([value]) : String(value)
    }));
    const result = rowId
      ? await api.updateWorksheetRow({ appId, worksheetId, viewId: adminView(), rowId, newOldControl: cells })
      : await api.addWorksheetRow({ appId, worksheetId, viewId: adminView(), receiveControls: cells });
    if (result !== true && result?.resultCode !== 1 && result?.resultCode !== true && !result?.rowid && !result?.data?.rowid) {
      fail("worksheet_write_failed", 409);
    }
  }

  async function policyRecord() {
    const condition = { ...filter(fields.name, "password-policy"), dataType: 2 };
    const result = await api.getFilterRows({
      worksheetId, viewId: adminView(), pageIndex: 1, pageSize: 2,
      filterControls: [filter(fields.type, "system_config"), condition]
    });
    if (result?.resultCode !== 1 || !Array.isArray(result.data) ||
        result.count > 1 || result.data.length > 1 || result.data.some((row) =>
          !row.rowid || option(row[fields.type]) !== "system_config" || row[fields.name] !== "password-policy")) {
      fail("worksheet_unavailable", 503);
    }
    return result.data[0];
  }

  async function savePolicy(body) {
    const policy = policyValues(body);
    if (!policy) fail("invalid_parameter", 400);
    const current = await policyRecord();
    const values = [["policy", 2, JSON.stringify(policy)]];
    if (!current) values.push(["name", 2, "password-policy"], ["type", 9, "system_config"],
      ["visible", 9, "hide"], ["mode", 9, "embed"]);
    await write(values, current?.rowid);
    return { ok: true };
  }

  async function save(path, body) {
    const list = await modules();
    if (path.endsWith("/init")) {
      if (list.length) fail("modules_exist", 409);
      for (const [index, key] of builtinKeys.entries()) {
        await write([["type", 9, "module_config"], ["name", 2, key], ["key", 2, key],
          ["visible", 9, "show"], ["mode", 9, "embed"], ["sort", 6, index + 1]]);
      }
      return { ok: true };
    }
    const creating = path.endsWith("/create");
    const index = list.findIndex(({ rowId }) => rowId === body.rowId);
    const current = list[index];
    if (!creating && !current) fail("not_found", 404);
    if (path.endsWith("/reorder")) {
      if (!["up", "down"].includes(body.direction)) fail("invalid_parameter", 400);
      const next = index + (body.direction === "up" ? -1 : 1);
      if (!list[next]) return { ok: true };
      [list[next], list[index]] = [list[index], list[next]];
      for (const [position, module] of list.entries()) {
        if (module.sortOrder !== position + 1) await write([["sort", 6, position + 1]], module.rowId);
      }
      return { ok: true };
    }
    const next = { name: "", key: "", sortOrder: null, visible: true, openMode: "iframe", externalUrl: "", ...current, ...body };
    if (typeof next.name !== "string" || !next.name.trim() || typeof next.key !== "string" ||
        !modes.has(next.openMode) || typeof next.visible !== "boolean") fail("invalid_parameter", 400);
    const key = next.key.trim();
    if (key && list.some((item) => item.rowId !== current?.rowId && item.key.toLowerCase() === key.toLowerCase())) fail("module_key_exists", 409);
    if (!next.visible && !list.some((item) => item.rowId !== current?.rowId && item.visible)) fail("last_visible_module", 409);
    if ((next.externalUrl || next.openMode !== "iframe" || !builtinKeys.includes(key)) && !webUrl(next.externalUrl)) {
      fail("invalid_parameter", 400);
    }
    const sort = next.sortOrder ?? (Math.max(0, ...list.map((item) => item.sortOrder || 0)) + 1);
    if (!Number.isInteger(sort) || sort < 0 || sort > 1000000) fail("invalid_parameter", 400);
    const values = [["name", 2, next.name.trim()], ["key", 2, key], ["visible", 9, next.visible ? "show" : "hide"],
      ["sort", 6, sort], ["mode", 9, modes.get(next.openMode)], ["url", 2, next.externalUrl]];
    if (Object.hasOwn(body, "icon")) {
      if (body.icon !== "" && !moduleIcons.keys.includes(body.icon)) fail("invalid_parameter", 400);
      values.push(["icon", 2, body.icon]);
    }
    if (Object.hasOwn(body, "documentationUrl")) {
      if (typeof body.documentationUrl !== "string" || body.documentationUrl.length > 2000) fail("invalid_parameter", 400);
      const value = body.documentationUrl.trim();
      const url = webUrl(value);
      if (value && (!/^https?:\/\//i.test(value) || !url || url.length > 2000)) fail("invalid_parameter", 400);
      values.push(["documentation", 2, url]);
    }
    if (Object.hasOwn(body, "description")) {
      if (typeof body.description !== "string") fail("invalid_parameter", 400);
      const description = body.description.trim();
      if (description.length > descriptionLimit || /[\r\n]/.test(description)) fail("invalid_parameter", 400);
      values.push(["description", 2, description]);
    }
    if (creating) values.push(["type", 9, "module_config"]);
    await write(values, current?.rowId);
    return { ok: true };
  }

  return {
    nativeWorksheet: true,
    internal,
    uploadModuleIcon: internal && typeof attachmentApi.getUploadToken === "function" ? (recordId, file) => {
      const operation = pendingWrite.then(async () => {
        if (!admin() || !recordId) fail("worksheet_permission", 403);
        if (!(await modules()).some((module) => module.rowId === recordId)) fail("not_found", 404);
        if (!admin()) fail("worksheet_permission", 403);
        const attachment = await uploadIconAttachment(file, { appId, projectId, worksheetId }, attachmentApi.getUploadToken);
        await write([["iconAttachment", 14, JSON.stringify(attachment)]], recordId);
      });
      pendingWrite = operation.catch(() => {});
      return operation;
    } : undefined,
    openModuleAttachments: internal && typeof utils.openRecordInfo === "function" ? async (recordId) => {
      if (!admin() || !recordId) fail("worksheet_permission", 403);
      if (!(await modules()).some((module) => module.rowId === recordId)) fail("not_found", 404);
      if (!admin()) fail("worksheet_permission", 403);
      return utils.openRecordInfo({ appId, worksheetId, viewId: adminView(), recordId });
    } : undefined,
    async request(path, method, body) {
      if (method === "GET") {
        if (path === "/api/auth/session") return { loggedIn: signedIn, account: signedIn ? currentAccount.fullname : null, isAdmin: admin(), serviceAvailable: true };
        if (path === "/api/site/modules/public") {
          const list = await modules();
          if (sharedToolkit) return { modules: list };
          const builtins = list.filter(({ visible, key }) => visible && builtinKeys.includes(key));
          if (builtins.some(({ description, documentationUrl }) => description || (publicAllowed && documentationUrl))) {
            return { modules: builtins.map(({ key, description, documentationUrl }) => ({
              rowId: "builtin-" + key, key, visible: true, documentationUrl: publicAllowed ? documentationUrl : "",
              ...(description ? { description } : {})
            })) };
          }
          return { keys: builtins.map(({ key }) => key) };
        }
        if (path === "/api/site/modules" && signedIn) {
          return {
            modules: await modules(),
            supportsModuleIcons: admin(),
            supportsModuleDocumentation: admin(),
            moduleDescriptionLimit: admin() ? descriptionLimit : 0
          };
        }
        if (path === "/api/auth/policy" && admin()) {
          const record = await policyRecord();
          let policy;
          try { policy = policyValues(JSON.parse(record?.[fields.policy])); } catch (_) {}
          return { ...(policy || defaults), isDefault: !policy };
        }
      }
      if (internal && method === "POST" && ["/api/auth/login", "/api/auth/logout"].includes(path)) {
        signedIn = path === "/api/auth/login";
        try {
          if (signedIn) storage?.removeItem(sessionKey);
          else storage?.setItem(sessionKey, "1");
        } catch (_) {}
        return { ok: true };
      }
      const moduleWrite = ["/create", "/update", "/reorder", "/init"].some((suffix) => path === "/api/site/modules" + suffix);
      const policyWrite = path === "/api/auth/admin/policy";
      if (admin() && method === "POST" && (moduleWrite || policyWrite)) {
        const result = pendingWrite.then(() => {
          if (!admin()) fail("worksheet_permission", 403);
          return policyWrite ? savePolicy(body) : save(path, body || {});
        });
        pendingWrite = result.catch(() => {});
        return result;
      }
      fail("worksheet_permission", 403);
    }
  };
}
import moduleIcons from "../../frontend/module-icons.js";
