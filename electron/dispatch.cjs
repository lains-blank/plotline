// Delivers menu commands and opened files to the window. Messages wait until the page has
// loaded, and if the window was closed (macOS keeps the app running), a new one is opened.

/** @param {() => void} openWindow creates a window and calls attach() with it (may be deferred) */
function createDispatcher(openWindow) {
  let win = null;
  let ready = false;
  let opening = false;
  const queue = [];
  const live = () => !!win && !win.isDestroyed();
  const flush = () => {
    while (ready && live() && queue.length) {
      const [channel, payload] = queue.shift();
      win.webContents.send(channel, payload);
    }
  };
  return {
    /** a new window was created (its page is still loading) */
    attach(w) {
      win = w;
      ready = false;
      opening = false;
    },
    /** the page finished (true) or started (false) loading */
    setReady(r) {
      ready = r;
      flush();
    },
    /** the window was closed */
    closed() {
      win = null;
      ready = false;
    },
    send(channel, payload) {
      if (live() && ready) {
        win.webContents.send(channel, payload);
        return;
      }
      queue.push([channel, payload]);
      if (!live() && !opening) {
        win = null;
        opening = true;
        openWindow();
      }
    },
    /** the current window, or null if there is none */
    window: () => (live() ? win : null),
  };
}

module.exports = { createDispatcher };
