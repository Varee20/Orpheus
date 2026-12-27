// Phone layout preview on the PC:  npx electron mobile/preview.js  ["D:\Music"]
// The Android parts are faked, so this is for checking how things look and click.
const fs = require('fs');
const path = require('path');

if (process.type === 'browser') {
  const { app, BrowserWindow } = require('electron');
  require('./scripts/build-web.js'); // puts the phone app together in mobile/www
  app.setPath('userData', path.join(app.getPath('appData'), 'orpheus-phone-preview')); // separate from your real data
  app.whenReady().then(() => {
    const music = process.argv[2] || app.getPath('music');
    const win = new BrowserWindow({
      width: 390, height: 800, useContentSize: true, autoHideMenuBar: true,
      webPreferences: { preload: __filename, contextIsolation: false, sandbox: false, additionalArguments: ['--music=' + music] }
    });
    win.loadFile(path.join(__dirname, 'www', 'index.html'));
  });
  app.on('window-all-closed', () => app.quit());
} else {
  // Runs inside the page, standing in for Android
  const music = process.argv.find((a) => a.startsWith('--music=')).slice(8);
  const scan = () => {
    let files = [];
    try { files = fs.readdirSync(music, { recursive: true }); } catch {}
    return files.filter((f) => /\.(mp3|m4a|flac|wav|ogg|opus)$/i.test(f)).slice(0, 300).map((f) => ({
      path: '/' + path.join(music, f).replace(/\\/g, '/'), title: '', artist: '', album: '', duration: 0, added: 0
    }));
  };
  const nothing = async () => ({});
  window.Capacitor = {
    convertFileSrc: (url) => url.replace('%3A', ':'),
    Plugins: {
      MusicLibrary: {
        permissionStatus: async () => ({ granted: true }), requestAccess: async () => ({ granted: true }),
        scan: async () => ({ songs: scan() }), art: async () => ({ data: null }),
        playbackState: nothing, playbackStop: nothing, addListener: nothing
      },
      App: { addListener: nothing, minimizeApp: nothing }
    }
  };
}
