/* Show script errors on screen so a broken load is visible instead of a dead button. */
window.addEventListener('error', function (e) {
  var d = document.getElementById('err') || document.body.appendChild(document.createElement('div'));
  d.id = 'err';
  d.style.cssText = 'position:fixed;left:8px;right:8px;top:8px;z-index:999;background:#300;color:#fff;font:12px monospace;padding:8px;border:1px solid #f35;border-radius:8px;white-space:pre-wrap';
  d.textContent += (e.message || 'Error') + ' (' + (e.filename || '').split('/').pop() + ':' + (e.lineno || '?') + ')\n';
});
