/* 在样式加载前按系统偏好设置主题，避免首屏闪烁；不持久化。 */
(function () {
  try {
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      document.documentElement.setAttribute('data-theme', 'dark');
    }
  } catch (err) {
    /* 保持默认浅色 */
  }
})();
