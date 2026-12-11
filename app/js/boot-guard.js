// Startup guard (kept out of index.html so the Content Security Policy can forbid inline scripts).
// If startup fails (very old iPadOS, or a broken update), say so instead of spinning forever.
(function () {
  var msg = function (t) { var b = document.getElementById('boot'); if (b) b.querySelector('.small').textContent = t; };
  window.addEventListener('error', function (e) { msg('Could not start: ' + (e.message || 'error') + ' — try reloading. Standlight needs iOS/iPadOS 16.4 or newer, or a current Chrome, Edge, Firefox or Safari.'); });
  window.addEventListener('unhandledrejection', function (e) { msg('Could not start: ' + ((e.reason && e.reason.message) || e.reason) + ' — try reloading.'); });
  setTimeout(function () { msg('Still loading… If this does not finish, reload. Standlight needs iOS/iPadOS 16.4 or newer, or a current Chrome, Edge, Firefox or Safari.'); }, 10000);
})();
