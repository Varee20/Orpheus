// Run after "npx cap add android": adds Orpheus's native code, permissions, version and signing key.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const app = path.join(root, 'android', 'app');
const main = path.join(app, 'src', 'main');
const pkg = require(path.join(root, 'package.json'));

if (!fs.existsSync(main)) {
  console.error('android/ was not found. Run "npx cap add android" first.');
  process.exit(1);
}

// Java and resources
const javaDir = path.join(main, 'java', 'com', 'orpheus', 'player');
fs.mkdirSync(javaDir, { recursive: true });
fs.cpSync(path.join(root, 'native', 'java'), javaDir, { recursive: true });
fs.cpSync(path.join(root, 'native', 'res'), path.join(main, 'res'), { recursive: true });

// Manifest
const manifestPath = path.join(main, 'AndroidManifest.xml');
let xml = fs.readFileSync(manifestPath, 'utf8');

const permissions = [
  ['READ_MEDIA_AUDIO', ''],
  ['READ_EXTERNAL_STORAGE', ' android:maxSdkVersion="32"'],
  ['POST_NOTIFICATIONS', ''],
  ['FOREGROUND_SERVICE', ''],
  ['FOREGROUND_SERVICE_MEDIA_PLAYBACK', ''],
  ['WAKE_LOCK', ''],
  ['RECORD_AUDIO', ''],
  ['MODIFY_AUDIO_SETTINGS', '']
]
  .filter(([name]) => !xml.includes('android.permission.' + name + '"'))
  .map(([name, extra]) => '    <uses-permission android:name="android.permission.' + name + '"' + extra + ' />');
if (permissions.length) xml = xml.replace('</manifest>', permissions.join('\n') + '\n</manifest>');

if (!xml.includes('.MusicService')) {
  xml = xml.replace('</application>',
    '        <service android:name=".MusicService" android:exported="false" android:foregroundServiceType="mediaPlayback" />\n    </application>');
}
fs.writeFileSync(manifestPath, xml);

// Version
const gradlePath = path.join(app, 'build.gradle');
let gradle = fs.readFileSync(gradlePath, 'utf8');
gradle = gradle.replace(/versionName\s+"[^"]*"/, 'versionName "' + (process.env.VERSION_NAME || pkg.version) + '"');
gradle = gradle.replace(/versionCode\s+\d+/, 'versionCode ' + (parseInt(process.env.VERSION_CODE || '1', 10) || 1));

// Fixed signing key, so a new APK installs over the old one
fs.writeFileSync(
  path.join(app, 'orpheus-debug.keystore'),
  Buffer.from(fs.readFileSync(path.join(root, 'native', 'orpheus-debug.keystore.b64'), 'utf8').trim(), 'base64')
);
if (!gradle.includes('orpheus-debug.keystore')) {
  gradle = gradle.replace(/\nandroid \{/, [
    '',
    'android {',
    '    signingConfigs {',
    '        debug {',
    "            storeFile file('orpheus-debug.keystore')",
    "            storePassword 'android'",
    "            keyAlias 'androiddebugkey'",
    "            keyPassword 'android'",
    '        }',
    '    }'
  ].join('\n'));
}
fs.writeFileSync(gradlePath, gradle);

console.log('Orpheus native code added to the Android project.');
