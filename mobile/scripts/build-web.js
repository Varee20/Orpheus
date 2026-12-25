// Builds mobile/www: the phone UI, the files shared with the desktop app, and the fonts.
const fs = require('fs');
const path = require('path');

const mobile = path.join(__dirname, '..');
const root = path.join(mobile, '..');
const www = path.join(mobile, 'www');

fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(path.join(www, 'fonts'), { recursive: true });
fs.cpSync(path.join(mobile, 'src'), www, { recursive: true });

for (const file of ['theme.js', 'icons.js', 'build/logo.png']) {
  const to = path.join(www, file); // keep the same relative paths as the desktop app
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(root, file), to);
}

// Same fonts.css as the desktop, pointed at www/fonts/
const css = fs.readFileSync(path.join(root, 'fonts.css'), 'utf8').replace(
  /url\("node_modules\/([^"]+)"\)/g,
  (match, file) => {
    const name = path.basename(file);
    fs.copyFileSync(path.join(mobile, 'node_modules', file), path.join(www, 'fonts', name));
    return 'url("fonts/' + name + '")';
  }
);
fs.writeFileSync(path.join(www, 'fonts.css'), css);

console.log('www/ is ready.');
