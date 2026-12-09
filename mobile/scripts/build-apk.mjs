import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { prepareLocalAssets } from './local-assets.mjs';

const root = resolve(import.meta.dirname, '..');
const workspace = resolve(root, '..');
const tools = join(workspace, '.local', 'android-tools');
const localSdk = join(tools, 'sdk');
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || localSdk;
if (!existsSync(join(sdk, 'build-tools'))) {
  console.error('Set ANDROID_HOME to the installed Android SDK with build tools.');
  process.exit(1);
}
const windows = process.platform === 'win32';
const env = {
  ...process.env, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk, EXPO_NO_TELEMETRY: '1',
  EXPO_NO_DOTENV: '1', EXPO_PUBLIC_UZBITE_URL: '', NODE_ENV: 'production',
};
const localJdks = join(tools, 'jdk');
if (!env.JAVA_HOME && existsSync(localJdks)) {
  const javaBinary = windows ? 'java.exe' : 'java';
  const jdk = readdirSync(localJdks).find(name => existsSync(join(localJdks, name, 'bin', javaBinary)));
  if (jdk) env.JAVA_HOME = join(localJdks, jdk);
}
if (sdk === localSdk) {
  env.GRADLE_USER_HOME ??= join(tools, 'gradle');
  env.ANDROID_USER_HOME ??= join(tools, 'android-user');
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', windowsHide: true, env });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(process.execPath, [join(root, 'node_modules', 'expo', 'bin', 'cli'), 'prebuild', '--platform', 'android', '--no-install'], root);
const webAssets = join(root, 'android', 'app', 'src', 'main', 'assets', 'uzbite-web');
run(process.execPath, [join(workspace, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--mode', 'mobile-local', '--outDir', webAssets, '--emptyOutDir'], join(workspace, 'apps', 'frontend'));
await prepareLocalAssets(webAssets, join(workspace, '.local', 'uzbite-local-assets'));
const gradleArgs = [
  '--no-daemon', '--console=plain', '--max-workers=4',
  ...(process.argv.includes('--gradle-offline') ? ['--offline'] : []),
  'assembleRelease',
];
run(windows ? 'cmd.exe' : './gradlew', windows ? ['/d', '/c', 'gradlew.bat', ...gradleArgs] : gradleArgs, join(root, 'android'));
const target = join(root, 'dist', 'UzBite-customer.apk');
mkdirSync(join(root, 'dist'), { recursive: true });
copyFileSync(join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'), target);
console.log(target);
