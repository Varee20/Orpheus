// Builds mobile/www: the phone UI, the files shared with the desktop app, and the fonts.
const fs = require('fs');
const path = require('path');

const mobile = path.join(__dirname, '..');
const root = path.join(mobile, '..');
const www = path.join(mobile, 'www');

fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(path.join(www, 'fonts'), { recursive: true });
fs.cpSync(path.join(mobile, 'src'), www, { recursive: true });

for (const file of ['theme.js', 'icons.js', 'select.js', 'select.css', 'anim.js', 'anim.css', 'notes.js', 'notes.css', 'extras.js', 'build/logo.png']) {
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
// Extra fonts for the phone (Vazirmatn covers Persian)
let extra = '';
for (const [id, family] of [['vazirmatn', 'Vazirmatn'], ['montserrat', 'Montserrat'], ['rubik', 'Rubik'], ['nunito', 'Nunito'], ['quicksand', 'Quicksand'], ['raleway', 'Raleway'], ['lora', 'Lora'], ['oswald', 'Oswald']]) {
  for (const set of id === 'vazirmatn' ? ['latin', 'arabic'] : ['latin']) {
    const name = id + '-' + set + '-wght-normal.woff2';
    fs.copyFileSync(path.join(mobile, 'node_modules', '@fontsource-variable', id, 'files', name), path.join(www, 'fonts', name));
    const range = set === 'arabic' ? 'unicode-range:U+0600-06FF,U+0750-077F,U+200C-200E,U+FB50-FDFF,U+FE70-FEFF;' : id === 'vazirmatn' ? 'unicode-range:U+0000-024F,U+2000-206F;' : '';
    extra += '@font-face{font-family:"' + family + '";src:url("fonts/' + name + '");font-weight:100 900;' + range + '}\n';
  }
}
fs.writeFileSync(path.join(www, 'fonts.css'), css + extra);

console.log('www/ is ready.');
