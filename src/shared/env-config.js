/* Default empty env config in source — scripts/build.mjs injects .env values into dist/ only */
(function (root) {
  'use strict';

  const ns = root.YTStamp = root.YTStamp || {};
  ns.envDefaults = Object.freeze({
    endpoint: '',
    token: ''
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = ns.envDefaults;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
