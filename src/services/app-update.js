// Classic script, independent of the application's module graph.
(() => {
  if (!('serviceWorker' in navigator)) return;
  const marker = Symbol.for('turni.service-worker-updates');
  if (window[marker]) return;
  window[marker] = true;

  const minimumInterval = 60 * 1000;
  let registration;
  let checking = false;
  let lastCheck = -Infinity;
  let started = false;

  async function check() {
    if (checking || registration?.installing || registration?.waiting) return;
    // Wall time includes device sleep. Rebase after a backward clock change.
    const time = Date.now();
    if (time >= lastCheck && time - lastCheck < minimumInterval) return;
    checking = true;
    try {
      if (registration) {
        await registration.update();
      } else {
        registration = await navigator.serviceWorker.register('./sw.js', {
          updateViaCache: 'none'
        });
      }
    } catch (error) {
      console.warn('Controllo aggiornamenti non disponibile:', error);
    } finally {
      lastCheck = Date.now();
      checking = false;
    }
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'visible') return check();
  }

  function start() {
    if (started) return;
    started = true;
    document.addEventListener('visibilitychange', onVisibilityChange);
    // register() already checks the worker at startup. Resume checks use the
    // same registration, retaining the browser's waiting/activation lifecycle.
    return check();
  }

  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
})();
