import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const tools = resolve(root, '..', '.local', 'android-tools');
const localSdk = join(tools, 'sdk');
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || localSdk;
if (!existsSync(join(sdk, 'build-tools'))) {
  console.error('Set ANDROID_HOME to the installed Android SDK with build tools.');
  process.exit(1);
}
const windows = process.platform === 'win32';
const env = { ...process.env, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk, EXPO_NO_TELEMETRY: '1' };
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
const gradleArgs = ['--no-daemon', '--console=plain', '--max-workers=4', 'assembleRelease'];
run(windows ? 'cmd.exe' : './gradlew', windows ? ['/d', '/c', 'gradlew.bat', ...gradleArgs] : gradleArgs, join(root, 'android'));
const target = join(root, 'dist', 'UzBite-customer.apk');
mkdirSync(join(root, 'dist'), { recursive: true });
copyFileSync(join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'), target);
console.log(target);
