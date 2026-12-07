/*
 * 站点账号与模块：会话、登录、初始化管理员、修改密码、模块导航。
 * 纯前端；所有业务数据来自 /api/auth 与 /api/site，不写入任何存储。
 */
(function () {
  'use strict';

  var I18N = window.I18N;
  var plugin = window.__opsToolkitPlugin;
  var nativeWorksheet = plugin?.nativeWorksheet === true;
  var savedNavigation = plugin?.navigation?.read();
  var pluginRoute = typeof savedNavigation?.route === 'string' &&
    /^\/(?:tools(?:\/[^/]{1,240})?|admin|password|login)$/.test(savedNavigation.route) ? savedNavigation.route : '/tools';
  var pluginResumeRoute = '';
  if (plugin && ['modules', 'accounts', 'config'].includes(savedNavigation?.adminTab)) {
    window.__adminTab = savedNavigation.adminTab;
  }
  var layout = document.documentElement.dataset;
  var basePath = layout.basePath || '';
  var routeBase = layout.routing === 'path' ? basePath : null;

  var EXTRA = {
    zh: {
      login: '登录',
      logout: '退出',
      manage: '管理',
      changePassword: '修改密码',
      accountMenu: '账号菜单',
      accountLabel: '账号',
      passwordLabel: '密码',
      remember: '7 天免登录',
      loginTitle: '登录站点账号',
      loginHint: '使用本站账号登录。访客可使用公开的内置工具。',
      loginMissingCredentials: '请输入账号和密码。',
      loginInvalidCredentials: '账号或密码错误。',
      loginAccountDisabled: '账号已停用，请联系管理员。',
      loginRateLimited: '登录尝试次数过多，请稍后再试。',
      dataUnavailable: '数据服务暂不可用，请稍后重试。',
      invalidInput: '请检查填写内容后重试。',
      accountAlreadyExists: '账号已存在。',
      moduleKeyAlreadyExists: '内置标识已存在。',
      recordNotFound: '未找到该记录。',
      signInRequired: '请先登录。',
      permissionDenied: '没有权限执行此操作。',
      navHiddenTool: '隐藏工具，仅管理员可用',
      loginBtn: '登录',
      signingIn: '登录中…',
      backToTools: '返回工具',
      siteAccountBadge: '站点账号',
      initTitle: '初始化管理员账号',
      initHint: '创建管理员账号，完成后会自动登录并进入工具首页。',
      initBtn: '创建管理员',
      initializing: '正在初始化…',
      initProgressHint: '正在创建管理员账号，请稍候。',
      initLoginHint: '管理员账号已创建，正在登录…',
      initSuccess: '初始化成功',
      initRedirectCountdown: '{seconds} 秒后进入工具首页',
      initSignIn: '管理员账号已创建，自动登录未完成。请使用刚设置的密码登录。',
      showSetupPassword: '显示{field}',
      hideSetupPassword: '隐藏{field}',
      sessionExpired: '登录状态已失效，请重新登录',
      loggedOut: '已退出登录',
      forbiddenNotice: '需要管理员权限',
      serviceUnavailable: '登录服务暂不可用：{message}',
      worksheetAccess: '无法读取此视图的工具目录，请检查明道云视图和工作表权限。',
      worksheetWrite: '工作表未接受保存，请检查权限并刷新列表核对。',
      pluginPasswordRules: '密码规则',
      pluginPolicyHint: '规则保存后，对工具集账号的新建、改密和重置密码生效。',
      pluginSignOut: '退出工具集后只显示公开工具，明道云保持登录。确定退出？',
      hapSsoBlocked: '请允许打开明道云授权窗口。',
      hapSsoFailed: '明道云授权未完成，请重试。',
      hapBound: '明道云账号已绑定',
      hapSignIn: '使用明道云账号登录',
      hapBind: '绑定明道云账号',
      passwordTitle: '修改密码',
      passwordForced: '当前账号需要修改密码后才能继续使用。',
      oldPassword: '旧密码',
      newPassword: '新密码',
      confirmPassword: '确认新密码',
      policyRules: '当前密码策略',
      policyMatched: '密码符合当前策略',
      passwordMismatch: '两次输入的新密码不一致',
      passwordChanged: '密码已修改，请重新登录',
      lengthRule: '长度 {min}–{max} 位',
      ruleLetter: '必须包含字母',
      ruleDigit: '必须包含数字',
      ruleSymbol: '必须包含符号',
      modulesNotInitTitle: '尚未配置模块',
      modulesNotInitDesc: '当前展示内置工具。管理员可初始化默认模块，或前往管理页添加模块。',
      goToAdmin: '前往管理',
      initDefaults: '初始化默认模块',
      initDefaultsDone: '已创建四个内置模块',
      noVisibleModules: '没有可见模块，请联系管理员',
      noVisibleModulesAdmin: '所有模块都已隐藏。请前往管理页至少显示一个模块。',
      externalModule: '外部模块',
      modeIframe: '内嵌页面',
      modeNewWindow: '新窗口打开',
      modeExternal: '外部链接跳转',
      moduleNoUrl: '该模块尚未配置外部链接',
      iframeHint: '页面空白或拒绝连接时，请用「新标签页」打开。',
      openInNewWindow: '在新窗口打开',
      refreshEmbeddedPage: '刷新当前页',
      openNewTab: '新标签页',
      openModuleEntryHint: '从模块入口在新标签页开始操作，之后可用浏览器刷新当前页。',
      navSearch: '搜索工具',
      navSearchEmpty: '没有找到匹配的工具',
      navPrevious: '上一页',
      navNext: '下一页',
      navPageStatus: '第 {page} 页，共 {total} 页',
      navCollapse: '收起侧栏',
      navExpand: '展开侧栏',
      openCurrentTab: '在当前标签打开',
      adminTitle: '站点管理',
      tabModules: '模块管理',
      tabAccounts: '账号管理',
      tabConfig: '系统配置',
      moduleName: '模块名称',
      moduleKey: '内置标识',
      moduleVisible: '是否显示',
      moduleVisibilityHint: '隐藏的工具仅应用管理员可见。',
      manageIconAttachment: '上传或更换图标',
      editIconAttachmentRecord: '在记录中管理附件',
      confirmIconUpload: '确认上传',
      moduleIconAttachmentHint: '在记录的「模块图标附件」字段上传。已有图片时可替换或删除。',
      moduleIconAttachmentCreateHint: '保存模块后，在编辑窗口上传附件图标。',
      moduleIconAttachmentSelected: '附件图标',
      moduleSort: '排序号',
      moduleSortAuto: '自动（预计 {next}）',
      moduleSortHint: '留空时自动排到末尾，也可以手动填写。',
      moduleSortKeep: '留空时保留当前排序号。',
      moduleKeyHint: '用于关联内置工具，外部模块可留空。',
      moduleIcon: '图标',
      iconDefault: '默认图标',
      iconCustom: '自定义图标',
      iconSearch: '搜索图标',
      iconNoResults: '没有匹配的图标',
      iconUpload: '上传图标',
      iconUploadHint: '支持 PNG、JPG、WebP、ICO，最大 2 MB。',
      iconUploadSize: '图片超过 2 MB，请选一张较小的图片。',
      iconUploadFormat: '请选择 PNG、JPG、WebP 或 ICO 图片。',
      iconUploadDimensions: '图片宽或高超过 4096 像素，请缩小后再上传。',
      iconUploadFailed: '无法读取这张图片，请换一张再试。',
      iconAttachmentTicketFailed: '附件上传凭证无效，请在记录中添加附件。',
      iconAttachmentNetworkFailed: '无法连接附件存储，请重试或在记录中添加附件。',
      iconAttachmentWriteFailed: '工作表未保存图标，请重试或在记录中添加附件。',
      iconAttachmentUploadFailed: '图标上传失败，请重试或在记录中添加附件。',
      iconUploading: '图片处理中…',
      iconStorageUnavailable: '当前数据源尚未配置模块图标，模块将使用默认图标。',
      'icon-globe': '网站',
      'icon-link': '链接',
      'icon-server': '服务器',
      'icon-database': '数据库',
      'icon-terminal': '终端',
      'icon-activity': '监控',
      'icon-shield-check': '安全',
      'icon-cloud': '云服务',
      'icon-network': '网络',
      'icon-file-text': '文档',
      'icon-folder': '目录',
      'icon-settings': '设置',
      'icon-container': '容器',
      'icon-package': '软件包',
      'icon-hard-drive': '存储',
      'icon-layers': '资源栈',
      'icon-radio-tower': '网关',
      'icon-wifi': '无线网络',
      'icon-chart-no-axes-column': '报表',
      'icon-bug': '排障',
      'icon-wrench': '维护',
      'icon-code': '代码',
      'icon-clipboard-list': '清单',
      'icon-download': '下载',
      'icon-upload': '上传',
      'icon-book-open': '知识库',
      'icon-bell': '告警',
      'icon-key-round': '密钥',
      moduleShowInNav: '向非管理员显示',
      moduleOpenMode: '打开方式',
      moduleExternalUrl: '外部链接',
      moduleDescription: '模块简介',
      moduleDescriptionHint: '最多 {max} 字，填写后显示在侧栏工具名下方。',
      moduleDescriptionTooLong: '简介超过 {max} 字，请缩短后保存。',
      moduleDescriptionAtLimit: '已达到 {max} 字上限，超出的内容未输入。',
      moduleDocumentationUrl: '规则文档链接',
      moduleDocumentationHint: '填写后在工具标题旁显示。',
      confirmShowModule: '确认显示',
      confirmHideModule: '确认隐藏',
      confirmShowModuleHint: '普通账号将能看到此模块。内置工具也会向匿名访客开放。',
      confirmHideModuleHint: '隐藏后，仅管理员能看到并使用此模块。',
      moduleActions: '操作',
      edit: '编辑',
      moveUp: '上移',
      moveDown: '下移',
      addModule: '新增模块',
      editModule: '编辑模块',
      modulesEmpty: '暂无模块配置。初始化默认模块或手动新增。',
      moduleShown: '显示中',
      moduleHidden: '已隐藏',
      moduleSaved: '模块已保存',
      moduleCreated: '模块已新增',
      moduleOrderSaved: '排序已保存',
      invalidModuleName: '请输入模块名称',
      formRequired: '必填',
      moduleUrlRequired: '请输入外部链接。',
      moduleUrlFormat: '填写完整的 http:// 或 https:// 地址。',
      moduleUrlBuiltinHint: '使用内置工具时可留空。',
      invalidModuleSort: '请输入 0–1,000,000 之间的整数。',
      invalidExternalUrl: '外部链接必须以 http:// 或 https:// 开头',
      lastVisibleBlocked: '至少需要保留一个可见模块',
      refreshList: '刷新列表',
      accountEnabled: '启用',
      accountDisabled: '已停用',
      accountAdmin: '管理员',
      initialAdmin: '首任管理员',
      initialAdminProtected: '首任管理员不能停用或撤销管理员权限',
      accountMember: '成员',
      accountMustChange: '需改密',
      accountNew: '新建账号',
      resetPassword: '重置密码',
      makeAdmin: '设为管理员',
      revokeAdmin: '取消管理员',
      enableAccount: '启用账号',
      disableAccount: '停用账号',
      accountsEmpty: '暂无其他账号',
      accountCreated: '账号已创建',
      accountUpdated: '账号已更新',
      passwordResetDone: '密码已重置，该账号下次登录需改密',
      resetPasswordFor: '为账号重置密码：',
      newPasswordHint: '新密码',
      confirmNewPassword: '确认新密码',
      isAdminLabel: '设为管理员',
      unknownResult: '结果未知，请刷新核对，不要重复提交',
      lastAdminBlocked: '不能停用或取消最后一个启用中的管理员',
      policyTitle: '站点账号密码规则',
      policyDefaultNotice: '当前使用默认规则。修改下方设置并保存后生效。',
      policySaved: '密码策略已保存',
      policyRestored: '已恢复默认策略',
      restoreDefaults: '恢复默认',
      loadFailed: '加载失败',
      unknownError: '请求失败，请稍后重试',
      minLength: '最小长度',
      maxLength: '最大长度',
      save: '保存',
      saving: '保存中…',
      cancel: '取消',
      confirm: '确认',
      close: '关闭',
      loading: '加载中…',
      retry: '重试',
      none: '—'
    },
    en: {
      login: 'Sign in',
      logout: 'Sign out',
      manage: 'Manage',
      changePassword: 'Change password',
      accountMenu: 'Account menu',
      accountLabel: 'Account',
      passwordLabel: 'Password',
      remember: 'Stay signed in for 7 days',
      loginTitle: 'Sign in with a site account',
      loginHint: 'Use a site account. Visitors can use public built-in tools.',
      loginMissingCredentials: 'Enter your account name and password.',
      loginInvalidCredentials: 'The account name or password is incorrect.',
      loginAccountDisabled: 'This account has been disabled. Contact your administrator.',
      loginRateLimited: 'Too many sign-in attempts. Wait a few minutes and try again.',
      dataUnavailable: 'The data service is unavailable. Try again later.',
      invalidInput: 'Check the values you entered and try again.',
      accountAlreadyExists: 'An account with that name already exists.',
      moduleKeyAlreadyExists: 'This built-in key is already in use.',
      recordNotFound: 'The requested record was not found.',
      signInRequired: 'Please sign in.',
      permissionDenied: 'You do not have permission for this action.',
      navHiddenTool: 'Hidden tool, administrators only',
      loginBtn: 'Sign in',
      signingIn: 'Signing in…',
      backToTools: 'Back to tools',
      siteAccountBadge: 'Site account',
      initTitle: 'Create the first administrator',
      initHint: 'Create an administrator account to sign in automatically and open the toolkit.',
      initBtn: 'Create administrator',
      initializing: 'Setting up the site…',
      initProgressHint: 'Creating the administrator account. Please wait.',
      initLoginHint: 'Administrator account created. Signing in…',
      initSuccess: 'Setup complete',
      initRedirectCountdown: 'Opening the toolkit in {seconds} s',
      initSignIn: 'Administrator account created. Sign in with the password you just set.',
      showSetupPassword: 'Show {field}',
      hideSetupPassword: 'Hide {field}',
      sessionExpired: 'Your session expired. Please sign in again.',
      loggedOut: 'Signed out',
      forbiddenNotice: 'Administrator permission required',
      serviceUnavailable: 'Sign-in service is unavailable: {message}',
      worksheetAccess: 'Unable to read the tool directory. Check your HAP view and worksheet permissions.',
      worksheetWrite: 'The worksheet did not accept the change. Check your permissions and refresh the list.',
      pluginPasswordRules: 'Password rules',
      pluginPolicyHint: 'Saved rules apply when toolkit accounts are created or their passwords are changed or reset.',
      pluginSignOut: 'Sign out of the toolkit and show only public tools? Your HAP session stays active.',
      hapSsoBlocked: 'Allow the HAP authorization window to open.',
      hapSsoFailed: 'HAP authorization was not completed. Try again.',
      hapBound: 'HAP account linked',
      hapSignIn: 'Sign in with HAP',
      hapBind: 'Link HAP account',
      passwordTitle: 'Change password',
      passwordForced: 'You must change your password before continuing.',
      oldPassword: 'Current password',
      newPassword: 'New password',
      confirmPassword: 'Confirm new password',
      policyRules: 'Current password policy',
      policyMatched: 'Meets the current policy',
      passwordMismatch: 'The new passwords do not match',
      passwordChanged: 'Password changed. Please sign in again.',
      lengthRule: 'Length {min}–{max}',
      ruleLetter: 'Must contain a letter',
      ruleDigit: 'Must contain a digit',
      ruleSymbol: 'Must contain a symbol',
      modulesNotInitTitle: 'No modules configured yet',
      modulesNotInitDesc: 'Built-in tools are shown. An administrator can initialize the defaults or add modules in the admin page.',
      goToAdmin: 'Open admin',
      initDefaults: 'Initialize default modules',
      initDefaultsDone: 'Four built-in modules created',
      noVisibleModules: 'No visible modules. Contact an administrator.',
      noVisibleModulesAdmin: 'All modules are hidden. Show at least one module in the admin page.',
      externalModule: 'External module',
      modeIframe: 'Embedded page',
      modeNewWindow: 'New window',
      modeExternal: 'Redirect',
      moduleNoUrl: 'This module has no external URL configured',
      iframeHint: 'If the page is blank or refuses to connect, select New tab.',
      openInNewWindow: 'Open in new window',
      refreshEmbeddedPage: 'Reload current page',
      openNewTab: 'New tab',
      openModuleEntryHint: 'Start from the module entry in a new tab, then use the browser to reload the current page.',
      navSearch: 'Search tools',
      navSearchEmpty: 'No matching tools',
      navPrevious: 'Previous page',
      navNext: 'Next page',
      navPageStatus: 'Page {page} of {total}',
      navCollapse: 'Collapse sidebar',
      navExpand: 'Expand sidebar',
      openCurrentTab: 'Open in current tab',
      adminTitle: 'Site administration',
      tabModules: 'Modules',
      tabAccounts: 'Accounts',
      tabConfig: 'Settings',
      moduleName: 'Name',
      moduleKey: 'Built-in key',
      moduleVisible: 'Visible',
      moduleVisibilityHint: 'Hidden tools are visible to application administrators only.',
      manageIconAttachment: 'Upload or replace icon',
      editIconAttachmentRecord: 'Manage attachment in record',
      confirmIconUpload: 'Confirm upload',
      moduleIconAttachmentHint: 'Use the Module Icon Attachment field to upload, replace, or remove the image.',
      moduleIconAttachmentCreateHint: 'Save the module before uploading an icon attachment.',
      moduleIconAttachmentSelected: 'Attached icon',
      moduleSort: 'Order',
      moduleSortAuto: 'Auto (estimated {next})',
      moduleSortHint: 'Leave blank to place this module last, or enter a number.',
      moduleSortKeep: 'Leave blank to keep the current order.',
      moduleKeyHint: 'Links a built-in tool. Leave blank for external modules.',
      moduleIcon: 'Icon',
      iconDefault: 'Default icon',
      iconCustom: 'Custom icon',
      iconSearch: 'Search icons',
      iconNoResults: 'No matching icons',
      iconUpload: 'Upload icon',
      iconUploadHint: 'PNG, JPG, WebP or ICO, up to 2 MB.',
      iconUploadSize: 'The image is larger than 2 MB. Choose a smaller file.',
      iconUploadFormat: 'Choose a PNG, JPG, WebP or ICO image.',
      iconUploadDimensions: 'The image is wider or taller than 4,096 pixels. Resize it and try again.',
      iconUploadFailed: 'This image could not be read. Try another file.',
      iconAttachmentTicketFailed: 'The upload ticket was invalid. Add the attachment in the record.',
      iconAttachmentNetworkFailed: 'Could not connect to attachment storage. Retry or add the attachment in the record.',
      iconAttachmentWriteFailed: 'The worksheet did not save the icon. Retry or add the attachment in the record.',
      iconAttachmentUploadFailed: 'The icon upload failed. Retry or add the attachment in the record.',
      iconUploading: 'Processing image…',
      iconStorageUnavailable: 'Icon storage is unavailable for this data source. Modules will use their default icons.',
      'icon-globe': 'Website',
      'icon-link': 'Link',
      'icon-server': 'Server',
      'icon-database': 'Database',
      'icon-terminal': 'Terminal',
      'icon-activity': 'Monitoring',
      'icon-shield-check': 'Security',
      'icon-cloud': 'Cloud',
      'icon-network': 'Network',
      'icon-file-text': 'Document',
      'icon-folder': 'Folder',
      'icon-settings': 'Settings',
      'icon-container': 'Container',
      'icon-package': 'Package',
      'icon-hard-drive': 'Storage',
      'icon-layers': 'Stack',
      'icon-radio-tower': 'Gateway',
      'icon-wifi': 'Wi-Fi',
      'icon-chart-no-axes-column': 'Reports',
      'icon-bug': 'Troubleshooting',
      'icon-wrench': 'Maintenance',
      'icon-code': 'Code',
      'icon-clipboard-list': 'Checklist',
      'icon-download': 'Download',
      'icon-upload': 'Upload',
      'icon-book-open': 'Knowledge base',
      'icon-bell': 'Alerts',
      'icon-key-round': 'Keys',
      moduleShowInNav: 'Show to non-admin users',
      moduleOpenMode: 'Open mode',
      moduleExternalUrl: 'External URL',
      moduleDescription: 'Module description',
      moduleDescriptionHint: 'Up to {max} characters. Appears below the tool name in the sidebar.',
      moduleDescriptionTooLong: 'Shorten the description to {max} characters before saving.',
      moduleDescriptionAtLimit: 'The {max}-character limit was reached. Extra text was blocked.',
      moduleDocumentationUrl: 'Rule documentation URL',
      moduleDocumentationHint: 'Shown beside the tool title when provided.',
      confirmShowModule: 'Confirm visibility',
      confirmHideModule: 'Confirm hiding',
      confirmShowModuleHint: 'Regular accounts will see this module. Built-in tools will also be available to guests.',
      confirmHideModuleHint: 'Only administrators will be able to see and use this module.',
      moduleActions: 'Actions',
      edit: 'Edit',
      moveUp: 'Move up',
      moveDown: 'Move down',
      addModule: 'Add module',
      editModule: 'Edit module',
      modulesEmpty: 'No modules yet. Initialize the defaults or add one.',
      moduleShown: 'Shown',
      moduleHidden: 'Hidden',
      moduleSaved: 'Module saved',
      moduleCreated: 'Module added',
      moduleOrderSaved: 'Order saved',
      invalidModuleName: 'Enter a module name',
      formRequired: 'Required',
      moduleUrlRequired: 'Enter an external URL.',
      moduleUrlFormat: 'Enter a full URL starting with http:// or https://.',
      moduleUrlBuiltinHint: 'Leave blank for a built-in tool.',
      invalidModuleSort: 'Enter a whole number from 0 to 1,000,000.',
      invalidExternalUrl: 'External URL must start with http:// or https://',
      lastVisibleBlocked: 'At least one module must stay visible',
      refreshList: 'Refresh',
      accountEnabled: 'Enabled',
      accountDisabled: 'Disabled',
      accountAdmin: 'Administrator',
      initialAdmin: 'Founding administrator',
      initialAdminProtected: 'The founding administrator cannot be disabled or demoted',
      accountMember: 'Member',
      accountMustChange: 'Change required',
      accountNew: 'New account',
      resetPassword: 'Reset password',
      makeAdmin: 'Make administrator',
      revokeAdmin: 'Revoke administrator',
      enableAccount: 'Enable account',
      disableAccount: 'Disable account',
      accountsEmpty: 'No other accounts',
      accountCreated: 'Account created',
      accountUpdated: 'Account updated',
      passwordResetDone: 'Password reset. The account must change it at next sign-in.',
      resetPasswordFor: 'Reset password for: ',
      newPasswordHint: 'New password',
      confirmNewPassword: 'Confirm new password',
      isAdminLabel: 'Grant administrator',
      unknownResult: 'The result is unknown. Refresh to verify; do not resubmit.',
      lastAdminBlocked: 'The last active administrator cannot be disabled or demoted',
      policyTitle: 'Site account password rules',
      policyDefaultNotice: 'Default rules are active. Save any changes below to apply them.',
      policySaved: 'Password policy saved',
      policyRestored: 'Default policy restored',
      restoreDefaults: 'Restore defaults',
      loadFailed: 'Failed to load',
      unknownError: 'Request failed. Try again.',
      minLength: 'Minimum length',
      maxLength: 'Maximum length',
      save: 'Save',
      saving: 'Saving…',
      cancel: 'Cancel',
      confirm: 'Confirm',
      close: 'Close',
      loading: 'Loading…',
      retry: 'Retry',
      none: '—'
    },
    ja: {
      login: 'ログイン',
      logout: 'ログアウト',
      manage: 'サイト管理',
      changePassword: 'パスワード変更',
      accountMenu: 'アカウントメニュー',
      accountLabel: 'アカウント',
      passwordLabel: 'パスワード',
      remember: '7 日間ログイン状態を保持',
      loginTitle: 'サイトアカウントでログイン',
      loginHint: 'サイトアカウントを使用してください。公開の組み込みツールはゲストも利用できます。',
      loginMissingCredentials: 'アカウント名とパスワードを入力してください。',
      loginInvalidCredentials: 'アカウント名またはパスワードが正しくありません。',
      loginAccountDisabled: 'このアカウントは無効です。管理者にお問い合わせください。',
      loginRateLimited: 'ログインの試行回数が上限に達しました。数分後にもう一度お試しください。',
      dataUnavailable: 'データサービスを利用できません。しばらくしてから再度お試しください。',
      invalidInput: '入力内容を確認して、もう一度お試しください。',
      accountAlreadyExists: '同じ名前のアカウントがすでに存在します。',
      moduleKeyAlreadyExists: 'この組み込みキーはすでに使われています。',
      recordNotFound: '指定されたレコードが見つかりません。',
      signInRequired: 'ログインしてください。',
      permissionDenied: 'この操作を実行する権限がありません。',
      navHiddenTool: '非表示のツール。管理者のみ利用できます',
      loginBtn: 'ログイン',
      signingIn: 'ログイン中…',
      backToTools: 'ツールに戻る',
      siteAccountBadge: 'サイトアカウント',
      initTitle: '初回管理者の作成',
      initHint: '管理者アカウントを作成すると、自動的にログインしてツールのトップページを開きます。',
      initBtn: '管理者を作成',
      initializing: '初期設定中…',
      initProgressHint: '管理者アカウントを作成しています。しばらくお待ちください。',
      initLoginHint: '管理者アカウントを作成しました。ログイン中です…',
      initSuccess: '初期設定が完了しました',
      initRedirectCountdown: 'あと {seconds} 秒でツールを開きます',
      initSignIn: '管理者アカウントを作成しました。設定したパスワードでログインしてください。',
      showSetupPassword: '{field}を表示',
      hideSetupPassword: '{field}を隠す',
      sessionExpired: 'セッションの有効期限が切れました。再度ログインしてください。',
      loggedOut: 'ログアウトしました',
      forbiddenNotice: '管理者権限が必要です',
      serviceUnavailable: 'ログインサービスを利用できません：{message}',
      worksheetAccess: 'ツール一覧を読み込めません。HAP ビューとワークシートの権限を確認してください。',
      worksheetWrite: '変更を保存できませんでした。権限を確認して一覧を更新してください。',
      pluginPasswordRules: 'パスワードルール',
      pluginPolicyHint: '保存したルールは、ツールキットのアカウント作成、パスワードの変更と再設定に適用されます。',
      pluginSignOut: 'ツールキットからログアウトして公開ツールだけを表示しますか？ HAP にはログインしたままです。',
      hapSsoBlocked: 'HAP の認証ウィンドウを開くことを許可してください。',
      hapSsoFailed: 'HAP の認証が完了しませんでした。再試行してください。',
      hapBound: 'HAP アカウントを連携しました',
      hapSignIn: 'HAP でログイン',
      hapBind: 'HAP アカウントを連携',
      passwordTitle: 'パスワード変更',
      passwordForced: '続行するにはパスワードを変更してください。',
      oldPassword: '現在のパスワード',
      newPassword: '新しいパスワード',
      confirmPassword: '新しいパスワード（確認）',
      policyRules: '現在のパスワードルール',
      policyMatched: '現在のルールを満たしています',
      passwordMismatch: '新しいパスワードが一致しません',
      passwordChanged: 'パスワードを変更しました。再度ログインしてください。',
      lengthRule: '{min}～{max} 文字',
      ruleLetter: '英字を含める',
      ruleDigit: '数字を含める',
      ruleSymbol: '記号を含める',
      modulesNotInitTitle: 'モジュールが設定されていません',
      modulesNotInitDesc: '組み込みツールを表示しています。管理者は既定のモジュールを追加するか、管理画面で個別に設定できます。',
      goToAdmin: '管理画面を開く',
      initDefaults: '既定のモジュールを追加',
      initDefaultsDone: '組み込みモジュールを 4 件作成しました',
      noVisibleModules: '表示できるモジュールがありません。管理者にお問い合わせください。',
      noVisibleModulesAdmin: 'すべてのモジュールが非表示です。管理画面で 1 件以上を表示してください。',
      externalModule: '外部モジュール',
      modeIframe: '埋め込み',
      modeNewWindow: '新しいタブで開く',
      modeExternal: '移動',
      moduleNoUrl: 'このモジュールには外部 URL が設定されていません',
      iframeHint: 'ページが表示されない場合や接続が拒否された場合は、新しいタブで開いてください。',
      openInNewWindow: '新しいタブで開く',
      refreshEmbeddedPage: '現在のページを再読み込み',
      openNewTab: '新しいタブ',
      openModuleEntryHint: '新しいタブでモジュールを開くと、ブラウザーで現在のページを再読み込みできます。',
      navSearch: 'ツールを検索',
      navSearchEmpty: '該当するツールが見つかりません',
      navPrevious: '前のページ',
      navNext: '次のページ',
      navPageStatus: '{total} ページ中 {page} ページ目',
      navCollapse: 'サイドバーを折りたたむ',
      navExpand: 'サイドバーを展開する',
      openCurrentTab: '現在のタブで開く',
      adminTitle: 'サイト管理',
      tabModules: 'モジュール',
      tabAccounts: 'アカウント',
      tabConfig: '設定',
      moduleName: 'モジュール名',
      moduleKey: '組み込みキー',
      moduleVisible: '表示',
      moduleVisibilityHint: '非表示のツールはアプリ管理者のみ利用できます。',
      manageIconAttachment: 'アイコンをアップロード・変更',
      editIconAttachmentRecord: 'レコードで添付を管理',
      confirmIconUpload: 'アップロードを確定',
      moduleIconAttachmentHint: 'レコードのアイコン添付欄から画像をアップロード、変更、削除できます。',
      moduleIconAttachmentCreateHint: 'アイコンを添付するには、先にモジュールを保存してください。',
      moduleIconAttachmentSelected: '添付アイコン',
      moduleSort: '並び順',
      moduleSortAuto: '自動（予定：{next}）',
      moduleSortHint: '空欄にすると末尾に追加されます。番号を指定することもできます。',
      moduleSortKeep: '空欄にすると現在の並び順を保持します。',
      moduleKeyHint: '組み込みツールとの紐付けに使用します。外部モジュールでは空欄にできます。',
      moduleIcon: 'アイコン',
      iconDefault: '既定のアイコン',
      iconCustom: 'カスタムアイコン',
      iconSearch: 'アイコンを検索',
      iconNoResults: '該当するアイコンが見つかりません',
      iconUpload: 'アイコンをアップロード',
      iconUploadHint: 'PNG、JPG、WebP、ICO に対応。上限は 2 MB です。',
      iconUploadSize: '画像が 2 MB を超えています。小さい画像を選択してください。',
      iconUploadFormat: 'PNG、JPG、WebP、ICO の画像を選択してください。',
      iconUploadDimensions: '画像の幅または高さが 4,096 ピクセルを超えています。縮小してから再度お試しください。',
      iconUploadFailed: '画像を読み込めませんでした。別の画像をお試しください。',
      iconAttachmentTicketFailed: 'アップロード情報が無効です。レコードから添付してください。',
      iconAttachmentNetworkFailed: '添付先に接続できません。再試行するかレコードから添付してください。',
      iconAttachmentWriteFailed: 'ワークシートに保存できませんでした。再試行するかレコードから添付してください。',
      iconAttachmentUploadFailed: 'アイコンをアップロードできませんでした。再試行するかレコードから添付してください。',
      iconUploading: '画像を処理中…',
      iconStorageUnavailable: 'このデータソースにはアイコンの保存先が未設定です。既定のアイコンを使用します。',
      'icon-globe': 'ウェブサイト',
      'icon-link': 'リンク',
      'icon-server': 'サーバー',
      'icon-database': 'データベース',
      'icon-terminal': 'ターミナル',
      'icon-activity': '監視',
      'icon-shield-check': 'セキュリティ',
      'icon-cloud': 'クラウド',
      'icon-network': 'ネットワーク',
      'icon-file-text': '文書',
      'icon-folder': 'フォルダー',
      'icon-settings': '設定',
      'icon-container': 'コンテナー',
      'icon-package': 'パッケージ',
      'icon-hard-drive': 'ストレージ',
      'icon-layers': 'レイヤー',
      'icon-radio-tower': 'ゲートウェイ',
      'icon-wifi': 'Wi-Fi',
      'icon-chart-no-axes-column': 'レポート',
      'icon-bug': 'トラブル対応',
      'icon-wrench': 'メンテナンス',
      'icon-code': 'コード',
      'icon-clipboard-list': 'チェックリスト',
      'icon-download': 'ダウンロード',
      'icon-upload': 'アップロード',
      'icon-book-open': 'ナレッジベース',
      'icon-bell': 'アラート',
      'icon-key-round': 'キー',
      moduleShowInNav: '管理者以外にも表示する',
      moduleOpenMode: '開き方',
      moduleExternalUrl: '外部 URL',
      moduleDescription: 'モジュールの説明',
      moduleDescriptionHint: '最大 {max} 文字。入力するとサイドバーのツール名の下に表示されます。',
      moduleDescriptionTooLong: '保存するには、説明を {max} 文字以内にしてください。',
      moduleDescriptionAtLimit: '上限の {max} 文字に達したため、超過分は入力されませんでした。',
      moduleDocumentationUrl: 'ルール文書の URL',
      moduleDocumentationHint: '入力するとツールの見出しの横に表示されます。',
      confirmShowModule: '表示する',
      confirmHideModule: '非表示にする',
      confirmShowModuleHint: '一般ユーザーに表示されます。組み込みツールはゲストにも公開されます。',
      confirmHideModuleHint: 'このモジュールを表示、利用できるのは管理者のみになります。',
      moduleActions: '操作',
      edit: '編集',
      moveUp: '上へ移動',
      moveDown: '下へ移動',
      addModule: 'モジュールを追加',
      editModule: 'モジュールを編集',
      modulesEmpty: 'モジュールがありません。既定のモジュールを追加するか、個別に作成してください。',
      moduleShown: '表示中',
      moduleHidden: '非表示',
      moduleSaved: 'モジュールを保存しました',
      moduleCreated: 'モジュールを追加しました',
      moduleOrderSaved: '並び順を保存しました',
      invalidModuleName: 'モジュール名を入力してください',
      formRequired: '必須',
      moduleUrlRequired: '外部 URL を入力してください。',
      moduleUrlFormat: 'http:// または https:// で始まる完全な URL を入力します。',
      moduleUrlBuiltinHint: '組み込みツールの場合は空欄にできます。',
      invalidModuleSort: '0～1,000,000 の整数を入力してください。',
      invalidExternalUrl: '外部 URL は http:// または https:// で始めてください',
      lastVisibleBlocked: 'モジュールを 1 件以上表示してください',
      refreshList: '一覧を更新',
      accountEnabled: '有効',
      accountDisabled: '無効',
      accountAdmin: '管理者',
      initialAdmin: '初回管理者',
      initialAdminProtected: '初回管理者の無効化や管理者権限の取り消しはできません',
      accountMember: 'メンバー',
      accountMustChange: '変更が必要',
      accountNew: 'アカウントを作成',
      resetPassword: 'パスワードをリセット',
      makeAdmin: '管理者権限を付与',
      revokeAdmin: '管理者権限を取り消す',
      enableAccount: 'アカウントを有効化',
      disableAccount: 'アカウントを無効化',
      accountsEmpty: '他のアカウントはありません',
      accountCreated: 'アカウントを作成しました',
      accountUpdated: 'アカウントを更新しました',
      passwordResetDone: 'パスワードをリセットしました。次回ログイン時に変更が必要です。',
      resetPasswordFor: 'パスワードのリセット対象：',
      newPasswordHint: '新しいパスワード',
      confirmNewPassword: '新しいパスワード（確認）',
      isAdminLabel: '管理者権限を付与',
      unknownResult: '処理結果を確認できませんでした。再送信する前にページを更新して確認してください。',
      lastAdminBlocked: '最後の有効な管理者は無効化できず、管理者権限も取り消せません',
      policyTitle: 'サイトアカウントのパスワードルール',
      policyDefaultNotice: '既定のルールを使用しています。設定を変更した場合は、保存すると反映されます。',
      policySaved: 'パスワードルールを保存しました',
      policyRestored: '既定のルールに戻しました',
      restoreDefaults: '既定に戻す',
      loadFailed: '読み込みに失敗しました',
      unknownError: '処理できませんでした。もう一度お試しください。',
      minLength: '最小文字数',
      maxLength: '最大文字数',
      save: '保存',
      saving: '保存中…',
      cancel: 'キャンセル',
      confirm: '確認',
      close: '閉じる',
      loading: '読み込み中…',
      retry: '再試行',
      none: '—'
    }
  };

  function lang() {
    return typeof window.__getLang === 'function' ? window.__getLang() : 'zh';
  }

  function T(key, vars) {
    var dict = EXTRA[lang()] || EXTRA.zh;
    var value = dict[key];
    if (value === undefined && I18N) value = I18N.translate(lang(), key);
    if (value === undefined) value = key;
    if (vars) {
      Object.keys(vars).forEach(function (name) {
        value = value.split('{' + name + '}').join(String(vars[name]));
      });
    }
    return value;
  }
  window.__siteT = T;

  function toast(message, kind) {
    if (typeof window.__siteToast === 'function') window.__siteToast(message, kind);
  }

  /* ------------------------------ API ------------------------------ */

  var API_ERROR_KEYS = {
    account_disabled: 'loginAccountDisabled',
    invalid_credentials: 'loginInvalidCredentials',
    login_rate_limited: 'loginRateLimited',
    hap_unavailable: 'dataUnavailable',
    session_key_unavailable: 'dataUnavailable',
    invalid_parameter: 'invalidInput',
    account_exists: 'accountAlreadyExists',
    module_key_exists: 'moduleKeyAlreadyExists',
    account_not_found: 'recordNotFound',
    not_found: 'recordNotFound',
    site_login_required: 'signInRequired',
    forbidden: 'permissionDenied',
    setup_required: 'initTitle',
    password_change_required: 'passwordForced',
    write_result_unknown: 'unknownResult',
    last_visible_module: 'lastVisibleBlocked',
    initial_admin_protected: 'initialAdminProtected',
    last_admin_protected: 'lastAdminBlocked'
  };

  function request(path, method, body) {
    if (plugin) return plugin.request(path, method || 'GET', body).catch(function (error) {
      var key = error.code === 'worksheet_write_failed' ? 'worksheetWrite'
        : Object.hasOwn(API_ERROR_KEYS, error.code) ? API_ERROR_KEYS[error.code] : 'worksheetAccess';
      if (!nativeWorksheet && lang() === 'zh' && error.data?.message) error.message = error.data.message;
      else error.message = T(error.code === 'plugin_service_unavailable' ? 'unknownError' : key);
      throw error;
    });
    var init = {
      method: method || 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {}
    };
    if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    return fetch(basePath + path, init).then(function (response) {
      return response.text().then(function (text) {
        var data = null;
        if (text) {
          try {
            data = JSON.parse(text);
          } catch (err) {
            data = null;
          }
        }
        if (!response.ok) {
          var code = (data && data.code) || 'http_error';
          var key = Object.hasOwn(API_ERROR_KEYS, code) ? API_ERROR_KEYS[code] : 'unknownError';
          var error = new Error(lang() === 'zh' && data && data.message ? data.message : T(key));
          error.status = response.status;
          error.code = code;
          error.data = data || {};
          if (error.code === 'setup_required') {
            state.session = { loggedIn: false, initAvailable: true, serviceAvailable: true };
            state.modules = [];
            applyRoute();
          }
          throw error;
        }
        return data || {};
      });
    });
  }

  var api = {
    get: function (path) {
      return request(path, 'GET');
    },
    post: function (path, body) {
      return request(path, 'POST', body || {});
    }
  };
  window.__siteApi = api;

  /* ------------------------------ 状态 ------------------------------ */

  var state = {
    session: { loggedIn: false, initAvailable: false, serviceAvailable: true },
    sessionError: null,
    policy: null,
    policyError: null,
    modules: [],
    publicModules: [],
    modulesUseDefaults: false,
    modulesLoading: false,
    modulesError: null,
    activeTool: 'encode',
    activeExternalRow: '',
    navPage: 0,
    route: { name: 'tools', key: '' },
    bound: false
  };

  var BUILTIN = {
    'base64-encode': {
      tool: 'encode',
      titleKey: 'navEncode',
      descKey: 'navEncodeDesc',
      icon: 'base64-encode'
    },
    'base64-decode': {
      tool: 'decode',
      titleKey: 'navDecode',
      descKey: 'navDecodeDesc',
      icon: 'base64-decode'
    },
    'password-generator': {
      tool: 'password',
      titleKey: 'navPassword',
      descKey: 'navPasswordDesc',
      icon: 'key-round'
    },
    'prometheus-config': {
      tool: 'prometheus',
      titleKey: 'navPrometheus',
      descKey: 'navPrometheusDesc',
      icon: 'prometheus'
    }
  };
  var DEFAULT_KEYS = ['base64-encode', 'base64-decode', 'password-generator', 'prometheus-config'];
  var TOOL_TO_KEY = {
    encode: 'base64-encode',
    decode: 'base64-decode',
    password: 'password-generator',
    prometheus: 'prometheus-config'
  };

  function moduleByTool(tool) {
    var key = TOOL_TO_KEY[tool];
    if (!key) return null;
    var list = visibleModules();
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === key) return list[i];
    }
    return null;
  }
  var EXTERNAL_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 15.5 14.5 8.5"></path><path d="M8 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"></path><path d="M13 4h5a2 2 0 0 1 2 2v5"></path></svg>';

  function builtinModule(key) {
    return Object.hasOwn(BUILTIN, key) ? BUILTIN[key] : null;
  }

  function moduleIcon(module) {
    var builtin = builtinModule(module.key);
    var fallback = window.ModuleIcons?.isCustom(module.icon)
      ? '<img src="' + module.icon + '" alt="" decoding="async">'
      : window.ModuleIcons?.svg(module.icon) || window.ModuleIcons?.svg(builtin?.icon) || EXTERNAL_ICON;
    if (!module.iconAttachmentUrl) return fallback;
    return '<img src="' + escapeHtml(module.iconAttachmentUrl) + '" alt="" decoding="async" referrerpolicy="no-referrer" data-module-attachment-icon>' +
      '<span hidden class="module-attachment-fallback">' + fallback + '</span>';
  }
  window.__moduleIcon = moduleIcon;
  document.addEventListener('error', function (event) {
    var image = event.target;
    if (!image?.hasAttribute?.('data-module-attachment-icon')) return;
    var fallback = image.nextElementSibling;
    if (fallback) fallback.hidden = false;
    image.remove();
  }, true);

  function defaultModules(keys) {
    return keys.map(function (key) {
      return { rowId: 'builtin-' + key, key: key, name: '', visible: true, openMode: 'iframe', externalUrl: '', builtin: true };
    });
  }

  function modulesUninitialized() {
    return state.session.loggedIn === true && !state.modulesLoading && !state.modulesError && state.modulesUseDefaults;
  }

  function visibleModules() {
    if (!state.session.loggedIn) return state.publicModules;
    if (modulesUninitialized()) return defaultModules(DEFAULT_KEYS);
    return state.modules.filter(function (module) {
      return state.session.isAdmin || module.visible !== false;
    });
  }

  function moduleByKey(key) {
    var list = visibleModules();
    for (var i = 0; i < list.length; i++) {
      if ((list[i].key && list[i].key === key) || list[i].rowId === key) return list[i];
    }
    return null;
  }

  function moduleModeLabel(module) {
    if (module.openMode === 'newWindow') return T('modeNewWindow');
    if (module.openMode === 'external') return T('modeExternal');
    return T('modeIframe');
  }

  function normalizeDocumentationUrl(value) {
    var text = typeof value === 'string' ? value.trim() : '';
    if (!/^https?:\/\//i.test(text) || text.length > 2000 || !URL.canParse(text)) return '';
    var url = new URL(text);
    return url.username || url.password || url.href.length > 2000 ? '' : url.href;
  }

  function renderDocumentationLink(link, module) {
    if (!link) return;
    var url = normalizeDocumentationUrl(module?.documentationUrl);
    if (url) link.href = url;
    else link.removeAttribute('href');
    link.hidden = !url;
  }

  /* ------------------------------ 数据加载 ------------------------------ */

  function loadSession() {
    return api
      .get('/api/auth/session')
      .then(function (data) {
        state.session = {
          loggedIn: data.loggedIn === true,
          account: data.account,
          isAdmin: data.isAdmin === true,
          mustChangePassword: data.mustChangePassword === true,
          hapSso: data.hapSso === true,
          hapBound: data.hapBound === true,
          initAvailable: data.initAvailable === true,
          serviceAvailable: data.serviceAvailable !== false
        };
        state.sessionError = null;
      })
      .catch(function (err) {
        state.session = { loggedIn: false, initAvailable: false, serviceAvailable: false };
        state.sessionError = err;
      });
  }

  function loadPolicy() {
    if (nativeWorksheet) return Promise.resolve();
    return api
      .get('/api/auth/policy')
      .then(function (data) {
        state.policy = data;
        state.policyError = null;
      })
      .catch(function (err) {
        state.policyError = err;
      });
  }

  function loadModules() {
    var loggedIn = state.session.loggedIn;
    state.modulesLoading = true;
    state.modulesError = null;
    renderNav();
    return api
      .get(loggedIn ? '/api/site/modules' : '/api/site/modules/public')
      .then(function (data) {
        if (loggedIn) {
          state.modules = Array.isArray(data.modules) ? data.modules : [];
          state.modulesUseDefaults = data.usingDefaults === true;
        } else {
          var keys = Array.isArray(data.keys) ? data.keys.filter(function (key) { return DEFAULT_KEYS.includes(key); }) : [];
          state.publicModules = Array.isArray(data.modules)
            ? data.modules.filter(function (item) { return item.visible === true; })
            : defaultModules(keys);
        }
      })
      .catch(function (err) {
        if (loggedIn && err.status === 401) {
          state.session = { loggedIn: false, initAvailable: false, serviceAvailable: true };
          state.modules = [];
          toast(T('sessionExpired'), 'error');
          redirect('/login');
          return loadModules();
        } else {
          if (!loggedIn) state.publicModules = [];
          state.modulesError = err;
        }
      })
      .then(function () {
        state.modulesLoading = false;
        renderNav();
      });
  }

  window.__siteReloadModules = function () {
    return loadModules().then(function () {
      renderNav();
    });
  };

  /* ------------------------------ 外壳渲染 ------------------------------ */

  function renderAccount() {
    var host = document.getElementById('accountArea');
    if (!host) return;
    if (nativeWorksheet && !state.session.loggedIn) {
      host.replaceChildren();
      if (plugin.internal) {
        host.innerHTML = '<button type="button" class="ghost-toggle account-login" id="pluginLoginBtn">' + escapeHtml(T('login')) + '</button>';
        host.querySelector('button').addEventListener('click', function (event) { changePluginSession(true, event.currentTarget); });
      }
      return;
    }
    if (!state.session.loggedIn) {
      host.innerHTML = '<button type="button" class="ghost-toggle account-login" id="accountLoginBtn">' + escapeHtml(T('login')) + '</button>';
      var loginBtn = host.querySelector('#accountLoginBtn');
      if (loginBtn) loginBtn.addEventListener('click', function () { redirect('/login'); });
      return;
    }
    var initial = String(state.session.account || '?').slice(0, 1).toUpperCase();
    host.innerHTML =
      '<div class="account-menu">' +
      '<button type="button" class="ghost-toggle account-trigger" id="accountTrigger" aria-haspopup="true" aria-expanded="false">' +
      '<span class="account-avatar" aria-hidden="true">' + escapeHtml(initial) + '</span>' +
      '<span class="account-name">' + escapeHtml(state.session.account || '') + '</span>' +
      '<span class="account-caret" aria-hidden="true">▾</span>' +
      '</button>' +
      '<div class="account-dropdown" id="accountDropdown" hidden>' +
      (state.session.isAdmin ? '<button type="button" role="menuitem" data-nav="/admin">' + escapeHtml(T(plugin ? 'tabConfig' : 'manage')) + '</button>' : '') +
      (nativeWorksheet ? '' : '<button type="button" role="menuitem" data-nav="/password">' + escapeHtml(T('changePassword')) + '</button>') +
      '<button type="button" role="menuitem" id="accountLogout">' + escapeHtml(T('logout')) + '</button>' +
      '</div></div>';
    var trigger = host.querySelector('#accountTrigger');
    var dropdown = host.querySelector('#accountDropdown');
    if (trigger && dropdown) {
      trigger.addEventListener('click', function (event) {
        event.stopPropagation();
        var open = dropdown.hidden;
        dropdown.hidden = !open;
        trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      dropdown.querySelectorAll('[data-nav]').forEach(function (button) {
        button.addEventListener('click', function () {
          dropdown.hidden = true;
          redirect(button.getAttribute('data-nav'));
        });
      });
      var logout = host.querySelector('#accountLogout');
      if (logout) {
        logout.addEventListener('click', function () {
          if (logout.disabled) return;
          if (nativeWorksheet) {
            if (window.confirm(T('pluginSignOut'))) changePluginSession(false, logout);
            return;
          }
          logout.disabled = true;
          api
            .post('/api/auth/logout', {})
            .then(function () {
              if (plugin) window.__clearPluginTools?.();
              state.session = { loggedIn: false, initAvailable: false, serviceAvailable: true, hapSso: state.session.hapSso };
              state.modules = [];
              state.modulesError = null;
              renderAccount();
              renderNav();
              loadModules();
              toast(T('loggedOut'));
              redirect(plugin ? '/tools' : '/login');
            })
            .catch(function (err) {
              toast((err && err.message) || T('unknownError'), 'error');
              logout.disabled = false;
            });
        });
      }
    }
  }

  async function changePluginSession(signIn, button) {
    if (button.disabled) return;
    button.disabled = true;
    try {
      await api.post('/api/auth/' + (signIn ? 'login' : 'logout'), {});
      if (!signIn) window.__clearPluginTools?.();
      state.modules = [];
      state.modulesUseDefaults = false;
      state.publicModules = [];
      document.getElementById('extBody')?.replaceChildren();
      await loadSession();
      setRoute('/tools', true);
      await loadModules();
      renderAccount();
      applyRoute();
      if (!signIn) toast(T('loggedOut'));
    } catch (error) {
      toast(error.message || T('unknownError'), 'error');
    } finally {
      button.disabled = false;
    }
  }

  var NAV_PAGE_SIZE = 8;

  function labelNavControl(id, key) {
    var button = document.getElementById(id);
    var label = T(key);
    button.setAttribute('aria-label', label);
    button.title = label;
  }

  function updateSidebarToggle(sidebar) {
    var button = document.getElementById('navCollapse');
    var collapsed = sidebar.classList.contains('is-collapsed');
    var label = T(collapsed ? 'navExpand' : 'navCollapse');
    button.setAttribute('aria-expanded', String(!collapsed));
    button.setAttribute('aria-label', label);
    button.querySelector('.nav-collapse-tip').textContent = label;
  }

  function renderNav(followActive) {
    var host = document.getElementById('navItems');
    if (!host) return;
    var sidebar = document.getElementById('toolNav');
    var search = document.getElementById('navSearch');
    var query = search.value.trim().toLowerCase();
    var modules = visibleModules();
    document.querySelectorAll('[data-tool-documentation]').forEach(function (link) {
      var key = TOOL_TO_KEY[link.dataset.toolDocumentation];
      renderDocumentationLink(link, modules.find(function (module) { return module.key === key; }));
    });
    var list = modules.map(function (module) {
      var builtin = builtinModule(module.key);
      var tool = builtin ? builtin.tool : 'external';
      var title = builtin ? I18N.translate(lang(), builtin.titleKey) : module.name || T('externalModule');
      var desc = module.description ?? '';
      if (!nativeWorksheet && module.description == null) {
        desc = builtin ? I18N.translate(lang(), builtin.descKey) : moduleModeLabel(module);
      }
      var active = state.route.name === 'tools' &&
        (builtin ? state.activeTool === tool : state.activeExternalRow === module.rowId);
      return { module: module, tool: tool, title: title, desc: desc, active: active };
    }).filter(function (item) {
      return [item.title, item.module.name, item.module.key].join(' ').toLowerCase().includes(query);
    });
    var pages = Math.max(1, Math.ceil(list.length / NAV_PAGE_SIZE));
    if (followActive) {
      var activeIndex = list.findIndex(function (item) { return item.active; });
      if (activeIndex >= 0) state.navPage = Math.floor(activeIndex / NAV_PAGE_SIZE);
    }
    state.navPage = Math.max(0, Math.min(state.navPage, pages - 1));
    var start = state.navPage * NAV_PAGE_SIZE;
    var html = list.slice(start, start + NAV_PAGE_SIZE).map(function (item) {
      var hidden = item.module.visible === false;
      var label = hidden ? item.title + ' · ' + T('navHiddenTool') : item.title;
      if (item.desc) label += ' · ' + item.desc;
      return '<button type="button" class="nav-item"' +
        ' data-tool="' + escapeHtml(item.tool) + '"' +
        (item.tool === 'external' ? ' data-row="' + escapeHtml(item.module.rowId) + '"' : '') +
        ' aria-label="' + escapeHtml(label) + '" title="' + escapeHtml(label) + '"' +
        (item.active ? ' aria-current="true"' : '') + '>' +
        '<span class="nav-icon" aria-hidden="true">' + moduleIcon(item.module) + '</span>' +
        (hidden ? '<span class="nav-hidden-icon" aria-hidden="true">' +
          '<svg viewBox="0 0 24 24"><path d="m3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.3A11.8 11.8 0 0 1 12 5c5 0 8.5 4.5 9 7-.3 1.1-1 2.3-2 3.4M6.3 6.3C4.5 7.6 3.3 9.8 3 12c.5 2.5 4 7 9 7 1.5 0 2.8-.4 4-1"/></svg></span>' : '') +
        '<span class="nav-text"><strong>' + escapeHtml(item.title) + '</strong>' +
        (item.desc ? '<small>' + escapeHtml(item.desc) + '</small>' : '') + '</span>' +
        '</button>';
    }).join('');
    if (list.length === 0) {
      var emptyKey = query ? 'navSearchEmpty' : state.session.isAdmin ? 'noVisibleModulesAdmin' : 'noVisibleModules';
      html = '<p class="nav-hint" role="status">' + escapeHtml(T(emptyKey)) + '</p>';
    }
    host.innerHTML = html;
    search.placeholder = T('navSearch');
    search.setAttribute('aria-label', search.placeholder);
    document.getElementById('navPager').hidden = pages === 1;
    document.getElementById('navPrev').disabled = state.navPage === 0;
    document.getElementById('navNext').disabled = state.navPage === pages - 1;
    var count = document.getElementById('navPageCount');
    count.textContent = (state.navPage + 1) + ' / ' + pages;
    count.title = T('navPageStatus', { page: state.navPage + 1, total: pages });
    labelNavControl('navPrev', 'navPrevious');
    labelNavControl('navNext', 'navNext');
    updateSidebarToggle(sidebar);
    renderBanner();
  }


  function renderBanner() {
    var work = document.getElementById('workArea');
    if (!work) return;
    var banner = document.getElementById('siteBanner');
    var onTools = parseRoute().name === 'tools';
    var showInit = modulesUninitialized() && onTools;
    var showError = !!state.modulesError && onTools && (!plugin || visibleModules().length);
    if (!showInit && !showError) {
      if (banner) banner.hidden = true;
      return;
    }
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'siteBanner';
      banner.className = 'setup-banner';
      banner.setAttribute('role', 'status');
      work.insertBefore(banner, work.firstChild);
    }
    banner.hidden = false;
    if (showError) {
      banner.innerHTML =
        '<div class="setup-banner-text"><strong>' + escapeHtml(T('loadFailed')) + '</strong>' +
        '<p>' + escapeHtml((state.modulesError && state.modulesError.message) || T('unknownError')) + '</p></div>' +
        '<div class="btn-row"><button type="button" class="btn btn-ghost btn-small" data-banner="retry">' + escapeHtml(T('retry')) + '</button></div>';
      banner.querySelector('[data-banner="retry"]').addEventListener('click', function () {
        loadModules().then(function () { renderAccount(); applyRoute(); });
      });
      return;
    }
    var isAdmin = state.session.isAdmin === true;
    banner.innerHTML =
      '<div class="setup-banner-text"><strong>' + escapeHtml(T('modulesNotInitTitle')) + '</strong>' +
      '<p>' + escapeHtml(T('modulesNotInitDesc')) + '</p></div>' +
      (isAdmin
        ? '<div class="btn-row">' +
          '<button type="button" class="btn btn-primary btn-small" data-banner="init">' + escapeHtml(T('initDefaults')) + '</button>' +
          '<button type="button" class="btn btn-ghost btn-small" data-banner="admin">' + escapeHtml(T('goToAdmin')) + '</button>' +
          '</div>'
        : '');
    if (isAdmin) {
      var adminBtn = banner.querySelector('[data-banner="admin"]');
      if (adminBtn) adminBtn.addEventListener('click', function () { redirect('/admin'); });
      var initBtn = banner.querySelector('[data-banner="init"]');
      if (initBtn) {
        initBtn.addEventListener('click', function () {
          if (initBtn.disabled) return;
          initBtn.disabled = true;
          api
            .post('/api/site/modules/init', {})
            .then(function () {
              toast(T('initDefaultsDone'));
              return loadModules().then(function () {
                renderNav();
                renderAccount();
              });
            })
            .catch(function (err) {
              toast((err && err.message) || T('unknownError'), 'error');
              initBtn.disabled = false;
              if (err && err.code === 'modules_exist') loadModules().then(renderNav);
            });
        });
      }
    }
  }

  /* ------------------------------ 路由 ------------------------------ */

  function parseRoute() {
    var parts = (plugin ? pluginRoute : I18N.routePath(location.href, routeBase)).split('/').filter(Boolean);
    if (parts.length === 0) return { name: 'tools', key: '' };
    if (parts[0] === 'login') return { name: 'login' };
    if (parts[0] === 'password') return { name: 'password' };
    if (parts[0] === 'admin') return { name: 'admin' };
    if (parts[0] === 'tools') {
      try { return { name: 'tools', key: decodeURIComponent(parts.slice(1).join('/')) }; } catch (_) {}
    }
    return { name: 'tools', key: '' };
  }

  function setRoute(path, replace) {
    if (plugin) {
      pluginRoute = path;
      plugin.navigation?.save({ route: path, adminTab: window.__adminTab });
      return;
    }
    var url = I18N.localizedUrl(location.href, undefined, path, routeBase);
    if (url.href !== location.href) history[replace ? 'replaceState' : 'pushState'](history.state, '', url);
  }

  function redirect(path) {
    pluginResumeRoute = '';
    setRoute(path);
    applyRoute();
  }

  function requirePluginLogin(route) {
    pluginResumeRoute = route;
    pluginRoute = '/login';
    applyRoute();
  }

  function redirectAfterLogin() {
    redirect(state.session.mustChangePassword ? '/password' : pluginResumeRoute || '/tools/encode');
  }

  function showAuthPanel(name) {
    var panels = document.querySelectorAll('.panel');
    for (var i = 0; i < panels.length; i++) panels[i].hidden = panels[i].dataset.panel !== name;
    var items = document.querySelectorAll('.nav-item');
    for (var j = 0; j < items.length; j++) items[j].removeAttribute('aria-current');
    window.scrollTo(0, 0);
  }

  function applyRoute() {
    var setup = document.getElementById('setupScreen');
    var needsSetup = state.session.initAvailable === true && !state.session.loggedIn;
    document.body.classList.toggle('setup-required', needsSetup);
    document.body.classList.remove('login-page');
    if (needsSetup) {
      state.route = { name: 'setup' };
      document.querySelectorAll('.module-dialog[open]').forEach(function (dialog) { dialog.close(); });
      document.querySelector('.admin-modal-overlay')?.remove();
      setRoute('/setup', true);
      if (setup.hidden) {
        renderSetup(setup);
        setup.hidden = false;
        setup.querySelector('#initAccount').focus();
      }
      return;
    }
    if (!setup.hidden) {
      setup.hidden = true;
      setup.replaceChildren();
    }
    if (!plugin && I18N.routePath(location.href, routeBase) === '/setup') setRoute('/login', true);
    var route = parseRoute();
    if (nativeWorksheet && route.name === 'password') {
      redirect('/tools');
      return;
    }
    if (route.name !== 'admin') {
      document.querySelectorAll('.module-dialog[open]').forEach(function (dialog) { dialog.close(); });
    }
    var forcePassword = state.session.loggedIn && state.session.mustChangePassword;

    if (route.name === 'admin' && !(state.session.loggedIn && state.session.isAdmin)) {
      if (plugin && !state.session.loggedIn) return requirePluginLogin(pluginRoute);
      if (state.session.loggedIn) toast(T('forbiddenNotice'), 'error');
      redirect(state.session.loggedIn ? '/tools/encode' : '/login');
      return;
    }
    if (route.name === 'password' && !state.session.loggedIn) {
      if (plugin) return requirePluginLogin(pluginRoute);
      redirect('/login');
      return;
    }
    if (forcePassword && route.name !== 'password') {
      redirect('/password');
      return;
    }
    if (route.name === 'login' && state.session.loggedIn && !forcePassword) {
      redirect('/tools/encode');
      return;
    }
    if (route.name === 'tools' && state.session.loggedIn && state.session.mustChangePassword) {
      redirect('/password');
      return;
    }

    state.route = route;
    document.body.classList.toggle('login-page', route.name === 'login');
    renderBanner();

    if (route.name === 'login') {
      if (!state.session.loggedIn) document.getElementById('extBody').replaceChildren();
      showAuthPanel('login');
      renderLogin();
      return;
    }
    if (route.name === 'password') {
      showAuthPanel('account-password');
      renderPassword();
      return;
    }
    if (route.name === 'admin') {
      showAuthPanel('admin');
      renderAdminView();
      return;
    }

    var list = visibleModules();
    var target = null;
    if (route.key) {
      if (route.key.indexOf('ext:') === 0) {
        var extRow = route.key.slice(4);
        target = list.filter(function (item) { return item.rowId === extRow; })[0] || null;
      } else {
        target = moduleByTool(route.key) || moduleByKey(route.key);
      }
    }
    if (!target) {
      target = list.find(function (module) { return module.visible !== false; }) || list[0];
      if (route.key && target) {
        var fallback = builtinModule(target.key);
        setRoute('/tools/' + (fallback ? fallback.tool : 'ext:' + encodeURIComponent(target.rowId)), true);
      }
    }
    if (!target) {
      showAuthPanel('empty');
      var emptyTitle = document.getElementById('emptyTitle');
      var emptyDesc = document.getElementById('emptyDesc');
      var emptyAdminBtn = document.getElementById('emptyAdminBtn');
      var error = plugin && state.modulesError;
      if (emptyTitle) emptyTitle.textContent = T(error ? 'loadFailed' : 'noVisibleModules');
      if (emptyDesc) emptyDesc.textContent = error ? error.message : state.session.isAdmin ? T('noVisibleModulesAdmin') : T('loginHint');
      if (emptyAdminBtn) {
        emptyAdminBtn.hidden = !state.session.isAdmin;
        emptyAdminBtn.onclick = function () { redirect('/admin'); };
      }
      renderNav();
      return;
    }
    var builtin = builtinModule(target.key);
    if (builtin) {
      state.activeTool = builtin.tool;
      state.activeExternalRow = '';
      if (typeof window.__selectTool === 'function') window.__selectTool(state.activeTool);
    } else {
      state.activeTool = 'external';
      state.activeExternalRow = target.rowId;
      if (typeof window.__selectTool === 'function') window.__selectTool('external');
      showExternal(target);
    }
    renderNav(true);
  }

  window.__siteBootstrap = function () {
    bindOnce();
    return Promise.all([loadPolicy(), loadSession()])
      .then(function () {
        if (!state.session.initAvailable || state.session.loggedIn) return loadModules();
      })
      .then(function () {
        renderAccount();
        renderNav();
      });
  };

  window.__afterAppStart = function () {
    if (plugin) {
      applyRoute();
      return;
    }
    if (!state.bound) {
      state.bound = true;
      window.addEventListener('popstate', applyRoute);
      window.addEventListener('hashchange', function () {
        var url = I18N.localizedUrl(location.href, undefined, undefined, routeBase);
        if (url.href !== location.href) history.replaceState(history.state, '', url);
        applyRoute();
      });
    }
    applyRoute();
  };

  window.__refreshAuthUI = function () {
    if (state.session.initAvailable && !state.session.loggedIn) return;
    renderAccount();
    renderNav();
    var route = parseRoute();
    if (route.name === 'login' && !state.session.loggedIn) renderLogin();
    else if (route.name === 'password' && state.session.loggedIn) renderPassword();
    else if (route.name === 'admin' && state.session.loggedIn && state.session.isAdmin) renderAdminView();
    else if (state.activeTool === 'external') {
      var current = state.modules.find(function (module) { return module.rowId === state.activeExternalRow; });
      if (current) showExternal(current);
    }
  };

  window.__onToolSelected = function (tool, item) {
    var items = document.querySelectorAll('.nav-item');
    for (var i = 0; i < items.length; i++) items[i].removeAttribute('aria-current');
    if (item) item.setAttribute('aria-current', 'true');
    if (tool === 'external') {
      var row = item && item.getAttribute('data-row');
      var module = row ? visibleModules().find(function (m) { return m.rowId === row; }) : null;
      if (module) {
        state.activeExternalRow = row;
        state.activeTool = 'external';
        if (!plugin && module.openMode === 'external' && module.externalUrl) {
          window.location.href = module.externalUrl;
          return;
        }
        showExternal(plugin && module.openMode === 'external' ? { ...module, openMode: 'newWindow' } : module);
        if (module.openMode === 'newWindow' && module.externalUrl) {
          window.open(module.externalUrl, '_blank', 'noopener,noreferrer');
        }
        setRoute('/tools/ext:' + encodeURIComponent(row), true);
        state.route = { name: 'tools', key: 'ext:' + row };
      }
      return;
    }
    state.activeTool = tool;
    state.activeExternalRow = '';
    var map = { encode: 'encode', decode: 'decode', password: 'password', prometheus: 'prometheus' };
    setRoute('/tools/' + (map[tool] || tool), true);
    state.route = { name: 'tools', key: map[tool] || tool };
    renderNav();
  };

  function showExternal(module) {
    var title = document.getElementById('extTitle');
    var desc = document.getElementById('extDesc');
    var open = document.getElementById('extOpen');
    var refresh = document.getElementById('extRefresh');
    var hint = document.getElementById('extEmbedHint');
    var body = document.getElementById('extBody');
    if (!title || !desc || !open || !refresh || !hint || !body) return;
    var embedded = module.openMode === 'iframe' && Boolean(module.externalUrl);
    title.textContent = module.name || T('externalModule');
    renderDocumentationLink(document.getElementById('extDocumentation'), module);
    desc.textContent = moduleModeLabel(module) + (module.externalUrl ? ' · ' + module.externalUrl : '');
    desc.title = desc.textContent;
    document.getElementById('extOpenLabel').textContent = T('openNewTab');
    open.setAttribute('aria-label', T('openInNewWindow'));
    open.title = T('openInNewWindow');
    document.getElementById('extRefreshLabel').textContent = T('refreshEmbeddedPage');
    refresh.title = T('refreshEmbeddedPage');
    refresh.hidden = true;
    refresh.onclick = null;
    hint.hidden = true;
    hint.textContent = T('iframeHint');
    if (module.externalUrl) {
      open.hidden = false;
      open.href = module.externalUrl;
    } else {
      open.hidden = true;
      open.removeAttribute('href');
    }
    if (!module.externalUrl) {
      body.innerHTML = '<p class="hint">' + escapeHtml(T('moduleNoUrl')) + '</p>';
    } else if (embedded) {
      var existing = body.querySelector('.external-frame');
      if (existing && body.dataset.rowId === module.rowId && existing.getAttribute('src') === module.externalUrl) {
        existing.title = title.textContent;
      } else {
        body.dataset.rowId = module.rowId;
        body.innerHTML =
          '<iframe class="external-frame" src="' + escapeHtml(module.externalUrl) + '" title="' +
          escapeHtml(title.textContent) + '" loading="lazy" referrerpolicy="no-referrer"></iframe>';
      }
      var frame = body.querySelector('.external-frame');
      function syncFrameActions() {
        var doc = frame.contentDocument;
        refresh.hidden = !doc || !/^https?:\/\//.test(doc.URL);
        hint.hidden = !refresh.hidden;
        open.title = T(refresh.hidden ? 'openModuleEntryHint' : 'iframeHint');
      }
      frame.onload = syncFrameActions;
      syncFrameActions();
      refresh.onclick = function () {
        syncFrameActions();
        if (refresh.hidden) return;
        try {
          frame.contentWindow.location.reload();
        } catch (err) {
          if (err.name !== 'SecurityError') throw err;
          syncFrameActions();
        }
      };
    } else {
      var label = module.openMode === 'newWindow' ? T('openInNewWindow') : T('openCurrentTab');
      var target = module.openMode === 'newWindow' ? '_blank' : '_self';
      body.innerHTML =
        '<p class="hint">' + escapeHtml(moduleModeLabel(module)) + '</p>' +
        '<p><a class="btn btn-primary" href="' + escapeHtml(module.externalUrl) + '" target="' + target +
        '" rel="noopener noreferrer">' + escapeHtml(label) + ' ↗</a></p>';
    }
  }

  /* ------------------------------ 登录 / 初始化 / 改密 ------------------------------ */

  function renderLogin() {
    var host = document.getElementById('loginBody');
    if (!host) return;
    var unavailable = state.sessionError || state.session.serviceAvailable === false;
    host.innerHTML =
      '<div class="panel-head"><div><h2>' + escapeHtml(T('loginTitle')) + '</h2>' +
      '<p class="panel-desc">' + escapeHtml(T('loginHint')) + '</p></div>' +
      '<span class="local-badge">' + escapeHtml(T('siteAccountBadge')) + '</span></div>' +
      '<div class="auth-layout"><div class="tool-card auth-card">' +
      (unavailable
        ? '<p class="field-msg auth-inline-error" role="alert">' +
          escapeHtml(T('serviceUnavailable', { message: (state.sessionError && state.sessionError.message) || T('unknownError') })) + '</p>'
        : '') +
      '<form id="siteLoginForm" novalidate>' +
      '<div class="field"><label class="field-label" for="siteAccount">' + escapeHtml(T('accountLabel')) + '</label>' +
      '<input type="text" id="siteAccount" autocomplete="username" maxlength="64" required></div>' +
      setupPasswordField('sitePassword', 'passwordLabel', 'current-password') +
      (plugin ? '' : '<label class="check"><input type="checkbox" id="siteRemember"> <span>' + escapeHtml(T('remember')) + '</span></label>') +
      '<p class="field-msg" id="siteLoginError" role="alert"></p>' +
      '<button type="submit" class="btn btn-primary btn-block" id="siteLoginSubmit"' + (unavailable ? ' disabled' : '') + '>' + escapeHtml(T('loginBtn')) + '</button>' +
      (plugin && state.session.hapSso ? '<button type="button" class="btn btn-ghost btn-block" id="hapSignIn">' + escapeHtml(T('hapSignIn')) + '</button>' : '') +
      '<button type="button" class="btn btn-ghost btn-block" id="siteBackTools">' + escapeHtml(T('backToTools')) + '</button>' +
      '</form></div></div>';

    var form = host.querySelector('#siteLoginForm');
    setupPasswordVisibility(form);
    var error = host.querySelector('#siteLoginError');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var account = host.querySelector('#siteAccount').value.trim();
      var password = host.querySelector('#sitePassword').value;
      var remember = host.querySelector('#siteRemember')?.checked === true;
      if (!account || !password) {
        error.textContent = T('loginMissingCredentials');
        return;
      }
      error.textContent = '';
      var submit = host.querySelector('#siteLoginSubmit');
      submit.disabled = true;
      submit.textContent = T('signingIn');
      api
        .post('/api/auth/login', { account: account, password: password, remember: remember })
        .then(function () {
          return loadSession();
        })
        .then(function () {
          if (!state.session.loggedIn) throw state.sessionError || new Error(T('sessionExpired'));
          return loadModules();
        })
        .then(function () {
          renderAccount();
          renderNav();
          redirectAfterLogin();
        })
        .catch(function (err) {
          if (err.code === 'account_disabled') error.textContent = T('loginAccountDisabled');
          else if (err.code === 'invalid_credentials') error.textContent = T('loginInvalidCredentials');
          else error.textContent = err.message || T('unknownError');
          submit.disabled = false;
          submit.textContent = T('loginBtn');
        });
    });
    host.querySelector('#hapSignIn')?.addEventListener('click', function (event) { finishHapAuthorization('login', event.currentTarget); });
    var back = host.querySelector('#siteBackTools');
    if (back) back.addEventListener('click', function () { redirect('/tools/encode'); });
  }

  async function finishHapAuthorization(action, button) {
    button.disabled = true;
    try {
      await plugin.authorize(action);
      await loadSession();
      if (!state.session.loggedIn) throw state.sessionError || new Error(T('hapSsoFailed'));
      await loadModules();
      renderAccount();
      if (action === 'bind') { toast(T('hapBound')); applyRoute(); }
      else redirectAfterLogin();
    } catch (error) {
      toast(error.code === 'popup_blocked' ? T('hapSsoBlocked') : error.data?.message || T('hapSsoFailed'), 'error');
    } finally {
      button.disabled = false;
    }
  }

  function setupPasswordVisibility(root) {
    root.querySelectorAll('.password-reveal').forEach(function (button) {
      var input = button.previousElementSibling;
      function syncTitle() {
        button.title = T(input.type === 'text' ? 'hideSetupPassword' : 'showSetupPassword', { field: button.dataset.label });
        button.setAttribute('aria-label', button.title);
      }
      syncTitle();
      button.addEventListener('click', function () {
        var reveal = input.type === 'password';
        input.type = reveal ? 'text' : 'password';
        button.setAttribute('aria-pressed', String(reveal));
        syncTitle();
      });
    });
  }

  function setupPasswordField(id, labelKey, autocomplete) {
    var label = T(labelKey);
    return '<div class="field"><label class="field-label" for="' + id + '">' + escapeHtml(label) + '</label>' +
      '<div class="password-reveal-field"><input type="password" id="' + id + '" autocomplete="' + (autocomplete || 'new-password') + '" required>' +
      '<button type="button" class="password-reveal" aria-controls="' + id + '" aria-pressed="false" data-label="' + escapeHtml(label) +
      '" aria-label="' + escapeHtml(T('showSetupPassword', { field: label })) + '">' +
      '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>' +
      '<path class="password-reveal-slash" d="m4 4 16 16"/></svg></button></div></div>';
  }

  function renderSetup(host) {
    host.innerHTML =
      '<div class="tool-card auth-card setup-card">' +
      '<h1 id="setupTitle">' + escapeHtml(T('initTitle')) + '</h1>' +
      '<p class="panel-desc">' + escapeHtml(T('initHint')) + '</p>' +
      '<form id="siteInitForm">' +
      '<div class="field"><label class="field-label" for="initAccount">' + escapeHtml(T('accountLabel')) + '</label><input type="text" id="initAccount" autocomplete="username" maxlength="64" required></div>' +
      setupPasswordField('initPassword', 'passwordLabel') +
      setupPasswordField('initConfirm', 'confirmPassword') +
      '<p class="field-msg" id="siteInitError" role="alert"></p>' +
      '<button type="submit" class="btn btn-primary btn-block">' + escapeHtml(T('initBtn')) + '</button>' +
      '</form><div class="setup-progress" id="setupProgress" hidden>' +
      '<progress aria-labelledby="setupTitle"></progress>' +
      '<p id="setupStatus" role="status"></p>' +
      '<p id="setupCountdown" aria-hidden="true" hidden></p></div></div>';

    var form = host.querySelector('form');
    var submit = form.querySelector('[type="submit"]');
    var error = host.querySelector('#siteInitError');
    var title = host.querySelector('#setupTitle');
    var hint = host.querySelector('.panel-desc');
    var progress = host.querySelector('#setupProgress');
    var status = host.querySelector('#setupStatus');
    var countdown = host.querySelector('#setupCountdown');
    setupPasswordVisibility(form);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      if (submit.disabled) return;
      var accountInput = host.querySelector('#initAccount');
      var account = accountInput.value.trim();
      var passwordInput = host.querySelector('#initPassword');
      var password = passwordInput.value;
      var confirm = host.querySelector('#initConfirm');
      if (!account) {
        accountInput.focus();
        return;
      }
      if (password !== confirm.value) {
        error.textContent = T('passwordMismatch');
        confirm.focus();
        return;
      }
      error.textContent = '';
      submit.disabled = true;
      title.textContent = T('initializing');
      form.hidden = true;
      hint.hidden = true;
      progress.hidden = false;
      status.textContent = T('initProgressHint');
      var created = false;
      try {
        await api.post('/api/auth/admin/init', { account: account, password: password, confirmPassword: confirm.value });
        created = true;
        passwordInput.value = '';
        confirm.value = '';
        await loadSession();
        if (!state.session.loggedIn) {
          status.textContent = T('initLoginHint');
          await api.post('/api/auth/login', { account: account, password: password });
          await loadSession();
          if (!state.session.loggedIn) throw state.sessionError || new Error(T('initSignIn'));
        }
        await loadModules();
        progress.querySelector('progress').hidden = true;
        title.textContent = T('initSuccess');
        status.textContent = T('initSuccess');
        status.classList.add('visually-hidden');
        countdown.hidden = false;
        for (var seconds = 3; seconds > 0; seconds--) {
          countdown.textContent = T('initRedirectCountdown', { seconds: seconds });
          await new Promise(function (resolve) { setTimeout(resolve, 1000); });
        }
        renderAccount();
        renderNav();
        setRoute('/tools', true);
        applyRoute();
      } catch (err) {
        if (created || err?.code === 'already_initialized') {
          if (state.session.initAvailable) state.session.initAvailable = false;
          setRoute('/login', true);
          applyRoute();
          var loginAccount = document.getElementById('siteAccount');
          if (loginAccount) loginAccount.value = account;
          document.getElementById('sitePassword')?.focus();
          toast(created ? T('initSignIn') : err.message, 'error');
        } else {
          progress.hidden = true;
          title.textContent = T('initTitle');
          hint.hidden = false;
          form.hidden = false;
          error.textContent = (err && err.message) || T('unknownError');
          accountInput.focus();
        }
      } finally {
        password = '';
        submit.disabled = false;
      }
    });
  }

  function currentPolicy() {
    return state.policy || { minLength: 8, maxLength: 64, requireLetter: true, requireDigit: true, requireSymbol: false };
  }

  function policyText() {
    var policy = currentPolicy();
    return T('lengthRule', { min: policy.minLength, max: policy.maxLength }) + ' · ' +
      (policy.requireLetter ? T('ruleLetter') : '') +
      (policy.requireDigit ? (policy.requireLetter ? ' · ' : '') + T('ruleDigit') : '') +
      (policy.requireSymbol ? ' · ' + T('ruleSymbol') : '');
  }

  function renderPassword() {
    var host = document.getElementById('passwordBody');
    if (!host) return;
    var forced = state.session.mustChangePassword === true;
    host.innerHTML =
      '<div class="panel-head"><div><h2>' + escapeHtml(T('passwordTitle')) + '</h2>' +
      (forced ? '<p class="panel-desc">' + escapeHtml(T('passwordForced')) + '</p>' : '') + '</div>' +
      '<span class="local-badge">' + escapeHtml(T('policyRules') + '：' + policyText()) + '</span></div>' +
      '<div class="auth-layout"><div class="tool-card auth-card">' +
      '<form id="sitePasswordForm" novalidate>' +
      setupPasswordField('pwOld', 'oldPassword', 'current-password') +
      setupPasswordField('pwNew', 'newPassword') +
      setupPasswordField('pwConfirm', 'confirmPassword') +
      '<p class="hint" id="pwLive"></p>' +
      '<p class="field-msg" id="pwError" role="alert"></p>' +
      '<button type="submit" class="btn btn-primary btn-block">' + escapeHtml(T('save')) + '</button>' +
      (forced ? '' : '<button type="button" class="btn btn-ghost btn-block" id="pwBack">' + escapeHtml(T('backToTools')) + '</button>') +
      '</form>' +
      (!forced && state.session.hapSso ? '<div class="btn-row">' +
        (state.session.hapBound ? '<p class="hint">' + escapeHtml(T('hapBound')) + '</p>' :
          '<button type="button" class="btn btn-secondary btn-small" id="hapBind">' + escapeHtml(T('hapBind')) + '</button>') +
        '</div>' : '') + '</div></div>';
    setupPasswordVisibility(host);
    host.querySelector('#hapBind')?.addEventListener('click', function (event) { finishHapAuthorization('bind', event.currentTarget); });

    var newInput = host.querySelector('#pwNew');
    var live = host.querySelector('#pwLive');
    var hint = function () {
      var value = newInput.value;
      if (!value) {
        live.textContent = '';
        return;
      }
      var policy = currentPolicy();
      var problems = [];
      if (value.length < policy.minLength || value.length > policy.maxLength) problems.push(T('lengthRule', { min: policy.minLength, max: policy.maxLength }));
      if (policy.requireLetter && !/[A-Za-z]/.test(value)) problems.push(T('ruleLetter'));
      if (policy.requireDigit && !/[0-9]/.test(value)) problems.push(T('ruleDigit'));
      if (policy.requireSymbol && !/[^A-Za-z0-9]/.test(value)) problems.push(T('ruleSymbol'));
      live.textContent = problems.length ? problems.join(' · ') : T('policyMatched');
    };
    newInput.addEventListener('input', hint);
    var back = host.querySelector('#pwBack');
    if (back) back.addEventListener('click', function () { redirect('/tools/encode'); });
    var error = host.querySelector('#pwError');
    var form = host.querySelector('#sitePasswordForm');
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var payload = {
        oldPassword: host.querySelector('#pwOld').value,
        newPassword: host.querySelector('#pwNew').value,
        confirmPassword: host.querySelector('#pwConfirm').value
      };
      if (payload.newPassword !== payload.confirmPassword) {
        error.textContent = T('passwordMismatch');
        return;
      }
      var submit = form.querySelector('[type="submit"]');
      submit.disabled = true;
      api
        .post('/api/auth/password', payload)
        .then(function () {
          toast(T('passwordChanged'));
          state.modules = [];
          return loadSession();
        })
        .then(loadModules)
        .then(function () {
          renderAccount();
          renderNav();
          redirect('/login');
        })
        .catch(function (err) {
          error.textContent = (err && err.message) || T('unknownError');
          submit.disabled = false;
        });
    });
  }

  function renderAdminView() {
    var host = document.getElementById('adminBody');
    if (!host) return;
    if (typeof window.__renderAdmin !== 'function') {
      host.innerHTML = '<div class="panel-head"><div><h2>' + escapeHtml(T('adminTitle')) + '</h2></div></div>';
      return;
    }
    window.__renderAdmin(host, {
      pluginMode: Boolean(plugin),
      worksheetMode: nativeWorksheet,
      openModuleAttachments: plugin?.openModuleAttachments,
      uploadModuleIcon: plugin?.uploadModuleIcon,
      onTabChange: function () {
        plugin?.navigation?.save({ route: pluginRoute, adminTab: window.__adminTab });
      },
      isBuiltin: function (key) { return Boolean(builtinModule(key)); },
      normalizeDocumentationUrl: normalizeDocumentationUrl,
      onSessionExpired: function () {
        state.session = { loggedIn: false, initAvailable: false, serviceAvailable: true };
        toast(T('sessionExpired'), 'error');
        renderAccount();
        renderNav();
        redirect('/login');
      },
      refreshModules: function () {
        return loadModules().then(function () { renderNav(); });
      },
      refreshSession: function () {
        return loadSession().then(function () {
          renderAccount();
          if (!state.session.loggedIn) {
            redirect('/login');
          } else if (!state.session.isAdmin) {
            redirect('/tools/encode');
          } else if (state.session.mustChangePassword) {
            redirect('/password');
          }
        });
      },
      refreshPolicy: function () { return loadPolicy(); }
    });
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      if (ch === '&') return '&amp;';
      if (ch === '<') return '&lt;';
      if (ch === '>') return '&gt;';
      if (ch === '"') return '&quot;';
      return '&#39;';
    });
  }

  function bindOnce() {
    if (state.boundOnce) return;
    state.boundOnce = true;
    var sidebar = document.getElementById('toolNav');
    var collapse = document.getElementById('navCollapse');
    var search = document.getElementById('navSearch');
    var collapsed = false;
    try { collapsed = localStorage.getItem('ops-tool-nav-collapsed') === '1'; } catch (_) {}
    sidebar.classList.toggle('is-collapsed', collapsed);
    updateSidebarToggle(sidebar);
    collapse.addEventListener('click', function () {
      collapsed = sidebar.classList.toggle('is-collapsed');
      updateSidebarToggle(sidebar);
      try { localStorage.setItem('ops-tool-nav-collapsed', collapsed ? '1' : '0'); } catch (_) {}
    });
    function changePage(page) {
      state.navPage = page;
      renderNav();
      document.getElementById('navItems').scrollTop = 0;
    }
    search.addEventListener('input', function () { changePage(0); });
    document.getElementById('navPrev').addEventListener('click', function () { changePage(state.navPage - 1); });
    document.getElementById('navNext').addEventListener('click', function () { changePage(state.navPage + 1); });
    document.addEventListener('click', function (event) {
      var dropdown = document.getElementById('accountDropdown');
      var trigger = document.getElementById('accountTrigger');
      if (dropdown && !dropdown.hidden && !dropdown.contains(event.target) && event.target !== trigger) {
        dropdown.hidden = true;
        if (trigger) trigger.setAttribute('aria-expanded', 'false');
      }
    });
  }
})();
